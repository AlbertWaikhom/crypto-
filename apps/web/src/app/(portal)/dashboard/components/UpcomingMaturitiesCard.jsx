'use client';

import * as React from 'react';
import Link from 'next/link';
import { CalendarClock, Clock } from 'lucide-react';
import { cn, formatUsdt } from '@navrix/ui';
import { useUiStore } from '../../../../store/ui-store';

function UpcomingMaturitiesCardComponent({ overview }) {
  const balanceHidden = useUiStore((s) => s.balanceHidden);
  const items = React.useMemo(() => overview?.upcomingMaturities || [], [overview]);

  return (
    <section className="flex flex-col justify-between rounded-2xl border border-white/[0.07] bg-[#0e1118] p-5">
      <div>
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold text-slate-100">
              <CalendarClock className="h-4 w-4 text-amber-400" />
              <span>Upcoming Maturities</span>
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Nearest scheduled capital releases &amp; estimated settlements
            </p>
          </div>
          <Link
            href="/investments"
            className="text-xs font-semibold text-amber-400 hover:text-amber-300"
          >
            All Plans →
          </Link>
        </div>

        {items.length === 0 ? (
          <div className="mt-4 flex flex-col items-center justify-center rounded-xl border border-dashed border-white/10 bg-white/[0.015] px-4 py-8 text-center">
            <Clock className="h-6 w-6 text-slate-500" />
            <p className="mt-2 text-xs font-semibold text-slate-300">
              No upcoming maturities scheduled
            </p>
            <p className="mt-1 text-[11px] text-slate-500">
              Active investments will appear here with countdown and settlement projections.
            </p>
          </div>
        ) : (
          <div className="mt-4 space-y-3">
            {items.map((mat) => (
              <Link
                key={mat.investmentUid}
                href={`/investments/${mat.investmentUid}`}
                className={cn(
                  'block rounded-xl border p-3.5 transition-colors hover:border-amber-400/35',
                  mat.maturingSoon
                    ? 'border-amber-500/30 bg-amber-500/[0.04]'
                    : 'border-white/[0.06] bg-white/[0.02]',
                )}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate text-xs font-bold text-slate-100">{mat.planName}</div>
                    <div className="font-mono text-[10px] text-slate-400">
                      {mat.investmentUid} · Matures{' '}
                      {new Date(mat.maturityDate).toLocaleDateString()}
                    </div>
                  </div>
                  <span
                    className={cn(
                      'rounded-full px-2.5 py-0.5 text-[10px] font-semibold tabular-nums',
                      mat.maturingSoon
                        ? 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                        : 'bg-white/[0.06] text-slate-300',
                    )}
                  >
                    {mat.remainingDays > 0 ? `${mat.remainingDays}d left` : 'Due Now'}
                  </span>
                </div>

                <div className="mt-2.5 grid grid-cols-3 gap-2 text-[11px] tabular-nums">
                  <div>
                    <div className="text-[10px] text-slate-500">Invested</div>
                    <div className="font-semibold text-slate-200">
                      {balanceHidden ? '••••' : `${formatUsdt(mat.principalAmount)} USDT`}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-500">Accrued Yield</div>
                    <div className="font-semibold text-emerald-400">
                      {balanceHidden ? '••••' : `+${formatUsdt(mat.accruedEarnings)} USDT`}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-[10px] text-slate-500">Est. Settlement</div>
                    <div className="font-semibold text-amber-300">
                      {balanceHidden ? '••••' : `${formatUsdt(mat.estimatedSettlement)} USDT`}
                    </div>
                  </div>
                </div>

                <div className="mt-2.5 flex items-center gap-2">
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/10">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#f5b82e] to-emerald-400"
                      style={{ width: `${mat.completionPct}%` }}
                    />
                  </div>
                  <span className="text-[10px] font-medium text-slate-400 tabular-nums">
                    {mat.completionPct}%
                  </span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>

      <p className="mt-3 border-t border-white/[0.06] pt-3 text-[11px] text-slate-500">
        Estimated settlement includes remaining scheduled period yield; confirmed funds are credited
        only when settled under plan terms.
      </p>
    </section>
  );
}

export const UpcomingMaturitiesCard = React.memo(UpcomingMaturitiesCardComponent);
