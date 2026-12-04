'use client';

import * as React from 'react';
import { ArrowUpFromLine, Eye, EyeOff } from 'lucide-react';
import { useUiStore } from '../../../../store/ui-store';

function WithdrawHeroComponent({ summary, selectedNetwork }) {
  const balanceHidden = useUiStore((s) => s.balanceHidden);
  const toggleBalanceHidden = useUiStore((s) => s.toggleBalanceHidden);

  const isPaused = Boolean(summary?.maintenanceMode || summary?.withdrawalsEnabled === false);
  const isWeekend = Boolean(summary?.weekendNotice?.isWeekend);
  const activeCount = Array.isArray(summary?.supportedNetworks)
    ? summary.supportedNetworks.filter((n) => n.isAvailableForWithdrawal !== false).length
    : 0;

  return (
    <section className="relative overflow-hidden rounded-2xl border border-amber-500/20 bg-gradient-to-br from-[#12151f] via-[#0d1017] to-[#0a0c10] px-5 py-4 sm:px-6 sm:py-5">
      {/* Subtle static SVG golden wave mesh matching the Portfolio hero */}
      <svg
        aria-hidden="true"
        viewBox="0 0 800 180"
        preserveAspectRatio="none"
        className="pointer-events-none absolute inset-y-0 right-0 h-full w-full sm:w-3/4 opacity-55"
      >
        <defs>
          <linearGradient id="nvWdrWaveFill" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#F5B82E" stopOpacity="0.18" />
            <stop offset="55%" stopColor="#F5B82E" stopOpacity="0.06" />
            <stop offset="100%" stopColor="#F5B82E" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="nvWdrWaveStroke" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#F5B82E" stopOpacity="0" />
            <stop offset="50%" stopColor="#F5B82E" stopOpacity="0.5" />
            <stop offset="100%" stopColor="#FBBF24" stopOpacity="0.16" />
          </linearGradient>
        </defs>
        <path
          d="M170,180 C300,120 390,152 515,76 C610,20 700,34 800,14 L800,180 Z"
          fill="url(#nvWdrWaveFill)"
        />
        <path
          d="M170,180 C300,120 390,152 515,76 C610,20 700,34 800,14"
          fill="none"
          stroke="url(#nvWdrWaveStroke)"
          strokeWidth="1.5"
        />
        <path
          d="M250,180 C385,135 460,158 585,98 C675,54 740,62 800,44"
          fill="none"
          stroke="url(#nvWdrWaveStroke)"
          strokeWidth="1"
          strokeDasharray="3 4"
        />
      </svg>

      <div className="relative z-10 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3.5 min-w-0">
          <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-amber-400/25 bg-amber-500/10 text-amber-400">
            <ArrowUpFromLine className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-50">
                Withdraw Funds
              </h1>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                  isPaused
                    ? 'border-amber-500/35 bg-amber-500/10 text-amber-300'
                    : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${isPaused ? 'bg-amber-400' : 'bg-emerald-400'}`}
                />
                {isPaused
                  ? 'Temporarily Paused'
                  : selectedNetwork
                    ? `${selectedNetwork.standardLabel} Active`
                    : isWeekend
                      ? '24/7 Payout Requests Active'
                      : `${activeCount || 1} Supported Networks Active`}
              </span>
            </div>
            <p className="mt-1 text-xs sm:text-sm text-slate-300 max-w-2xl">
              Securely withdraw your available earnings or unlocked investment capital to your
              registered external wallet.
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={toggleBalanceHidden}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:border-amber-400/40 hover:text-amber-300"
            aria-label={balanceHidden ? 'Show balances' : 'Hide balances'}
          >
            {balanceHidden ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
            <span>{balanceHidden ? 'Show Balances' : 'Hide Balances'}</span>
          </button>
        </div>
      </div>
    </section>
  );
}

export const WithdrawHero = React.memo(WithdrawHeroComponent);
