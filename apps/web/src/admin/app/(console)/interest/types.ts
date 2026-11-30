export type SectionTab = 'positions' | 'distributions' | 'maturities' | 'pending-failed' | 'logs';

export interface VaultPlanSummary {
  id: string;
  code: string;
  name: string;
  durationDays: number;
  interestModel: string;
  interestRate: string;
  totalReturnRate?: string;
  autoYieldEnabled?: boolean;
  isActive: boolean;
  isPaused: boolean;
  isArchived: boolean;
  totalCount: number;
  activeCount: number;
  maturedCount: number;
  completedCount: number;
  cancelledCount: number;
  totalInvestedCapital: string;
  activeInvestedCapital: string;
  totalYieldCredited: string;
}

export interface YieldOverviewResponse {
  selectedPlanCode: string;
  allCount: number;
  unassignedCount: number;
  plans: VaultPlanSummary[];
  overview: {
    totalInvestors: number;
    totalInvestments: number;
    activeInvestments: number;
    maturedInvestments: number;
    completedInvestments: number;
    cancelledInvestments: number;
    totalInvestedCapital: string;
    activeInvestedCapital: string;
    totalYieldCredited: string;
  };
}

export interface AutomatedYieldTelemetry {
  isWeekendNow?: boolean;
  businessTimezone?: string;
  schedulerStatus?: 'WEEKEND_BREAK' | 'ACTIVE_WEEKDAY';
  lastSuccessfulCreditAt?: string | null;
  nextScheduledCreditAt?: string | null;
  scheduleSummary?: {
    weekdayActiveCount: number;
    everyDayActiveCount: number;
    totalCalendarDays: number;
    totalEligibleDays: number;
    completedEligibleDays: number;
    remainingEligibleDays: number;
    excludedWeekendDays: number;
  };
  totalActiveInvestments: number;
  totalInvestedCapital: string;
  dailyYieldDistributed: string;
  dailyYieldCount: number;
  totalSettledEarnings: string;
  totalSettledCount: number;
  outstandingPrincipalLiabilities: string;
  outstandingScheduledYieldLiabilities: string;
  totalWalletLiabilities: string;
  outstandingInvestmentLiabilities: string;
  availableFundingBalance: string;
  surplusOrShortfall?: string;
  coverageRatioPct: number;
  pendingScheduleItemsCount: number;
  overdueOrDuePendingCount: number;
  failedScheduleItemsCount: number;
  actionPreview?: {
    dueSchedulesCount: number;
    dueSchedulesAmountUsdt: string;
    dueEligibleInvestmentsCount: number;
    dueSweepShortfallUsdt: string;
    dueMaturitiesCount: number;
    dueMaturitiesPrincipalUsdt: string;
    dueMaturitiesShortfallUsdt: string;
    availableFundingUsdt: string;
  };
  executionHealth?: {
    totalExecutions: number;
    completedExecutions: number;
    failedExecutions: number;
    successRatePct: number | null;
    settledSchedulesCount: number;
    pendingSchedulesCount: number;
    dueSchedulesCount: number;
    failedSchedulesCount: number;
  };
}

export interface AdminInvestmentRow {
  investmentUid: string;
  principalAmount: string;
  asset: string;
  interestModel: string;
  interestRate: string;
  totalReturnRate?: string;
  expectedTotalReturn?: string;
  interestAmount: string;
  accruedYieldNet?: string;
  settledEarnings?: string;
  lastYieldDay?: number;
  nextYieldAt?: string | null;
  startDate: string;
  maturityDate: string | null;
  status: string;
  yieldSchedule?: string;
  dailySchedules?: Array<{
    id: string;
    dayNumber: number;
    scheduledDate: string;
    scheduledRate?: string;
    scheduledAmount: string;
    entryType?: string;
    status: string;
    settledAt: string | null;
  }>;
  interestRecords?: AdminInterestRecordRow[];
  termsSnapshot?: {
    code?: string;
    name?: string;
    durationDays?: number;
    totalReturnRate?: string;
    yieldSchedule?: string;
  } | null;
  plan?: {
    code: string;
    name: string;
    durationDays?: number;
    totalReturnRate?: string;
    yieldSchedule?: string;
  } | null;
  user: {
    publicUid: string;
    name: string;
    email: string;
  };
}

export interface AdminInterestRecordRow {
  interestUid: string;
  periodKey: string;
  dayNumber?: number | null;
  entryType?: string;
  isAutomated?: boolean;
  calculationModel: string;
  rateApplied: string;
  principalSnapshot: string;
  amount: string;
  status?: string;
  description?: string | null;
  adjustmentReason?: string | null;
  creditedAt: string;
  user?: { publicUid: string; name: string; email: string } | null;
  investment?: {
    investmentUid: string;
    principalAmount: string;
    plan?: { code: string; name: string } | null;
  } | null;
  schedule?: {
    scheduledAmount: string;
    scheduledDate: string;
    status: string;
  } | null;
  ledgerEntry?: { ledgerUid: string } | null;
}

export interface UpcomingMaturityRow {
  investmentUid: string;
  investorName: string;
  investorUid: string;
  investorEmail: string;
  planCode: string | null;
  planName: string;
  principalAmount: string;
  settledEarnings: string;
  remainingScheduledEarnings: string;
  maturityDate: string;
  remainingDays: number;
  fundingAvailableUsdt: string;
  hasSufficientFunding: boolean;
  status: string;
  settlementStatus: 'SETTLED' | 'SETTLEMENT_PENDING' | 'UPCOMING';
  settlementReference: string | null;
  principalReleasedAt: string | null;
}

export interface PendingFailedScheduleRow {
  id: string;
  dayNumber: number;
  scheduledDate: string;
  periodKey: string;
  scheduledRate: string;
  scheduledAmount: string;
  entryType: string;
  status: string;
  attempts: number;
  errorMessage: string | null;
  updatedAt?: string;
  investment: {
    investmentUid: string;
    principalAmount: string;
    status: string;
    user: { publicUid: string; name: string; email: string };
    plan: { code: string; name: string } | null;
  };
}

export interface SchedulerRunRow {
  id: string;
  runUid: string;
  triggerType: string;
  executionMode?: string;
  triggeredByName?: string;
  status: string;
  processedCount: number;
  settledCount: number;
  failedCount: number;
  skippedCount?: number;
  maturedCount: number;
  durationMs?: number | null;
  totalYieldDistributed: string;
  errorSummary: string | null;
  startedAt: string;
  completedAt: string | null;
}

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
  status:
    | 'CREDITED'
    | 'SCHEDULED'
    | 'DUE'
    | 'PENDING'
    | 'FAILED'
    | 'SKIPPED_WEEKEND'
    | 'ADJUSTED'
    | 'CANCELLED';
  entryType: string;
  creditedAt: string | null;
  ledgerRef: string | null;
  interestUid: string | null;
  notes: string | null;
}

export interface CompleteScheduleDetailResponse {
  investmentUid: string;
  status: string;
  user: { publicUid: string; name: string; email: string; status: string };
  overview: {
    planName: string;
    planCode: string;
    yieldSchedule: string;
    businessTimezone?: string;
    dailyCreditTimeLabel?: string;
    dailyYieldAmount?: string;
    durationDays: number;
    totalReturnRate: string;
    principalAmount: string;
    expectedTotalReturn: string;
    actualSettledEarnings: string;
    manualCreditedTotal?: string;
    reconciliationCreditedTotal?: string;
    automatedCreditedTotal?: string;
    remainingScheduledEarnings: string;
    startDate: string;
    maturityDate: string;
    elapsedCalendarDays: number;
    remainingCalendarDays?: number;
    totalCalendarDays: number;
    elapsedPct: number;
    totalEligibleDays: number;
    completedEligibleDays: number;
    remainingEligibleDays: number;
    failedScheduleCount?: number;
    excludedWeekendDays: number;
    yieldProgressPct: number;
    lastCreditedAt: string | null;
    nextScheduledAt: string | null;
    capitalLockStatus: string;
    principalReleasedAt: string | null;
    principalReleaseLedgerId: string | null;
  };
  completeSchedule: CompleteScheduleTimelineRow[];
  totalTimelineRows: number;
}

export function formatIstDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return `${d.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  })} IST`;
}

export function formatIstDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function formatYieldEntryLabel(entryType?: string | null, isAutomated?: boolean): string {
  const upper = String(entryType || '').toUpperCase();
  if (upper === 'WEEKEND_EXCLUSION') return 'Weekend – No Credit';
  if (upper === 'HISTORICAL_RECONCILIATION') return 'Historical Yield Reconciliation';
  if (isAutomated === false || upper.includes('ADMIN') || upper.includes('MANUAL')) {
    return 'Manual Yield Credit';
  }
  return 'Daily Yield Credit';
}

export function computeRemainingDaysDisplay(inv: AdminInvestmentRow): {
  label: string;
  toneClass: string;
} {
  if (inv.status === 'CANCELLED') return { label: 'Cancelled', toneClass: 'text-slate-400' };
  if (inv.status === 'COMPLETED') return { label: 'Settled', toneClass: 'text-emerald-400' };
  if (!inv.maturityDate) return { label: 'Open Lock', toneClass: 'text-slate-300' };
  const diffMs = new Date(inv.maturityDate).getTime() - Date.now();
  if (inv.status === 'MATURED' || diffMs <= 0) {
    return { label: '0 days (Due)', toneClass: 'text-amber-300 font-semibold' };
  }
  const days = Math.ceil(diffMs / 86_400_000);
  return {
    label: days === 1 ? '1 day left' : `${days} days left`,
    toneClass: 'text-sky-300 font-semibold',
  };
}
