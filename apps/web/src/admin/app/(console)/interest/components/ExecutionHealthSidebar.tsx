'use client';

import * as React from 'react';
import { Activity, Clock } from 'lucide-react';
import { formatUsdt } from '@navrix/ui';
import type { AutomatedYieldTelemetry } from '../types';
import styles from '../interest.module.css';

interface ExecutionHealthSidebarProps {
  telemetry?: AutomatedYieldTelemetry;
}

export function ExecutionHealthSidebar({ telemetry }: ExecutionHealthSidebarProps) {
  const health = telemetry?.executionHealth;
  const totalExecutions = health?.totalExecutions ?? 0;
  const successRate = health?.successRatePct;
  const settledJobs = health?.settledSchedulesCount ?? telemetry?.totalSettledCount ?? 0;
  const pendingJobs = health?.pendingSchedulesCount ?? telemetry?.pendingScheduleItemsCount ?? 0;
  const failedJobs = health?.failedSchedulesCount ?? telemetry?.failedScheduleItemsCount ?? 0;
  const dueJobs = health?.dueSchedulesCount ?? telemetry?.overdueOrDuePendingCount ?? 0;

  const dailyYield = Number(telemetry?.dailyYieldDistributed ?? 0);
  const dailyCount = telemetry?.dailyYieldCount ?? 0;
  const availableFunding = Number(telemetry?.availableFundingBalance ?? 0);
  const totalLiabilities = Number(telemetry?.outstandingInvestmentLiabilities ?? 0);
  const shortfall = Math.max(0, totalLiabilities - availableFunding);

  const ringPct =
    successRate === null || successRate === undefined ? 0 : Math.min(100, Math.max(0, successRate));
  const radius = 34;
  const circumference = 2 * Math.PI * radius;
  const strokeOffset = circumference * (1 - ringPct / 100);

  return (
    <aside className="space-y-4">
      <div className={styles.panel}>
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-amber-400" />
            <h2 className="text-sm font-bold text-slate-100">Execution Health</h2>
          </div>
          <span
            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
              telemetry?.schedulerStatus === 'WEEKEND_BREAK'
                ? 'bg-amber-500/15 text-amber-300'
                : 'bg-emerald-500/15 text-emerald-300'
            }`}
          >
            {telemetry?.schedulerStatus === 'WEEKEND_BREAK' ? 'WEEKEND PAUSE' : 'OPERATIONAL'}
          </span>
        </div>

        <p className="text-[11px] text-slate-400 mb-3">
          Scheduler &amp; yield execution status ({totalExecutions} runs)
        </p>

        <div className="flex items-center gap-4">
          <div className="relative flex h-20 w-20 shrink-0 items-center justify-center">
            <svg className="h-20 w-20 -rotate-90" viewBox="0 0 80 80" aria-hidden="true">
              <circle
                cx="40"
                cy="40"
                r={radius}
                fill="none"
                stroke="rgba(255,255,255,0.08)"
                strokeWidth="7"
              />
              <circle
                cx="40"
                cy="40"
                r={radius}
                fill="none"
                stroke={
                  totalExecutions === 0
                    ? '#64748b'
                    : ringPct >= 95
                      ? '#10b981'
                      : ringPct >= 75
                        ? '#f5b82e'
                        : '#f43f5e'
                }
                strokeWidth="7"
                strokeDasharray={circumference}
                strokeDashoffset={strokeOffset}
                strokeLinecap="round"
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
              {totalExecutions === 0 || successRate === null ? (
                <span className="px-1 text-[9px] font-semibold leading-tight text-slate-400">
                  No runs yet
                </span>
              ) : (
                <>
                  <span className="font-mono text-sm font-extrabold text-slate-50">
                    {ringPct.toFixed(0)}%
                  </span>
                  <span className="text-[9px] font-semibold text-emerald-400">Success</span>
                </>
              )}
            </div>
          </div>

          <div className="flex-1 space-y-1.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-slate-300">
                <span className="h-2 w-2 rounded-full bg-emerald-400" />
                Completed
              </span>
              <span className="font-mono font-bold text-slate-100">{settledJobs}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-slate-300">
                <span className="h-2 w-2 rounded-full bg-sky-400" />
                Pending
              </span>
              <span className="font-mono font-bold text-slate-100">{pendingJobs}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-slate-300">
                <span className="h-2 w-2 rounded-full bg-rose-400" />
                Failed
              </span>
              <span className="font-mono font-bold text-rose-400">{failedJobs}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-slate-300">
                <span className="h-2 w-2 rounded-full bg-amber-400" />
                Due Now
              </span>
              <span className="font-mono font-bold text-amber-300">{dueJobs}</span>
            </div>
          </div>
        </div>

        <div className="mt-4 border-t border-white/[0.08] pt-3.5 space-y-2 text-xs">
          <div className="flex items-center gap-1.5 font-semibold text-slate-200 mb-1">
            <Clock className="h-3.5 w-3.5 text-amber-400" />
            <span>Today&apos;s Summary</span>
          </div>

          <div className="flex items-center justify-between">
            <span className="text-slate-400">Yield Distributed</span>
            <span className="font-mono font-bold text-emerald-400">
              {dailyYield >= 0 ? '+' : ''}
              {formatUsdt(dailyYield)} USDT
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-400">Distributions Today</span>
            <span className="font-mono font-semibold text-slate-200">{dailyCount}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-400">Scheduled Jobs</span>
            <span className="font-mono font-semibold text-slate-200">{pendingJobs}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-400">Next Run</span>
            <span className="font-mono text-[11px] font-semibold text-amber-300">
              {telemetry?.nextScheduledCreditAt
                ? new Date(telemetry.nextScheduledCreditAt).toLocaleString([], {
                    month: 'short',
                    day: '2-digit',
                    hour: '2-digit',
                    minute: '2-digit',
                  })
                : 'No pending runs'}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-400">Available Funding</span>
            <span className="font-mono font-semibold text-slate-200">
              {formatUsdt(availableFunding)} USDT
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-400">Funding Requirement</span>
            <span
              className={`font-mono font-semibold ${
                shortfall > 0 ? 'text-rose-400' : 'text-emerald-400'
              }`}
            >
              {shortfall > 0 ? `${formatUsdt(shortfall)} USDT gap` : 'Covered'}
            </span>
          </div>
        </div>
      </div>
    </aside>
  );
}
