'use client';

import * as React from 'react';
import { CalendarDays } from 'lucide-react';
import { formatIstDateTime, type AutomatedYieldTelemetry } from '../types';
import styles from '../interest.module.css';

interface WorkingDaySchedulePanelProps {
  telemetry?: AutomatedYieldTelemetry;
}

export function WorkingDaySchedulePanel({ telemetry }: WorkingDaySchedulePanelProps) {
  const s = telemetry?.scheduleSummary;
  const weekdayCount = s?.weekdayActiveCount ?? 0;
  const dailyCount = s?.everyDayActiveCount ?? 0;
  const isWeekendBreakAffected = Boolean(telemetry?.isWeekendNow && weekdayCount > 0);

  return (
    <section className={styles.panel} aria-label="Working-Day Schedule Calendar Breakdown">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <CalendarDays className="h-4 w-4 text-amber-400" />
          <h2 className="text-sm font-bold text-slate-100">
            Working-Day Yield Schedule &amp; Calendar Breakdown{' '}
            <span className="text-xs font-normal text-slate-400">
              ({telemetry?.businessTimezone || 'Asia/Kolkata'} · 12:00 PM IST Mon–Fri)
            </span>
          </h2>
        </div>

        {isWeekendBreakAffected ? (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/35 bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-amber-300">
            Weekend Break (Mon–Fri Paused · Resumes Monday)
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300">
            {telemetry?.isWeekendNow
              ? 'Weekend · Daily (Mon–Sun) Plans Active'
              : 'Weekday Distribution Window Active'}
          </span>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-8">
        <div>
          <div className="text-[11px] text-slate-400">Total Duration</div>
          <div className="mt-0.5 font-mono text-sm font-bold text-slate-100 tabular-nums">
            {s?.totalCalendarDays ?? 0} cal. days
          </div>
        </div>

        <div>
          <div className="text-[11px] text-slate-400">Eligible Days</div>
          <div className="mt-0.5 font-mono text-sm font-bold text-emerald-400 tabular-nums">
            {s?.totalEligibleDays ?? 0} days
          </div>
        </div>

        <div>
          <div className="text-[11px] text-slate-400">Completed Days</div>
          <div className="mt-0.5 font-mono text-sm font-bold text-sky-300 tabular-nums">
            {s?.completedEligibleDays ?? 0} days
          </div>
        </div>

        <div>
          <div className="text-[11px] text-slate-400">Remaining Days</div>
          <div className="mt-0.5 font-mono text-sm font-bold text-amber-300 tabular-nums">
            {s?.remainingEligibleDays ?? 0} days
          </div>
        </div>

        <div>
          <div className="text-[11px] text-slate-400">Excluded Weekends</div>
          <div className="mt-0.5 font-mono text-sm font-bold text-slate-200 tabular-nums">
            {s?.excludedWeekendDays ?? 0} days
          </div>
        </div>

        <div>
          <div className="text-[11px] text-slate-400">Plan Mix</div>
          <div className="mt-0.5 font-mono text-xs font-bold text-slate-100">
            {weekdayCount} Mon–Fri · {dailyCount} Daily
          </div>
        </div>

        <div>
          <div className="text-[11px] text-slate-400">Last Credit</div>
          <div className="mt-0.5 font-mono text-xs font-semibold text-slate-200 tabular-nums">
            {telemetry?.lastSuccessfulCreditAt
              ? formatIstDateTime(telemetry.lastSuccessfulCreditAt)
              : 'None yet'}
          </div>
        </div>

        <div>
          <div className="text-[11px] text-slate-400">Next Scheduled</div>
          <div className="mt-0.5 font-mono text-xs font-semibold text-amber-300 tabular-nums">
            {telemetry?.nextScheduledCreditAt
              ? formatIstDateTime(telemetry.nextScheduledCreditAt)
              : '—'}
          </div>
        </div>
      </div>
    </section>
  );
}
