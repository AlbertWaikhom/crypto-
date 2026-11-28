'use client';

import * as React from 'react';
import { AlertTriangle, CheckCircle2, ShieldCheck, X } from 'lucide-react';
import { Button, formatUsdt } from '@navrix/ui';
import type { AutomatedYieldTelemetry } from '../types';
import styles from '../interest.module.css';

export type AdminActionMode = 'sweep' | 'maturities';

interface ActionConfirmModalProps {
  mode: AdminActionMode | null;
  telemetry?: AutomatedYieldTelemetry;
  isSubmitting: boolean;
  executionResult: {
    title: string;
    processedCount: number;
    successCount: number;
    skippedCount: number;
    failedCount: number;
    amountDistributed?: string;
  } | null;
  onConfirm: () => void;
  onClose: () => void;
}

export function ActionConfirmModal({
  mode,
  telemetry,
  isSubmitting,
  executionResult,
  onConfirm,
  onClose,
}: ActionConfirmModalProps) {
  if (!mode) return null;

  const prev = telemetry?.actionPreview;
  const isSweep = mode === 'sweep';
  const eligibleCount = isSweep
    ? (prev?.dueEligibleInvestmentsCount ?? 0)
    : (prev?.dueMaturitiesCount ?? 0);
  const pendingCount = isSweep ? (prev?.dueSchedulesCount ?? 0) : (prev?.dueMaturitiesCount ?? 0);
  const scheduledAmount = Number(
    isSweep ? (prev?.dueSchedulesAmountUsdt ?? 0) : (prev?.dueMaturitiesPrincipalUsdt ?? 0),
  );
  const availFunding = Number(
    prev?.availableFundingUsdt ?? telemetry?.availableFundingBalance ?? 0,
  );
  const shortfall = Number(
    isSweep ? (prev?.dueSweepShortfallUsdt ?? 0) : (prev?.dueMaturitiesShortfallUsdt ?? 0),
  );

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
            <h2 className="text-base font-bold text-slate-50">
              {executionResult
                ? executionResult.title
                : isSweep
                  ? 'Confirm Automated Yield Sweep'
                  : 'Confirm Maturity Settlement Sweep'}
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              {executionResult
                ? 'Execution completed and recorded in the immutable audit trail.'
                : isSweep
                  ? 'Processes only eligible due schedule entries up to current UTC timestamp.'
                  : 'Transitions matured positions and processes authorized principal settlements.'}
            </p>
          </div>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            aria-label="Close confirmation dialog"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-white/[0.06] hover:text-slate-100 cursor-pointer disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {executionResult ? (
          <div className="mt-4 space-y-3">
            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className={`${styles.innerSurface} p-3`}>
                <div className="text-slate-400">Processed</div>
                <div className="mt-1 font-mono text-base font-bold text-slate-100">
                  {executionResult.processedCount}
                </div>
              </div>
              <div className={`${styles.innerSurface} p-3`}>
                <div className="text-slate-400">Successful</div>
                <div className="mt-1 font-mono text-base font-bold text-emerald-400">
                  {executionResult.successCount}
                </div>
              </div>
              <div className={`${styles.innerSurface} p-3`}>
                <div className="text-slate-400">Skipped / Excluded</div>
                <div className="mt-1 font-mono text-base font-bold text-amber-300">
                  {executionResult.skippedCount}
                </div>
              </div>
              <div className={`${styles.innerSurface} p-3`}>
                <div className="text-slate-400">Failed</div>
                <div
                  className={`mt-1 font-mono text-base font-bold ${
                    executionResult.failedCount > 0 ? 'text-rose-400' : 'text-slate-300'
                  }`}
                >
                  {executionResult.failedCount}
                </div>
              </div>
            </div>

            {executionResult.amountDistributed !== undefined ? (
              <div className="flex items-center justify-between rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs">
                <span className="font-semibold text-emerald-200">Total Amount Credited</span>
                <span className="font-mono font-bold text-emerald-300">
                  {formatUsdt(executionResult.amountDistributed)} USDT
                </span>
              </div>
            ) : null}

            <div className="flex justify-end pt-2">
              <Button type="button" variant="gold" size="sm" onClick={onClose}>
                <CheckCircle2 className="h-3.5 w-3.5" />
                Done
              </Button>
            </div>
          </div>
        ) : (
          <div className="mt-4 space-y-3">
            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className={`${styles.innerSurface} p-3`}>
                <div className="text-slate-400">Eligible Investments</div>
                <div className="mt-1 font-mono text-base font-bold text-slate-100">
                  {eligibleCount}
                </div>
              </div>
              <div className={`${styles.innerSurface} p-3`}>
                <div className="text-slate-400">
                  {isSweep ? 'Pending Due Entries' : 'Due Maturities'}
                </div>
                <div className="mt-1 font-mono text-base font-bold text-amber-300">
                  {pendingCount}
                </div>
              </div>
              <div className={`${styles.innerSurface} p-3`}>
                <div className="text-slate-400">Scheduled Amount</div>
                <div className="mt-1 font-mono text-sm font-bold text-slate-100">
                  {formatUsdt(scheduledAmount)} USDT
                </div>
              </div>
              <div className={`${styles.innerSurface} p-3`}>
                <div className="text-slate-400">Available Funding</div>
                <div className="mt-1 font-mono text-sm font-bold text-emerald-400">
                  {formatUsdt(availFunding)} USDT
                </div>
              </div>
            </div>

            {shortfall > 0 ? (
              <div className="flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 p-3 text-xs text-rose-200">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                <div>
                  <div className="font-bold">
                    Potential Funding Shortfall: {formatUsdt(shortfall)} USDT
                  </div>
                  <p className="mt-0.5 text-[11px] opacity-85">
                    Verified net treasury funds are below total scheduled commitments. Only funded,
                    eligible entries can settle safely without creating unfunded credits.
                  </p>
                </div>
              </div>
            ) : (
              <div className="flex items-start gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-200">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                <div>
                  <div className="font-bold">Pre-Execution Safeguards Active</div>
                  <p className="mt-0.5 text-[11px] opacity-85">
                    Advisory MySQL locking and idempotency guards prevent crediting future,
                    weekend-excluded, or already-settled schedule records.
                  </p>
                </div>
              </div>
            )}

            <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-white/10">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={isSubmitting}
                onClick={onClose}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="gold"
                size="sm"
                isLoading={isSubmitting}
                disabled={isSubmitting}
                onClick={onConfirm}
              >
                {isSweep ? 'Confirm & Run Sweep' : 'Confirm & Process Maturities'}
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
