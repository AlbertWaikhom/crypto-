'use client';

import * as React from 'react';
import { useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CalendarCheck2, Coins, Layers, ScrollText } from 'lucide-react';
import { adminApi, AdminApiError } from '../../../lib/api';
import { useToast } from '../../../../components/ToastProvider';
import { buildQueryString, useDebouncedValue } from '../../../../components/TableControls';
import {
  type AdminInterestRecordRow,
  type AdminInvestmentRow,
  type AutomatedYieldTelemetry,
  type PendingFailedScheduleRow,
  type SchedulerRunRow,
  type SectionTab,
  type UpcomingMaturityRow,
  type YieldOverviewResponse,
} from './types';
import { YieldPageHeader } from './components/YieldPageHeader';
import { YieldSummaryCards } from './components/YieldSummaryCards';
import { WorkingDaySchedulePanel } from './components/WorkingDaySchedulePanel';
import { ExecutionHealthSidebar } from './components/ExecutionHealthSidebar';
import { PositionsAndSchedulesTab } from './components/PositionsAndSchedulesTab';
import { DailyDistributionsTab } from './components/DailyDistributionsTab';
import { UpcomingMaturitiesTab } from './components/UpcomingMaturitiesTab';
import { PendingFailedQueueTab } from './components/PendingFailedQueueTab';
import { SchedulerLogsTab } from './components/SchedulerLogsTab';
import { CompleteScheduleDrawer } from './components/CompleteScheduleDrawer';
import { ActionConfirmModal, type AdminActionMode } from './components/ActionConfirmModal';
import { YieldAdjustModal } from './components/YieldAdjustModal';
import styles from './interest.module.css';

interface PaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
  pagination: {
    page: number;
    limit: number;
    totalRecords: number;
    totalPages: number;
  };
}

const VALID_TABS: SectionTab[] = [
  'positions',
  'distributions',
  'maturities',
  'pending-failed',
  'logs',
];

function AdminInterestEngineContent() {
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const toast = useToast() as {
    success: (title: string, desc?: string) => void;
    error: (title: string, desc?: string) => void;
  };

  const initialTabParam = String(searchParams.get('tab') || '').trim() as SectionTab;
  const initialTab: SectionTab = VALID_TABS.includes(initialTabParam)
    ? initialTabParam
    : 'positions';
  const initialPlanParam = (searchParams.get('plan') || 'ALL').trim().toUpperCase() || 'ALL';
  const preselectedInvUid = searchParams.get('investment') || '';

  const [sectionTab, setSectionTab] = React.useState<SectionTab>(initialTab);
  const [selectedPlanCode, setSelectedPlanCode] = React.useState(initialPlanParam);

  // Sync URL query params without losing state on refreshes
  const handleSelectTab = React.useCallback((nextTab: SectionTab) => {
    setSectionTab(nextTab);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('tab', nextTab);
      window.history.replaceState({}, '', url.toString());
    }
  }, []);

  // Tab 1: Positions filters & pagination
  const [page, setPage] = React.useState(1);
  const [limit, setLimit] = React.useState(10);
  const [searchQuery, setSearchQuery] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState('');
  const [sort, setSort] = React.useState('startDate:desc');
  const [startFrom, setStartFrom] = React.useState('');
  const [startTo, setStartTo] = React.useState('');
  const [maturityFrom, setMaturityFrom] = React.useState('');
  const [maturityTo, setMaturityTo] = React.useState('');
  const debouncedSearch = useDebouncedValue(searchQuery, 300);

  // Tab 2: Distributions filters & pagination
  const [distPage, setDistPage] = React.useState(1);
  const [distLimit, setDistLimit] = React.useState(10);
  const [distSearch, setDistSearch] = React.useState('');
  const [distStatus, setDistStatus] = React.useState('');
  const [distSort, setDistSort] = React.useState('creditedAt:desc');
  const [distDateFrom, setDistDateFrom] = React.useState('');
  const [distDateTo, setDistDateTo] = React.useState('');
  const debouncedDistSearch = useDebouncedValue(distSearch, 300);

  // Tab 3: Maturities filters & pagination
  const [matPage, setMatPage] = React.useState(1);
  const [matLimit, setMatLimit] = React.useState(10);
  const [matWindow, setMatWindow] = React.useState('all');
  const [matStatus, setMatStatus] = React.useState('');
  const [matSearch, setMatSearch] = React.useState('');
  const debouncedMatSearch = useDebouncedValue(matSearch, 300);
  const [releasingUid, setReleasingUid] = React.useState<string | null>(null);

  // Tab 4: Pending / Failed Queue
  const [pfPage, setPfPage] = React.useState(1);
  const [pfLimit, setPfLimit] = React.useState(10);
  const [pfStatus, setPfStatus] = React.useState('');
  const [pfSearch, setPfSearch] = React.useState('');
  const debouncedPfSearch = useDebouncedValue(pfSearch, 300);
  const [retryingId, setRetryingId] = React.useState<string | null>(null);

  // Tab 5: Scheduler Logs
  const [logPage, setLogPage] = React.useState(1);
  const [logLimit, setLogLimit] = React.useState(10);
  const [logSearch, setLogSearch] = React.useState('');
  const [logStatus, setLogStatus] = React.useState('');
  const [logTrigger, setLogTrigger] = React.useState('');
  const [logDateFrom, setLogDateFrom] = React.useState('');
  const [logDateTo, setLogDateTo] = React.useState('');
  const debouncedLogSearch = useDebouncedValue(logSearch, 300);

  // Modals & Schedule Drawer
  const [inspectInvestmentUid, setInspectInvestmentUid] = React.useState<string | null>(
    preselectedInvUid || null,
  );
  const [adjustTarget, setAdjustTarget] = React.useState<AdminInvestmentRow | null>(null);
  const [confirmMode, setConfirmMode] = React.useState<AdminActionMode | null>(null);
  const [actionResult, setActionResult] = React.useState<{
    title: string;
    processedCount: number;
    successCount: number;
    skippedCount: number;
    failedCount: number;
    amountDistributed?: string;
  } | null>(null);

  // Queries
  const {
    data: telemetry,
    isLoading: telemetryLoading,
    isFetching: telemetryFetching,
  } = useQuery({
    queryKey: ['admin-automated-yield-overview'],
    queryFn: () => adminApi<AutomatedYieldTelemetry>('/admin/yield/overview'),
  });

  const { data: planOverview, isFetching: plansFetching } = useQuery({
    queryKey: ['admin-yield-plan-overview', selectedPlanCode],
    queryFn: () =>
      adminApi<YieldOverviewResponse>(
        `/admin/investments/plan-overview${buildQueryString({ planCode: selectedPlanCode })}`,
      ),
  });

  const invQueryParams = React.useMemo(() => {
    const [sortBy, sortOrder] = sort.split(':');
    return {
      paginated: 1,
      page,
      limit,
      planCode: selectedPlanCode !== 'ALL' ? selectedPlanCode : undefined,
      status: statusFilter || undefined,
      q: debouncedSearch || undefined,
      startFrom: startFrom || undefined,
      startTo: startTo || undefined,
      maturityFrom: maturityFrom || undefined,
      maturityTo: maturityTo || undefined,
      sortBy,
      sortOrder,
    };
  }, [
    page,
    limit,
    selectedPlanCode,
    statusFilter,
    debouncedSearch,
    startFrom,
    startTo,
    maturityFrom,
    maturityTo,
    sort,
  ]);

  const {
    data: invData,
    isLoading: invLoading,
    isFetching: invFetching,
  } = useQuery({
    queryKey: ['admin-yield-positions', invQueryParams],
    queryFn: () =>
      adminApi<PaginatedResponse<AdminInvestmentRow>>(
        `/admin/investments${buildQueryString(invQueryParams)}`,
      ),
    placeholderData: (prev) => prev,
  });

  const distQueryParams = React.useMemo(() => {
    const [sortBy, sortOrder] = distSort.split(':');
    return {
      paginated: 1,
      page: distPage,
      limit: distLimit,
      planCode: selectedPlanCode !== 'ALL' ? selectedPlanCode : undefined,
      status: distStatus || undefined,
      q: debouncedDistSearch || undefined,
      dateFrom: distDateFrom || undefined,
      dateTo: distDateTo || undefined,
      sortBy,
      sortOrder,
    };
  }, [
    distPage,
    distLimit,
    selectedPlanCode,
    distStatus,
    debouncedDistSearch,
    distDateFrom,
    distDateTo,
    distSort,
  ]);

  const { data: distData, isLoading: distLoading } = useQuery({
    queryKey: ['admin-yield-distributions', distQueryParams],
    queryFn: () =>
      adminApi<PaginatedResponse<AdminInterestRecordRow>>(
        `/admin/interest-records${buildQueryString(distQueryParams)}`,
      ),
    enabled: sectionTab === 'distributions',
    placeholderData: (prev) => prev,
  });

  const matQueryParams = React.useMemo(
    () => ({
      paginated: 1,
      page: matPage,
      limit: matLimit,
      window: matWindow,
      status: matStatus || undefined,
      q: debouncedMatSearch || undefined,
      sortBy: 'maturityDate',
      sortOrder: 'asc',
    }),
    [matPage, matLimit, matWindow, matStatus, debouncedMatSearch],
  );

  const { data: matData, isLoading: matLoading } = useQuery({
    queryKey: ['admin-yield-maturities', matQueryParams],
    queryFn: () =>
      adminApi<PaginatedResponse<UpcomingMaturityRow>>(
        `/admin/yield/maturities${buildQueryString(matQueryParams)}`,
      ),
    placeholderData: (prev) => prev,
  });

  const pfQueryParams = React.useMemo(
    () => ({
      paginated: 1,
      page: pfPage,
      limit: pfLimit,
      status: pfStatus || undefined,
      q: debouncedPfSearch || undefined,
    }),
    [pfPage, pfLimit, pfStatus, debouncedPfSearch],
  );

  const { data: pfData, isLoading: pfLoading } = useQuery({
    queryKey: ['admin-yield-pending-failed', pfQueryParams],
    queryFn: () =>
      adminApi<PaginatedResponse<PendingFailedScheduleRow>>(
        `/admin/yield/pending-failed${buildQueryString(pfQueryParams)}`,
      ),
    enabled: sectionTab === 'pending-failed',
    placeholderData: (prev) => prev,
  });

  const logQueryParams = React.useMemo(
    () => ({
      paginated: 1,
      page: logPage,
      limit: logLimit,
      q: debouncedLogSearch || undefined,
      status: logStatus || undefined,
      triggerType: logTrigger || undefined,
      dateFrom: logDateFrom || undefined,
      dateTo: logDateTo || undefined,
    }),
    [logPage, logLimit, debouncedLogSearch, logStatus, logTrigger, logDateFrom, logDateTo],
  );

  const { data: logData, isLoading: logLoading } = useQuery({
    queryKey: ['admin-yield-scheduler-logs', logQueryParams],
    queryFn: () =>
      adminApi<PaginatedResponse<SchedulerRunRow>>(
        `/admin/yield/scheduler-logs${buildQueryString(logQueryParams)}`,
      ),
    placeholderData: (prev) => prev,
  });

  const invalidateAllYieldQueries = React.useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['admin-automated-yield-overview'] }),
      queryClient.invalidateQueries({ queryKey: ['admin-yield-plan-overview'] }),
      queryClient.invalidateQueries({ queryKey: ['admin-yield-positions'] }),
      queryClient.invalidateQueries({ queryKey: ['admin-yield-distributions'] }),
      queryClient.invalidateQueries({ queryKey: ['admin-yield-maturities'] }),
      queryClient.invalidateQueries({ queryKey: ['admin-yield-pending-failed'] }),
      queryClient.invalidateQueries({ queryKey: ['admin-yield-scheduler-logs'] }),
      queryClient.invalidateQueries({ queryKey: ['admin-investment-complete-schedule'] }),
    ]);
  }, [queryClient]);

  // Mutations
  const runSweepMutation = useMutation({
    mutationFn: () =>
      adminApi<{
        runUid: string | null;
        processedCount: number;
        settledCount: number;
        failedCount: number;
        skippedCount?: number;
        maturedCount: number;
        totalYieldDistributed: string;
      }>('/admin/yield/run-now', { method: 'POST' }),
    onSuccess: async (res) => {
      await invalidateAllYieldQueries();
      setActionResult({
        title: `Yield Sweep Completed (${res.runUid || 'SWEEP'})`,
        processedCount: res.processedCount,
        successCount: res.settledCount,
        skippedCount:
          res.skippedCount ?? Math.max(0, res.processedCount - res.settledCount - res.failedCount),
        failedCount: res.failedCount,
        amountDistributed: res.totalYieldDistributed,
      });
    },
    onError: (err) => {
      toast.error(
        'Yield Sweep Failed',
        err instanceof AdminApiError ? err.message : 'Unable to execute due yield sweep.',
      );
      setConfirmMode(null);
    },
  });

  const processMaturitiesMutation = useMutation({
    mutationFn: () =>
      adminApi<{
        processedCount?: number;
        maturedCount: number;
        releasedCount: number;
        skippedCount?: number;
        failedCount?: number;
      }>('/admin/investments/process-maturities', { method: 'POST' }),
    onSuccess: async (res) => {
      await invalidateAllYieldQueries();
      const processed = res.processedCount ?? res.maturedCount + res.releasedCount;
      setActionResult({
        title: 'Maturity Sweep Completed',
        processedCount: processed,
        successCount: res.maturedCount,
        skippedCount: res.skippedCount ?? 0,
        failedCount: res.failedCount ?? 0,
      });
    },
    onError: (err) => {
      toast.error(
        'Maturity Processing Failed',
        err instanceof AdminApiError ? err.message : 'Unable to process maturities.',
      );
      setConfirmMode(null);
    },
  });

  const retryMutation = useMutation({
    mutationFn: async (scheduleId: string) => {
      setRetryingId(scheduleId);
      return adminApi<{ settled: boolean; amount: string; investmentUid: string | null }>(
        `/admin/yield/schedules/${encodeURIComponent(scheduleId)}/retry`,
        { method: 'POST' },
      );
    },
    onSuccess: async (res) => {
      await invalidateAllYieldQueries();
      toast.success(
        'Schedule Entry Retried',
        res.settled
          ? `Credited +${res.amount} USDT on ${res.investmentUid || 'investment'}.`
          : 'Entry already settled (duplicate prevented).',
      );
    },
    onError: (err) => {
      toast.error(
        'Retry Rejected',
        err instanceof AdminApiError ? err.message : 'Schedule retry failed.',
      );
    },
    onSettled: () => setRetryingId(null),
  });

  const releasePrincipalMutation = useMutation({
    mutationFn: async (uid: string) => {
      setReleasingUid(uid);
      return adminApi(`/admin/investments/${encodeURIComponent(uid)}/release-principal`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Admin Verified Maturity Settlement Release' }),
      });
    },
    onSuccess: async (_res, uid) => {
      await invalidateAllYieldQueries();
      toast.success('Principal Released', `Settled principal returned to wallet for ${uid}.`);
    },
    onError: (err) => {
      toast.error(
        'Principal Release Failed',
        err instanceof AdminApiError ? err.message : 'Unable to release principal.',
      );
    },
    onSettled: () => setReleasingUid(null),
  });

  const adjustMutation = useMutation({
    mutationFn: (payload: {
      direction: 'CREDIT' | 'DEBIT';
      amount: number;
      periodKey: string;
      reason: string;
    }) => {
      if (!adjustTarget) throw new Error('No target investment selected.');
      return adminApi(
        `/admin/investments/${encodeURIComponent(adjustTarget.investmentUid)}/adjust`,
        {
          method: 'POST',
          body: JSON.stringify(payload),
        },
      );
    },
    onSuccess: async () => {
      const uid = adjustTarget?.investmentUid;
      setAdjustTarget(null);
      await invalidateAllYieldQueries();
      toast.success(
        'Compensating Adjustment Posted',
        `Audited yield adjustment saved for ${uid || 'position'}.`,
      );
    },
    onError: (err) => {
      toast.error(
        'Adjustment Failed',
        err instanceof AdminApiError ? err.message : 'Unable to apply yield adjustment.',
      );
    },
  });

  const tabs: Array<{
    id: SectionTab;
    label: string;
    count: number;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    {
      id: 'positions',
      label: 'Positions & Schedules',
      count: invData?.pagination?.totalRecords ?? planOverview?.allCount ?? 0,
      icon: Layers,
    },
    {
      id: 'distributions',
      label: 'Daily Yield Distributions',
      count: distData?.pagination?.totalRecords ?? telemetry?.totalSettledCount ?? 0,
      icon: Coins,
    },
    {
      id: 'maturities',
      label: 'Upcoming Maturities',
      count: matData?.pagination?.totalRecords ?? 0,
      icon: CalendarCheck2,
    },
    {
      id: 'pending-failed',
      label: 'Failed / Pending Queue',
      count:
        (telemetry?.failedScheduleItemsCount ?? 0) + (telemetry?.overdueOrDuePendingCount ?? 0),
      icon: AlertTriangle,
    },
    {
      id: 'logs',
      label: 'Scheduler Execution Logs',
      count: logData?.pagination?.totalRecords ?? telemetry?.executionHealth?.totalExecutions ?? 0,
      icon: ScrollText,
    },
  ];

  return (
    <div className={styles.pageContainer}>
      <YieldPageHeader
        isRefreshing={telemetryFetching || plansFetching || invFetching}
        maturityPending={processMaturitiesMutation.isPending}
        sweepPending={runSweepMutation.isPending}
        onRefresh={() => void invalidateAllYieldQueries()}
        onOpenMaturityModal={() => {
          setActionResult(null);
          setConfirmMode('maturities');
        }}
        onOpenSweepModal={() => {
          setActionResult(null);
          setConfirmMode('sweep');
        }}
      />

      <YieldSummaryCards telemetry={telemetry} loading={telemetryLoading} />

      <WorkingDaySchedulePanel telemetry={telemetry} />

      {/* Navigation Tabs */}
      <nav className={styles.tabBarScroll} role="tablist" aria-label="Yield Management Views">
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = sectionTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => handleSelectTab(t.id)}
              className={`${styles.tabBtn} ${active ? styles.tabBtnActive : ''}`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{t.label}</span>
              <span className={styles.tabCount}>{t.count}</span>
            </button>
          );
        })}
      </nav>

      {/* Main Content + Right-Side Execution Health Panel */}
      <div className={styles.workspaceGrid}>
        <div className="min-w-0">
          {sectionTab === 'positions' ? (
            <PositionsAndSchedulesTab
              planOverview={planOverview}
              selectedPlanCode={selectedPlanCode}
              onSelectPlanCode={(code) => {
                setSelectedPlanCode(code);
                setPage(1);
              }}
              items={invData?.items ?? []}
              totalRecords={invData?.pagination?.totalRecords ?? 0}
              page={invData?.pagination?.page ?? page}
              totalPages={invData?.pagination?.totalPages ?? 1}
              limit={invData?.pagination?.limit ?? limit}
              loading={invLoading}
              filters={{
                q: searchQuery,
                status: statusFilter,
                sort,
                startFrom,
                startTo,
                maturityFrom,
                maturityTo,
              }}
              pdfQueryParams={invQueryParams}
              onFilterChange={(k, v) => {
                if (k === 'q') setSearchQuery(v);
                else if (k === 'status') setStatusFilter(v);
                else if (k === 'sort') setSort(v);
                else if (k === 'startFrom') setStartFrom(v);
                else if (k === 'startTo') setStartTo(v);
                else if (k === 'maturityFrom') setMaturityFrom(v);
                else if (k === 'maturityTo') setMaturityTo(v);
                setPage(1);
              }}
              onResetFilters={() => {
                setSelectedPlanCode('ALL');
                setSearchQuery('');
                setStatusFilter('');
                setSort('startDate:desc');
                setStartFrom('');
                setStartTo('');
                setMaturityFrom('');
                setMaturityTo('');
                setPage(1);
              }}
              onPageChange={setPage}
              onLimitChange={(nextLim) => {
                setLimit(nextLim);
                setPage(1);
              }}
              onOpenSchedule={(uid) => setInspectInvestmentUid(uid)}
              onOpenAdjust={(inv) => setAdjustTarget(inv)}
            />
          ) : null}

          {sectionTab === 'distributions' ? (
            <DailyDistributionsTab
              items={distData?.items ?? []}
              totalRecords={distData?.pagination?.totalRecords ?? 0}
              page={distData?.pagination?.page ?? distPage}
              totalPages={distData?.pagination?.totalPages ?? 1}
              limit={distData?.pagination?.limit ?? distLimit}
              loading={distLoading}
              filters={{
                q: distSearch,
                status: distStatus,
                sort: distSort,
                dateFrom: distDateFrom,
                dateTo: distDateTo,
              }}
              pdfQueryParams={distQueryParams}
              onFilterChange={(k, v) => {
                if (k === 'q') setDistSearch(v);
                else if (k === 'status') setDistStatus(v);
                else if (k === 'sort') setDistSort(v);
                else if (k === 'dateFrom') setDistDateFrom(v);
                else if (k === 'dateTo') setDistDateTo(v);
                setDistPage(1);
              }}
              onResetFilters={() => {
                setDistSearch('');
                setDistStatus('');
                setDistSort('creditedAt:desc');
                setDistDateFrom('');
                setDistDateTo('');
                setDistPage(1);
              }}
              onPageChange={setDistPage}
              onLimitChange={(nextLim) => {
                setDistLimit(nextLim);
                setDistPage(1);
              }}
            />
          ) : null}

          {sectionTab === 'maturities' ? (
            <UpcomingMaturitiesTab
              items={matData?.items ?? []}
              totalRecords={matData?.pagination?.totalRecords ?? 0}
              page={matData?.pagination?.page ?? matPage}
              totalPages={matData?.pagination?.totalPages ?? 1}
              limit={matData?.pagination?.limit ?? matLimit}
              loading={matLoading}
              windowFilter={matWindow}
              statusFilter={matStatus}
              searchQuery={matSearch}
              releasingUid={releasingUid}
              onWindowChange={(w) => {
                setMatWindow(w);
                setMatPage(1);
              }}
              onStatusChange={(s) => {
                setMatStatus(s);
                setMatPage(1);
              }}
              onSearchChange={(q) => {
                setMatSearch(q);
                setMatPage(1);
              }}
              onPageChange={setMatPage}
              onLimitChange={(nextLim) => {
                setMatLimit(nextLim);
                setMatPage(1);
              }}
              onReleasePrincipal={(uid) => releasePrincipalMutation.mutate(uid)}
              onOpenSchedule={(uid) => setInspectInvestmentUid(uid)}
            />
          ) : null}

          {sectionTab === 'pending-failed' ? (
            <PendingFailedQueueTab
              items={pfData?.items ?? []}
              totalRecords={pfData?.pagination?.totalRecords ?? 0}
              page={pfData?.pagination?.page ?? pfPage}
              totalPages={pfData?.pagination?.totalPages ?? 1}
              limit={pfData?.pagination?.limit ?? pfLimit}
              loading={pfLoading}
              statusFilter={pfStatus}
              searchQuery={pfSearch}
              retryingId={retryingId}
              onStatusChange={(s) => {
                setPfStatus(s);
                setPfPage(1);
              }}
              onSearchChange={(q) => {
                setPfSearch(q);
                setPfPage(1);
              }}
              onPageChange={setPfPage}
              onLimitChange={(nextLim) => {
                setPfLimit(nextLim);
                setPfPage(1);
              }}
              onRetryJob={(id) => retryMutation.mutate(id)}
              onOpenSchedule={(uid) => setInspectInvestmentUid(uid)}
            />
          ) : null}

          {sectionTab === 'logs' ? (
            <SchedulerLogsTab
              items={logData?.items ?? []}
              totalRecords={logData?.pagination?.totalRecords ?? 0}
              page={logData?.pagination?.page ?? logPage}
              totalPages={logData?.pagination?.totalPages ?? 1}
              limit={logData?.pagination?.limit ?? logLimit}
              loading={logLoading}
              filters={{
                q: logSearch,
                status: logStatus,
                triggerType: logTrigger,
                dateFrom: logDateFrom,
                dateTo: logDateTo,
              }}
              pdfQueryParams={logQueryParams}
              onFilterChange={(k, v) => {
                if (k === 'q') setLogSearch(v);
                else if (k === 'status') setLogStatus(v);
                else if (k === 'triggerType') setLogTrigger(v);
                else if (k === 'dateFrom') setLogDateFrom(v);
                else if (k === 'dateTo') setLogDateTo(v);
                setLogPage(1);
              }}
              onResetFilters={() => {
                setLogSearch('');
                setLogStatus('');
                setLogTrigger('');
                setLogDateFrom('');
                setLogDateTo('');
                setLogPage(1);
              }}
              onPageChange={setLogPage}
              onLimitChange={(nextLim) => {
                setLogLimit(nextLim);
                setLogPage(1);
              }}
            />
          ) : null}
        </div>

        <ExecutionHealthSidebar telemetry={telemetry} />
      </div>

      {/* Modals & Complete Schedule Drawer */}
      <CompleteScheduleDrawer
        investmentUid={inspectInvestmentUid}
        onClose={() => setInspectInvestmentUid(null)}
      />

      <ActionConfirmModal
        mode={confirmMode}
        telemetry={telemetry}
        isSubmitting={runSweepMutation.isPending || processMaturitiesMutation.isPending}
        executionResult={actionResult}
        onConfirm={() => {
          if (confirmMode === 'sweep') runSweepMutation.mutate();
          else if (confirmMode === 'maturities') processMaturitiesMutation.mutate();
        }}
        onClose={() => {
          setConfirmMode(null);
          setActionResult(null);
        }}
      />

      <YieldAdjustModal
        target={adjustTarget}
        isSubmitting={adjustMutation.isPending}
        onSubmit={(payload) => adjustMutation.mutate(payload)}
        onClose={() => setAdjustTarget(null)}
      />
    </div>
  );
}

export default function AdminInterestEnginePage() {
  return (
    <React.Suspense
      fallback={
        <div className="py-20 text-center text-xs text-slate-400">
          Loading Automated Yield Management...
        </div>
      }
    >
      <AdminInterestEngineContent />
    </React.Suspense>
  );
}
