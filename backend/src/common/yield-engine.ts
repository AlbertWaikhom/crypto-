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

export const DEFAULT_YIELD_TIMEZONE = 'Asia/Kolkata';
export const DAILY_YIELD_HOUR_LOCAL = 12;
export const DAILY_YIELD_MINUTE_LOCAL = 0;

export function getConfiguredBusinessTimezone(): string {
  return (
    (process.env.YIELD_BUSINESS_TIMEZONE || DEFAULT_YIELD_TIMEZONE).trim() || DEFAULT_YIELD_TIMEZONE
  );
}

export function normalizeYieldScheduleMode(raw?: unknown): YieldScheduleMode {
  return String(raw || '')
    .trim()
    .toUpperCase() === 'EVERY_DAY'
    ? 'EVERY_DAY'
    : 'WEEKDAYS_ONLY';
}

const dateKeyFormatterCache = new Map<string, Intl.DateTimeFormat>();
const dateTimePartsFormatterCache = new Map<string, Intl.DateTimeFormat>();

export function getCalendarDateKeyInTimezone(
  date: Date,
  timeZone = getConfiguredBusinessTimezone(),
): string {
  let fmt = dateKeyFormatterCache.get(timeZone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    dateKeyFormatterCache.set(timeZone, fmt);
  }
  return fmt.format(date); // YYYY-MM-DD
}

export function getCalendarPartsInTimezone(
  date: Date,
  timeZone = getConfiguredBusinessTimezone(),
): { year: number; month: number; day: number; key: string } {
  const key = getCalendarDateKeyInTimezone(date, timeZone);
  const [y, m, d] = key.split('-').map(Number);
  return { year: y, month: m, day: d, key };
}

export function addCalendarDaysToDateParts(
  year: number,
  month: number,
  day: number,
  offsetDays: number,
): { year: number; month: number; day: number; key: string } {
  const shifted = new Date(Date.UTC(year, month - 1, day + offsetDays, 0, 0, 0, 0));
  const y = shifted.getUTCFullYear();
  const m = shifted.getUTCMonth() + 1;
  const d = shifted.getUTCDate();
  const key = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  return { year: y, month: m, day: d, key };
}

export function buildLocalTimeInTimezone(
  year: number,
  month: number,
  day: number,
  hour = DAILY_YIELD_HOUR_LOCAL,
  minute = DAILY_YIELD_MINUTE_LOCAL,
  second = 0,
  timeZone = getConfiguredBusinessTimezone(),
): Date {
  let fmt = dateTimePartsFormatterCache.get(timeZone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
    dateTimePartsFormatterCache.set(timeZone, fmt);
  }

  const utcGuessMs = Date.UTC(year, month - 1, day, hour, minute, second, 0);
  const parts = fmt.formatToParts(new Date(utcGuessMs));
  const map: Record<string, number> = {};
  for (const p of parts) {
    if (p.type !== 'literal') {
      map[p.type] = Number(p.value);
    }
  }
  const h = map.hour === 24 ? 0 : map.hour;
  const tzAsUtcMs = Date.UTC(map.year, map.month - 1, map.day, h, map.minute, map.second, 0);
  const offsetMs = tzAsUtcMs - utcGuessMs;
  return new Date(utcGuessMs - offsetMs);
}

export function getStartOfDayInTimezone(
  date: Date,
  timeZone = getConfiguredBusinessTimezone(),
): Date {
  const parts = getCalendarPartsInTimezone(date, timeZone);
  return buildLocalTimeInTimezone(parts.year, parts.month, parts.day, 0, 0, 0, timeZone);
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
  const startParts = getCalendarPartsInTimezone(startDate, timeZone);
  const eligibleDates: Date[] = [];
  let excludedWeekendDaysCount = 0;

  for (let offset = 1; offset <= duration; offset++) {
    const nextCal = addCalendarDaysToDateParts(
      startParts.year,
      startParts.month,
      startParts.day,
      offset,
    );
    const candidate = buildLocalTimeInTimezone(
      nextCal.year,
      nextCal.month,
      nextCal.day,
      DAILY_YIELD_HOUR_LOCAL,
      DAILY_YIELD_MINUTE_LOCAL,
      0,
      timeZone,
    );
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

export function extractCustomDailyRates(jsonVal: unknown): number[] | null {
  if (!Array.isArray(jsonVal) || jsonVal.length === 0) return null;
  const nums = jsonVal.map((v) => Number(v));
  return nums.every((n) => Number.isFinite(n)) ? nums : null;
}

let schedulerSweeperInFlight = false;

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

    if (!isEligibleYieldDay(schedule.scheduledDate, scheduleMode, tz)) {
      await tx.investmentDailySchedule.update({
        where: { id: schedule.id },
        data: { status: 'SKIPPED', errorMessage: 'Weekend excluded (Mon-Fri yield schedule)' },
      });
      return { skippedWeekend: true, settled: false, amount: new Prisma.Decimal(0) };
    }

    if (
      scheduleMode === 'WEEKDAYS_ONLY' &&
      isWeekendDateInTimezone(evalNow, tz) &&
      !options.allowWeekdayCatchupForMaturity
    ) {
      return { skippedWeekend: true, settled: false, amount: new Prisma.Decimal(0) };
    }

    await tx.$queryRaw`SELECT id FROM investments WHERE id = ${inv.id} FOR UPDATE`;
    const freshInv = await tx.investment.findUniqueOrThrow({ where: { id: inv.id } });

    if (!freshInv.autoYieldEnabled || freshInv.principalAmount.lte(0)) {
      await tx.investmentDailySchedule.update({
        where: { id: schedule.id },
        data: {
          status: 'SKIPPED',
          errorMessage: 'Automated yield disabled or zero active principal.',
        },
      });
      return { alreadySettled: true, settled: false, amount: new Prisma.Decimal(0) };
    }

    if (
      getCalendarDateKeyInTimezone(evalNow, tz) <=
        getCalendarDateKeyInTimezone(freshInv.startDate, tz) ||
      new Date(schedule.scheduledDate).getTime() > evalNow.getTime()
    ) {
      return { settled: false, amount: new Prisma.Decimal(0) };
    }

    const wallet = await callbacks.lockUserWallet(tx, inv.userId, inv.asset || 'USDT');

    let scheduledAmt = roundDecimal(schedule.scheduledAmount, 8);
    if (scheduledAmt.gt(0) && freshInv.expectedTotalReturn.gt(0)) {
      const futureNegCount = await tx.investmentDailySchedule.count({
        where: {
          investmentId: inv.id,
          status: 'PENDING',
          dayNumber: { gt: schedule.dayNumber },
          scheduledAmount: { lt: 0 },
        },
      });
      if (futureNegCount === 0) {
        const remainingCap = Prisma.Decimal.max(
          new Prisma.Decimal(0),
          freshInv.expectedTotalReturn.minus(freshInv.accruedYieldNet),
        );
        if (remainingCap.lte(0)) {
          await tx.investmentDailySchedule.update({
            where: { id: schedule.id },
            data: {
              status: 'SKIPPED',
              errorMessage: 'Agreed total investment return already distributed.',
            },
          });
          return { alreadySettled: true, settled: false, amount: new Prisma.Decimal(0) };
        }
        if (scheduledAmt.gt(remainingCap)) {
          scheduledAmt = roundDecimal(remainingCap, 8);
        }
      }
    }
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
          principalAmount: { gt: 0 },
          ...(weekendNow ? { yieldSchedule: 'EVERY_DAY' } : {}),
          ...(options.userIdFilter ? { userId: options.userIdFilter } : {}),
        },
      },
      orderBy: [{ investmentId: 'asc' }, { dayNumber: 'asc' }],
      take: 150,
      select: {
        id: true,
        status: true,
        attempts: true,
        updatedAt: true,
        investmentId: true,
        dayNumber: true,
        scheduledDate: true,
        investment: {
          select: {
            startDate: true,
            yieldSchedule: true,
          },
        },
      },
    });

    // Secondary explicit weekday + activation-day + retry backoff guard in application logic
    const todayTzKey = getCalendarDateKeyInTimezone(now, tz);
    const dueSchedules = rawDueSchedules.filter((row) => {
      if (row.investment?.startDate) {
        const startTzKey = getCalendarDateKeyInTimezone(row.investment.startDate, tz);
        if (todayTzKey <= startTzKey) return false;
      }
      if (
        row.status === 'FAILED' &&
        options.triggerType !== 'MANUAL_ADMIN_RUN' &&
        options.triggerType !== 'STARTUP_RECOVERY'
      ) {
        const backoffMinutes = Math.min(30, 2 ** Math.max(0, (row.attempts || 1) - 1));
        if (now.getTime() - new Date(row.updatedAt).getTime() < backoffMinutes * 60_000) {
          return false;
        }
      }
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
        await callbacks
          .recordAudit({
            actorRole: 'SYSTEM_SCHEDULER',
            action: AuditAction.YIELD_SCHEDULER_RUN,
            targetType: 'YIELD_SCHEDULE',
            targetId: row.id,
            newValue: {
              status: 'FAILED',
              investmentId: row.investmentId,
              dayNumber: row.dayNumber,
              attempt: (row.attempts || 0) + 1,
              error: msg.slice(0, 300),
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

export async function getUserInvestmentPortfolioSummary(
  prisma: PrismaClient,
  userId: string,
  options?: { range?: string; dateFrom?: string; dateTo?: string },
) {
  const tz = getConfiguredBusinessTimezone();
  const now = new Date();
  const weekendNow = isWeekendDateInTimezone(now, tz);
  const startOfBusinessDay = getStartOfDayInTimezone(now, tz);
  const todayKey = getCalendarDateKeyInTimezone(now, tz);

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
    if (r.creditedAt >= startOfBusinessDay) {
      todayYieldAllocation = todayYieldAllocation.plus(amt);
    }
    const dayKey = getCalendarDateKeyInTimezone(r.creditedAt, tz);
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
    const dayKey = getCalendarDateKeyInTimezone(s.scheduledDate, tz);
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
    const todayAnchorUtc = new Date(`${todayKey}T00:00:00.000Z`);
    let windowEndCal: Date = new Date(`${rawSortedDates[rawSortedDates.length - 1]}T00:00:00.000Z`);
    if (windowEndCal < todayAnchorUtc) windowEndCal = new Date(todayAnchorUtc);

    if (options?.dateFrom) {
      const parsedFrom = new Date(`${options.dateFrom.slice(0, 10)}T00:00:00.000Z`);
      windowStartCal = Number.isNaN(parsedFrom.getTime())
        ? new Date(todayAnchorUtc.getTime() - 29 * 86_400_000)
        : parsedFrom;
      if (options?.dateTo) {
        const parsedTo = new Date(`${options.dateTo.slice(0, 10)}T00:00:00.000Z`);
        if (!Number.isNaN(parsedTo.getTime()) && parsedTo >= windowStartCal) {
          windowEndCal = parsedTo;
        }
      }
    } else if (range === '7d') {
      windowStartCal = new Date(todayAnchorUtc.getTime() - 6 * 86_400_000);
    } else if (range === '30d') {
      windowStartCal = new Date(todayAnchorUtc.getTime() - 29 * 86_400_000);
    } else if (range === '90d') {
      windowStartCal = new Date(todayAnchorUtc.getTime() - 89 * 86_400_000);
    } else if (range === 'ytd') {
      windowStartCal = new Date(Date.UTC(todayAnchorUtc.getUTCFullYear(), 0, 1));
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

export async function getAdminAutomatedYieldOverview(prisma: PrismaClient) {
  const now = new Date();
  const tz = getConfiguredBusinessTimezone();
  const weekendNow = isWeekendDateInTimezone(now, tz);
  const startOfUtcDay = getStartOfDayInTimezone(now, tz);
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
    dailyCreditTimeLabel: '12:00 PM IST',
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

export async function backfillAndNormalizeYieldSchedules(
  prisma: PrismaClient,
  callbacks?: Pick<YieldEngineCallbacks, 'recordAudit'>,
): Promise<{
  backfilledInvestmentsCount: number;
  createdScheduleRowsCount: number;
  normalizedPendingRowsCount: number;
  reconciledAlreadyPaidCount: number;
}> {
  const tz = getConfiguredBusinessTimezone();
  let acquiredLock = false;

  try {
    const lockRes = await prisma.$queryRaw<Array<{ acquired: number | bigint | null }>>`
        SELECT GET_LOCK('navrix_yield_backfill_lock', 0) AS acquired
      `.catch(() => [{ acquired: 1 }]);
    acquiredLock = Number(lockRes?.[0]?.acquired ?? 0) === 1;
    if (!acquiredLock) {
      return {
        backfilledInvestmentsCount: 0,
        createdScheduleRowsCount: 0,
        normalizedPendingRowsCount: 0,
        reconciledAlreadyPaidCount: 0,
      };
    }

    let backfilledInvestmentsCount = 0;
    let createdScheduleRowsCount = 0;
    let normalizedPendingRowsCount = 0;
    let reconciledAlreadyPaidCount = 0;

    const investmentsWithPending = await prisma.investment.findMany({
      where: {
        status: { in: [InvestmentStatus.ACTIVE, InvestmentStatus.MATURED] },
        dailySchedules: { some: { status: 'PENDING' } },
      },
      select: {
        id: true,
        investmentUid: true,
        startDate: true,
        yieldSchedule: true,
        nextYieldAt: true,
        dailySchedules: {
          where: { status: { in: ['PENDING', 'SETTLED', 'FAILED'] } },
          orderBy: { dayNumber: 'asc' },
          select: { id: true, dayNumber: true, scheduledDate: true, status: true },
        },
      },
    });

    for (const inv of investmentsWithPending) {
      const startParts = getCalendarPartsInTimezone(inv.startDate, tz);
      const mode = normalizeYieldScheduleMode(inv.yieldSchedule);
      const usedDayKeys = new Set<string>();

      for (const s of inv.dailySchedules) {
        if (s.status !== 'PENDING') {
          usedDayKeys.add(getCalendarDateKeyInTimezone(s.scheduledDate, tz));
        }
      }

      for (const s of inv.dailySchedules) {
        if (s.status !== 'PENDING') continue;
        let targetParts = getCalendarPartsInTimezone(s.scheduledDate, tz);

        let offsetShift = 0;
        while (offsetShift < 30) {
          const candidateParts = addCalendarDaysToDateParts(
            targetParts.year,
            targetParts.month,
            targetParts.day,
            offsetShift,
          );
          const candidateNoon = buildLocalTimeInTimezone(
            candidateParts.year,
            candidateParts.month,
            candidateParts.day,
            DAILY_YIELD_HOUR_LOCAL,
            DAILY_YIELD_MINUTE_LOCAL,
            0,
            tz,
          );
          const afterStart = candidateParts.key > startParts.key;
          const eligible = isEligibleYieldDay(candidateNoon, mode, tz);
          if (afterStart && eligible && !usedDayKeys.has(candidateParts.key)) {
            targetParts = candidateParts;
            break;
          }
          offsetShift += 1;
        }

        usedDayKeys.add(targetParts.key);
        const exactNoon = buildLocalTimeInTimezone(
          targetParts.year,
          targetParts.month,
          targetParts.day,
          DAILY_YIELD_HOUR_LOCAL,
          DAILY_YIELD_MINUTE_LOCAL,
          0,
          tz,
        );

        if (Math.abs(new Date(s.scheduledDate).getTime() - exactNoon.getTime()) > 1000) {
          await prisma.investmentDailySchedule.update({
            where: { id: s.id },
            data: { scheduledDate: exactNoon },
          });
          normalizedPendingRowsCount += 1;
        }
      }

      const nextPending = await prisma.investmentDailySchedule.findFirst({
        where: { investmentId: inv.id, status: { in: ['PENDING', 'FAILED'] } },
        orderBy: { dayNumber: 'asc' },
        select: { scheduledDate: true },
      });
      const nextTs = nextPending?.scheduledDate ?? null;
      if ((inv.nextYieldAt?.getTime() ?? null) !== (nextTs?.getTime() ?? null)) {
        await prisma.investment.update({
          where: { id: inv.id },
          data: { nextYieldAt: nextTs },
        });
      }
    }

    // Step 2: Backfill legacy active/matured investments that have zero dailySchedules rows
    const missingScheduleInvs = await prisma.investment.findMany({
      where: {
        status: { in: [InvestmentStatus.ACTIVE, InvestmentStatus.MATURED] },
        principalAmount: { gt: 0 },
        dailySchedules: { none: {} },
      },
      include: {
        plan: {
          select: {
            durationDays: true,
            totalReturnRate: true,
            interestRate: true,
            indicativeMinRate: true,
            autoYieldEnabled: true,
            yieldSchedule: true,
            dailyYieldScheduleJson: true,
          },
        },
        interestRecords: {
          orderBy: { creditedAt: 'asc' },
          select: {
            id: true,
            amount: true,
            isAutomated: true,
            entryType: true,
            periodKey: true,
            creditedAt: true,
          },
        },
      },
    });

    for (const inv of missingScheduleInvs) {
      const snap = (
        inv.termsSnapshot && typeof inv.termsSnapshot === 'object' ? inv.termsSnapshot : {}
      ) as Record<string, unknown>;

      const durationDays = Math.max(
        1,
        Number(
          snap.durationDays ||
            inv.plan?.durationDays ||
            Math.round((inv.maturityDate.getTime() - inv.startDate.getTime()) / 86_400_000) ||
            30,
        ),
      );
      const rawRate =
        Number(inv.totalReturnRate || 0) > 0
          ? inv.totalReturnRate
          : Number(inv.interestRate || 0) > 0
            ? inv.interestRate
            : inv.plan?.totalReturnRate && Number(inv.plan.totalReturnRate) > 0
              ? inv.plan.totalReturnRate
              : inv.plan?.interestRate && Number(inv.plan.interestRate) > 0
                ? inv.plan.interestRate
                : inv.plan?.indicativeMinRate || 0;
      const totalRateDec = roundDecimal(rawRate || 0, 4);
      const yieldMode = normalizeYieldScheduleMode(
        inv.yieldSchedule ?? snap.yieldSchedule ?? inv.plan?.yieldSchedule ?? 'WEEKDAYS_ONLY',
      );
      const customRates = extractCustomDailyRates(inv.plan?.dailyYieldScheduleJson);

      const { expectedTotalReturn, items } = generateVariableDailySchedule({
        durationDays,
        totalReturnRate: totalRateDec,
        principalAmount: inv.principalAmount,
        startDate: inv.startDate,
        yieldSchedule: yieldMode,
        timezone: tz,
        customDailyRates: customRates,
      });

      if (items.length === 0) continue;

      const resolvedExpected =
        Number(inv.expectedTotalReturn || 0) > 0
          ? roundDecimal(inv.expectedTotalReturn, 8)
          : expectedTotalReturn;

      // Determine how much of the agreed scheduled return was already satisfied prior to backfill
      let automatedCreditedSum = new Prisma.Decimal(0);
      let latestAutomatedCreditAt: Date | null = null;
      for (const ir of inv.interestRecords) {
        if (ir.isAutomated && !String(ir.periodKey || '').includes('BONUS')) {
          automatedCreditedSum = automatedCreditedSum.plus(ir.amount || 0);
          latestAutomatedCreditAt = ir.creditedAt;
        }
      }

      const priorDistributed = Prisma.Decimal.max(
        automatedCreditedSum,
        new Prisma.Decimal(inv.accruedYieldNet || 0),
      );
      const alreadyFullyCovered = resolvedExpected.gt(0) && priorDistributed.gte(resolvedExpected);

      await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM investments WHERE id = ${inv.id} FOR UPDATE`;
        const existingCount = await tx.investmentDailySchedule.count({
          where: { investmentId: inv.id },
        });
        if (existingCount > 0) return;

        let runningCovered = new Prisma.Decimal(0);
        let settledDaysCount = 0;
        const rowsToInsert = items.map((item) => {
          let rowStatus = 'PENDING';
          let settledAt: Date | null = null;
          let errorMessage: string | null = null;

          if (alreadyFullyCovered) {
            rowStatus = 'SKIPPED';
            errorMessage =
              'Agreed total investment return already satisfied prior to schedule backfill.';
            reconciledAlreadyPaidCount += 1;
          } else if (
            automatedCreditedSum.gt(0) &&
            item.scheduledAmount.gt(0) &&
            runningCovered.plus(item.scheduledAmount).lte(automatedCreditedSum)
          ) {
            rowStatus = 'SETTLED';
            settledAt = latestAutomatedCreditAt || new Date();
            runningCovered = runningCovered.plus(item.scheduledAmount);
            settledDaysCount = item.dayNumber;
            reconciledAlreadyPaidCount += 1;
          }

          return {
            investmentId: inv.id,
            dayNumber: item.dayNumber,
            scheduledDate: item.scheduledDate,
            periodKey: item.periodKey,
            scheduledRate: item.scheduledRate,
            scheduledAmount: item.scheduledAmount,
            entryType: item.entryType,
            status: rowStatus,
            settledAt,
            errorMessage,
          };
        });

        await tx.investmentDailySchedule.createMany({
          data: rowsToInsert,
          skipDuplicates: true,
        });

        const firstPending = rowsToInsert.find((r) => r.status === 'PENDING');
        await tx.investment.update({
          where: { id: inv.id },
          data: {
            totalReturnRate:
              Number(inv.totalReturnRate || 0) > 0 ? inv.totalReturnRate : totalRateDec,
            expectedTotalReturn: resolvedExpected,
            yieldSchedule: yieldMode,
            lastYieldDay: Math.max(inv.lastYieldDay, settledDaysCount),
            nextYieldAt: inv.autoYieldEnabled && firstPending ? firstPending.scheduledDate : null,
          },
        });

        if (callbacks?.recordAudit) {
          await callbacks.recordAudit(
            {
              actorRole: 'SYSTEM_MIGRATION',
              action: AuditAction.YIELD_SCHEDULER_RUN,
              targetType: 'INVESTMENT',
              targetId: inv.investmentUid,
              newValue: {
                event: 'YIELD_SCHEDULE_BACKFILLED',
                scheduleCount: rowsToInsert.length,
                alreadySatisfiedSlots: settledDaysCount,
                fullyCoveredPrior: alreadyFullyCovered,
                businessTimezone: tz,
              },
            },
            tx,
          );
        }

        backfilledInvestmentsCount += 1;
        createdScheduleRowsCount += rowsToInsert.length;
      });
    }

    return {
      backfilledInvestmentsCount,
      createdScheduleRowsCount,
      normalizedPendingRowsCount,
      reconciledAlreadyPaidCount,
    };
  } finally {
    if (acquiredLock) {
      await prisma.$queryRaw`SELECT RELEASE_LOCK('navrix_yield_backfill_lock')`.catch(
        () => undefined,
      );
    }
  }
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
    const key = getCalendarDateKeyInTimezone(new Date(s.scheduledDate), tz);
    scheduledByDayKey.set(key, s);
  }

  const startParts = getCalendarPartsInTimezone(startUtc, tz);

  const timeline: CompleteScheduleTimelineRow[] = [];
  let runningCumulative = new Prisma.Decimal(0);
  let totalEligibleDays = 0;
  let completedEligibleDays = 0;
  let remainingEligibleDays = 0;
  let excludedWeekendDays = 0;
  const seenInterestIds = new Set<string>();

  for (let calDay = 1; calDay <= totalCalendarDays; calDay++) {
    const calParts = addCalendarDaysToDateParts(
      startParts.year,
      startParts.month,
      startParts.day,
      calDay,
    );
    const calDate = buildLocalTimeInTimezone(
      calParts.year,
      calParts.month,
      calParts.day,
      DAILY_YIELD_HOUR_LOCAL,
      DAILY_YIELD_MINUTE_LOCAL,
      0,
      tz,
    );
    const dayKey = calParts.key;
    const weekdayName =
      new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'long' }).format(calDate) ||
      WEEKDAY_LABELS[calDate.getUTCDay()] ||
      'Monday';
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
      } else if (sched.status === 'SKIPPED') {
        if (isWeekend && yieldMode === 'WEEKDAYS_ONLY') {
          displayStatus = 'SKIPPED_WEEKEND';
        } else {
          displayStatus = 'ADJUSTED';
        }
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
        notes: 'Weekend – No Credit',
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
  const failedCount = timeline.filter((r) => r.status === 'FAILED').length;
  const dailyYieldAmount = nextScheduledRow
    ? nextScheduledRow.scheduledYieldAmount
    : totalEligibleDays > 0
      ? expectedTotalReturn.div(totalEligibleDays).toFixed(2)
      : '0.00';

  let manualCreditedDec = new Prisma.Decimal(0);
  let reconciliationCreditedDec = new Prisma.Decimal(0);
  let automatedCreditedDec = new Prisma.Decimal(0);
  for (const ir of inv.interestRecords || []) {
    const amt = new Prisma.Decimal(ir.amount || 0);
    if (ir.entryType === 'HISTORICAL_RECONCILIATION') {
      reconciliationCreditedDec = reconciliationCreditedDec.plus(amt);
    } else if (!ir.isAutomated || ir.entryType === 'ADMIN_ADJUSTMENT') {
      manualCreditedDec = manualCreditedDec.plus(amt);
    } else {
      automatedCreditedDec = automatedCreditedDec.plus(amt);
    }
  }
  const trueSettledDec =
    (inv.interestRecords || []).length > 0
      ? manualCreditedDec.plus(reconciliationCreditedDec).plus(automatedCreditedDec)
      : actualSettledEarnings;
  const remainingCalendarDays = Math.max(0, totalCalendarDays - elapsedCalendarDays);

  return {
    ...inv,
    overview: {
      planName: inv.plan?.name || String(snap.name || 'Investment Plan'),
      planCode: inv.plan?.code || String(snap.code || ''),
      yieldSchedule: yieldMode,
      businessTimezone: tz,
      dailyCreditTimeLabel: '12:00 PM IST',
      dailyYieldAmount,
      durationDays: totalCalendarDays,
      totalReturnRate: Number(inv.totalReturnRate || inv.interestRate || 0).toFixed(4),
      principalAmount: new Prisma.Decimal(inv.principalAmount).toFixed(2),
      expectedTotalReturn: expectedTotalReturn.toFixed(2),
      actualSettledEarnings: trueSettledDec.toFixed(2),
      manualCreditedTotal: manualCreditedDec.toFixed(2),
      reconciliationCreditedTotal: reconciliationCreditedDec.toFixed(2),
      automatedCreditedTotal: automatedCreditedDec.toFixed(2),
      remainingScheduledEarnings: Prisma.Decimal.max(
        new Prisma.Decimal(0),
        expectedTotalReturn.minus(trueSettledDec),
      ).toFixed(2),
      startDate: inv.startDate,
      maturityDate: inv.maturityDate,
      elapsedCalendarDays,
      remainingCalendarDays,
      totalCalendarDays,
      elapsedPct,
      totalEligibleDays,
      completedEligibleDays,
      remainingEligibleDays,
      failedScheduleCount: failedCount,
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

export interface ReconciliationMigrationItemReport {
  investmentUid: string;
  userUid: string;
  userName: string;
  planName: string;
  principalAmount: string;
  startDate: string;
  maturityDate: string;
  durationDays: number;
  eligibleWeekdaysTotal: number;
  dueWeekdaysCount: number;
  expectedTotalReturn: string;
  totalDueScheduledYield: string;
  manualPreviouslyCredited: string;
  automatedPreviouslyCredited: string;
  reconciliationPreviouslyCredited: string;
  totalPreviouslyCredited: string;
  outstandingYield: string;
  creditedNowUsdt: string;
  nextScheduledAt: string | null;
  status:
    | 'WOULD_CREDIT_RECONCILIATION'
    | 'CREDITED_RECONCILIATION'
    | 'RECONCILED_ZERO_DUE'
    | 'FLAGGED_EXCESS_PRIOR_CREDITS'
    | 'INSUFFICIENT_TREASURY_FUNDING'
    | 'SKIPPED_ZERO_PRINCIPAL';
  notes: string;
}

/**
 * Unified one-time & idempotent migration + historical missing-yield reconciliation engine:
 * - Standardizes all eligible active/matured investments onto Mon–Fri (WEEKDAYS_ONLY) at 12:00 PM IST.
 * - Counts Saturdays & Sundays inside total investment calendar duration without extending maturityDate.
 * - Compares due weekday yield since original startDate against actual investment InterestRecords only.
 * - Credits positive missing balance atomically as "Historical Yield Reconciliation", flags excess credits
 *   without deducting from wallets, and supports full dryRun preview before committing wallet changes.
 */
export async function migrateAndReconcileInvestments(
  prisma: PrismaClient,
  callbacks: YieldEngineCallbacks,
  options: {
    dryRun?: boolean;
    adminId?: string | null;
    actorRole?: string | null;
    now?: Date;
    meta?: { ipAddress?: string | null; userAgent?: string | null; requestId?: string | null };
  } = {},
) {
  const dryRun = options.dryRun !== false;
  const tz = getConfiguredBusinessTimezone();
  const now = options.now ?? new Date();
  let acquiredLock = false;

  if (!dryRun) {
    const lockRes = await prisma.$queryRaw<Array<{ acquired: number | bigint | null }>>`
        SELECT GET_LOCK('navrix_hist_reconcile_lock', 0) AS acquired
      `.catch(() => [{ acquired: 1 }]);
    acquiredLock = Number(lockRes?.[0]?.acquired ?? 0) === 1;
    if (!acquiredLock) {
      throw new Error('Historical yield reconciliation migration is already running.');
    }
  }

  try {
    const [depositAgg, withdrawalAgg, investments] = await Promise.all([
      prisma.deposit.aggregate({
        where: { status: 'APPROVED' },
        _sum: { verifiedAmount: true, requestedAmount: true },
      }),
      prisma.withdrawal.aggregate({
        where: { status: 'COMPLETED' },
        _sum: { amount: true },
      }),
      prisma.investment.findMany({
        where: { status: { in: [InvestmentStatus.ACTIVE, InvestmentStatus.MATURED] } },
        orderBy: { startDate: 'asc' },
        include: {
          user: { select: { id: true, publicUid: true, name: true, email: true } },
          plan: {
            select: {
              name: true,
              durationDays: true,
              totalReturnRate: true,
              interestRate: true,
              indicativeMinRate: true,
              dailyYieldScheduleJson: true,
            },
          },
          dailySchedules: {
            orderBy: { dayNumber: 'asc' },
            include: { interestRecord: { select: { id: true } } },
          },
          interestRecords: {
            where: { status: 'CREDITED' },
            orderBy: { creditedAt: 'asc' },
          },
        },
      }),
    ]);

    const grossIn = new Prisma.Decimal(
      depositAgg._sum.verifiedAmount || depositAgg._sum.requestedAmount || 0,
    );
    const grossOut = new Prisma.Decimal(withdrawalAgg._sum.amount || 0);
    let availableFunding = Prisma.Decimal.max(new Prisma.Decimal(0), grossIn.minus(grossOut));

    const reportItems: ReconciliationMigrationItemReport[] = [];
    let totalOutstandingCredited = new Prisma.Decimal(0);
    let totalFlaggedExcessCount = 0;
    let totalReconciledCount = 0;
    let totalCreditedCount = 0;

    for (const inv of investments) {
      const snap = (
        inv.termsSnapshot && typeof inv.termsSnapshot === 'object' ? inv.termsSnapshot : {}
      ) as Record<string, unknown>;
      const planName = String(inv.plan?.name || snap.name || 'Investment Plan');
      const principal = roundDecimal(inv.principalAmount || 0, 8);

      if (principal.lte(0)) {
        reportItems.push({
          investmentUid: inv.investmentUid,
          userUid: inv.user.publicUid,
          userName: inv.user.name,
          planName,
          principalAmount: '0.00',
          startDate: inv.startDate.toISOString(),
          maturityDate: inv.maturityDate.toISOString(),
          durationDays: 0,
          eligibleWeekdaysTotal: 0,
          dueWeekdaysCount: 0,
          expectedTotalReturn: '0.00',
          totalDueScheduledYield: '0.00',
          manualPreviouslyCredited: '0.00',
          automatedPreviouslyCredited: '0.00',
          reconciliationPreviouslyCredited: '0.00',
          totalPreviouslyCredited: '0.00',
          outstandingYield: '0.00',
          creditedNowUsdt: '0.00',
          nextScheduledAt: null,
          status: 'SKIPPED_ZERO_PRINCIPAL',
          notes: 'Skipped zero-principal placeholder record without touching wallet balances.',
        });
        continue;
      }

      const durationDays = Math.max(
        1,
        Number(
          snap.durationDays ||
            inv.plan?.durationDays ||
            Math.round((inv.maturityDate.getTime() - inv.startDate.getTime()) / 86_400_000) ||
            30,
        ),
      );

      const rawRate =
        Number(inv.totalReturnRate || 0) > 0
          ? inv.totalReturnRate
          : Number(inv.interestRate || 0) > 0
            ? inv.interestRate
            : inv.plan?.totalReturnRate && Number(inv.plan.totalReturnRate) > 0
              ? inv.plan.totalReturnRate
              : inv.plan?.interestRate && Number(inv.plan.interestRate) > 0
                ? inv.plan.interestRate
                : inv.plan?.indicativeMinRate || 0;
      const totalRateDec = roundDecimal(rawRate || 0, 4);
      const yieldMode: YieldScheduleMode = 'WEEKDAYS_ONLY';
      const customRates = extractCustomDailyRates(inv.plan?.dailyYieldScheduleJson);

      const generated = generateVariableDailySchedule({
        durationDays,
        totalReturnRate: totalRateDec,
        principalAmount: principal,
        startDate: inv.startDate,
        yieldSchedule: yieldMode,
        timezone: tz,
        customDailyRates: customRates,
      });

      const resolvedExpected =
        Number(inv.expectedTotalReturn || 0) > 0
          ? roundDecimal(inv.expectedTotalReturn, 8)
          : generated.expectedTotalReturn;

      const existingMatchesEligible =
        inv.dailySchedules.length === generated.items.length &&
        inv.dailySchedules.every(
          (row, idx) =>
            getCalendarDateKeyInTimezone(row.scheduledDate, tz) ===
            getCalendarDateKeyInTimezone(generated.items[idx].scheduledDate, tz),
        );

      const items = existingMatchesEligible
        ? generated.items.map((genItem, idx) => {
            const existingRow = inv.dailySchedules[idx];
            return {
              ...genItem,
              scheduledRate: roundDecimal(existingRow.scheduledRate, 4),
              scheduledAmount: roundDecimal(existingRow.scheduledAmount, 8),
              entryType: (existingRow.entryType as typeof genItem.entryType) || genItem.entryType,
            };
          })
        : generated.items;

      let manualPrev = new Prisma.Decimal(0);
      let autoPrev = new Prisma.Decimal(0);
      let reconcilePrev = new Prisma.Decimal(0);
      let latestPrevAt: Date | null = null;

      for (const ir of inv.interestRecords) {
        const amt = roundDecimal(ir.amount || 0, 8);
        latestPrevAt = ir.creditedAt;
        if (ir.entryType === 'HISTORICAL_RECONCILIATION') {
          reconcilePrev = reconcilePrev.plus(amt);
        } else if (!ir.isAutomated || ir.entryType === 'ADMIN_ADJUSTMENT') {
          manualPrev = manualPrev.plus(amt);
        } else {
          autoPrev = autoPrev.plus(amt);
        }
      }

      const totalPreviouslyCredited = roundDecimal(
        manualPrev.plus(autoPrev).plus(reconcilePrev),
        8,
      );

      const nowIstKey = getCalendarDateKeyInTimezone(now, tz);
      const startIstKey = getCalendarDateKeyInTimezone(inv.startDate, tz);
      const dueItems = items.filter((item) => {
        const itemIstKey = getCalendarDateKeyInTimezone(item.scheduledDate, tz);
        return (
          itemIstKey > startIstKey &&
          item.scheduledDate.getTime() <= now.getTime() &&
          itemIstKey <= nowIstKey
        );
      });
      const totalDueScheduledYield = dueItems.reduce(
        (acc, it) => acc.plus(it.scheduledAmount),
        new Prisma.Decimal(0),
      );
      const rawOutstanding = roundDecimal(totalDueScheduledYield.minus(totalPreviouslyCredited), 8);
      // Cap missing reconciliation credit so total cumulative return cannot exceed agreed expectedTotalReturn
      const maxRemainingAgreed = Prisma.Decimal.max(
        new Prisma.Decimal(0),
        resolvedExpected.minus(totalPreviouslyCredited),
      );
      const cappedOutstanding = rawOutstanding.gt(0)
        ? Prisma.Decimal.min(rawOutstanding, maxRemainingAgreed)
        : rawOutstanding;

      let status: ReconciliationMigrationItemReport['status'] = 'RECONCILED_ZERO_DUE';
      let creditedNow = new Prisma.Decimal(0);
      let notes = '';

      if (cappedOutstanding.gt(0)) {
        if (availableFunding.lt(cappedOutstanding)) {
          status = 'INSUFFICIENT_TREASURY_FUNDING';
          notes = `Insufficient net treasury funding (${availableFunding.toFixed(2)} USDT available vs ${cappedOutstanding.toFixed(2)} USDT due).`;
        } else if (dryRun) {
          status = 'WOULD_CREDIT_RECONCILIATION';
          creditedNow = cappedOutstanding;
          availableFunding = availableFunding.minus(cappedOutstanding);
          notes = `Dry run: ${dueItems.length} due weekday(s) total ${totalDueScheduledYield.toFixed(2)} USDT; ${cappedOutstanding.toFixed(2)} USDT eligible for Historical Yield Reconciliation.`;
        } else {
          creditedNow = cappedOutstanding;
          availableFunding = availableFunding.minus(cappedOutstanding);
          status = 'CREDITED_RECONCILIATION';
          notes = `Historical Yield Reconciliation credited ${cappedOutstanding.toFixed(2)} USDT across ${dueItems.length} missed weekday slot(s).`;
        }
      } else if (rawOutstanding.lt(0)) {
        status = 'FLAGGED_EXCESS_PRIOR_CREDITS';
        totalFlaggedExcessCount += 1;
        notes = `Previously credited (${totalPreviouslyCredited.toFixed(2)} USDT) exceeds due scheduled yield (${totalDueScheduledYield.toFixed(2)} USDT). Flagged without deducting wallet balance.`;
      } else {
        notes =
          dueItems.length === 0
            ? 'No weekday installments due prior to next 12:00 PM IST cycle.'
            : 'Previously credited yield matches due weekday yield.';
      }

      const nextFutureSlot = items.find((it) => it.scheduledDate.getTime() > now.getTime()) || null;

      if (!dryRun) {
        const finalTotalCreditedAfter = totalPreviouslyCredited.plus(
          status === 'CREDITED_RECONCILIATION' ? creditedNow : new Prisma.Decimal(0),
        );
        const alreadyHitFullCap =
          resolvedExpected.gt(0) && finalTotalCreditedAfter.gte(resolvedExpected);

        await prisma.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT id FROM investments WHERE id = ${inv.id} FOR UPDATE`;
          const freshInv = await tx.investment.findUniqueOrThrow({ where: { id: inv.id } });

          // Replace unsettled schedules cleanly with Mon-Fri 12:00 PM IST schedule rows while preserving linked settled InterestRecords
          const hasSettledScheduleLinks = inv.dailySchedules.some(
            (s) => s.status === 'SETTLED' && s.interestRecord,
          );
          if (!hasSettledScheduleLinks) {
            await tx.investmentDailySchedule.deleteMany({ where: { investmentId: inv.id } });
            await tx.investmentDailySchedule.createMany({
              data: items.map((item) => {
                const isDue = item.scheduledDate.getTime() <= now.getTime();
                let rowStatus = 'PENDING';
                let settledAt: Date | null = null;
                let errorMessage: string | null = null;
                if (alreadyHitFullCap) {
                  rowStatus = isDue ? 'SETTLED' : 'SKIPPED';
                  settledAt = isDue ? latestPrevAt || now : null;
                  errorMessage = isDue
                    ? 'Settled during historical reconciliation.'
                    : 'Agreed total investment return already reached; future auto-credit skipped.';
                } else if (isDue && status !== 'INSUFFICIENT_TREASURY_FUNDING') {
                  rowStatus = 'SETTLED';
                  settledAt = status === 'CREDITED_RECONCILIATION' ? now : latestPrevAt || now;
                  errorMessage =
                    status === 'CREDITED_RECONCILIATION'
                      ? 'Settled via Historical Yield Reconciliation.'
                      : 'Covered by prior yield credits.';
                }
                return {
                  investmentId: inv.id,
                  dayNumber: item.dayNumber,
                  scheduledDate: item.scheduledDate,
                  periodKey: item.periodKey,
                  scheduledRate: item.scheduledRate,
                  scheduledAmount: item.scheduledAmount,
                  entryType: item.entryType,
                  status: rowStatus,
                  settledAt,
                  errorMessage,
                };
              }),
              skipDuplicates: true,
            });
          } else {
            // Preserve settled rows with linked InterestRecords, purge future/unsettled weekend or stale rows,
            // and re-create remaining Mon-Fri 12:00 PM IST weekday schedules cleanly.
            await tx.investmentDailySchedule.deleteMany({
              where: { investmentId: inv.id, status: { not: 'SETTLED' } },
            });
            const settledRows = inv.dailySchedules.filter((s) => s.status === 'SETTLED');
            const settledDayKeys = new Set(
              settledRows.map((s) => getCalendarDateKeyInTimezone(s.scheduledDate, tz)),
            );
            const usedPeriodKeys = new Set(settledRows.map((s) => s.periodKey));
            let nextDayNum = settledRows.reduce(
              (mx, s) => Math.max(mx, Number(s.dayNumber || 0)),
              0,
            );
            const futureItems = items.filter((item) => {
              const key = getCalendarDateKeyInTimezone(item.scheduledDate, tz);
              return !settledDayKeys.has(key);
            });
            if (futureItems.length > 0) {
              await tx.investmentDailySchedule.createMany({
                data: futureItems.map((item) => {
                  nextDayNum += 1;
                  let periodKey = `DAY-${String(nextDayNum).padStart(3, '0')}`;
                  while (usedPeriodKeys.has(periodKey)) {
                    nextDayNum += 1;
                    periodKey = `DAY-${String(nextDayNum).padStart(3, '0')}`;
                  }
                  usedPeriodKeys.add(periodKey);
                  const isDue = item.scheduledDate.getTime() <= now.getTime();
                  let rowStatus = 'PENDING';
                  let settledAt: Date | null = null;
                  let errorMessage: string | null = null;
                  if (alreadyHitFullCap) {
                    rowStatus = isDue ? 'SETTLED' : 'SKIPPED';
                    settledAt = isDue ? latestPrevAt || now : null;
                    errorMessage = isDue
                      ? 'Settled during historical reconciliation.'
                      : 'Agreed total investment return already reached; future auto-credit skipped.';
                  } else if (isDue && status !== 'INSUFFICIENT_TREASURY_FUNDING') {
                    rowStatus = 'SETTLED';
                    settledAt = status === 'CREDITED_RECONCILIATION' ? now : latestPrevAt || now;
                    errorMessage =
                      status === 'CREDITED_RECONCILIATION'
                        ? 'Settled via Historical Yield Reconciliation.'
                        : 'Covered by prior yield credits.';
                  }
                  return {
                    investmentId: inv.id,
                    dayNumber: nextDayNum,
                    scheduledDate: item.scheduledDate,
                    periodKey,
                    scheduledRate: item.scheduledRate,
                    scheduledAmount: item.scheduledAmount,
                    entryType: item.entryType,
                    status: rowStatus,
                    settledAt,
                    errorMessage,
                  };
                }),
                skipDuplicates: true,
              });
            }
          }

          let updatedCreditedTotal = finalTotalCreditedAfter;
          const idemKey = `yield:hist-reconcile:${inv.id}`;
          if (status === 'CREDITED_RECONCILIATION' && creditedNow.gt(0)) {
            const existingIdem = await tx.ledgerEntry.findUnique({
              where: { idempotencyKey: idemKey },
            });
            if (!existingIdem) {
              const wallet = await callbacks.lockUserWallet(tx, inv.userId, inv.asset || 'USDT');
              const equityBefore = wallet.availableBalance
                .plus(wallet.lockedBalance)
                .plus(wallet.investedBalance);
              const ledgerUid = await callbacks.nextReadableUid(tx, 'LED', true);
              const ledgerEntry = await tx.ledgerEntry.create({
                data: {
                  ledgerUid,
                  userId: inv.userId,
                  walletId: wallet.id,
                  transactionType: LedgerTransactionType.INTEREST,
                  direction: LedgerDirection.CREDIT,
                  asset: inv.asset || 'USDT',
                  amount: creditedNow,
                  balanceBefore: equityBefore,
                  balanceAfter: equityBefore.plus(creditedNow),
                  referenceType: 'INVESTMENT',
                  referenceId: inv.investmentUid,
                  idempotencyKey: idemKey,
                  description: `Historical Yield Reconciliation — missing previous interest (${inv.investmentUid})`,
                  createdById: options.adminId ?? null,
                },
              });

              await tx.wallet.update({
                where: { id: wallet.id },
                data: {
                  availableBalance: wallet.availableBalance.plus(creditedNow),
                  availableProfit: wallet.availableProfit.plus(creditedNow),
                  version: { increment: 1 },
                },
              });

              const interestUid = await callbacks.nextReadableUid(tx, 'INT', true);
              const pctEquiv = principal.gt(0)
                ? roundDecimal(creditedNow.div(principal).mul(100), 4)
                : new Prisma.Decimal(0);
              await tx.interestRecord.create({
                data: {
                  interestUid,
                  investmentId: inv.id,
                  userId: inv.userId,
                  periodKey: `HIST-RECONCILE-${nowIstKey}`,
                  dayNumber: dueItems.length,
                  entryType: 'HISTORICAL_RECONCILIATION',
                  isAutomated: true,
                  calculationModel: InterestCalculationModel.FIXED_AMOUNT,
                  rateApplied: pctEquiv,
                  principalSnapshot: principal,
                  amount: creditedNow,
                  ledgerEntryId: ledgerEntry.id,
                  status: 'CREDITED',
                  description: 'Historical Yield Reconciliation — missing previous interest',
                  createdById: options.adminId ?? null,
                },
              });

              await callbacks.notifyUser(
                {
                  userId: inv.userId,
                  eventType: NotificationEventType.YIELD_ALLOCATED,
                  title: 'Historical Yield Reconciliation Credited',
                  message: `+${creditedNow.toFixed(2)} USDT missing historical yield was reconciled and credited for ${inv.investmentUid}. Future weekday yields continue automatically at 12:00 PM IST.`,
                  metadata: { investmentUid: inv.investmentUid, amount: creditedNow.toFixed(2) },
                },
                tx,
              );
            } else {
              updatedCreditedTotal = totalPreviouslyCredited;
              creditedNow = new Prisma.Decimal(0);
              status = 'RECONCILED_ZERO_DUE';
              notes = 'Historical reconciliation already applied (idempotent guard).';
            }
          }

          await tx.investment.update({
            where: { id: freshInv.id },
            data: {
              yieldSchedule: 'WEEKDAYS_ONLY',
              autoYieldEnabled: true,
              totalReturnRate: totalRateDec,
              expectedTotalReturn: resolvedExpected,
              accruedYieldNet: updatedCreditedTotal,
              settledEarnings: updatedCreditedTotal,
              interestAmount: updatedCreditedTotal,
              lastYieldDay: dueItems.length,
              nextYieldAt:
                !alreadyHitFullCap && nextFutureSlot ? nextFutureSlot.scheduledDate : null,
            },
          });

          await callbacks.recordAudit(
            {
              adminId: options.adminId ?? null,
              actorRole: options.actorRole || 'SYSTEM_MIGRATION',
              action: AuditAction.YIELD_SCHEDULER_RUN,
              targetType: 'INVESTMENT',
              targetId: inv.investmentUid,
              newValue: {
                event: 'HISTORICAL_YIELD_MIGRATION',
                status,
                dueWeekdaysCount: dueItems.length,
                totalDueScheduledYield: totalDueScheduledYield.toFixed(2),
                totalPreviouslyCredited: totalPreviouslyCredited.toFixed(2),
                creditedNow: creditedNow.toFixed(2),
                businessTimezone: tz,
              },
              ...(options.meta || {}),
            },
            tx,
          );
        });
        invalidateUserPortfolioCache(inv.userId);
      }

      if (creditedNow.gt(0)) {
        totalCreditedCount += 1;
        totalOutstandingCredited = totalOutstandingCredited.plus(creditedNow);
      }
      totalReconciledCount += 1;

      reportItems.push({
        investmentUid: inv.investmentUid,
        userUid: inv.user.publicUid,
        userName: inv.user.name,
        planName,
        principalAmount: principal.toFixed(2),
        startDate: inv.startDate.toISOString(),
        maturityDate: inv.maturityDate.toISOString(),
        durationDays,
        eligibleWeekdaysTotal: items.length,
        dueWeekdaysCount: dueItems.length,
        expectedTotalReturn: resolvedExpected.toFixed(2),
        totalDueScheduledYield: totalDueScheduledYield.toFixed(2),
        manualPreviouslyCredited: manualPrev.toFixed(2),
        automatedPreviouslyCredited: autoPrev.toFixed(2),
        reconciliationPreviouslyCredited: reconcilePrev.toFixed(2),
        totalPreviouslyCredited: totalPreviouslyCredited.toFixed(2),
        outstandingYield: cappedOutstanding.toFixed(2),
        creditedNowUsdt: creditedNow.toFixed(2),
        nextScheduledAt: nextFutureSlot ? nextFutureSlot.scheduledDate.toISOString() : null,
        status,
        notes,
      });
    }

    return {
      dryRun,
      executedAt: now.toISOString(),
      businessTimezone: tz,
      availableTreasuryFundingUsdt: availableFunding.toFixed(2),
      totals: {
        scanned: investments.length,
        reconciled: totalReconciledCount,
        creditedCount: totalCreditedCount,
        totalOutstandingCreditedUsdt: totalOutstandingCredited.toFixed(2),
        flaggedExcessCount: totalFlaggedExcessCount,
      },
      items: reportItems,
    };
  } finally {
    if (acquiredLock) {
      await prisma.$queryRaw`SELECT RELEASE_LOCK('navrix_hist_reconcile_lock')`.catch(
        () => undefined,
      );
    }
  }
}
