'use client';

import * as React from 'react';
import {
  CheckCircle2,
  ExternalLink,
  FileCheck2,
  Send,
  ShieldAlert,
  ShieldCheck,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import { Button, cn, CopyButton, formatUsdt, shortenHex, WithdrawalStatusBadge } from '@navrix/ui';
import {
  formatAdminDateTime,
  getNetworkDisplayLabel,
  getSourceDisplayLabel,
  type WithdrawalRow,
} from '../types';
import styles from '../withdrawals.module.css';

interface WithdrawalReviewPanelProps {
  row: WithdrawalRow | null;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  txHashInput: string;
  onTxHashChange: (value: string) => void;
  isBusy: boolean;
  isConfirmingPayment: boolean;
  onOpenApproveModal: () => void;
  onOpenRejectModal: () => void;
  onOpenFailModal: () => void;
  onConfirmPayment: () => void;
}

const HASH_PATTERN = /^0x[a-fA-F0-9]{64}$/;

export function WithdrawalReviewPanel({
  row,
  mobileOpen,
  onCloseMobile,
  txHashInput,
  onTxHashChange,
  isBusy,
  isConfirmingPayment,
  onOpenApproveModal,
  onOpenRejectModal,
  onOpenFailModal,
  onConfirmPayment,
}: WithdrawalReviewPanelProps) {
  const isPending = row?.status === 'PENDING_REVIEW';
  const isReadyForPayment = row?.status === 'APPROVED' || row?.status === 'PROCESSING';
  const isPaid = row?.status === 'COMPLETED';
  const isRejectedOrFailed = row?.status === 'REJECTED' || row?.status === 'FAILED';

  const trimmedHash = txHashInput.trim();
  const isHashValid = HASH_PATTERN.test(trimmedHash);

  const requestedDt = formatAdminDateTime(row?.createdAt);
  const completedDt = formatAdminDateTime(row?.completedAt);

  return (
    <>
      {mobileOpen ? (
        <div className={styles.drawerScrim} onClick={onCloseMobile} aria-hidden="true" />
      ) : null}

      <aside
        aria-label="Withdrawal Review Panel"
        className={cn(styles.reviewPanel, !mobileOpen && styles.reviewPanelHiddenMobile)}
      >
        {!row ? (
          <div className="flex flex-col items-center justify-center py-12 text-center">
            <span className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-amber-400">
              <Wallet className="h-5 w-5" />
            </span>
            <h3 className="text-sm font-bold text-[var(--nv-text)]">Select a Request</h3>
            <p className="mt-1 max-w-[240px] text-xs opacity-65">
              Choose any withdrawal row or click <strong>Review</strong> or{' '}
              <strong>Process Payment</strong> to inspect details and take action.
            </p>
          </div>
        ) : (
          <>
            {/* Header */}
            <div className={styles.reviewPanelHeader}>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-bold text-[var(--nv-text)]">
                    {isReadyForPayment
                      ? 'Process Payment'
                      : isPaid
                        ? 'Payment Receipt'
                        : 'Review Request'}
                  </span>
                  <WithdrawalStatusBadge status={row.status} />
                </div>
                <div className="mt-0.5 font-mono text-xs font-bold text-amber-400">
                  {row.withdrawalUid}
                </div>
              </div>

              <button
                type="button"
                onClick={onCloseMobile}
                className={styles.drawerCloseBtn}
                aria-label="Close review panel"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* 3-Step Workflow Progress */}
            {!isRejectedOrFailed ? (
              <div className={styles.stepTrack}>
                <div
                  className={cn(
                    styles.stepChip,
                    isPending ? styles.stepChipActive : styles.stepChipDone,
                  )}
                >
                  <span>1.</span>
                  <span className="truncate">Review</span>
                </div>
                <div
                  className={cn(
                    styles.stepChip,
                    isPending ? '' : isReadyForPayment ? styles.stepChipDone : styles.stepChipDone,
                  )}
                >
                  <span>2.</span>
                  <span className="truncate">Approve</span>
                </div>
                <div
                  className={cn(
                    styles.stepChip,
                    isReadyForPayment ? styles.stepChipActive : isPaid ? styles.stepChipDone : '',
                  )}
                >
                  <span>3.</span>
                  <span className="truncate">Pay</span>
                </div>
              </div>
            ) : null}

            {/* Request Details */}
            <div className={styles.detailBox}>
              <div className={styles.detailRow}>
                <span className={styles.detailLabel}>Customer</span>
                <span className={styles.detailValue}>
                  {row.user.name}{' '}
                  <span className="font-mono text-[11px] opacity-65">({row.user.publicUid})</span>
                </span>
              </div>

              <div className={styles.detailRow}>
                <span className={styles.detailLabel}>Requested Amount</span>
                <span className={cn(styles.detailValue, 'tabular-nums')}>
                  {formatUsdt(row.amount)} USDT
                </span>
              </div>

              <div className={styles.detailRow}>
                <span className={styles.detailLabel}>Withdrawal Fee</span>
                <span className={cn(styles.detailValue, 'tabular-nums opacity-80')}>
                  {formatUsdt(row.feeAmount || 0)} USDT
                </span>
              </div>

              <div className={cn(styles.detailRow, 'border-t border-white/10 pt-2')}>
                <span className={styles.detailLabel}>Final Payable</span>
                <span className="text-sm font-extrabold text-amber-400 tabular-nums">
                  {formatUsdt(row.netAmount)} USDT
                </span>
              </div>

              <div className={styles.detailRow}>
                <span className={styles.detailLabel}>Source</span>
                <span className={styles.detailValue}>
                  {getSourceDisplayLabel(row.sourceBucket)}
                </span>
              </div>

              <div className={styles.detailRow}>
                <span className={styles.detailLabel}>Network</span>
                <span className={styles.detailValue}>{getNetworkDisplayLabel(row.network)}</span>
              </div>

              <div className={styles.detailRow}>
                <span className={styles.detailLabel}>Requested Date</span>
                <span className={styles.detailValue}>
                  {requestedDt.date} · {requestedDt.time}
                </span>
              </div>
            </div>

            {/* Destination Wallet Box */}
            <div>
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <span className="text-xs font-semibold opacity-75">Destination Wallet</span>
                {row.user.payoutWalletAddress ? (
                  row.walletVerified ? (
                    <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-400">
                      <ShieldCheck className="h-3 w-3" />
                      Verified Wallet
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                      <ShieldAlert className="h-3 w-3" />
                      Wallet Mismatch
                    </span>
                  )
                ) : (
                  <span className="inline-flex items-center rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] font-medium text-white/60">
                    Unbound Wallet
                  </span>
                )}
              </div>

              <div className={styles.walletBox}>
                <span className={styles.walletMono}>{row.destinationAddress}</span>
                <CopyButton value={row.destinationAddress} label="Copy" />
              </div>
            </div>

            {/* Stage 1: Pending Review Actions */}
            {isPending ? (
              <div className="space-y-3 border-t border-white/10 pt-3">
                <div className={styles.actionRow}>
                  <Button
                    type="button"
                    variant="gold"
                    disabled={isBusy}
                    onClick={onOpenApproveModal}
                  >
                    <CheckCircle2 className="mr-1.5 h-4 w-4" />
                    Approve
                  </Button>
                  <Button
                    type="button"
                    variant="danger"
                    disabled={isBusy}
                    onClick={onOpenRejectModal}
                  >
                    <XCircle className="mr-1.5 h-4 w-4" />
                    Reject
                  </Button>
                </div>
              </div>
            ) : null}

            {/* Stage 2: Approved / Processing -> Process Payment */}
            {isReadyForPayment ? (
              <div className="space-y-3 border-t border-white/10 pt-3">
                <div className={styles.paymentPromptBox}>
                  Send <strong className="text-amber-400">{formatUsdt(row.netAmount)} USDT</strong>{' '}
                  to the customer&apos;s wallet above and enter the transaction hash below.
                </div>

                <div>
                  <label
                    htmlFor="admin-outbound-tx-hash"
                    className="mb-1.5 block text-xs font-semibold text-[var(--nv-text)]"
                  >
                    Transaction Hash <span className="text-rose-400">*</span>
                  </label>
                  <input
                    id="admin-outbound-tx-hash"
                    type="text"
                    value={txHashInput}
                    onChange={(e) => onTxHashChange(e.target.value)}
                    placeholder="Enter BEP-20 transaction hash (0x...)"
                    className={styles.hashInput}
                    autoComplete="off"
                    spellCheck={false}
                  />
                  {trimmedHash && !isHashValid ? (
                    <p className="mt-1 text-[11px] text-rose-400">
                      Enter a valid 66-character transaction hash starting with 0x.
                    </p>
                  ) : null}
                </div>

                <Button
                  type="button"
                  variant="gold"
                  className="w-full"
                  disabled={!isHashValid || isBusy}
                  isLoading={isConfirmingPayment}
                  onClick={onConfirmPayment}
                >
                  <Send className="mr-1.5 h-4 w-4" />
                  Confirm Payment
                </Button>

                <div className="flex items-center justify-between gap-2 pt-1 text-xs">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={onOpenRejectModal}
                    className="font-semibold text-rose-400/90 hover:text-rose-300 disabled:opacity-40"
                  >
                    Reject Request
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={onOpenFailModal}
                    className="font-semibold text-amber-400/90 hover:text-amber-300 disabled:opacity-40"
                  >
                    Mark Payment Failed
                  </button>
                </div>
              </div>
            ) : null}

            {/* Stage 3: Completed (Paid) */}
            {isPaid ? (
              <div className="space-y-2.5 border-t border-white/10 pt-3">
                <div className="flex items-center gap-2 text-xs font-semibold text-emerald-400">
                  <FileCheck2 className="h-4 w-4 shrink-0" />
                  <span>
                    Paid on {completedDt.date} {completedDt.time ? `at ${completedDt.time}` : ''}
                  </span>
                </div>

                {row.transactionHash ? (
                  <div className={styles.walletBox}>
                    <span className={styles.walletMono}>
                      {shortenHex(row.transactionHash, 14, 10)}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <CopyButton value={row.transactionHash} label="Copy" />
                      <a
                        href={`https://bscscan.com/tx/${row.transactionHash}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded-md border border-white/10 px-2 py-1 text-[11px] font-semibold text-amber-400 hover:border-amber-400/40"
                      >
                        BscScan
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}

            {/* Stage 4: Rejected / Failed */}
            {isRejectedOrFailed ? (
              <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
                <div className="font-bold">
                  {row.status === 'FAILED' ? 'Payment Failed' : 'Request Rejected'}
                </div>
                <p className="mt-1 leading-relaxed opacity-90">
                  {row.rejectionReason || 'No reason recorded.'}
                </p>
                <p className="mt-1.5 text-[11px] opacity-70">
                  Reserved USDT was returned to the customer&apos;s available balance.
                </p>
              </div>
            ) : null}
          </>
        )}
      </aside>
    </>
  );
}
