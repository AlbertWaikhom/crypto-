'use client';

import * as React from 'react';
import { useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  CalendarCheck2,
  CheckCircle2,
  Clock,
  Coins,
  Eye,
  Layers,
  Play,
  RefreshCw,
  ShieldAlert,
  TrendingUp,
  Unlock,
  X,
} from 'lucide-react';
import { Button, EmptyState, formatUsdt, StatusBadge } from '@navrix/ui';
import { adminApi, AdminApiError } from '../../../lib/api';
import {
  buildQueryString,
  PaginationBar,
  TableToolbar,
  useDebouncedValue,
} from '../../../../components/TableControls';
import styles from './interest.module.css';

interface VaultPlanSummary {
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

interface YieldOverviewResponse {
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

interface AutomatedYieldTelemetry {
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
  coverageRatioPct: number;
  pendingScheduleItemsCount: number;
  overdueOrDuePendingCount: number;
  failedScheduleItemsCount: number;
  upcomingMaturities: Array<{
    investmentUid: string;
    planCode: string | null;
    planName: string;
    investorName: string;
    investorUid: string;
    principalAmount: string;
    expectedTotalReturn: string;
    settledEarnings: string;
    maturityDate: string;
    status: string;
  }>;
  recentSchedulerRuns: SchedulerRunRow[];
}

interface SchedulerRunRow {
  id: string;
  runUid: string;
  triggerType: string;
  status: string;
  processedCount: number;
  settledCount: number;
  failedCount: number;
  maturedCount: number;
  totalYieldDistributed: string;
  errorSummary: string | null;
  startedAt: string;
  completedAt: string | null;
}

interface PendingFailedScheduleRow {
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
  investment: {
    investmentUid: string;
    principalAmount: string;
    status: string;
    user: { publicUid: string; name: string; email: string };
    plan: { code: string; name: string } | null;
  };
}

interface AdminInvestmentRow {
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
  termsSnapshot?: {
    code?: string;
    name?: string;
    durationDays?: number;
    totalReturnRate?: string;
  } | null;
  plan?: {
    code: string;
    name: string;
    durationDays?: number;
    totalReturnRate?: string;
  } | null;
  user: {
    publicUid: string;
    name: string;
    email: string;
  };
  interestRecords?: Array<{
    interestUid: string;
    periodKey: string;
    amount: string;
    creditedAt: string;
    entryType?: string;
  }>;
  dailySchedules?: Array<{
    id: string;
    dayNumber: number;
    scheduledDate: string;
    periodKey: string;
    scheduledRate: string;
    scheduledAmount: string;
    entryType: string;
    status: string;
    settledAt: string | null;
    errorMessage: string | null;
  }>;
}

interface AdminInterestRecordRow {
  interestUid: string;
  periodKey: string;
  dayNumber?: number | null;
  entryType?: string;
  isAutomated?: boolean;
  calculationModel: string;
  rateApplied: string;
  principalSnapshot: string;
  amount: string;
  adjustmentReason?: string | null;
  creditedAt: string;
  user?: { publicUid: string; name: string; email: string } | null;
  investment?: { investmentUid: string; principalAmount: string } | null;
}

type SectionTab = 'positions' | 'distributions' | 'maturities' | 'pending-failed' | 'logs';

function computeRemainingDaysDisplay(inv: AdminInvestmentRow): {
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

function AdminInterestEngineContent() {
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();

  const initialPlanParam = (searchParams.get('plan') || 'ALL').trim().toUpperCase() || 'ALL';
  const preselectedInvUid = searchParams.get('investment') || '';

  const [sectionTab, setSectionTab] = React.useState<SectionTab>('positions');
  const [selectedPlanCode, setSelectedPlanCode] = React.useState(initialPlanParam);

  // Investments table pagination
  const [page, setPage] = React.useState(1);
  const [limit, setLimit] = React.useState(10);
  const [searchQuery, setSearchQuery] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState('');
  const [sort, setSort] = React.useState('startDate:desc');
  const debouncedSearch = useDebouncedValue(searchQuery, 300);

  // History table pagination
  const [histPage, setHistPage] = React.useState(1);
  const [histLimit, setHistLimit] = React.useState(10);
  const [histSearch, setHistSearch] = React.useState('');
  const [histSort, setHistSort] = React.useState('creditedAt:desc');
  const debouncedHistSearch = useDebouncedValue(histSearch, 300);

  // Pending/Failed schedule pagination
  const [pfPage, setPfPage] = React.useState(1);
  const [pfLimit, setPfLimit] = React.useState(10);
  const [pfStatus, setPfStatus] = React.useState('');
  const [pfSearch, setPfSearch] = React.useState('');
  const debouncedPfSearch = useDebouncedValue(pfSearch, 300);

  // Scheduler logs pagination
  const [logPage, setLogPage] = React.useState(1);
  const [logLimit, setLogLimit] = React.useState(10);

  // Schedule Detail Drawer/Modal
  const [inspectInvestmentUid, setInspectInvestmentUid] = React.useState<string | null>(
    preselectedInvUid || null,
  );

  // Manual Adjustment Modal (Retained exclusively for authorized corrections)
  const [adjustTarget, setAdjustTarget] = React.useState<AdminInvestmentRow | null>(null);
  const [adjustStep, setAdjustStep] = React.useState<'configure' | 'confirm'>('configure');
  const [adjustDirection, setAdjustDirection] = React.useState<'CREDIT' | 'DEBIT'>('CREDIT');
  const [adjustAmount, setAdjustAmount] = React.useState('5');
  const [adjustPeriodKey, setAdjustPeriodKey] = React.useState('');
  const [adjustReason, setAdjustReason] = React.useState('');

  const [feedback, setFeedback] = React.useState<{
    type: 'ok' | 'err';
    message: string;
  } | null>(null);

  const { data: autoTelemetry, isFetching: telemetryFetching } = useQuery({
    queryKey: ['admin-automated-yield-overview'],
    queryFn: () => adminApi<AutomatedYieldTelemetry>('/admin/yield/overview'),
  });

  const { data: overviewResp } = useQuery({
    queryKey: ['admin-yield-plan-overview', selectedPlanCode],
    queryFn: () =>
      adminApi<YieldOverviewResponse>(
        `/admin/investments/plan-overview${buildQueryString({ planCode: selectedPlanCode })}`,
      ),
  });

  const [sortBy, sortOrder] = sort.split(':');
  const invQueryParams = React.useMemo(
    () => ({
      paginated: 1,
      page,
      limit,
      planCode: selectedPlanCode !== 'ALL' ? selectedPlanCode : undefined,
      status: statusFilter || undefined,
      q: debouncedSearch || undefined,
      sortBy,
      sortOrder,
    }),
    [page, limit, selectedPlanCode, statusFilter, debouncedSearch, sortBy, sortOrder],
  );

  const {
    data: invResp,
    isLoading: invLoading,
    isFetching: invFetching,
  } = useQuery({
    queryKey: ['admin-investments', invQueryParams],
    queryFn: () =>
      adminApi<{
        items: AdminInvestmentRow[];
        pagination: { page: number; limit: number; totalRecords: number; totalPages: number };
      }>(`/admin/investments${buildQueryString(invQueryParams)}`),
    placeholderData: (prev) => prev,
  });

  const investments = Array.isArray(invResp) ? invResp : invResp?.items || [];
  const invPagination = invResp?.pagination || {
    page,
    limit,
    totalRecords: investments.length,
    totalPages: 1,
  };

  const [histSortBy, histSortOrder] = histSort.split(':');
  const histQueryParams = React.useMemo(
    () => ({
      paginated: 1,
      page: histPage,
      limit: histLimit,
      planCode: selectedPlanCode !== 'ALL' ? selectedPlanCode : undefined,
      q: debouncedHistSearch || undefined,
      sortBy: histSortBy,
      sortOrder: histSortOrder,
    }),
    [histPage, histLimit, selectedPlanCode, debouncedHistSearch, histSortBy, histSortOrder],
  );

  const { data: histResp } = useQuery({
    queryKey: ['admin-interest-records', histQueryParams],
    queryFn: () =>
      adminApi<{
        items: AdminInterestRecordRow[];
        total: number;
        pagination: { page: number; limit: number; totalRecords: number; totalPages: number };
      }>(`/admin/interest-records${buildQueryString(histQueryParams)}`),
    placeholderData: (prev) => prev,
  });

  const histRecords = histResp?.items || [];
  const histPagination = histResp?.pagination || {
    page: histPage,
    limit: histLimit,
    totalRecords: histResp?.total ?? histRecords.length,
    totalPages: 1,
  };

  const pfQueryParams = React.useMemo(
    () => ({
      paginated: 1,
      page: pfPage,
      limit: pfLimit,
      status: pfStatus || undefined,
      q: debouncedPfSearch || undefined,
      sortBy: 'scheduledDate',
      sortOrder: 'asc',
    }),
    [pfPage, pfLimit, pfStatus, debouncedPfSearch],
  );

  const { data: pfResp, isFetching: pfFetching } = useQuery({
    queryKey: ['admin-yield-pending-failed', pfQueryParams],
    queryFn: () =>
      adminApi<{
        items: PendingFailedScheduleRow[];
        pagination: { page: number; limit: number; totalRecords: number; totalPages: number };
      }>(`/admin/yield/pending-failed${buildQueryString(pfQueryParams)}`),
    enabled: sectionTab === 'pending-failed',
  });

  const { data: logsResp, isFetching: logsFetching } = useQuery({
    queryKey: ['admin-yield-scheduler-logs', logPage, logLimit],
    queryFn: () =>
      adminApi<{
        items: SchedulerRunRow[];
        pagination: { page: number; limit: number; totalRecords: number; totalPages: number };
      }>(
        `/admin/yield/scheduler-logs${buildQueryString({ paginated: 1, page: logPage, limit: logLimit })}`,
      ),
    enabled: sectionTab === 'logs',
  });

  const { data: inspectedInv, isFetching: inspectingFetching } = useQuery({
    queryKey: ['admin-investment-schedule-detail', inspectInvestmentUid],
    queryFn: () =>
      adminApi<AdminInvestmentRow>(
        `/admin/investments/${encodeURIComponent(inspectInvestmentUid!)}/schedule`,
      ),
    enabled: Boolean(inspectInvestmentUid),
  });

  const invalidateAllYieldQueries = () => {
    void queryClient.invalidateQueries({ queryKey: ['admin-automated-yield-overview'] });
    void queryClient.invalidateQueries({ queryKey: ['admin-yield-plan-overview'] });
    void queryClient.invalidateQueries({ queryKey: ['admin-investments'] });
    void queryClient.invalidateQueries({ queryKey: ['admin-interest-records'] });
    void queryClient.invalidateQueries({ queryKey: ['admin-yield-pending-failed'] });
    void queryClient.invalidateQueries({ queryKey: ['admin-yield-scheduler-logs'] });
    void queryClient.invalidateQueries({ queryKey: ['admin-investment-schedule-detail'] });
    void queryClient.invalidateQueries({ queryKey: ['admin-dashboard'] });
    void queryClient.invalidateQueries({ queryKey: ['admin-master'] });
  };

  const runSchedulerNowMutation = useMutation({
    mutationFn: () =>
      adminApi<{
        runUid: string | null;
        processedCount: number;
        settledCount: number;
        failedCount: number;
        maturedCount: number;
        totalYieldDistributed: string;
      }>('/admin/yield/run-now', { method: 'POST' }),
    onSuccess: (res) => {
      setFeedback({
        type: res.failedCount > 0 ? 'err' : 'ok',
        message: `Automated Yield Run (${res.runUid || 'SWEEP'}): Settled ${res.settledCount}/${res.processedCount} daily allocations (+${res.totalYieldDistributed} USDT), Matured ${res.maturedCount}, Failed ${res.failedCount}.`,
      });
      invalidateAllYieldQueries();
    },
    onError: (err) => {
      setFeedback({
        type: 'err',
        message: err instanceof AdminApiError ? err.message : 'Automated yield execution failed.',
      });
    },
  });

  const retryScheduleMutation = useMutation({
    mutationFn: (id: string) =>
      adminApi(`/admin/yield/schedules/${encodeURIComponent(id)}/retry`, { method: 'POST' }),
    onSuccess: () => {
      setFeedback({ type: 'ok', message: 'Scheduled allocation retried and settled cleanly.' });
      invalidateAllYieldQueries();
    },
    onError: (err) => {
      setFeedback({
        type: 'err',
        message: err instanceof AdminApiError ? err.message : 'Schedule retry failed.',
      });
    },
  });

  const processMaturitiesMutation = useMutation({
    mutationFn: () =>
      adminApi<{ maturedCount: number; releasedCount: number }>(
        '/admin/investments/process-maturities',
        { method: 'POST' },
      ),
    onSuccess: (res) => {
      setFeedback({
        type: 'ok',
        message: `Maturity check complete: ${res.maturedCount} matured, ${res.releasedCount} principal settlements released.`,
      });
      invalidateAllYieldQueries();
    },
  });

  const releasePrincipalMutation = useMutation({
    mutationFn: (uid: string) =>
      adminApi(`/admin/investments/${encodeURIComponent(uid)}/release-principal`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Admin Maturity Principal Release' }),
      }),
    onSuccess: (_res, uid) => {
      setFeedback({
        type: 'ok',
        message: `Matured principal & final settlement completed for ${uid}.`,
      });
      invalidateAllYieldQueries();
    },
  });

  const adjustMutation = useMutation({
    mutationFn: () => {
      if (!adjustTarget) throw new Error('No investment selected.');
      return adminApi(
        `/admin/investments/${encodeURIComponent(adjustTarget.investmentUid)}/adjust`,
        {
          method: 'POST',
          body: JSON.stringify({
            direction: adjustDirection,
            amount: Number(adjustAmount),
            periodKey: adjustPeriodKey.trim(),
            reason: adjustReason.trim(),
          }),
        },
      );
    },
    onSuccess: () => {
      const uid = adjustTarget?.investmentUid;
      setAdjustTarget(null);
      setAdjustStep('configure');
      setFeedback({
        type: 'ok',
        message: `Authorized manual adjustment (${adjustDirection === 'DEBIT' ? '-' : '+'}${formatUsdt(adjustAmount)} USDT) applied to ${uid} and recorded in audit trail.`,
      });
      invalidateAllYieldQueries();
    },
    onError: (err) => {
      setFeedback({
        type: 'err',
        message: err instanceof AdminApiError ? err.message : 'Adjustment failed.',
      });
    },
  });

  const openAdjustModal = (inv: AdminInvestmentRow) => {
    setAdjustTarget(inv);
    setAdjustStep('configure');
    setAdjustDirection('CREDIT');
    setAdjustAmount('5');
    setAdjustPeriodKey(
      `CORR-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${(inv.interestRecords?.length ?? 0) + 1}`,
    );
    setAdjustReason('');
  };

  const handleSelectPlanTab = (code: string) => {
    setSelectedPlanCode(code);
    setPage(1);
    setHistPage(1);
  };

  const plans = overviewResp?.plans || [];
  const coverageRatio = autoTelemetry?.coverageRatioPct ?? 100;

  return (
    <div>
      {/* Header */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold flex items-center gap-2">
            <Coins className="h-5 w-5 sm:h-6 sm:w-6 text-amber-400 shrink-0" />
            <span>Automated Yield Management</span>
          </h1>
          <p className="mt-0.5 text-xs sm:text-sm opacity-70">
            Monitor automated daily distributions, investment liabilities, funding coverage,
            upcoming maturities, scheduler execution logs, and authorized corrections.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            isLoading={processMaturitiesMutation.isPending}
            onClick={() => processMaturitiesMutation.mutate()}
          >
            <CalendarCheck2 className="h-4 w-4 text-amber-400" />
            Process Maturities
          </Button>
          <Button
            type="button"
            variant="gold"
            size="sm"
            isLoading={runSchedulerNowMutation.isPending}
            onClick={() => runSchedulerNowMutation.mutate()}
          >
            <Play className="h-3.5 w-3.5" />
            Run Due Yield Sweep
          </Button>
        </div>
      </div>

      {feedback ? (
        <div
          className={`mb-5 rounded-xl border p-3.5 text-xs flex items-start justify-between gap-3 ${
            feedback.type === 'ok'
              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
              : 'border-rose-500/40 bg-rose-500/10 text-rose-300'
          }`}
        >
          <div className="flex items-start gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{feedback.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="underline text-[11px] opacity-80 hover:opacity-100 shrink-0"
          >
            Dismiss
          </button>
        </div>
      ) : null}

      {/* Master Admin Telemetry Overview Cards */}
      <div className={styles.overviewGrid}>
        <div className={styles.overviewCard}>
          <div className="flex items-center justify-between text-[11px] uppercase tracking-wider opacity-65">
            <span>Active Investments</span>
            <TrendingUp className="h-3.5 w-3.5 text-emerald-400" />
          </div>
          <div className="mt-1.5 font-mono text-lg font-extrabold text-emerald-400">
            {telemetryFetching && !autoTelemetry
              ? '—'
              : (autoTelemetry?.totalActiveInvestments ?? 0).toLocaleString()}
          </div>
          <div className="mt-0.5 text-[11px] opacity-60">
            {formatUsdt(autoTelemetry?.totalInvestedCapital ?? 0)} USDT Capital
          </div>
        </div>

        <div className={styles.overviewCard}>
          <div className="text-[11px] uppercase tracking-wider opacity-65">
            Daily Yield (Today UTC)
          </div>
          <div className="mt-1.5 font-mono text-lg font-extrabold text-white">
            {Number(autoTelemetry?.dailyYieldDistributed ?? 0) >= 0 ? '+' : ''}
            {formatUsdt(autoTelemetry?.dailyYieldDistributed ?? 0)} USDT
          </div>
          <div className="mt-0.5 text-[11px] opacity-60">
            {autoTelemetry?.dailyYieldCount ?? 0} allocation(s) today
          </div>
        </div>

        <div className={styles.overviewCard}>
          <div className="text-[11px] uppercase tracking-wider opacity-65">
            Total Settled Earnings
          </div>
          <div className="mt-1.5 font-mono text-lg font-extrabold text-emerald-400">
            {formatUsdt(autoTelemetry?.totalSettledEarnings ?? 0)} USDT
          </div>
          <div className="mt-0.5 text-[11px] opacity-60">
            {autoTelemetry?.totalSettledCount ?? 0} cumulative entries
          </div>
        </div>

        <div className={styles.overviewCard}>
          <div className="text-[11px] uppercase tracking-wider opacity-65">
            Outstanding Liabilities
          </div>
          <div className="mt-1.5 font-mono text-lg font-extrabold text-amber-300">
            {formatUsdt(autoTelemetry?.outstandingInvestmentLiabilities ?? 0)} USDT
          </div>
          <div className="mt-0.5 text-[11px] opacity-60 truncate">
            Yield gap: {formatUsdt(autoTelemetry?.outstandingScheduledYieldLiabilities ?? 0)} USDT
          </div>
        </div>

        <div className={styles.overviewCard}>
          <div className="text-[11px] uppercase tracking-wider opacity-65">
            Funding vs Liabilities
          </div>
          <div
            className={`mt-1.5 font-mono text-lg font-extrabold ${
              coverageRatio >= 100
                ? 'text-emerald-400'
                : coverageRatio >= 60
                  ? 'text-amber-300'
                  : 'text-rose-400'
            }`}
          >
            {coverageRatio.toFixed(1)}%
          </div>
          <div className="mt-0.5 text-[11px] opacity-60 truncate">
            Avail Funds: {formatUsdt(autoTelemetry?.availableFundingBalance ?? 0)} USDT
          </div>
        </div>

        <div className={styles.overviewCard}>
          <div className="flex items-center justify-between text-[11px] uppercase tracking-wider opacity-65">
            <span>Due / Failed Jobs</span>
            {(autoTelemetry?.failedScheduleItemsCount ?? 0) > 0 ? (
              <AlertTriangle className="h-3.5 w-3.5 text-rose-400" />
            ) : (
              <Activity className="h-3.5 w-3.5 text-sky-400" />
            )}
          </div>
          <div
            className={`mt-1.5 font-mono text-lg font-extrabold ${
              (autoTelemetry?.failedScheduleItemsCount ?? 0) > 0
                ? 'text-rose-400'
                : (autoTelemetry?.overdueOrDuePendingCount ?? 0) > 0
                  ? 'text-amber-300'
                  : 'text-sky-300'
            }`}
          >
            {autoTelemetry?.failedScheduleItemsCount ?? 0} Failed ·{' '}
            {autoTelemetry?.overdueOrDuePendingCount ?? 0} Due
          </div>
          <div className="mt-0.5 text-[11px] opacity-60">
            {autoTelemetry?.pendingScheduleItemsCount ?? 0} scheduled upcoming
          </div>
        </div>
      </div>

      {/* Schedule & Working-Day Telemetry Strip */}
      {autoTelemetry?.scheduleSummary ? (
        <div className="mb-4 rounded-xl border border-amber-500/25 bg-slate-900/60 px-4 py-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <div className="flex items-center gap-2 font-bold text-slate-100">
              <Clock className="h-3.5 w-3.5 text-amber-400" />
              <span>Working-Day Yield Schedule &amp; Calendar Breakdown</span>
              <span className="text-[10px] font-mono text-slate-400">
                ({autoTelemetry.businessTimezone || 'UTC'})
              </span>
            </div>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                autoTelemetry.isWeekendNow
                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/35'
                  : 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
              }`}
            >
              {autoTelemetry.isWeekendNow
                ? 'Weekend Break (Mon–Fri Paused · Resumes Monday)'
                : 'Active Weekday Processing (Mon–Fri)'}
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5 text-[11px]">
            <div>
              <div className="opacity-60">Total Duration</div>
              <div className="font-mono font-bold text-white">
                {autoTelemetry.scheduleSummary.totalCalendarDays} cal. days
              </div>
            </div>
            <div>
              <div className="opacity-60">Eligible Days</div>
              <div className="font-mono font-bold text-emerald-400">
                {autoTelemetry.scheduleSummary.totalEligibleDays} days
              </div>
            </div>
            <div>
              <div className="opacity-60">Completed Days</div>
              <div className="font-mono font-bold text-sky-300">
                {autoTelemetry.scheduleSummary.completedEligibleDays} days
              </div>
            </div>
            <div>
              <div className="opacity-60">Remaining Days</div>
              <div className="font-mono font-bold text-amber-300">
                {autoTelemetry.scheduleSummary.remainingEligibleDays} days
              </div>
            </div>
            <div>
              <div className="opacity-60">Excluded Weekends</div>
              <div className="font-mono font-bold text-slate-300">
                {autoTelemetry.scheduleSummary.excludedWeekendDays} days
              </div>
            </div>
            <div>
              <div className="opacity-60">Plan Mix</div>
              <div className="font-mono font-bold text-slate-200">
                {autoTelemetry.scheduleSummary.weekdayActiveCount} Mon–Fri ·{' '}
                {autoTelemetry.scheduleSummary.everyDayActiveCount} Daily
              </div>
            </div>
            <div>
              <div className="opacity-60">Last Credit</div>
              <div className="font-mono text-slate-200 truncate">
                {autoTelemetry.lastSuccessfulCreditAt
                  ? new Date(autoTelemetry.lastSuccessfulCreditAt).toLocaleDateString()
                  : '—'}
              </div>
            </div>
            <div>
              <div className="opacity-60">Next Scheduled</div>
              <div className="font-mono text-amber-300 truncate">
                {autoTelemetry.nextScheduledCreditAt
                  ? new Date(autoTelemetry.nextScheduledCreditAt).toLocaleDateString()
                  : '—'}
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* Console Sub-Navigation Tabs */}
      <div className={styles.planTabsStrip} role="tablist" aria-label="Automated Yield Views">
        {[
          { id: 'positions', label: 'Positions & Schedules', count: overviewResp?.allCount },
          {
            id: 'distributions',
            label: 'Daily Yield Distributions',
            count: histPagination.totalRecords,
          },
          {
            id: 'maturities',
            label: 'Upcoming Maturities',
            count: autoTelemetry?.upcomingMaturities?.length ?? 0,
          },
          {
            id: 'pending-failed',
            label: 'Failed / Pending Queue',
            count:
              (autoTelemetry?.failedScheduleItemsCount ?? 0) +
              (autoTelemetry?.overdueOrDuePendingCount ?? 0),
          },
          {
            id: 'logs',
            label: 'Scheduler Execution Logs',
            count: autoTelemetry?.recentSchedulerRuns?.length ?? 0,
          },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={sectionTab === t.id}
            onClick={() => setSectionTab(t.id as SectionTab)}
            className={`${styles.planTabBtn} ${sectionTab === t.id ? styles.planTabBtnActive : ''}`}
          >
            <span>{t.label}</span>
            {t.count !== undefined ? (
              <span className={styles.planCountBadge}>{t.count}</span>
            ) : null}
          </button>
        ))}
      </div>

      {/* TAB 1: POSITIONS & SCHEDULES */}
      {sectionTab === 'positions' ? (
        <>
          <div className={styles.planTabsStrip} role="tablist" aria-label="Plan Filter Tabs">
            <button
              type="button"
              onClick={() => handleSelectPlanTab('ALL')}
              className={`${styles.planTabBtn} ${
                selectedPlanCode === 'ALL' ? styles.planTabBtnActive : ''
              }`}
            >
              <Layers className="h-3.5 w-3.5" />
              <span>All Plans</span>
              <span className={styles.planCountBadge}>{overviewResp?.allCount ?? 0}</span>
            </button>
            {plans.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => handleSelectPlanTab(p.code.toUpperCase())}
                className={`${styles.planTabBtn} ${
                  selectedPlanCode === p.code.toUpperCase() ? styles.planTabBtnActive : ''
                }`}
              >
                <span>
                  {p.durationDays}D · {p.name}
                </span>
                <span className={styles.planCountBadge}>{p.totalCount}</span>
              </button>
            ))}
          </div>

          <section className={styles.panel}>
            <TableToolbar
              searchValue={searchQuery}
              onSearchChange={(val) => {
                setSearchQuery(val);
                setPage(1);
              }}
              searchPlaceholder="Search USR-UID, Investor Name, INV-ID, or Plan..."
              statusValue={statusFilter}
              onStatusChange={(val) => {
                setStatusFilter(val);
                setPage(1);
              }}
              statusOptions={[
                { value: '', label: 'All Statuses' },
                { value: 'ACTIVE', label: 'ACTIVE' },
                { value: 'MATURED', label: 'MATURED' },
                { value: 'COMPLETED', label: 'COMPLETED' },
                { value: 'CANCELLED', label: 'CANCELLED' },
              ]}
              sortValue={sort}
              onSortChange={(val) => {
                setSort(val);
                setPage(1);
              }}
              sortOptions={[
                { value: 'startDate:desc', label: 'Newest Start Date' },
                { value: 'maturityDate:asc', label: 'Soonest Maturity' },
                { value: 'principalAmount:desc', label: 'Highest Capital' },
                { value: 'interestAmount:desc', label: 'Highest Settled' },
              ]}
              pdfConfig={{
                endpoint: '/admin/investments',
                queryParams: invQueryParams,
                mode: 'admin',
                filenameBase: 'navrix-automated-yield-positions',
              }}
              onReset={() => {
                setSearchQuery('');
                setStatusFilter('');
                setSort('startDate:desc');
                setPage(1);
              }}
            />

            {invLoading ? (
              <div className="py-10 text-center text-xs opacity-65">Loading positions...</div>
            ) : investments.length === 0 ? (
              <EmptyState
                title="No Matching Investments"
                description="No investor positions match the selected plan filter."
              />
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[980px] text-left text-xs sm:text-sm">
                    <thead>
                      <tr className="border-b border-slate-700/60 text-[11px] uppercase opacity-65">
                        <th className="py-3 pr-3">Investor</th>
                        <th className="py-3 pr-3">Investment ID</th>
                        <th className="py-3 pr-3">Plan &amp; Terms</th>
                        <th className="py-3 pr-3">Capital</th>
                        <th className="py-3 pr-3">Settled / Expected</th>
                        <th className="py-3 pr-3">Remaining</th>
                        <th className="py-3 pr-3">Status</th>
                        <th className="py-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {investments.map((inv) => {
                        const rem = computeRemainingDaysDisplay(inv);
                        const settled = Number(inv.accruedYieldNet ?? inv.interestAmount ?? 0);
                        const expected = Number(
                          inv.expectedTotalReturn && Number(inv.expectedTotalReturn) > 0
                            ? inv.expectedTotalReturn
                            : (Number(inv.principalAmount) *
                                Number(inv.totalReturnRate || inv.interestRate || 0)) /
                                100,
                        );
                        const dur = inv.plan?.durationDays ?? inv.termsSnapshot?.durationDays ?? 30;
                        return (
                          <tr
                            key={inv.investmentUid}
                            className="border-b border-slate-800/50 last:border-none hover:bg-slate-900/35"
                          >
                            <td className="py-3 pr-3 text-xs">
                              <div className="font-semibold text-white">{inv.user.name}</div>
                              <div className="font-mono text-[11px] opacity-65">
                                {inv.user.publicUid}
                              </div>
                            </td>
                            <td className="py-3 pr-3 font-mono text-xs font-bold text-amber-400">
                              {inv.investmentUid}
                            </td>
                            <td className="py-3 pr-3 text-xs">
                              <div className="font-semibold">
                                {inv.plan?.name || inv.termsSnapshot?.name || 'Investment Plan'}
                              </div>
                              <div className="font-mono text-[11px] opacity-65">
                                {Number(inv.totalReturnRate || inv.interestRate || 0).toFixed(2)}% /{' '}
                                {dur}d · Day {inv.lastYieldDay ?? 0}/{dur}
                              </div>
                            </td>
                            <td className="py-3 pr-3 font-mono text-xs font-bold">
                              {formatUsdt(inv.principalAmount)} USDT
                            </td>
                            <td className="py-3 pr-3 font-mono text-xs">
                              <div
                                className={`font-bold ${
                                  settled < 0 ? 'text-rose-400' : 'text-emerald-400'
                                }`}
                              >
                                {settled >= 0 ? '+' : ''}
                                {formatUsdt(settled)} USDT
                              </div>
                              <div className="text-[11px] opacity-60">
                                Target: {formatUsdt(expected)} USDT
                              </div>
                            </td>
                            <td className={`py-3 pr-3 text-xs ${rem.toneClass}`}>{rem.label}</td>
                            <td className="py-3 pr-3">
                              <StatusBadge status={inv.status} />
                            </td>
                            <td className="py-3 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  onClick={() => setInspectInvestmentUid(inv.investmentUid)}
                                >
                                  <Eye className="h-3.5 w-3.5" />
                                  Schedule
                                </Button>
                                {inv.status === 'ACTIVE' || inv.status === 'MATURED' ? (
                                  <Button
                                    type="button"
                                    variant="secondary"
                                    size="sm"
                                    onClick={() => openAdjustModal(inv)}
                                  >
                                    <ShieldAlert className="h-3.5 w-3.5 text-amber-400" />
                                    Adjust
                                  </Button>
                                ) : null}
                                {inv.status === 'MATURED' ? (
                                  <Button
                                    type="button"
                                    variant="gold"
                                    size="sm"
                                    isLoading={releasePrincipalMutation.isPending}
                                    onClick={() =>
                                      releasePrincipalMutation.mutate(inv.investmentUid)
                                    }
                                  >
                                    <Unlock className="h-3.5 w-3.5" />
                                    Release
                                  </Button>
                                ) : null}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <PaginationBar
                  page={invPagination.page}
                  totalPages={invPagination.totalPages}
                  totalRecords={invPagination.totalRecords}
                  limit={limit}
                  onPageChange={setPage}
                  onLimitChange={(nextLim) => {
                    setLimit(nextLim);
                    setPage(1);
                  }}
                  loading={invFetching}
                  itemLabel="investments"
                />
              </>
            )}
          </section>
        </>
      ) : null}

      {/* TAB 2: DAILY YIELD DISTRIBUTIONS */}
      {sectionTab === 'distributions' ? (
        <section className={styles.panel}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-bold">Daily Yield Distributions &amp; Adjustments</h2>
              <p className="text-xs opacity-65">
                Permanent immutable ledger of automated daily allocations, adjustments, and
                authorized corrections.
              </p>
            </div>
            <span className="font-mono text-xs font-bold text-amber-400">
              {histPagination.totalRecords.toLocaleString()} Records
            </span>
          </div>

          <TableToolbar
            searchValue={histSearch}
            onSearchChange={(val) => {
              setHistSearch(val);
              setHistPage(1);
            }}
            searchPlaceholder="Search INT-ID, INV-ID, Investor, or DAY-001..."
            sortValue={histSort}
            onSortChange={(val) => {
              setHistSort(val);
              setHistPage(1);
            }}
            sortOptions={[
              { value: 'creditedAt:desc', label: 'Newest First' },
              { value: 'creditedAt:asc', label: 'Oldest First' },
              { value: 'amount:desc', label: 'Highest Amount' },
              { value: 'amount:asc', label: 'Lowest Amount' },
            ]}
            pdfConfig={{
              endpoint: '/admin/interest-records',
              queryParams: histQueryParams,
              mode: 'admin',
              filenameBase: 'navrix-automated-yield-history',
            }}
            onReset={() => {
              setHistSearch('');
              setHistSort('creditedAt:desc');
              setHistPage(1);
            }}
          />

          {histRecords.length === 0 ? (
            <EmptyState
              title="No Yield Distributions Yet"
              description="Automated daily allocations and manual adjustments will appear here."
            />
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[820px] text-left text-xs sm:text-sm">
                  <thead>
                    <tr className="border-b border-slate-700/60 text-xs uppercase opacity-65">
                      <th className="py-3 pr-4">Record ID</th>
                      <th className="py-3 pr-4">Investor</th>
                      <th className="py-3 pr-4">Investment</th>
                      <th className="py-3 pr-4">Period / Type</th>
                      <th className="py-3 pr-4">Rate</th>
                      <th className="py-3 pr-4">Amount</th>
                      <th className="py-3 text-right">Settled At</th>
                    </tr>
                  </thead>
                  <tbody>
                    {histRecords.map((r) => {
                      const amtNum = Number(r.amount || 0);
                      const isNeg = amtNum < 0;
                      return (
                        <tr
                          key={r.interestUid}
                          className="border-b border-slate-800/50 last:border-none"
                        >
                          <td className="py-3 pr-4 font-mono text-xs font-bold text-amber-400">
                            {r.interestUid}
                          </td>
                          <td className="py-3 pr-4 text-xs">
                            <div className="font-semibold">{r.user?.name || 'Investor'}</div>
                            <div className="font-mono opacity-65">{r.user?.publicUid || '—'}</div>
                          </td>
                          <td className="py-3 pr-4 font-mono text-xs">
                            {r.investment?.investmentUid || '—'}
                          </td>
                          <td className="py-3 pr-4 text-xs">
                            <div className="font-mono font-semibold">{r.periodKey}</div>
                            <div className="text-[11px] opacity-65">
                              {r.entryType === 'ADMIN_ADJUSTMENT'
                                ? `Manual Correction${r.adjustmentReason ? `: ${r.adjustmentReason}` : ''}`
                                : r.entryType === 'FINAL_RECONCILIATION'
                                  ? 'Automated · Final Reconciliation'
                                  : isNeg
                                    ? 'Automated · Negative Adjustment'
                                    : 'Automated · Daily Allocation'}
                            </div>
                          </td>
                          <td
                            className={`py-3 pr-4 font-mono text-xs ${
                              Number(r.rateApplied) < 0 ? 'text-rose-400' : 'text-slate-200'
                            }`}
                          >
                            {Number(r.rateApplied) >= 0 ? '+' : ''}
                            {Number(r.rateApplied).toFixed(2)}%
                          </td>
                          <td
                            className={`py-3 pr-4 font-mono font-bold ${
                              isNeg ? 'text-rose-400' : 'text-emerald-400'
                            }`}
                          >
                            {isNeg ? '' : '+'}
                            {formatUsdt(r.amount)} USDT
                          </td>
                          <td className="py-3 text-right text-xs opacity-75">
                            {new Date(r.creditedAt).toLocaleString()}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <PaginationBar
                page={histPagination.page}
                totalPages={histPagination.totalPages}
                totalRecords={histPagination.totalRecords}
                limit={histLimit}
                onPageChange={setHistPage}
                onLimitChange={(nextLim) => {
                  setHistLimit(nextLim);
                  setHistPage(1);
                }}
                itemLabel="yield distributions"
              />
            </>
          )}
        </section>
      ) : null}

      {/* TAB 3: UPCOMING MATURITIES */}
      {sectionTab === 'maturities' ? (
        <section className={styles.panel}>
          <div className="mb-4 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-bold">Upcoming Investment Maturities (Next 30 Days)</h2>
              <p className="text-xs opacity-65">
                Positions scheduled for final return reconciliation and locked capital release.
              </p>
            </div>
          </div>

          {!autoTelemetry?.upcomingMaturities || autoTelemetry.upcomingMaturities.length === 0 ? (
            <EmptyState
              title="No Maturities in Next 30 Days"
              description="Upcoming investment completions will appear here chronologically."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-slate-700/60 text-xs uppercase opacity-65">
                    <th className="py-3 pr-4">Investment ID</th>
                    <th className="py-3 pr-4">Investor</th>
                    <th className="py-3 pr-4">Plan</th>
                    <th className="py-3 pr-4">Principal</th>
                    <th className="py-3 pr-4">Settled / Expected</th>
                    <th className="py-3 pr-4">Maturity Date</th>
                    <th className="py-3 text-right">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {autoTelemetry.upcomingMaturities.map((m) => (
                    <tr
                      key={m.investmentUid}
                      className="border-b border-slate-800/50 last:border-none"
                    >
                      <td className="py-3 pr-4 font-mono font-bold text-amber-400">
                        {m.investmentUid}
                      </td>
                      <td className="py-3 pr-4">
                        <div className="font-semibold">{m.investorName}</div>
                        <div className="font-mono text-[11px] opacity-65">{m.investorUid}</div>
                      </td>
                      <td className="py-3 pr-4">{m.planName}</td>
                      <td className="py-3 pr-4 font-mono font-bold">
                        {formatUsdt(m.principalAmount)} USDT
                      </td>
                      <td className="py-3 pr-4 font-mono">
                        <span className="text-emerald-400 font-bold">
                          {formatUsdt(m.settledEarnings)}
                        </span>{' '}
                        / {formatUsdt(m.expectedTotalReturn)} USDT
                      </td>
                      <td className="py-3 pr-4 text-xs">
                        {new Date(m.maturityDate).toLocaleString()}
                      </td>
                      <td className="py-3 text-right">
                        <StatusBadge status={m.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}

      {/* TAB 4: FAILED / PENDING QUEUE */}
      {sectionTab === 'pending-failed' ? (
        <section className={styles.panel}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-bold">Due Pending &amp; Failed Yield Transactions</h2>
              <p className="text-xs opacity-65">
                Any scheduled allocations overdue or requiring manual retry recovery.
              </p>
            </div>
          </div>

          <TableToolbar
            searchValue={pfSearch}
            onSearchChange={(val) => {
              setPfSearch(val);
              setPfPage(1);
            }}
            searchPlaceholder="Search INV-ID or Investor..."
            statusValue={pfStatus}
            onStatusChange={(val) => {
              setPfStatus(val);
              setPfPage(1);
            }}
            statusOptions={[
              { value: '', label: 'Due Pending + Failed' },
              { value: 'FAILED', label: 'Failed Only' },
              { value: 'PENDING', label: 'All Pending' },
            ]}
            onReset={() => {
              setPfSearch('');
              setPfStatus('');
              setPfPage(1);
            }}
          />

          {!pfResp?.items || pfResp.items.length === 0 ? (
            <EmptyState
              title="No Failed or Overdue Yield Jobs"
              description="All due automated daily yield schedules are settled cleanly."
            />
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[780px] text-left text-xs sm:text-sm">
                  <thead>
                    <tr className="border-b border-slate-700/60 text-xs uppercase opacity-65">
                      <th className="py-3 pr-4">Investment</th>
                      <th className="py-3 pr-4">Investor</th>
                      <th className="py-3 pr-4">Day / Key</th>
                      <th className="py-3 pr-4">Scheduled Amount</th>
                      <th className="py-3 pr-4">Scheduled At</th>
                      <th className="py-3 pr-4">Status / Error</th>
                      <th className="py-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pfResp.items.map((row) => (
                      <tr key={row.id} className="border-b border-slate-800/50 last:border-none">
                        <td className="py-3 pr-4 font-mono font-bold text-amber-400">
                          {row.investment.investmentUid}
                        </td>
                        <td className="py-3 pr-4">
                          <div>{row.investment.user.name}</div>
                          <div className="font-mono text-[11px] opacity-65">
                            {row.investment.user.publicUid}
                          </div>
                        </td>
                        <td className="py-3 pr-4 font-mono">
                          Day {row.dayNumber} ({row.periodKey})
                        </td>
                        <td
                          className={`py-3 pr-4 font-mono font-bold ${
                            Number(row.scheduledAmount) < 0 ? 'text-rose-400' : 'text-emerald-400'
                          }`}
                        >
                          {Number(row.scheduledAmount) >= 0 ? '+' : ''}
                          {formatUsdt(row.scheduledAmount)} USDT (
                          {Number(row.scheduledRate).toFixed(2)}%)
                        </td>
                        <td className="py-3 pr-4 text-xs">
                          {new Date(row.scheduledDate).toLocaleString()}
                        </td>
                        <td className="py-3 pr-4 text-xs">
                          <span
                            className={`font-bold ${
                              row.status === 'FAILED' ? 'text-rose-400' : 'text-amber-300'
                            }`}
                          >
                            {row.status} ({row.attempts} tries)
                          </span>
                          {row.errorMessage ? (
                            <div className="text-[11px] text-rose-300 max-w-xs truncate">
                              {row.errorMessage}
                            </div>
                          ) : null}
                        </td>
                        <td className="py-3 text-right">
                          <Button
                            type="button"
                            variant="gold"
                            size="sm"
                            isLoading={retryScheduleMutation.isPending}
                            onClick={() => retryScheduleMutation.mutate(row.id)}
                          >
                            <RefreshCw className="h-3.5 w-3.5" />
                            Retry Now
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <PaginationBar
                page={pfResp.pagination.page}
                totalPages={pfResp.pagination.totalPages}
                totalRecords={pfResp.pagination.totalRecords}
                limit={pfLimit}
                onPageChange={setPfPage}
                onLimitChange={(lim) => {
                  setPfLimit(lim);
                  setPfPage(1);
                }}
                loading={pfFetching}
                itemLabel="schedule jobs"
              />
            </>
          )}
        </section>
      ) : null}

      {/* TAB 5: SCHEDULER EXECUTION LOGS */}
      {sectionTab === 'logs' ? (
        <section className={styles.panel}>
          <div className="mb-4 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-bold">Automated Scheduler Execution Logs</h2>
              <p className="text-xs opacity-65">
                Persistent audit history of UTC daily cron runs, startup crash-recovery runs, and
                manual admin sweeps.
              </p>
            </div>
          </div>

          {!logsResp?.items || logsResp.items.length === 0 ? (
            <EmptyState
              title="No Scheduler Runs Logged Yet"
              description="Runs appear automatically on cron schedule, server startup recovery, or manual sweep."
            />
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[780px] text-left text-xs sm:text-sm">
                  <thead>
                    <tr className="border-b border-slate-700/60 text-xs uppercase opacity-65">
                      <th className="py-3 pr-4">Run UID</th>
                      <th className="py-3 pr-4">Trigger</th>
                      <th className="py-3 pr-4">Status</th>
                      <th className="py-3 pr-4">Processed / Settled</th>
                      <th className="py-3 pr-4">Failed / Matured</th>
                      <th className="py-3 pr-4">Distributed</th>
                      <th className="py-3 text-right">Started At</th>
                    </tr>
                  </thead>
                  <tbody>
                    {logsResp.items.map((r) => (
                      <tr key={r.id} className="border-b border-slate-800/50 last:border-none">
                        <td className="py-3 pr-4 font-mono font-bold text-amber-400">{r.runUid}</td>
                        <td className="py-3 pr-4 font-mono text-xs">{r.triggerType}</td>
                        <td className="py-3 pr-4">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              r.status === 'COMPLETED'
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : r.status === 'PARTIAL_FAILED'
                                  ? 'bg-amber-500/20 text-amber-300'
                                  : 'bg-rose-500/20 text-rose-300'
                            }`}
                          >
                            {r.status}
                          </span>
                        </td>
                        <td className="py-3 pr-4 font-mono">
                          {r.settledCount} / {r.processedCount}
                        </td>
                        <td className="py-3 pr-4 font-mono">
                          <span className={r.failedCount > 0 ? 'text-rose-400 font-bold' : ''}>
                            {r.failedCount}
                          </span>{' '}
                          / {r.maturedCount}
                        </td>
                        <td className="py-3 pr-4 font-mono font-bold text-emerald-400">
                          +{formatUsdt(r.totalYieldDistributed)} USDT
                        </td>
                        <td className="py-3 text-right text-xs opacity-75">
                          {new Date(r.startedAt).toLocaleString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <PaginationBar
                page={logsResp.pagination.page}
                totalPages={logsResp.pagination.totalPages}
                totalRecords={logsResp.pagination.totalRecords}
                limit={logLimit}
                onPageChange={setLogPage}
                onLimitChange={(lim) => {
                  setLogLimit(lim);
                  setLogPage(1);
                }}
                loading={logsFetching}
                itemLabel="scheduler runs"
              />
            </>
          )}
        </section>
      ) : null}

      {/* MODAL A: Inspect Individual Investor Schedule & Yield History */}
      {inspectInvestmentUid ? (
        <div className={styles.modalOverlay} onClick={() => setInspectInvestmentUid(null)}>
          <div className={`${styles.modalCard} !max-w-3xl`} onClick={(e) => e.stopPropagation()}>
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <div className="font-mono text-xs font-bold text-amber-400">
                  {inspectInvestmentUid}
                </div>
                <h2 className="text-lg font-extrabold text-white">
                  Individual Investor Yield Schedule &amp; History
                </h2>
                {inspectedInv ? (
                  <p className="text-xs opacity-70">
                    {inspectedInv.user.name} ({inspectedInv.user.publicUid}) · Principal:{' '}
                    {formatUsdt(inspectedInv.principalAmount)} USDT · Target:{' '}
                    {formatUsdt(inspectedInv.expectedTotalReturn ?? 0)} USDT
                  </p>
                ) : null}
              </div>
              <button
                type="button"
                onClick={() => setInspectInvestmentUid(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {inspectingFetching && !inspectedInv ? (
              <div className="py-10 text-center text-xs opacity-65">Loading schedule...</div>
            ) : !inspectedInv?.dailySchedules || inspectedInv.dailySchedules.length === 0 ? (
              <EmptyState
                title="No Automated Daily Schedule"
                description="This historical investment uses manual/legacy ledger records."
              />
            ) : (
              <div className="max-h-[58vh] overflow-y-auto rounded-xl border border-slate-800">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 bg-slate-900 border-b border-slate-700/70">
                    <tr>
                      <th className="py-2.5 px-3">Day</th>
                      <th className="py-2.5 px-3">Scheduled Date</th>
                      <th className="py-2.5 px-3">Entry Type</th>
                      <th className="py-2.5 px-3">Rate</th>
                      <th className="py-2.5 px-3">Amount</th>
                      <th className="py-2.5 px-3 text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {inspectedInv.dailySchedules.map((s) => {
                      const amt = Number(s.scheduledAmount);
                      const isNeg = amt < 0;
                      return (
                        <tr key={s.id} className="border-b border-slate-800/50 last:border-none">
                          <td className="py-2 px-3 font-mono font-bold">Day {s.dayNumber}</td>
                          <td className="py-2 px-3 opacity-80">
                            {new Date(s.scheduledDate).toLocaleDateString()}
                          </td>
                          <td className="py-2 px-3">
                            {s.entryType === 'FINAL_RECONCILIATION'
                              ? 'Final Reconciliation'
                              : s.entryType === 'NEGATIVE_ADJUSTMENT'
                                ? 'Negative Adjustment'
                                : 'Daily Allocation'}
                          </td>
                          <td
                            className={`py-2 px-3 font-mono font-bold ${
                              Number(s.scheduledRate) < 0 ? 'text-rose-400' : 'text-emerald-400'
                            }`}
                          >
                            {Number(s.scheduledRate) >= 0 ? '+' : ''}
                            {Number(s.scheduledRate).toFixed(2)}%
                          </td>
                          <td
                            className={`py-2 px-3 font-mono font-bold ${
                              isNeg ? 'text-rose-400' : 'text-emerald-400'
                            }`}
                          >
                            {isNeg ? '' : '+'}
                            {formatUsdt(s.scheduledAmount)} USDT
                          </td>
                          <td className="py-2 px-3 text-right">
                            <span
                              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                s.status === 'SETTLED'
                                  ? 'bg-emerald-500/20 text-emerald-300'
                                  : s.status === 'FAILED'
                                    ? 'bg-rose-500/20 text-rose-300'
                                    : 'bg-slate-700/60 text-slate-300'
                              }`}
                            >
                              {s.status === 'PENDING' ? <Clock className="h-2.5 w-2.5" /> : null}
                              {s.status}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      ) : null}

      {/* MODAL B: Authorized Manual Yield Correction (Reason Mandatory) */}
      {adjustTarget ? (
        <div className={styles.modalOverlay} onClick={() => setAdjustTarget(null)}>
          <div className={styles.modalCard} onClick={(e) => e.stopPropagation()}>
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-extrabold flex items-center gap-2">
                  <ShieldAlert className="h-5 w-5 text-amber-400" />
                  <span>Authorized Manual Yield Adjustment</span>
                </h2>
                <p className="text-xs opacity-70 mt-0.5">
                  Retained exclusively for audited administrative corrections on{' '}
                  <span className="font-mono font-bold text-amber-300">
                    {adjustTarget.investmentUid}
                  </span>
                  .
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAdjustTarget(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {adjustStep === 'configure' ? (
              <form
                className="space-y-3.5 text-xs"
                onSubmit={(e) => {
                  e.preventDefault();
                  setAdjustStep('confirm');
                }}
              >
                <div className={styles.fieldGridTwo}>
                  <div>
                    <label className={styles.label}>Adjustment Direction</label>
                    <select
                      value={adjustDirection}
                      onChange={(e) => setAdjustDirection(e.target.value as 'CREDIT' | 'DEBIT')}
                      className={styles.input}
                    >
                      <option value="CREDIT">Positive Credit (+ USDT)</option>
                      <option value="DEBIT">Negative Debit Correction (- USDT)</option>
                    </select>
                  </div>
                  <div>
                    <label className={styles.label}>Amount (USDT)</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      required
                      value={adjustAmount}
                      onChange={(e) => setAdjustAmount(e.target.value)}
                      className={`${styles.input} font-mono`}
                    />
                  </div>
                </div>

                <div>
                  <label className={styles.label}>Audit Reference Key</label>
                  <input
                    type="text"
                    required
                    value={adjustPeriodKey}
                    onChange={(e) => setAdjustPeriodKey(e.target.value.toUpperCase())}
                    className={`${styles.input} font-mono`}
                  />
                </div>

                <div>
                  <label className={styles.label}>Mandatory Audit Reason (min 10 chars) *</label>
                  <textarea
                    rows={3}
                    required
                    minLength={10}
                    value={adjustReason}
                    onChange={(e) => setAdjustReason(e.target.value)}
                    placeholder="Document exact reason for manual correction..."
                    className={styles.input}
                  />
                </div>

                <div className="flex gap-2.5 pt-1">
                  <Button
                    type="submit"
                    variant="gold"
                    disabled={adjustReason.trim().length < 10 || Number(adjustAmount) <= 0}
                    className="flex-1"
                  >
                    Review Audited Adjustment
                  </Button>
                  <Button type="button" variant="secondary" onClick={() => setAdjustTarget(null)}>
                    Cancel
                  </Button>
                </div>
              </form>
            ) : (
              <div className="space-y-4 text-xs">
                <div className="rounded-xl border border-slate-700/70 bg-slate-950/65 p-4 space-y-2">
                  <div className="flex justify-between">
                    <span className="opacity-65">Investment</span>
                    <span className="font-mono font-bold text-amber-400">
                      {adjustTarget.investmentUid}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="opacity-65">Adjustment</span>
                    <span
                      className={`font-mono text-base font-extrabold ${
                        adjustDirection === 'DEBIT' ? 'text-rose-400' : 'text-emerald-400'
                      }`}
                    >
                      {adjustDirection === 'DEBIT' ? '-' : '+'}
                      {formatUsdt(adjustAmount)} USDT
                    </span>
                  </div>
                  <div className="border-t border-slate-800 pt-2">
                    <span className="opacity-65 block mb-1">Recorded Audit Reason</span>
                    <span className="text-slate-200">{adjustReason.trim()}</span>
                  </div>
                </div>

                <div className="flex gap-2.5">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setAdjustStep('configure')}
                    disabled={adjustMutation.isPending}
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    Back
                  </Button>
                  <Button
                    type="button"
                    variant="gold"
                    isLoading={adjustMutation.isPending}
                    onClick={() => adjustMutation.mutate()}
                    className="flex-1"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    Confirm &amp; Record Adjustment
                  </Button>
                </div>
              </div>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function AdminInterestEnginePage() {
  return (
    <React.Suspense
      fallback={
        <div className="py-12 text-center text-sm opacity-70">
          Loading automated yield console...
        </div>
      }
    >
      <AdminInterestEngineContent />
    </React.Suspense>
  );
}
