'use client';

import * as React from 'react';
import {
  Area,
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Calendar, TrendingUp } from 'lucide-react';
import { EmptyState, formatUsdt } from '@navrix/ui';
import styles from '../investments.module.css';

const RANGES = [
  { id: '7d', label: '7D' },
  { id: '30d', label: '30D' },
  { id: '90d', label: '90D' },
  { id: 'ytd', label: 'YTD' },
  { id: 'all', label: 'All' },
];

export function InvestmentTrajectoryChart({
  series = [],
  range,
  dateFrom,
  dateTo,
  loading,
  onSelectRange,
  onChangeCustomDates,
}) {
  const [showCustomDates, setShowCustomDates] = React.useState(false);

  const hasData = series.length > 0;
  const hasFutureProjected = series.some((pt) => pt.projectedCumulative !== null && pt.isFuture);

  return (
    <section className={styles.panel}>
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between mb-3">
        <div>
          <h2 className="flex items-center gap-2 text-base font-bold text-slate-100">
            <TrendingUp className="h-4 w-4 text-amber-400" />
            <span>Portfolio Performance &amp; Yield Trajectory</span>
          </h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Cumulative settled returns, daily yield allocations, adjustments, and projected maturity
            path.
          </p>
        </div>

        {/* Range Controls & Custom Dates */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-white/[0.08] bg-[#07080b] p-1">
            {RANGES.map((r) => {
              const active = !dateFrom && range === r.id;
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => {
                    onChangeCustomDates('', '');
                    onSelectRange(r.id);
                  }}
                  className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                    active ? 'bg-amber-500 text-slate-950' : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {r.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setShowCustomDates((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium cursor-pointer transition-colors ${
              dateFrom || showCustomDates
                ? 'border-amber-400/50 bg-amber-500/10 text-amber-300'
                : 'border-white/[0.08] bg-[#07080b] text-slate-300 hover:border-white/20'
            }`}
          >
            <Calendar className="h-3.5 w-3.5" />
            <span>{dateFrom ? `${dateFrom} → ${dateTo || 'Now'}` : 'Custom Dates'}</span>
          </button>
        </div>
      </div>

      {showCustomDates ? (
        <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-white/[0.07] bg-[#07080b] p-2.5 text-xs">
          <span className="text-slate-400 font-medium">Custom Range:</span>
          <input
            type="date"
            aria-label="Chart start date"
            value={dateFrom}
            onChange={(e) => onChangeCustomDates(e.target.value, dateTo)}
            className="rounded-lg border border-white/[0.1] bg-[#0e1118] px-2.5 py-1 text-xs text-slate-200 focus:border-amber-400 focus:outline-none"
          />
          <span className="text-slate-500">to</span>
          <input
            type="date"
            aria-label="Chart end date"
            value={dateTo}
            onChange={(e) => onChangeCustomDates(dateFrom, e.target.value)}
            className="rounded-lg border border-white/[0.1] bg-[#0e1118] px-2.5 py-1 text-xs text-slate-200 focus:border-amber-400 focus:outline-none"
          />
          {dateFrom || dateTo ? (
            <button
              type="button"
              onClick={() => onChangeCustomDates('', '')}
              className="text-xs font-semibold text-amber-400 hover:underline ml-auto"
            >
              Clear
            </button>
          ) : null}
        </div>
      ) : null}

      {/* Legend */}
      <div className="mb-3 flex flex-wrap items-center gap-4 text-[11px]">
        <span className="inline-flex items-center gap-1.5 text-amber-300">
          <span className="h-2 w-2 rounded-full bg-[#F5B82E]" />
          Cumulative Settled
        </span>
        <span className="inline-flex items-center gap-1.5 text-emerald-400">
          <span className="h-2 w-2 rounded-full bg-emerald-400" />
          Daily Allocation
        </span>
        <span className="inline-flex items-center gap-1.5 text-rose-400">
          <span className="h-2 w-2 rounded-full bg-rose-400" />
          Adjustment
        </span>
        {hasFutureProjected ? (
          <span className="inline-flex items-center gap-1.5 text-slate-300">
            <span className="w-3 border-t-2 border-dashed border-amber-300/75" />
            Projected Return
          </span>
        ) : null}
      </div>

      {loading && !hasData ? (
        <div className="h-[245px] w-full animate-pulse rounded-xl bg-white/[0.04]" />
      ) : !hasData ? (
        <EmptyState
          compact
          title="No Settled Yield History Yet"
          description="Activate an investment plan to track live daily yield distributions and cumulative trajectory."
        />
      ) : (
        <div className="h-[250px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={series} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
              <defs>
                <linearGradient id="nvInvSettledFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#F5B82E" stopOpacity={0.32} />
                  <stop offset="95%" stopColor="#F5B82E" stopOpacity={0.0} />
                </linearGradient>
              </defs>
              <CartesianGrid
                strokeDasharray="3 3"
                vertical={false}
                stroke="rgba(148, 163, 184, 0.1)"
              />
              <XAxis
                dataKey="label"
                stroke="#64748b"
                fontSize={10}
                tickLine={false}
                axisLine={false}
              />
              <YAxis stroke="#64748b" fontSize={10} tickLine={false} axisLine={false} />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#0e1118',
                  borderColor: 'rgba(245, 184, 46, 0.35)',
                  borderRadius: '10px',
                  fontSize: '11px',
                }}
                labelFormatter={(lbl, payload) => {
                  const pt = payload?.[0]?.payload;
                  return pt?.date
                    ? `${pt.date}${pt.isWeekend ? ' · Weekend Pause' : pt.isFuture ? ' · Scheduled' : ''}`
                    : lbl;
                }}
                formatter={(value, name) => {
                  const num = Number(value);
                  const map = {
                    cumulativeSettled: 'Cumulative Settled',
                    projectedCumulative: 'Projected Return (Unsettled)',
                    dailySettled: 'Daily Allocation / Adjustment',
                  };
                  return [`${num >= 0 ? '+' : ''}${formatUsdt(num)} USDT`, map[name] || name];
                }}
              />
              <Bar
                dataKey="dailySettled"
                radius={[4, 4, 0, 0]}
                maxBarSize={16}
                isAnimationActive={false}
              >
                {series.map((entry, idx) => (
                  <Cell
                    key={`cell-${entry.date}-${idx}`}
                    fill={entry.dailySettled < 0 ? '#f43f5e' : '#10b981'}
                  />
                ))}
              </Bar>
              <Area
                type="monotone"
                dataKey="cumulativeSettled"
                stroke="#F5B82E"
                strokeWidth={2.2}
                fill="url(#nvInvSettledFill)"
                connectNulls={false}
                isAnimationActive={false}
              />
              <Line
                type="monotone"
                dataKey="projectedCumulative"
                stroke="#FBBF24"
                strokeOpacity={0.75}
                strokeWidth={1.75}
                strokeDasharray="5 4"
                dot={false}
                connectNulls
                isAnimationActive={false}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      )}
    </section>
  );
}
