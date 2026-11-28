'use client';

import * as React from 'react';
import Link from 'next/link';
import { ArrowDownToLine, ArrowUpFromLine, Eye, EyeOff, TrendingUp } from 'lucide-react';
import { cn, formatUsdt } from '@navrix/ui';
import { useUiStore } from '../../../../store/ui-store';

function PortfolioHeroComponent({ overview }) {
  const balanceHidden = useUiStore((s) => s.balanceHidden);
  const toggleBalanceHidden = useUiStore((s) => s.toggleBalanceHidden);

  const portfolioNum = Number(overview?.portfolioValue ?? 0);
  const earningsNum = Number(overview?.totalEarnings ?? 0);
  const returnPct = Number(overview?.overallReturnPct ?? 0);
  const isPositive = earningsNum >= 0;

  const updatedLabel = React.useMemo(() => {
    if (!overview?.lastUpdatedAt) return 'Synced just now';
    const d = new Date(overview.lastUpdatedAt);
    return Number.isNaN(d.getTime())
      ? 'Synced'
      : `Updated ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
  }, [overview?.lastUpdatedAt]);

  return (
    <section
      data-tour="vault-balances"
      className="relative overflow-hidden rounded-2xl border border-amber-500/20 bg-gradient-to-br from-[#12151f] via-[#0d1017] to-[#0a0c10] px-5 py-5 sm:px-7 sm:py-6"
    >
      {/* Subtle static SVG golden wave mesh — zero heavy GPU blur loops */}
      <svg
        aria-hidden="true"
        viewBox="0 0 800 220"
        preserveAspectRatio="none"
        className="pointer-events-none absolute inset-y-0 right-0 h-full w-full sm:w-3/4 opacity-55"
      >
        <defs>
          <linearGradient id="nvHeroWaveFill" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#F5B82E" stopOpacity="0.18" />
            <stop offset="55%" stopColor="#F5B82E" stopOpacity="0.06" />
            <stop offset="100%" stopColor="#F5B82E" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="nvHeroWaveStroke" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#F5B82E" stopOpacity="0" />
            <stop offset="50%" stopColor="#F5B82E" stopOpacity="0.5" />
            <stop offset="100%" stopColor="#FBBF24" stopOpacity="0.15" />
          </linearGradient>
        </defs>
        <path
          d="M140,220 C280,145 360,185 490,95 C590,26 690,42 800,18 L800,220 Z"
          fill="url(#nvHeroWaveFill)"
        />
        <path
          d="M140,220 C280,145 360,185 490,95 C590,26 690,42 800,18"
          fill="none"
          stroke="url(#nvHeroWaveStroke)"
          strokeWidth="1.5"
        />
        <path
          d="M230,220 C370,165 440,192 565,122 C655,70 730,80 800,56"
          fill="none"
          stroke="url(#nvHeroWaveStroke)"
          strokeWidth="1"
          strokeDasharray="3 4"
        />
      </svg>

      <div className="relative z-10 flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            <span>Your Investment Portfolio</span>
            <button
              type="button"
              onClick={toggleBalanceHidden}
              className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] font-medium normal-case tracking-normal text-slate-300 transition-colors hover:border-amber-400/35 hover:text-amber-300"
              aria-label={balanceHidden ? 'Show balances' : 'Hide balances'}
            >
              {balanceHidden ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
              <span>{balanceHidden ? 'Show' : 'Hide'}</span>
            </button>
            <span className="text-[10px] font-normal normal-case tracking-normal text-slate-500">
              {updatedLabel}
            </span>
          </div>

          <div className="mt-2 flex flex-wrap items-baseline gap-3">
            <div className="text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-50 tabular-nums">
              {balanceHidden ? '••••••' : formatUsdt(portfolioNum)}{' '}
              <span className="text-base sm:text-lg font-semibold text-slate-400">USDT</span>
            </div>

            <span
              className={cn(
                'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold tabular-nums',
                isPositive
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
                  : 'border-rose-500/30 bg-rose-500/10 text-rose-400',
              )}
            >
              {balanceHidden
                ? '•••• USDT (••%)'
                : `${isPositive ? '+' : ''}${formatUsdt(earningsNum)} USDT (${isPositive ? '+' : ''}${returnPct.toFixed(2)}%)`}
            </span>
          </div>

          <p className="mt-1.5 text-xs text-slate-400">
            Confirmed available balance and active invested capital across your account
          </p>
        </div>

        <div className="grid grid-cols-3 gap-2.5 sm:flex sm:flex-wrap sm:items-center">
          <Link
            href="/deposit"
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-[#f5b82e] via-[#fbbf24] to-[#d99b1e] px-4 py-2.5 text-xs sm:text-sm font-bold text-[#07080b] shadow-sm transition-transform duration-150 hover:-translate-y-0.5"
          >
            <ArrowDownToLine className="h-4 w-4 shrink-0" />
            <span>Deposit</span>
          </Link>
          <Link
            href="/withdraw"
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.04] px-4 py-2.5 text-xs sm:text-sm font-semibold text-slate-100 transition-colors hover:border-white/25 hover:bg-white/[0.08]"
          >
            <ArrowUpFromLine className="h-4 w-4 shrink-0 text-slate-300" />
            <span>Withdraw</span>
          </Link>
          <Link
            href="/plans"
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-amber-400/35 bg-amber-500/10 px-4 py-2.5 text-xs sm:text-sm font-semibold text-amber-300 transition-colors hover:border-amber-400/60 hover:bg-amber-500/15"
          >
            <TrendingUp className="h-4 w-4 shrink-0 text-amber-400" />
            <span>Invest Now</span>
          </Link>
        </div>
      </div>
    </section>
  );
}

export const PortfolioHero = React.memo(PortfolioHeroComponent);
