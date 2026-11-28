'use client';

import * as React from 'react';
import { Calculator, Layers } from 'lucide-react';
import { formatUsdt } from '@navrix/ui';
import styles from '../referrals.module.css';

const STRUCTURE_ROWS = [
  {
    badge: 'Level 1',
    relationship: 'Direct referral',
    rateLabel: '8%',
    highlight: true,
  },
  {
    badge: 'Level 2',
    relationship: 'Referral of your referral',
    rateLabel: '4%',
    highlight: false,
  },
  {
    badge: 'Level 3 – 5',
    relationship: '3rd to 5th level referrals',
    rateLabel: '2% each',
    highlight: false,
  },
  {
    badge: 'Level 6 – 10',
    relationship: '6th to 10th level referrals',
    rateLabel: '1% each',
    highlight: false,
  },
];

export function CommissionAndCalculator() {
  const [amountInput, setAmountInput] = React.useState('10000');

  const principal = React.useMemo(() => {
    const parsed = Number(String(amountInput).replace(/,/g, ''));
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  }, [amountInput]);

  const l1 = principal * 0.08;
  const l2 = principal * 0.04;
  const l3_5 = principal * 0.02;
  const l6_10 = principal * 0.01;

  return (
    <section className={styles.midGrid}>
      <div className={`${styles.card} p-5 flex flex-col justify-between`}>
        <div>
          <div className="flex items-center gap-2.5 mb-4">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-amber-500/10 border border-amber-400/25 text-amber-400">
              <Layers className="h-3.5 w-3.5" />
            </span>
            <h2 className="text-sm sm:text-base font-semibold text-slate-100">
              Commission Structure (Up to 10 Levels)
            </h2>
          </div>

          <div className="grid grid-cols-12 px-3 pb-2 text-[11px] font-medium uppercase tracking-wider text-slate-400">
            <div className="col-span-4">Level</div>
            <div className="col-span-5">Relationship</div>
            <div className="col-span-3 text-right">Commission Rate</div>
          </div>

          <div className="flex flex-col gap-2">
            {STRUCTURE_ROWS.map((row) => (
              <div
                key={row.badge}
                className="grid grid-cols-12 items-center rounded-xl border border-white/[0.06] bg-[#07080b]/80 px-3 py-2.5"
              >
                <div className="col-span-4">
                  <span
                    className={`inline-flex items-center rounded-md px-2.5 py-1 text-xs font-semibold ${
                      row.highlight
                        ? 'bg-gradient-to-r from-[#f5b82e] to-[#d99b1e] text-[#090b10]'
                        : 'border border-white/10 bg-white/[0.05] text-slate-200'
                    }`}
                  >
                    {row.badge}
                  </span>
                </div>
                <div className="col-span-5 text-xs sm:text-sm text-slate-300 pr-2">
                  {row.relationship}
                </div>
                <div className="col-span-3 text-right font-mono text-xs sm:text-sm font-bold text-emerald-400">
                  {row.rateLabel}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className={`${styles.card} p-5 flex flex-col justify-between`}>
        <div>
          <div className="flex items-start gap-2.5 mb-4">
            <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-amber-500/10 border border-amber-400/25 text-amber-400">
              <Calculator className="h-3.5 w-3.5" />
            </span>
            <div>
              <h2 className="text-sm sm:text-base font-semibold text-slate-100">
                Earnings Calculator
              </h2>
              <p className="text-xs text-slate-400">
                Estimate your potential commission from a user&apos;s investment.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-white/[0.08]">
            <label htmlFor="referral-calc-input" className="text-xs sm:text-sm text-slate-300">
              Investment Amount
            </label>
            <div className={`${styles.inputSurface} flex items-center px-3 py-1.5 w-full sm:w-56`}>
              <input
                id="referral-calc-input"
                type="number"
                min="0"
                step="100"
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                className="w-full bg-transparent text-sm font-mono font-semibold text-slate-100 outline-none"
              />
              <span className="ml-2 text-xs font-semibold text-slate-400">USDT</span>
            </div>
          </div>

          <div className="mt-3 divide-y divide-white/[0.06] text-xs sm:text-sm">
            <div className="flex items-center justify-between py-2.5">
              <span className="text-slate-300">Level 1 (8%)</span>
              <span className="font-mono font-bold text-slate-100">${formatUsdt(l1)} USDT</span>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <span className="text-slate-300">Level 2 (4%)</span>
              <span className="font-mono font-bold text-slate-100">${formatUsdt(l2)} USDT</span>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <span className="text-slate-300">Level 3 – 5 (2%)</span>
              <span className="font-mono font-bold text-slate-100">
                ${formatUsdt(l3_5)} USDT{' '}
                <span className="text-[11px] font-normal text-slate-400">each</span>
              </span>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <span className="text-slate-300">Level 6 – 10 (1%)</span>
              <span className="font-mono font-bold text-slate-100">
                ${formatUsdt(l6_10)} USDT{' '}
                <span className="text-[11px] font-normal text-slate-400">each</span>
              </span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
