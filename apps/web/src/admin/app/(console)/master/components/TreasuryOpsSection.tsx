'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowUpRight, ChevronRight } from 'lucide-react';
import { EmptyState, StatusBadge, formatUsdt } from '@navrix/ui';
import type { AdminDashboardData } from '../../dashboard/admindashboard';
import styles from '../master.module.css';

interface TreasuryOpsSectionProps {
  totalDeposited: number;
  totalInterestCredited: number;
  totalWithdrawn: number;
  pendingDeposits: number;
  approvedDeposits: number;
  pendingWithdrawals: number;
  overdueReviews: number;
  recentDeposits?: AdminDashboardData['recentDeposits'];
  recentWithdrawals?: AdminDashboardData['recentWithdrawals'];
}

export function TreasuryOpsSection({
  totalDeposited,
  totalInterestCredited,
  totalWithdrawn,
  pendingDeposits,
  approvedDeposits,
  pendingWithdrawals,
  overdueReviews,
  recentDeposits = [],
  recentWithdrawals = [],
}: TreasuryOpsSectionProps) {
  const [queueTab, setQueueTab] = React.useState<'deposits' | 'withdrawals'>('deposits');

  const volumeBars = React.useMemo(
    () => [
      { name: 'Deposited', amount: Number(totalDeposited || 0), color: '#f5b82e' },
      { name: 'Yield', amount: Number(totalInterestCredited || 0), color: '#10b981' },
      { name: 'Withdrawn', amount: Number(totalWithdrawn || 0), color: '#38bdf8' },
    ],
    [totalDeposited, totalInterestCredited, totalWithdrawn],
  );

  const hasVolume = volumeBars.some((b) => b.amount > 0);

  return (
    <section className={styles.bentoRow} aria-label="Treasury Operations & Queues">
      {/* Col 1: Capital Flow Volume */}
      <div className={styles.panel}>
        <div className="mb-3 flex items-start justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-100">Capital Flow Volume</h2>
            <p className="text-xs text-slate-400">Settled MySQL ledger totals (USDT)</p>
          </div>
          <Link
            href="/admin/ledger"
            className="inline-flex items-center gap-1 text-xs font-semibold text-amber-400 hover:text-amber-300"
          >
            <span>Ledger</span>
            <ArrowUpRight className="h-3 w-3" />
          </Link>
        </div>

        {!hasVolume ? (
          <div className="flex flex-1 items-center justify-center py-8">
            <EmptyState
              compact
              title="No Settled Capital Volume"
              description="Approved deposits, yield accruals, and payouts render here."
            />
          </div>
        ) : (
          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={volumeBars} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                <CartesianGrid
                  strokeDasharray="3 3"
                  vertical={false}
                  stroke="rgba(148, 163, 184, 0.1)"
                />
                <XAxis
                  dataKey="name"
                  stroke="#94a3b8"
                  fontSize={11}
                  tickLine={false}
                  axisLine={false}
                />
                <YAxis stroke="#64748b" fontSize={10} tickLine={false} axisLine={false} />
                <Tooltip
                  cursor={{ fill: 'rgba(148, 163, 184, 0.06)' }}
                  contentStyle={{
                    backgroundColor: '#0e1118',
                    borderColor: 'rgba(245, 184, 46, 0.35)',
                    borderRadius: '10px',
                    fontSize: '11px',
                  }}
                  formatter={(val: number) => [`${formatUsdt(val)} USDT`, 'Volume']}
                />
                <Bar dataKey="amount" radius={[8, 8, 2, 2]} maxBarSize={52}>
                  {volumeBars.map((entry) => (
                    <Cell key={entry.name} fill={entry.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* Col 2: Pipeline Health */}
      <div className={styles.panel}>
        <div className="mb-3">
          <h2 className="text-sm font-bold text-slate-100">Pipeline Health &amp; SLA</h2>
          <p className="text-xs text-slate-400">Live verification &amp; payout queues</p>
        </div>

        <div className="flex flex-1 flex-col justify-between gap-2.5">
          {[
            {
              label: 'Pending Deposit Reviews',
              count: pendingDeposits,
              href: '/admin/deposits',
              color: '#f5b82e',
            },
            {
              label: 'Pending Withdrawal Payouts',
              count: pendingWithdrawals,
              href: '/admin/withdrawals',
              color: '#38bdf8',
            },
            {
              label: 'Approved Deposits',
              count: approvedDeposits,
              href: '/admin/deposits',
              color: '#10b981',
            },
            {
              label: 'Overdue >24h SLA',
              count: overdueReviews,
              href: '/admin/deposits',
              color: overdueReviews > 0 ? '#f43f5e' : '#10b981',
            },
          ].map((row) => (
            <Link
              key={row.label}
              href={row.href}
              className={`${styles.innerSurface} flex items-center justify-between px-3.5 py-3 transition hover:border-amber-400/35`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <span
                  className="h-2.5 w-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: row.color }}
                />
                <span className="truncate text-xs font-semibold text-slate-200">{row.label}</span>
              </span>
              <span className="flex items-center gap-1.5 shrink-0">
                <span className="rounded-md bg-white/[0.06] px-2 py-0.5 font-mono text-xs font-bold text-slate-100">
                  {row.count}
                </span>
                <ChevronRight className="h-3.5 w-3.5 text-slate-500" />
              </span>
            </Link>
          ))}
        </div>
      </div>

      {/* Col 3: Live Review Queue */}
      <div className={styles.panel}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex rounded-lg border border-white/[0.08] bg-[#07080b] p-0.5">
            <button
              type="button"
              onClick={() => setQueueTab('deposits')}
              className={`rounded-md px-2.5 py-1 text-xs font-semibold transition cursor-pointer ${
                queueTab === 'deposits'
                  ? 'bg-gradient-to-r from-[#f5b82e] to-[#d99b1e] text-[#090b10]'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Deposits ({recentDeposits.length})
            </button>
            <button
              type="button"
              onClick={() => setQueueTab('withdrawals')}
              className={`rounded-md px-2.5 py-1 text-xs font-semibold transition cursor-pointer ${
                queueTab === 'withdrawals'
                  ? 'bg-gradient-to-r from-[#f5b82e] to-[#d99b1e] text-[#090b10]'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Withdrawals ({recentWithdrawals.length})
            </button>
          </div>

          <Link
            href={queueTab === 'deposits' ? '/admin/deposits' : '/admin/withdrawals'}
            className="inline-flex items-center gap-1 text-xs font-semibold text-amber-400 hover:text-amber-300"
          >
            <span>Open Queue</span>
            <ChevronRight className="h-3 w-3" />
          </Link>
        </div>

        <div className={`${styles.scrollFeed} space-y-2`}>
          {queueTab === 'deposits' ? (
            recentDeposits.length === 0 ? (
              <p className="py-10 text-center text-xs text-slate-500">
                No recent deposit submissions.
              </p>
            ) : (
              recentDeposits.map((d) => (
                <Link
                  key={d.depositUid}
                  href={`/admin/deposits/${d.depositUid}`}
                  className={`${styles.innerSurface} flex items-center justify-between gap-2 px-3 py-2.5 transition hover:border-amber-400/35`}
                >
                  <div className="min-w-0">
                    <div className="font-mono text-xs font-bold text-amber-300 truncate">
                      {d.depositUid}
                    </div>
                    <div className="text-[11px] text-slate-400 truncate">
                      {d.user?.name || 'Investor'} · {d.user?.publicUid || '—'}
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-1 shrink-0">
                    <span className="font-mono text-xs font-bold text-slate-100 tabular-nums">
                      {formatUsdt(d.requestedAmount)} USDT
                    </span>
                    <StatusBadge status={d.status} />
                  </div>
                </Link>
              ))
            )
          ) : recentWithdrawals.length === 0 ? (
            <p className="py-10 text-center text-xs text-slate-500">
              No withdrawal requests in queue.
            </p>
          ) : (
            recentWithdrawals.map((w) => (
              <Link
                key={w.withdrawalUid}
                href="/admin/withdrawals"
                className={`${styles.innerSurface} flex items-center justify-between gap-2 px-3 py-2.5 transition hover:border-sky-400/35`}
              >
                <div className="min-w-0">
                  <div className="font-mono text-xs font-bold text-sky-300 truncate">
                    {w.withdrawalUid}
                  </div>
                  <div className="text-[11px] text-slate-400 truncate">
                    {w.user?.name || 'Investor'} · {w.user?.publicUid || '—'}
                  </div>
                </div>
                <div className="flex flex-col items-end gap-1 shrink-0">
                  <span className="font-mono text-xs font-bold text-slate-100 tabular-nums">
                    {formatUsdt(w.amount)} USDT
                  </span>
                  <StatusBadge status={w.status} />
                </div>
              </Link>
            ))
          )}
        </div>
      </div>
    </section>
  );
}
