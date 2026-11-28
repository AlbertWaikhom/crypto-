'use client';

import * as React from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BarChart3 } from 'lucide-react';
import { cn, formatUsdt } from '@navrix/ui';
import { useUiStore } from '../../../../store/ui-store';

const CHART_MODES = [
  { id: 'value', label: 'Portfolio Value' },
  { id: 'earnings', label: 'Investment Earnings' },
  { id: 'yield', label: 'Daily Yield' },
];

const RANGE_OPTIONS = [
  { id: '7d', label: '7D' },
  { id: '30d', label: '30D' },
  { id: '90d', label: '90D' },
  { id: '1y', label: '1Y' },
  { id: 'all', label: 'ALL' },
];

function CustomPerformanceTooltip({ active, payload, mode }) {
  if (!active || !payload || !payload.length) return null;
  const pt = payload[0]?.payload;
  if (!pt) return null;

  return (
    <div className="rounded-xl border border-white/15 bg-[#0f131d] px-3 py-2.5 text-xs shadow-2xl">
      <div className="font-semibold text-slate-200">{pt.date}</div>
      <div className="mt-1.5 space-y-1 tabular-nums">
        {mode === 'value' ? (
          <div className="flex items-center justify-between gap-4">
            <span className="text-slate-400">Portfolio Value</span>
            <span className="font-bold text-amber-300">{formatUsdt(pt.portfolioValue)} USDT</span>
          </div>
        ) : null}
        {mode === 'earnings' ? (
          <div className="flex items-center justify-between gap-4">
            <span className="text-slate-400">Cumulative Earnings</span>
            <span
              className={cn(
                'font-bold',
                pt.accumulatedEarnings < 0 ? 'text-rose-400' : 'text-emerald-400',
              )}
            >
              {pt.accumulatedEarnings >= 0 ? '+' : ''}
              {formatUsdt(pt.accumulatedEarnings)} USDT
            </span>
          </div>
        ) : null}
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-400">Daily Yield</span>
          <span
            className={cn(
              'font-semibold',
              pt.dailyYield > 0
                ? 'text-emerald-400'
                : pt.dailyYield < 0
                  ? 'text-rose-400'
                  : 'text-slate-300',
            )}
          >
            {pt.dailyYield > 0 ? '+' : ''}
            {formatUsdt(pt.dailyYield)} USDT
          </span>
        </div>
        {pt.depositAmount > 0 ? (
          <div className="flex items-center justify-between gap-4">
            <span className="text-slate-400">Deposit Confirmed</span>
            <span className="font-semibold text-sky-400">+{formatUsdt(pt.depositAmount)} USDT</span>
          </div>
        ) : null}
        {pt.withdrawalAmount > 0 ? (
          <div className="flex items-center justify-between gap-4">
            <span className="text-slate-400">Withdrawal</span>
            <span className="font-semibold text-rose-400">
              -{formatUsdt(pt.withdrawalAmount)} USDT
            </span>
          </div>
        ) : null}
        {pt.adjustmentAmount !== 0 ? (
          <div className="flex items-center justify-between gap-4">
            <span className="text-slate-400">Ledger Adjustment</span>
            <span className="font-semibold text-rose-400">
              {formatUsdt(pt.adjustmentAmount)} USDT
            </span>
          </div>
        ) : null}
        {pt.isWeekend ? (
          <div className="mt-1 border-t border-white/10 pt-1 text-[10px] text-amber-300/90">
            Weekend Break – Yield credits resume Monday
          </div>
        ) : null}
      </div>
    </div>
  );
}

function InvestmentPerformanceChartComponent({ performance, range, onRangeChange, isFetching }) {
  const [mode, setMode] = React.useState('value');
  const balanceHidden = useUiStore((s) => s.balanceHidden);

  const series = React.useMemo(() => performance?.series || [], [performance]);
  const portfolioVal = Number(performance?.portfolioValue ?? 0);
  const totalReturn = Number(performance?.totalRealisedReturn ?? 0);
  const returnPct = Number(performance?.realisedReturnPct ?? 0);

  return (
    <section className="flex flex-col rounded-2xl border border-white/[0.07] bg-[#0e1118] p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-base font-bold text-slate-100">
            <BarChart3 className="h-4 w-4 text-amber-400" />
            <span>Investment Performance</span>
          </h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Historical balance trajectory and recorded daily yield allocations
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-white/10 bg-[#080a0f] p-0.5">
            {RANGE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onRangeChange(opt.id)}
                className={cn(
                  'rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors',
                  range === opt.id
                    ? 'bg-gradient-to-r from-[#f5b82e] to-[#d99b1e] text-[#07080b]'
                    : 'text-slate-400 hover:text-slate-200',
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Mode Switcher & Summary Figures */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] pb-3.5">
        <div className="flex flex-wrap items-center gap-5 tabular-nums">
          <div>
            <div className="text-[11px] text-slate-500">Portfolio Value</div>
            <div className="text-base font-bold text-slate-100">
              {balanceHidden ? '•••• USDT' : `${formatUsdt(portfolioVal)} USDT`}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500">Realised Return</div>
            <div
              className={cn(
                'text-base font-bold',
                totalReturn >= 0 ? 'text-emerald-400' : 'text-rose-400',
              )}
            >
              {balanceHidden
                ? '•••• USDT'
                : `${totalReturn >= 0 ? '+' : ''}${formatUsdt(totalReturn)} USDT`}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500">Return Rate</div>
            <div className="text-base font-bold text-slate-100">
              {balanceHidden ? '••%' : `${returnPct.toFixed(2)}%`}
            </div>
          </div>
        </div>

        <div className="inline-flex rounded-lg border border-white/10 bg-[#080a0f] p-0.5">
          {CHART_MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setMode(m.id)}
              className={cn(
                'rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors',
                mode === m.id
                  ? 'bg-white/10 text-amber-300 font-semibold'
                  : 'text-slate-400 hover:text-slate-200',
              )}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>

      {/* Lightweight Chart Canvas */}
      <div className={cn('mt-4 h-[230px] w-full transition-opacity', isFetching && 'opacity-70')}>
        {series.length === 0 ? (
          <div className="flex h-full items-center justify-center rounded-xl border border-dashed border-white/10 text-xs text-slate-400">
            No confirmed financial history recorded in this timeframe yet.
          </div>
        ) : mode === 'yield' ? (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={series} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
              <CartesianGrid
                strokeDasharray="3 3"
                vertical={false}
                stroke="rgba(148,163,184,0.08)"
              />
              <XAxis
                dataKey="label"
                stroke="#64748b"
                fontSize={10}
                tickLine={false}
                axisLine={false}
                minTickGap={18}
              />
              <YAxis stroke="#64748b" fontSize={10} tickLine={false} axisLine={false} />
              <Tooltip content={<CustomPerformanceTooltip mode={mode} />} />
              <Bar
                dataKey="dailyYield"
                radius={[4, 4, 0, 0]}
                maxBarSize={18}
                isAnimationActive={false}
              >
                {series.map((entry, idx) => (
                  <Cell
                    key={`bar-${entry.date}-${idx}`}
                    fill={entry.dailyYield < 0 ? '#f43f5e' : '#10b981'}
                  />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={series} margin={{ top: 8, right: 8, left: -14, bottom: 0 }}>
              <defs>
                <linearGradient id="nvPerfGoldArea" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#F5B82E" stopOpacity={0.32} />
                  <stop offset="95%" stopColor="#F5B82E" stopOpacity={0} />
                </linearGradient>
                <linearGradient id="nvPerfGreenArea" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#10B981" stopOpacity={0.28} />
                  <stop offset="95%" stopColor="#10B981" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid
                strokeDasharray="3 3"
                vertical={false}
                stroke="rgba(148,163,184,0.08)"
              />
              <XAxis
                dataKey="label"
                stroke="#64748b"
                fontSize={10}
                tickLine={false}
                axisLine={false}
                minTickGap={18}
              />
              <YAxis stroke="#64748b" fontSize={10} tickLine={false} axisLine={false} />
              <Tooltip content={<CustomPerformanceTooltip mode={mode} />} />
              <Area
                type="monotone"
                dataKey={mode === 'earnings' ? 'accumulatedEarnings' : 'portfolioValue'}
                stroke={mode === 'earnings' ? '#10B981' : '#F5B82E'}
                strokeWidth={2}
                fill={mode === 'earnings' ? 'url(#nvPerfGreenArea)' : 'url(#nvPerfGoldArea)'}
                activeDot={{ r: 4, strokeWidth: 0, fill: '#F5B82E' }}
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-emerald-400" /> Positive Yield
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-rose-400" /> Adjustments
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-sky-400" /> Confirmed Deposits
          </span>
        </div>
        <span>Deposits are tracked separately and excluded from earnings</span>
      </div>
    </section>
  );
}

export const InvestmentPerformanceChart = React.memo(InvestmentPerformanceChartComponent);
