'use client';

import * as React from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  ShieldCheck,
  X,
} from 'lucide-react';
import { Button, CopyButton, formatUsdt, WithdrawalStatusBadge } from '@navrix/ui';

export function WithdrawConfirmModal({
  open,
  draft,
  summary,
  submitting,
  submitError,
  createdReceipt,
  onClose,
  onConfirm,
  onViewCreatedDetails,
}) {
  const [totpCode, setTotpCode] = React.useState('');
  const [securityPassword, setSecurityPassword] = React.useState('');
  const [showPassword, setShowPassword] = React.useState(false);
  const [acknowledged, setAcknowledged] = React.useState(false);
  const idempotencyKeyRef = React.useRef('');

  const twoFactorEnabled = Boolean(summary?.security?.twoFactorEnabled);
  const hasPassword = Boolean(summary?.security?.hasPassword);
  const reviewSlaHours = Number(summary?.reviewSlaHours ?? 24);

  React.useEffect(() => {
    if (open && !createdReceipt) {
      setTotpCode('');
      setSecurityPassword('');
      setShowPassword(false);
      setAcknowledged(false);
      idempotencyKeyRef.current =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `wdr-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    }
  }, [open, createdReceipt]);

  React.useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === 'Escape' && !submitting) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, submitting, onClose]);

  if (!open || !draft) return null;

  const canConfirm =
    !submitting &&
    acknowledged &&
    (twoFactorEnabled
      ? /^\d{6}$/.test(totpCode.trim())
      : hasPassword
        ? securityPassword.trim().length >= 6
        : true);

  const handleConfirmSubmit = (e) => {
    e.preventDefault();
    if (!canConfirm) return;
    onConfirm({
      amount: draft.amount,
      sourceBucket: draft.sourceBucket,
      totpCode: twoFactorEnabled ? totpCode.trim() : undefined,
      securityPassword: !twoFactorEnabled && hasPassword ? securityPassword : undefined,
      idempotencyKey: idempotencyKeyRef.current,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="withdraw-confirm-title"
      onClick={() => {
        if (!submitting) onClose();
      }}
    >
      <div
        className="w-full max-w-lg rounded-2xl border border-amber-500/25 bg-[#0e1118] p-5 sm:p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {createdReceipt ? (
          <div>
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-emerald-500/35 bg-emerald-500/15 text-emerald-400">
                  <CheckCircle2 className="h-5 w-5" />
                </div>
                <div>
                  <h3
                    id="withdraw-confirm-title"
                    className="text-base sm:text-lg font-bold text-slate-100"
                  >
                    Withdrawal Request Submitted
                  </h3>
                  <p className="text-xs text-slate-400">
                    Escrow locked safely and queued for review.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-white/5 hover:text-slate-100"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-5 space-y-2.5 rounded-xl border border-white/[0.08] bg-[#07080b] p-4 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400">Withdrawal ID</span>
                <div className="flex items-center gap-1.5 font-mono font-bold text-amber-300">
                  <span>{createdReceipt.withdrawalUid}</span>
                  <CopyButton value={createdReceipt.withdrawalUid} />
                </div>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400">Status</span>
                <WithdrawalStatusBadge status={createdReceipt.status} />
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400">Requested Amount</span>
                <span className="font-mono font-semibold text-slate-200 tabular-nums">
                  {formatUsdt(createdReceipt.amount)}{' '}
                  {createdReceipt.asset || draft?.asset || 'USDT'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400">Transaction Fee</span>
                <span className="font-mono text-slate-300 tabular-nums">
                  {formatUsdt(createdReceipt.feeAmount || 0)}{' '}
                  {createdReceipt.asset || draft?.asset || 'USDT'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 border-t border-white/[0.07] pt-2">
                <span className="font-semibold text-slate-200">Net Receivable</span>
                <span className="font-mono text-sm font-extrabold text-emerald-400 tabular-nums">
                  {formatUsdt(createdReceipt.netAmount || createdReceipt.amount)}{' '}
                  {createdReceipt.asset || draft?.asset || 'USDT'}
                </span>
              </div>
            </div>

            <div className="mt-5 flex flex-wrap justify-end gap-2.5">
              <Button
                type="button"
                variant="ghost"
                onClick={() => onViewCreatedDetails(createdReceipt)}
              >
                View Timeline &amp; Details
              </Button>
              <Button type="button" variant="gold" onClick={onClose}>
                Done
              </Button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleConfirmSubmit}>
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-amber-400/30 bg-amber-500/10 text-amber-400">
                  <ShieldCheck className="h-4.5 w-4.5" />
                </div>
                <div>
                  <h3
                    id="withdraw-confirm-title"
                    className="text-base sm:text-lg font-bold text-slate-100"
                  >
                    Confirm Withdrawal Request
                  </h3>
                  <p className="text-xs text-slate-400">
                    Verify settlement details and authorize transfer.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={submitting}
                onClick={onClose}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-white/5 hover:text-slate-100 disabled:opacity-40"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-2 rounded-xl border border-white/[0.08] bg-[#07080b] p-4 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400">Withdrawal Source</span>
                <span className="font-semibold text-slate-100">{draft.sourceLabel}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400">Withdrawal Amount</span>
                <span className="font-mono font-semibold text-slate-100 tabular-nums">
                  {formatUsdt(draft.amount)} {draft.asset || 'USDT'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400">Transaction Fee</span>
                <span className="font-mono text-slate-300 tabular-nums">
                  {formatUsdt(draft.feeAmount)} {draft.asset || 'USDT'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 border-y border-white/[0.07] py-2">
                <span className="font-semibold text-slate-200">You Will Receive</span>
                <span className="font-mono text-sm font-extrabold text-emerald-400 tabular-nums">
                  {formatUsdt(draft.netAmount)} {draft.asset || 'USDT'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 pt-1">
                <span className="text-slate-400">Network</span>
                <span className="font-semibold text-amber-300">{draft.networkLabel}</span>
              </div>
              <div className="flex flex-col gap-1 pt-1">
                <span className="text-slate-400">Destination Wallet</span>
                <span className="break-all font-mono text-[11px] font-semibold text-slate-200">
                  {draft.destinationAddress}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 pt-1">
                <span className="text-slate-400">Estimated Processing</span>
                <span className="text-slate-300">Within {reviewSlaHours} hours</span>
              </div>
            </div>

            {/* Security Challenge */}
            <div className="mt-4 space-y-3">
              {twoFactorEnabled ? (
                <div>
                  <label
                    htmlFor="wdr-totp-input"
                    className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-200"
                  >
                    <KeyRound className="h-3.5 w-3.5 text-amber-400" />
                    <span>2FA Authenticator Code</span>
                  </label>
                  <input
                    id="wdr-totp-input"
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="Enter 6-digit authenticator code"
                    className="w-full rounded-xl border border-white/[0.1] bg-[#07080b] px-3.5 py-2.5 font-mono text-sm tracking-widest text-slate-100 placeholder:tracking-normal placeholder:font-sans placeholder:text-slate-500 focus:border-amber-400/75 focus:outline-none"
                  />
                </div>
              ) : hasPassword ? (
                <div>
                  <label
                    htmlFor="wdr-password-input"
                    className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-200"
                  >
                    <Lock className="h-3.5 w-3.5 text-amber-400" />
                    <span>Account Password Confirmation</span>
                  </label>
                  <div className="relative flex items-center">
                    <input
                      id="wdr-password-input"
                      type={showPassword ? 'text' : 'password'}
                      value={securityPassword}
                      onChange={(e) => setSecurityPassword(e.target.value)}
                      placeholder="Enter your account password to authorize"
                      className="w-full rounded-xl border border-white/[0.1] bg-[#07080b] px-3.5 py-2.5 pr-10 text-sm text-slate-100 placeholder:text-slate-500 focus:border-amber-400/75 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      className="absolute right-2.5 rounded p-1 text-slate-400 hover:text-slate-200"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
              ) : null}

              <label className="flex items-start gap-2.5 rounded-xl border border-amber-500/25 bg-amber-500/[0.06] p-3 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={acknowledged}
                  onChange={(e) => setAcknowledged(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-600 accent-amber-500"
                />
                <span>
                  I confirm the selected{' '}
                  <strong className="text-amber-300">{draft.standardLabel || 'BEP-20'}</strong>{' '}
                  network and destination wallet address are accurate. Cross-chain transfers to an
                  incompatible wallet cannot be reversed once settled on-chain.
                </span>
              </label>

              {submitError ? (
                <div className="flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-300">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{submitError}</span>
                </div>
              ) : null}
            </div>

            <div className="mt-5 flex flex-wrap justify-end gap-2.5">
              <Button type="button" variant="ghost" disabled={submitting} onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" variant="gold" isLoading={submitting} disabled={!canConfirm}>
                Confirm &amp; Submit Withdrawal
              </Button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
