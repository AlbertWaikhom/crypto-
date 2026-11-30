'use client';

import * as React from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import {
  Calendar,
  Download,
  ExternalLink,
  Lock,
  ReceiptText,
  TrendingUp,
  Unlock,
  X,
} from 'lucide-react';
import { Button, formatUsdt, StatusBadge } from '@navrix/ui';
import { apiRequest } from '../../../../lib/api';
import { useUiStore } from '../../../../store/ui-store';
import {
  computeInvestmentProgress,
  extractScheduleMeta,
  formatIstDate,
  formatIstDateTime,
  formatPortalYieldEntryLabel,
  formatScheduleStatusPill,
} from './InvestmentPositionsGrid';

export async function downloadStatementPdf(uid) {
  let token = useUiStore.getState().accessToken;
  const url = `/api/v1/investments/${encodeURIComponent(uid)}/statement`;
  const exec = (tok) =>
    fetch(url, {
      method: 'GET',
      credentials: 'include',
      headers: tok ? { Authorization: `Bearer ${tok}` } : {},
    });
  let res = await exec(token);
  if (res.status === 401) {
    try {
      const r = await fetch('/api/v1/auth/refresh', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      if (r.ok) {
        const json = await r.json();
        if (json?.success && json?.data?.accessToken) {
          useUiStore.getState().setSession(json.data.accessToken, json.data.user);
          res = await exec(json.data.accessToken);
        }
      }
    } catch {
      // ignore refresh err
    }
  }
  if (!res.ok) throw new Error('Unable to download investment statement.');
  const blob = await res.blob();
  const objUrl = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objUrl;
  a.download = `navrix-statement-${uid}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.URL.revokeObjectURL(objUrl);
}

export function InvestmentDetailModal({ investment, onClose }) {
  const uid = investment?.investmentUid;
  const [downloading, setDownloading] = React.useState(false);

  const { data: detail, isFetching } = useQuery({
    queryKey: ['investment-detail', uid],
    queryFn: () => apiRequest(`/investments/${encodeURIComponent(uid)}`),
    enabled: Boolean(uid),
    staleTime: 10_000,
  });

  const { data: scheduleView } = useQuery({
    queryKey: ['investment-schedule-view', uid],
    queryFn: () => apiRequest(`/investments/${encodeURIComponent(uid)}/schedule`),
    enabled: Boolean(uid),
    staleTime: 10_000,
  });

  React.useEffect(() => {
    if (!investment) return;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [investment, onClose]);

  if (!investment) return null;

  const inv = detail || investment;
  const ov = scheduleView?.overview || null;
  const { pct, daysLeft, elapsedDays, durationDays } = computeInvestmentProgress(inv);
  const planName = ov?.planName || inv.plan?.name || inv.termsSnapshot?.name || 'Investment Plan';
  const returnRate = Number(ov?.totalReturnRate || inv.totalReturnRate || inv.interestRate || 0);
  const settled = Number(
    ov?.actualSettledEarnings ?? inv.accruedYieldNet ?? inv.interestAmount ?? 0,
  );
  const expected = Number(
    ov?.expectedTotalReturn ??
      (inv.expectedTotalReturn && Number(inv.expectedTotalReturn) > 0
        ? inv.expectedTotalReturn
        : (Number(inv.principalAmount || 0) * returnRate) / 100),
  );
  const pendingScheduled = Number(
    ov?.remainingScheduledEarnings ?? Math.max(0, expected - settled),
  );
  const schedMeta = extractScheduleMeta(inv, expected);
  const completeTimeline = scheduleView?.completeSchedule || [];
  const rawSchedules = inv.dailySchedules || [];
  const dailyYieldNum = Number(ov?.dailyYieldAmount ?? schedMeta.dailyYield ?? 0);
  const nextCreditAt = ov?.nextScheduledAt || schedMeta.nextCreditAt;
  const transactions = inv.transactions || [];

  const handleDownloadStatement = async () => {
    setDownloading(true);
    try {
      await downloadStatementPdf(inv.investmentUid);
    } catch {
      // ignore
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 sm:p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="inv-modal-title"
      onClick={onClose}
    >
      <div
        className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-amber-500/25 bg-[#0e1118] p-5 sm:p-6 shadow-2xl space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/[0.08] pb-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3
                id="inv-modal-title"
                className="font-mono text-base sm:text-lg font-extrabold text-amber-300"
              >
                {inv.investmentUid}
              </h3>
              <StatusBadge status={inv.status} />
            </div>
            <p className="mt-1 text-xs text-slate-400">
              {planName} · {durationDays} Days · Original Contract Terms Locked (
              {returnRate.toFixed(2)}% Target)
              {isFetching ? ' · Syncing...' : ''}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              isLoading={downloading}
              onClick={handleDownloadStatement}
            >
              <Download className="h-3.5 w-3.5" />
              <span>Statement PDF</span>
            </Button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close details"
              className="rounded-lg p-1.5 text-slate-400 hover:bg-white/5 hover:text-slate-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Summary Metrics */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div className="rounded-xl border border-white/[0.07] bg-[#07080b] p-3">
            <div className="text-[10px] uppercase text-slate-400">Invested Amount</div>
            <div className="mt-1 font-mono text-sm font-bold text-slate-100">
              {formatUsdt(inv.principalAmount)} USDT
            </div>
            <div className="mt-0.5 text-[10px] text-sky-300 font-mono">
              Daily Yield: {formatUsdt(dailyYieldNum)} USDT
            </div>
            <div className="mt-0.5 flex items-center gap-1 text-[10px] text-slate-400">
              {inv.status === 'COMPLETED' ? (
                <>
                  <Unlock className="h-3 w-3 text-emerald-400" />
                  <span>Principal released</span>
                </>
              ) : (
                <>
                  <Lock className="h-3 w-3 text-amber-400" />
                  <span>Activated {formatIstDate(inv.startDate)}</span>
                </>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-white/[0.07] bg-[#07080b] p-3">
            <div className="text-[10px] uppercase text-slate-400">Total Credited Return</div>
            <div className="mt-1 font-mono text-sm font-extrabold text-emerald-400">
              {settled >= 0 ? '+' : ''}
              {formatUsdt(settled)} USDT
            </div>
            <div className="mt-0.5 text-[10px] text-slate-400">
              Total Scheduled: {formatUsdt(expected)} USDT
            </div>
            {ov ? (
              <div className="mt-0.5 text-[10px] text-slate-500">
                Manual {formatUsdt(ov.manualCreditedTotal || 0)} · Recon{' '}
                {formatUsdt(ov.reconciliationCreditedTotal || 0)} · Auto{' '}
                {formatUsdt(ov.automatedCreditedTotal || 0)}
              </div>
            ) : null}
          </div>

          <div className="rounded-xl border border-white/[0.07] bg-[#07080b] p-3">
            <div className="text-[10px] uppercase text-slate-400">Remaining Scheduled</div>
            <div className="mt-1 font-mono text-sm font-bold text-amber-300">
              {formatUsdt(inv.status === 'COMPLETED' ? 0 : pendingScheduled)} USDT
            </div>
            <div className="mt-0.5 text-[10px] text-slate-400">
              Credited: {ov?.completedEligibleDays ?? schedMeta.credited} · Pending:{' '}
              {ov?.remainingEligibleDays ?? schedMeta.pending} · Failed:{' '}
              {ov?.failedScheduleCount ?? schedMeta.failed}
            </div>
          </div>

          <div className="rounded-xl border border-white/[0.07] bg-[#07080b] p-3">
            <div className="text-[10px] uppercase text-slate-400">Next Credit &amp; Maturity</div>
            <div className="mt-1 flex items-center gap-1 font-semibold text-amber-300 text-[11px]">
              <Calendar className="h-3 w-3 shrink-0" />
              <span>{nextCreditAt ? formatIstDateTime(nextCreditAt) : 'Completed'}</span>
            </div>
            <div className="mt-0.5 text-[10px] text-slate-400">
              Maturity: {formatIstDate(inv.maturityDate)} ({ov?.elapsedCalendarDays ?? elapsedDays}/
              {ov?.totalCalendarDays ?? durationDays} cal. days · {daysLeft}d left)
            </div>
          </div>
        </div>

        {/* Complete Yield Schedule (No truncation, includes Weekend – No Credit rows) */}
        <div>
          <h4 className="mb-2 flex items-center justify-between gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-300">
            <span className="flex items-center gap-1.5">
              <TrendingUp className="h-3.5 w-3.5 text-amber-400" />
              <span>
                Complete Yield Distribution Schedule (
                {completeTimeline.length > 0 ? completeTimeline.length : rawSchedules.length} days ·
                12:00 PM IST Mon–Fri)
              </span>
            </span>
          </h4>
          {completeTimeline.length === 0 && rawSchedules.length === 0 ? (
            <div className="rounded-xl border border-white/[0.07] bg-[#07080b] p-4 text-xs text-slate-400">
              No scheduled daily allocations recorded for this investment yet.
            </div>
          ) : (
            <div className="max-h-72 overflow-y-auto rounded-xl border border-white/[0.08] bg-[#07080b]">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-[#0e1118] border-b border-white/[0.08] text-[10px] uppercase text-slate-400">
                  <tr>
                    <th className="px-3 py-2">Day</th>
                    <th className="px-3 py-2">Date &amp; Time (IST)</th>
                    <th className="px-3 py-2">Credit Label</th>
                    <th className="px-3 py-2 text-right">Amount</th>
                    <th className="px-3 py-2">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {completeTimeline.length > 0
                    ? completeTimeline.map((row) => {
                        const isWknd = row.status === 'SKIPPED_WEEKEND';
                        const pill = formatScheduleStatusPill(row.status);
                        const amt =
                          row.status === 'CREDITED' || row.status === 'ADJUSTED'
                            ? Number(row.actualCreditedAmount || 0)
                            : Number(row.scheduledYieldAmount || 0);
                        return (
                          <tr
                            key={row.rowKey}
                            className={`border-b border-white/[0.05] last:border-none ${
                              isWknd ? 'bg-white/[0.015] text-slate-500' : ''
                            }`}
                          >
                            <td className="px-3 py-2 font-mono font-bold text-amber-300">
                              {row.calendarDayNumber ? `D${row.calendarDayNumber}` : '—'}
                              {row.eligibleDayNumber ? (
                                <span className="ml-1 text-[10px] opacity-60">
                                  (E{row.eligibleDayNumber})
                                </span>
                              ) : null}
                            </td>
                            <td className="px-3 py-2 whitespace-nowrap">
                              {isWknd
                                ? `${formatIstDate(row.scheduledDate)} (${row.dayOfWeek.slice(0, 3)})`
                                : formatIstDateTime(row.scheduledDate)}
                            </td>
                            <td className="px-3 py-2">
                              {isWknd
                                ? 'Weekend – No Credit'
                                : row.notes || formatPortalYieldEntryLabel(row.entryType)}
                            </td>
                            <td
                              className={`px-3 py-2 text-right font-mono font-semibold whitespace-nowrap ${
                                isWknd
                                  ? 'text-slate-500'
                                  : amt < 0
                                    ? 'text-rose-400'
                                    : 'text-emerald-400'
                              }`}
                            >
                              {isWknd
                                ? '0.00 USDT'
                                : `${amt >= 0 ? '+' : ''}${formatUsdt(amt)} USDT`}
                            </td>
                            <td className="px-3 py-2 whitespace-nowrap">
                              <span
                                className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${pill.cls}`}
                              >
                                {pill.label}
                              </span>
                            </td>
                          </tr>
                        );
                      })
                    : rawSchedules.map((s) => {
                        const amt = Number(s.scheduledAmount || 0);
                        const pill = formatScheduleStatusPill(s.status);
                        return (
                          <tr
                            key={s.id || s.dayNumber}
                            className="border-b border-white/[0.05] last:border-none"
                          >
                            <td className="px-3 py-2 font-mono font-bold text-amber-300">
                              D{s.dayNumber}
                            </td>
                            <td className="px-3 py-2 whitespace-nowrap text-slate-300">
                              {formatIstDateTime(s.scheduledDate)}
                            </td>
                            <td className="px-3 py-2 text-slate-300">
                              {formatPortalYieldEntryLabel(s.entryType)}
                            </td>
                            <td
                              className={`px-3 py-2 text-right font-mono font-semibold ${
                                amt < 0 ? 'text-rose-400' : 'text-emerald-400'
                              }`}
                            >
                              {amt >= 0 ? '+' : ''}
                              {formatUsdt(amt)} USDT
                            </td>
                            <td className="px-3 py-2">
                              <span
                                className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${pill.cls}`}
                              >
                                {pill.label}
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

        {/* Associated Transactions */}
        <div>
          <h4 className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-300">
            <ReceiptText className="h-3.5 w-3.5 text-amber-400" />
            <span>Associated Transaction History ({transactions.length})</span>
          </h4>
          {transactions.length === 0 ? (
            <div className="rounded-xl border border-white/[0.07] bg-[#07080b] p-3 text-xs text-slate-400">
              No ledger entries linked yet.
            </div>
          ) : (
            <div className="max-h-40 overflow-y-auto rounded-xl border border-white/[0.08] bg-[#07080b] divide-y divide-white/[0.05] text-xs">
              {transactions.map((t) => (
                <div
                  key={t.ledgerUid}
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
                >
                  <div className="min-w-0">
                    <span className="font-mono font-bold text-amber-300">{t.ledgerUid}</span>{' '}
                    <span className="text-slate-300">{t.description || t.transactionType}</span>
                  </div>
                  <div className="font-mono font-bold text-slate-100 shrink-0">
                    {t.direction === 'CREDIT' ? '+' : '-'}
                    {formatUsdt(t.amount)} {t.asset}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-wrap justify-between gap-2 pt-2 border-t border-white/[0.08]">
          <Link
            href={`/investments/${inv.investmentUid}`}
            className="inline-flex items-center gap-1 text-xs font-semibold text-amber-400 hover:underline"
          >
            <span>Open Full Page View</span>
            <ExternalLink className="h-3.5 w-3.5" />
          </Link>
          <Button type="button" variant="ghost" size="sm" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </div>
  );
}
