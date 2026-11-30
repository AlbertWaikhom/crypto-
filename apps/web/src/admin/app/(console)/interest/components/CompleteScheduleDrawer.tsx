'use client';

import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, Filter, X } from 'lucide-react';
import { Button, StatusBadge, formatUsdt } from '@navrix/ui';
import { adminApi } from '../../../../lib/api';
import { useAdminStore } from '../../../../store/admin-store';
import { buildQueryString } from '../../../../../components/TableControls';
import {
  formatIstDate,
  formatIstDateTime,
  formatYieldEntryLabel,
  type CompleteScheduleDetailResponse,
  type CompleteScheduleTimelineRow,
} from '../types';
import styles from '../interest.module.css';

interface CompleteScheduleDrawerProps {
  investmentUid: string | null;
  onClose: () => void;
}

const STATUS_BADGE_MAP: Record<
  CompleteScheduleTimelineRow['status'],
  { label: string; cls: string }
> = {
  CREDITED: { label: 'Credited', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35' },
  SCHEDULED: { label: 'Pending', cls: 'bg-sky-500/15 text-sky-300 border-sky-500/35' },
  DUE: { label: 'Pending', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/35' },
  PENDING: { label: 'Pending', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/35' },
  FAILED: { label: 'Failed', cls: 'bg-rose-500/15 text-rose-300 border-rose-500/35' },
  SKIPPED_WEEKEND: {
    label: 'Weekend – No Credit',
    cls: 'bg-slate-700/40 text-slate-400 border-slate-600/40',
  },
  ADJUSTED: { label: 'Adjusted', cls: 'bg-purple-500/15 text-purple-300 border-purple-500/35' },
  CANCELLED: { label: 'Cancelled', cls: 'bg-slate-600/30 text-slate-300 border-slate-500/30' },
};

async function downloadAdminSchedulePdf(uid: string, params: Record<string, string | undefined>) {
  let token = useAdminStore.getState().accessToken;
  const qs = buildQueryString({ ...params, export: 'pdf' });
  const url = `/api/v1/admin/investments/${encodeURIComponent(uid)}/schedule${qs}`;
  const exec = (tok: string | null) =>
    fetch(url, {
      method: 'GET',
      credentials: 'include',
      headers: tok ? { Authorization: `Bearer ${tok}` } : {},
    });
  let res = await exec(token);
  if (res.status === 401) {
    const r = await fetch('/api/v1/auth/refresh', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    if (r.ok) {
      const json = await r.json();
      if (json?.success && json?.data?.accessToken) {
        useAdminStore.getState().setAdminSession(json.data.accessToken, json.data.user);
        token = json.data.accessToken;
        res = await exec(token);
      }
    }
  }
  if (!res.ok) throw new Error('Unable to download schedule PDF.');
  const blob = await res.blob();
  const objUrl = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objUrl;
  a.download = `navrix-schedule-${uid}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.URL.revokeObjectURL(objUrl);
}

export function CompleteScheduleDrawer({ investmentUid, onClose }: CompleteScheduleDrawerProps) {
  const [statusFilter, setStatusFilter] = React.useState('ALL');
  const [dateFrom, setDateFrom] = React.useState('');
  const [dateTo, setDateTo] = React.useState('');
  const [downloadingPdf, setDownloadingPdf] = React.useState(false);

  React.useEffect(() => {
    setStatusFilter('ALL');
    setDateFrom('');
    setDateTo('');
  }, [investmentUid]);

  React.useEffect(() => {
    if (!investmentUid) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [investmentUid, onClose]);

  const queryString = buildQueryString({
    status: statusFilter !== 'ALL' ? statusFilter : undefined,
    dateFrom: dateFrom || undefined,
    dateTo: dateTo || undefined,
  });

  const { data, isLoading, error } = useQuery({
    queryKey: ['admin-investment-complete-schedule', investmentUid, statusFilter, dateFrom, dateTo],
    queryFn: () =>
      adminApi<CompleteScheduleDetailResponse>(
        `/admin/investments/${encodeURIComponent(investmentUid!)}/schedule${queryString}`,
      ),
    enabled: Boolean(investmentUid),
  });

  if (!investmentUid) return null;

  const ov = data?.overview;
  const rows = data?.completeSchedule ?? [];

  const handleDownloadPdf = async () => {
    setDownloadingPdf(true);
    try {
      await downloadAdminSchedulePdf(investmentUid, {
        status: statusFilter !== 'ALL' ? statusFilter : undefined,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
      });
    } finally {
      setDownloadingPdf(false);
    }
  };

  return (
    <div
      className={styles.drawerBackdrop}
      role="dialog"
      aria-modal="true"
      aria-label={`Complete schedule for ${investmentUid}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={styles.drawerPanel}>
        {/* Sticky Drawer Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-[#0e1118] px-5 py-3.5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-sm font-extrabold text-amber-300">
                {investmentUid}
              </span>
              {data?.status ? <StatusBadge status={data.status} /> : null}
              {ov?.yieldSchedule === 'WEEKDAYS_ONLY' ? (
                <span className="rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[10px] font-semibold text-slate-300">
                  Mon–Fri Schedule
                </span>
              ) : ov ? (
                <span className="rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[10px] font-semibold text-slate-300">
                  Every Day Schedule
                </span>
              ) : null}
            </div>
            <p className="mt-0.5 text-xs text-slate-400 truncate">
              {data?.user
                ? `${data.user.name} (${data.user.publicUid}) · ${data.user.email}`
                : 'Loading investor...'}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              isLoading={downloadingPdf}
              onClick={handleDownloadPdf}
            >
              <Download className="h-3.5 w-3.5" />
              Schedule PDF
            </Button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close schedule drawer"
              className="rounded-lg border border-white/10 p-1.5 text-slate-300 hover:bg-white/[0.06] hover:text-white cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {isLoading ? (
            <div className="py-16 text-center text-xs text-slate-400">
              Loading complete investment schedule...
            </div>
          ) : error || !data || !ov ? (
            <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-4 text-xs text-rose-300">
              Unable to load investment schedule.
            </div>
          ) : (
            <>
              {/* Overview Metrics Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 text-xs">
                <div className={`${styles.innerSurface} p-3`}>
                  <div className="text-slate-400">Contract Plan</div>
                  <div className="mt-1 font-semibold text-slate-100 truncate">{ov.planName}</div>
                  <div className="text-[11px] text-amber-300 font-mono">
                    {Number(ov.totalReturnRate).toFixed(2)}% / {ov.durationDays} cal. days
                  </div>
                  <div className="text-[11px] text-slate-400 font-mono">
                    Est. Daily: {formatUsdt(ov.dailyYieldAmount || 0)} USDT
                  </div>
                </div>
                <div className={`${styles.innerSurface} p-3`}>
                  <div className="text-slate-400">Invested Capital</div>
                  <div className="mt-1 font-mono font-bold text-slate-100">
                    {formatUsdt(ov.principalAmount)} USDT
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Activated: {formatIstDate(ov.startDate)}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Maturity: {formatIstDate(ov.maturityDate)}
                  </div>
                </div>
                <div className={`${styles.innerSurface} p-3`}>
                  <div className="text-slate-400">Total Credited Return</div>
                  <div className="mt-1 font-mono font-bold text-emerald-400">
                    +{formatUsdt(ov.actualSettledEarnings)} USDT
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Expected: {formatUsdt(ov.expectedTotalReturn)} USDT
                  </div>
                  <div className="text-[10px] text-slate-400">
                    Manual: {formatUsdt(ov.manualCreditedTotal || 0)} · Recon:{' '}
                    {formatUsdt(ov.reconciliationCreditedTotal || 0)} · Auto:{' '}
                    {formatUsdt(ov.automatedCreditedTotal || 0)}
                  </div>
                </div>
                <div className={`${styles.innerSurface} p-3`}>
                  <div className="text-slate-400">Remaining Scheduled</div>
                  <div className="mt-1 font-mono font-bold text-sky-300">
                    {formatUsdt(ov.remainingScheduledEarnings)} USDT
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Pending: {ov.remainingEligibleDays} · Credited: {ov.completedEligibleDays} ·
                    Failed: {ov.failedScheduleCount ?? 0}
                  </div>
                </div>
                <div className={`${styles.innerSurface} p-3 col-span-2 sm:col-span-1`}>
                  <div className="text-slate-400">Next Credit (IST)</div>
                  <div className="mt-1 font-mono text-[11px] font-bold text-amber-300">
                    {ov.nextScheduledAt ? formatIstDateTime(ov.nextScheduledAt) : 'Completed'}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Days: {ov.elapsedCalendarDays}/{ov.totalCalendarDays} cal. (
                    {ov.remainingCalendarDays ??
                      Math.max(0, ov.totalCalendarDays - ov.elapsedCalendarDays)}
                    d left)
                  </div>
                </div>
              </div>

              {/* Dual Progress Bars: Time Elapsed vs Yield Distributed */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className={`${styles.innerSurface} p-3`}>
                  <div className="flex justify-between mb-1.5">
                    <span className="font-semibold text-slate-300">Elapsed Calendar Period</span>
                    <span className="font-mono text-amber-300 font-bold">
                      {ov.elapsedCalendarDays}/{ov.totalCalendarDays} cal. days ({ov.elapsedPct}%)
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-white/[0.08] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#f5b82e] to-[#d99b1e]"
                      style={{ width: `${ov.elapsedPct}%` }}
                    />
                  </div>
                </div>

                <div className={`${styles.innerSurface} p-3`}>
                  <div className="flex justify-between mb-1.5">
                    <span className="font-semibold text-slate-300">Credited Yield Progress</span>
                    <span className="font-mono text-emerald-400 font-bold">
                      {ov.completedEligibleDays}/{ov.totalEligibleDays} eligible days (
                      {ov.yieldProgressPct}%)
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-white/[0.08] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-emerald-400"
                      style={{ width: `${ov.yieldProgressPct}%` }}
                    />
                  </div>
                </div>
              </div>

              {/* Schedule Filters */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.08] bg-[#0e1118] p-3 text-xs">
                <div className="flex items-center gap-2 font-semibold text-slate-300">
                  <Filter className="h-3.5 w-3.5 text-amber-400" />
                  <span>
                    Complete Daily Schedule ({rows.length} of {data.totalTimelineRows})
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                    aria-label="Filter schedule by status"
                    className="rounded-lg border border-white/10 bg-[#07080b] px-2.5 py-1.5 text-xs text-slate-200 outline-none"
                  >
                    <option value="ALL">All Statuses</option>
                    <option value="CREDITED">Credited</option>
                    <option value="SCHEDULED">Pending (Scheduled)</option>
                    <option value="DUE">Pending (Due)</option>
                    <option value="FAILED">Failed</option>
                    <option value="SKIPPED_WEEKEND">Weekend – No Credit</option>
                    <option value="ADJUSTED">Adjusted</option>
                    <option value="CANCELLED">Cancelled</option>
                  </select>
                  <input
                    type="date"
                    value={dateFrom}
                    onChange={(e) => setDateFrom(e.target.value)}
                    aria-label="Schedule start date"
                    className="rounded-lg border border-white/10 bg-[#07080b] px-2.5 py-1.5 text-xs text-slate-200 outline-none"
                  />
                  <input
                    type="date"
                    value={dateTo}
                    onChange={(e) => setDateTo(e.target.value)}
                    aria-label="Schedule end date"
                    className="rounded-lg border border-white/10 bg-[#07080b] px-2.5 py-1.5 text-xs text-slate-200 outline-none"
                  />
                </div>
              </div>

              {/* Complete 11-column Daily Yield Table */}
              <div className="overflow-x-auto rounded-xl border border-white/[0.08] bg-[#0e1118]">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-white/[0.08] bg-[#07080b] text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      <th className="py-2.5 px-2.5">Cal</th>
                      <th className="py-2.5 px-2.5">Elig</th>
                      <th className="py-2.5 px-2.5">Scheduled Date</th>
                      <th className="py-2.5 px-2.5">Day</th>
                      <th className="py-2.5 px-2.5 text-right">Scheduled</th>
                      <th className="py-2.5 px-2.5 text-right">Credited</th>
                      <th className="py-2.5 px-2.5 text-right">Cumulative</th>
                      <th className="py-2.5 px-2.5">Status</th>
                      <th className="py-2.5 px-2.5">Credited At</th>
                      <th className="py-2.5 px-2.5">Ledger Ref</th>
                      <th className="py-2.5 px-2.5">Notes</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.05]">
                    {rows.length === 0 ? (
                      <tr>
                        <td colSpan={11} className="py-10 text-center text-slate-400">
                          No schedule entries match the selected filter.
                        </td>
                      </tr>
                    ) : (
                      rows.map((r) => {
                        const badge = STATUS_BADGE_MAP[r.status] || STATUS_BADGE_MAP.SCHEDULED;
                        const isWknd = r.status === 'SKIPPED_WEEKEND';
                        const schedNum = Number(r.scheduledYieldAmount);
                        const credNum = Number(r.actualCreditedAmount);
                        return (
                          <tr
                            key={r.rowKey}
                            className={
                              isWknd ? 'bg-white/[0.015] text-slate-500' : 'hover:bg-white/[0.02]'
                            }
                          >
                            <td className="py-2 px-2.5 font-mono">
                              {r.calendarDayNumber ? `D${r.calendarDayNumber}` : '—'}
                            </td>
                            <td className="py-2 px-2.5 font-mono">
                              {r.eligibleDayNumber ? `E${r.eligibleDayNumber}` : '—'}
                            </td>
                            <td className="py-2 px-2.5 font-mono whitespace-nowrap">
                              {isWknd
                                ? formatIstDate(r.scheduledDate)
                                : formatIstDateTime(r.scheduledDate)}
                            </td>
                            <td className="py-2 px-2.5">{r.dayOfWeek.slice(0, 3)}</td>
                            <td className="py-2 px-2.5 text-right font-mono whitespace-nowrap">
                              {schedNum > 0 ? '+' : ''}
                              {formatUsdt(schedNum)}
                            </td>
                            <td
                              className={`py-2 px-2.5 text-right font-mono font-semibold whitespace-nowrap ${
                                credNum > 0
                                  ? 'text-emerald-400'
                                  : credNum < 0
                                    ? 'text-rose-400'
                                    : ''
                              }`}
                            >
                              {credNum > 0 ? '+' : ''}
                              {formatUsdt(credNum)}
                            </td>
                            <td className="py-2 px-2.5 text-right font-mono font-semibold text-amber-300 whitespace-nowrap">
                              {formatUsdt(r.cumulativeSettledEarnings)}
                            </td>
                            <td className="py-2 px-2.5 whitespace-nowrap">
                              <span
                                className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${badge.cls}`}
                              >
                                {badge.label}
                              </span>
                            </td>
                            <td className="py-2 px-2.5 font-mono text-[11px] whitespace-nowrap">
                              {r.creditedAt ? formatIstDateTime(r.creditedAt) : '—'}
                            </td>
                            <td className="py-2 px-2.5 font-mono text-[11px] text-amber-300 whitespace-nowrap">
                              {r.ledgerRef || r.interestUid || '—'}
                            </td>
                            <td
                              className="py-2 px-2.5 text-[11px] max-w-[195px] truncate"
                              title={r.notes || formatYieldEntryLabel(r.entryType)}
                            >
                              {isWknd
                                ? 'Weekend – No Credit'
                                : r.notes || formatYieldEntryLabel(r.entryType)}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
