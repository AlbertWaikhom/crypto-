'use client';

import * as React from 'react';
import { Activity, ArrowDownToLine, Clock, Coins, Wallet } from 'lucide-react';
import { formatUsdt } from '@navrix/ui';
import styles from '../master.module.css';

interface MasterOpsKpiGridProps {
  totalWalletEquity: string;
  netLedgerBalance: string;
  walletCount: number;
  activeSessions: number;
  totalDeposited: number;
  totalWithdrawn: number;
  totalInterestCredited: number;
  totalUsers: number;
  pendingDeposits: number;
  pendingWithdrawals: number;
  overdueReviews: number;
}

export function MasterOpsKpiGrid({
  totalWalletEquity,
  netLedgerBalance,
  walletCount,
  activeSessions,
  totalDeposited,
  totalWithdrawn,
  totalInterestCredited,
  totalUsers,
  pendingDeposits,
  pendingWithdrawals,
  overdueReviews,
}: MasterOpsKpiGridProps) {
  return (
    <section className={styles.kpiGrid} aria-label="Master Ops Telemetry">
      <div className={`${styles.kpiCard} ${styles.kpiCardAccent}`}>
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Wallet Equity &amp; Ledger
          </span>
          <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-amber-400/30 bg-amber-500/10 text-amber-400">
            <Wallet className="h-3.5 w-3.5" />
          </span>
        </div>
        <div className="font-mono text-xl font-extrabold text-amber-300 tabular-nums">
          {formatUsdt(totalWalletEquity)} <span className="text-xs font-bold">USDT</span>
        </div>
        <div className="text-[11px] text-slate-400 tabular-nums">
          Net Ledger: {formatUsdt(netLedgerBalance)} USDT · {walletCount} Wallets
        </div>
      </div>

      <div className={styles.kpiCard}>
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Settled Inflows &amp; Payouts
          </span>
          <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-sky-400/25 bg-sky-500/10 text-sky-400">
            <ArrowDownToLine className="h-3.5 w-3.5" />
          </span>
        </div>
        <div className="font-mono text-xl font-extrabold text-slate-50 tabular-nums">
          {formatUsdt(totalDeposited)}{' '}
          <span className="text-xs font-bold text-slate-300">USDT</span>
        </div>
        <div className="text-[11px] text-slate-400 tabular-nums">
          Total Withdrawn:{' '}
          <span className="text-sky-300 font-semibold">{formatUsdt(totalWithdrawn)} USDT</span>
        </div>
      </div>

      <div className={styles.kpiCard}>
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Yield Credited &amp; Investors
          </span>
          <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-emerald-400/25 bg-emerald-500/10 text-emerald-400">
            <Coins className="h-3.5 w-3.5" />
          </span>
        </div>
        <div className="font-mono text-xl font-extrabold text-emerald-400 tabular-nums">
          {formatUsdt(totalInterestCredited)} <span className="text-xs font-bold">USDT</span>
        </div>
        <div className="text-[11px] text-slate-400 flex items-center justify-between gap-2">
          <span>
            Investors: <strong className="text-slate-200">{totalUsers}</strong>
          </span>
          <span className="inline-flex items-center gap-1 text-slate-300">
            <Activity className="h-3 w-3 text-purple-400" />
            {activeSessions} Live Sessions
          </span>
        </div>
      </div>

      <div className={styles.kpiCard}>
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Active Queues &amp; SLA
          </span>
          <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-slate-300">
            <Clock className="h-3.5 w-3.5" />
          </span>
        </div>
        <div className="font-mono text-xl font-extrabold text-slate-50 tabular-nums">
          {pendingDeposits + pendingWithdrawals}{' '}
          <span className="text-xs font-semibold text-slate-400">Pending Items</span>
        </div>
        <div className="text-[11px] text-slate-400 flex items-center justify-between gap-2">
          <span>
            {pendingDeposits} In · {pendingWithdrawals} Out
          </span>
          <span className={overdueReviews > 0 ? 'font-bold text-rose-400' : 'text-emerald-400'}>
            {overdueReviews} &gt;24h SLA
          </span>
        </div>
      </div>
    </section>
  );
}
