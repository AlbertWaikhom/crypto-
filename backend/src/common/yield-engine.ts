import {
  InterestCalculationModel,
  InvestmentStatus,
  LedgerDirection,
  LedgerTransactionType,
  Prisma,
  PrismaClient,
  PrismaTransactionClient,
} from '@navrix/database';
import { AuditAction, NotificationEventType } from '@navrix/types';
import { invalidateUserPortfolioCache } from './portfolio-analytics';

export type YieldScheduleMode = 'WEEKDAYS_ONLY' | 'EVERY_DAY';

export interface GeneratedScheduleItem {
  dayNumber: number;
  scheduledDate: Date;
  periodKey: string;
  scheduledRate: Prisma.Decimal;
  scheduledAmount: Prisma.Decimal;
  entryType: 'SCHEDULED_ALLOCATION' | 'NEGATIVE_ADJUSTMENT' | 'FINAL_RECONCILIATION';
}

export function getConfiguredBusinessTimezone(): string {
  return (process.env.YIELD_BUSINESS_TIMEZONE || 'UTC').trim() || 'UTC';
}

export function normalizeYieldScheduleMode(raw?: unknown): YieldScheduleMode {
  return String(raw || '')
    .trim()
    .toUpperCase() === 'EVERY_DAY'
    ? 'EVERY_DAY'
    : 'WEEKDAYS_ONLY';
}

const weekdayFormatterCache = new Map<string, Intl.DateTimeFormat>();
function getWeekdayShortInTz(date: Date, timeZone = getConfiguredBusinessTimezone()): string {
  let fmt = weekdayFormatterCache.get(timeZone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short' });
    weekdayFormatterCache.set(timeZone, fmt);
  }
  return fmt.format(date);
}

export function isWeekendDateInTimezone(
  date: Date,
  timeZone = getConfiguredBusinessTimezone(),
): boolean {
  const wd = getWeekdayShortInTz(date, timeZone);
  return wd === 'Sat' || wd === 'Sun';
}

export function isEligibleYieldDay(
  date: Date,
  scheduleMode: YieldScheduleMode,
  timeZone = getConfiguredBusinessTimezone(),
): boolean {
  if (scheduleMode === 'EVERY_DAY') return true;
  return !isWeekendDateInTimezone(date, timeZone);
}

/**
 * Dynamically enumerates eligible yield distribution dates across [startDate + 1d .. startDate + durationDays]
 * keeping the calendar maturity duration unchanged while skipping Saturdays & Sundays when WEEKDAYS_ONLY.
 */
export function countWeekdayAndWeekendDays(
  startDate: Date,
  durationDays: number,
  scheduleMode: YieldScheduleMode = 'WEEKDAYS_ONLY',
  timeZone = getConfiguredBusinessTimezone(),
): {
  totalCalendarDays: number;
  eligibleDates: Date[];
  eligibleDaysCount: number;
  excludedWeekendDaysCount: number;
  lastEligibleDate: Date | null;
} {
  const duration = Math.max(1, Math.round(durationDays));
  const eligibleDates: Date[] = [];
  let excludedWeekendDaysCount = 0;

  for (let offset = 1; offset <= duration; offset++) {
    const candidate = new Date(startDate.getTime() + offset * 86_400_000);
    if (isEligibleYieldDay(candidate, scheduleMode, timeZone)) {
      eligibleDates.push(candidate);
    } else {
      excludedWeekendDaysCount += 1;
    }
  }

  return {
    totalCalendarDays: duration,
    eligibleDates,
    eligibleDaysCount: eligibleDates.length,
    excludedWeekendDaysCount,
    lastEligibleDate: eligibleDates.length > 0 ? eligibleDates[eligibleDates.length - 1] : null,
  };
}

export interface YieldEngineCallbacks {
  nextReadableUid: (
    tx: PrismaTransactionClient | PrismaClient,
    prefix: 'LED' | 'INT' | 'YRUN',
    includeDate?: boolean,
  ) => Promise<string>;
  lockUserWallet: (tx: PrismaTransactionClient, userId: string, asset?: string) => Promise<any>;
  recordAudit: (
    params: {
      adminId?: string | null;
      actorRole?: string | null;
      action: string;
      targetType: string;
      targetId: string;
      oldValue?: unknown;
      newValue?: unknown;
      ipAddress?: string | null;
      userAgent?: string | null;
      requestId?: string | null;
    },
    tx?: PrismaTransactionClient,
  ) => Promise<unknown>;
  notifyUser: (
    params: {
      userId: string;
      eventType: string;
      title: string;
      message: string;
      metadata?: Record<string, unknown>;
    },
    tx?: PrismaTransactionClient,
  ) => Promise<unknown>;
  sendYieldEmail?: (params: {
    to: string;
    name: string;
    investmentUid: string;
    planName: string;
    dayNumber: number | null;
    durationDays: number;
    amount: string;
    ratePct: string;
    isAdjustment: boolean;
    totalSettled: string;
    periodKey: string;
  }) => Promise<void>;
}

function roundDecimal(value: Prisma.Decimal | number | string, decimals: number): Prisma.Decimal {
  return new Prisma.Decimal(value).toDecimalPlaces(decimals, Prisma.Decimal.ROUND_HALF_UP);
}

/**
 * Builds an illustrative variable daily allocation schedule across eligible processing days
 * (skipping Saturdays & Sundays when configured as WEEKDAYS_ONLY) where the cumulative sum
 * reconciles on the final eligible day to match totalReturnRate and expectedTotalReturn exactly.
 */
export function generateVariableDailySchedule(params: {
  durationDays: number;
  totalReturnRate: Prisma.Decimal | number | string;
  principalAmount: Prisma.Decimal | number | string;
  startDate: Date;
  yieldSchedule?: YieldScheduleMode;
  timezone?: string;
  customDailyRates?: number[] | null;
}): {
  expectedTotalReturn: Prisma.Decimal;
  items: GeneratedScheduleItem[];
  eligibleDaysCount: number;
  excludedWeekendDaysCount: number;
  totalCalendarDays: number;
  yieldSchedule: YieldScheduleMode;
} {
  const tz = params.timezone || getConfiguredBusinessTimezone();
  const scheduleMode = normalizeYieldScheduleMode(params.yieldSchedule);
  const { totalCalendarDays, eligibleDates, eligibleDaysCount, excludedWeekendDaysCount } =
    countWeekdayAndWeekendDays(params.startDate, params.durationDays, scheduleMode, tz);

  const totalRateDec = roundDecimal(params.totalReturnRate || 0, 4);
  const principalDec = roundDecimal(params.principalAmount || 0, 8);
  const expectedTotalReturn = roundDecimal(principalDec.mul(totalRateDec).div(100), 8);

  if (eligibleDaysCount === 0) {
    return {
      expectedTotalReturn: new Prisma.Decimal(0),
      items: [],
      eligibleDaysCount: 0,
      excludedWeekendDaysCount,
      totalCalendarDays,
      yieldSchedule: scheduleMode,
    };
  }

  if (eligibleDaysCount === 1) {
    const entryType = totalRateDec.lt(0) ? 'NEGATIVE_ADJUSTMENT' : 'FINAL_RECONCILIATION';
    return {
      expectedTotalReturn,
      eligibleDaysCount,
      excludedWeekendDaysCount,
      totalCalendarDays,
      yieldSchedule: scheduleMode,
      items: [
        {
          dayNumber: 1,
          scheduledDate: eligibleDates[0],
          periodKey: 'DAY-001',
          scheduledRate: totalRateDec,
          scheduledAmount: expectedTotalReturn,
          entryType,
        },
      ],
    };
  }

  const dailyRates: Prisma.Decimal[] = [];

  if (
    Array.isArray(params.customDailyRates) &&
    params.customDailyRates.length === eligibleDaysCount &&
    params.customDailyRates.every((r) => Number.isFinite(Number(r)))
  ) {
    let runningRate = new Prisma.Decimal(0);
    for (let i = 0; i < eligibleDaysCount - 1; i++) {
      const r = roundDecimal(params.customDailyRates[i], 4);
      dailyRates.push(r);
      runningRate = runningRate.plus(r);
    }
    dailyRates.push(roundDecimal(totalRateDec.minus(runningRate), 4));
  } else if (totalRateDec.eq(0)) {
    for (let i = 0; i < eligibleDaysCount; i++) {
      dailyRates.push(new Prisma.Decimal(0));
    }
  } else {
    const totalNum = Number(totalRateDec.toFixed(4));
    const avgRate = totalNum / eligibleDaysCount;

    // Deterministic variable weight pattern across eligible processing days
    const rawWeights: number[] = [];
    for (let day = 1; day <= eligibleDaysCount; day++) {
      const isNegativeSlot =
        eligibleDaysCount >= 5 &&
        day >= 3 &&
        day <= eligibleDaysCount - 2 &&
        day % 6 === 3 &&
        totalNum > 0;
      if (isNegativeSlot) {
        rawWeights.push(-0.28);
      } else {
        const wave = Math.sin(day * 1.37) * 0.34 + Math.cos(day * 0.73) * 0.22;
        rawWeights.push(Math.max(0.45, 1.05 + wave));
      }
    }

    const weightSum = rawWeights.reduce((acc, w) => acc + w, 0) || eligibleDaysCount;
    let accumulatedRate = new Prisma.Decimal(0);

    for (let i = 0; i < eligibleDaysCount - 1; i++) {
      const targetRate = (rawWeights[i] / weightSum) * totalNum;
      const adjusted =
        rawWeights[i] > 0 && avgRate >= 0.05 ? Math.max(0.01, targetRate) : targetRate;
      const rateDec = roundDecimal(adjusted.toFixed(4), 4);
      dailyRates.push(rateDec);
      accumulatedRate = accumulatedRate.plus(rateDec);
    }

    const finalRate = roundDecimal(totalRateDec.minus(accumulatedRate), 4);
    dailyRates.push(finalRate);
  }

  const items: GeneratedScheduleItem[] = [];
  let runningAmount = new Prisma.Decimal(0);

  for (let i = 0; i < eligibleDaysCount; i++) {
    const dayNumber = i + 1;
    const isFinal = dayNumber === eligibleDaysCount;
    const rateDec = dailyRates[i];
    const amountDec = isFinal
      ? roundDecimal(expectedTotalReturn.minus(runningAmount), 8)
      : roundDecimal(principalDec.mul(rateDec).div(100), 8);

    runningAmount = runningAmount.plus(amountDec);

    const entryType: GeneratedScheduleItem['entryType'] = isFinal
      ? 'FINAL_RECONCILIATION'
      : rateDec.lt(0)
        ? 'NEGATIVE_ADJUSTMENT'
        : 'SCHEDULED_ALLOCATION';

    items.push({
      dayNumber,
      scheduledDate: eligibleDates[i],
      periodKey: `DAY-${String(dayNumber).padStart(3, '0')}`,
      scheduledRate: rateDec,
      scheduledAmount: amountDec,
      entryType,
    });
  }

  return {
    expectedTotalReturn,
    items,
    eligibleDaysCount,
    excludedWeekendDaysCount,
    totalCalendarDays,
    yieldSchedule: scheduleMode,
  };
}

/**
 * Parses plan custom daily rate array if configured, returning normalized rates or null.
 */
export function extractCustomDailyRates(jsonVal: unknown): number[] | null {
  if (!Array.isArray(jsonVal) || jsonVal.length === 0) return null;
  const nums = jsonVal.map((v) => Number(v));
  return nums.every((n) => Number.isFinite(n)) ? nums : null;
}

let schedulerSweeperInFlight = false;

/**
 * Atomically settles a single pending/failed InvestmentDailySchedule item using row-level
 * locking, exact Decimal arithmetic, idempotency protection, and wallet negative-carry tracking.
 */
export async function settleScheduleItemInternal(
  prisma: PrismaClient,
  scheduleId: string,
  callbacks: YieldEngineCallbacks,
  options: { allowWeekdayCatchupForMaturity?: boolean; evaluationDate?: Date } = {},
): Promise<{
  alreadySettled?: boolean;
  skippedWeekend?: boolean;
  settled: boolean;
  amount: Prisma.Decimal;
  userId?: string;
  investmentUid?: string;
}> {
  let emailPayload: Parameters<NonNullable<YieldEngineCallbacks['sendYieldEmail']>>[0] | null =
    null;
  const tz = getConfiguredBusinessTimezone();
  const evalNow = options.evaluationDate || new Date();

  const txResult = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM investment_daily_schedules WHERE id = ${scheduleId} FOR UPDATE`;
    const schedule = await tx.investmentDailySchedule.findUnique({
      where: { id: scheduleId },
      include: {
        investment: {
          include: {
            plan: { select: { name: true, durationDays: true, yieldSchedule: true } },
            user: { select: { id: true, email: true, name: true } },
          },
        },
      },
    });

    if (!schedule || !schedule.investment) {
      return { alreadySettled: true, settled: false, amount: new Prisma.Decimal(0) };
    }
    if (schedule.status === 'SETTLED') {
      return { alreadySettled: true, settled: false, amount: schedule.scheduledAmount };
    }

    const inv = schedule.investment;
    if (inv.status !== InvestmentStatus.ACTIVE && inv.status !== InvestmentStatus.MATURED) {
      await tx.investmentDailySchedule.update({
        where: { id: schedule.id },
        data: { status: 'SKIPPED', errorMessage: `Investment in status ${inv.status}` },
      });
      return { alreadySettled: true, settled: false, amount: new Prisma.Decimal(0) };
    }

    const snapObj = (inv.termsSnapshot || {}) as Record<string, unknown>;
    const scheduleMode = normalizeYieldScheduleMode(
      inv.yieldSchedule ?? snapObj.yieldSchedule ?? inv.plan?.yieldSchedule,
    );

    // Backend business-logic guard: never credit WEEKDAYS_ONLY items slated on Sat/Sun
    if (!isEligibleYieldDay(schedule.scheduledDate, scheduleMode, tz)) {
      await tx.investmentDailySchedule.update({
        where: { id: schedule.id },
        data: { status: 'SKIPPED', errorMessage: 'Weekend excluded (Mon-Fri yield schedule)' },
      });
      return { skippedWeekend: true, settled: false, amount: new Prisma.Decimal(0) };
    }

    // Prevent weekend yield execution on Saturday/Sunday unless finalizing prior eligible weekday catchup on weekend maturity
    if (
      scheduleMode === 'WEEKDAYS_ONLY' &&
      isWeekendDateInTimezone(evalNow, tz) &&
      !options.allowWeekdayCatchupForMaturity
    ) {
      return { skippedWeekend: true, settled: false, amount: new Prisma.Decimal(0) };
    }

    await tx.$queryRaw`SELECT id FROM investments WHERE id = ${inv.id} FOR UPDATE`;
    const freshInv = await tx.investment.findUniqueOrThrow({ where: { id: inv.id } });
    const wallet = await callbacks.lockUserWallet(tx, inv.userId, inv.asset || 'USDT');

    const scheduledAmt = roundDecimal(schedule.scheduledAmount, 8);
    const totalEquity = wallet.availableBalance
      .plus(wallet.lockedBalance)
      .plus(wallet.investedBalance);

    const idemKey = `yield:schedule:${schedule.id}`;
    const existingLedger = await tx.ledgerEntry.findUnique({
      where: { idempotencyKey: idemKey },
    });
    if (existingLedger) {
      await tx.investmentDailySchedule.update({
        where: { id: schedule.id },
        data: { status: 'SETTLED', settledAt: new Date(), errorMessage: null },
      });
      return { alreadySettled: true, settled: false, amount: scheduledAmt };
    }

    const carry = roundDecimal(wallet.profitAdjustmentCarry ?? 0, 8); // <= 0
    let ledgerEntry: any = null;
    let nextAvailBalance = wallet.availableBalance;
    let nextAvailProfit = wallet.availableProfit;
    let nextCarry = carry;

    if (scheduledAmt.gt(0)) {
      let offset = new Prisma.Decimal(0);
      if (carry.lt(0)) {
        offset = Prisma.Decimal.min(scheduledAmt, carry.abs());
      }
      const netWalletCredit = scheduledAmt.minus(offset);
      nextCarry = carry.plus(offset);

      if (netWalletCredit.gt(0)) {
        const ledgerUid = await callbacks.nextReadableUid(tx, 'LED', true);
        ledgerEntry = await tx.ledgerEntry.create({
          data: {
            ledgerUid,
            userId: inv.userId,
            walletId: wallet.id,
            transactionType: LedgerTransactionType.INTEREST,
            direction: LedgerDirection.CREDIT,
            asset: inv.asset || 'USDT',
            amount: netWalletCredit,
            balanceBefore: totalEquity,
            balanceAfter: totalEquity.plus(netWalletCredit),
            referenceType: 'INVESTMENT',
            referenceId: inv.investmentUid,
            idempotencyKey: idemKey,
            description: offset.gt(0)
              ? `Scheduled daily allocation Day ${schedule.dayNumber} (+${scheduledAmt.toFixed(2)} USDT, -${offset.toFixed(2)} prior adjustment recovery) for ${inv.investmentUid}`
              : `Scheduled daily allocation Day ${schedule.dayNumber} (+${scheduledAmt.toFixed(2)} USDT) for ${inv.investmentUid}`,
            createdById: null,
          },
        });
        nextAvailBalance = wallet.availableBalance.plus(netWalletCredit);
        nextAvailProfit = wallet.availableProfit.plus(netWalletCredit);
      }
    } else if (scheduledAmt.lt(0)) {
      const absLoss = scheduledAmt.abs();
      const withdrawableProfit = Prisma.Decimal.min(
        wallet.availableBalance,
        Prisma.Decimal.max(new Prisma.Decimal(0), wallet.availableProfit),
      );
      const absorbFromWallet = Prisma.Decimal.min(absLoss, withdrawableProfit);
      const unabsorbedDeficit = absLoss.minus(absorbFromWallet);

      if (absorbFromWallet.gt(0)) {
        const ledgerUid = await callbacks.nextReadableUid(tx, 'LED', true);
        ledgerEntry = await tx.ledgerEntry.create({
          data: {
            ledgerUid,
            userId: inv.userId,
            walletId: wallet.id,
            transactionType: LedgerTransactionType.ADJUSTMENT,
            direction: LedgerDirection.DEBIT,
            asset: inv.asset || 'USDT',
            amount: absorbFromWallet,
            balanceBefore: totalEquity,
            balanceAfter: totalEquity.minus(absorbFromWallet),
            referenceType: 'INVESTMENT',
            referenceId: inv.investmentUid,
            idempotencyKey: idemKey,
            description: `Scheduled yield adjustment Day ${schedule.dayNumber} (-${absLoss.toFixed(2)} USDT) for ${inv.investmentUid}`,
            createdById: null,
          },
        });
        nextAvailBalance = Prisma.Decimal.max(
          new Prisma.Decimal(0),
          wallet.availableBalance.minus(absorbFromWallet),
        );
        nextAvailProfit = Prisma.Decimal.max(
          new Prisma.Decimal(0),
          wallet.availableProfit.minus(absorbFromWallet),
        );
      }
      if (unabsorbedDeficit.gt(0)) {
        nextCarry = carry.minus(unabsorbedDeficit);
      }
    }

    await tx.wallet.update({
      where: { id: wallet.id },
      data: {
        availableBalance: nextAvailBalance,
        availableProfit: nextAvailProfit,
        profitAdjustmentCarry: nextCarry,
        version: { increment: 1 },
      },
    });

    const interestUid = await callbacks.nextReadableUid(tx, 'INT', true);
    const interestRecord = await tx.interestRecord.create({
      data: {
        interestUid,
        investmentId: inv.id,
        userId: inv.userId,
        scheduleId: schedule.id,
        periodKey: schedule.periodKey,
        dayNumber: schedule.dayNumber,
        entryType: schedule.entryType,
        isAutomated: true,
        calculationModel: InterestCalculationModel.DAILY,
        rateApplied: schedule.scheduledRate,
        principalSnapshot: freshInv.principalAmount,
        amount: scheduledAmt,
        ledgerEntryId: ledgerEntry?.id ?? null,
        status: 'CREDITED',
        description:
          schedule.entryType === 'FINAL_RECONCILIATION'
            ? `Final maturity yield reconciliation Day ${schedule.dayNumber} (${schedule.scheduledRate.gte(0) ? '+' : ''}${schedule.scheduledRate.toFixed(2)}%)`
            : schedule.entryType === 'NEGATIVE_ADJUSTMENT'
              ? `Scheduled negative yield adjustment Day ${schedule.dayNumber} (${schedule.scheduledRate.toFixed(2)}%)`
              : `Scheduled daily yield allocation Day ${schedule.dayNumber} (+${schedule.scheduledRate.toFixed(2)}%)`,
        createdById: null,
      },
    });

    const nextYieldNet = freshInv.accruedYieldNet.plus(scheduledAmt);
    const nextSettled = freshInv.settledEarnings.plus(scheduledAmt);
    const nextPending = await tx.investmentDailySchedule.findFirst({
      where: {
        investmentId: inv.id,
        dayNumber: { gt: schedule.dayNumber },
        status: 'PENDING',
      },
      orderBy: { dayNumber: 'asc' },
      select: { scheduledDate: true },
    });

    await tx.investment.update({
      where: { id: inv.id },
      data: {
        accruedYieldNet: nextYieldNet,
        settledEarnings: nextSettled,
        interestAmount: nextYieldNet,
        lastYieldDay: Math.max(freshInv.lastYieldDay, schedule.dayNumber),
        nextYieldAt: nextPending?.scheduledDate ?? null,
      },
    });

    const now = new Date();
    await tx.investmentDailySchedule.update({
      where: { id: schedule.id },
      data: {
        status: 'SETTLED',
        settledAt: now,
        attempts: { increment: 1 },
        errorMessage: null,
      },
    });

    await callbacks.recordAudit(
      {
        actorRole: 'SYSTEM_SCHEDULER',
        action: scheduledAmt.lt(0) ? AuditAction.YIELD_ADJUSTMENT : AuditAction.YIELD_ALLOCATED,
        targetType: 'INVESTMENT',
        targetId: inv.investmentUid,
        newValue: {
          interestUid,
          dayNumber: schedule.dayNumber,
          periodKey: schedule.periodKey,
          entryType: schedule.entryType,
          ratePct: schedule.scheduledRate.toFixed(4),
          amount: scheduledAmt.toFixed(8),
          cumulativeYield: nextYieldNet.toFixed(8),
          ledgerUid: ledgerEntry?.ledgerUid || null,
        },
      },
      tx,
    );

    const isNegative = scheduledAmt.lt(0);
    await callbacks.notifyUser(
      {
        userId: inv.userId,
        eventType: isNegative
          ? NotificationEventType.YIELD_ADJUSTMENT
          : NotificationEventType.YIELD_ALLOCATED,
        title: isNegative
          ? `Day ${schedule.dayNumber} Yield Adjustment`
          : `Day ${schedule.dayNumber} Daily Yield Allocated`,
        message: isNegative
          ? `${scheduledAmt.toFixed(2)} USDT (${schedule.scheduledRate.toFixed(2)}%) scheduled yield adjustment applied to ${inv.investmentUid}. Net cumulative yield: ${nextYieldNet.toFixed(2)} USDT.`
          : `+${scheduledAmt.toFixed(2)} USDT (+${schedule.scheduledRate.toFixed(2)}%) scheduled yield allocated for ${inv.investmentUid} (Day ${schedule.dayNumber}).`,
        metadata: {
          investmentUid: inv.investmentUid,
          interestUid,
          dayNumber: schedule.dayNumber,
          periodKey: schedule.periodKey,
          amount: scheduledAmt.toFixed(2),
        },
      },
      tx,
    );

    const snap = (freshInv.termsSnapshot || {}) as Record<string, unknown>;
    const durationDays = Number(inv.plan?.durationDays || snap.durationDays || 30);
    const planName = String(inv.plan?.name || snap.name || 'Investment Plan');

    if (inv.user?.email) {
      emailPayload = {
        to: inv.user.email,
        name: inv.user.name || 'Investor',
        investmentUid: inv.investmentUid,
        planName,
        dayNumber: schedule.dayNumber,
        durationDays,
        amount: `${scheduledAmt.gte(0) ? '+' : ''}${scheduledAmt.toFixed(2)}`,
        ratePct: `${schedule.scheduledRate.gte(0) ? '+' : ''}${schedule.scheduledRate.toFixed(2)}%`,
        isAdjustment: isNegative,
        totalSettled: nextYieldNet.toFixed(2),
        periodKey: schedule.periodKey,
      };
    }

    return {
      alreadySettled: false,
      settled: true,
      amount: scheduledAmt,
      userId: inv.userId,
      investmentUid: inv.investmentUid,
    };
  });

  if (emailPayload && callbacks.sendYieldEmail) {
    callbacks.sendYieldEmail(emailPayload).catch(() => undefined);
  }
  if (txResult.settled && txResult.userId) {
    invalidateUserPortfolioCache(txResult.userId);
  }

  return txResult;
}

/**
 * Runs a full automated daily yield distribution + recovery sweep across all due pending
 * or recoverable failed schedule items, logging a persistent YieldJobRun audit record.
 */
export async function runAutomatedYieldSweep(
  prisma: PrismaClient,
  callbacks: YieldEngineCallbacks,
  options: {
    triggerType: 'CRON_DAILY' | 'STARTUP_RECOVERY' | 'SWEEP_60S' | 'MANUAL_ADMIN_RUN';
    triggeredById?: string | null;
    processMaturities?: () => Promise<{ maturedCount: number; releasedCount: number }>;
    userIdFilter?: string;
  },
): Promise<{
  runUid: string | null;
  processedCount: number;
  settledCount: number;
  failedCount: number;
  maturedCount: number;
  totalYieldDistributed: string;
}> {
  if (schedulerSweeperInFlight && !options.userIdFilter) {
    return {
      runUid: null,
      processedCount: 0,
      settledCount: 0,
      failedCount: 0,
      maturedCount: 0,
      totalYieldDistributed: '0.00',
    };
  }
  if (!options.userIdFilter) schedulerSweeperInFlight = true;
  let acquiredAdvisoryLock = false;

  try {
    if (!options.userIdFilter) {
      const lockRes = await prisma.$queryRaw<Array<{ acquired: number | bigint | null }>>`
          SELECT GET_LOCK('navrix_yield_sweep_lock', 0) AS acquired
        `.catch(() => [{ acquired: 1 }]);
      acquiredAdvisoryLock = Number(lockRes?.[0]?.acquired ?? 0) === 1;
      if (!acquiredAdvisoryLock) {
        return {
          runUid: null,
          processedCount: 0,
          settledCount: 0,
          failedCount: 0,
          maturedCount: 0,
          totalYieldDistributed: '0.00',
        };
      }
    }

    const now = new Date();
    const tz = getConfiguredBusinessTimezone();
    const weekendNow = isWeekendDateInTimezone(now, tz);

    const rawDueSchedules = await prisma.investmentDailySchedule.findMany({
      where: {
        status: { in: ['PENDING', 'FAILED'] },
        scheduledDate: { lte: now },
        attempts: { lt: 5 },
        investment: {
          status: { in: [InvestmentStatus.ACTIVE, InvestmentStatus.MATURED] },
          autoYieldEnabled: true,
          // During weekends, only process EVERY_DAY investments; WEEKDAYS_ONLY resumes Monday
          ...(weekendNow ? { yieldSchedule: 'EVERY_DAY' } : {}),
          ...(options.userIdFilter ? { userId: options.userIdFilter } : {}),
        },
      },
      orderBy: [{ investmentId: 'asc' }, { dayNumber: 'asc' }],
      take: 150,
      select: {
        id: true,
        investmentId: true,
        dayNumber: true,
        scheduledDate: true,
        investment: {
          select: {
            yieldSchedule: true,
          },
        },
      },
    });

    // Secondary explicit weekday guard in application logic
    const dueSchedules = rawDueSchedules.filter((row) => {
      const mode = normalizeYieldScheduleMode(row.investment?.yieldSchedule);
      if (mode === 'WEEKDAYS_ONLY' && weekendNow) return false;
      return isEligibleYieldDay(row.scheduledDate, mode, tz);
    });

    const isCronOrAdminRun =
      options.triggerType === 'CRON_DAILY' ||
      options.triggerType === 'MANUAL_ADMIN_RUN' ||
      options.triggerType === 'STARTUP_RECOVERY';

    // Avoid polluting yield_job_runs on quiet 60s polls when nothing is due
    if (dueSchedules.length === 0 && !isCronOrAdminRun) {
      const matRes = options.processMaturities
        ? await options.processMaturities().catch(() => ({ maturedCount: 0, releasedCount: 0 }))
        : { maturedCount: 0, releasedCount: 0 };
      return {
        runUid: null,
        processedCount: 0,
        settledCount: 0,
        failedCount: 0,
        maturedCount: matRes.maturedCount,
        totalYieldDistributed: '0.00',
      };
    }

    const runUid = await prisma.$transaction((tx) => callbacks.nextReadableUid(tx, 'YRUN', true));
    const jobRun = await prisma.yieldJobRun.create({
      data: {
        runUid,
        triggerType: options.triggerType,
        status: 'RUNNING',
        triggeredById: options.triggeredById ?? null,
      },
    });

    let settledCount = 0;
    let failedCount = 0;
    let totalDistributed = new Prisma.Decimal(0);
    const errors: string[] = [];

    for (const row of dueSchedules) {
      try {
        const res = await settleScheduleItemInternal(prisma, row.id, callbacks);
        if (res.settled) {
          settledCount += 1;
          totalDistributed = totalDistributed.plus(res.amount);
        }
      } catch (err) {
        failedCount += 1;
        const msg = err instanceof Error ? err.message : String(err);
        errors.push(`Schedule ${row.id} (Day ${row.dayNumber}): ${msg}`);
        await prisma.investmentDailySchedule
          .update({
            where: { id: row.id },
            data: {
              status: 'FAILED',
              attempts: { increment: 1 },
              errorMessage: msg.slice(0, 490),
            },
          })
          .catch(() => undefined);
      }
    }

    const maturitySummary = options.processMaturities
      ? await options.processMaturities().catch((err) => {
          errors.push(`Maturity step: ${err instanceof Error ? err.message : String(err)}`);
          return { maturedCount: 0, releasedCount: 0 };
        })
      : { maturedCount: 0, releasedCount: 0 };

    const finalStatus =
      failedCount > 0 && settledCount === 0
        ? 'FAILED'
        : failedCount > 0
          ? 'PARTIAL_FAILED'
          : 'COMPLETED';

    await prisma.yieldJobRun.update({
      where: { id: jobRun.id },
      data: {
        status: finalStatus,
        processedCount: dueSchedules.length,
        settledCount,
        failedCount,
        maturedCount: maturitySummary.maturedCount,
        totalYieldDistributed: totalDistributed,
        errorSummary: errors.length > 0 ? errors.slice(0, 10).join('\n') : null,
        completedAt: new Date(),
      },
    });

    return {
      runUid,
      processedCount: dueSchedules.length,
      settledCount,
      failedCount,
      maturedCount: maturitySummary.maturedCount,
      totalYieldDistributed: totalDistributed.toFixed(2),
    };
  } finally {
    if (acquiredAdvisoryLock) {
      await prisma.$queryRaw`SELECT RELEASE_LOCK('navrix_yield_sweep_lock')`.catch(() => undefined);
    }
    if (!options.userIdFilter) schedulerSweeperInFlight = false;
  }
}

/**
 * Authorized manual yield correction (positive credit or negative adjustment) with
 * mandatory audit reason and full double-entry ledger + negative-carry protection.
 */
export async function applyManualYieldCorrectionInternal(
  prisma: PrismaClient,
  callbacks: YieldEngineCallbacks,
  params: {
    investmentUidOrId: string;
    direction: 'CREDIT' | 'DEBIT';
    amountUsdt: number;
    periodKey: string;
    reason: string;
    adminId: string;
    actorRole: string;
    meta?: { ipAddress?: string | null; userAgent?: string | null; requestId?: string | null };
  },
) {
  const cleanReason = params.reason.trim();
  if (cleanReason.length < 10) {
    throw new Error(
      'Mandatory audit reason (minimum 10 characters) is required for manual yield adjustments.',
    );
  }
  const cleanPeriod = params.periodKey.trim().toUpperCase();
  if (!cleanPeriod) {
    throw new Error('Adjustment reference period key is required.');
  }
  const absDec = roundDecimal(Math.abs(params.amountUsdt), 8);
  if (absDec.lte(0)) {
    throw new Error('Adjustment amount must be greater than zero.');
  }
  const signedAmt = params.direction === 'DEBIT' ? absDec.negated() : absDec;

  let emailPayload: Parameters<NonNullable<YieldEngineCallbacks['sendYieldEmail']>>[0] | null =
    null;

  const result = await prisma.$transaction(async (tx) => {
    const invLookup = await tx.investment.findFirst({
      where: {
        OR: [{ investmentUid: params.investmentUidOrId }, { id: params.investmentUidOrId }],
      },
      include: {
        plan: { select: { name: true, durationDays: true } },
        user: { select: { id: true, email: true, name: true } },
      },
    });
    if (!invLookup) {
      throw new Error('INVESTMENT_NOT_FOUND');
    }
    await tx.$queryRaw`SELECT id FROM investments WHERE id = ${invLookup.id} FOR UPDATE`;
    const inv = await tx.investment.findUniqueOrThrow({ where: { id: invLookup.id } });
    if (inv.status === InvestmentStatus.CANCELLED) {
      throw new Error('Cannot apply yield adjustments to cancelled investments.');
    }

    const dup = await tx.interestRecord.findUnique({
      where: { investmentId_periodKey: { investmentId: inv.id, periodKey: cleanPeriod } },
    });
    if (dup) {
      throw new Error(
        `An entry with period key "${cleanPeriod}" already exists for ${inv.investmentUid}.`,
      );
    }

    const wallet = await callbacks.lockUserWallet(tx, inv.userId, inv.asset || 'USDT');
    const totalEquity = wallet.availableBalance
      .plus(wallet.lockedBalance)
      .plus(wallet.investedBalance);
    const carry = roundDecimal(wallet.profitAdjustmentCarry ?? 0, 8);
    let ledgerEntry: any = null;
    let nextAvailBalance = wallet.availableBalance;
    let nextAvailProfit = wallet.availableProfit;
    let nextCarry = carry;

    const idemKey = `interest:manual:${inv.id}:${cleanPeriod}`;
    if (signedAmt.gt(0)) {
      let offset = new Prisma.Decimal(0);
      if (carry.lt(0)) {
        offset = Prisma.Decimal.min(signedAmt, carry.abs());
      }
      const netCredit = signedAmt.minus(offset);
      nextCarry = carry.plus(offset);

      if (netCredit.gt(0)) {
        const ledgerUid = await callbacks.nextReadableUid(tx, 'LED', true);
        ledgerEntry = await tx.ledgerEntry.create({
          data: {
            ledgerUid,
            userId: inv.userId,
            walletId: wallet.id,
            transactionType: LedgerTransactionType.INTEREST,
            direction: LedgerDirection.CREDIT,
            asset: inv.asset || 'USDT',
            amount: netCredit,
            balanceBefore: totalEquity,
            balanceAfter: totalEquity.plus(netCredit),
            referenceType: 'INVESTMENT',
            referenceId: inv.investmentUid,
            idempotencyKey: idemKey,
            description: `Authorized yield correction (+${signedAmt.toFixed(2)} USDT): ${cleanReason}`,
            createdById: params.adminId,
          },
        });
        nextAvailBalance = wallet.availableBalance.plus(netCredit);
        nextAvailProfit = wallet.availableProfit.plus(netCredit);
      }
    } else {
      const withdrawableProfit = Prisma.Decimal.min(
        wallet.availableBalance,
        Prisma.Decimal.max(new Prisma.Decimal(0), wallet.availableProfit),
      );
      const absorbFromWallet = Prisma.Decimal.min(absDec, withdrawableProfit);
      const deficit = absDec.minus(absorbFromWallet);

      if (absorbFromWallet.gt(0)) {
        const ledgerUid = await callbacks.nextReadableUid(tx, 'LED', true);
        ledgerEntry = await tx.ledgerEntry.create({
          data: {
            ledgerUid,
            userId: inv.userId,
            walletId: wallet.id,
            transactionType: LedgerTransactionType.ADJUSTMENT,
            direction: LedgerDirection.DEBIT,
            asset: inv.asset || 'USDT',
            amount: absorbFromWallet,
            balanceBefore: totalEquity,
            balanceAfter: totalEquity.minus(absorbFromWallet),
            referenceType: 'INVESTMENT',
            referenceId: inv.investmentUid,
            idempotencyKey: idemKey,
            description: `Authorized negative yield correction (-${absDec.toFixed(2)} USDT): ${cleanReason}`,
            createdById: params.adminId,
          },
        });
        nextAvailBalance = Prisma.Decimal.max(
          new Prisma.Decimal(0),
          wallet.availableBalance.minus(absorbFromWallet),
        );
        nextAvailProfit = Prisma.Decimal.max(
          new Prisma.Decimal(0),
          wallet.availableProfit.minus(absorbFromWallet),
        );
      }
      if (deficit.gt(0)) {
        nextCarry = carry.minus(deficit);
      }
    }

    await tx.wallet.update({
      where: { id: wallet.id },
      data: {
        availableBalance: nextAvailBalance,
        availableProfit: nextAvailProfit,
        profitAdjustmentCarry: nextCarry,
        version: { increment: 1 },
      },
    });

    const pctEquivalent = inv.principalAmount.gt(0)
      ? roundDecimal(signedAmt.div(inv.principalAmount).mul(100), 4)
      : new Prisma.Decimal(0);

    const interestUid = await callbacks.nextReadableUid(tx, 'INT', true);
    const interestRecord = await tx.interestRecord.create({
      data: {
        interestUid,
        investmentId: inv.id,
        userId: inv.userId,
        periodKey: cleanPeriod,
        dayNumber: null,
        entryType: 'ADMIN_ADJUSTMENT',
        isAutomated: false,
        calculationModel: InterestCalculationModel.FIXED_AMOUNT,
        rateApplied: pctEquivalent,
        principalSnapshot: inv.principalAmount,
        amount: signedAmt,
        ledgerEntryId: ledgerEntry?.id ?? null,
        status: 'CREDITED',
        description: `Manual Admin Adjustment (${cleanPeriod})`,
        adjustmentReason: cleanReason,
        createdById: params.adminId,
      },
    });

    const nextYieldNet = inv.accruedYieldNet.plus(signedAmt);
    await tx.investment.update({
      where: { id: inv.id },
      data: {
        accruedYieldNet: nextYieldNet,
        settledEarnings: inv.settledEarnings.plus(signedAmt),
        interestAmount: nextYieldNet,
      },
    });

    await callbacks.recordAudit(
      {
        adminId: params.adminId,
        actorRole: params.actorRole,
        action: AuditAction.YIELD_ADJUSTMENT,
        targetType: 'INVESTMENT',
        targetId: inv.investmentUid,
        oldValue: { accruedYieldNet: inv.accruedYieldNet.toFixed(8) },
        newValue: {
          interestUid,
          periodKey: cleanPeriod,
          direction: params.direction,
          amount: signedAmt.toFixed(8),
          newAccruedYieldNet: nextYieldNet.toFixed(8),
          reason: cleanReason,
          ledgerUid: ledgerEntry?.ledgerUid || null,
        },
        ...(params.meta || {}),
      },
      tx,
    );

    await callbacks.notifyUser(
      {
        userId: inv.userId,
        eventType: NotificationEventType.YIELD_ADJUSTMENT,
        title: `Account Yield Adjustment (${signedAmt.gte(0) ? '+' : ''}${signedAmt.toFixed(2)} USDT)`,
        message: `Authorized adjustment for ${inv.investmentUid} (${cleanPeriod}): ${signedAmt.gte(0) ? '+' : ''}${signedAmt.toFixed(2)} USDT. Reason: ${cleanReason}`,
        metadata: { investmentUid: inv.investmentUid, interestUid, periodKey: cleanPeriod },
      },
      tx,
    );

    const snap = (inv.termsSnapshot || {}) as Record<string, unknown>;
    if (invLookup.user?.email) {
      emailPayload = {
        to: invLookup.user.email,
        name: invLookup.user.name || 'Investor',
        investmentUid: inv.investmentUid,
        planName: String(invLookup.plan?.name || snap.name || 'Investment Plan'),
        dayNumber: null,
        durationDays: Number(invLookup.plan?.durationDays || snap.durationDays || 30),
        amount: `${signedAmt.gte(0) ? '+' : ''}${signedAmt.toFixed(2)}`,
        ratePct: `${pctEquivalent.gte(0) ? '+' : ''}${pctEquivalent.toFixed(2)}%`,
        isAdjustment: true,
        totalSettled: nextYieldNet.toFixed(2),
        periodKey: cleanPeriod,
      };
    }

    return { interestRecord, ledgerEntry };
  });

  if (emailPayload && callbacks.sendYieldEmail) {
    callbacks.sendYieldEmail(emailPayload).catch(() => undefined);
  }
  invalidateUserPortfolioCache(result.interestRecord.userId);

  return result;
}

/**
 * Computes comprehensive user Investment Portfolio & Performance analytics.
 */
export async function getUserInvestmentPortfolioSummary(
  prisma: PrismaClient,
  userId: string,
  options?: { range?: string; dateFrom?: string; dateTo?: string },
) {
  const tz = getConfiguredBusinessTimezone();
  const weekendNow = isWeekendDateInTimezone(new Date(), tz);
  const now = new Date();
  const startOfUtcDay = new Date(now);
  startOfUtcDay.setUTCHours(0, 0, 0, 0);
  const todayKey = startOfUtcDay.toISOString().slice(0, 10);

  const rawRange = String(options?.range || '30d').toLowerCase();
  const range = ['7d', '30d', '90d', 'ytd', 'all', 'custom'].includes(rawRange) ? rawRange : '30d';

  const [wallet, investments, recentYieldRecords, pendingSchedules] = await Promise.all([
    prisma.wallet.findUnique({ where: { userId_asset: { userId, asset: 'USDT' } } }),
    prisma.investment.findMany({
      where: { userId },
      include: {
        plan: {
          select: {
            code: true,
            name: true,
            durationDays: true,
            totalReturnRate: true,
            yieldSchedule: true,
          },
        },
        dailySchedules: {
          select: { status: true, scheduledDate: true },
          orderBy: { dayNumber: 'asc' },
        },
      },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.interestRecord.findMany({
      where: { userId },
      orderBy: { creditedAt: 'asc' },
      take: 365,
      select: {
        interestUid: true,
        amount: true,
        rateApplied: true,
        entryType: true,
        dayNumber: true,
        creditedAt: true,
        periodKey: true,
      },
    }),
    prisma.investmentDailySchedule.findMany({
      where: {
        investment: { is: { userId, status: InvestmentStatus.ACTIVE } },
        status: 'PENDING',
      },
      orderBy: { scheduledDate: 'asc' },
      take: 180,
      select: { scheduledDate: true, scheduledAmount: true, scheduledRate: true, entryType: true },
    }),
  ]);

  let investedCapital = new Prisma.Decimal(0);
  let totalAccumulatedEarnings = new Prisma.Decimal(0);
  let expectedMaturityReturn = new Prisma.Decimal(0);
  let activeSettledSum = new Prisma.Decimal(0);
  let activeCount = 0;
  let maturedCount = 0;
  let completedCount = 0;

  for (const inv of investments) {
    const netYield =
      Number(inv.accruedYieldNet || 0) !== 0
        ? new Prisma.Decimal(inv.accruedYieldNet)
        : new Prisma.Decimal(inv.interestAmount || 0);
    totalAccumulatedEarnings = totalAccumulatedEarnings.plus(netYield);

    const expRet =
      Number(inv.expectedTotalReturn || 0) > 0
        ? new Prisma.Decimal(inv.expectedTotalReturn)
        : inv.principalAmount
            .mul(new Prisma.Decimal(inv.totalReturnRate || inv.interestRate || 0))
            .div(100);

    if (inv.status === InvestmentStatus.ACTIVE || inv.status === InvestmentStatus.MATURED) {
      investedCapital = investedCapital.plus(inv.principalAmount);
      expectedMaturityReturn = expectedMaturityReturn.plus(expRet);
      activeSettledSum = activeSettledSum.plus(netYield);
    }
    if (inv.status === InvestmentStatus.ACTIVE) activeCount += 1;
    if (inv.status === InvestmentStatus.MATURED) maturedCount += 1;
    if (inv.status === InvestmentStatus.COMPLETED) completedCount += 1;
  }

  let todayYieldAllocation = new Prisma.Decimal(0);
  const byDate = new Map<
    string,
    {
      settledPos: Prisma.Decimal;
      settledNeg: Prisma.Decimal;
      settledNet: Prisma.Decimal;
      projected: Prisma.Decimal;
    }
  >();

  for (const r of recentYieldRecords) {
    const amt = new Prisma.Decimal(r.amount || 0);
    if (r.creditedAt >= startOfUtcDay) {
      todayYieldAllocation = todayYieldAllocation.plus(amt);
    }
    const dayKey = r.creditedAt.toISOString().slice(0, 10);
    const cur = byDate.get(dayKey) || {
      settledPos: new Prisma.Decimal(0),
      settledNeg: new Prisma.Decimal(0),
      settledNet: new Prisma.Decimal(0),
      projected: new Prisma.Decimal(0),
    };
    if (amt.lt(0)) {
      cur.settledNeg = cur.settledNeg.plus(amt);
    } else {
      cur.settledPos = cur.settledPos.plus(amt);
    }
    cur.settledNet = cur.settledNet.plus(amt);
    byDate.set(dayKey, cur);
  }

  for (const s of pendingSchedules) {
    const dayKey = s.scheduledDate.toISOString().slice(0, 10);
    const cur = byDate.get(dayKey) || {
      settledPos: new Prisma.Decimal(0),
      settledNeg: new Prisma.Decimal(0),
      settledNet: new Prisma.Decimal(0),
      projected: new Prisma.Decimal(0),
    };
    cur.projected = cur.projected.plus(s.scheduledAmount);
    byDate.set(dayKey, cur);
  }

  const rawSortedDates = Array.from(byDate.keys()).sort();
  let performanceSeries: Array<{
    date: string;
    label: string;
    isWeekend: boolean;
    isFuture: boolean;
    dailyPositive: number;
    dailyNegative: number;
    dailySettled: number;
    dailyScheduled: number;
    cumulativeSettled: number | null;
    projectedCumulative: number | null;
    cumulativeReturn: number;
  }> = [];

  if (rawSortedDates.length > 0) {
    let windowStartCal: Date;
    let windowEndCal: Date = new Date(`${rawSortedDates[rawSortedDates.length - 1]}T00:00:00.000Z`);
    if (windowEndCal < startOfUtcDay) windowEndCal = new Date(startOfUtcDay);

    if (options?.dateFrom) {
      const parsedFrom = new Date(`${options.dateFrom.slice(0, 10)}T00:00:00.000Z`);
      windowStartCal = Number.isNaN(parsedFrom.getTime())
        ? new Date(startOfUtcDay.getTime() - 29 * 86_400_000)
        : parsedFrom;
      if (options?.dateTo) {
        const parsedTo = new Date(`${options.dateTo.slice(0, 10)}T00:00:00.000Z`);
        if (!Number.isNaN(parsedTo.getTime()) && parsedTo >= windowStartCal) {
          windowEndCal = parsedTo;
        }
      }
    } else if (range === '7d') {
      windowStartCal = new Date(startOfUtcDay.getTime() - 6 * 86_400_000);
    } else if (range === '30d') {
      windowStartCal = new Date(startOfUtcDay.getTime() - 29 * 86_400_000);
    } else if (range === '90d') {
      windowStartCal = new Date(startOfUtcDay.getTime() - 89 * 86_400_000);
    } else if (range === 'ytd') {
      windowStartCal = new Date(Date.UTC(startOfUtcDay.getUTCFullYear(), 0, 1));
    } else {
      windowStartCal = new Date(`${rawSortedDates[0]}T00:00:00.000Z`);
    }

    // Running baseline prior to windowStartCal
    let baselineSettled = new Prisma.Decimal(0);
    for (const dk of rawSortedDates) {
      if (dk < windowStartCal.toISOString().slice(0, 10)) {
        baselineSettled = baselineSettled.plus(byDate.get(dk)!.settledNet);
      }
    }

    const totalCal = Math.min(
      180,
      Math.max(1, Math.round((windowEndCal.getTime() - windowStartCal.getTime()) / 86_400_000) + 1),
    );
    const iterStart =
      totalCal >= 180 ? new Date(windowEndCal.getTime() - 179 * 86_400_000) : windowStartCal;

    let runningSettled = baselineSettled;
    let runningProjected = new Prisma.Decimal(0);
    let projectedStarted = false;

    performanceSeries = Array.from({ length: totalCal }, (_, i) => {
      const d = new Date(iterStart.getTime() + i * 86_400_000);
      const dateStr = d.toISOString().slice(0, 10);
      const bucket = byDate.get(dateStr) || {
        settledPos: new Prisma.Decimal(0),
        settledNeg: new Prisma.Decimal(0),
        settledNet: new Prisma.Decimal(0),
        projected: new Prisma.Decimal(0),
      };
      const isWeekend = isWeekendDateInTimezone(new Date(`${dateStr}T12:00:00.000Z`), tz);
      const isFuture = dateStr > todayKey;

      if (!isFuture) {
        runningSettled = runningSettled.plus(bucket.settledNet);
      }
      if (dateStr === todayKey || (isFuture && !projectedStarted)) {
        runningProjected = runningSettled;
        projectedStarted = true;
      }
      if (isFuture) {
        runningProjected = runningProjected.plus(bucket.projected);
      }

      const settledVal = !isFuture ? Number(runningSettled.toFixed(2)) : null;
      const projVal =
        dateStr >= todayKey && (pendingSchedules.length > 0 || dateStr === todayKey)
          ? Number(runningProjected.toFixed(2))
          : null;

      return {
        date: dateStr,
        label: dateStr.slice(5),
        isWeekend,
        isFuture,
        dailyPositive: Number(bucket.settledPos.toFixed(2)),
        dailyNegative: Number(bucket.settledNeg.toFixed(2)),
        dailySettled: Number(bucket.settledNet.toFixed(2)),
        dailyScheduled: isWeekend ? 0 : Number(bucket.projected.toFixed(2)),
        cumulativeSettled: settledVal,
        projectedCumulative: projVal,
        cumulativeReturn: Number((isFuture ? runningProjected : runningSettled).toFixed(2)),
      };
    });
  }

  const nextScheduledDate = pendingSchedules[0]?.scheduledDate
    ? pendingSchedules[0].scheduledDate.toISOString()
    : null;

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
  const projectedRemainingReturn = Prisma.Decimal.max(
    new Prisma.Decimal(0),
    expectedMaturityReturn.minus(activeSettledSum),
  );

  return {
    isWeekendNow: weekendNow,
    businessTimezone: tz,
    nextScheduledDate,
    investedCapital: investedCapital.toFixed(2),
    todayYieldAllocation: todayYieldAllocation.toFixed(2),
    totalAccumulatedEarnings: totalAccumulatedEarnings.toFixed(2),
    availableBalance: available.toFixed(2),
    availablePrincipal: availablePrincipal.toFixed(2),
    availableProfit: availableProfit.toFixed(2),
    expectedMaturityReturn: expectedMaturityReturn.toFixed(2),
    projectedRemainingReturn: projectedRemainingReturn.toFixed(2),
    activeInvestmentsCount: activeCount,
    maturedCount,
    completedCount,
    performanceSeries,
  };
}

/**
 * Comprehensive Master Admin Automated Yield Management dashboard overview:
 * liabilities, funding coverage, upcoming maturities, failed/pending alerts, and job runs.
 */
export async function getAdminAutomatedYieldOverview(prisma: PrismaClient) {
  const now = new Date();
  const tz = getConfiguredBusinessTimezone();
  const weekendNow = isWeekendDateInTimezone(now, tz);
  const startOfUtcDay = new Date(now);
  startOfUtcDay.setUTCHours(0, 0, 0, 0);
  const next30Days = new Date(now.getTime() + 30 * 86_400_000);

  const [
    activeInvs,
    todayYieldAgg,
    allSettledAgg,
    pendingSchedulesAgg,
    failedSchedulesCount,
    pendingOverdueCount,
    walletSums,
    depositSum,
    withdrawalSum,
    upcomingMaturities,
    recentRuns,
    lastSettledRow,
    nextScheduledRow,
    dueSchedulesList,
    dueMaturitiesList,
    totalRunsCount,
    completedRunsCount,
    failedRunsCount,
    settledSchedulesCount,
  ] = await Promise.all([
    prisma.investment.findMany({
      where: { status: { in: [InvestmentStatus.ACTIVE, InvestmentStatus.MATURED] } },
      select: {
        principalAmount: true,
        expectedTotalReturn: true,
        accruedYieldNet: true,
        interestAmount: true,
        totalReturnRate: true,
        interestRate: true,
        yieldSchedule: true,
        startDate: true,
        maturityDate: true,
        dailySchedules: {
          select: { status: true },
        },
      },
    }),
    prisma.interestRecord.aggregate({
      where: { creditedAt: { gte: startOfUtcDay } },
      _sum: { amount: true },
      _count: { id: true },
    }),
    prisma.interestRecord.aggregate({
      _sum: { amount: true },
      _count: { id: true },
    }),
    prisma.investmentDailySchedule.aggregate({
      where: {
        status: 'PENDING',
        investment: { is: { status: { in: [InvestmentStatus.ACTIVE, InvestmentStatus.MATURED] } } },
      },
      _sum: { scheduledAmount: true },
      _count: { id: true },
    }),
    prisma.investmentDailySchedule.count({
      where: { status: 'FAILED' },
    }),
    prisma.investmentDailySchedule.count({
      where: {
        status: { in: ['PENDING', 'FAILED'] },
        scheduledDate: { lte: now },
        investment: {
          is: {
            status: { in: [InvestmentStatus.ACTIVE, InvestmentStatus.MATURED] },
            ...(weekendNow ? { yieldSchedule: 'EVERY_DAY' } : {}),
          },
        },
      },
    }),
    prisma.wallet.aggregate({
      where: { asset: 'USDT' },
      _sum: {
        availableBalance: true,
        availableProfit: true,
        lockedBalance: true,
        investedBalance: true,
      },
    }),
    prisma.deposit.aggregate({
      where: { status: 'APPROVED' },
      _sum: { verifiedAmount: true, requestedAmount: true },
    }),
    prisma.withdrawal.aggregate({
      where: { status: 'COMPLETED' },
      _sum: { amount: true },
    }),
    prisma.investment.findMany({
      where: {
        status: { in: [InvestmentStatus.ACTIVE, InvestmentStatus.MATURED] },
        maturityDate: { lte: next30Days },
      },
      orderBy: { maturityDate: 'asc' },
      take: 25,
      include: {
        user: { select: { publicUid: true, name: true, email: true } },
        plan: { select: { code: true, name: true, durationDays: true, totalReturnRate: true } },
      },
    }),
    prisma.yieldJobRun.findMany({
      orderBy: { startedAt: 'desc' },
      take: 25,
    }),
    prisma.interestRecord.findFirst({
      orderBy: { creditedAt: 'desc' },
      select: { creditedAt: true },
    }),
    prisma.investmentDailySchedule.findFirst({
      where: {
        status: 'PENDING',
        scheduledDate: { gt: now },
        investment: { is: { status: InvestmentStatus.ACTIVE, autoYieldEnabled: true } },
      },
      orderBy: { scheduledDate: 'asc' },
      select: { scheduledDate: true },
    }),
    prisma.investmentDailySchedule.findMany({
      where: {
        status: { in: ['PENDING', 'FAILED'] },
        scheduledDate: { lte: now },
        investment: {
          is: {
            status: { in: [InvestmentStatus.ACTIVE, InvestmentStatus.MATURED] },
            autoYieldEnabled: true,
            ...(weekendNow ? { yieldSchedule: 'EVERY_DAY' } : {}),
          },
        },
      },
      select: { investmentId: true, scheduledAmount: true },
      take: 500,
    }),
    prisma.investment.findMany({
      where: {
        OR: [
          { status: InvestmentStatus.ACTIVE, maturityDate: { lte: now } },
          { status: InvestmentStatus.MATURED, principalReleasedAt: null },
        ],
      },
      select: { id: true, principalAmount: true },
      take: 500,
    }),
    prisma.yieldJobRun.count(),
    prisma.yieldJobRun.count({ where: { status: 'COMPLETED' } }),
    prisma.yieldJobRun.count({ where: { status: 'FAILED' } }),
    prisma.investmentDailySchedule.count({ where: { status: 'SETTLED' } }),
  ]);

  let totalInvestedCapital = new Prisma.Decimal(0);
  let totalScheduledLiability = new Prisma.Decimal(0);
  let weekdayActiveCount = 0;
  let everyDayActiveCount = 0;
  let totalCalendarDays = 0;
  let totalEligibleDays = 0;
  let completedEligibleDays = 0;
  let remainingEligibleDays = 0;
  let excludedWeekendDays = 0;

  for (const inv of activeInvs) {
    totalInvestedCapital = totalInvestedCapital.plus(inv.principalAmount);
    const mode = normalizeYieldScheduleMode(inv.yieldSchedule);
    if (mode === 'WEEKDAYS_ONLY') weekdayActiveCount += 1;
    else everyDayActiveCount += 1;

    const spanDays = Math.max(
      1,
      Math.round((inv.maturityDate.getTime() - inv.startDate.getTime()) / 86_400_000),
    );
    const counts = countWeekdayAndWeekendDays(inv.startDate, spanDays, mode, tz);
    totalCalendarDays += spanDays;
    excludedWeekendDays += counts.excludedWeekendDaysCount;
    const schedList = inv.dailySchedules || [];
    if (schedList.length > 0) {
      totalEligibleDays += schedList.length;
      completedEligibleDays += schedList.filter((s) => s.status === 'SETTLED').length;
      remainingEligibleDays += schedList.filter(
        (s) => s.status === 'PENDING' || s.status === 'FAILED',
      ).length;
    } else {
      totalEligibleDays += counts.eligibleDaysCount;
      remainingEligibleDays += counts.eligibleDaysCount;
    }

    const expRet =
      Number(inv.expectedTotalReturn || 0) > 0
        ? new Prisma.Decimal(inv.expectedTotalReturn)
        : inv.principalAmount
            .mul(new Prisma.Decimal(inv.totalReturnRate || inv.interestRate || 0))
            .div(100);
    const paid =
      Number(inv.accruedYieldNet || 0) !== 0
        ? new Prisma.Decimal(inv.accruedYieldNet)
        : new Prisma.Decimal(inv.interestAmount || 0);
    const remaining = Prisma.Decimal.max(new Prisma.Decimal(0), expRet.minus(paid));
    totalScheduledLiability = totalScheduledLiability.plus(remaining);
  }

  const walletAvail = new Prisma.Decimal(walletSums._sum.availableBalance || 0);
  const walletLocked = new Prisma.Decimal(walletSums._sum.lockedBalance || 0);
  const walletInvested = new Prisma.Decimal(walletSums._sum.investedBalance || 0);
  const totalWalletLiabilities = walletAvail.plus(walletLocked).plus(walletInvested);
  const outstandingTotalLiabilities = totalWalletLiabilities.plus(totalScheduledLiability);

  const grossApprovedIn = new Prisma.Decimal(
    depositSum._sum.verifiedAmount || depositSum._sum.requestedAmount || 0,
  );
  const grossCompletedOut = new Prisma.Decimal(withdrawalSum._sum.amount || 0);
  const netTreasuryFunds = Prisma.Decimal.max(
    new Prisma.Decimal(0),
    grossApprovedIn.minus(grossCompletedOut),
  );

  const coverageRatioPct = outstandingTotalLiabilities.gt(0)
    ? Number(netTreasuryFunds.div(outstandingTotalLiabilities).mul(100).toFixed(2))
    : 100;

  const dueSchedulesAmount = dueSchedulesList.reduce(
    (acc, row) => acc.plus(row.scheduledAmount || 0),
    new Prisma.Decimal(0),
  );
  const dueEligibleInvestmentsCount = new Set(dueSchedulesList.map((r) => r.investmentId)).size;
  const dueMaturitiesPrincipal = dueMaturitiesList.reduce(
    (acc, row) => acc.plus(row.principalAmount || 0),
    new Prisma.Decimal(0),
  );
  const dueSweepShortfall = Prisma.Decimal.max(
    new Prisma.Decimal(0),
    dueSchedulesAmount.minus(netTreasuryFunds),
  );
  const dueMaturitiesShortfall = Prisma.Decimal.max(
    new Prisma.Decimal(0),
    dueMaturitiesPrincipal.minus(netTreasuryFunds),
  );
  const surplusOrShortfall = netTreasuryFunds.minus(outstandingTotalLiabilities);

  const successRatePct =
    totalRunsCount > 0 ? Number(((completedRunsCount / totalRunsCount) * 100).toFixed(1)) : null;

  return {
    isWeekendNow: weekendNow,
    businessTimezone: tz,
    schedulerStatus: weekendNow ? 'WEEKEND_BREAK' : 'ACTIVE_WEEKDAY',
    lastSuccessfulCreditAt: lastSettledRow?.creditedAt
      ? lastSettledRow.creditedAt.toISOString()
      : null,
    nextScheduledCreditAt: nextScheduledRow?.scheduledDate
      ? nextScheduledRow.scheduledDate.toISOString()
      : null,
    scheduleSummary: {
      weekdayActiveCount,
      everyDayActiveCount,
      totalCalendarDays,
      totalEligibleDays,
      completedEligibleDays,
      remainingEligibleDays,
      excludedWeekendDays,
    },
    totalActiveInvestments: activeInvs.length,
    totalInvestedCapital: totalInvestedCapital.toFixed(2),
    dailyYieldDistributed: new Prisma.Decimal(todayYieldAgg._sum.amount || 0).toFixed(2),
    dailyYieldCount: todayYieldAgg._count.id,
    totalSettledEarnings: new Prisma.Decimal(allSettledAgg._sum.amount || 0).toFixed(2),
    totalSettledCount: allSettledAgg._count.id,
    outstandingPrincipalLiabilities: totalInvestedCapital.toFixed(2),
    outstandingScheduledYieldLiabilities: totalScheduledLiability.toFixed(2),
    totalWalletLiabilities: totalWalletLiabilities.toFixed(2),
    outstandingInvestmentLiabilities: outstandingTotalLiabilities.toFixed(2),
    availableFundingBalance: netTreasuryFunds.toFixed(2),
    surplusOrShortfall: surplusOrShortfall.toFixed(2),
    coverageRatioPct,
    pendingScheduleItemsCount: pendingSchedulesAgg._count.id,
    overdueOrDuePendingCount: pendingOverdueCount,
    failedScheduleItemsCount: failedSchedulesCount,
    actionPreview: {
      dueSchedulesCount: dueSchedulesList.length,
      dueSchedulesAmountUsdt: dueSchedulesAmount.toFixed(2),
      dueEligibleInvestmentsCount,
      dueSweepShortfallUsdt: dueSweepShortfall.toFixed(2),
      dueMaturitiesCount: dueMaturitiesList.length,
      dueMaturitiesPrincipalUsdt: dueMaturitiesPrincipal.toFixed(2),
      dueMaturitiesShortfallUsdt: dueMaturitiesShortfall.toFixed(2),
      availableFundingUsdt: netTreasuryFunds.toFixed(2),
    },
    executionHealth: {
      totalExecutions: totalRunsCount,
      completedExecutions: completedRunsCount,
      failedExecutions: failedRunsCount,
      successRatePct,
      settledSchedulesCount,
      pendingSchedulesCount: pendingSchedulesAgg._count.id,
      dueSchedulesCount: pendingOverdueCount,
      failedSchedulesCount,
    },
    upcomingMaturities: upcomingMaturities.map((m) => ({
      investmentUid: m.investmentUid,
      planCode: m.plan?.code || null,
      planName: m.plan?.name || 'Investment Plan',
      investorName: m.user.name,
      investorUid: m.user.publicUid,
      principalAmount: m.principalAmount.toFixed(2),
      expectedTotalReturn: new Prisma.Decimal(m.expectedTotalReturn || 0).toFixed(2),
      settledEarnings: new Prisma.Decimal(m.accruedYieldNet || m.interestAmount || 0).toFixed(2),
      maturityDate: m.maturityDate,
      status: m.status,
    })),
    recentSchedulerRuns: recentRuns.map((r) => ({
      ...r,
      totalYieldDistributed: r.totalYieldDistributed.toFixed(2),
    })),
  };
}

/**
 * Seeds per-investment deterministic daily yield schedule rows inside an active Prisma
 * transaction right after investment creation, locking original plan terms on the position.
 */
export async function seedScheduleRowsForInvestment(
  tx: PrismaTransactionClient,
  investment: {
    id: string;
    principalAmount: Prisma.Decimal | number | string;
    startDate: Date;
    yieldSchedule?: string | null;
  },
  plan: {
    durationDays: number;
    totalReturnRate?: Prisma.Decimal | number | string | null;
    interestRate?: Prisma.Decimal | number | string | null;
    indicativeMinRate?: Prisma.Decimal | number | string | null;
    autoYieldEnabled?: boolean | null;
    yieldSchedule?: string | null;
    dailyYieldScheduleJson?: unknown;
  } | null,
) {
  const durationDays = Math.max(1, Number(plan?.durationDays || 30));
  const rawTotalRate =
    plan?.totalReturnRate !== null &&
    plan?.totalReturnRate !== undefined &&
    Number(plan.totalReturnRate) > 0
      ? plan.totalReturnRate
      : plan?.interestRate && Number(plan.interestRate) > 0
        ? plan.interestRate
        : plan?.indicativeMinRate || 0;

  const totalRateDec = roundDecimal(rawTotalRate || 0, 4);
  const autoEnabled = plan?.autoYieldEnabled !== undefined ? Boolean(plan.autoYieldEnabled) : true;
  const yieldSchedule = normalizeYieldScheduleMode(
    investment.yieldSchedule ?? plan?.yieldSchedule ?? 'WEEKDAYS_ONLY',
  );
  const customRates = extractCustomDailyRates(plan?.dailyYieldScheduleJson);

  const { expectedTotalReturn, items } = generateVariableDailySchedule({
    durationDays,
    totalReturnRate: totalRateDec,
    principalAmount: investment.principalAmount,
    startDate: investment.startDate,
    yieldSchedule,
    customDailyRates: customRates,
  });

  if (items.length > 0) {
    await tx.investmentDailySchedule.createMany({
      data: items.map((item) => ({
        investmentId: investment.id,
        dayNumber: item.dayNumber,
        scheduledDate: item.scheduledDate,
        periodKey: item.periodKey,
        scheduledRate: item.scheduledRate,
        scheduledAmount: item.scheduledAmount,
        entryType: item.entryType,
        status: 'PENDING',
      })),
    });
  }

  await tx.investment.update({
    where: { id: investment.id },
    data: {
      totalReturnRate: totalRateDec,
      expectedTotalReturn,
      autoYieldEnabled: autoEnabled,
      yieldSchedule,
      nextYieldAt: autoEnabled && items.length > 0 ? items[0].scheduledDate : null,
    },
  });

  return { expectedTotalReturn, totalRateDec, yieldSchedule, scheduleCount: items.length };
}

const WEEKDAY_LABELS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

export type CompleteScheduleDisplayStatus =
  | 'CREDITED'
  | 'SCHEDULED'
  | 'DUE'
  | 'PENDING'
  | 'FAILED'
  | 'SKIPPED_WEEKEND'
  | 'ADJUSTED'
  | 'CANCELLED';

export interface CompleteScheduleTimelineRow {
  rowKey: string;
  scheduleId: string | null;
  calendarDayNumber: number | null;
  eligibleDayNumber: number | null;
  scheduledDate: string;
  dayOfWeek: string;
  scheduledYieldAmount: string;
  actualCreditedAmount: string;
  cumulativeSettledEarnings: string;
  status: CompleteScheduleDisplayStatus;
  entryType: string;
  creditedAt: string | null;
  ledgerRef: string | null;
  interestUid: string | null;
  notes: string | null;
}

/**
 * Builds the complete day-by-day investment schedule view from startDate through maturityDate,
 * preserving original terms, explicit Saturday/Sunday exclusions for WEEKDAYS_ONLY plans,
 * due/scheduled/failed states, manual adjustments, and cumulative decimal running balances.
 */
export async function buildCompleteInvestmentScheduleView(
  prisma: PrismaClient,
  uidOrId: string,
  filters?: { status?: string; dateFrom?: string; dateTo?: string },
) {
  const inv = await prisma.investment.findFirst({
    where: { OR: [{ investmentUid: uidOrId }, { id: uidOrId }] },
    include: {
      user: { select: { publicUid: true, name: true, email: true, status: true } },
      plan: {
        select: {
          code: true,
          name: true,
          durationDays: true,
          totalReturnRate: true,
          yieldSchedule: true,
        },
      },
      dailySchedules: {
        orderBy: { dayNumber: 'asc' },
        include: {
          interestRecord: {
            select: {
              interestUid: true,
              amount: true,
              creditedAt: true,
              adjustmentReason: true,
              ledgerEntry: { select: { ledgerUid: true } },
            },
          },
        },
      },
      interestRecords: {
        orderBy: { creditedAt: 'asc' },
        include: {
          ledgerEntry: { select: { ledgerUid: true } },
        },
      },
    },
  });

  if (!inv) return null;

  const tz = getConfiguredBusinessTimezone();
  const now = new Date();
  const snap = (
    inv.termsSnapshot && typeof inv.termsSnapshot === 'object'
      ? (inv.termsSnapshot as Record<string, unknown>)
      : {}
  ) as Record<string, unknown>;

  const yieldMode = normalizeYieldScheduleMode(
    inv.yieldSchedule ?? snap.yieldSchedule ?? inv.plan?.yieldSchedule ?? 'WEEKDAYS_ONLY',
  );
  const startUtc = new Date(inv.startDate);
  const maturityUtc = new Date(inv.maturityDate);
  const totalCalendarDays = Math.max(
    1,
    Number(
      snap.durationDays ||
        inv.plan?.durationDays ||
        Math.round((maturityUtc.getTime() - startUtc.getTime()) / 86_400_000) ||
        30,
    ),
  );

  const scheduledByDayKey = new Map<string, (typeof inv.dailySchedules)[number]>();
  for (const s of inv.dailySchedules || []) {
    const key = new Date(s.scheduledDate).toISOString().slice(0, 10);
    scheduledByDayKey.set(key, s);
  }

  const startAnchor = new Date(
    Date.UTC(
      startUtc.getUTCFullYear(),
      startUtc.getUTCMonth(),
      startUtc.getUTCDate(),
      startUtc.getUTCHours(),
      startUtc.getUTCMinutes(),
      startUtc.getUTCSeconds(),
    ),
  );

  const timeline: CompleteScheduleTimelineRow[] = [];
  let runningCumulative = new Prisma.Decimal(0);
  let totalEligibleDays = 0;
  let completedEligibleDays = 0;
  let remainingEligibleDays = 0;
  let excludedWeekendDays = 0;
  const seenInterestIds = new Set<string>();

  for (let calDay = 1; calDay <= totalCalendarDays; calDay++) {
    const calDate = new Date(startAnchor.getTime() + calDay * 86_400_000);
    const dayKey = calDate.toISOString().slice(0, 10);
    const weekdayName = WEEKDAY_LABELS[calDate.getUTCDay()] || 'UTC';
    const sched = scheduledByDayKey.get(dayKey);
    const isWeekend = isWeekendDateInTimezone(calDate, tz);

    if (sched) {
      totalEligibleDays += 1;
      const ir = sched.interestRecord;
      if (ir?.interestUid) seenInterestIds.add(ir.interestUid);

      const schedAmtDec = new Prisma.Decimal(sched.scheduledAmount || 0);
      let displayStatus: CompleteScheduleDisplayStatus;
      let actualAmtDec = new Prisma.Decimal(0);

      if (sched.status === 'SETTLED') {
        displayStatus = 'CREDITED';
        actualAmtDec = ir ? new Prisma.Decimal(ir.amount || 0) : schedAmtDec;
        runningCumulative = runningCumulative.plus(actualAmtDec);
        completedEligibleDays += 1;
      } else if (inv.status === InvestmentStatus.CANCELLED) {
        displayStatus = 'CANCELLED';
      } else if (sched.status === 'FAILED') {
        displayStatus = 'FAILED';
        remainingEligibleDays += 1;
      } else if (new Date(sched.scheduledDate) <= now) {
        displayStatus = 'DUE';
        remainingEligibleDays += 1;
      } else {
        displayStatus = 'SCHEDULED';
        remainingEligibleDays += 1;
      }

      timeline.push({
        rowKey: sched.id,
        scheduleId: sched.id,
        calendarDayNumber: calDay,
        eligibleDayNumber: sched.dayNumber,
        scheduledDate: sched.scheduledDate.toISOString(),
        dayOfWeek: weekdayName,
        scheduledYieldAmount: schedAmtDec.toFixed(2),
        actualCreditedAmount: actualAmtDec.toFixed(2),
        cumulativeSettledEarnings: runningCumulative.toFixed(2),
        status: displayStatus,
        entryType: sched.entryType || 'SCHEDULED_ALLOCATION',
        creditedAt: sched.settledAt
          ? sched.settledAt.toISOString()
          : ir?.creditedAt
            ? ir.creditedAt.toISOString()
            : null,
        ledgerRef: ir?.ledgerEntry?.ledgerUid || null,
        interestUid: ir?.interestUid || null,
        notes: sched.errorMessage || ir?.adjustmentReason || null,
      });
    } else if (yieldMode === 'WEEKDAYS_ONLY' && isWeekend) {
      excludedWeekendDays += 1;
      timeline.push({
        rowKey: `wknd-${calDay}-${dayKey}`,
        scheduleId: null,
        calendarDayNumber: calDay,
        eligibleDayNumber: null,
        scheduledDate: calDate.toISOString(),
        dayOfWeek: weekdayName,
        scheduledYieldAmount: '0.00',
        actualCreditedAmount: '0.00',
        cumulativeSettledEarnings: runningCumulative.toFixed(2),
        status: 'SKIPPED_WEEKEND',
        entryType: 'WEEKEND_EXCLUSION',
        creditedAt: null,
        ledgerRef: null,
        interestUid: null,
        notes: 'Weekend break (Mon–Fri distribution rule)',
      });
    }
  }

  // Merge authorized adjustments or legacy manual interest credits not linked to dailySchedules
  for (const ir of inv.interestRecords || []) {
    if (seenInterestIds.has(ir.interestUid)) continue;
    const amtDec = new Prisma.Decimal(ir.amount || 0);
    runningCumulative = runningCumulative.plus(amtDec);
    const credDate = new Date(ir.creditedAt);
    timeline.push({
      rowKey: ir.interestUid,
      scheduleId: null,
      calendarDayNumber: ir.dayNumber ?? null,
      eligibleDayNumber: null,
      scheduledDate: credDate.toISOString(),
      dayOfWeek: WEEKDAY_LABELS[credDate.getUTCDay()] || 'UTC',
      scheduledYieldAmount: '0.00',
      actualCreditedAmount: amtDec.toFixed(2),
      cumulativeSettledEarnings: runningCumulative.toFixed(2),
      status: ir.entryType?.includes('ADJUST') || ir.adjustmentReason ? 'ADJUSTED' : 'CREDITED',
      entryType: ir.entryType || 'MANUAL_ADJUSTMENT',
      creditedAt: credDate.toISOString(),
      ledgerRef: ir.ledgerEntry?.ledgerUid || null,
      interestUid: ir.interestUid,
      notes: ir.adjustmentReason || ir.description || null,
    });
  }

  timeline.sort(
    (a, b) => new Date(a.scheduledDate).getTime() - new Date(b.scheduledDate).getTime(),
  );

  // Recompute cumulative settled cleanly in chronological order across all non-weekend rows
  let chronoSum = new Prisma.Decimal(0);
  for (const row of timeline) {
    if (row.status === 'CREDITED' || row.status === 'ADJUSTED') {
      chronoSum = chronoSum.plus(row.actualCreditedAmount);
    }
    row.cumulativeSettledEarnings = chronoSum.toFixed(2);
  }

  const filterStatus = String(filters?.status || '')
    .trim()
    .toUpperCase();
  const filterFrom = filters?.dateFrom
    ? new Date(`${filters.dateFrom.slice(0, 10)}T00:00:00.000Z`)
    : null;
  const filterTo = filters?.dateTo
    ? new Date(`${filters.dateTo.slice(0, 10)}T23:59:59.999Z`)
    : null;

  const filteredTimeline = timeline.filter((row) => {
    if (filterStatus && filterStatus !== 'ALL' && row.status !== filterStatus) return false;
    const rowDate = new Date(row.scheduledDate);
    if (filterFrom && !Number.isNaN(filterFrom.getTime()) && rowDate < filterFrom) return false;
    if (filterTo && !Number.isNaN(filterTo.getTime()) && rowDate > filterTo) return false;
    return true;
  });

  const elapsedMs = Math.max(
    0,
    Math.min(now.getTime(), maturityUtc.getTime()) - startUtc.getTime(),
  );
  const elapsedCalendarDays =
    inv.status === InvestmentStatus.COMPLETED || inv.status === InvestmentStatus.MATURED
      ? totalCalendarDays
      : Math.max(0, Math.min(totalCalendarDays, Math.floor(elapsedMs / 86_400_000)));
  const elapsedPct = Math.max(
    0,
    Math.min(100, Math.round((elapsedCalendarDays / totalCalendarDays) * 100)),
  );
  const yieldProgressPct =
    totalEligibleDays > 0
      ? Math.max(0, Math.min(100, Math.round((completedEligibleDays / totalEligibleDays) * 100)))
      : 0;

  const expectedTotalReturn =
    Number(inv.expectedTotalReturn || 0) > 0
      ? new Prisma.Decimal(inv.expectedTotalReturn)
      : new Prisma.Decimal(inv.principalAmount)
          .mul(new Prisma.Decimal(inv.totalReturnRate || inv.interestRate || 0))
          .div(100);
  const actualSettledEarnings = new Prisma.Decimal(inv.accruedYieldNet || inv.interestAmount || 0);
  const remainingScheduledEarnings = Prisma.Decimal.max(
    new Prisma.Decimal(0),
    expectedTotalReturn.minus(actualSettledEarnings),
  );

  const creditedRows = timeline.filter((r) => r.status === 'CREDITED' && r.creditedAt);
  const lastCreditedAt =
    creditedRows.length > 0 ? creditedRows[creditedRows.length - 1].creditedAt : null;
  const nextScheduledRow = timeline.find(
    (r) => r.status === 'SCHEDULED' || r.status === 'DUE' || r.status === 'PENDING',
  );

  return {
    ...inv,
    overview: {
      planName: inv.plan?.name || String(snap.name || 'Investment Plan'),
      planCode: inv.plan?.code || String(snap.code || ''),
      yieldSchedule: yieldMode,
      durationDays: totalCalendarDays,
      totalReturnRate: Number(inv.totalReturnRate || inv.interestRate || 0).toFixed(4),
      principalAmount: new Prisma.Decimal(inv.principalAmount).toFixed(2),
      expectedTotalReturn: expectedTotalReturn.toFixed(2),
      actualSettledEarnings: actualSettledEarnings.toFixed(2),
      remainingScheduledEarnings: remainingScheduledEarnings.toFixed(2),
      startDate: inv.startDate,
      maturityDate: inv.maturityDate,
      elapsedCalendarDays,
      totalCalendarDays,
      elapsedPct,
      totalEligibleDays,
      completedEligibleDays,
      remainingEligibleDays,
      excludedWeekendDays,
      yieldProgressPct,
      lastCreditedAt,
      nextScheduledAt: nextScheduledRow ? nextScheduledRow.scheduledDate : null,
      capitalLockStatus: inv.principalReleasedAt
        ? 'RELEASED'
        : inv.status === InvestmentStatus.CANCELLED
          ? 'CANCELLED'
          : inv.status === InvestmentStatus.MATURED
            ? 'MATURED_AWAITING_RELEASE'
            : 'LOCKED_IN_PLAN',
      principalReleasedAt: inv.principalReleasedAt,
      principalReleaseLedgerId: inv.principalReleaseLedgerId,
    },
    completeSchedule: filteredTimeline,
    totalTimelineRows: timeline.length,
  };
}
