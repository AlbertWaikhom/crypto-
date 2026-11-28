'use client';

import * as React from 'react';
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import { PieChart as PieIcon } from 'lucide-react';
import { formatUsdt } from '@navrix/ui';
import { useUiStore } from '../../../../store/ui-store';

function PortfolioAllocationPanelComponent({ overview }) {
  const balanceHidden = useUiStore((s) => s.balanceHidden);

  const portfolioNum = Number(overview?.portfolioValue ?? 0);
  const categories = React.useMemo(() => overview?.allocationSummary || [], [overview]);

  const chartSlices = React.useMemo(() => {
    const active = categories
      .map((c) => ({
        name: c.label,
        value: Math.max(0, Number(c.amount || 0)),
        color: c.color,
      }))
      .filter((s) => s.value > 0);
    if (active.length === 0) {
      return [
        { name: 'Zero Balance', value: 1, color: 'rgba(148, 163, 184, 0.16)', isEmpty: true },
      ];
    }
    return active;
  }, [categories]);

  return (
    <section className="flex flex-col justify-between rounded-2xl border border-white/[0.07] bg-[#0e1118] p-5">
      <div>
        <h2 className="flex items-center gap-2 text-base font-bold text-slate-100">
          <PieIcon className="h-4 w-4 text-amber-400" />
          <span>Portfolio Allocation</span>
        </h2>
        <p className="mt-0.5 text-xs text-slate-400">Mutually exclusive capital distribution</p>
      </div>

      <div className="my-4 flex flex-col items-center gap-4">
        <div className="relative h-[156px] w-[156px] shrink-0">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={chartSlices}
                dataKey="value"
                nameKey="name"
                innerRadius="68%"
                outerRadius="92%"
                paddingAngle={portfolioNum > 0 ? 3 : 0}
                stroke="none"
                isAnimationActive={false}
              >
                {chartSlices.map((entry) => (
                  <Cell key={entry.name} fill={entry.color} />
                ))}
              </Pie>
              {portfolioNum > 0 ? (
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0f131d',
                    borderColor: 'rgba(255,255,255,0.12)',
                    borderRadius: '10px',
                    fontSize: '11px',
                  }}
                  formatter={(v) => [`${formatUsdt(v)} USDT`, 'Balance']}
                />
              ) : null}
            </PieChart>
          </ResponsiveContainer>

          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              Portfolio
            </span>
            <span className="mt-0.5 text-sm font-extrabold text-slate-100 tabular-nums">
              {balanceHidden ? '••••' : formatUsdt(portfolioNum)}
            </span>
            <span className="text-[10px] font-semibold text-slate-400">USDT</span>
          </div>
        </div>

        <div className="w-full min-w-0 flex-1 space-y-2.5">
          {categories.length === 0 ? (
            <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3 text-xs text-slate-400">
              Deposit USDT to see your live balance distribution.
            </div>
          ) : (
            categories.map((cat) => (
              <div
                key={cat.key}
                className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2.5"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: cat.color }}
                  />
                  <span className="truncate text-xs font-medium text-slate-300">{cat.label}</span>
                </div>
                <div className="text-right shrink-0 tabular-nums">
                  <div className="text-xs font-bold text-slate-100">
                    {balanceHidden ? '••••' : `${formatUsdt(cat.amount)} USDT`}
                  </div>
                  <div className="text-[10px] text-slate-500">
                    {portfolioNum > 0 ? `${Number(cat.pct || 0).toFixed(2)}%` : '0.00%'}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      <p className="border-t border-white/[0.06] pt-3 text-[11px] leading-relaxed text-slate-500">
        Settled earnings credited to your Available Wallet Balance are included once without double
        counting.
      </p>
    </section>
  );
}

export const PortfolioAllocationPanel = React.memo(PortfolioAllocationPanelComponent);
