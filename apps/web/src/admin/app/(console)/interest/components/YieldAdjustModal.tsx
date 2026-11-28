'use client';

import * as React from 'react';
import { ShieldAlert, X } from 'lucide-react';
import { Button, formatUsdt } from '@navrix/ui';
import type { AdminInvestmentRow } from '../types';
import styles from '../interest.module.css';

interface YieldAdjustModalProps {
  target: AdminInvestmentRow | null;
  isSubmitting: boolean;
  onSubmit: (payload: {
    direction: 'CREDIT' | 'DEBIT';
    amount: number;
    periodKey: string;
    reason: string;
  }) => void;
  onClose: () => void;
}

export function YieldAdjustModal({
  target,
  isSubmitting,
  onSubmit,
  onClose,
}: YieldAdjustModalProps) {
  const [step, setStep] = React.useState<'configure' | 'confirm'>('configure');
  const [direction, setDirection] = React.useState<'CREDIT' | 'DEBIT'>('CREDIT');
  const [amount, setAmount] = React.useState('5');
  const [periodKey, setPeriodKey] = React.useState('');
  const [reason, setReason] = React.useState('');
  const [error, setError] = React.useState('');

  React.useEffect(() => {
    if (!target) return;
    setStep('configure');
    setDirection('CREDIT');
    setAmount('5');
    setPeriodKey(`ADJ-${new Date().toISOString().slice(0, 10)}`);
    setReason('');
    setError('');
  }, [target]);

  if (!target) return null;

  const numAmt = Number(amount);
  const currentEarned = Number(target.accruedYieldNet ?? target.interestAmount ?? 0);
  const projectedAfter =
    direction === 'CREDIT'
      ? currentEarned + (Number.isFinite(numAmt) ? numAmt : 0)
      : Math.max(0, currentEarned - (Number.isFinite(numAmt) ? numAmt : 0));

  const planLabel = target.plan?.name || target.termsSnapshot?.name || 'Investment Plan';
  const durationDays = target.termsSnapshot?.durationDays ?? target.plan?.durationDays ?? 30;
  const totalRate = Number(target.totalReturnRate || target.interestRate || 0);

  const handleNext = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!Number.isFinite(numAmt) || numAmt <= 0) {
      setError('Adjustment amount must be greater than zero.');
      return;
    }
    if (reason.trim().length < 10) {
      setError('Mandatory audit reason must be at least 10 characters.');
      return;
    }
    setStep('confirm');
  };

  return (
    <div
      className={styles.modalBackdrop}
      role="dialog"
      aria-modal="true"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSubmitting) onClose();
      }}
    >
      <div className={styles.modalCard}>
        <div className="flex items-start justify-between gap-3 border-b border-white/10 pb-3">
          <div>
            <h2 className="text-base font-bold text-slate-50">Authorized Yield Adjustment</h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Creates an immutable compensating ledger &amp; interest entry without altering
              historical settled records or original plan terms.
            </p>
          </div>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            aria-label="Close adjust dialog"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-white/[0.06] hover:text-slate-100 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Investor & Contract Summary */}
        <div className={`${styles.innerSurface} mt-3 p-3 text-xs space-y-1.5`}>
          <div className="flex items-center justify-between">
            <span className="text-slate-400">Investor</span>
            <span className="font-semibold text-slate-100">
              {target.user.name} ({target.user.publicUid})
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-400">Investment ID</span>
            <span className="font-mono font-bold text-amber-300">{target.investmentUid}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-400">Original Terms</span>
            <span className="text-slate-200">
              {planLabel} · {durationDays}d · {totalRate.toFixed(2)}%
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-400">Current Credited Earnings</span>
            <span className="font-mono font-bold text-emerald-400">
              {formatUsdt(currentEarned)} USDT
            </span>
          </div>
        </div>

        {error ? (
          <div className="mt-3 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
            {error}
          </div>
        ) : null}

        {step === 'configure' ? (
          <form onSubmit={handleNext} className="mt-4 space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                  Adjustment Type
                </label>
                <select
                  value={direction}
                  onChange={(e) => setDirection(e.target.value as 'CREDIT' | 'DEBIT')}
                  className="w-full rounded-xl border border-white/10 bg-[#07080b] px-3 py-2 text-xs text-slate-100 outline-none focus:border-amber-400/60"
                >
                  <option value="CREDIT">CREDIT (+ Yield Bonus)</option>
                  <option value="DEBIT">DEBIT (- Correction)</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                  Amount (USDT)
                </label>
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="w-full rounded-xl border border-white/10 bg-[#07080b] px-3 py-2 font-mono text-xs text-slate-100 outline-none focus:border-amber-400/60"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                Adjustment Period Key
              </label>
              <input
                type="text"
                value={periodKey}
                onChange={(e) => setPeriodKey(e.target.value)}
                placeholder="ADJ-2026-11-28"
                className="w-full rounded-xl border border-white/10 bg-[#07080b] px-3 py-2 font-mono text-xs text-slate-100 outline-none focus:border-amber-400/60"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                Mandatory Audit Reason (min 10 chars)
              </label>
              <textarea
                rows={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Explain the compensating accounting adjustment clearly..."
                className="w-full rounded-xl border border-white/10 bg-[#07080b] px-3 py-2 text-xs text-slate-100 outline-none focus:border-amber-400/60"
              />
            </div>

            <div className="flex justify-end gap-2 border-t border-white/10 pt-3">
              <Button type="button" variant="secondary" size="sm" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" variant="gold" size="sm">
                Review Wallet &amp; Ledger Impact
              </Button>
            </div>
          </form>
        ) : (
          <div className="mt-4 space-y-3 text-xs">
            <div className="rounded-xl border border-amber-400/30 bg-amber-500/10 p-3 space-y-1.5">
              <div className="flex items-center gap-1.5 font-bold text-amber-300">
                <ShieldAlert className="h-4 w-4" />
                <span>Expected Wallet &amp; Double-Entry Ledger Impact</span>
              </div>
              <div className="flex justify-between text-slate-200">
                <span>Ledger Direction:</span>
                <strong className={direction === 'CREDIT' ? 'text-emerald-400' : 'text-rose-400'}>
                  {direction} {formatUsdt(numAmt)} USDT
                </strong>
              </div>
              <div className="flex justify-between text-slate-200">
                <span>Projected Accrued Yield:</span>
                <strong className="font-mono">{formatUsdt(projectedAfter)} USDT</strong>
              </div>
              <div className="text-[11px] text-slate-300 pt-1">
                Audit Reason: <span className="italic">{reason.trim()}</span>
              </div>
            </div>

            <div className="flex justify-end gap-2 border-t border-white/10 pt-3">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={isSubmitting}
                onClick={() => setStep('configure')}
              >
                Back
              </Button>
              <Button
                type="button"
                variant={direction === 'DEBIT' ? 'danger' : 'gold'}
                size="sm"
                isLoading={isSubmitting}
                disabled={isSubmitting}
                onClick={() =>
                  onSubmit({
                    direction,
                    amount: numAmt,
                    periodKey: periodKey.trim() || `ADJ-${Date.now()}`,
                    reason: reason.trim(),
                  })
                }
              >
                Confirm &amp; Post Compensating Entry
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
