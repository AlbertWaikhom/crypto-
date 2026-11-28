'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  ArrowDownToLine,
  ArrowRight,
  ArrowUpFromLine,
  Briefcase,
  CheckCircle2,
  Coins,
  History,
} from 'lucide-react';
import { cn, formatUsdt, StatusBadge } from '@navrix/ui';
import { useUiStore } from '../../../../store/ui-store';

const ACTIVITY_FILTERS = [
  { id: 'all', label: 'All Activity' },
  { id: 'deposits', label: 'Deposits' },
  { id: 'withdrawals', label: 'Withdrawals' },
  { id: 'yields', label: 'Yield Credits' },
  { id: 'investments', label: 'Investments' },
  { id: 'settlements', label: 'Settlements' },
];

function getCategoryIcon(category) {
  switch (category) {
    case 'deposits':
      return { Icon: ArrowDownToLine, cls: 'text-sky-400 bg-sky-500/10 border-sky-500/20' };
    case 'withdrawals':
      return { Icon: ArrowUpFromLine, cls: 'text-slate-300 bg-white/[0.06] border-white/10' };
    case 'yields':
      return { Icon: Coins, cls: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20' };
    case 'settlements':
      return {
        Icon: CheckCircle2,
        cls: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20',
      };
    default:
      return { Icon: Briefcase, cls: 'text-amber-400 bg-amber-500/10 border-amber-500/20' };
  }
}

function RecentActivityPanelComponent({ activity, filter, onFilterChange, isFetching }) {
  const balanceHidden = useUiStore((s) => s.balanceHidden);
  const items = React.useMemo(() => activity?.items || [], [activity]);

  return (
    <section className="rounded-2xl border border-white/[0.07] bg-[#0e1118] p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-base font-bold text-slate-100">
            <History className="h-4 w-4 text-amber-400" />
            <span>Recent Activity</span>
          </h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Latest deposits, withdrawals, yield credits and settlements
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex flex-wrap rounded-lg border border-white/10 bg-[#080a0f] p-0.5">
            {ACTIVITY_FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => onFilterChange(f.id)}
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
            href="/transactions"
            className="inline-flex items-center gap-1 text-xs font-semibold text-amber-400 hover:text-amber-300"
          >
            <span>View All Transactions</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>

      <div className={cn('mt-4 transition-opacity', isFetching && 'opacity-70')}>
        {items.length === 0 ? (
          <div className="rounded-xl border border-dashed border-white/10 bg-white/[0.015] px-4 py-8 text-center text-xs text-slate-400">
            No transactions recorded for this category yet.
          </div>
        ) : (
          <div className="divide-y divide-white/[0.05] rounded-xl border border-white/[0.06] bg-white/[0.015]">
            {items.map((tx) => {
              const { Icon, cls } = getCategoryIcon(tx.category);
              const sign = tx.direction === 'CREDIT' ? '+' : tx.direction === 'DEBIT' ? '-' : '';
              const amtTone =
                tx.direction === 'CREDIT'
                  ? 'text-emerald-400'
                  : tx.direction === 'DEBIT'
                    ? 'text-rose-400'
                    : 'text-slate-200';

              return (
                <Link
                  key={`${tx.category}-${tx.uid}`}
                  href={tx.href || '/transactions'}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-white/[0.03]"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className={cn(
                        'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border',
                        cls,
                      )}
                    >
                      <Icon className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold text-slate-100">
                        {tx.typeLabel}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                        <span className="font-mono text-amber-400/80">{tx.uid}</span>
                        <span>·</span>
                        <span>{new Date(tx.createdAt).toLocaleString()}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <span className={cn('text-xs sm:text-sm font-bold tabular-nums', amtTone)}>
                      {balanceHidden
                        ? '••••'
                        : `${sign}${formatUsdt(tx.amount)} ${tx.asset || 'USDT'}`}
                    </span>
                    <StatusBadge status={tx.status} />
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}

export const RecentActivityPanel = React.memo(RecentActivityPanelComponent);
