'use client';

import * as React from 'react';
import { Check, Copy, Link2, QrCode } from 'lucide-react';
import styles from '../referrals.module.css';

export function ReferralLinkBanner({
  referralLink,
  referralCode,
  onCopyLink,
  onCopyCode,
  onOpenQr,
}) {
  const [copiedLink, setCopiedLink] = React.useState(false);
  const [copiedCode, setCopiedCode] = React.useState(false);

  const handleCopyLinkClick = () => {
    onCopyLink?.();
    setCopiedLink(true);
    window.setTimeout(() => setCopiedLink(false), 1800);
  };

  const handleCopyCodeClick = () => {
    onCopyCode?.();
    setCopiedCode(true);
    window.setTimeout(() => setCopiedCode(false), 1800);
  };

  return (
    <section className={`${styles.card} p-5`} aria-label="Your Referral Link">
      <div className="flex items-start gap-2.5 mb-4">
        <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-amber-500/10 border border-amber-400/25 text-amber-400">
          <Link2 className="h-3.5 w-3.5" />
        </span>
        <div>
          <h2 className="text-sm font-semibold text-slate-100">Your Referral Link</h2>
          <p className="text-xs text-slate-400">
            Share your unique link or code to invite new investors.
          </p>
        </div>
      </div>

      <div className="flex flex-col gap-3 md:flex-row md:items-center">
        <div
          className={`${styles.inputSurface} flex flex-1 items-center justify-between pl-3.5 pr-1.5 py-1.5 min-w-0`}
        >
          <input
            type="text"
            readOnly
            aria-label="Referral link URL"
            value={referralLink || ''}
            onClick={(e) => e.currentTarget.select()}
            className="w-full min-w-0 bg-transparent text-xs sm:text-sm font-mono text-slate-200 outline-none truncate pr-2"
          />
          <button
            type="button"
            onClick={handleCopyLinkClick}
            title="Copy Referral Link"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-[#f5b82e] to-[#d99b1e] text-[#090b10] transition hover:brightness-105 cursor-pointer"
          >
            {copiedLink ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
          </button>
        </div>

        <div className="hidden md:block h-8 w-px bg-white/10" aria-hidden="true" />

        <div className="flex items-center gap-2.5 shrink-0">
          <span className="text-xs text-slate-400 whitespace-nowrap">Referral Code</span>
          <div className={`${styles.inputSurface} flex items-center gap-2 pl-3 pr-1.5 py-1.5`}>
            <span className="font-mono text-xs sm:text-sm font-semibold text-slate-100 tracking-wide">
              {referralCode || '—'}
            </span>
            <button
              type="button"
              onClick={handleCopyCodeClick}
              title="Copy Referral Code"
              className="flex h-7 w-7 items-center justify-center rounded-md bg-white/[0.06] text-slate-200 transition hover:bg-white/[0.12] cursor-pointer"
            >
              {copiedCode ? (
                <Check className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
            </button>
            <button
              type="button"
              onClick={onOpenQr}
              title="Show Referral QR Code"
              className="flex h-7 w-7 items-center justify-center rounded-md bg-white/[0.06] text-amber-300 transition hover:bg-white/[0.12] cursor-pointer"
            >
              <QrCode className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
