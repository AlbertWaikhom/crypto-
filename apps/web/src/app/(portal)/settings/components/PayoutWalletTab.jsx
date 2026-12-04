'use client';

import * as React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { motion, AnimatePresence } from 'framer-motion';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Pencil,
  Plus,
  ShieldCheck,
  Star,
  Trash2,
  Wallet,
} from 'lucide-react';
import { Button, CopyButton } from '@navrix/ui';
import { apiRequest, ClientApiError } from '../../../../lib/api';
import {
  AddEditPayoutWalletModal,
  getNetworkLongLabelClient,
  getStandardTagClient,
  NetworkCoinIcon,
  formatNetworkFeeTag,
} from '../../../../components/PayoutNetworkControls';
import styles from '../settings.module.css';

export function PayoutWalletTab({ me, loading }) {
  const queryClient = useQueryClient();

  const { data: withdrawalSummary } = useQuery({
    queryKey: ['withdrawal-summary'],
    queryFn: () => apiRequest('/withdrawals/summary'),
    staleTime: 15_000,
    enabled: !Array.isArray(me?.supportedPayoutNetworks) || me.supportedPayoutNetworks.length === 0,
  });

  const supportedNetworks = React.useMemo(() => {
    if (Array.isArray(me?.supportedPayoutNetworks) && me.supportedPayoutNetworks.length > 0) {
      return me.supportedPayoutNetworks;
    }
    if (
      Array.isArray(withdrawalSummary?.supportedNetworks) &&
      withdrawalSummary.supportedNetworks.length > 0
    ) {
      return withdrawalSummary.supportedNetworks;
    }
    return [];
  }, [me, withdrawalSummary]);

  const payoutWallets = React.useMemo(() => {
    if (Array.isArray(me?.payoutWallets) && me.payoutWallets.length > 0) {
      return me.payoutWallets;
    }
    if (
      Array.isArray(withdrawalSummary?.payoutWallets) &&
      withdrawalSummary.payoutWallets.length > 0
    ) {
      return withdrawalSummary.payoutWallets;
    }
    return [];
  }, [me, withdrawalSummary]);

  const [modalOpen, setModalOpen] = React.useState(false);
  const [editingWallet, setEditingWallet] = React.useState(null);
  const [busyId, setBusyId] = React.useState(null);
  const [statusFeedback, setStatusFeedback] = React.useState(null);

  const invalidateAll = async (updatedMe) => {
    if (updatedMe) {
      queryClient.setQueryData(['users-me'], updatedMe);
    }
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['users-me'] }),
      queryClient.invalidateQueries({ queryKey: ['withdrawal-summary'] }),
    ]);
  };

  const handleSetDefault = async (wallet) => {
    setStatusFeedback(null);
    setBusyId(wallet.id);
    try {
      const updatedMe = await apiRequest(`/users/me/payout-wallets/${wallet.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ setDefault: true }),
      });
      await invalidateAll(updatedMe);
      setStatusFeedback({
        type: 'ok',
        message: `"${wallet.label}" set as your primary default payout wallet.`,
      });
    } catch (err) {
      setStatusFeedback({
        type: 'err',
        message: err instanceof ClientApiError ? err.message : 'Unable to set default wallet.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleRemove = async (wallet) => {
    if (
      typeof window !== 'undefined' &&
      !window.confirm(`Remove payout wallet "${wallet.label}" (${wallet.address})?`)
    ) {
      return;
    }
    setStatusFeedback(null);
    setBusyId(wallet.id);
    try {
      const updatedMe = await apiRequest(`/users/me/payout-wallets/${wallet.id}`, {
        method: 'DELETE',
      });
      await invalidateAll(updatedMe);
      setStatusFeedback({
        type: 'ok',
        message: `Removed "${wallet.label}" from your saved payout wallets.`,
      });
    } catch (err) {
      setStatusFeedback({
        type: 'err',
        message: err instanceof ClientApiError ? err.message : 'Unable to remove wallet.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const activeNetworkCount = supportedNetworks.filter(
    (n) => n.isAvailableForWithdrawal !== false,
  ).length;

  return (
    <section className={styles.card} aria-labelledby="payout-wallets-heading">
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-amber-400/25 bg-amber-500/10 text-amber-400">
            <Wallet className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <h2 id="payout-wallets-heading" className="text-base font-bold text-slate-100">
              Multi-Network Payout Wallets
            </h2>
            <p className="text-xs text-slate-400">
              Manage destination wallets across all Master Admin supported blockchain networks.
            </p>
          </div>
        </div>
        <Button
          type="button"
          variant="gold"
          size="sm"
          disabled={loading}
          onClick={() => {
            setEditingWallet(null);
            setModalOpen(true);
          }}
        >
          <Plus className="mr-1.5 h-3.5 w-3.5" />
          Add Payout Wallet
        </Button>
      </div>

      {/* Supported Active Admin Networks Strip */}
      <div className="mb-5 rounded-xl border border-amber-500/20 bg-amber-500/[0.04] px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-amber-300">
            Active Withdrawal Networks ({activeNetworkCount})
          </span>
          <span className="text-[11px] text-slate-400">
            Limits &amp; fees sync automatically with platform treasury policy
          </span>
        </div>
        {supportedNetworks.length > 0 ? (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {supportedNetworks.map((net) => {
              const enabled = net.isAvailableForWithdrawal !== false;
              return (
                <span
                  key={net.id}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium ${
                    enabled
                      ? 'border-white/[0.1] bg-[#07090e] text-slate-200'
                      : 'border-rose-500/25 bg-rose-500/5 text-rose-300/80 line-through'
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      enabled ? 'bg-emerald-400' : 'bg-rose-400'
                    }`}
                  />
                  <span>{net.standardLabel}</span>
                  <span className="text-slate-400">
                    ({net.minWithdrawal}–{Number(net.maxWithdrawal).toLocaleString()} {net.symbol})
                  </span>
                </span>
              );
            })}
          </div>
        ) : (
          <p className="mt-1.5 text-[11px] text-slate-400">
            No active payout networks configured yet.
          </p>
        )}
      </div>

      {statusFeedback && (
        <div
          className={`mb-4 flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-xs ${
            statusFeedback.type === 'ok'
              ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
              : 'border-rose-500/35 bg-rose-500/10 text-rose-300'
          }`}
        >
          <span>{statusFeedback.message}</span>
          <button
            type="button"
            onClick={() => setStatusFeedback(null)}
            className="text-[11px] underline opacity-80 hover:opacity-100"
          >
            Dismiss
          </button>
        </div>
      )}

      {loading ? (
        <div className="space-y-3 animate-pulse">
          <div className="h-24 rounded-xl bg-white/[0.04]" />
          <div className="h-24 rounded-xl bg-white/[0.04]" />
        </div>
      ) : payoutWallets.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-white/[0.12] bg-[#07080b] p-6 text-center">
          <Wallet className="mx-auto h-8 w-8 text-amber-400/80" />
          <h3 className="mt-2.5 text-sm font-bold text-slate-100">No Payout Wallets Configured</h3>
          <p className="mx-auto mt-1 max-w-md text-xs text-slate-400">
            Add at least one destination wallet across any enabled network (e.g. USDT BEP-20,
            TRC-20, or ERC-20) to receive withdrawals seamlessly.
          </p>
          <Button
            type="button"
            variant="gold"
            size="sm"
            className="mt-4"
            onClick={() => {
              setEditingWallet(null);
              setModalOpen(true);
            }}
          >
            <Plus className="mr-1.5 h-3.5 w-3.5" />
            Add First Payout Wallet
          </Button>
        </div>
      ) : (
        <div className="space-y-3">
          <AnimatePresence initial={false}>
            {payoutWallets.map((w) => {
              const lockActive = w.lockUntil && new Date(w.lockUntil) > new Date();
              const netDisabled = w.networkEnabled === false;
              const isBusy = busyId === w.id;
              return (
                <motion.div
                  key={w.id}
                  layout
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.18 }}
                  className={`rounded-2xl border p-4 transition-colors ${
                    w.isDefault
                      ? 'border-amber-500/40 bg-amber-500/[0.04]'
                      : 'border-white/[0.08] bg-[#07080b]'
                  }`}
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="flex min-w-0 items-start gap-3">
                      <NetworkCoinIcon symbol={w.asset || 'USDT'} />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-slate-100">{w.label}</span>
                          <span className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[11px] font-semibold text-amber-300">
                            {w.asset} ({getStandardTagClient(w.network)})
                          </span>
                          {w.isDefault && (
                            <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">
                              <Star className="h-3 w-3 fill-emerald-400" />
                              Default
                            </span>
                          )}
                          {lockActive ? (
                            <span className="inline-flex items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-300">
                              <Clock className="h-3 w-3" /> Security Hold
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/25 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-300">
                              <ShieldCheck className="h-3 w-3" /> Ready
                            </span>
                          )}
                          {netDisabled && (
                            <span className="inline-flex items-center gap-1 rounded-md border border-rose-500/30 bg-rose-500/10 px-2 py-0.5 text-[11px] font-semibold text-rose-300">
                              <AlertTriangle className="h-3 w-3" /> Network Paused
                            </span>
                          )}
                        </div>

                        <div className="mt-2 flex flex-wrap items-center gap-2 font-mono text-xs text-slate-200 break-all">
                          <span>{w.address}</span>
                          <CopyButton value={w.address} />
                        </div>

                        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-400">
                          <span>{w.networkLabel || getNetworkLongLabelClient(w.network)}</span>
                          {w.minWithdrawal !== undefined && w.maxWithdrawal !== undefined && (
                            <span>
                              Limits: {w.minWithdrawal}–{Number(w.maxWithdrawal).toLocaleString()}{' '}
                              {w.asset}
                            </span>
                          )}
                          {w.feeConfig && (
                            <span>Fee: {formatNetworkFeeTag(w.feeConfig, w.asset)}</span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {!w.isDefault && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={isBusy}
                          onClick={() => handleSetDefault(w)}
                        >
                          <CheckCircle2 className="mr-1 h-3.5 w-3.5" />
                          Set Default
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={isBusy}
                        onClick={() => {
                          setEditingWallet(w);
                          setModalOpen(true);
                        }}
                      >
                        <Pencil className="mr-1 h-3.5 w-3.5" />
                        Edit
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={isBusy}
                        onClick={() => handleRemove(w)}
                        className="text-rose-300 hover:bg-rose-500/10 hover:text-rose-200"
                      >
                        <Trash2 className="mr-1 h-3.5 w-3.5" />
                        Remove
                      </Button>
                    </div>
                  </div>
                </motion.div>
              );
            })}
          </AnimatePresence>
        </div>
      )}

      <div className="mt-4 flex items-start gap-2 rounded-xl border border-white/[0.06] bg-white/[0.02] p-3 text-[11px] text-slate-400">
        <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
        <span>
          Always verify your destination address matches the exact blockchain network standard
          (e.g., send TRC-20 only to TRON addresses starting with T, and BEP-20/ERC-20 only to 0x
          addresses). Cross-chain transfers to an incompatible wallet cannot be recovered.
        </span>
      </div>

      <AddEditPayoutWalletModal
        open={modalOpen}
        onClose={() => {
          setModalOpen(false);
          setEditingWallet(null);
        }}
        networks={supportedNetworks}
        editingWallet={editingWallet}
        me={me}
        onSaved={async (updatedMe) => {
          await invalidateAll(updatedMe);
          setStatusFeedback({
            type: 'ok',
            message: editingWallet
              ? 'Payout wallet updated successfully.'
              : 'New payout wallet verified and saved.',
          });
        }}
      />
    </section>
  );
}
