'use client';

import * as React from 'react';
import Link from 'next/link';
import { Gift, Layers, Users, Wallet } from 'lucide-react';
import { formatUsdt } from '@navrix/ui';
import styles from '../referrals.module.css';

export function ReferralsKpiGrid({ overview }) {
  const totalReferrals = Number(overview?.totalReferrals ?? 0);
  const activeReferrals = Number(overview?.activeReferralsCount ?? totalReferrals);
  const networkInvestment = Number(overview?.totalNetworkVolumeUsdt ?? 0);
  const totalRewards = Number(overview?.totalEarnedUsdt ?? 0);
  const pendingRewards = Number(overview?.pendingEarnedUsdt ?? 0);
  const availableCommission = Number(overview?.availableCommissionUsdt ?? totalRewards);

  return (
    <section className={styles.kpiGrid} aria-label="Referral Performance Metrics">
      <div className={styles.kpiCard}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-slate-400">Total Referrals</p>
            <p className="mt-1.5 text-2xl font-bold tracking-tight text-slate-50 font-mono">
              {totalReferrals}
            </p>
          </div>
          <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.04] text-slate-300">
            <Users className="h-4 w-4" />
          </span>
        </div>
        <p className="text-xs text-slate-400">
          Active: <span className="font-semibold text-slate-200">{activeReferrals}</span>
        </p>
      </div>

      <div className={styles.kpiCard}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-slate-400">Network Investment</p>
            <p className="mt-1.5 text-2xl font-bold tracking-tight text-slate-50 font-mono">
              ${formatUsdt(networkInvestment)}{' '}
              <span className="text-sm font-semibold text-slate-300">USDT</span>
            </p>
          </div>
          <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.04] text-slate-300">
            <Layers className="h-4 w-4" />
          </span>
        </div>
        <p className="text-xs text-slate-400">Across all levels</p>
      </div>

      <div className={styles.kpiCard}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-slate-400">Total Rewards</p>
            <p className="mt-1.5 text-2xl font-bold tracking-tight text-slate-50 font-mono">
              ${formatUsdt(totalRewards)}{' '}
              <span className="text-sm font-semibold text-slate-300">USDT</span>
            </p>
          </div>
          <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.04] text-slate-300">
            <Gift className="h-4 w-4" />
          </span>
        </div>
        <p className="text-xs text-slate-400">
          Pending:{' '}
          <span className="font-semibold font-mono text-slate-200">
            ${formatUsdt(pendingRewards)} USDT
          </span>
        </p>
      </div>

      <div className={`${styles.kpiCard} ${styles.kpiCardHighlight}`}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-slate-400">Available Commission</p>
            <p className="mt-1.5 text-2xl font-bold tracking-tight text-slate-50 font-mono">
              ${formatUsdt(availableCommission)}{' '}
              <span className="text-sm font-semibold text-amber-300">USDT</span>
            </p>
          </div>
          <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-amber-400/25 bg-amber-500/10 text-amber-400">
            <Wallet className="h-4 w-4" />
          </span>
        </div>
        <Link
          href="/withdraw"
          className="inline-flex w-full items-center justify-center rounded-lg border border-amber-400/50 bg-amber-500/10 px-3 py-1.5 text-xs font-semibold text-amber-300 transition hover:bg-amber-500/20"
        >
          Withdraw
        </Link>
      </div>
    </section>
  );
}
