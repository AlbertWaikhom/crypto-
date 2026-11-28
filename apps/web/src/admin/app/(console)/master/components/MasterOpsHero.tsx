'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  CheckCircle2,
  Coins,
  Crown,
  FileSpreadsheet,
  RefreshCw,
  Settings,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { formatUsdt } from '@navrix/ui';
import styles from '../master.module.css';

interface MasterOpsHeroProps {
  isReconciled: boolean;
  discrepancy: string;
  totalWalletEquity: string;
  netRetainedFlow: number;
  checkedAt: string;
  pendingDeposits: number;
  pendingWithdrawals: number;
  overdueReviews: number;
  isFetching: boolean;
  onRefresh: () => void;
}

export function MasterOpsHero({
  isReconciled,
  discrepancy,
  totalWalletEquity,
  netRetainedFlow,
  checkedAt,
  pendingDeposits,
  pendingWithdrawals,
  overdueReviews,
  isFetching,
  onRefresh,
}: MasterOpsHeroProps) {
  return (
    <section className={styles.heroBanner} data-tour="admin-command-deck">
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/35 bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-bold tracking-wider text-amber-300">
            <Crown className="h-3 w-3" />
            MASTER OPS COMMAND
          </span>

          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
              isReconciled
                ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                : 'border-rose-500/40 bg-rose-500/15 text-rose-300'
            }`}
          >
            {isReconciled ? (
              <CheckCircle2 className="h-3 w-3" />
            ) : (
              <ShieldAlert className="h-3 w-3" />
            )}
            {isReconciled
              ? '100% RECONCILED · 0.00000000 DISCREPANCY'
              : `DISCREPANCY: ${discrepancy} USDT`}
          </span>

          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
              overdueReviews > 0
                ? 'border-rose-500/40 bg-rose-500/15 text-rose-300'
                : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
            }`}
          >
            {overdueReviews > 0 ? (
              <AlertTriangle className="h-3 w-3" />
            ) : (
              <ShieldCheck className="h-3 w-3" />
            )}
            {overdueReviews > 0 ? `${overdueReviews} Over >24h SLA` : '24h SLA Healthy'}
          </span>
        </div>

        <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
          <div>
            <span className="text-[11px] uppercase tracking-wider text-slate-400 block">
              Total Equity Liability
            </span>
            <span className="font-mono text-2xl sm:text-3xl font-extrabold text-slate-50 tabular-nums">
              {formatUsdt(totalWalletEquity)}{' '}
              <span className="text-sm font-bold text-amber-400">USDT</span>
            </span>
          </div>

          <div className="border-l border-white/10 pl-5">
            <span className="text-[11px] uppercase tracking-wider text-slate-400 block">
              Net Retained Treasury Flow
            </span>
            <span className="font-mono text-lg sm:text-xl font-bold text-emerald-400 tabular-nums">
              {formatUsdt(netRetainedFlow)} USDT
            </span>
          </div>
        </div>

        <p className="text-[11px] text-slate-400">
          Reconciliation verified at {new Date(checkedAt).toLocaleString()}
        </p>
      </div>

      <div className="flex w-full flex-wrap items-center gap-2 lg:w-auto lg:shrink-0">
        <button
          type="button"
          onClick={onRefresh}
          className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-[#07080b] px-3 py-2 text-xs font-semibold text-slate-200 transition hover:border-amber-400/40 hover:text-amber-200 cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? 'animate-spin text-amber-400' : ''}`} />
          <span>Sync All</span>
        </button>

        <Link
          href="/admin/deposits"
          className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#f5b82e] to-[#d99b1e] px-3 py-2 text-xs font-bold text-[#090b10] transition hover:brightness-105"
        >
          <ArrowDownToLine className="h-3.5 w-3.5" />
          <span>Deposits ({pendingDeposits})</span>
        </Link>

        <Link
          href="/admin/withdrawals"
          className="inline-flex items-center gap-1.5 rounded-xl border border-white/12 bg-[#07080b] px-3 py-2 text-xs font-semibold text-slate-200 transition hover:border-sky-400/40 hover:text-sky-300"
        >
          <ArrowUpFromLine className="h-3.5 w-3.5 text-sky-400" />
          <span>Payouts ({pendingWithdrawals})</span>
        </Link>

        <Link
          href="/admin/interest"
          className="inline-flex items-center gap-1.5 rounded-xl border border-white/12 bg-[#07080b] px-3 py-2 text-xs font-semibold text-slate-200 transition hover:border-emerald-400/40 hover:text-emerald-300"
        >
          <Coins className="h-3.5 w-3.5 text-emerald-400" />
          <span>Yield</span>
        </Link>

        <Link
          href="/admin/ledger"
          className="inline-flex items-center gap-1.5 rounded-xl border border-white/12 bg-[#07080b] px-3 py-2 text-xs font-semibold text-slate-200 transition hover:border-amber-400/40 hover:text-amber-300"
        >
          <FileSpreadsheet className="h-3.5 w-3.5 text-amber-400" />
          <span>Ledger</span>
        </Link>

        <Link
          href="/admin/settings"
          className="inline-flex items-center gap-1.5 rounded-xl border border-white/12 bg-[#07080b] px-3 py-2 text-xs font-semibold text-slate-200 transition hover:border-amber-400/40 hover:text-amber-300"
        >
          <Settings className="h-3.5 w-3.5 text-amber-400" />
          <span>Settings</span>
        </Link>
      </div>
    </section>
  );
}
