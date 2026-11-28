'use client';

import * as React from 'react';
import Link from 'next/link';
import { ArrowUpRight, BarChart3, Lock, Trophy, Wallet } from 'lucide-react';
import { formatUsdt } from '@navrix/ui';
import { useUiStore } from '../../../../store/ui-store';
import styles from '../investments.module.css';

export function InvestmentsKpiGrid({ portfolio, wallet, loading }) {
  const balanceHidden = useUiStore((s) => s.balanceHidden);

  const investedCap = Number(portfolio?.investedCapital ?? wallet?.investedBalance ?? 0);
  const activeCount = Number(portfolio?.activeInvestmentsCount ?? 0);
  const completedCount = Number(portfolio?.completedCount ?? 0);

  const todayYield = Number(portfolio?.todayYieldAllocation ?? 0);
  const isWeekendNow = Boolean(portfolio?.isWeekendNow);
  const nextScheduled = portfolio?.nextScheduledDate
    ? new Date(portfolio.nextScheduledDate).toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
      })
    : null;

  const totalEarnings = Number(
    portfolio?.totalAccumulatedEarnings ?? wallet?.totalInterestEarned ?? 0,
  );
  const expectedAtMaturity = Number(portfolio?.expectedMaturityReturn ?? 0);

  const availableBal = Number(portfolio?.availableBalance ?? wallet?.availableBalance ?? 0);
  const withdrawableEarnings = Number(portfolio?.availableProfit ?? wallet?.availableProfit ?? 0);

  const mask = (val) => (balanceHidden ? '••••••' : formatUsdt(val));

  return (
    <section aria-label="Investment Portfolio Summary" className={styles.kpiGrid}>
      {/* Card 1: Invested Capital */}
      <div className="flex flex-col justify-between rounded-2xl border border-amber-500/20 bg-gradient-to-br from-[#17130a]/90 via-[#0e1118] to-[#0e1118] p-4">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Invested Capital
          </span>
          <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-amber-400/30 bg-amber-500/10 text-amber-400">
            <Lock className="h-3.5 w-3.5" />
          </span>
        </div>
        <div className="mt-2.5 font-mono text-lg sm:text-xl font-extrabold text-amber-300 tabular-nums">
          {loading ? (
            <span className="inline-block h-6 w-24 animate-pulse rounded bg-white/10" />
          ) : (
            `${mask(investedCap)} USDT`
          )}
        </div>
        <div className="mt-1.5 text-[11px] text-slate-400">
          {activeCount} Active Position{activeCount === 1 ? '' : 's'} · {completedCount} Completed
        </div>
      </div>

      {/* Card 2: Daily Yield */}
      <div className="flex flex-col justify-between rounded-2xl border border-emerald-500/20 bg-gradient-to-br from-[#0b1815]/80 via-[#0e1118] to-[#0e1118] p-4">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Daily Yield (Today)
          </span>
          <span
            className={`flex h-7 w-7 items-center justify-center rounded-lg border ${
              todayYield < 0
                ? 'border-rose-500/30 bg-rose-500/10 text-rose-400'
                : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
            }`}
          >
            <BarChart3 className="h-3.5 w-3.5" />
          </span>
        </div>
        <div
          className={`mt-2.5 font-mono text-lg sm:text-xl font-extrabold tabular-nums ${
            todayYield < 0 ? 'text-rose-400' : 'text-emerald-400'
          }`}
        >
          {loading ? (
            <span className="inline-block h-6 w-24 animate-pulse rounded bg-white/10" />
          ) : (
            `${todayYield >= 0 ? '+' : ''}${mask(todayYield)} USDT`
          )}
        </div>
        <div className="mt-1.5 text-[11px] text-slate-400 leading-snug">
          {isWeekendNow && todayYield === 0
            ? 'Weekend Break · Resumes Monday'
            : nextScheduled
              ? `Next scheduled: ${nextScheduled}`
              : 'Automated Mon–Fri distribution'}
        </div>
      </div>

      {/* Card 3: Total Earnings */}
      <div className="flex flex-col justify-between rounded-2xl border border-white/[0.08] bg-[#0e1118] p-4">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Total Earnings
          </span>
          <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-amber-400/25 bg-amber-500/10 text-amber-400">
            <Trophy className="h-3.5 w-3.5" />
          </span>
        </div>
        <div
          className={`mt-2.5 font-mono text-lg sm:text-xl font-extrabold tabular-nums ${
            totalEarnings < 0 ? 'text-rose-400' : 'text-emerald-400'
          }`}
        >
          {loading ? (
            <span className="inline-block h-6 w-24 animate-pulse rounded bg-white/10" />
          ) : (
            `${totalEarnings >= 0 ? '+' : ''}${mask(totalEarnings)} USDT`
          )}
        </div>
        <div className="mt-1.5 text-[11px] text-slate-400 tabular-nums">
          Expected at maturity: {mask(expectedAtMaturity)} USDT
        </div>
      </div>

      {/* Card 4: Available Balance */}
      <div className="flex flex-col justify-between rounded-2xl border border-sky-500/20 bg-gradient-to-br from-[#0c1622]/80 via-[#0e1118] to-[#0e1118] p-4">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Available Balance
          </span>
          <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-sky-500/30 bg-sky-500/10 text-sky-400">
            <Wallet className="h-3.5 w-3.5" />
          </span>
        </div>
        <div className="mt-2.5 font-mono text-lg sm:text-xl font-extrabold text-sky-300 tabular-nums">
          {loading ? (
            <span className="inline-block h-6 w-24 animate-pulse rounded bg-white/10" />
          ) : (
            `${mask(availableBal)} USDT`
          )}
        </div>
        <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px]">
          <span className="text-slate-400 leading-snug">
            Withdrawable yield: {mask(withdrawableEarnings)}
          </span>
          <Link
            href="/withdraw"
            className="inline-flex shrink-0 items-center gap-0.5 font-semibold text-amber-400 hover:text-amber-300"
          >
            <span>Withdraw</span>
            <ArrowUpRight className="h-3 w-3" />
          </Link>
        </div>
      </div>
    </section>
  );
}
