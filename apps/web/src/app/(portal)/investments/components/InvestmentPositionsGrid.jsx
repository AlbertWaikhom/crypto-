'use client';

import * as React from 'react';
import { ArrowRight, Calendar, Layers, Lock, Unlock } from 'lucide-react';
import { EmptyState, formatUsdt, StatusBadge } from '@navrix/ui';
import styles from '../investments.module.css';

export function formatPlanDisplayName(planName, durationDays) {
  const base = planName || 'Investment Plan';
  return /\(\d+\s*Days?\)/i.test(base) ? base : `${base} (${durationDays} Days)`;
}

export function computeInvestmentProgress(inv) {
  const startMs = new Date(inv.startDate).getTime();
  const endMs = new Date(inv.maturityDate).getTime();
  const nowMs = Date.now();
  const durationDays = Number(inv.plan?.durationDays ?? inv.termsSnapshot?.durationDays ?? 30);

  if (inv.status === 'COMPLETED' || inv.status === 'MATURED') {
    return { pct: 100, daysLeft: 0, elapsedDays: durationDays, durationDays };
  }
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    return { pct: 0, daysLeft: durationDays, elapsedDays: 0, durationDays };
  }
  const ratio = Math.max(0, Math.min(1, (nowMs - startMs) / (endMs - startMs)));
  const pct = Math.round(ratio * 100);
  const daysLeft = Math.max(0, Math.ceil((endMs - nowMs) / 86_400_000));
  const elapsedDays = Math.max(0, durationDays - daysLeft);
  return { pct, daysLeft, elapsedDays, durationDays };
}

export function InvestmentPositionsGrid({ investments = [], loading, onSelectInvestment }) {
  // Prioritize ACTIVE and MATURED first, showing up to 4 cards
  const prioritized = React.useMemo(() => {
    const rank = { ACTIVE: 0, MATURED: 1, COMPLETED: 2, CANCELLED: 3 };
    return [...investments]
      .sort((a, b) => (rank[a.status] ?? 9) - (rank[b.status] ?? 9))
      .slice(0, 4);
  }, [investments]);

  return (
    <section aria-label="My Investment Positions" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Layers className="h-4 w-4 text-amber-400" />
          <h2 className="text-base font-bold text-slate-100">My Investment Positions</h2>
        </div>
        <span className="text-xs text-slate-400">
          Your active and recent investment contracts. All records appear in the table below.
        </span>
      </div>

      {loading && prioritized.length === 0 ? (
        <div className={styles.positionsGrid}>
          {[1, 2].map((i) => (
            <div key={i} className={`${styles.panel} h-44 animate-pulse bg-white/[0.03]`} />
          ))}
        </div>
      ) : prioritized.length === 0 ? (
        <div className={styles.panel}>
          <EmptyState
            compact
            title="No Investment Positions Yet"
            description="Visit the Investment Plans page to allocate USDT into an automated period-based plan."
          />
        </div>
      ) : (
        <div className={styles.positionsGrid}>
          {prioritized.map((inv) => {
            const { pct, daysLeft, elapsedDays, durationDays } = computeInvestmentProgress(inv);
            const planName = inv.plan?.name || inv.termsSnapshot?.name || 'Investment Plan';
            const totalReturnPct = Number(inv.totalReturnRate || inv.interestRate || 0);
            const settled = Number(inv.accruedYieldNet ?? inv.interestAmount ?? 0);
            const expectedTotal = Number(
              inv.expectedTotalReturn && Number(inv.expectedTotalReturn) > 0
                ? inv.expectedTotalReturn
                : (Number(inv.principalAmount || 0) * totalReturnPct) / 100,
            );
            const remainingProj = Math.max(0, expectedTotal - settled);
            const isUnlocked = inv.status === 'COMPLETED';

            return (
              <div
                key={inv.investmentUid}
                className="flex flex-col justify-between rounded-2xl border border-white/[0.08] bg-[#0e1118] p-4 transition-colors hover:border-amber-400/35"
              >
                <div>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="font-mono text-xs font-bold text-amber-400">
                        {inv.investmentUid}
                      </span>
                      <h3 className="mt-0.5 text-sm sm:text-base font-bold text-slate-100 truncate">
                        {formatPlanDisplayName(planName, durationDays)}
                      </h3>
                    </div>
                    <StatusBadge status={inv.status} />
                  </div>

                  {/* Metrics Grid */}
                  <div className="mt-3.5 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                    <div>
                      <div className="text-[10px] uppercase tracking-wider text-slate-400">
                        Invested
                      </div>
                      <div className="mt-0.5 font-mono font-bold text-slate-100 tabular-nums">
                        {formatUsdt(inv.principalAmount)} USDT
                      </div>
                    </div>

                    <div>
                      <div className="text-[10px] uppercase tracking-wider text-slate-400">
                        {inv.status === 'ACTIVE' ? 'Settled / Target' : 'Settled Return'}
                      </div>
                      <div
                        className={`mt-0.5 font-mono font-bold tabular-nums ${
                          settled < 0 ? 'text-rose-400' : 'text-emerald-400'
                        }`}
                      >
                        {settled >= 0 ? '+' : ''}
                        {formatUsdt(settled)} USDT
                      </div>
                      <div className="text-[10px] text-slate-500 font-mono">
                        {totalReturnPct.toFixed(2)}% ({formatUsdt(expectedTotal)} target)
                      </div>
                    </div>

                    <div>
                      <div className="text-[10px] uppercase tracking-wider text-slate-400">
                        Maturity
                      </div>
                      <div className="mt-0.5 flex items-center gap-1 font-semibold text-slate-200">
                        <Calendar className="h-3 w-3 text-amber-400 shrink-0" />
                        <span>{new Date(inv.maturityDate).toLocaleDateString()}</span>
                      </div>
                      <div className="text-[10px] text-slate-500">
                        {inv.status === 'ACTIVE'
                          ? `${daysLeft}d remaining`
                          : inv.status === 'MATURED'
                            ? 'Settlement pending'
                            : 'Maturity reached'}
                      </div>
                    </div>

                    <div>
                      <div className="text-[10px] uppercase tracking-wider text-slate-400">
                        Progress
                      </div>
                      <div className="mt-0.5 flex items-center justify-between text-[11px] font-mono text-slate-200">
                        <span>{pct}%</span>
                        <span className="text-slate-400">
                          {elapsedDays}/{durationDays}d
                        </span>
                      </div>
                      <div className={`${styles.progressTrack} mt-1`}>
                        <div className={styles.progressFill} style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  </div>
                </div>

                {/* Footer Row */}
                <div className="mt-3.5 pt-3 border-t border-white/[0.06] flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className="inline-flex items-center gap-1.5 text-slate-400">
                    {isUnlocked ? (
                      <>
                        <Unlock className="h-3.5 w-3.5 text-emerald-400" />
                        <span>Capital unlocked · Principal settled</span>
                      </>
                    ) : (
                      <>
                        <Lock className="h-3.5 w-3.5 text-amber-400" />
                        <span>Locked · Remaining projected: {formatUsdt(remainingProj)} USDT</span>
                      </>
                    )}
                  </span>

                  <button
                    type="button"
                    onClick={() => onSelectInvestment(inv)}
                    className="inline-flex items-center gap-1 font-semibold text-amber-400 hover:text-amber-300 cursor-pointer"
                  >
                    <span>View Schedule</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
