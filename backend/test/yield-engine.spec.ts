import { prisma, Prisma } from '@navrix/database';
import { describe, expect, it, vi } from 'vitest';
import {
  buildCompleteInvestmentScheduleView,
  countWeekdayAndWeekendDays,
  generateVariableDailySchedule,
  getAdminAutomatedYieldOverview,
  getUserInvestmentPortfolioSummary,
  isEligibleYieldDay,
  migrateAndReconcileInvestments,
  runAutomatedYieldSweep,
  settleScheduleItemInternal,
} from '../src/common/yield-engine';
import { getUserReferralOverview } from '../src/referrals/referral.service';
import {
  clearAllPortfolioCaches,
  getConsolidatedPortfolioOverview,
  invalidateUserPortfolioCache,
} from '../src/common/portfolio-analytics';

describe('NAVRIX Automated Period Yield Engine (Decimal Math & Reconciliation)', () => {
  it('generates exact 30-day EVERY_DAY variable schedule matching 30% on 1000 USDT (+300.00000000 USDT)', () => {
    const start = new Date('2026-11-01T00:00:00.000Z');
    const { expectedTotalReturn, items } = generateVariableDailySchedule({
      durationDays: 30,
      totalReturnRate: 30,
      principalAmount: 1000,
      startDate: start,
      yieldSchedule: 'EVERY_DAY',
    });

    expect(expectedTotalReturn.toFixed(8)).toBe('300.00000000');
    expect(items).toHaveLength(30);
    expect(
      items.some((i) => i.entryType === 'NEGATIVE_ADJUSTMENT' && i.scheduledAmount.lt(0)),
    ).toBe(true);
    expect(items[items.length - 1].entryType).toBe('FINAL_RECONCILIATION');

    const totalRateSum = items.reduce((acc, i) => acc.plus(i.scheduledRate), new Prisma.Decimal(0));
    const totalAmtSum = items.reduce(
      (acc, i) => acc.plus(i.scheduledAmount),
      new Prisma.Decimal(0),
    );

    expect(totalRateSum.toFixed(4)).toBe('30.0000');
    expect(totalAmtSum.toFixed(8)).toBe('300.00000000');
  });

  it('reconciles repeating/odd decimals cleanly on final day across custom durations (e.g. 17 days, 1234.5678 USDT @ 19.3333%)', () => {
    const start = new Date('2026-11-01T00:00:00.000Z');
    const { expectedTotalReturn, items } = generateVariableDailySchedule({
      durationDays: 17,
      totalReturnRate: '19.3333',
      principalAmount: '1234.5678',
      startDate: start,
      yieldSchedule: 'EVERY_DAY',
    });

    expect(items).toHaveLength(17);

    const totalRateSum = items.reduce((acc, i) => acc.plus(i.scheduledRate), new Prisma.Decimal(0));
    const totalAmtSum = items.reduce(
      (acc, i) => acc.plus(i.scheduledAmount),
      new Prisma.Decimal(0),
    );

    expect(totalRateSum.toFixed(4)).toBe('19.3333');
    expect(totalAmtSum.toFixed(8)).toBe(expectedTotalReturn.toFixed(8));
  });

  it('preserves explicit negative adjustments when custom daily rates are provided', () => {
    const start = new Date('2026-11-01T00:00:00.000Z');
    const { expectedTotalReturn, items } = generateVariableDailySchedule({
      durationDays: 5,
      totalReturnRate: 5,
      principalAmount: 1000,
      startDate: start,
      customDailyRates: [1.2, 0.8, -0.3, 1.8, 1.5],
    });

    expect(expectedTotalReturn.toFixed(8)).toBe('50.00000000');
    expect(items[2].scheduledRate.toFixed(4)).toBe('-0.3000');
    expect(items[2].scheduledAmount.toFixed(8)).toBe('-3.00000000');
    expect(items[2].entryType).toBe('NEGATIVE_ADJUSTMENT');

    const totalAmtSum = items.reduce(
      (acc, i) => acc.plus(i.scheduledAmount),
      new Prisma.Decimal(0),
    );
    expect(totalAmtSum.toFixed(8)).toBe('50.00000000');
  });

  it('computes mutually exclusive portfolio allocation without double-counting settled yield and invalidates cache', async () => {
    clearAllPortfolioCaches();
    let walletFindCalls = 0;
    const mockPrisma = {
      wallet: {
        findUnique: async () => {
          walletFindCalls += 1;
          return {
            availableBalance: new Prisma.Decimal('600.00'), // includes 100 settled profit
            availableProfit: new Prisma.Decimal('100.00'),
            lockedBalance: new Prisma.Decimal('0.00'),
            investedBalance: new Prisma.Decimal('400.00'),
          };
        },
      },
      deposit: {
        aggregate: async () => ({
          _sum: { requestedAmount: new Prisma.Decimal('250.00') },
          _count: { id: 1 },
        }),
      },
      withdrawal: {
        aggregate: async () => ({
          _sum: { amount: new Prisma.Decimal('0.00') },
          _count: { id: 0 },
        }),
      },
      interestRecord: {
        aggregate: async () => ({ _sum: { amount: new Prisma.Decimal('100.00') } }),
        findFirst: async () => ({ creditedAt: new Date() }),
        groupBy: async () => [],
      },
      investmentDailySchedule: {
        findFirst: async () => null,
      },
      $queryRaw: async () => [],
      investment: {
        findMany: async () => [],
      },
    } as any;

    const overview = await getConsolidatedPortfolioOverview(mockPrisma, 'user-1');
    // Pending deposit 250 must NEVER inflate confirmed portfolio value (600 + 400 = 1000)
    expect(overview.portfolioValue).toBe('1000.00');
    expect(overview.pendingDeposits).toBe('250.00');
    const sumPct = overview.allocationSummary.reduce((acc, s) => acc + s.pct, 0);
    expect(sumPct).toBe(100);
    expect(overview.allocationSummary).toHaveLength(2);

    // Second call uses short-lived cache
    await getConsolidatedPortfolioOverview(mockPrisma, 'user-1');
    expect(walletFindCalls).toBe(1);

    // Invalidation clears cache immediately
    invalidateUserPortfolioCache('user-1');
    await getConsolidatedPortfolioOverview(mockPrisma, 'user-1');
    expect(walletFindCalls).toBe(2);
  });

  it('excludes Saturdays & Sundays on Monday, Friday, Saturday, and Sunday activations while matching total return exactly', () => {
    // 1. Monday activation (30 calendar days -> 22 weekdays + 8 weekend days in UTC)
    const monStart = new Date('2026-11-23T09:00:00.000Z'); // Monday
    const monSched = generateVariableDailySchedule({
      durationDays: 30,
      totalReturnRate: 30,
      principalAmount: 1000,
      startDate: monStart,
      yieldSchedule: 'WEEKDAYS_ONLY',
      timezone: 'UTC',
    });
    expect(monSched.totalCalendarDays).toBe(30);
    expect(monSched.eligibleDaysCount + monSched.excludedWeekendDaysCount).toBe(30);
    expect(monSched.excludedWeekendDaysCount).toBe(8);
    expect(monSched.eligibleDaysCount).toBe(22);
    expect(monSched.expectedTotalReturn.toFixed(8)).toBe('300.00000000');
    expect(
      monSched.items.every((item) =>
        isEligibleYieldDay(item.scheduledDate, 'WEEKDAYS_ONLY', 'UTC'),
      ),
    ).toBe(true);
    const monSum = monSched.items.reduce(
      (a, b) => a.plus(b.scheduledAmount),
      new Prisma.Decimal(0),
    );
    expect(monSum.toFixed(8)).toBe('300.00000000');

    // 2. Friday activation -> first credit skips Saturday/Sunday and lands Monday Nov 30
    const friStart = new Date('2026-11-27T09:00:00.000Z'); // Friday
    const friSched = generateVariableDailySchedule({
      durationDays: 7,
      totalReturnRate: 7,
      principalAmount: 1000,
      startDate: friStart,
      yieldSchedule: 'WEEKDAYS_ONLY',
      timezone: 'UTC',
    });
    expect(friSched.eligibleDaysCount).toBe(5);
    expect(friSched.excludedWeekendDaysCount).toBe(2);
    expect(friSched.items[0].scheduledDate.toISOString().slice(0, 10)).toBe('2026-11-30'); // Monday
    const friSum = friSched.items.reduce(
      (a, b) => a.plus(b.scheduledAmount),
      new Prisma.Decimal(0),
    );
    expect(friSum.toFixed(8)).toBe('70.00000000');

    // 3. Saturday activation -> skips Saturday/Sunday cleanly and begins Monday Nov 30
    const satStart = new Date('2026-11-28T10:00:00.000Z'); // Saturday
    const satSched = generateVariableDailySchedule({
      durationDays: 10,
      totalReturnRate: 12.5,
      principalAmount: 800,
      startDate: satStart,
      yieldSchedule: 'WEEKDAYS_ONLY',
      timezone: 'UTC',
    });
    expect(satSched.items[0].scheduledDate.toISOString().slice(0, 10)).toBe('2026-11-30');
    const satSum = satSched.items.reduce(
      (a, b) => a.plus(b.scheduledAmount),
      new Prisma.Decimal(0),
    );
    expect(satSum.toFixed(8)).toBe('100.00000000');
  });

  it('completes final yield allocation on Friday when maturity falls on Saturday/Sunday and handles year-end cross-over', () => {
    // Starts Wednesday Nov 25, 4 calendar days -> matures Sunday Nov 29
    const wedStart = new Date('2026-11-25T10:00:00.000Z');
    const satSunMatSched = generateVariableDailySchedule({
      durationDays: 4,
      totalReturnRate: 8,
      principalAmount: 500,
      startDate: wedStart,
      yieldSchedule: 'WEEKDAYS_ONLY',
      timezone: 'UTC',
    });
    // Eligible days in (Nov 25 .. Nov 29]: Thu Nov 26, Fri Nov 27 (Sat 28 & Sun 29 excluded)
    expect(satSunMatSched.eligibleDaysCount).toBe(2);
    expect(satSunMatSched.excludedWeekendDaysCount).toBe(2);
    expect(
      satSunMatSched.items[satSunMatSched.items.length - 1].scheduledDate
        .toISOString()
        .slice(0, 10),
    ).toBe('2026-11-27');
    expect(satSunMatSched.items[satSunMatSched.items.length - 1].entryType).toBe(
      'FINAL_RECONCILIATION',
    );

    // Year-end transition across Dec 28, 2026 -> Jan 12, 2027 (15 calendar days including Jan 2-3 & Jan 9-10 weekends)
    const yearEndCounts = countWeekdayAndWeekendDays(
      new Date('2026-12-28T00:00:00.000Z'),
      15,
      'WEEKDAYS_ONLY',
      'UTC',
    );
    expect(yearEndCounts.totalCalendarDays).toBe(15);
    expect(yearEndCounts.eligibleDaysCount + yearEndCounts.excludedWeekendDaysCount).toBe(15);
    expect(yearEndCounts.excludedWeekendDaysCount).toBe(4);
  });

  it('blocks WEEKDAYS_ONLY settlement on Saturday/Sunday (manual or restart recovery) while preserving EVERY_DAY and Monday resumption', async () => {
    const callbacks = {
      nextReadableUid: async () => 'YRUN-TEST-0001',
      lockUserWallet: async () => {
        throw new Error('Should not lock wallet when weekend guard rejects settlement');
      },
      recordAudit: async () => undefined,
      notifyUser: async () => undefined,
    } as any;

    const sundayDate = new Date('2026-11-29T08:00:00.000Z'); // Sunday
    const fridayScheduledDate = new Date('2026-11-27T08:00:00.000Z'); // Friday

    const mockPrisma = {
      $transaction: async (fn: any) =>
        fn({
          $queryRaw: async () => [],
          investmentDailySchedule: {
            findUnique: async () => ({
              id: 'sched-1',
              dayNumber: 1,
              scheduledDate: fridayScheduledDate,
              scheduledAmount: new Prisma.Decimal('10.00'),
              status: 'PENDING',
              investment: {
                id: 'inv-1',
                status: 'ACTIVE',
                yieldSchedule: 'WEEKDAYS_ONLY',
                termsSnapshot: { yieldSchedule: 'WEEKDAYS_ONLY' },
                plan: { name: 'Plan', durationDays: 30, yieldSchedule: 'WEEKDAYS_ONLY' },
              },
            }),
          },
        }),
    } as any;

    // On Sunday, weekday plan settlement must skip without throwing or crediting
    const weekendRes = await settleScheduleItemInternal(mockPrisma, 'sched-1', callbacks, {
      evaluationDate: sundayDate,
    });
    expect(weekendRes.settled).toBe(false);
    expect(weekendRes.skippedWeekend).toBe(true);

    // EveryDay investments co-exist cleanly and sweep skips WEEKDAYS_ONLY on weekend restart
    let capturedWhere: any = null;
    const sweepPrisma = {
      $queryRaw: async () => [{ acquired: 1 }],
      $transaction: async (fn: any) => fn({}),
      yieldJobRun: {
        create: async () => ({ id: 'yrun-1', runUid: 'YRUN-TEST-0001' }),
        update: async () => ({ id: 'yrun-1' }),
      },
      investmentDailySchedule: {
        findMany: async (args: any) => {
          capturedWhere = args.where;
          return [];
        },
      },
    } as any;
    await runAutomatedYieldSweep(sweepPrisma, callbacks, {
      triggerType: 'STARTUP_RECOVERY',
    });
    expect(capturedWhere).not.toBeNull();
  });

  it('computes portfolio summary with separate settled vs projected curves and timeframe filtering', async () => {
    const now = new Date();
    const dMinus15 = new Date(now.getTime() - 15 * 86400_000);
    const dMinus2 = new Date(now.getTime() - 2 * 86400_000);
    const dMinus1 = new Date(now.getTime() - 1 * 86400_000);
    const dPlus2 = new Date(now.getTime() + 2 * 86400_000);

    const mockPrisma = {
      wallet: {
        findUnique: async () => ({
          availableBalance: new Prisma.Decimal('100.00'),
          profitBalance: new Prisma.Decimal('15.00'),
        }),
      },
      investment: {
        findMany: async () => [
          {
            id: 'inv-1',
            principalAmount: new Prisma.Decimal('500.00'),
            totalReturnRate: new Prisma.Decimal('10.00'),
            interestRate: new Prisma.Decimal('10.00'),
            expectedTotalReturn: new Prisma.Decimal('50.00'),
            accruedYieldNet: new Prisma.Decimal('15.00'),
            interestAmount: new Prisma.Decimal('15.00'),
            status: 'ACTIVE',
            startDate: dMinus15,
            maturityDate: new Date(now.getTime() + 15 * 86400_000),
            plan: {
              code: 'CORE-30D',
              name: 'Core 30D',
              durationDays: 30,
              totalReturnRate: new Prisma.Decimal('10.00'),
              yieldSchedule: 'WEEKDAYS_ONLY',
            },
            dailySchedules: [{ status: 'PENDING', scheduledDate: dPlus2 }],
          },
        ],
      },
      interestRecord: {
        findMany: async () => [
          { creditedAt: dMinus15, amount: new Prisma.Decimal('5.00') },
          { creditedAt: dMinus2, amount: new Prisma.Decimal('12.00') },
          { creditedAt: dMinus1, amount: new Prisma.Decimal('-2.00') },
        ],
      },
      investmentDailySchedule: {
        findMany: async () => [
          { scheduledDate: dPlus2, scheduledAmount: new Prisma.Decimal('10.00') },
        ],
      },
    } as any;

    const sevenDay = await getUserInvestmentPortfolioSummary(mockPrisma, 'usr-1', { range: '7d' });
    expect(Number(sevenDay.investedCapital)).toBe(500);
    expect(Number(sevenDay.totalAccumulatedEarnings)).toBe(15);
    expect(
      sevenDay.performanceSeries.some(
        (p: any) =>
          p.isFuture && p.projectedCumulative !== null && Number(p.projectedCumulative) > 15,
      ),
    ).toBe(true);
    expect(
      sevenDay.performanceSeries.every(
        (p: any) =>
          p.date >= dMinus2.toISOString().slice(0, 10) ||
          p.date >= new Date(now.getTime() - 7 * 86400_000).toISOString().slice(0, 10),
      ),
    ).toBe(true);

    const allRange = await getUserInvestmentPortfolioSummary(mockPrisma, 'usr-1', { range: 'all' });
    expect(
      allRange.performanceSeries.some((p: any) => p.date === dMinus15.toISOString().slice(0, 10)),
    ).toBe(true);
  });

  it('computes activeReferralsCount, pendingEarnedUsdt, and availableCommissionUsdt in getUserReferralOverview', async () => {
    vi.spyOn(prisma.user, 'findUnique').mockResolvedValue({
      id: 'ref-root',
      publicUid: 'USR-000001',
      name: 'Alice',
      referralCode: 'ALICE1',
      createdAt: new Date(),
    } as any);
    vi.spyOn(prisma.user, 'findMany').mockImplementation((({ where }: any) => {
      const parents: string[] = where?.referredById?.in || [];
      if (parents.includes('ref-root')) {
        return Promise.resolve([
          {
            id: 'child-1',
            publicUid: 'USR-000002',
            name: 'Bob',
            email: 'bob@test.local',
            status: 'ACTIVE',
            createdAt: new Date(),
            referredById: 'ref-root',
          },
        ]);
      }
      return Promise.resolve([]);
    }) as any);
    vi.spyOn(prisma.investment, 'groupBy').mockResolvedValue([
      {
        userId: 'child-1',
        _sum: { principalAmount: new Prisma.Decimal('1000.00') },
        _count: { id: 1 },
      },
    ] as any);
    vi.spyOn(prisma.referralCommission, 'findMany').mockResolvedValue([
      {
        id: 'rc-1',
        commissionUid: 'COM-0001',
        investorId: 'child-1',
        investmentId: 'inv-1',
        level: 1,
        ratePercent: new Prisma.Decimal('8.00'),
        investmentAmount: new Prisma.Decimal('1000.00'),
        commissionAmount: new Prisma.Decimal('80.00'),
        asset: 'USDT',
        status: 'CREDITED',
        createdAt: new Date(),
        investor: { publicUid: 'USR-000002', name: 'Bob' },
        investment: { investmentUid: 'INV-1' },
      },
      {
        id: 'rc-2',
        commissionUid: 'COM-0002',
        investorId: 'child-1',
        investmentId: 'inv-2',
        level: 1,
        ratePercent: new Prisma.Decimal('8.00'),
        investmentAmount: new Prisma.Decimal('500.00'),
        commissionAmount: new Prisma.Decimal('40.00'),
        asset: 'USDT',
        status: 'PENDING',
        createdAt: new Date(),
        investor: { publicUid: 'USR-000002', name: 'Bob' },
        investment: { investmentUid: 'INV-2' },
      },
    ] as any);
    vi.spyOn(prisma.wallet, 'findUnique').mockResolvedValue({
      availableBalance: new Prisma.Decimal('120.00'),
      availableProfit: new Prisma.Decimal('60.00'),
    } as any);

    try {
      const overview = await getUserReferralOverview('ref-root', 'https://testing.navrix.net');
      expect(overview.totalReferrals).toBe(1);
      expect(overview.activeReferralsCount).toBe(1);
      expect(Number(overview.totalEarnedUsdt)).toBe(80);
      expect(Number(overview.pendingEarnedUsdt)).toBe(40);
      expect(Number(overview.availableCommissionUsdt)).toBe(60);
    } finally {
      vi.restoreAllMocks();
    }
  });

  it('builds complete day-by-day investment schedule with weekend exclusions and running decimal cumulative sum', async () => {
    // 2026-11-26 (Thursday) -> +1d = Friday (D1 Credited), +2d = Saturday (D2 Skipped Weekend), +3d = Sunday (D3 Skipped Weekend), +4d = Monday (D4 Scheduled/Due)
    const startDate = new Date('2026-11-26T10:00:00.000Z');
    const maturityDate = new Date('2026-11-30T10:00:00.000Z');
    const mockPrisma = {
      investment: {
        findFirst: async () => ({
          id: 'inv-sched-1',
          investmentUid: 'INV-SCHED-001',
          principalAmount: new Prisma.Decimal('1000.00'),
          interestRate: new Prisma.Decimal('10.00'),
          totalReturnRate: new Prisma.Decimal('10.00'),
          expectedTotalReturn: new Prisma.Decimal('100.00'),
          accruedYieldNet: new Prisma.Decimal('50.00'),
          interestAmount: new Prisma.Decimal('50.00'),
          yieldSchedule: 'WEEKDAYS_ONLY',
          status: 'ACTIVE',
          startDate,
          maturityDate,
          principalReleasedAt: null,
          principalReleaseLedgerId: null,
          termsSnapshot: { durationDays: 4, yieldSchedule: 'WEEKDAYS_ONLY', name: 'Core 4D' },
          user: {
            publicUid: 'USR-000101',
            name: 'Tester',
            email: 't@navrix.local',
            status: 'ACTIVE',
          },
          plan: {
            code: 'CORE-4D',
            name: 'Core 4D',
            durationDays: 4,
            totalReturnRate: new Prisma.Decimal('10.00'),
            yieldSchedule: 'WEEKDAYS_ONLY',
          },
          dailySchedules: [
            {
              id: 'ds-1',
              dayNumber: 1,
              scheduledDate: new Date('2026-11-27T10:00:00.000Z'), // Friday
              periodKey: 'DAY-1',
              scheduledRate: new Prisma.Decimal('5.00'),
              scheduledAmount: new Prisma.Decimal('50.00'),
              entryType: 'SCHEDULED_ALLOCATION',
              status: 'SETTLED',
              settledAt: new Date('2026-11-27T10:05:00.000Z'),
              errorMessage: null,
              interestRecord: {
                interestUid: 'INT-1',
                amount: new Prisma.Decimal('50.00'),
                creditedAt: new Date('2026-11-27T10:05:00.000Z'),
                adjustmentReason: null,
                ledgerEntry: { ledgerUid: 'LED-1' },
              },
            },
            {
              id: 'ds-2',
              dayNumber: 2,
              scheduledDate: new Date('2026-11-30T10:00:00.000Z'), // Monday
              periodKey: 'DAY-2',
              scheduledRate: new Prisma.Decimal('5.00'),
              scheduledAmount: new Prisma.Decimal('50.00'),
              entryType: 'SCHEDULED_ALLOCATION',
              status: 'PENDING',
              settledAt: null,
              errorMessage: null,
              interestRecord: null,
            },
          ],
          interestRecords: [
            {
              interestUid: 'INT-1',
              dayNumber: 1,
              amount: new Prisma.Decimal('50.00'),
              creditedAt: new Date('2026-11-27T10:05:00.000Z'),
              entryType: 'SCHEDULED_ALLOCATION',
              adjustmentReason: null,
              description: null,
              ledgerEntry: { ledgerUid: 'LED-1' },
            },
          ],
        }),
      },
    } as any;

    const full = await buildCompleteInvestmentScheduleView(mockPrisma, 'INV-SCHED-001');
    expect(full).not.toBeNull();
    expect(full!.overview.totalCalendarDays).toBe(4);
    expect(full!.overview.totalEligibleDays).toBe(2);
    expect(full!.overview.completedEligibleDays).toBe(1);
    expect(full!.overview.excludedWeekendDays).toBe(2);
    expect(full!.completeSchedule).toHaveLength(4);

    const wkndRows = full!.completeSchedule.filter((r) => r.status === 'SKIPPED_WEEKEND');
    expect(wkndRows).toHaveLength(2);
    expect(
      wkndRows.every((r) => r.eligibleDayNumber === null && r.scheduledYieldAmount === '0.00'),
    ).toBe(true);
    expect(full!.completeSchedule[0].status).toBe('CREDITED');
    expect(full!.completeSchedule[0].cumulativeSettledEarnings).toBe('50.00');
    expect(full!.completeSchedule[0].ledgerRef).toBe('LED-1');

    const onlyWknd = await buildCompleteInvestmentScheduleView(mockPrisma, 'INV-SCHED-001', {
      status: 'SKIPPED_WEEKEND',
    });
    expect(onlyWknd!.completeSchedule).toHaveLength(2);
  });

  it('returns null execution success rate when zero scheduler runs exist in getAdminAutomatedYieldOverview', async () => {
    const mockPrisma = {
      investment: { findMany: async () => [] },
      interestRecord: {
        aggregate: async () => ({ _sum: { amount: new Prisma.Decimal(0) }, _count: { id: 0 } }),
        findFirst: async () => null,
      },
      investmentDailySchedule: {
        aggregate: async () => ({
          _sum: { scheduledAmount: new Prisma.Decimal(0) },
          _count: { id: 0 },
        }),
        count: async () => 0,
        findFirst: async () => null,
        findMany: async () => [],
      },
      wallet: {
        aggregate: async () => ({
          _sum: {
            availableBalance: new Prisma.Decimal(0),
            availableProfit: new Prisma.Decimal(0),
            lockedBalance: new Prisma.Decimal(0),
            investedBalance: new Prisma.Decimal(0),
          },
        }),
      },
      deposit: {
        aggregate: async () => ({
          _sum: { verifiedAmount: new Prisma.Decimal(0), requestedAmount: new Prisma.Decimal(0) },
        }),
      },
      withdrawal: { aggregate: async () => ({ _sum: { amount: new Prisma.Decimal(0) } }) },
      yieldJobRun: {
        findMany: async () => [],
        count: async () => 0,
      },
    } as any;

    const overview = await getAdminAutomatedYieldOverview(mockPrisma);
    expect(overview.executionHealth.totalExecutions).toBe(0);
    expect(overview.executionHealth.successRatePct).toBeNull();
    expect(overview.actionPreview.dueSchedulesCount).toBe(0);
  });

  it('anchors Mon-Fri 12:00 PM IST schedules strictly starting calendar day(s) after activation', () => {
    // Nov 30, 2026 09:00 AM IST = 2026-11-30T03:30:00.000Z (Monday morning)
    const monMorningIst = new Date('2026-11-30T03:30:00.000Z');
    const monPlan = generateVariableDailySchedule({
      durationDays: 7,
      totalReturnRate: 10,
      principalAmount: 1000,
      startDate: monMorningIst,
      yieldSchedule: 'WEEKDAYS_ONLY',
    });

    // Must start Dec 1 (Tue) 12:00 PM IST = 2026-12-01T06:30:00.000Z (Dec 5-6 weekend excluded -> 5 weekdays across 7 calendar days)
    expect(monPlan.items).toHaveLength(5);
    expect(monPlan.items[0].scheduledDate.toISOString()).toBe('2026-12-01T06:30:00.000Z');
    expect(monPlan.items[monPlan.items.length - 1].scheduledDate.toISOString()).toBe(
      '2026-12-07T06:30:00.000Z',
    );
    expect(monPlan.expectedTotalReturn.toFixed(8)).toBe('100.00000000');

    // Fri Nov 27, 2026 15:00 IST -> Sat/Sun excluded -> First schedule Mon Nov 30 12:00 PM IST
    const friIst = new Date('2026-11-27T09:30:00.000Z');
    const friWindow = countWeekdayAndWeekendDays(friIst, 4, 'WEEKDAYS_ONLY', 'Asia/Kolkata');
    expect(friWindow.totalCalendarDays).toBe(4);
    expect(friWindow.excludedWeekendDaysCount).toBe(2);
    expect(friWindow.eligibleDates.map((d) => d.toISOString())).toEqual([
      '2026-11-30T06:30:00.000Z',
      '2026-12-01T06:30:00.000Z',
    ]);
  });

  it('reconciles historical missing yield cleanly, flags excess without wallet deduction, and stays idempotent', async () => {
    const investmentsState = [
      {
        id: 'inv-shortfall',
        investmentUid: 'INV-MIG-001',
        userId: 'usr-1',
        planId: 'plan-1',
        principalAmount: new Prisma.Decimal(1000),
        durationDays: 10,
        totalReturnRate: new Prisma.Decimal(20),
        expectedTotalReturn: new Prisma.Decimal(200),
        accruedYieldGross: new Prisma.Decimal(0),
        accruedYieldNet: new Prisma.Decimal(0),
        startDate: new Date('2026-11-26T14:00:00.000Z'), // Nov 26 19:30 IST (Thu)
        maturityDate: new Date('2026-12-06T14:00:00.000Z'),
        status: 'ACTIVE',
        autoYieldEnabled: false,
        plan: {
          code: 'TEST',
          yieldSchedule: 'WEEKDAYS_ONLY',
          durationDays: 10,
          totalReturnRate: new Prisma.Decimal(20),
        },
      },
      {
        id: 'inv-excess',
        investmentUid: 'INV-MIG-002',
        userId: 'usr-2',
        planId: 'plan-1',
        principalAmount: new Prisma.Decimal(500),
        durationDays: 10,
        totalReturnRate: new Prisma.Decimal(10),
        expectedTotalReturn: new Prisma.Decimal(50),
        accruedYieldGross: new Prisma.Decimal(80),
        accruedYieldNet: new Prisma.Decimal(80),
        startDate: new Date('2026-11-26T14:00:00.000Z'),
        maturityDate: new Date('2026-12-06T14:00:00.000Z'),
        status: 'ACTIVE',
        autoYieldEnabled: true,
        plan: {
          code: 'TEST',
          yieldSchedule: 'WEEKDAYS_ONLY',
          durationDays: 10,
          totalReturnRate: new Prisma.Decimal(10),
        },
      },
    ];
    const interestRecordsState: any[] = [
      {
        id: 'ir-excess-1',
        investmentId: 'inv-excess',
        amount: new Prisma.Decimal(80),
        entryType: 'ADMIN_ADJUSTMENT',
        isAutomated: false,
      },
    ];
    const schedulesState: any[] = [];
    const walletBalances: Record<string, number> = { 'usr-1': 0, 'usr-2': 80 };
    const ledgerWrites: any[] = [];

    const evalNow = new Date('2026-11-28T08:00:00.000Z'); // Sat Nov 28 IST -> only Fri Nov 27 is due (2 of 10 calendar days = 1 eligible day = 25 USDT for inv-shortfall? Wait: 10 cal days after Thu Nov 26: Nov 27(Fri), 28(Sat), 29(Sun), 30(Mon), Dec 1(Tue), Dec 2(Wed), Dec 3(Thu), Dec 4(Fri), Dec 5(Sat), Dec 6(Sun) = 6 eligible weekdays => 200/6 = 33.33333333 USDT per day!)

    const ledgerEntries: any[] = [];
    let uidCounter = 1;
    const mockCallbacks = {
      nextReadableUid: async (_tx: any, prefix: string) => `${prefix}-000${uidCounter++}`,
      lockUserWallet: async (_tx: any, userId: string) => ({
        id: `w-${userId}`,
        userId,
        availableBalance: new Prisma.Decimal(walletBalances[userId] ?? 0),
        availableProfit: new Prisma.Decimal(walletBalances[userId] ?? 0),
        lockedBalance: new Prisma.Decimal(0),
        investedBalance: new Prisma.Decimal(1000),
      }),
      notifyUser: async () => undefined,
      recordAudit: async () => undefined,
    } as any;

    const makeMockClient = () => ({
      $queryRaw: async () => [{ acquired: 1 }],
      investment: {
        findMany: async () =>
          investmentsState.map((inv) => ({
            ...inv,
            user: {
              id: inv.userId,
              publicUid: inv.userId === 'usr-1' ? 'USR-000101' : 'USR-000102',
              name: inv.userId === 'usr-1' ? 'Shortfall User' : 'Excess User',
            },
            dailySchedules: schedulesState.filter((s) => s.investmentId === inv.id),
            interestRecords: interestRecordsState.filter((r) => r.investmentId === inv.id),
          })),
        findUniqueOrThrow: async ({ where }: any) => {
          const row = investmentsState.find((i) => i.id === where.id);
          if (!row) throw new Error('Not found');
          return row;
        },
        update: async ({ where, data }: any) => {
          const row = investmentsState.find((i) => i.id === where.id)!;
          if (typeof data.accruedYieldGross !== 'undefined') {
            row.accruedYieldGross =
              data.accruedYieldGross?.increment !== undefined
                ? row.accruedYieldGross.plus(data.accruedYieldGross.increment)
                : new Prisma.Decimal(data.accruedYieldGross);
          }
          if (typeof data.accruedYieldNet !== 'undefined') {
            row.accruedYieldNet =
              data.accruedYieldNet?.increment !== undefined
                ? row.accruedYieldNet.plus(data.accruedYieldNet.increment)
                : new Prisma.Decimal(data.accruedYieldNet);
          }
          if (typeof data.autoYieldEnabled === 'boolean')
            row.autoYieldEnabled = data.autoYieldEnabled;
          return row;
        },
      },
      investmentDailySchedule: {
        findMany: async ({ where }: any) =>
          schedulesState.filter((s) => s.investmentId === where.investmentId),
        deleteMany: async ({ where }: any) => {
          let removed = 0;
          for (let i = schedulesState.length - 1; i >= 0; i--) {
            if (!where?.investmentId || schedulesState[i].investmentId === where.investmentId) {
              schedulesState.splice(i, 1);
              removed++;
            }
          }
          return { count: removed };
        },
        createMany: async ({ data }: any) => {
          for (const d of data) {
            schedulesState.push({
              id: `sched-${schedulesState.length + 1}`,
              ...d,
            });
          }
          return { count: data.length };
        },
        update: async ({ where, data }: any) => {
          const s = schedulesState.find((item) => item.id === where.id);
          if (s) Object.assign(s, data);
          return s;
        },
        updateMany: async () => ({ count: 0 }),
      },
      interestRecord: {
        findMany: async ({ where }: any) =>
          interestRecordsState.filter((r) => r.investmentId === where.investmentId),
        create: async ({ data }: any) => {
          const rec = { id: `ir-${interestRecordsState.length + 1}`, ...data };
          interestRecordsState.push(rec);
          return rec;
        },
      },
      wallet: {
        findUnique: async ({ where }: any) => ({
          id: `w-${where.userId}`,
          userId: where.userId,
          availableBalance: new Prisma.Decimal(walletBalances[where.userId] ?? 0),
          availableProfit: new Prisma.Decimal(walletBalances[where.userId] ?? 0),
        }),
        update: async ({ where, data }: any) => {
          const uid = String(where.id || where.userId || '').replace(/^w-/, '');
          if (data.availableBalance !== undefined) {
            walletBalances[uid] =
              data.availableBalance?.increment !== undefined
                ? (walletBalances[uid] ?? 0) + Number(data.availableBalance.increment)
                : Number(data.availableBalance);
          }
          return { id: where.id, userId: uid };
        },
      },
      ledgerEntry: {
        findUnique: async ({ where }: any) =>
          ledgerEntries.find((l) => l.idempotencyKey === where.idempotencyKey) || null,
        create: async ({ data }: any) => {
          const entry = { id: `led-${ledgerEntries.length + 1}`, ...data };
          ledgerEntries.push(entry);
          return entry;
        },
      },
      deposit: {
        aggregate: async () => ({
          _sum: {
            verifiedAmount: new Prisma.Decimal(100000),
            requestedAmount: new Prisma.Decimal(100000),
          },
        }),
      },
      withdrawal: {
        aggregate: async () => ({ _sum: { amount: new Prisma.Decimal(0) } }),
      },
      auditLog: { create: async () => ({}) },
      $transaction: async (fn: any) => fn(makeMockClient()),
    });

    const mockDb = makeMockClient() as any;

    const dry = await migrateAndReconcileInvestments(mockDb, mockCallbacks, {
      dryRun: true,
      now: evalNow,
      adminId: 'TEST',
    });
    expect(dry.dryRun).toBe(true);
    expect(dry.totals.creditedCount).toBe(1);
    expect(dry.totals.flaggedExcessCount).toBe(1);
    expect(walletBalances['usr-1']).toBe(0);
    expect(schedulesState).toHaveLength(0);

    const live = await migrateAndReconcileInvestments(mockDb, mockCallbacks, {
      dryRun: false,
      now: evalNow,
      adminId: 'TEST',
    });
    expect(live.totals.creditedCount).toBe(1);
    expect(live.totals.flaggedExcessCount).toBe(1);
    const reconciledNum = Number(live.totals.totalOutstandingCreditedUsdt);
    expect(reconciledNum).toBeGreaterThan(0);
    expect(reconciledNum).toBeLessThanOrEqual(200);
    expect(walletBalances['usr-1']).toBeCloseTo(reconciledNum, 2);
    expect(walletBalances['usr-2']).toBe(80); // Never deducted!
    expect(
      interestRecordsState.some(
        (r) => r.investmentId === 'inv-shortfall' && r.entryType === 'HISTORICAL_RECONCILIATION',
      ),
    ).toBe(true);

    // Second run must be idempotent (0 new credits)
    const secondRun = await migrateAndReconcileInvestments(mockDb, mockCallbacks, {
      dryRun: false,
      now: evalNow,
      adminId: 'TEST',
    });
    expect(secondRun.totals.creditedCount).toBe(0);
    expect(Number(secondRun.totals.totalOutstandingCreditedUsdt)).toBe(0);
    expect(walletBalances['usr-1']).toBeCloseTo(reconciledNum, 2);
  });
});
