'use client';

import * as React from 'react';
import {
  Activity,
  AlertTriangle,
  Calendar,
  Coins,
  Landmark,
  Percent,
  TrendingUp,
} from 'lucide-react';
import { CountUp, FadeInItem, FadeInStagger, formatUsdt } from '@navrix/ui';
import type { AutomatedYieldTelemetry } from '../types';
import styles from '../interest.module.css';

interface YieldSummaryCardsProps {
  telemetry?: AutomatedYieldTelemetry;
  loading: boolean;
}

export function YieldSummaryCards({ telemetry, loading }: YieldSummaryCardsProps) {
  const activeCount = telemetry?.totalActiveInvestments ?? 0;
  const activeCapital = Number(telemetry?.totalInvestedCapital ?? 0);
  const dailyYield = Number(telemetry?.dailyYieldDistributed ?? 0);
  const dailyCount = telemetry?.dailyYieldCount ?? 0;
  const totalSettled = Number(telemetry?.totalSettledEarnings ?? 0);
  const totalSettledCount = telemetry?.totalSettledCount ?? 0;
  const outstandingPrincipal = Number(telemetry?.outstandingPrincipalLiabilities ?? 0);
  const outstandingYield = Number(telemetry?.outstandingScheduledYieldLiabilities ?? 0);
  const totalLiabilities = Number(telemetry?.outstandingInvestmentLiabilities ?? 0);
  const availableFunding = Number(telemetry?.availableFundingBalance ?? 0);
  const coveragePct = Number(telemetry?.coverageRatioPct ?? 100);
  const surplusOrShortfall = Number(
    telemetry?.surplusOrShortfall ?? availableFunding - totalLiabilities,
  );
  const failedCount = telemetry?.failedScheduleItemsCount ?? 0;
  const dueCount = telemetry?.overdueOrDuePendingCount ?? 0;
  const upcomingCount = telemetry?.pendingScheduleItemsCount ?? 0;

  return (
    <FadeInStagger className={styles.kpiGrid}>
      <FadeInItem className={styles.kpiCard}>
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-400">
            <TrendingUp className="h-3.5 w-3.5 text-emerald-400" />
            Active Investments
          </span>
        </div>
        <div className="font-mono text-lg sm:text-xl font-extrabold text-emerald-400 tabular-nums">
          {loading ? '—' : <CountUp value={activeCount} decimals={0} />}
        </div>
        <div className="text-[11px] text-slate-400 tabular-nums">
          {formatUsdt(activeCapital)} USDT Capital
        </div>
      </FadeInItem>

      <FadeInItem className={styles.kpiCard}>
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-400">
            <Calendar className="h-3.5 w-3.5 text-amber-400" />
            Daily Yield (Today UTC)
          </span>
        </div>
        <div
          className={`font-mono text-lg sm:text-xl font-extrabold tabular-nums ${
            dailyYield < 0 ? 'text-rose-400' : 'text-slate-50'
          }`}
        >
          {dailyYield >= 0 ? '+' : ''}
          {formatUsdt(dailyYield)} <span className="text-xs font-bold">USDT</span>
        </div>
        <div className="text-[11px] text-slate-400 tabular-nums">
          {dailyCount} allocation(s) today
        </div>
      </FadeInItem>

      <FadeInItem className={styles.kpiCard}>
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-400">
            <Coins className="h-3.5 w-3.5 text-amber-400" />
            Total Settled Earnings
          </span>
        </div>
        <div className="font-mono text-lg sm:text-xl font-extrabold text-emerald-400 tabular-nums">
          {formatUsdt(totalSettled)} <span className="text-xs font-bold">USDT</span>
        </div>
        <div className="text-[11px] text-slate-400 tabular-nums">
          {totalSettledCount} settled entries
        </div>
      </FadeInItem>

      <FadeInItem className={styles.kpiCard}>
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-400">
            <Landmark className="h-3.5 w-3.5 text-amber-400" />
            Outstanding Liabilities
          </span>
        </div>
        <div className="font-mono text-lg sm:text-xl font-extrabold text-slate-50 tabular-nums">
          {formatUsdt(totalLiabilities)} <span className="text-xs font-bold">USDT</span>
        </div>
        <div className="text-[11px] text-slate-400 tabular-nums">
          Prin: {formatUsdt(outstandingPrincipal)} · Yield: {formatUsdt(outstandingYield)}
        </div>
      </FadeInItem>

      <FadeInItem className={styles.kpiCard}>
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-400">
            <Percent className="h-3.5 w-3.5 text-amber-400" />
            Funding vs Liabilities
          </span>
        </div>
        <div
          className={`font-mono text-lg sm:text-xl font-extrabold tabular-nums ${
            coveragePct >= 100
              ? 'text-emerald-400'
              : coveragePct >= 80
                ? 'text-amber-300'
                : 'text-rose-400'
          }`}
        >
          {coveragePct.toFixed(1)}%
        </div>
        <div className="text-[11px] text-slate-400 tabular-nums">
          Avail: {formatUsdt(availableFunding)} ·{' '}
          <span className={surplusOrShortfall < 0 ? 'text-rose-400' : 'text-emerald-400'}>
            {surplusOrShortfall < 0 ? 'Gap ' : '+'}
            {formatUsdt(Math.abs(surplusOrShortfall))} USDT
          </span>
        </div>
      </FadeInItem>

      <FadeInItem className={styles.kpiCard}>
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-400">
            {failedCount > 0 || dueCount > 0 ? (
              <AlertTriangle className="h-3.5 w-3.5 text-rose-400" />
            ) : (
              <Activity className="h-3.5 w-3.5 text-sky-400" />
            )}
            Due / Failed Jobs
          </span>
        </div>
        <div className="font-mono text-lg sm:text-xl font-extrabold tabular-nums">
          <span className={failedCount > 0 ? 'text-rose-400' : 'text-slate-100'}>
            {failedCount} Failed
          </span>{' '}
          <span className="text-slate-500">·</span>{' '}
          <span className={dueCount > 0 ? 'text-amber-300' : 'text-sky-300'}>{dueCount} Due</span>
        </div>
        <div className="text-[11px] text-slate-400 tabular-nums">
          {upcomingCount} scheduled upcoming
        </div>
      </FadeInItem>
    </FadeInStagger>
  );
}
