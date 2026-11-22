'use client';
import * as React from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Calendar, CheckCircle2, Lock, ShieldCheck } from 'lucide-react';
import { EmptyState, formatUsdt, StatusBadge } from '@navrix/ui';
import { apiRequest } from '../../../../lib/api';
import { PaginationBar } from '../../../../components/TableControls';
import styles from './investment-detail.module.css';

export default function InvestmentDetailPage() {
  const params = useParams();
  const id = params.id;
  const [yieldPage, setYieldPage] = React.useState(1);
  const [yieldLimit, setYieldLimit] = React.useState(10);
  const { data: inv, isLoading } = useQuery({
    queryKey: ['investment-detail', id],
    queryFn: () => apiRequest(`/investments/${id}`),
    enabled: Boolean(id),
  });

  if (isLoading || !inv) {
    return <div className="py-16 text-center text-sm opacity-70">Loading investment...</div>;
  }

  const startMs = new Date(inv.startDate).getTime();
  const endMs = new Date(inv.maturityDate).getTime();
  const nowMs = Date.now();
  const elapsedPct =
    inv.status === 'COMPLETED' || inv.status === 'MATURED'
      ? 100
      : endMs > startMs
        ? Math.max(0, Math.min(100, Math.round(((nowMs - startMs) / (endMs - startMs)) * 100)))
        : 0;
  const daysLeft = Math.max(0, Math.ceil((endMs - nowMs) / 86400_000));
  const yieldPctOfPrincipal =
    Number(inv.principalAmount) > 0
      ? ((Number(inv.interestAmount) / Number(inv.principalAmount)) * 100).toFixed(2)
      : '0.00';

  return (
    <div>
      <div className="mb-4 sm:mb-6 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <Link
            href="/investments"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-400 hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Investments
          </Link>
          <h1 className="mt-1 font-mono text-lg sm:text-2xl font-extrabold break-all">
            {inv.investmentUid}
          </h1>
          <p className="mt-0.5 text-xs opacity-70">
            {inv.plan?.name || inv.termsSnapshot?.name || 'Investment Vault'}
          </p>
        </div>
        <StatusBadge status={inv.status} />
      </div>

      <div className={styles.summaryGrid}>
        <div className={styles.metricCard}>
          <div className="text-xs opacity-65">Principal Amount</div>
          <div className="mt-1 font-mono text-base sm:text-xl font-extrabold">
            {formatUsdt(inv.principalAmount)} USDT
          </div>
          <div className="mt-1 text-[11px] opacity-60 flex items-center gap-1">
            <Lock className="h-3 w-3 text-amber-400" />
            {inv.status === 'COMPLETED' ? 'Principal Released' : 'Locked until maturity'}
          </div>
        </div>

        <div className={styles.metricCard}>
          <div className="text-xs opacity-65">Credited Yield</div>
          <div className="mt-1 font-mono text-base sm:text-xl font-extrabold text-emerald-400">
            +{formatUsdt(inv.interestAmount)} USDT
          </div>
          <div className="mt-1 text-[11px] opacity-60">
            Cumulative ROI: {yieldPctOfPrincipal}% of principal
          </div>
        </div>

        <div className={styles.metricCard}>
          <div className="text-xs opacity-65">Contract Dates</div>
          <div className="mt-1 text-xs sm:text-sm font-bold flex items-center gap-1.5">
            <Calendar className="h-3.5 w-3.5 text-amber-400 shrink-0" />
            <span>
              {new Date(inv.startDate).toLocaleDateString()} →{' '}
              {new Date(inv.maturityDate).toLocaleDateString()}
            </span>
          </div>
          <div className="mt-1 text-[11px] opacity-60">
            {inv.status === 'COMPLETED'
              ? 'Released & Completed'
              : daysLeft === 0
                ? 'Reached Maturity'
                : `${daysLeft} days remaining`}
          </div>
        </div>

        <div className={styles.metricCard}>
          <div className="text-xs opacity-65">Lock Progress</div>
          <div className="mt-1 font-mono text-base sm:text-xl font-extrabold text-amber-400">
            {elapsedPct}%
          </div>
          <div className="mt-2 h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-amber-500 to-amber-300"
              style={{ width: `${elapsedPct}%` }}
            />
          </div>
        </div>
      </div>

      {inv.principalReleasedAt ? (
        <div className="mb-4 rounded-2xl border border-emerald-500/40 bg-emerald-950/25 p-4 text-xs text-emerald-200 flex items-center gap-2.5">
          <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
          <span>
            Principal released on {new Date(inv.principalReleasedAt).toLocaleString()} (Ledger Ref:{' '}
            <span className="font-mono font-bold text-white">
              {inv.principalReleaseLedgerId || 'RELEASED'}
            </span>
            ). Funds are in your Available Principal balance.
          </span>
        </div>
      ) : (
        <div className="mb-4 rounded-2xl border border-slate-700/60 bg-slate-900/45 p-3.5 text-xs text-slate-300 flex items-start gap-2.5">
          <ShieldCheck className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
          <span>
            Credited yield is added immediately to your separate{' '}
            <strong>Withdrawable Profit</strong> balance. Locked vault principal remains restricted
            until <strong>{new Date(inv.maturityDate).toLocaleDateString()}</strong>.
          </span>
        </div>
      )}

      <section className={styles.panel}>
        <h2 className="mb-4 text-base font-bold">Interest / Profit Ledger Distributions</h2>
        {!inv.interestRecords || inv.interestRecords.length === 0 ? (
          <EmptyState
            title="No Interest Cycles Credited Yet"
            description="Each manual admin yield distribution creates an independent INT-YYYYMMDD-XXXXXX record and immutable INTEREST ledger entry."
          />
        ) : (
          <>
            {(() => {
              const allRecords = inv.interestRecords || [];
              const totalRecords = allRecords.length;
              const totalPages = Math.max(1, Math.ceil(totalRecords / yieldLimit));
              const safePage = Math.min(yieldPage, totalPages);
              const paged = allRecords.slice((safePage - 1) * yieldLimit, safePage * yieldLimit);
              return (
                <>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[600px] text-left text-sm">
                      <thead>
                        <tr className="border-b border-slate-700/60 text-xs uppercase opacity-65">
                          <th className="py-3 pr-4">Interest UID</th>
                          <th className="py-3 pr-4">Period Key</th>
                          <th className="py-3 pr-4">Model</th>
                          <th className="py-3 pr-4">Rate</th>
                          <th className="py-3 pr-4">Credited Amount</th>
                          <th className="py-3 text-right">Timestamp</th>
                        </tr>
                      </thead>
                      <tbody>
                        {paged.map((r) => (
                          <tr
                            key={r.interestUid}
                            className="border-b border-slate-800/50 last:border-none"
                          >
                            <td className="py-3 pr-4 font-mono text-xs text-amber-400">
                              {r.interestUid}
                            </td>
                            <td className="py-3 pr-4 font-mono text-xs">{r.periodKey}</td>
                            <td className="py-3 pr-4 text-xs">{r.calculationModel}</td>
                            <td className="py-3 pr-4 font-mono text-xs">
                              {formatUsdt(r.rateApplied)}%
                            </td>
                            <td className="py-3 pr-4 font-mono font-bold text-emerald-400">
                              +{formatUsdt(r.amount)} USDT
                            </td>
                            <td className="py-3 text-right text-xs opacity-70">
                              {new Date(r.creditedAt).toLocaleString()}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <PaginationBar
                    page={safePage}
                    totalPages={totalPages}
                    totalRecords={totalRecords}
                    limit={yieldLimit}
                    onPageChange={setYieldPage}
                    onLimitChange={(nextLim) => {
                      setYieldLimit(nextLim);
                      setYieldPage(1);
                    }}
                    itemLabel="cycles"
                  />
                </>
              );
            })()}
          </>
        )}
      </section>
    </div>
  );
}
