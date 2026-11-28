'use client';

import * as React from 'react';
import { CheckCircle2, FileText, X } from 'lucide-react';
import { Button } from '@navrix/ui';

export function ProgramRulesModal({ open, onClose }) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="program-rules-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div className="w-full max-w-lg rounded-2xl border border-white/10 bg-[#0e1118] p-5 sm:p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-white/10 pb-3.5">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-500/10 border border-amber-400/25 text-amber-400">
              <FileText className="h-4 w-4" />
            </span>
            <div>
              <h2 id="program-rules-title" className="text-base font-bold text-slate-50">
                10-Level Referral Program Rules
              </h2>
              <p className="text-xs text-slate-400">
                Transparent commission rates and settlement guidelines
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close program rules"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-white/[0.06] hover:text-slate-100 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <ul className="mt-4 space-y-3 text-xs sm:text-sm text-slate-300">
          <li className="flex items-start gap-2.5">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
            <span>
              <strong className="text-slate-100">Commission Structure:</strong> Earn 8% on Level 1
              direct referrals, 4% on Level 2, 2% each on Levels 3–5, and 1% each on Levels 6–10.
            </span>
          </li>
          <li className="flex items-start gap-2.5">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
            <span>
              <strong className="text-slate-100">Instant Activation &amp; Ledger Credit:</strong>{' '}
              Commissions are calculated on each verified investment activated within your downline
              and credited in USDT directly to your withdrawable commission balance.
            </span>
          </li>
          <li className="flex items-start gap-2.5">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
            <span>
              <strong className="text-slate-100">Self-Referral Prohibited:</strong> Multi-account
              self-referrals or wash deposits are flagged by compliance controls and voided.
            </span>
          </li>
          <li className="flex items-start gap-2.5">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
            <span>
              <strong className="text-slate-100">Withdraw Anytime:</strong> Available commission
              balances can be withdrawn to your verified payout wallet via the Withdraw USDT page.
            </span>
          </li>
        </ul>

        <div className="mt-5 flex justify-end border-t border-white/10 pt-3.5">
          <Button type="button" size="sm" onClick={onClose}>
            Got It
          </Button>
        </div>
      </div>
    </div>
  );
}
