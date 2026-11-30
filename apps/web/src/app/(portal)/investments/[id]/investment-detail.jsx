'use client';
import * as React from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import {
  Area,
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowLeft,
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  Lock,
  ReceiptText,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react';
import { Button, EmptyState, formatUsdt, StatusBadge } from '@navrix/ui';
import { apiRequest } from '../../../../lib/api';
import { useToast } from '../../../../components/ToastProvider';
import { PaginationBar } from '../../../../components/TableControls';
import { downloadStatementPdf } from '../components/InvestmentDetailModal';
import {
  formatIstDate,
  formatIstDateTime,
  formatPortalYieldEntryLabel,
  formatScheduleStatusPill,
} from '../components/InvestmentPositionsGrid';
import styles from './investment-detail.module.css';

export default function InvestmentDetailPage() {
  const params = useParams();
  const id = params.id;
  const toast = useToast();
  const [schedPage, setSchedPage] = React.useState(1);
  const [schedLimit, setSchedLimit] = React.useState(10);
  const [downloadingPdf, setDownloadingPdf] = React.useState(false);

  const handleDownloadStatement = React.useCallback(async () => {
    if (!id) return;
    setDownloadingPdf(true);
    try {
      await downloadStatementPdf(id);
    } catch (err) {
      toast.error('Statement Download Failed', err?.message || 'Unable to generate PDF statement.');
    } finally {
      setDownloadingPdf(false);
    }
  }, [id, toast]);

  const { data: inv, isLoading } = useQuery({
    queryKey: ['investment-detail', id],
    queryFn: () => apiRequest(`/investments/${id}`),
    enabled: Boolean(id),
  });

  const { data: scheduleView } = useQuery({
    queryKey: ['investment-schedule-view', id],
    queryFn: () => apiRequest(`/investments/${encodeURIComponent(id)}/schedule`),
    enabled: Boolean(id),
  });

  const completeTimeline = scheduleView?.completeSchedule || [];
  const ov = scheduleView?.overview || null;

  const chartData = React.useMemo(() => {
    if (completeTimeline.length > 0) {
      return completeTimeline
        .filter((r) => r.status !== 'SKIPPED_WEEKEND')
        .map((r) => ({
          label: r.eligibleDayNumber ? `E${r.eligibleDayNumber}` : `D${r.calendarDayNumber ?? ''}`,
          dayNumber: r.eligibleDayNumber || r.calendarDayNumber,
          dailyAmount: Number(r.scheduledYieldAmount || r.actualCreditedAmount || 0),
          cumulative: Number(r.cumulativeSettledEarnings || 0),
          status: r.status === 'CREDITED' ? 'SETTLED' : r.status,
        }));
    }
    const schedules = inv?.dailySchedules || [];
    let running = 0;
    return schedules.map((s) => {
      const amt = Number(s.scheduledAmount || 0);
      running += amt;
      return {
        label: `D${s.dayNumber}`,
        dayNumber: s.dayNumber,
        dailyAmount: amt,
        cumulative: Number(running.toFixed(2)),
        status: s.status,
      };
    });
  }, [inv, completeTimeline]);

  if (isLoading || !inv) {
    return <div className="py-16 text-center text-sm opacity-70">Loading investment...</div>;
  }

  const startMs = new Date(inv.startDate).getTime();
  const endMs = new Date(inv.maturityDate).getTime();
  const nowMs = Date.now();
  const elapsedPct =
    ov?.elapsedPct ??
    (inv.status === 'COMPLETED' || inv.status === 'MATURED'
      ? 100
      : endMs > startMs
        ? Math.max(0, Math.min(100, Math.round(((nowMs - startMs) / (endMs - startMs)) * 100)))
        : 0);
  const daysLeft = ov?.remainingCalendarDays ?? Math.max(0, Math.ceil((endMs - nowMs) / 86400_000));
  const settledEarnings = Number(
    ov?.actualSettledEarnings ?? inv.accruedYieldNet ?? inv.interestAmount ?? 0,
  );
  const expectedReturn = Number(
    ov?.expectedTotalReturn ??
      (inv.expectedTotalReturn && Number(inv.expectedTotalReturn) > 0
        ? inv.expectedTotalReturn
        : (Number(inv.principalAmount) * Number(inv.totalReturnRate || inv.interestRate || 0)) /
          100),
  );
  const projectedRemaining = Number(
    ov?.remainingScheduledEarnings ?? Math.max(0, expectedReturn - settledEarnings),
  );
  const yieldPctOfPrincipal =
    Number(inv.principalAmount) > 0
      ? ((settledEarnings / Number(inv.principalAmount)) * 100).toFixed(2)
      : '0.00';

  const schedules = completeTimeline.length > 0 ? completeTimeline : inv.dailySchedules || [];
  const dailyYieldNum = Number(
    ov?.dailyYieldAmount ??
      (inv.dailySchedules?.find((s) => s.status === 'PENDING')?.scheduledAmount || 0),
  );
  const nextCreditAt = ov?.nextScheduledAt || inv.nextYieldAt || null;
  const totalSchedRecords = schedules.length;
  const totalSchedPages = Math.max(1, Math.ceil(totalSchedRecords / schedLimit));
  const safeSchedPage = Math.min(schedPage, totalSchedPages);
  const pagedSchedules = schedules.slice(
    (safeSchedPage - 1) * schedLimit,
    safeSchedPage * schedLimit,
  );

  return (
    <div>
      <div className="mb-4 sm:mb-6 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <Link
            href="/investments"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-400 hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to My Investments
          </Link>
          <h1 className="mt-1 font-mono text-lg sm:text-2xl font-extrabold break-all">
            {inv.investmentUid}
          </h1>
          <p className="mt-0.5 text-xs opacity-70">
            {inv.plan?.name || inv.termsSnapshot?.name || 'Investment Plan'} ·{' '}
            {Number(inv.totalReturnRate || inv.interestRate || 0).toFixed(2)}% Total Period Target ·{' '}
            Schedule:{' '}
            {(inv.yieldSchedule || inv.plan?.yieldSchedule) === 'EVERY_DAY'
              ? 'Every Day (Mon–Sun)'
              : 'Monday–Friday'}
          </p>
          {(inv.yieldSchedule || inv.plan?.yieldSchedule) !== 'EVERY_DAY' ? (
            <p className="mt-1 text-[11px] text-amber-300/85">
              Yield credits are processed Monday through Friday. No scheduled yields are credited on
              Saturdays or Sundays.
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <StatusBadge status={inv.status} />
          <Button
            type="button"
            variant="outline"
            size="sm"
            loading={downloadingPdf}
            onClick={handleDownloadStatement}
          >
            <Download className="h-3.5 w-3.5" />
            Download Statement PDF
          </Button>
        </div>
      </div>

      <div className={styles.summaryGrid}>
        <div className={styles.metricCard}>
          <div className="text-xs opacity-65">Invested Amount &amp; Daily Yield</div>
          <div className="mt-1 font-mono text-base sm:text-xl font-extrabold">
            {formatUsdt(inv.principalAmount)} USDT
          </div>
          <div className="mt-1 text-[11px] text-sky-300 font-mono">
            Daily Yield: {formatUsdt(dailyYieldNum)} USDT (12:00 PM IST Mon–Fri)
          </div>
          <div className="mt-0.5 text-[11px] opacity-60 flex items-center gap-1">
            <Lock className="h-3 w-3 text-amber-400" />
            {inv.status === 'COMPLETED' ? 'Principal Settled & Released' : 'Locked until maturity'}
          </div>
        </div>

        <div className={styles.metricCard}>
          <div className="text-xs opacity-65">Credited vs Scheduled Return</div>
          <div
            className={`mt-1 font-mono text-base sm:text-xl font-extrabold ${
              settledEarnings < 0 ? 'text-rose-400' : 'text-emerald-400'
            }`}
          >
            {settledEarnings >= 0 ? '+' : ''}
            {formatUsdt(settledEarnings)} USDT
          </div>
          <div className="mt-1 text-[11px] opacity-70">
            Total Scheduled: {formatUsdt(expectedReturn)} USDT · Remaining:{' '}
            {formatUsdt(projectedRemaining)} USDT · ROI: {yieldPctOfPrincipal}%
          </div>
          {ov ? (
            <div className="mt-0.5 text-[10px] opacity-60">
              Manual: {formatUsdt(ov.manualCreditedTotal || 0)} · Recon:{' '}
              {formatUsdt(ov.reconciliationCreditedTotal || 0)} · Auto:{' '}
              {formatUsdt(ov.automatedCreditedTotal || 0)}
            </div>
          ) : null}
        </div>

        <div className={styles.metricCard}>
          <div className="text-xs opacity-65">Activation, Next Credit &amp; Maturity</div>
          <div className="mt-1 text-xs sm:text-sm font-bold flex items-center gap-1.5">
            <Calendar className="h-3.5 w-3.5 text-amber-400 shrink-0" />
            <span>
              {formatIstDate(inv.startDate)} → {formatIstDate(inv.maturityDate)}
            </span>
          </div>
          <div className="mt-1 text-[11px] font-mono text-amber-300">
            Next Credit: {nextCreditAt ? formatIstDateTime(nextCreditAt) : 'Completed'}
          </div>
          <div className="mt-0.5 text-[11px] opacity-60">
            {inv.status === 'COMPLETED'
              ? 'Completed & Settled'
              : `${daysLeft} calendar day${daysLeft === 1 ? '' : 's'} remaining`}
          </div>
        </div>

        <div className={styles.metricCard}>
          <div className="text-xs opacity-65">Investment Progress</div>
          <div className="mt-1 font-mono text-base sm:text-xl font-extrabold text-amber-400">
            {elapsedPct}%
          </div>
          <div className="mt-2 h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-amber-500 to-amber-300"
              style={{ width: `${elapsedPct}%` }}
            />
          </div>
          {ov ? (
            <div className="mt-1 text-[10px] opacity-65">
              {ov.completedEligibleDays} Credited · {ov.remainingEligibleDays} Pending ·{' '}
              {ov.failedScheduleCount ?? 0} Failed
            </div>
          ) : null}
        </div>
      </div>

      {/* Distinction Disclosure Banner */}
      {inv.principalReleasedAt ? (
        <div className="mb-4 rounded-2xl border border-emerald-500/40 bg-emerald-950/25 p-4 text-xs text-emerald-200 flex items-center gap-2.5">
          <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
          <span>
            Maturity settled on {new Date(inv.principalReleasedAt).toLocaleString()} (Ledger Ref:{' '}
            <span className="font-mono font-bold text-white">
              {inv.principalReleaseLedgerId || 'RELEASED'}
            </span>
            ). Locked capital released to your Available Balance.
          </span>
        </div>
      ) : (
        <div className="mb-4 rounded-2xl border border-slate-700/60 bg-slate-900/45 p-3.5 text-xs text-slate-300 flex items-start gap-2.5">
          <ShieldCheck className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
          <span>
            <strong>Settled Earnings</strong> ({settledEarnings >= 0 ? '+' : ''}
            {formatUsdt(settledEarnings)} USDT) post daily to your withdrawable earnings balance;{' '}
            <strong>Projected Remaining</strong> ({formatUsdt(projectedRemaining)} USDT) accrues
            through maturity on <strong>{new Date(inv.maturityDate).toLocaleDateString()}</strong>{' '}
            subject to disclosed plan terms and available funding.
          </span>
        </div>
      )}

      {/* Position Performance Chart */}
      {chartData.length > 0 ? (
        <section className={`${styles.panel} mb-4`}>
          <h2 className="mb-3 text-base font-bold flex items-center gap-2">
            <TrendingUp className="h-4 w-4 text-amber-400" />
            <span>Scheduled Daily Yield Trajectory</span>
          </h2>
          <div className="h-[220px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={chartData} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                <CartesianGrid
                  strokeDasharray="3 3"
                  vertical={false}
                  stroke="rgba(148, 163, 184, 0.1)"
                />
                <XAxis
                  dataKey="label"
                  stroke="#64748b"
                  fontSize={10}
                  tickLine={false}
                  axisLine={false}
                />
                <YAxis stroke="#64748b" fontSize={10} tickLine={false} axisLine={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: 'rgba(11, 17, 32, 0.96)',
                    borderColor: 'rgba(245, 184, 46, 0.35)',
                    borderRadius: '10px',
                    fontSize: '11px',
                  }}
                  formatter={(v, name) => [
                    `${Number(v) >= 0 ? '+' : ''}${formatUsdt(v)} USDT`,
                    name === 'dailyAmount' ? 'Daily Allocation / Adjustment' : 'Cumulative Total',
                  ]}
                />
                <Bar dataKey="dailyAmount" radius={[4, 4, 0, 0]} maxBarSize={18}>
                  {chartData.map((d) => (
                    <Cell key={d.label} fill={d.dailyAmount < 0 ? '#f43f5e' : '#10b981'} />
                  ))}
                </Bar>
                <Area
                  type="monotone"
                  dataKey="cumulative"
                  stroke="#F5B82E"
                  strokeWidth={2}
                  fill="rgba(245, 184, 46, 0.12)"
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </section>
      ) : null}

      {/* Daily Yield Schedule & Ledger */}
      <section className={styles.panel}>
        <h2 className="mb-4 text-base font-bold">Daily Yield Allocation Schedule</h2>
        {schedules.length === 0 ? (
          <EmptyState
            title="No Automated Schedule Entries"
            description="Daily yield records for this investment will appear once distributed."
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[620px] text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-700/60 text-xs uppercase opacity-65">
                    <th className="py-3 pr-4">Day</th>
                    <th className="py-3 pr-4">Credit Type / Notes</th>
                    <th className="py-3 pr-4">Amount</th>
                    <th className="py-3 pr-4">Status</th>
                    <th className="py-3 text-right">Scheduled / Credited Time (IST)</th>
                  </tr>
                </thead>
                <tbody>
                  {pagedSchedules.map((s) => {
                    const isTimelineRow = 'rowKey' in s;
                    const isWknd = isTimelineRow && s.status === 'SKIPPED_WEEKEND';
                    const rawAmt = isTimelineRow
                      ? s.status === 'CREDITED' || s.status === 'ADJUSTED'
                        ? s.actualCreditedAmount
                        : s.scheduledYieldAmount
                      : s.scheduledAmount;
                    const amt = Number(rawAmt || 0);
                    const isNeg = amt < 0;
                    const pill = formatScheduleStatusPill(s.status);
                    const labelText = isWknd
                      ? 'Weekend – No Credit'
                      : isTimelineRow
                        ? s.notes || formatPortalYieldEntryLabel(s.entryType)
                        : formatPortalYieldEntryLabel(s.entryType);
                    const dayDisplay = isTimelineRow
                      ? `D${s.calendarDayNumber ?? '—'}${s.eligibleDayNumber ? ` (E${s.eligibleDayNumber})` : ''}`
                      : `Day ${s.dayNumber}`;
                    const dtIso = isTimelineRow
                      ? s.creditedAt || s.scheduledDate
                      : s.settledAt || s.scheduledDate;

                    return (
                      <tr
                        key={isTimelineRow ? s.rowKey : s.id}
                        className={`border-b border-slate-800/50 last:border-none ${
                          isWknd ? 'bg-white/[0.015] opacity-70' : ''
                        }`}
                      >
                        <td className="py-3 pr-4 font-mono text-xs font-bold text-amber-400">
                          {dayDisplay}
                        </td>
                        <td className="py-3 pr-4 text-xs">{labelText}</td>
                        <td
                          className={`py-3 pr-4 font-mono font-bold ${
                            isWknd ? 'text-slate-500' : isNeg ? 'text-rose-400' : 'text-emerald-400'
                          }`}
                        >
                          {isWknd ? '0.00 USDT' : `${isNeg ? '' : '+'}${formatUsdt(amt)} USDT`}
                        </td>
                        <td className="py-3 pr-4">
                          <span
                            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${pill.cls}`}
                          >
                            {pill.label}
                          </span>
                        </td>
                        <td className="py-3 text-right text-xs opacity-75">
                          {isWknd
                            ? `${formatIstDate(dtIso)} (${s.dayOfWeek?.slice(0, 3) || 'Wknd'})`
                            : formatIstDateTime(dtIso)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <PaginationBar
              page={safeSchedPage}
              totalPages={totalSchedPages}
              totalRecords={totalSchedRecords}
              limit={schedLimit}
              onPageChange={setSchedPage}
              onLimitChange={(nextLim) => {
                setSchedLimit(nextLim);
                setSchedPage(1);
              }}
              itemLabel="days"
            />
          </>
        )}
      </section>

      <section className={`${styles.tableCard} mt-6`}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ReceiptText className="h-4 w-4 text-amber-400" />
            <h2 className="text-sm font-bold text-slate-100">Associated Transactions</h2>
          </div>
          <span className="text-xs opacity-65">
            {(inv.transactions || []).length} ledger entries
          </span>
        </div>

        {(inv.transactions || []).length === 0 ? (
          <EmptyState
            title="No associated ledger transactions yet"
            description="Yield credits, principal allocations, and maturity releases for this position will appear here."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-white/10 text-[10px] uppercase tracking-wider opacity-60">
                  <th className="py-2 pr-4">Entry UID</th>
                  <th className="py-2 pr-4">Type</th>
                  <th className="py-2 pr-4">Description</th>
                  <th className="py-2 pr-4 text-right">Amount</th>
                  <th className="py-2 pr-4 text-right">Balance After</th>
                  <th className="py-2 text-right">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {(inv.transactions || []).map((tx) => {
                  const isDebit = tx.direction === 'DEBIT';
                  const absAmt = Math.abs(Number(tx.amount || 0));
                  return (
                    <tr key={tx.ledgerUid || tx.entryUid || tx.id}>
                      <td className="py-2.5 pr-4 font-mono text-[11px] font-semibold text-amber-300">
                        {tx.ledgerUid || tx.entryUid}
                      </td>
                      <td className="py-2.5 pr-4 font-semibold text-slate-200">
                        {tx.transactionType || tx.entryType}
                      </td>
                      <td className="py-2.5 pr-4 text-slate-400">
                        {tx.description || inv.investmentUid}
                      </td>
                      <td
                        className={`py-2.5 pr-4 text-right font-mono font-bold ${
                          isDebit ? 'text-rose-400' : 'text-emerald-400'
                        }`}
                      >
                        {isDebit ? '-' : '+'}
                        {formatUsdt(absAmt)} {tx.asset || 'USDT'}
                      </td>
                      <td className="py-2.5 pr-4 text-right font-mono text-slate-300">
                        {tx.balanceAfter !== undefined && tx.balanceAfter !== null
                          ? `${formatUsdt(tx.balanceAfter)} ${tx.asset || 'USDT'}`
                          : '—'}
                      </td>
                      <td className="py-2.5 text-right text-slate-400">
                        {new Date(tx.createdAt).toLocaleString()}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
