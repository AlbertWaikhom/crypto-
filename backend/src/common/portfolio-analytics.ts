import {
  DepositStatus,
  InvestmentStatus,
  LedgerTransactionType,
  Prisma,
  PrismaClient,
  WithdrawalStatus,
} from '@navrix/database';
import {
  addCalendarDaysToDateParts,
  buildLocalTimeInTimezone,
  countWeekdayAndWeekendDays,
  DAILY_YIELD_HOUR_LOCAL,
  DAILY_YIELD_MINUTE_LOCAL,
  getCalendarPartsInTimezone,
  getConfiguredBusinessTimezone,
  isWeekendDateInTimezone,
  normalizeYieldScheduleMode,
} from './yield-engine';

type CacheEntry<T> = {
  value: T;
  expiresAt: number;
};

const PORTFOLIO_CACHE_TTL_MS = 15_000;
const OVERVIEW_CACHE_MAX_ENTRIES = 1000;
const overviewCache = new Map<string, CacheEntry<any>>();
const performanceCache = new Map<string, CacheEntry<any>>();
const activityCache = new Map<string, CacheEntry<any>>();

/**
 * Immediately invalidates all cached portfolio responses for a user after any
 * balance-changing, deposit, withdrawal, investment, yield, or maturity event.
 */
export function invalidateUserPortfolioCache(userId?: string | null): void {
  if (!userId) return;
  overviewCache.delete(userId);
  for (const key of performanceCache.keys()) {
    if (key.startsWith(`${userId}:`)) {
      performanceCache.delete(key);
    }
  }
  for (const key of activityCache.keys()) {
    if (key.startsWith(`${userId}:`)) {
      activityCache.delete(key);
    }
  }
}

export function clearAllPortfolioCaches(): void {
  overviewCache.clear();
  performanceCache.clear();
  activityCache.clear();
}

function setBoundedCache<T>(map: Map<string, CacheEntry<T>>, key: string, value: T): void {
  if (map.size >= OVERVIEW_CACHE_MAX_ENTRIES) {
    const firstKey = map.keys().next().value;
    if (firstKey) map.delete(firstKey);
  }
  map.set(key, { value, expiresAt: Date.now() + PORTFOLIO_CACHE_TTL_MS });
}

function getFreshCache<T>(map: Map<string, CacheEntry<T>>, key: string): T | null {
  const hit = map.get(key);
  if (!hit) return null;
  if (hit.expiresAt < Date.now()) {
    map.delete(key);
    return null;
  }
  return hit.value;
}

function utcDateKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function startOfUtcDay(date = new Date()): Date {
  const d = new Date(date);
  d.setUTCHours(0, 0, 0, 0);
  return d;
}

function addUtcDays(date: Date, days: number): Date {
  const d = new Date(date);
  d.setUTCDate(d.getUTCDate() + days);
  return d;
}

export interface ConsolidatedPortfolioOverview {
  asset: string;
  portfolioValue: string;
  availableBalance: string;
  availablePrincipal: string;
  availableProfit: string;
  investedCapital: string;
  lockedEscrowBalance: string;
  todayYield: string;
  yesterdayYield: string;
  dailyYieldChangePct: number | null;
  totalEarnings: string;
  overallReturnPct: number;
  expectedMaturityReturn: string;
  projectedRemainingReturn: string;
  pendingDeposits: string;
  pendingDepositsCount: number;
  pendingWithdrawals: string;
  pendingWithdrawalsCount: number;
  activeInvestmentsCount: number;
  maturedCount: number;
  completedCount: number;
  totalInvestmentsCount: number;
  allocationSummary: Array<{
    key: string;
    label: string;
    amount: string;
    pct: number;
    color: string;
    description: string;
  }>;
  dailyYieldSummary: {
    todayYield: string;
    yesterdayYield: string;
    weekYield: string;
    monthYield: string;
    lastCreditedAt: string | null;
    nextScheduledAt: string | null;
    processingStatus: 'ACTIVE' | 'SCHEDULED' | 'WEEKEND_BREAK' | 'NO_ACTIVE_PLANS';
    isWeekendNow: boolean;
    businessTimezone: string;
    weekendStatusMessage: string | null;
    yieldScheduleLabel: string;
    sevenDayBars: Array<{ date: string; label: string; amount: number; isWeekend: boolean }>;
  };
  recentInvestments: Array<{
    id: string;
    investmentUid: string;
    planCode: string | null;
    planName: string;
    principalAmount: string;
    totalReturnRate: string;
    indicativeMinRate: string | null;
    indicativeMaxRate: string | null;
    expectedTotalReturn: string;
    accruedEarnings: string;
    todayYield: string;
    yieldSchedule: string;
    totalCalendarDays: number;
    totalEligibleDays: number;
    completedEligibleDays: number;
    remainingEligibleDays: number;
    excludedWeekendDays: number;
    nextYieldAt: string | null;
    startDate: string;
    maturityDate: string;
    remainingDays: number;
    completionPct: number;
    status: string;
    estimatedSettlement: string;
  }>;
  upcomingMaturities: Array<{
    id: string;
    investmentUid: string;
    planName: string;
    principalAmount: string;
    maturityDate: string;
    remainingDays: number;
    accruedEarnings: string;
    estimatedSettlement: string;
    completionPct: number;
    status: string;
    maturingSoon: boolean;
  }>;
  lastUpdatedAt: string;
}

export async function getConsolidatedPortfolioOverview(
  prisma: PrismaClient,
  userId: string,
): Promise<ConsolidatedPortfolioOverview> {
  const cached = getFreshCache(overviewCache, userId);
  if (cached) return cached;

  const now = new Date();
  const tz = getConfiguredBusinessTimezone();
  const weekendNow = isWeekendDateInTimezone(now, tz);
  const todayStart = startOfUtcDay(now);
  const yesterdayStart = addUtcDays(todayStart, -1);
  const weekStart = addUtcDays(todayStart, -6);
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));

  const [
    wallet,
    pendingDepAgg,
    pendingWdrAgg,
    totalEarningsAgg,
    todayYieldAgg,
    yesterdayYieldAgg,
    weekYieldAgg,
    monthYieldAgg,
    lastYieldRow,
    nextScheduleRow,
    sevenDayGrouped,
    investments,
    todayByInvestmentRows,
  ] = await Promise.all([
    prisma.wallet.findUnique({
      where: { userId_asset: { userId, asset: 'USDT' } },
      select: {
        availableBalance: true,
        availableProfit: true,
        lockedBalance: true,
        investedBalance: true,
      },
    }),
    prisma.deposit.aggregate({
      where: {
        userId,
        status: {
          in: [
            DepositStatus.PENDING_PAYMENT,
            DepositStatus.PAYMENT_SUBMITTED,
            DepositStatus.BLOCKCHAIN_DETECTED,
            DepositStatus.UNDER_REVIEW,
          ],
        },
      },
      _sum: { requestedAmount: true },
      _count: { id: true },
    }),
    prisma.withdrawal.aggregate({
      where: {
        userId,
        status: {
          in: [
            WithdrawalStatus.PENDING_REVIEW,
            WithdrawalStatus.APPROVED,
            WithdrawalStatus.PROCESSING,
          ],
        },
      },
      _sum: { amount: true },
      _count: { id: true },
    }),
    prisma.interestRecord.aggregate({
      where: { userId },
      _sum: { amount: true },
    }),
    prisma.interestRecord.aggregate({
      where: { userId, creditedAt: { gte: todayStart } },
      _sum: { amount: true },
    }),
    prisma.interestRecord.aggregate({
      where: { userId, creditedAt: { gte: yesterdayStart, lt: todayStart } },
      _sum: { amount: true },
    }),
    prisma.interestRecord.aggregate({
      where: { userId, creditedAt: { gte: weekStart } },
      _sum: { amount: true },
    }),
    prisma.interestRecord.aggregate({
      where: { userId, creditedAt: { gte: monthStart } },
      _sum: { amount: true },
    }),
    prisma.interestRecord.findFirst({
      where: { userId },
      orderBy: { creditedAt: 'desc' },
      select: { creditedAt: true },
    }),
    prisma.investmentDailySchedule.findFirst({
      where: {
        status: 'PENDING',
        investment: { is: { userId, status: InvestmentStatus.ACTIVE, autoYieldEnabled: true } },
      },
      orderBy: { scheduledDate: 'asc' },
      select: { scheduledDate: true },
    }),
    prisma.$queryRaw<Array<{ dayKey: string; totalAmt: Prisma.Decimal | string | number }>>`
      SELECT DATE_FORMAT(credited_at, '%Y-%m-%d') AS dayKey,
             COALESCE(SUM(amount), 0) AS totalAmt
      FROM interest_records
      WHERE user_id = ${userId} AND credited_at >= ${weekStart}
      GROUP BY dayKey
      ORDER BY dayKey ASC
    `,
    prisma.investment.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 25,
      select: {
        id: true,
        investmentUid: true,
        principalAmount: true,
        interestRate: true,
        totalReturnRate: true,
        expectedTotalReturn: true,
        accruedYieldNet: true,
        interestAmount: true,
        yieldSchedule: true,
        nextYieldAt: true,
        startDate: true,
        maturityDate: true,
        status: true,
        dailySchedules: {
          select: { status: true, scheduledDate: true },
        },
        plan: {
          select: {
            code: true,
            name: true,
            durationDays: true,
            totalReturnRate: true,
            indicativeMinRate: true,
            indicativeMaxRate: true,
            yieldSchedule: true,
          },
        },
      },
    }),
    prisma.interestRecord.groupBy({
      by: ['investmentId'],
      where: { userId, creditedAt: { gte: todayStart } },
      _sum: { amount: true },
    }),
  ]);

  const available = wallet?.availableBalance ?? new Prisma.Decimal(0);
  const rawProfit = wallet?.availableProfit ?? new Prisma.Decimal(0);
  const availableProfit = Prisma.Decimal.min(
    available,
    Prisma.Decimal.max(new Prisma.Decimal(0), rawProfit),
  );
  const availablePrincipal = Prisma.Decimal.max(
    new Prisma.Decimal(0),
    available.minus(availableProfit),
  );
  const lockedEscrow = wallet?.lockedBalance ?? new Prisma.Decimal(0);
  const investedWallet = wallet?.investedBalance ?? new Prisma.Decimal(0);

  // Portfolio Value strictly reflects confirmed wallet equity (never pending deposits)
  const portfolioValue = available.plus(lockedEscrow).plus(investedWallet);

  const todayYieldDec = todayYieldAgg._sum.amount ?? new Prisma.Decimal(0);
  const yesterdayYieldDec = yesterdayYieldAgg._sum.amount ?? new Prisma.Decimal(0);
  const weekYieldDec = weekYieldAgg._sum.amount ?? new Prisma.Decimal(0);
  const monthYieldDec = monthYieldAgg._sum.amount ?? new Prisma.Decimal(0);
  const totalEarningsDec = totalEarningsAgg._sum.amount ?? new Prisma.Decimal(0);

  let activeCount = 0;
  let activeWeekdayCount = 0;
  let maturedCount = 0;
  let completedCount = 0;
  let deployedBaseSum = new Prisma.Decimal(0);
  let activeCapitalSum = new Prisma.Decimal(0);
  let expectedMaturityReturn = new Prisma.Decimal(0);
  let activeSettledSum = new Prisma.Decimal(0);

  const todayMap = new Map<string, Prisma.Decimal>();
  for (const row of todayByInvestmentRows) {
    todayMap.set(row.investmentId, row._sum.amount ?? new Prisma.Decimal(0));
  }

  const enrichedInvestments = investments.map((inv) => {
    const mode = normalizeYieldScheduleMode(inv.yieldSchedule ?? inv.plan?.yieldSchedule);
    const accrued =
      Number(inv.accruedYieldNet || 0) !== 0
        ? new Prisma.Decimal(inv.accruedYieldNet)
        : new Prisma.Decimal(inv.interestAmount || 0);
    const totalRate = new Prisma.Decimal(
      Number(inv.totalReturnRate || 0) > 0
        ? inv.totalReturnRate
        : Number(inv.plan?.totalReturnRate || 0) > 0
          ? inv.plan!.totalReturnRate
          : inv.interestRate || 0,
    );
    const expReturn =
      Number(inv.expectedTotalReturn || 0) > 0
        ? new Prisma.Decimal(inv.expectedTotalReturn)
        : inv.principalAmount.mul(totalRate).div(100);

    if (inv.status !== InvestmentStatus.CANCELLED) {
      deployedBaseSum = deployedBaseSum.plus(inv.principalAmount);
    }
    if (inv.status === InvestmentStatus.ACTIVE) {
      activeCount += 1;
      if (mode === 'WEEKDAYS_ONLY') activeWeekdayCount += 1;
      activeCapitalSum = activeCapitalSum.plus(inv.principalAmount);
      expectedMaturityReturn = expectedMaturityReturn.plus(expReturn);
      activeSettledSum = activeSettledSum.plus(accrued);
    } else if (inv.status === InvestmentStatus.MATURED) {
      maturedCount += 1;
      activeCapitalSum = activeCapitalSum.plus(inv.principalAmount);
      expectedMaturityReturn = expectedMaturityReturn.plus(expReturn);
      activeSettledSum = activeSettledSum.plus(accrued);
    } else if (inv.status === InvestmentStatus.COMPLETED) {
      completedCount += 1;
    }

    const startMs = inv.startDate.getTime();
    const endMs = inv.maturityDate.getTime();
    const nowMs = now.getTime();
    const totalCalendarDays = Math.max(1, Math.round((endMs - startMs) / 86_400_000));
    const spanCounts = countWeekdayAndWeekendDays(inv.startDate, totalCalendarDays, mode, tz);
    const schedRows = inv.dailySchedules || [];
    const totalEligibleDays =
      schedRows.length > 0 ? schedRows.length : spanCounts.eligibleDaysCount;
    const completedEligibleDays =
      schedRows.length > 0 ? schedRows.filter((s) => s.status === 'SETTLED').length : 0;
    const remainingEligibleDays =
      inv.status === InvestmentStatus.COMPLETED || inv.status === InvestmentStatus.CANCELLED
        ? 0
        : schedRows.length > 0
          ? schedRows.filter((s) => s.status === 'PENDING' || s.status === 'FAILED').length
          : spanCounts.eligibleDaysCount;

    const completionPct =
      inv.status === InvestmentStatus.COMPLETED || inv.status === InvestmentStatus.MATURED
        ? 100
        : endMs > startMs
          ? Math.max(0, Math.min(100, Math.round(((nowMs - startMs) / (endMs - startMs)) * 100)))
          : 0;
    const remainingDays =
      inv.status === InvestmentStatus.COMPLETED || inv.status === InvestmentStatus.MATURED
        ? 0
        : Math.max(0, Math.ceil((endMs - nowMs) / 86_400_000));

    // Remaining unsettled projected yield for this investment
    const remainingScheduledYield = Prisma.Decimal.max(
      new Prisma.Decimal(0),
      expReturn.minus(accrued),
    );
    const estimatedSettlement = inv.principalAmount.plus(remainingScheduledYield);
    const invTodayYield = todayMap.get(inv.id) ?? new Prisma.Decimal(0);

    return {
      id: inv.id,
      investmentUid: inv.investmentUid,
      planCode: inv.plan?.code || null,
      planName: inv.plan?.name || 'Fixed Period Investment',
      principalAmount: inv.principalAmount.toFixed(2),
      totalReturnRate: totalRate.toFixed(2),
      indicativeMinRate: inv.plan?.indicativeMinRate ? inv.plan.indicativeMinRate.toFixed(2) : null,
      indicativeMaxRate: inv.plan?.indicativeMaxRate ? inv.plan.indicativeMaxRate.toFixed(2) : null,
      expectedTotalReturn: expReturn.toFixed(2),
      accruedEarnings: accrued.toFixed(2),
      todayYield: invTodayYield.toFixed(2),
      yieldSchedule: mode,
      totalCalendarDays,
      totalEligibleDays,
      completedEligibleDays,
      remainingEligibleDays,
      excludedWeekendDays: spanCounts.excludedWeekendDaysCount,
      nextYieldAt: inv.nextYieldAt ? inv.nextYieldAt.toISOString() : null,
      startDate: inv.startDate.toISOString(),
      maturityDate: inv.maturityDate.toISOString(),
      remainingDays,
      completionPct,
      status: inv.status,
      estimatedSettlement: estimatedSettlement.toFixed(2),
    };
  });

  const upcomingMaturities = enrichedInvestments
    .filter((i) => i.status === InvestmentStatus.ACTIVE || i.status === InvestmentStatus.MATURED)
    .sort((a, b) => new Date(a.maturityDate).getTime() - new Date(b.maturityDate).getTime())
    .slice(0, 4)
    .map((i) => ({
      id: i.id,
      investmentUid: i.investmentUid,
      planName: i.planName,
      principalAmount: i.principalAmount,
      maturityDate: i.maturityDate,
      remainingDays: i.remainingDays,
      accruedEarnings: i.accruedEarnings,
      estimatedSettlement: i.estimatedSettlement,
      completionPct: i.completionPct,
      status: i.status,
      maturingSoon: i.remainingDays <= 7,
    }));

  // Mutually exclusive allocation categories (settled earnings already inside Available Balance are not counted twice)
  const rawSlices = [
    {
      key: 'available',
      label: 'Available Wallet Balance',
      dec: available,
      color: '#38bdf8',
      description: 'Includes withdrawable principal and settled earnings',
    },
    {
      key: 'invested',
      label: 'Locked Investment Capital',
      dec: investedWallet,
      color: '#f5b82e',
      description: 'Active capital deployed across period plans',
    },
    ...(lockedEscrow.gt(0)
      ? [
          {
            key: 'escrow',
            label: 'Pending Settlement Escrow',
            dec: lockedEscrow,
            color: '#a78bfa',
            description: 'Funds reserved for in-flight withdrawals',
          },
        ]
      : []),
  ];

  const totalNum = Number(portfolioValue.toFixed(8));
  const allocationSummary = rawSlices.map((s) => {
    const val = Number(s.dec.toFixed(8));
    const pct = totalNum > 0 ? Number(((val / totalNum) * 100).toFixed(2)) : 0;
    return {
      key: s.key,
      label: s.label,
      amount: s.dec.toFixed(2),
      pct,
      color: s.color,
      description: s.description,
    };
  });

  // 7-day actual yield bar array
  const sevenDayMap = new Map<string, number>();
  for (const row of sevenDayGrouped) {
    sevenDayMap.set(String(row.dayKey), Number(Number(row.totalAmt || 0).toFixed(2)));
  }
  const sevenDayBars: Array<{ date: string; label: string; amount: number; isWeekend: boolean }> =
    [];
  for (let i = 6; i >= 0; i -= 1) {
    const d = addUtcDays(todayStart, -i);
    const dk = utcDateKey(d);
    sevenDayBars.push({
      date: dk,
      label: dk.slice(5),
      amount: sevenDayMap.get(dk) ?? 0,
      isWeekend: isWeekendDateInTimezone(new Date(`${dk}T12:00:00.000Z`), tz),
    });
  }

  const deployedNum = Number(deployedBaseSum.toFixed(8));
  const totalEarnNum = Number(totalEarningsDec.toFixed(8));
  const overallReturnPct =
    deployedNum > 0 ? Number(((totalEarnNum / deployedNum) * 100).toFixed(2)) : 0;

  const yNum = Number(yesterdayYieldDec.toFixed(8));
  const tNum = Number(todayYieldDec.toFixed(8));
  const dailyYieldChangePct =
    Math.abs(yNum) > 0.0001 ? Number((((tNum - yNum) / Math.abs(yNum)) * 100).toFixed(1)) : null;

  const projectedRemainingReturn = Prisma.Decimal.max(
    new Prisma.Decimal(0),
    expectedMaturityReturn.minus(activeSettledSum),
  );

  // Advance default next scheduled cron timestamp to next weekday 12:00 PM IST when active plans exist
  let nextScheduledIso: string | null = nextScheduleRow?.scheduledDate
    ? nextScheduleRow.scheduledDate.toISOString()
    : null;
  if (!nextScheduledIso && activeCount > 0) {
    const nowRef = new Date();
    let cal = getCalendarPartsInTimezone(nowRef, tz);
    let candidate = buildLocalTimeInTimezone(
      cal.year,
      cal.month,
      cal.day,
      DAILY_YIELD_HOUR_LOCAL,
      DAILY_YIELD_MINUTE_LOCAL,
      0,
      tz,
    );
    if (candidate.getTime() <= nowRef.getTime()) {
      cal = addCalendarDaysToDateParts(cal.year, cal.month, cal.day, 1);
      candidate = buildLocalTimeInTimezone(
        cal.year,
        cal.month,
        cal.day,
        DAILY_YIELD_HOUR_LOCAL,
        DAILY_YIELD_MINUTE_LOCAL,
        0,
        tz,
      );
    }
    for (
      let guard = 0;
      guard < 7 && activeWeekdayCount > 0 && isWeekendDateInTimezone(candidate, tz);
      guard += 1
    ) {
      cal = addCalendarDaysToDateParts(cal.year, cal.month, cal.day, 1);
      candidate = buildLocalTimeInTimezone(
        cal.year,
        cal.month,
        cal.day,
        DAILY_YIELD_HOUR_LOCAL,
        DAILY_YIELD_MINUTE_LOCAL,
        0,
        tz,
      );
    }
    nextScheduledIso = candidate.toISOString();
  }

  const processingStatus: ConsolidatedPortfolioOverview['dailyYieldSummary']['processingStatus'] =
    activeCount === 0
      ? 'NO_ACTIVE_PLANS'
      : weekendNow && activeWeekdayCount > 0 && Number(todayYieldDec) === 0
        ? 'WEEKEND_BREAK'
        : lastYieldRow?.creditedAt && lastYieldRow.creditedAt >= todayStart
          ? 'ACTIVE'
          : 'SCHEDULED';

  const payload: ConsolidatedPortfolioOverview = {
    asset: 'USDT',
    portfolioValue: portfolioValue.toFixed(2),
    availableBalance: available.toFixed(2),
    availablePrincipal: availablePrincipal.toFixed(2),
    availableProfit: availableProfit.toFixed(2),
    investedCapital: investedWallet.toFixed(2),
    lockedEscrowBalance: lockedEscrow.toFixed(2),
    todayYield: todayYieldDec.toFixed(2),
    yesterdayYield: yesterdayYieldDec.toFixed(2),
    dailyYieldChangePct,
    totalEarnings: totalEarningsDec.toFixed(2),
    overallReturnPct,
    expectedMaturityReturn: expectedMaturityReturn.toFixed(2),
    projectedRemainingReturn: projectedRemainingReturn.toFixed(2),
    pendingDeposits: (pendingDepAgg._sum.requestedAmount ?? new Prisma.Decimal(0)).toFixed(2),
    pendingDepositsCount: pendingDepAgg._count.id,
    pendingWithdrawals: (pendingWdrAgg._sum.amount ?? new Prisma.Decimal(0)).toFixed(2),
    pendingWithdrawalsCount: pendingWdrAgg._count.id,
    activeInvestmentsCount: activeCount,
    maturedCount,
    completedCount,
    totalInvestmentsCount: investments.length,
    allocationSummary,
    dailyYieldSummary: {
      todayYield: todayYieldDec.toFixed(2),
      yesterdayYield: yesterdayYieldDec.toFixed(2),
      weekYield: weekYieldDec.toFixed(2),
      monthYield: monthYieldDec.toFixed(2),
      lastCreditedAt: lastYieldRow?.creditedAt ? lastYieldRow.creditedAt.toISOString() : null,
      nextScheduledAt: nextScheduledIso,
      processingStatus,
      isWeekendNow: weekendNow,
      businessTimezone: tz,
      weekendStatusMessage: weekendNow ? 'Weekend Break – Yield credits resume on Monday.' : null,
      yieldScheduleLabel:
        activeWeekdayCount > 0 || activeCount === 0 ? 'Monday–Friday' : 'Monday–Sunday',
      sevenDayBars,
    },
    recentInvestments: enrichedInvestments,
    upcomingMaturities,
    lastUpdatedAt: now.toISOString(),
  };

  setBoundedCache(overviewCache, userId, payload);
  return payload;
}

export async function getPortfolioPerformanceSeries(
  prisma: PrismaClient,
  userId: string,
  rangeRaw = '30d',
) {
  const range = ['7d', '30d', '90d', '1y', 'all'].includes(rangeRaw) ? rangeRaw : '30d';
  const cacheKey = `${userId}:${range}`;
  const cached = getFreshCache(performanceCache, cacheKey);
  if (cached) return cached;

  const now = new Date();
  const tz = getConfiguredBusinessTimezone();
  const weekendNow = isWeekendDateInTimezone(now, tz);
  const todayStart = startOfUtcDay(now);
  let startDate: Date;
  if (range === '7d') startDate = addUtcDays(todayStart, -6);
  else if (range === '30d') startDate = addUtcDays(todayStart, -29);
  else if (range === '90d') startDate = addUtcDays(todayStart, -89);
  else if (range === '1y') startDate = addUtcDays(todayStart, -364);
  else startDate = new Date('2020-01-01T00:00:00.000Z');

  // Database-level aggregations grouped by UTC day (prevents fetching raw row dumps)
  const [ledgerDaily, baselineLedger, earningsBeforeStart, yieldDaily, firstActivity, overview] =
    await Promise.all([
      prisma.$queryRaw<
        Array<{
          dayKey: string;
          endBalance: Prisma.Decimal | string | number;
          depositNet: Prisma.Decimal | string | number;
          withdrawalNet: Prisma.Decimal | string | number;
          investmentNet: Prisma.Decimal | string | number;
          adjustmentNet: Prisma.Decimal | string | number;
        }>
      >`
        SELECT
          DATE_FORMAT(le.created_at, '%Y-%m-%d') AS dayKey,
          CAST(SUBSTRING_INDEX(GROUP_CONCAT(le.balance_after ORDER BY le.created_at DESC, le.id DESC), ',', 1) AS DECIMAL(24,8)) AS endBalance,
          COALESCE(SUM(CASE WHEN le.transaction_type = 'DEPOSIT' AND le.direction = 'CREDIT' THEN le.amount ELSE 0 END), 0) AS depositNet,
          COALESCE(SUM(CASE WHEN le.transaction_type = 'WITHDRAWAL' THEN le.amount ELSE 0 END), 0) AS withdrawalNet,
          COALESCE(SUM(CASE WHEN le.transaction_type = 'VAULT_ALLOCATION' THEN le.amount ELSE 0 END), 0) AS investmentNet,
          COALESCE(SUM(CASE WHEN le.transaction_type = 'ADJUSTMENT' THEN -le.amount ELSE 0 END), 0) AS adjustmentNet
        FROM ledger_entries le
        WHERE le.user_id = ${userId} AND le.created_at >= ${startDate}
        GROUP BY dayKey
        ORDER BY dayKey ASC
      `,
      prisma.ledgerEntry.findFirst({
        where: { userId, createdAt: { lt: startDate } },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: { balanceAfter: true },
      }),
      prisma.interestRecord.aggregate({
        where: { userId, creditedAt: { lt: startDate } },
        _sum: { amount: true },
      }),
      prisma.$queryRaw<Array<{ dayKey: string; yieldAmt: Prisma.Decimal | string | number }>>`
        SELECT
          DATE_FORMAT(credited_at, '%Y-%m-%d') AS dayKey,
          COALESCE(SUM(amount), 0) AS yieldAmt
        FROM interest_records
        WHERE user_id = ${userId} AND credited_at >= ${startDate}
        GROUP BY dayKey
        ORDER BY dayKey ASC
      `,
      range === 'all'
        ? prisma.ledgerEntry.findFirst({
            where: { userId },
            orderBy: { createdAt: 'asc' },
            select: { createdAt: true },
          })
        : Promise.resolve(null),
      getConsolidatedPortfolioOverview(prisma, userId),
    ]);

  let effectiveStart = startDate;
  if (range === 'all') {
    effectiveStart = firstActivity?.createdAt
      ? startOfUtcDay(firstActivity.createdAt)
      : addUtcDays(todayStart, -29);
  }

  const ledgerByDay = new Map<
    string,
    {
      endBalance: number;
      depositNet: number;
      withdrawalNet: number;
      investmentNet: number;
      adjustmentNet: number;
    }
  >();
  for (const row of ledgerDaily) {
    ledgerByDay.set(String(row.dayKey), {
      endBalance: Number(row.endBalance || 0),
      depositNet: Number(row.depositNet || 0),
      withdrawalNet: Number(row.withdrawalNet || 0),
      investmentNet: Number(row.investmentNet || 0),
      adjustmentNet: Number(row.adjustmentNet || 0),
    });
  }

  const yieldByDay = new Map<string, number>();
  for (const row of yieldDaily) {
    yieldByDay.set(String(row.dayKey), Number(row.yieldAmt || 0));
  }

  let runningBalance = Number(baselineLedger?.balanceAfter ?? 0);
  let runningEarnings = Number(earningsBeforeStart._sum.amount ?? 0);

  const totalDays = Math.max(
    1,
    Math.min(730, Math.round((todayStart.getTime() - effectiveStart.getTime()) / 86_400_000) + 1),
  );
  const series: Array<{
    date: string;
    label: string;
    isWeekend: boolean;
    portfolioValue: number;
    accumulatedEarnings: number;
    dailyYield: number;
    depositAmount: number;
    withdrawalAmount: number;
    adjustmentAmount: number;
    eventTag: string | null;
  }> = [];

  for (let i = 0; i < totalDays; i += 1) {
    const curDate = addUtcDays(effectiveStart, i);
    const dk = utcDateKey(curDate);
    const isWeekend = isWeekendDateInTimezone(new Date(`${dk}T12:00:00.000Z`), tz);
    const lDay = ledgerByDay.get(dk);
    const yDay = Number((yieldByDay.get(dk) ?? 0).toFixed(2));

    if (lDay) {
      runningBalance = Number(lDay.endBalance.toFixed(2));
    }
    runningEarnings = Number((runningEarnings + yDay).toFixed(2));

    const deposits = lDay ? Number(lDay.depositNet.toFixed(2)) : 0;
    const withdrawals = lDay ? Number(lDay.withdrawalNet.toFixed(2)) : 0;
    const adjustments = lDay ? Number(lDay.adjustmentNet.toFixed(2)) : 0;

    const tags: string[] = [];
    if (deposits > 0) tags.push(`Deposit +${deposits.toFixed(2)}`);
    if (withdrawals > 0) tags.push(`Withdrawal -${withdrawals.toFixed(2)}`);
    if (yDay !== 0) tags.push(`Yield ${yDay >= 0 ? '+' : ''}${yDay.toFixed(2)}`);
    if (isWeekend && tags.length === 0) tags.push('Weekend Break (Yields Paused)');

    series.push({
      date: dk,
      label: dk.slice(5),
      isWeekend,
      portfolioValue:
        i === totalDays - 1 && Number(overview.portfolioValue) > 0 && runningBalance === 0
          ? Number(overview.portfolioValue)
          : runningBalance,
      accumulatedEarnings: runningEarnings,
      dailyYield: yDay,
      depositAmount: deposits,
      withdrawalAmount: withdrawals,
      adjustmentAmount: adjustments,
      eventTag: tags.length > 0 ? tags.join(' · ') : null,
    });
  }

  // Ensure final day reflects confirmed wallet equity & exact realised total earnings
  if (series.length > 0) {
    series[series.length - 1].portfolioValue = Number(overview.portfolioValue);
    series[series.length - 1].accumulatedEarnings = Number(overview.totalEarnings);
  }

  const result = {
    range,
    isWeekendNow: weekendNow,
    businessTimezone: tz,
    portfolioValue: overview.portfolioValue,
    totalRealisedReturn: overview.totalEarnings,
    realisedReturnPct: overview.overallReturnPct,
    series,
  };

  setBoundedCache(performanceCache, cacheKey, result);
  return result;
}

export async function getPortfolioUnifiedActivity(
  prisma: PrismaClient,
  userId: string,
  options: { filter?: string; page?: number; limit?: number } = {},
) {
  const filter = (options.filter || 'all').toLowerCase();
  const limit = Math.max(1, Math.min(25, Number(options.limit || 5)));
  const page = Math.max(1, Number(options.page || 1));
  const cacheKey = `${userId}:${filter}:${page}:${limit}`;
  const cached = getFreshCache(activityCache, cacheKey);
  if (cached) return cached;

  type UnifiedItem = {
    uid: string;
    category: 'deposits' | 'withdrawals' | 'yields' | 'investments' | 'settlements';
    typeLabel: string;
    amount: string;
    direction: 'CREDIT' | 'DEBIT' | 'NEUTRAL';
    asset: string;
    status: string;
    createdAt: string;
    href: string;
  };

  const perSourceTake = filter === 'all' ? Math.max(limit * 2, 10) : page * limit + 5;

  const [deposits, withdrawals, yields, investments, settlements] = await Promise.all([
    filter === 'all' || filter === 'deposits'
      ? prisma.deposit.findMany({
          where: { userId },
          orderBy: { createdAt: 'desc' },
          take: perSourceTake,
          select: {
            depositUid: true,
            requestedAmount: true,
            verifiedAmount: true,
            token: true,
            status: true,
            createdAt: true,
          },
        })
      : Promise.resolve([]),
    filter === 'all' || filter === 'withdrawals'
      ? prisma.withdrawal.findMany({
          where: { userId },
          orderBy: { createdAt: 'desc' },
          take: perSourceTake,
          select: {
            withdrawalUid: true,
            amount: true,
            asset: true,
            status: true,
            createdAt: true,
          },
        })
      : Promise.resolve([]),
    filter === 'all' || filter === 'yields'
      ? prisma.interestRecord.findMany({
          where: { userId },
          orderBy: { creditedAt: 'desc' },
          take: perSourceTake,
          select: {
            interestUid: true,
            amount: true,
            entryType: true,
            dayNumber: true,
            status: true,
            creditedAt: true,
            investment: { select: { investmentUid: true } },
          },
        })
      : Promise.resolve([]),
    filter === 'all' || filter === 'investments'
      ? prisma.investment.findMany({
          where: { userId },
          orderBy: { createdAt: 'desc' },
          take: perSourceTake,
          select: {
            investmentUid: true,
            principalAmount: true,
            asset: true,
            status: true,
            createdAt: true,
            plan: { select: { name: true } },
          },
        })
      : Promise.resolve([]),
    filter === 'all' || filter === 'settlements'
      ? prisma.ledgerEntry.findMany({
          where: {
            userId,
            transactionType: {
              in: [LedgerTransactionType.PRINCIPAL_RELEASE, LedgerTransactionType.REFUND],
            },
          },
          orderBy: { createdAt: 'desc' },
          take: perSourceTake,
          select: {
            ledgerUid: true,
            transactionType: true,
            amount: true,
            asset: true,
            referenceId: true,
            createdAt: true,
          },
        })
      : Promise.resolve([]),
  ]);

  const mapDepStatus = (s: string) => {
    if (s === 'APPROVED') return 'COMPLETED';
    if (s === 'REJECTED' || s === 'EXPIRED') return s;
    if (s === 'UNDER_REVIEW' || s === 'BLOCKCHAIN_DETECTED' || s === 'PAYMENT_SUBMITTED')
      return 'PROCESSING';
    return 'PENDING';
  };
  const mapWdrStatus = (s: string) => {
    if (s === 'COMPLETED') return 'COMPLETED';
    if (s === 'REJECTED') return 'REJECTED';
    if (s === 'FAILED') return 'FAILED';
    if (s === 'APPROVED' || s === 'PROCESSING') return 'PROCESSING';
    return 'PENDING';
  };

  const merged: UnifiedItem[] = [
    ...deposits.map((d) => ({
      uid: d.depositUid,
      category: 'deposits' as const,
      typeLabel: 'USDT Deposit',
      amount: (d.verifiedAmount ?? d.requestedAmount).toFixed(2),
      direction: 'CREDIT' as const,
      asset: d.token || 'USDT',
      status: mapDepStatus(d.status),
      createdAt: d.createdAt.toISOString(),
      href: `/deposit/${d.depositUid}`,
    })),
    ...withdrawals.map((w) => ({
      uid: w.withdrawalUid,
      category: 'withdrawals' as const,
      typeLabel: 'USDT Withdrawal',
      amount: w.amount.toFixed(2),
      direction: 'DEBIT' as const,
      asset: w.asset || 'USDT',
      status: mapWdrStatus(w.status),
      createdAt: w.createdAt.toISOString(),
      href: '/withdraw',
    })),
    ...yields.map((y) => {
      const amtDec = new Prisma.Decimal(y.amount);
      return {
        uid: y.interestUid,
        category: 'yields' as const,
        typeLabel: amtDec.lt(0)
          ? 'Yield Adjustment'
          : y.dayNumber
            ? `Daily Yield (Day ${y.dayNumber})`
            : 'Yield Credit',
        amount: amtDec.abs().toFixed(2),
        direction: amtDec.lt(0) ? ('DEBIT' as const) : ('CREDIT' as const),
        asset: 'USDT',
        status: y.status === 'FAILED' ? 'FAILED' : 'COMPLETED',
        createdAt: y.creditedAt.toISOString(),
        href: y.investment?.investmentUid
          ? `/investments/${y.investment.investmentUid}`
          : '/interest-history',
      };
    }),
    ...investments.map((inv) => ({
      uid: inv.investmentUid,
      category: 'investments' as const,
      typeLabel: inv.plan?.name ? `Invested · ${inv.plan.name}` : 'Plan Allocation',
      amount: inv.principalAmount.toFixed(2),
      direction: 'NEUTRAL' as const,
      asset: inv.asset || 'USDT',
      status:
        inv.status === 'CANCELLED' ? 'FAILED' : inv.status === 'ACTIVE' ? 'ACTIVE' : 'COMPLETED',
      createdAt: inv.createdAt.toISOString(),
      href: `/investments/${inv.investmentUid}`,
    })),
    ...settlements.map((st) => ({
      uid: st.ledgerUid,
      category: 'settlements' as const,
      typeLabel:
        st.transactionType === LedgerTransactionType.PRINCIPAL_RELEASE
          ? `Maturity Settlement (${st.referenceId})`
          : `Refund Settlement (${st.referenceId})`,
      amount: st.amount.toFixed(2),
      direction: 'CREDIT' as const,
      asset: st.asset || 'USDT',
      status: 'COMPLETED',
      createdAt: st.createdAt.toISOString(),
      href: '/transactions',
    })),
  ].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  const startIdx = (page - 1) * limit;
  const result = {
    filter,
    items: merged.slice(startIdx, startIdx + limit),
    totalRecords: merged.length,
    page,
    limit,
  };

  setBoundedCache(activityCache, cacheKey, result);
  return result;
}

export async function searchUserPortalContent(
  prisma: PrismaClient,
  userId: string,
  queryRaw: string,
) {
  const q = queryRaw.trim();
  if (!q) {
    return { plans: [], investments: [], deposits: [], withdrawals: [], yields: [] };
  }

  const [plans, investments, deposits, withdrawals, yields] = await Promise.all([
    prisma.investmentPlan.findMany({
      where: {
        isActive: true,
        isArchived: false,
        OR: [{ name: { contains: q } }, { code: { contains: q } }],
      },
      take: 4,
      select: { code: true, name: true, durationDays: true, totalReturnRate: true },
    }),
    prisma.investment.findMany({
      where: {
        userId,
        OR: [{ investmentUid: { contains: q } }, { plan: { is: { name: { contains: q } } } }],
      },
      take: 5,
      orderBy: { createdAt: 'desc' },
      select: {
        investmentUid: true,
        principalAmount: true,
        status: true,
        plan: { select: { name: true } },
      },
    }),
    prisma.deposit.findMany({
      where: { userId, depositUid: { contains: q } },
      take: 4,
      orderBy: { createdAt: 'desc' },
      select: { depositUid: true, requestedAmount: true, status: true },
    }),
    prisma.withdrawal.findMany({
      where: { userId, withdrawalUid: { contains: q } },
      take: 4,
      orderBy: { createdAt: 'desc' },
      select: { withdrawalUid: true, amount: true, status: true },
    }),
    prisma.interestRecord.findMany({
      where: {
        userId,
        OR: [{ interestUid: { contains: q } }, { periodKey: { contains: q } }],
      },
      take: 4,
      orderBy: { creditedAt: 'desc' },
      select: { interestUid: true, amount: true, periodKey: true },
    }),
  ]);

  return {
    plans: plans.map((p) => ({
      uid: p.code,
      title: p.name,
      subtitle: `${p.durationDays} Days · ${Number(p.totalReturnRate || 0).toFixed(2)}% Return`,
      href: `/plans?highlight=${encodeURIComponent(p.code)}`,
    })),
    investments: investments.map((i) => ({
      uid: i.investmentUid,
      title: `${i.investmentUid} (${i.plan?.name || 'Plan'})`,
      subtitle: `${i.principalAmount.toFixed(2)} USDT · ${i.status}`,
      href: `/investments/${i.investmentUid}`,
    })),
    deposits: deposits.map((d) => ({
      uid: d.depositUid,
      title: d.depositUid,
      subtitle: `Deposit ${d.requestedAmount.toFixed(2)} USDT · ${d.status}`,
      href: `/deposit/${d.depositUid}`,
    })),
    withdrawals: withdrawals.map((w) => ({
      uid: w.withdrawalUid,
      title: w.withdrawalUid,
      subtitle: `Withdrawal ${w.amount.toFixed(2)} USDT · ${w.status}`,
      href: '/withdraw',
    })),
    yields: yields.map((y) => ({
      uid: y.interestUid,
      title: y.interestUid,
      subtitle: `${Number(y.amount) >= 0 ? '+' : ''}${y.amount.toFixed(2)} USDT (${y.periodKey})`,
      href: '/interest-history',
    })),
  };
}
