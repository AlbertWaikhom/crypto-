'use client';

import * as React from 'react';
import Link from 'next/link';
import { ArrowRight, Briefcase, ExternalLink } from 'lucide-react';
import { cn, formatUsdt, StatusBadge } from '@navrix/ui';
import { useUiStore } from '../../../../store/ui-store';

const FILTERS = [
  { id: 'ALL', label: 'All Investments' },
  { id: 'ACTIVE', label: 'Active' },
  { id: 'MATURED', label: 'Matured' },
  { id: 'COMPLETED', label: 'Completed' },
];

function DashboardInvestmentsSectionComponent({ overview }) {
  const [filter, setFilter] = React.useState('ALL');
  const balanceHidden = useUiStore((s) => s.balanceHidden);

  const allItems = React.useMemo(() => overview?.recentInvestments || [], [overview]);
  const filtered = React.useMemo(() => {
    const base = filter === 'ALL' ? allItems : allItems.filter((item) => item.status === filter);
    return base.slice(0, 4);
  }, [allItems, filter]);

  return (
    <section className="rounded-2xl border border-white/[0.07] bg-[#0e1118] p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-base font-bold text-slate-100">
            <Briefcase className="h-4 w-4 text-amber-400" />
            <span>My Investments</span>
          </h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Active and recent period positions ({overview?.totalInvestmentsCount ?? allItems.length}{' '}
            total)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex flex-wrap rounded-lg border border-white/10 bg-[#080a0f] p-0.5">
            {FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilter(f.id)}
                className={cn(
                  'rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors',
                  filter === f.id
                    ? 'bg-gradient-to-r from-[#f5b82e] to-[#d99b1e] font-semibold text-[#07080b]'
                    : 'text-slate-400 hover:text-slate-200',
                )}
              >
                {f.label}
              </button>
            ))}
          </div>

          <Link
            href="/investments"
            className="inline-flex items-center gap-1 text-xs font-semibold text-amber-400 hover:text-amber-300"
          >
            <span>View All Investments</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="mt-4 flex flex-col items-center justify-center rounded-xl border border-dashed border-white/10 bg-white/[0.015] px-4 py-8 text-center">
          <p className="text-sm font-semibold text-slate-200">
            {filter === 'ALL'
              ? 'No active investments yet'
              : `No ${filter.toLowerCase()} investments found`}
          </p>
          <p className="mt-1 max-w-md text-xs text-slate-400">
            Explore period-based investment plans with automated daily yield distribution.
          </p>
          <Link
            href="/plans"
            className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#f5b82e] to-[#d99b1e] px-4 py-2 text-xs font-bold text-[#07080b]"
          >
            Explore Investment Plans
          </Link>
        </div>
      ) : (
        <>
          {/* Desktop Responsive Table */}
          <div className="mt-4 hidden md:block overflow-x-auto">
            <table className="w-full min-w-[820px] text-left text-xs">
              <thead>
                <tr className="border-b border-white/[0.07] text-[11px] uppercase tracking-wider text-slate-500">
                  <th className="pb-2.5 pr-4 font-semibold">Investment Plan</th>
                  <th className="pb-2.5 pr-4 font-semibold">Principal</th>
                  <th className="pb-2.5 pr-4 font-semibold">Target Return</th>
                  <th className="pb-2.5 pr-4 font-semibold">Earnings / Today</th>
                  <th className="pb-2.5 pr-4 font-semibold">Period &amp; Maturity</th>
                  <th className="pb-2.5 pr-4 font-semibold">Progress</th>
                  <th className="pb-2.5 pr-4 font-semibold">Status</th>
                  <th className="pb-2.5 text-right font-semibold">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {filtered.map((inv) => {
                  const accrued = Number(inv.accruedEarnings || 0);
                  const todayY = Number(inv.todayYield || 0);
                  const returnLabel =
                    inv.indicativeMinRate &&
                    inv.indicativeMaxRate &&
                    Number(inv.indicativeMaxRate) > Number(inv.indicativeMinRate)
                      ? `${Number(inv.indicativeMinRate).toFixed(1)}%–${Number(inv.indicativeMaxRate).toFixed(1)}%`
                      : `${Number(inv.totalReturnRate || 0).toFixed(2)}%`;

                  return (
                    <tr key={inv.investmentUid} className="hover:bg-white/[0.02] transition-colors">
                      <td className="py-3 pr-4">
                        <div className="font-semibold text-slate-100">{inv.planName}</div>
                        <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                          <span className="font-mono text-[11px] text-amber-400/90">
                            {inv.investmentUid}
                          </span>
                          <span className="rounded bg-white/[0.05] px-1.5 py-0.5 text-[9px] font-medium text-slate-400">
                            {inv.yieldSchedule === 'EVERY_DAY' ? 'Daily (Mon–Sun)' : 'Mon–Fri'}
                          </span>
                        </div>
                      </td>
                      <td className="py-3 pr-4 font-semibold text-slate-100 tabular-nums">
                        {balanceHidden ? '•••• USDT' : `${formatUsdt(inv.principalAmount)} USDT`}
                      </td>
                      <td className="py-3 pr-4 font-semibold text-emerald-400 tabular-nums">
                        {returnLabel}
                      </td>
                      <td className="py-3 pr-4 tabular-nums">
                        <div
                          className={cn(
                            'font-semibold',
                            accrued < 0 ? 'text-rose-400' : 'text-emerald-400',
                          )}
                        >
                          {balanceHidden
                            ? '••••'
                            : `${accrued >= 0 ? '+' : ''}${formatUsdt(accrued)} USDT`}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          Today:{' '}
                          <span
                            className={
                              todayY > 0
                                ? 'text-emerald-400'
                                : todayY < 0
                                  ? 'text-rose-400'
                                  : 'text-slate-400'
                            }
                          >
                            {balanceHidden ? '••' : `${todayY > 0 ? '+' : ''}${formatUsdt(todayY)}`}
                          </span>
                        </div>
                      </td>
                      <td className="py-3 pr-4 text-slate-300 tabular-nums">
                        <div>
                          {new Date(inv.startDate).toLocaleDateString()} →{' '}
                          {new Date(inv.maturityDate).toLocaleDateString()}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {inv.remainingEligibleDays !== undefined
                            ? `${inv.remainingEligibleDays}/${inv.totalEligibleDays} eligible yield days left`
                            : inv.remainingDays > 0
                              ? `${inv.remainingDays} days remaining`
                              : 'Term ended'}
                        </div>
                      </td>
                      <td className="py-3 pr-4">
                        <div className="flex items-center gap-2">
                          <div className="h-1.5 w-20 overflow-hidden rounded-full bg-white/10">
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-[#f5b82e] to-emerald-400"
                              style={{ width: `${inv.completionPct}%` }}
                            />
                          </div>
                          <span className="text-[11px] font-medium text-slate-400 tabular-nums">
                            {inv.completionPct}%
                          </span>
                        </div>
                      </td>
                      <td className="py-3 pr-4">
                        <StatusBadge status={inv.status} />
                      </td>
                      <td className="py-3 text-right">
                        <Link
                          href={`/investments/${inv.investmentUid}`}
                          className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:border-amber-400/40 hover:text-amber-300"
                        >
                          <span>View Details</span>
                          <ExternalLink className="h-3 w-3" />
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile Responsive Cards */}
          <div className="mt-4 grid grid-cols-1 gap-3 md:hidden">
            {filtered.map((inv) => {
              const accrued = Number(inv.accruedEarnings || 0);
              return (
                <div
                  key={inv.investmentUid}
                  className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3.5 space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold text-slate-100">
                        {inv.planName}
                      </div>
                      <div className="font-mono text-[11px] text-amber-400">
                        {inv.investmentUid}
                      </div>
                    </div>
                    <StatusBadge status={inv.status} />
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-xs tabular-nums">
                    <div>
                      <div className="text-[10px] text-slate-500">Principal</div>
                      <div className="font-semibold text-slate-100">
                        {balanceHidden ? '••••' : `${formatUsdt(inv.principalAmount)} USDT`}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-500">Accrued Earnings</div>
                      <div
                        className={cn(
                          'font-semibold',
                          accrued < 0 ? 'text-rose-400' : 'text-emerald-400',
                        )}
                      >
                        {balanceHidden
                          ? '••••'
                          : `${accrued >= 0 ? '+' : ''}${formatUsdt(accrued)} USDT`}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-500">Maturity Date</div>
                      <div className="text-slate-300">
                        {new Date(inv.maturityDate).toLocaleDateString()}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-500">Remaining</div>
                      <div className="text-slate-300">
                        {inv.remainingDays > 0 ? `${inv.remainingDays} days` : 'Completed'}
                      </div>
                    </div>
                  </div>

                  <div>
                    <div className="mb-1 flex items-center justify-between text-[11px] text-slate-400">
                      <span>Completion</span>
                      <span className="tabular-nums">{inv.completionPct}%</span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-[#f5b82e] to-emerald-400"
                        style={{ width: `${inv.completionPct}%` }}
                      />
                    </div>
                  </div>

                  <Link
                    href={`/investments/${inv.investmentUid}`}
                    className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] py-2 text-xs font-semibold text-amber-300"
                  >
                    <span>View Details</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </Link>
                </div>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}

export const DashboardInvestmentsSection = React.memo(DashboardInvestmentsSectionComponent);
