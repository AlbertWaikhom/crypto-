'use client';

import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  ExternalLink,
  Layers,
  ShieldCheck,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import { Button, CopyButton, formatUsdt, WithdrawalStatusBadge } from '@navrix/ui';
import { apiRequest } from '../../../../lib/api';
import {
  getNetworkExplorerTxUrl,
  getNetworkLongLabelClient,
} from '../../../../components/PayoutNetworkControls';

function formatSourceDisplay(bucket) {
  const b = String(bucket || 'AUTO').toUpperCase();
  if (b === 'PROFIT') return 'Earnings';
  if (b === 'PRINCIPAL') return 'Principal';
  return 'All Available';
}

function formatNetworkDisplay(network) {
  return getNetworkLongLabelClient(network || 'BNB_SMART_CHAIN');
}

function buildFallbackTimeline(w, reviewSlaHours = 24) {
  const status = String(w?.status || 'PENDING_REVIEW').toUpperCase();
  const isRejected = status === 'REJECTED';
  const isFailed = status === 'FAILED';
  const isError = isRejected || isFailed;
  const approvedBeyond = ['APPROVED', 'PROCESSING', 'COMPLETED'].includes(status);
  const processingBeyond = ['PROCESSING', 'COMPLETED'].includes(status);
  const isCompleted = status === 'COMPLETED';

  return [
    {
      key: 'SUBMITTED',
      label: 'Request Submitted',
      description: 'Funds reserved securely in withdrawal escrow.',
      state: 'completed',
      timestamp: w?.createdAt || null,
    },
    {
      key: 'REVIEW',
      label: 'Under Admin Review',
      description: isError
        ? w?.rejectionReason || 'Declined or halted during processing.'
        : approvedBeyond
          ? 'Compliance and balance checks passed.'
          : `Queued for verification (within ${reviewSlaHours}h).`,
      state: isError ? 'failed' : approvedBeyond ? 'completed' : 'current',
      timestamp: w?.reviewedAt || null,
    },
    {
      key: 'APPROVED',
      label: 'Approved · Queued',
      description: approvedBeyond
        ? 'Authorized for outbound treasury transfer.'
        : 'Awaiting treasury authorization.',
      state: isError
        ? 'skipped'
        : processingBeyond
          ? 'completed'
          : status === 'APPROVED'
            ? 'current'
            : 'upcoming',
      timestamp: approvedBeyond ? w?.reviewedAt || null : null,
    },
    {
      key: 'PROCESSING',
      label: 'On-Chain Broadcast',
      description: isCompleted
        ? 'BEP-20 payout confirmed on BNB Smart Chain.'
        : status === 'PROCESSING'
          ? 'Transaction broadcast in progress.'
          : 'Starts once treasury signs payout.',
      state: isError
        ? 'skipped'
        : isCompleted
          ? 'completed'
          : status === 'PROCESSING'
            ? 'current'
            : 'upcoming',
      timestamp: null,
    },
    {
      key: 'FINAL',
      label: isRejected ? 'Rejected & Unlocked' : isFailed ? 'Failed & Refunded' : 'Settled on BSC',
      description: isCompleted
        ? 'Completed and debited from your immutable ledger.'
        : isError
          ? 'Escrow unlocked back to your available USDT balance.'
          : 'Final settlement hash recorded.',
      state: isCompleted ? 'completed' : isError ? 'failed' : 'upcoming',
      timestamp: w?.completedAt || (isError ? w?.reviewedAt : null) || null,
    },
  ];
}

export function WithdrawDetailModal({ withdrawal, reviewSlaHours = 24, onClose }) {
  const uid = withdrawal?.withdrawalUid;

  const { data: detailResp, isFetching } = useQuery({
    queryKey: ['withdrawal-detail', uid],
    queryFn: () => apiRequest(`/withdrawals/${encodeURIComponent(uid)}`),
    enabled: Boolean(uid),
    staleTime: 10_000,
  });

  React.useEffect(() => {
    if (!withdrawal) return;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [withdrawal, onClose]);

  if (!withdrawal) return null;

  const row = detailResp || withdrawal;
  const timeline =
    Array.isArray(row.timeline) && row.timeline.length > 0
      ? row.timeline
      : buildFallbackTimeline(row, reviewSlaHours);
  const explorerUrl =
    row.explorerUrl ||
    (row.status === 'COMPLETED' && row.transactionHash
      ? getNetworkExplorerTxUrl(row.network, row.transactionHash)
      : null);
  const assetSym = row.asset || 'USDT';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="wdr-detail-title"
      onClick={onClose}
    >
      <div
        className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-white/[0.12] bg-[#0e1118] p-5 sm:p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/[0.08] pb-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3
                id="wdr-detail-title"
                className="font-mono text-base sm:text-lg font-extrabold text-amber-300"
              >
                {row.withdrawalUid}
              </h3>
              <CopyButton value={row.withdrawalUid} />
              <WithdrawalStatusBadge status={row.status} />
            </div>
            <p className="mt-1 text-xs text-slate-400">
              Requested on {new Date(row.createdAt).toLocaleString()}
              {isFetching ? ' · Syncing latest state...' : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-white/5 hover:text-slate-100"
            aria-label="Close details"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Rejection / Failure Alert */}
        {row.rejectionReason ? (
          <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-rose-500/35 bg-rose-500/10 p-3.5 text-xs text-rose-200">
            <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400 mt-0.5" />
            <div>
              <div className="font-bold text-rose-300">
                {row.status === 'FAILED'
                  ? 'Settlement Failed — Balance Returned'
                  : 'Request Declined — Balance Unlocked'}
              </div>
              <p className="mt-0.5">{row.rejectionReason}</p>
            </div>
          </div>
        ) : null}

        {/* Financial Breakdown Grid */}
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-white/[0.07] bg-[#07080b] p-3">
            <div className="text-[10px] uppercase tracking-wider text-slate-400">Gross Amount</div>
            <div className="mt-1 font-mono text-sm font-bold text-slate-100 tabular-nums">
              {formatUsdt(row.amount)} {assetSym}
            </div>
          </div>
          <div className="rounded-xl border border-white/[0.07] bg-[#07080b] p-3">
            <div className="text-[10px] uppercase tracking-wider text-slate-400">
              Transaction Fee
            </div>
            <div className="mt-1 font-mono text-sm font-bold text-slate-300 tabular-nums">
              {formatUsdt(row.feeAmount || 0)} {assetSym}
            </div>
          </div>
          <div className="rounded-xl border border-white/[0.07] bg-[#07080b] p-3">
            <div className="text-[10px] uppercase tracking-wider text-slate-400">
              Net Receivable
            </div>
            <div className="mt-1 font-mono text-sm font-extrabold text-emerald-400 tabular-nums">
              {formatUsdt(row.netAmount || row.amount)} {assetSym}
            </div>
          </div>
          <div className="rounded-xl border border-white/[0.07] bg-[#07080b] p-3">
            <div className="text-[10px] uppercase tracking-wider text-slate-400">Source</div>
            <div className="mt-1 flex items-center gap-1.5 text-xs font-bold text-slate-100">
              <Layers className="h-3.5 w-3.5 text-amber-400" />
              <span>{row.sourceLabel || formatSourceDisplay(row.sourceBucket)}</span>
            </div>
          </div>
        </div>

        {/* Wallet & On-chain metadata */}
        <div className="mt-4 space-y-2.5 rounded-xl border border-white/[0.07] bg-[#07080b] p-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-slate-400">
              <Wallet className="h-3.5 w-3.5 text-amber-400" />
              <span>Destination Wallet</span>
            </span>
            <div className="flex items-center gap-1.5 font-mono text-slate-100 break-all">
              <span>{row.destinationAddress}</span>
              <CopyButton value={row.destinationAddress} />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-slate-400">Network</span>
            <span className="font-semibold text-amber-300">
              {row.networkLabel || formatNetworkDisplay(row.network)}
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-slate-400">Transaction Hash</span>
            {row.transactionHash ? (
              <div className="flex flex-wrap items-center gap-2 font-mono text-emerald-300 break-all">
                <span>{row.transactionHash}</span>
                <CopyButton value={row.transactionHash} />
                {explorerUrl ? (
                  <a
                    href={explorerUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-md border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 font-sans text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/20"
                  >
                    <span>View Receipt</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                ) : null}
              </div>
            ) : (
              <span className="text-slate-500">Pending treasury broadcast</span>
            )}
          </div>
        </div>

        {/* Visual Progress Timeline */}
        <div className="mt-5">
          <h4 className="mb-3 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-300">
            <ShieldCheck className="h-3.5 w-3.5 text-amber-400" />
            <span>Settlement Timeline</span>
          </h4>
          <ol className="space-y-3">
            {timeline.map((step, idx) => {
              const isCompleted = step.state === 'completed';
              const isCurrent = step.state === 'current';
              const isFailed = step.state === 'failed';
              return (
                <li key={step.key || idx} className="flex items-start gap-3">
                  <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-[11px] font-bold">
                    {isCompleted ? (
                      <span className="flex h-6 w-6 items-center justify-center rounded-full border border-emerald-500/40 bg-emerald-500/15 text-emerald-400">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      </span>
                    ) : isFailed ? (
                      <span className="flex h-6 w-6 items-center justify-center rounded-full border border-rose-500/40 bg-rose-500/15 text-rose-400">
                        <XCircle className="h-3.5 w-3.5" />
                      </span>
                    ) : isCurrent ? (
                      <span className="flex h-6 w-6 items-center justify-center rounded-full border border-sky-400/50 bg-sky-500/15 text-sky-300">
                        <Clock className="h-3.5 w-3.5" />
                      </span>
                    ) : (
                      <span className="flex h-6 w-6 items-center justify-center rounded-full border border-white/10 bg-white/[0.03] text-slate-500">
                        {idx + 1}
                      </span>
                    )}
                  </div>
                  <div className="min-w-0 flex-1 border-b border-white/[0.05] pb-2.5 last:border-none last:pb-0">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span
                        className={`text-xs font-bold ${
                          isCompleted
                            ? 'text-slate-100'
                            : isFailed
                              ? 'text-rose-300'
                              : isCurrent
                                ? 'text-sky-300'
                                : 'text-slate-400'
                        }`}
                      >
                        {step.label}
                      </span>
                      {step.timestamp ? (
                        <span className="font-mono text-[10px] text-slate-500">
                          {new Date(step.timestamp).toLocaleString()}
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-400">{step.description}</p>
                  </div>
                </li>
              );
            })}
          </ol>
        </div>

        <div className="mt-5 flex justify-end">
          <Button type="button" variant="ghost" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </div>
  );
}
