'use client';

import * as React from 'react';
import { Eye, Filter, Layers, RotateCcw, Search, SlidersHorizontal } from 'lucide-react';
import { Button, EmptyState, StatusBadge, formatUsdt } from '@navrix/ui';
import { PaginationBar, PdfExportButton } from '../../../../../components/TableControls';
import {
  computeRemainingDaysDisplay,
  formatIstDate,
  formatIstDateTime,
  type AdminInvestmentRow,
  type YieldOverviewResponse,
} from '../types';
import styles from '../interest.module.css';

interface PositionsAndSchedulesTabProps {
  planOverview?: YieldOverviewResponse;
  selectedPlanCode: string;
  onSelectPlanCode: (code: string) => void;
  items: AdminInvestmentRow[];
  totalRecords: number;
  page: number;
  totalPages: number;
  limit: number;
  loading: boolean;
  filters: {
    q: string;
    status: string;
    sort: string;
    startFrom: string;
    startTo: string;
    maturityFrom: string;
    maturityTo: string;
  };
  pdfQueryParams: Record<string, string | number | boolean | null | undefined>;
  onFilterChange: (key: string, val: string) => void;
  onResetFilters: () => void;
  onPageChange: (p: number) => void;
  onLimitChange: (l: number) => void;
  onOpenSchedule: (uid: string) => void;
  onOpenAdjust: (inv: AdminInvestmentRow) => void;
}

export function PositionsAndSchedulesTab({
  planOverview,
  selectedPlanCode,
  onSelectPlanCode,
  items,
  totalRecords,
  page,
  totalPages,
  limit,
  loading,
  filters,
  pdfQueryParams,
  onFilterChange,
  onResetFilters,
  onPageChange,
  onLimitChange,
  onOpenSchedule,
  onOpenAdjust,
}: PositionsAndSchedulesTabProps) {
  const [dateFiltersOpen, setDateFiltersOpen] = React.useState(false);
  const plans = planOverview?.plans ?? [];
  const allCount = planOverview?.allCount ?? 0;

  return (
    <div className="space-y-3">
      {/* Dynamic Plan Filter Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className={styles.planStrip} role="tablist" aria-label="Filter by investment plan">
          <button
            type="button"
            onClick={() => onSelectPlanCode('ALL')}
            className={`${styles.planPill} ${
              selectedPlanCode === 'ALL' ? styles.planPillActive : ''
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            <span>All Plans</span>
            <span className="rounded-full bg-white/[0.08] px-1.5 py-0.5 font-mono text-[10px]">
              {allCount}
            </span>
          </button>

          {plans.map((p) => (
            <button
              key={p.code}
              type="button"
              onClick={() => onSelectPlanCode(p.code)}
              className={`${styles.planPill} ${
                selectedPlanCode === p.code ? styles.planPillActive : ''
              }`}
            >
              <span>
                {p.durationDays}D · {p.name}
                {p.isArchived ? ' (Historical)' : ''}
              </span>
              <span className="rounded-full bg-white/[0.08] px-1.5 py-0.5 font-mono text-[10px]">
                {p.totalCount}
              </span>
            </button>
          ))}

          {(planOverview?.unassignedCount ?? 0) > 0 ? (
            <button
              type="button"
              onClick={() => onSelectPlanCode('__UNASSIGNED__')}
              className={`${styles.planPill} ${
                selectedPlanCode === '__UNASSIGNED__' ? styles.planPillActive : ''
              }`}
            >
              <span>Custom / Legacy</span>
              <span className="rounded-full bg-white/[0.08] px-1.5 py-0.5 font-mono text-[10px]">
                {planOverview?.unassignedCount}
              </span>
            </button>
          ) : null}
        </div>

        {plans.length > 5 ? (
          <select
            value={selectedPlanCode}
            onChange={(e) => onSelectPlanCode(e.target.value)}
            aria-label="Quick select investment plan"
            className="rounded-lg border border-white/10 bg-[#07080b] px-2.5 py-1.5 text-xs text-slate-200 outline-none"
          >
            <option value="ALL">All Plans ({allCount})</option>
            {plans.map((p) => (
              <option key={p.code} value={p.code}>
                {p.name} ({p.totalCount})
              </option>
            ))}
          </select>
        ) : null}
      </div>

      {/* Main Panel */}
      <div className={styles.panel}>
        <div className="mb-3 space-y-2.5">
          <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
            <div className={`${styles.innerSurface} relative flex flex-1 items-center min-w-0`}>
              <Search className="pointer-events-none ml-3 h-3.5 w-3.5 shrink-0 text-slate-500" />
              <input
                type="text"
                value={filters.q}
                onChange={(e) => onFilterChange('q', e.target.value)}
                placeholder="Search USR-UID, Investor Name, INV-ID, or Plan..."
                aria-label="Search investment positions"
                className="w-full bg-transparent px-2.5 py-2 text-xs text-slate-100 placeholder:text-slate-500 outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={filters.status}
                onChange={(e) => onFilterChange('status', e.target.value)}
                aria-label="Filter by investment status"
                className={`${styles.innerSurface} px-3 py-2 text-xs text-slate-200 outline-none`}
              >
                <option value="">All Statuses</option>
                <option value="ACTIVE">ACTIVE</option>
                <option value="MATURED">MATURED</option>
                <option value="COMPLETED">COMPLETED</option>
                <option value="CANCELLED">CANCELLED</option>
              </select>

              <select
                value={filters.sort}
                onChange={(e) => onFilterChange('sort', e.target.value)}
                aria-label="Sort investments"
                className={`${styles.innerSurface} px-3 py-2 text-xs text-slate-200 outline-none`}
              >
                <option value="startDate:desc">Newest Start Date</option>
                <option value="startDate:asc">Oldest Start Date</option>
                <option value="maturityDate:asc">Maturity Soonest</option>
                <option value="principalAmount:desc">Highest Principal</option>
              </select>

              <button
                type="button"
                onClick={() => setDateFiltersOpen((v) => !v)}
                className={`${styles.innerSurface} inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-300 hover:border-amber-400/35 cursor-pointer`}
              >
                <Filter className="h-3.5 w-3.5 text-amber-400" />
                <span>Dates</span>
              </button>

              <button
                type="button"
                onClick={onResetFilters}
                className={`${styles.innerSurface} inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-300 hover:text-white cursor-pointer`}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Reset</span>
              </button>

              <PdfExportButton
                endpoint="/admin/investments"
                mode="admin"
                queryParams={pdfQueryParams}
                filenameBase="navrix-admin-positions"
                label="Download PDF"
              />
            </div>
          </div>

          {dateFiltersOpen ? (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 rounded-xl border border-white/[0.06] bg-[#07080b] p-3 text-xs">
              <div>
                <label className="block text-[10px] text-slate-400 mb-1">Start From</label>
                <input
                  type="date"
                  value={filters.startFrom}
                  onChange={(e) => onFilterChange('startFrom', e.target.value)}
                  className="w-full rounded-lg border border-white/10 bg-[#0e1118] px-2.5 py-1.5 text-xs text-slate-200 outline-none"
                />
              </div>
              <div>
                <label className="block text-[10px] text-slate-400 mb-1">Start To</label>
                <input
                  type="date"
                  value={filters.startTo}
                  onChange={(e) => onFilterChange('startTo', e.target.value)}
                  className="w-full rounded-lg border border-white/10 bg-[#0e1118] px-2.5 py-1.5 text-xs text-slate-200 outline-none"
                />
              </div>
              <div>
                <label className="block text-[10px] text-slate-400 mb-1">Maturity From</label>
                <input
                  type="date"
                  value={filters.maturityFrom}
                  onChange={(e) => onFilterChange('maturityFrom', e.target.value)}
                  className="w-full rounded-lg border border-white/10 bg-[#0e1118] px-2.5 py-1.5 text-xs text-slate-200 outline-none"
                />
              </div>
              <div>
                <label className="block text-[10px] text-slate-400 mb-1">Maturity To</label>
                <input
                  type="date"
                  value={filters.maturityTo}
                  onChange={(e) => onFilterChange('maturityTo', e.target.value)}
                  className="w-full rounded-lg border border-white/10 bg-[#0e1118] px-2.5 py-1.5 text-xs text-slate-200 outline-none"
                />
              </div>
            </div>
          ) : null}
        </div>

        {/* Desktop Table */}
        <div className={`hidden lg:block ${styles.tableWrap}`}>
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-white/[0.08] text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                <th className={`${styles.stickyTh} py-2.5 pr-3`}>Investor</th>
                <th className={`${styles.stickyTh} py-2.5 pr-3`}>Investment ID</th>
                <th className={`${styles.stickyTh} py-2.5 pr-3`}>Plan &amp; Terms</th>
                <th className={`${styles.stickyTh} py-2.5 pr-3 text-right`}>Capital</th>
                <th className={`${styles.stickyTh} py-2.5 pr-3 text-right`}>Credited / Daily</th>
                <th className={`${styles.stickyTh} py-2.5 pr-3 text-right`}>Scheduled / Rem.</th>
                <th className={`${styles.stickyTh} py-2.5 pr-3`}>Next Credit &amp; Maturity</th>
                <th className={`${styles.stickyTh} py-2.5 pr-3`}>Schedule Status</th>
                <th className={`${styles.stickyTh} py-2.5 text-right`}>Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05]">
              {loading && items.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-12 text-center text-slate-400">
                    Loading investment positions...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-10">
                    <EmptyState
                      compact
                      title="No Investment Positions Match Filters"
                      description="Adjust your search, plan scope, status, or date filter."
                    />
                  </td>
                </tr>
              ) : (
                items.map((inv) => {
                  const settled = Number(inv.accruedYieldNet ?? inv.interestAmount ?? 0);
                  const expected = Number(
                    inv.expectedTotalReturn && Number(inv.expectedTotalReturn) > 0
                      ? inv.expectedTotalReturn
                      : (Number(inv.principalAmount) *
                          Number(inv.totalReturnRate || inv.interestRate || 0)) /
                          100,
                  );
                  const planName = inv.plan?.name || inv.termsSnapshot?.name || 'Investment Plan';
                  const durationDays =
                    inv.termsSnapshot?.durationDays ?? inv.plan?.durationDays ?? 30;
                  const rate = Number(inv.totalReturnRate || inv.interestRate || 0);
                  const rem = computeRemainingDaysDisplay(inv);
                  const remainingScheduledAmt = Math.max(0, expected - settled);
                  const schedList = inv.dailySchedules || [];
                  const creditedCnt = schedList.filter((s) => s.status === 'SETTLED').length;
                  const pendingCnt = schedList.filter((s) => s.status === 'PENDING').length;
                  const failedCnt = schedList.filter((s) => s.status === 'FAILED').length;
                  const nextPendingSched = schedList.find(
                    (s) => s.status === 'PENDING' || s.status === 'FAILED',
                  );
                  const dailyYieldAmt = nextPendingSched
                    ? Number(nextPendingSched.scheduledAmount || 0)
                    : schedList.length > 0
                      ? expected / schedList.length
                      : 0;
                  const nextCreditIso = nextPendingSched?.scheduledDate || inv.nextYieldAt || null;
                  const eligibleForAdjust = inv.status === 'ACTIVE' || inv.status === 'MATURED';

                  return (
                    <tr key={inv.investmentUid} className="hover:bg-white/[0.02]">
                      <td className="py-2.5 pr-3">
                        <div className="font-semibold text-slate-100">{inv.user.name}</div>
                        <div className="font-mono text-[11px] text-slate-400">
                          {inv.user.publicUid}
                        </div>
                      </td>
                      <td className="py-2.5 pr-3 font-mono font-bold text-amber-300 whitespace-nowrap">
                        <div>{inv.investmentUid}</div>
                        <div className="text-[10px] font-normal text-slate-400">
                          Act: {formatIstDate(inv.startDate)}
                        </div>
                      </td>
                      <td className="py-2.5 pr-3">
                        <div className="font-semibold text-slate-200">{planName}</div>
                        <div className="font-mono text-[11px] text-slate-400">
                          {rate.toFixed(2)}% / {durationDays} cal. days · Mon–Fri
                        </div>
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono font-semibold text-slate-100 whitespace-nowrap tabular-nums">
                        {formatUsdt(inv.principalAmount)} USDT
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono whitespace-nowrap tabular-nums">
                        <div
                          className={`font-bold ${
                            settled < 0 ? 'text-rose-400' : 'text-emerald-400'
                          }`}
                        >
                          {settled >= 0 ? '+' : ''}
                          {formatUsdt(settled)} USDT
                        </div>
                        <div className="text-[10px] text-slate-400">
                          Daily: {formatUsdt(dailyYieldAmt)} USDT
                        </div>
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono whitespace-nowrap tabular-nums">
                        <div className="font-semibold text-slate-200">
                          {formatUsdt(expected)} USDT
                        </div>
                        <div className="text-[10px] text-sky-300">
                          Rem: {formatUsdt(remainingScheduledAmt)} USDT
                        </div>
                      </td>
                      <td className="py-2.5 pr-3 whitespace-nowrap">
                        <div className="font-mono text-[11px] text-amber-300">
                          {nextCreditIso ? formatIstDateTime(nextCreditIso) : 'No Pending'}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          Mat: {formatIstDate(inv.maturityDate)} ·{' '}
                          <span className={rem.toneClass}>{rem.label}</span>
                        </div>
                      </td>
                      <td className="py-2.5 pr-3 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <StatusBadge status={inv.status} />
                        </div>
                        {schedList.length > 0 ? (
                          <div className="mt-1 flex items-center gap-1 text-[10px] font-mono">
                            <span className="text-emerald-400">{creditedCnt} Credited</span>
                            <span className="opacity-30">·</span>
                            <span className="text-amber-300">{pendingCnt} Pending</span>
                            {failedCnt > 0 ? (
                              <>
                                <span className="opacity-30">·</span>
                                <span className="text-rose-400">{failedCnt} Failed</span>
                              </>
                            ) : null}
                          </div>
                        ) : null}
                      </td>
                      <td className="py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => onOpenSchedule(inv.investmentUid)}
                          >
                            <Eye className="h-3 w-3" />
                            View Schedule
                          </Button>
                          {eligibleForAdjust ? (
                            <Button
                              type="button"
                              variant="secondary"
                              size="sm"
                              onClick={() => onOpenAdjust(inv)}
                            >
                              <SlidersHorizontal className="h-3 w-3" />
                              Adjust
                            </Button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Mobile Cards */}
        <div className="lg:hidden space-y-2.5">
          {items.length === 0 ? (
            <EmptyState
              compact
              title="No Investment Positions Match Filters"
              description="Adjust your search, plan scope, status, or date filter."
            />
          ) : (
            items.map((inv) => {
              const settled = Number(inv.accruedYieldNet ?? inv.interestAmount ?? 0);
              const rem = computeRemainingDaysDisplay(inv);
              const eligibleForAdjust = inv.status === 'ACTIVE' || inv.status === 'MATURED';
              return (
                <div
                  key={inv.investmentUid}
                  className={`${styles.innerSurface} p-3.5 text-xs space-y-2`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-mono font-bold text-amber-300">{inv.investmentUid}</div>
                      <div className="font-semibold text-slate-100">
                        {inv.user.name} ({inv.user.publicUid})
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {inv.plan?.name || inv.termsSnapshot?.name || 'Investment Plan'}
                      </div>
                    </div>
                    <StatusBadge status={inv.status} />
                  </div>
                  <div className="grid grid-cols-2 gap-2 border-t border-white/[0.06] pt-2">
                    <div>
                      <span className="text-slate-400">Capital: </span>
                      <span className="font-mono font-bold text-slate-100">
                        {formatUsdt(inv.principalAmount)} USDT
                      </span>
                    </div>
                    <div className="text-right">
                      <span className="text-slate-400">Settled: </span>
                      <span
                        className={`font-mono font-bold ${
                          settled < 0 ? 'text-rose-400' : 'text-emerald-400'
                        }`}
                      >
                        {settled >= 0 ? '+' : ''}
                        {formatUsdt(settled)} USDT
                      </span>
                    </div>
                    <div className={rem.toneClass}>{rem.label}</div>
                    <div className="text-right flex justify-end gap-1.5">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => onOpenSchedule(inv.investmentUid)}
                      >
                        View Schedule
                      </Button>
                      {eligibleForAdjust ? (
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => onOpenAdjust(inv)}
                        >
                          Adjust
                        </Button>
                      ) : null}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="mt-4">
          <PaginationBar
            page={page}
            totalPages={totalPages}
            totalRecords={totalRecords}
            limit={limit}
            onPageChange={onPageChange}
            onLimitChange={onLimitChange}
            loading={loading}
            itemLabel="investments"
          />
        </div>
      </div>
    </div>
  );
}
