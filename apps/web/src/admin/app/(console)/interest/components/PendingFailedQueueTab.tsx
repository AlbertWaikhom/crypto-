'use client';

import * as React from 'react';
import Link from 'next/link';
import { AlertCircle, Eye, RotateCw, ScrollText, Search, X } from 'lucide-react';
import { Button, EmptyState, StatusBadge, formatUsdt } from '@navrix/ui';
import { PaginationBar } from '../../../../../components/TableControls';
import type { PendingFailedScheduleRow } from '../types';
import styles from '../interest.module.css';

interface PendingFailedQueueTabProps {
  items: PendingFailedScheduleRow[];
  totalRecords: number;
  page: number;
  totalPages: number;
  limit: number;
  loading: boolean;
  statusFilter: string;
  searchQuery: string;
  retryingId: string | null;
  onStatusChange: (s: string) => void;
  onSearchChange: (q: string) => void;
  onPageChange: (p: number) => void;
  onLimitChange: (l: number) => void;
  onRetryJob: (id: string) => void;
  onOpenSchedule: (uid: string) => void;
}

export function PendingFailedQueueTab({
  items,
  totalRecords,
  page,
  totalPages,
  limit,
  loading,
  statusFilter,
  searchQuery,
  retryingId,
  onStatusChange,
  onSearchChange,
  onPageChange,
  onLimitChange,
  onRetryJob,
  onOpenSchedule,
}: PendingFailedQueueTabProps) {
  const [errorRow, setErrorRow] = React.useState<PendingFailedScheduleRow | null>(null);

  return (
    <div className={styles.panel}>
      <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className={`${styles.innerSurface} relative flex flex-1 items-center min-w-0`}>
          <Search className="pointer-events-none ml-3 h-3.5 w-3.5 text-slate-500" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search INV-ID, Investor name, or email..."
            className="w-full bg-transparent px-2.5 py-2 text-xs text-slate-100 placeholder:text-slate-500 outline-none"
          />
        </div>

        <select
          value={statusFilter}
          onChange={(e) => onStatusChange(e.target.value)}
          aria-label="Filter queue status"
          className={`${styles.innerSurface} px-3 py-2 text-xs text-slate-200 outline-none`}
        >
          <option value="">All Due &amp; Failed</option>
          <option value="FAILED">Failed Only</option>
          <option value="DUE">Due Now</option>
          <option value="PENDING">All Pending</option>
        </select>
      </div>

      <div className={`hidden lg:block ${styles.tableWrap}`}>
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-white/[0.08] text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              <th className={`${styles.stickyTh} py-2.5 pr-3`}>Job / Period</th>
              <th className={`${styles.stickyTh} py-2.5 pr-3`}>Investor</th>
              <th className={`${styles.stickyTh} py-2.5 pr-3`}>Investment ID</th>
              <th className={`${styles.stickyTh} py-2.5 pr-3 text-right`}>Scheduled Amt</th>
              <th className={`${styles.stickyTh} py-2.5 pr-3`}>Scheduled Date</th>
              <th className={`${styles.stickyTh} py-2.5 pr-3`}>Retries / Updated</th>
              <th className={`${styles.stickyTh} py-2.5 pr-3`}>Status</th>
              <th className={`${styles.stickyTh} py-2.5 text-right`}>Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.05]">
            {loading && items.length === 0 ? (
              <tr>
                <td colSpan={8} className="py-12 text-center text-slate-400">
                  Loading pending and failed jobs...
                </td>
              </tr>
            ) : items.length === 0 ? (
              <tr>
                <td colSpan={8} className="py-10">
                  <EmptyState
                    compact
                    title="Queue Clear — Zero Failed or Overdue Yield Jobs"
                    description="All eligible automated yield schedules have settled cleanly."
                  />
                </td>
              </tr>
            ) : (
              items.map((job) => (
                <tr key={job.id} className="hover:bg-white/[0.02]">
                  <td className="py-2.5 pr-3">
                    <div className="font-mono font-bold text-slate-200">Day {job.dayNumber}</div>
                    <div className="font-mono text-[10px] text-slate-400">{job.periodKey}</div>
                  </td>
                  <td className="py-2.5 pr-3">
                    <div className="font-semibold text-slate-100">{job.investment.user.name}</div>
                    <div className="font-mono text-[11px] text-slate-400">
                      {job.investment.user.publicUid}
                    </div>
                  </td>
                  <td className="py-2.5 pr-3 font-mono font-bold text-amber-300">
                    {job.investment.investmentUid}
                  </td>
                  <td className="py-2.5 pr-3 text-right font-mono font-bold text-emerald-400 whitespace-nowrap">
                    +{formatUsdt(job.scheduledAmount)} USDT
                  </td>
                  <td className="py-2.5 pr-3 font-mono text-slate-300 whitespace-nowrap">
                    {new Date(job.scheduledDate).toLocaleString()}
                  </td>
                  <td className="py-2.5 pr-3">
                    <div className="font-mono text-slate-200">{job.attempts} attempt(s)</div>
                    <div className="text-[10px] text-slate-400">
                      {job.updatedAt ? new Date(job.updatedAt).toLocaleString() : '—'}
                    </div>
                  </td>
                  <td className="py-2.5 pr-3">
                    <StatusBadge status={job.status} />
                  </td>
                  <td className="py-2.5 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-1.5">
                      {job.errorMessage ? (
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => setErrorRow(job)}
                        >
                          <AlertCircle className="h-3 w-3 text-rose-400" />
                          Error
                        </Button>
                      ) : null}
                      <Button
                        type="button"
                        variant="gold"
                        size="sm"
                        isLoading={retryingId === job.id}
                        onClick={() => onRetryJob(job.id)}
                      >
                        <RotateCw className="h-3 w-3" />
                        Retry
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => onOpenSchedule(job.investment.investmentUid)}
                      >
                        <Eye className="h-3 w-3" />
                        Schedule
                      </Button>
                      <Link
                        href={`/admin/audit-logs?q=${encodeURIComponent(job.investment.investmentUid)}`}
                        className="inline-flex items-center gap-1 rounded-lg border border-white/10 px-2 py-1.5 text-[11px] font-semibold text-slate-300 hover:border-amber-400/40"
                      >
                        <ScrollText className="h-3 w-3" />
                      </Link>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Mobile Cards */}
      <div className="lg:hidden space-y-2.5">
        {items.length === 0 ? (
          <EmptyState
            compact
            title="Queue Clear"
            description="Zero failed or overdue yield jobs."
          />
        ) : (
          items.map((job) => (
            <div key={job.id} className={`${styles.innerSurface} p-3 text-xs space-y-2`}>
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono font-bold text-amber-300">
                  {job.investment.investmentUid} · Day {job.dayNumber}
                </span>
                <StatusBadge status={job.status} />
              </div>
              <div className="flex justify-between">
                <span className="text-slate-200">{job.investment.user.name}</span>
                <span className="font-mono font-bold text-emerald-400">
                  +{formatUsdt(job.scheduledAmount)} USDT
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5 pt-1">
                <Button
                  type="button"
                  variant="gold"
                  size="sm"
                  isLoading={retryingId === job.id}
                  onClick={() => onRetryJob(job.id)}
                >
                  Retry Job
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => onOpenSchedule(job.investment.investmentUid)}
                >
                  Schedule
                </Button>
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
          itemLabel="jobs"
        />
      </div>

      {errorRow ? (
        <div
          className={styles.modalBackdrop}
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setErrorRow(null);
          }}
        >
          <div className={styles.modalCard}>
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <h3 className="text-sm font-bold text-rose-300">
                Failure Details · {errorRow.investment.investmentUid}
              </h3>
              <button
                type="button"
                onClick={() => setErrorRow(null)}
                className="rounded-lg p-1 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-3 space-y-2 text-xs">
              <div className="text-slate-400">
                Period: <span className="font-mono text-slate-200">{errorRow.periodKey}</span> ·
                Attempts: <strong className="text-slate-100">{errorRow.attempts}</strong>
              </div>
              <pre className="whitespace-pre-wrap rounded-xl border border-rose-500/30 bg-[#07080b] p-3 font-mono text-[11px] text-rose-200">
                {errorRow.errorMessage}
              </pre>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
