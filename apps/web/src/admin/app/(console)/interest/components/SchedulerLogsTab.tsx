'use client';

import * as React from 'react';
import { ChevronDown, ChevronRight, RotateCcw, Search } from 'lucide-react';
import { EmptyState, StatusBadge, formatUsdt } from '@navrix/ui';
import { PaginationBar, PdfExportButton } from '../../../../../components/TableControls';
import type { SchedulerRunRow } from '../types';
import styles from '../interest.module.css';

interface SchedulerLogsTabProps {
  items: SchedulerRunRow[];
  totalRecords: number;
  page: number;
  totalPages: number;
  limit: number;
  loading: boolean;
  filters: {
    q: string;
    status: string;
    triggerType: string;
    dateFrom: string;
    dateTo: string;
  };
  pdfQueryParams: Record<string, string | number | boolean | null | undefined>;
  onFilterChange: (key: string, val: string) => void;
  onResetFilters: () => void;
  onPageChange: (p: number) => void;
  onLimitChange: (l: number) => void;
}

export function SchedulerLogsTab({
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
}: SchedulerLogsTabProps) {
  const [expandedRunId, setExpandedRunId] = React.useState<string | null>(null);

  return (
    <div className={styles.panel}>
      <div className="mb-3 flex flex-col gap-2 lg:flex-row lg:items-center">
        <div className={`${styles.innerSurface} relative flex flex-1 items-center min-w-0`}>
          <Search className="pointer-events-none ml-3 h-3.5 w-3.5 text-slate-500" />
          <input
            type="text"
            value={filters.q}
            onChange={(e) => onFilterChange('q', e.target.value)}
            placeholder="Search YRUN-UID or Trigger Type..."
            className="w-full bg-transparent px-2.5 py-2 text-xs text-slate-100 placeholder:text-slate-500 outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={filters.triggerType}
            onChange={(e) => onFilterChange('triggerType', e.target.value)}
            aria-label="Filter by trigger type"
            className={`${styles.innerSurface} px-3 py-2 text-xs text-slate-200 outline-none`}
          >
            <option value="">All Triggers</option>
            <option value="CRON_DAILY">Automatic (Cron)</option>
            <option value="MANUAL_ADMIN_RUN">Manual (Admin)</option>
            <option value="STARTUP_RECOVERY">Startup Recovery</option>
          </select>

          <select
            value={filters.status}
            onChange={(e) => onFilterChange('status', e.target.value)}
            aria-label="Filter by log status"
            className={`${styles.innerSurface} px-3 py-2 text-xs text-slate-200 outline-none`}
          >
            <option value="">All Statuses</option>
            <option value="COMPLETED">COMPLETED</option>
            <option value="PARTIAL_FAILED">PARTIAL_FAILED</option>
            <option value="FAILED">FAILED</option>
            <option value="RUNNING">RUNNING</option>
          </select>

          <input
            type="date"
            value={filters.dateFrom}
            onChange={(e) => onFilterChange('dateFrom', e.target.value)}
            aria-label="Logs from date"
            className={`${styles.innerSurface} px-2.5 py-1.5 text-xs text-slate-200 outline-none`}
          />
          <input
            type="date"
            value={filters.dateTo}
            onChange={(e) => onFilterChange('dateTo', e.target.value)}
            aria-label="Logs to date"
            className={`${styles.innerSurface} px-2.5 py-1.5 text-xs text-slate-200 outline-none`}
          />

          <button
            type="button"
            onClick={onResetFilters}
            className={`${styles.innerSurface} inline-flex items-center gap-1 px-3 py-2 text-xs text-slate-300 hover:text-white cursor-pointer`}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset
          </button>

          <PdfExportButton
            endpoint="/admin/yield/scheduler-logs"
            mode="admin"
            queryParams={pdfQueryParams}
            filenameBase="navrix-scheduler-logs"
            label="Download PDF"
          />
        </div>
      </div>

      <div className={`hidden lg:block ${styles.tableWrap}`}>
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-white/[0.08] text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              <th className={`${styles.stickyTh} py-2.5 pr-3`}>Execution ID</th>
              <th className={`${styles.stickyTh} py-2.5 pr-3`}>Job &amp; Trigger</th>
              <th className={`${styles.stickyTh} py-2.5 pr-3`}>Started / Duration</th>
              <th className={`${styles.stickyTh} py-2.5 pr-3 text-right`}>Processed</th>
              <th className={`${styles.stickyTh} py-2.5 pr-3 text-right`}>OK / Fail / Skip</th>
              <th className={`${styles.stickyTh} py-2.5 pr-3 text-right`}>Credited</th>
              <th className={`${styles.stickyTh} py-2.5 pr-3`}>Triggered By</th>
              <th className={`${styles.stickyTh} py-2.5 text-right`}>Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.05]">
            {loading && items.length === 0 ? (
              <tr>
                <td colSpan={8} className="py-12 text-center text-slate-400">
                  Loading scheduler logs...
                </td>
              </tr>
            ) : items.length === 0 ? (
              <tr>
                <td colSpan={8} className="py-10">
                  <EmptyState
                    compact
                    title="No Scheduler Execution Logs Yet"
                    description="Automatic daily sweeps and manual runs appear here once executed."
                  />
                </td>
              </tr>
            ) : (
              items.map((run) => {
                const isOpen = expandedRunId === run.id;
                const skipped =
                  run.skippedCount ??
                  Math.max(0, run.processedCount - run.settledCount - run.failedCount);
                return (
                  <React.Fragment key={run.id}>
                    <tr
                      onClick={() => setExpandedRunId(isOpen ? null : run.id)}
                      className="cursor-pointer hover:bg-white/[0.025]"
                    >
                      <td className="py-2.5 pr-3 font-mono font-bold text-amber-300 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1.5">
                          {isOpen ? (
                            <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
                          )}
                          {run.runUid}
                        </span>
                      </td>
                      <td className="py-2.5 pr-3">
                        <div className="font-semibold text-slate-200">{run.triggerType}</div>
                        <div className="text-[10px] text-slate-400">
                          {run.executionMode ||
                            (run.triggerType === 'MANUAL_ADMIN_RUN' ? 'Manual' : 'Automatic')}
                        </div>
                      </td>
                      <td className="py-2.5 pr-3 whitespace-nowrap">
                        <div className="font-mono text-slate-200">
                          {new Date(run.startedAt).toLocaleString()}
                        </div>
                        <div className="font-mono text-[10px] text-slate-400">
                          {run.durationMs !== null && run.durationMs !== undefined
                            ? `${run.durationMs} ms`
                            : 'Running'}
                        </div>
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono font-semibold text-slate-200">
                        {run.processedCount}
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono whitespace-nowrap">
                        <span className="text-emerald-400 font-bold">{run.settledCount}</span> /{' '}
                        <span
                          className={
                            run.failedCount > 0 ? 'text-rose-400 font-bold' : 'text-slate-400'
                          }
                        >
                          {run.failedCount}
                        </span>{' '}
                        / <span className="text-slate-400">{skipped}</span>
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono font-bold text-emerald-400 whitespace-nowrap">
                        +{formatUsdt(run.totalYieldDistributed)} USDT
                      </td>
                      <td className="py-2.5 pr-3 text-slate-300">
                        {run.triggeredByName || 'System Scheduler'}
                      </td>
                      <td className="py-2.5 text-right">
                        <StatusBadge status={run.status} />
                      </td>
                    </tr>
                    {isOpen ? (
                      <tr className="bg-[#07080b]">
                        <td colSpan={8} className="px-4 py-3 text-xs">
                          <div className="flex flex-wrap gap-4 text-slate-400 mb-1.5">
                            <span>
                              Completed:{' '}
                              <strong className="text-slate-200">
                                {run.completedAt
                                  ? new Date(run.completedAt).toLocaleString()
                                  : 'In Progress'}
                              </strong>
                            </span>
                            <span>
                              Matured Transitioned:{' '}
                              <strong className="text-amber-300">{run.maturedCount}</strong>
                            </span>
                          </div>
                          <div className="font-mono text-[11px] text-slate-300">
                            {run.errorSummary
                              ? run.errorSummary
                              : 'Clean execution — zero errors recorded.'}
                          </div>
                        </td>
                      </tr>
                    ) : null}
                  </React.Fragment>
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
            title="No Scheduler Execution Logs Yet"
            description="Automated and manual scheduler runs appear here."
          />
        ) : (
          items.map((run) => (
            <div key={run.id} className={`${styles.innerSurface} p-3 text-xs space-y-1.5`}>
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono font-bold text-amber-300">{run.runUid}</span>
                <StatusBadge status={run.status} />
              </div>
              <div className="flex justify-between">
                <span className="text-slate-200">{run.triggerType}</span>
                <span className="font-mono font-bold text-emerald-400">
                  +{formatUsdt(run.totalYieldDistributed)} USDT
                </span>
              </div>
              <div className="text-[11px] text-slate-400 flex justify-between">
                <span>
                  OK: {run.settledCount} · Fail: {run.failedCount}
                </span>
                <span>{new Date(run.startedAt).toLocaleString()}</span>
              </div>
            </div>
          ))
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
          itemLabel="runs"
        />
      </div>
    </div>
  );
}
