'use client';

import * as React from 'react';
import { ChevronDown, ChevronUp, FileText, Filter, RotateCcw, Search } from 'lucide-react';
import { EmptyState, formatUsdt, StatusBadge } from '@navrix/ui';
import { PaginationBar, PdfExportButton } from '../../../../components/TableControls';
import {
  computeInvestmentProgress,
  extractScheduleMeta,
  formatIstDate,
  formatIstDateTime,
  formatPlanDisplayName,
} from './InvestmentPositionsGrid';
import styles from '../investments.module.css';

export function AllInvestmentsTable({
  investments = [],
  pagination,
  loading,
  filters,
  queryParams,
  onUpdateFilter,
  onResetFilters,
  onSelectInvestment,
}) {
  const [mobileFiltersOpen, setMobileFiltersOpen] = React.useState(false);
  const [expandedMobileIds, setExpandedMobileIds] = React.useState(() => new Set());

  const toggleMobileExpand = (uid) => {
    setExpandedMobileIds((prev) => {
      const next = new Set(prev);
      if (next.has(uid)) next.delete(uid);
      else next.add(uid);
      return next;
    });
  };

  return (
    <section className={styles.panel}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 text-base font-bold text-slate-100">
            <FileText className="h-4 w-4 text-amber-400" />
            <span>All Investments</span>
          </h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Complete list of your active, matured, completed, and cancelled investment positions.
          </p>
        </div>
        <span className="font-mono text-xs font-bold text-amber-400">
          {pagination.totalRecords} Position{pagination.totalRecords === 1 ? '' : 's'}
        </span>
      </div>

      {/* Controls */}
      <div className="mb-4 space-y-2.5">
        <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
          <div className="relative flex-1 min-w-0">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              value={filters.search}
              onChange={(e) => onUpdateFilter('search', e.target.value)}
              placeholder="Search by investment ID or plan name..."
              aria-label="Search investments"
              className="w-full rounded-xl border border-white/[0.08] bg-[#07080b] py-2 pl-8 pr-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-amber-400/75 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={filters.status}
              onChange={(e) => onUpdateFilter('status', e.target.value)}
              aria-label="Filter by investment status"
              className="rounded-xl border border-white/[0.08] bg-[#07080b] px-2.5 py-2 text-xs text-slate-200 focus:border-amber-400/75 focus:outline-none"
            >
              <option value="">All Statuses</option>
              <option value="ACTIVE">Active</option>
              <option value="MATURED">Pending Maturity</option>
              <option value="COMPLETED">Completed</option>
              <option value="CANCELLED">Cancelled</option>
            </select>

            <select
              value={filters.sort}
              onChange={(e) => onUpdateFilter('sort', e.target.value)}
              aria-label="Sort investments"
              className="rounded-xl border border-white/[0.08] bg-[#07080b] px-2.5 py-2 text-xs text-slate-200 focus:border-amber-400/75 focus:outline-none"
            >
              <option value="createdAt:desc">Newest First</option>
              <option value="createdAt:asc">Oldest First</option>
              <option value="principalAmount:desc">Highest Invested</option>
              <option value="maturityDate:asc">Soonest Maturity</option>
            </select>

            <button
              type="button"
              onClick={() => setMobileFiltersOpen((prev) => !prev)}
              className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-2 text-xs font-medium cursor-pointer ${
                filters.dateFrom || filters.dateTo
                  ? 'border-amber-400/50 bg-amber-500/10 text-amber-300'
                  : 'border-white/[0.08] bg-[#07080b] text-slate-300 hover:border-white/20'
              }`}
            >
              <Filter className="h-3.5 w-3.5" />
              <span>Date Range</span>
            </button>

            <button
              type="button"
              onClick={onResetFilters}
              className="inline-flex items-center gap-1 rounded-xl border border-white/[0.08] bg-white/[0.03] px-2.5 py-2 text-xs font-medium text-slate-300 hover:border-white/20 hover:text-slate-100 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset</span>
            </button>

            <PdfExportButton
              endpoint="/investments"
              queryParams={queryParams}
              mode="portal"
              filenameBase="navrix-my-investments"
              label="Download PDF"
            />
          </div>
        </div>

        {mobileFiltersOpen ? (
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-white/[0.07] bg-[#07080b] p-2.5 text-xs">
            <span className="text-slate-400 font-medium">Start Date Range:</span>
            <input
              type="date"
              aria-label="Investment start from date"
              value={filters.dateFrom}
              onChange={(e) => onUpdateFilter('dateFrom', e.target.value)}
              className="rounded-lg border border-white/[0.1] bg-[#0e1118] px-2.5 py-1 text-xs text-slate-200 focus:border-amber-400 focus:outline-none"
            />
            <span className="text-slate-500">to</span>
            <input
              type="date"
              aria-label="Investment start to date"
              value={filters.dateTo}
              onChange={(e) => onUpdateFilter('dateTo', e.target.value)}
              className="rounded-lg border border-white/[0.1] bg-[#0e1118] px-2.5 py-1 text-xs text-slate-200 focus:border-amber-400 focus:outline-none"
            />
          </div>
        ) : null}
      </div>

      {investments.length === 0 ? (
        <EmptyState
          title="No Investments Match Filter"
          description="Try clearing search filters or visit Investment Plans to launch a new position."
        />
      ) : (
        <>
          {/* Desktop 8-Column Table */}
          <div className="hidden lg:block overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-white/[0.08] text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  <th className="py-2.5 pr-3">Investment ID</th>
                  <th className="py-2.5 pr-3">Investment Plan</th>
                  <th className="py-2.5 pr-3 text-right">Invested Capital</th>
                  <th className="py-2.5 pr-3 text-right">Settled / Expected</th>
                  <th className="py-2.5 pr-3">Start &amp; Maturity</th>
                  <th className="py-2.5 pr-3 w-36">Progress</th>
                  <th className="py-2.5 pr-3">Status</th>
                  <th className="py-2.5 text-right">Details</th>
                </tr>
              </thead>
              <tbody>
                {investments.map((inv) => {
                  const { pct, daysLeft, elapsedDays, durationDays } =
                    computeInvestmentProgress(inv);
                  const planName = inv.plan?.name || inv.termsSnapshot?.name || 'Investment Plan';
                  const returnRate = Number(inv.totalReturnRate || inv.interestRate || 0);
                  const settled = Number(inv.accruedYieldNet ?? inv.interestAmount ?? 0);
                  const expected = Number(
                    inv.expectedTotalReturn && Number(inv.expectedTotalReturn) > 0
                      ? inv.expectedTotalReturn
                      : (Number(inv.principalAmount || 0) * returnRate) / 100,
                  );
                  const remainingAmt = Math.max(0, expected - settled);
                  const schedMeta = extractScheduleMeta(inv, expected);

                  return (
                    <tr
                      key={inv.investmentUid}
                      onClick={() => onSelectInvestment(inv)}
                      className="cursor-pointer border-b border-white/[0.05] last:border-none transition-colors hover:bg-white/[0.025]"
                    >
                      <td className="py-3 pr-3 font-mono font-bold text-amber-300 whitespace-nowrap">
                        <div>{inv.investmentUid}</div>
                        <div className="text-[10px] font-normal text-slate-400">
                          Act: {formatIstDate(inv.startDate)}
                        </div>
                      </td>
                      <td className="py-3 pr-3">
                        <div className="font-semibold text-slate-100">
                          {formatPlanDisplayName(planName, durationDays)}
                        </div>
                        <div className="font-mono text-[11px] text-slate-400">
                          {returnRate.toFixed(2)}% · Daily {formatUsdt(schedMeta.dailyYield)} USDT
                        </div>
                      </td>
                      <td className="py-3 pr-3 text-right font-mono font-bold text-slate-100 whitespace-nowrap tabular-nums">
                        {formatUsdt(inv.principalAmount)} USDT
                      </td>
                      <td className="py-3 pr-3 text-right font-mono whitespace-nowrap tabular-nums">
                        <div
                          className={`font-bold ${
                            settled < 0 ? 'text-rose-400' : 'text-emerald-400'
                          }`}
                        >
                          {settled >= 0 ? '+' : ''}
                          {formatUsdt(settled)} USDT
                        </div>
                        <div className="text-[11px] text-slate-400">
                          Target: {formatUsdt(expected)} · Rem: {formatUsdt(remainingAmt)}
                        </div>
                      </td>
                      <td className="py-3 pr-3 whitespace-nowrap">
                        <div className="text-[11px] font-mono text-amber-300">
                          {schedMeta.nextCreditAt
                            ? formatIstDateTime(schedMeta.nextCreditAt)
                            : 'Completed'}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          Mat: {formatIstDate(inv.maturityDate)} ({daysLeft}d left)
                        </div>
                      </td>
                      <td className="py-3 pr-3">
                        <div className="flex justify-between text-[10px] font-mono text-slate-300 mb-1">
                          <span>{pct}%</span>
                          <span className="text-slate-500">
                            {elapsedDays}/{durationDays}d
                          </span>
                        </div>
                        <div className={styles.progressTrack}>
                          <div className={styles.progressFill} style={{ width: `${pct}%` }} />
                        </div>
                      </td>
                      <td className="py-3 pr-3">
                        <StatusBadge status={inv.status} />
                        {schedMeta.total > 0 ? (
                          <div className="mt-1 text-[10px] font-mono text-slate-400 whitespace-nowrap">
                            {schedMeta.credited} Credited · {schedMeta.pending} Pending
                            {schedMeta.failed > 0 ? ` · ${schedMeta.failed} Failed` : ''}
                          </div>
                        ) : null}
                      </td>
                      <td className="py-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectInvestment(inv);
                          }}
                          className="text-xs font-semibold text-amber-400 hover:text-amber-300 cursor-pointer"
                        >
                          View Schedule →
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile & Tablet Expandable Cards */}
          <div className="space-y-2.5 lg:hidden">
            {investments.map((inv) => {
              const { pct, daysLeft, elapsedDays, durationDays } = computeInvestmentProgress(inv);
              const isOpen = expandedMobileIds.has(inv.investmentUid);
              const planName = inv.plan?.name || inv.termsSnapshot?.name || 'Investment Plan';
              const settled = Number(inv.accruedYieldNet ?? inv.interestAmount ?? 0);
              const expected = Number(
                inv.expectedTotalReturn && Number(inv.expectedTotalReturn) > 0
                  ? inv.expectedTotalReturn
                  : (Number(inv.principalAmount || 0) *
                      Number(inv.totalReturnRate || inv.interestRate || 0)) /
                      100,
              );

              return (
                <div
                  key={inv.investmentUid}
                  className="rounded-xl border border-white/[0.08] bg-[#07080b] p-3.5 text-xs"
                >
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => toggleMobileExpand(inv.investmentUid)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        toggleMobileExpand(inv.investmentUid);
                      }
                    }}
                    className="flex items-start justify-between gap-2 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-amber-300">
                          {inv.investmentUid}
                        </span>
                        <StatusBadge status={inv.status} />
                      </div>
                      <div className="mt-1 font-semibold text-slate-100 truncate">
                        {formatPlanDisplayName(planName, durationDays)}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-mono font-bold text-slate-100">
                        {formatUsdt(inv.principalAmount)} USDT
                      </div>
                      <div className="flex items-center justify-end gap-1 text-[11px] text-slate-400 mt-0.5">
                        <span>{isOpen ? 'Hide' : 'Details'}</span>
                        {isOpen ? (
                          <ChevronUp className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5" />
                        )}
                      </div>
                    </div>
                  </div>

                  {isOpen ? (
                    <div className="mt-3 pt-3 border-t border-white/[0.07] space-y-2.5">
                      <div className="grid grid-cols-2 gap-2 text-[11px]">
                        <div>
                          <span className="text-slate-400">Settled: </span>
                          <strong
                            className={`font-mono ${settled < 0 ? 'text-rose-400' : 'text-emerald-400'}`}
                          >
                            {settled >= 0 ? '+' : ''}
                            {formatUsdt(settled)} USDT
                          </strong>
                        </div>
                        <div>
                          <span className="text-slate-400">Target: </span>
                          <strong className="font-mono text-slate-200">
                            {formatUsdt(expected)} USDT
                          </strong>
                        </div>
                        <div>
                          <span className="text-slate-400">Start: </span>
                          <span className="text-slate-200">
                            {new Date(inv.startDate).toLocaleDateString()}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-400">Maturity: </span>
                          <span className="text-slate-200">
                            {new Date(inv.maturityDate).toLocaleDateString()} ({daysLeft}d)
                          </span>
                        </div>
                      </div>

                      <div>
                        <div className="flex justify-between text-[10px] font-mono text-slate-400 mb-1">
                          <span>Progress: {pct}%</span>
                          <span>
                            {elapsedDays}/{durationDays}d
                          </span>
                        </div>
                        <div className={styles.progressTrack}>
                          <div className={styles.progressFill} style={{ width: `${pct}%` }} />
                        </div>
                      </div>

                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={() => onSelectInvestment(inv)}
                          className="rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-bold text-slate-950"
                        >
                          View Schedule →
                        </button>
                      </div>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        </>
      )}

      {pagination.totalRecords > 0 ? (
        <div className="mt-4 pt-2 border-t border-white/[0.06]">
          <PaginationBar
            page={pagination.page}
            totalPages={pagination.totalPages}
            totalRecords={pagination.totalRecords}
            limit={filters.limit}
            pageSizeOptions={[10, 25, 50]}
            onPageChange={(nextPage) => onUpdateFilter('page', nextPage)}
            onLimitChange={(nextLim) => onUpdateFilter('limit', nextLim)}
            loading={loading}
            itemLabel="investments"
          />
        </div>
      ) : null}
    </section>
  );
}
