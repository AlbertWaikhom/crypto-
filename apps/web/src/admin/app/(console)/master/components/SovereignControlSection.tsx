'use client';

import * as React from 'react';
import Link from 'next/link';
import { ArrowUpRight, Power } from 'lucide-react';
import { Button, CopyButton, DecryptedText, formatUsdt, shortenHex } from '@navrix/ui';
import type { MasterOverviewResponse } from '../masteradmindashboard';
import styles from '../master.module.css';

export type BreakerKey = 'DEPOSITS_ENABLED' | 'WITHDRAWALS_ENABLED' | 'MAINTENANCE_MODE';

interface SovereignControlSectionProps {
  reconciliation: MasterOverviewResponse['reconciliation'];
  vaultTelemetry: MasterOverviewResponse['vaultTelemetry'];
  runtime: MasterOverviewResponse['runtime'];
  roleBreakdown?: MasterOverviewResponse['roleBreakdown'];
  recentAudits?: MasterOverviewResponse['recentAudits'];
  togglingKey: BreakerKey | null;
  onToggleBreaker: (key: BreakerKey, enabled: boolean) => void | Promise<void>;
}

export function SovereignControlSection({
  reconciliation,
  vaultTelemetry,
  runtime,
  roleBreakdown = [],
  recentAudits = [],
  togglingKey,
  onToggleBreaker,
}: SovereignControlSectionProps) {
  return (
    <section className={styles.bentoRow} aria-label="Sovereign Solvency & Governance">
      {/* Col 1: Double-Entry Solvency Proof */}
      <div className={styles.panel}>
        <div className="mb-3 flex items-start justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-100">Double-Entry Solvency Proof</h2>
            <p className="text-xs text-slate-400">Wallet liabilities vs. append-only ledger</p>
          </div>
          <Link
            href="/admin/ledger"
            className="inline-flex items-center gap-1 text-xs font-semibold text-amber-400 hover:text-amber-300"
          >
            <span>Ledger</span>
            <ArrowUpRight className="h-3 w-3" />
          </Link>
        </div>

        <div className="space-y-1.5 text-xs">
          <div className="flex items-center justify-between py-1">
            <span className="text-slate-400">Sum Available</span>
            <span className="font-mono text-slate-200 tabular-nums">
              {formatUsdt(reconciliation.sumAvailable)} USDT
            </span>
          </div>
          <div className="flex items-center justify-between py-1">
            <span className="text-slate-400">Sum Locked (Payouts)</span>
            <span className="font-mono text-slate-200 tabular-nums">
              {formatUsdt(reconciliation.sumLocked)} USDT
            </span>
          </div>
          <div className="flex items-center justify-between py-1">
            <span className="text-slate-400">Sum Invested</span>
            <span className="font-mono text-slate-200 tabular-nums">
              {formatUsdt(reconciliation.sumInvested)} USDT
            </span>
          </div>

          <div className="flex items-center justify-between rounded-lg border border-amber-400/20 bg-amber-500/[0.06] px-2.5 py-2 font-bold text-slate-100">
            <span>Total Equity Liability</span>
            <span className="font-mono tabular-nums">
              {formatUsdt(reconciliation.totalWalletEquity)} USDT
            </span>
          </div>

          <div className="flex items-center justify-between py-1">
            <span className="text-slate-400">Ledger Credits</span>
            <span className="font-mono font-bold text-emerald-400 tabular-nums">
              +{formatUsdt(reconciliation.totalLedgerCredits)} USDT
            </span>
          </div>
          <div className="flex items-center justify-between py-1">
            <span className="text-slate-400">Ledger Debits</span>
            <span className="font-mono font-bold text-rose-400 tabular-nums">
              -{formatUsdt(reconciliation.totalLedgerDebits)} USDT
            </span>
          </div>
          <div className="flex items-center justify-between py-1 font-bold text-slate-200">
            <span>Net Ledger Balance</span>
            <span className="font-mono tabular-nums">
              {formatUsdt(reconciliation.netLedgerBalance)} USDT
            </span>
          </div>

          <div
            className={`mt-1 flex items-center justify-between rounded-lg border px-2.5 py-2 font-bold ${
              reconciliation.isReconciled
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                : 'border-rose-500/35 bg-rose-500/15 text-rose-300'
            }`}
          >
            <span>Discrepancy</span>
            <span className="font-mono tabular-nums">{reconciliation.discrepancy} USDT</span>
          </div>
        </div>
      </div>

      {/* Col 2: Vault & Emergency Circuit Breakers */}
      <div className={styles.panel}>
        <div className="mb-3 flex items-start justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-100">Vault &amp; Circuit Breakers</h2>
            <p className="text-xs text-slate-400">
              Chain {runtime.chainId} · {runtime.requiredConfirmations} Blks ·{' '}
              {runtime.blockchainMode}
            </p>
          </div>
          <span className="rounded-md border border-amber-400/30 bg-amber-500/10 px-2 py-0.5 font-mono text-[10px] font-bold text-amber-300">
            {runtime.blockchainMode}
          </span>
        </div>

        <div className="space-y-2.5">
          <div
            className={`${styles.innerSurface} flex items-center justify-between gap-2 px-3 py-2`}
          >
            <div className="min-w-0">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Receiving Vault (BEP-20)
              </div>
              <div
                className="font-mono text-xs font-semibold text-slate-100 truncate"
                title={vaultTelemetry.walletAddress}
              >
                <DecryptedText
                  text={shortenHex(vaultTelemetry.walletAddress, 10, 8)}
                  speedMs={18}
                />
              </div>
            </div>
            <CopyButton value={vaultTelemetry.walletAddress} label="Copy" />
          </div>

          <div
            className={`${styles.innerSurface} flex items-center justify-between gap-2 px-3 py-2`}
          >
            <div className="min-w-0">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                USDT Contract
              </div>
              <div
                className="font-mono text-xs font-semibold text-slate-100 truncate"
                title={runtime.usdtContractAddress}
              >
                {shortenHex(runtime.usdtContractAddress, 10, 8)}
              </div>
            </div>
            <CopyButton value={runtime.usdtContractAddress} label="Copy" />
          </div>

          <div className="space-y-2 pt-1">
            {[
              {
                key: 'DEPOSITS_ENABLED' as BreakerKey,
                title: 'USDT Deposits',
                isActive: runtime.depositsEnabled,
                chipText: runtime.depositsEnabled ? 'LIVE' : 'PAUSED',
                chipStyle: runtime.depositsEnabled
                  ? 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300'
                  : 'border-rose-500/35 bg-rose-500/15 text-rose-300',
                btnVariant: runtime.depositsEnabled ? ('danger' as const) : ('gold' as const),
                btnLabel: runtime.depositsEnabled ? 'Pause' : 'Enable',
                nextVal: !runtime.depositsEnabled,
              },
              {
                key: 'WITHDRAWALS_ENABLED' as BreakerKey,
                title: 'USDT Withdrawals',
                isActive: runtime.withdrawalsEnabled,
                chipText: runtime.withdrawalsEnabled ? 'LIVE' : 'PAUSED',
                chipStyle: runtime.withdrawalsEnabled
                  ? 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300'
                  : 'border-rose-500/35 bg-rose-500/15 text-rose-300',
                btnVariant: runtime.withdrawalsEnabled ? ('danger' as const) : ('gold' as const),
                btnLabel: runtime.withdrawalsEnabled ? 'Pause' : 'Enable',
                nextVal: !runtime.withdrawalsEnabled,
              },
              {
                key: 'MAINTENANCE_MODE' as BreakerKey,
                title: 'Maintenance Shield',
                isActive: runtime.maintenanceMode,
                chipText: runtime.maintenanceMode ? 'ACTIVE' : 'OFF',
                chipStyle: runtime.maintenanceMode
                  ? 'border-rose-500/35 bg-rose-500/15 text-rose-300'
                  : 'border-white/10 bg-white/[0.05] text-slate-300',
                btnVariant: runtime.maintenanceMode ? ('gold' as const) : ('danger' as const),
                btnLabel: runtime.maintenanceMode ? 'Disable' : 'Activate',
                nextVal: !runtime.maintenanceMode,
              },
            ].map((b) => (
              <div
                key={b.key}
                className={`${styles.innerSurface} flex items-center justify-between gap-2 px-3 py-2`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-xs font-semibold text-slate-200 truncate">{b.title}</span>
                  <span
                    className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${b.chipStyle}`}
                  >
                    {b.chipText}
                  </span>
                </div>
                <Button
                  type="button"
                  variant={b.btnVariant}
                  size="sm"
                  isLoading={togglingKey === b.key}
                  onClick={() => onToggleBreaker(b.key, b.nextVal)}
                >
                  <Power className="h-3 w-3" />
                  {b.btnLabel}
                </Button>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Col 3: Executive Audit Stream */}
      <div className={styles.panel}>
        <div className="mb-3 flex items-start justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-100">Executive Audit Stream</h2>
            <p className="text-xs text-slate-400">Live MySQL governance &amp; RBAC feed</p>
          </div>
          <Link
            href="/admin/audit-logs"
            className="inline-flex items-center gap-1 text-xs font-semibold text-amber-400 hover:text-amber-300"
          >
            <span>All Logs</span>
            <ArrowUpRight className="h-3 w-3" />
          </Link>
        </div>

        {roleBreakdown && roleBreakdown.length > 0 ? (
          <div className="mb-2.5 flex flex-wrap gap-1.5">
            {roleBreakdown.map((r) => (
              <span
                key={r.role}
                className="rounded-md border border-white/[0.08] bg-[#07080b] px-2 py-0.5 text-[10px] font-semibold text-slate-300"
              >
                {r.role}: <strong className="text-amber-300">{r._count._all}</strong>
              </span>
            ))}
          </div>
        ) : null}

        <div className={`${styles.scrollFeed} space-y-2`}>
          {recentAudits.length === 0 ? (
            <p className="py-10 text-center text-xs text-slate-500">
              No audit events recorded yet.
            </p>
          ) : (
            recentAudits.map((log) => (
              <div key={log.id} className={`${styles.innerSurface} px-3 py-2`}>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[11px] font-bold text-amber-300 truncate">
                    {log.action}
                  </span>
                  <span className="font-mono text-[10px] text-slate-500 shrink-0">
                    {new Date(log.createdAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>
                <div className="mt-0.5 text-[11px] text-slate-400 truncate">
                  {log.targetType} ({log.targetId}) · {log.admin?.name || 'System'}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </section>
  );
}
