'use client';

import * as React from 'react';
import { AlertTriangle, CheckCircle2, ShieldAlert, X, XCircle } from 'lucide-react';
import { Button, cn, formatUsdt, shortenHex } from '@navrix/ui';
import { getNetworkDisplayLabel, REJECTION_PRESET_REASONS, type WithdrawalRow } from '../types';
import styles from '../withdrawals.module.css';

interface ApproveConfirmationModalProps {
  row: WithdrawalRow | null;
  isOpen: boolean;
  isLoading: boolean;
  onClose: () => void;
  onConfirm: () => void;
}

export function ApproveConfirmationModal({
  row,
  isOpen,
  isLoading,
  onClose,
  onConfirm,
}: ApproveConfirmationModalProps) {
  if (!isOpen || !row) return null;

  return (
    <div
      className={styles.modalBackdrop}
      role="dialog"
      aria-modal="true"
      aria-labelledby="approve-modal-title"
      onClick={onClose}
    >
      <div className={styles.modalDialog} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-500/15 text-amber-400">
              <CheckCircle2 className="h-5 w-5" />
            </span>
            <div>
              <h3 id="approve-modal-title" className="text-base font-bold text-[var(--nv-text)]">
                Approve Withdrawal Request?
              </h3>
              <p className="text-xs opacity-65">
                {row.withdrawalUid} · {row.user.name}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-white/60 hover:bg-white/10 hover:text-white"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className={styles.detailBox}>
          <div className={styles.detailRow}>
            <span className={styles.detailLabel}>Customer</span>
            <span className={styles.detailValue}>
              {row.user.name} ({row.user.publicUid})
            </span>
          </div>
          <div className={styles.detailRow}>
            <span className={styles.detailLabel}>Net Payable</span>
            <span className="font-bold text-amber-400 tabular-nums">
              {formatUsdt(row.netAmount)} USDT
            </span>
          </div>
          <div className={styles.detailRow}>
            <span className={styles.detailLabel}>Destination Wallet</span>
            <span className="font-mono text-xs">{shortenHex(row.destinationAddress, 8, 6)}</span>
          </div>
          <div className={styles.detailRow}>
            <span className={styles.detailLabel}>Network</span>
            <span className={styles.detailValue}>{getNetworkDisplayLabel(row.network)}</span>
          </div>
        </div>

        {row.user.payoutWalletAddress && !row.walletVerified ? (
          <div className="flex items-start gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 p-3 text-xs text-amber-200">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <span>
              Destination wallet differs from the customer&apos;s current saved payout wallet.
              Verify before completing payout.
            </span>
          </div>
        ) : null}

        <p className="text-xs leading-relaxed opacity-75">
          Approving marks this request ready for outbound payment. Customer funds remain reserved
          until the verified transaction hash is confirmed.
        </p>

        <div className={styles.actionRow}>
          <Button type="button" variant="ghost" onClick={onClose} disabled={isLoading}>
            Cancel
          </Button>
          <Button type="button" variant="gold" isLoading={isLoading} onClick={onConfirm}>
            Confirm Approval
          </Button>
        </div>
      </div>
    </div>
  );
}

interface RejectWithdrawalModalProps {
  row: WithdrawalRow | null;
  mode: 'reject' | 'fail' | null;
  isLoading: boolean;
  onClose: () => void;
  onConfirm: (reason: string) => void;
}

export function RejectWithdrawalModal({
  row,
  mode,
  isLoading,
  onClose,
  onConfirm,
}: RejectWithdrawalModalProps) {
  const [selectedPreset, setSelectedPreset] = React.useState<string>('');
  const [customReason, setCustomReason] = React.useState('');

  React.useEffect(() => {
    if (mode && row) {
      setSelectedPreset('');
      setCustomReason('');
    }
  }, [mode, row]);

  if (!mode || !row) return null;

  const isFail = mode === 'fail';
  const effectiveReason =
    selectedPreset && selectedPreset !== 'Other'
      ? customReason.trim()
        ? `${selectedPreset}: ${customReason.trim()}`
        : selectedPreset
      : customReason.trim();

  const canSubmit = effectiveReason.length >= 5 && !isLoading;

  return (
    <div
      className={styles.modalBackdrop}
      role="dialog"
      aria-modal="true"
      aria-labelledby="reject-modal-title"
      onClick={onClose}
    >
      <div className={styles.modalDialog} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-rose-500/15 text-rose-400">
              {isFail ? <AlertTriangle className="h-5 w-5" /> : <XCircle className="h-5 w-5" />}
            </span>
            <div>
              <h3 id="reject-modal-title" className="text-base font-bold text-[var(--nv-text)]">
                {isFail ? 'Mark Payment Failed' : 'Reject Withdrawal Request'}
              </h3>
              <p className="text-xs opacity-65">
                {row.withdrawalUid} · {formatUsdt(row.amount)} USDT
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-white/60 hover:bg-white/10 hover:text-white"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="text-xs leading-relaxed opacity-75">
          {isFail
            ? 'Marks this pre-paid withdrawal as Failed and automatically refunds the reserved USDT back to the customer available balance (after confirming no on-chain payout exists).'
            : 'Rejecting this request immediately unlocks the reserved USDT back to the customer available balance.'}
        </p>

        {!isFail ? (
          <div>
            <div className="mb-1.5 text-xs font-semibold opacity-75">Select Reason</div>
            <div className={styles.reasonPillsWrap}>
              {REJECTION_PRESET_REASONS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setSelectedPreset(preset)}
                  className={cn(
                    styles.reasonPill,
                    selectedPreset === preset && styles.reasonPillActive,
                  )}
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        <div>
          <label
            htmlFor="withdrawal-decision-reason"
            className="mb-1.5 block text-xs font-semibold opacity-75"
          >
            {isFail || selectedPreset === 'Other' || !selectedPreset
              ? 'Reason Details (min 5 characters)'
              : 'Additional Notes (optional)'}
          </label>
          <textarea
            id="withdrawal-decision-reason"
            value={customReason}
            onChange={(e) => setCustomReason(e.target.value)}
            placeholder={
              isFail
                ? 'e.g., RPC gas estimation failed before broadcast; no outbound tx sent.'
                : 'Explain the rejection reason clearly for the customer and audit log...'
            }
            className={styles.textarea}
          />
        </div>

        <div className={styles.actionRow}>
          <Button type="button" variant="ghost" onClick={onClose} disabled={isLoading}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="danger"
            isLoading={isLoading}
            disabled={!canSubmit}
            onClick={() => onConfirm(effectiveReason)}
          >
            {isFail ? 'Confirm Failure & Refund' : 'Confirm Rejection'}
          </Button>
        </div>
      </div>
    </div>
  );
}
