'use client';

import * as React from 'react';
import { Bar, BarChart, Cell, ResponsiveContainer, Tooltip, XAxis } from 'recharts';
import { Coins } from 'lucide-react';
import { cn, formatUsdt } from '@navrix/ui';
import { useUiStore } from '../../../../store/ui-store';

function DailyYieldSummaryCardComponent({ overview }) {
  const balanceHidden = useUiStore((s) => s.balanceHidden);
  const summary = overview?.dailyYieldSummary;
  const bars = React.useMemo(() => summary?.sevenDayBars || [], [summary]);

  const statusMeta = React.useMemo(() => {
    const s = summary?.processingStatus;
    if (s === 'WEEKEND_BREAK') {
      return {
        label: 'Weekend Break · Resumes Mon',
        cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
      };
    }
    if (s === 'ACTIVE') {
      return {
        label: 'Credited Today',
        cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
      };
    }
    if (s === 'SCHEDULED') {
      return { label: 'Scheduled (Mon–Fri)', cls: 'bg-sky-500/15 text-sky-300 border-sky-500/30' };
    }
    return { label: 'No Active Plans', cls: 'bg-white/[0.06] text-slate-400 border-white/10' };
  }, [summary?.processingStatus]);

  const statTiles = [
    { label: 'Today', val: Number(summary?.todayYield ?? 0) },
    { label: 'Yesterday', val: Number(summary?.yesterdayYield ?? 0) },
    { label: 'This Week', val: Number(summary?.weekYield ?? 0) },
    { label: 'This Month', val: Number(summary?.monthYield ?? 0) },
  ];

  return (
    <section className="flex flex-col justify-between rounded-2xl border border-white/[0.07] bg-[#0e1118] p-5">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold text-slate-100">
              <Coins className="h-4 w-4 text-amber-400" />
              <span>Daily Yield Summary</span>
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Yield Schedule: {summary?.yieldScheduleLabel || 'Monday–Friday'} · 7-day realised
              history
            </p>
          </div>
          <span
            className={cn(
              'rounded-full border px-2.5 py-0.5 text-[10px] font-semibold',
              statusMeta.cls,
            )}
          >
            {statusMeta.label}
          </span>
        </div>

        {summary?.isWeekendNow ? (
          <div className="mt-3 rounded-xl border border-amber-500/25 bg-amber-500/[0.06] px-3 py-2 text-[11px] font-medium text-amber-200">
            Weekend Break – Yield credits resume on Monday.
          </div>
        ) : null}

        <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          {statTiles.map((tile) => (
            <div
              key={tile.label}
              className="rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2.5 tabular-nums"
            >
              <div className="text-[10px] font-medium uppercase tracking-wider text-slate-500">
                {tile.label}
              </div>
              <div
                className={cn(
                  'mt-1 text-sm font-bold',
                  tile.val > 0
                    ? 'text-emerald-400'
                    : tile.val < 0
                      ? 'text-rose-400'
                      : 'text-slate-200',
                )}
              >
                {balanceHidden ? '••••' : `${tile.val > 0 ? '+' : ''}${formatUsdt(tile.val)}`}
              </div>
              <div className="text-[10px] text-slate-500">USDT</div>
            </div>
          ))}
        </div>

        <div className="mt-4 h-[116px] w-full">
          {bars.length === 0 ? (
            <div className="flex h-full items-center justify-center rounded-xl border border-dashed border-white/10 text-xs text-slate-500">
              No daily yield transactions recorded in the last 7 days.
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={bars} margin={{ top: 6, right: 4, left: 4, bottom: 0 }}>
                <XAxis
                  dataKey="label"
                  stroke="#64748b"
                  fontSize={10}
                  tickLine={false}
                  axisLine={false}
                />
                <Tooltip
                  cursor={{ fill: 'rgba(255,255,255,0.03)' }}
                  contentStyle={{
                    backgroundColor: '#0f131d',
                    borderColor: 'rgba(255,255,255,0.12)',
                    borderRadius: '10px',
                    fontSize: '11px',
                  }}
                  formatter={(val) => [
                    `${Number(val) >= 0 ? '+' : ''}${formatUsdt(val)} USDT`,
                    'Daily Yield',
                  ]}
                />
                <Bar
                  dataKey="amount"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={24}
                  isAnimationActive={false}
                >
                  {bars.map((b) => (
                    <Cell
                      key={b.date}
                      fill={
                        b.amount > 0
                          ? '#10b981'
                          : b.amount < 0
                            ? '#f43f5e'
                            : 'rgba(148,163,184,0.22)'
                      }
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-3 text-[11px] text-slate-400">
        <span>
          Last Credit:{' '}
          <strong className="font-medium text-slate-200">
            {summary?.lastCreditedAt
              ? `${new Date(summary.lastCreditedAt).toLocaleString('en-US', {
                  timeZone: 'Asia/Kolkata',
                  month: 'short',
                  day: 'numeric',
                  year: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                  hour12: true,
                })} IST`
              : 'Not credited yet'}
          </strong>
        </span>
        <span>
          Next Run:{' '}
          <strong className="font-medium text-slate-200">
            {summary?.nextScheduledAt
              ? `${new Date(summary.nextScheduledAt).toLocaleString('en-US', {
                  timeZone: 'Asia/Kolkata',
                  month: 'short',
                  day: 'numeric',
                  year: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                  hour12: true,
                })} IST`
              : '—'}
          </strong>
        </span>
      </div>
    </section>
  );
}

export const DailyYieldSummaryCard = React.memo(DailyYieldSummaryCardComponent);
