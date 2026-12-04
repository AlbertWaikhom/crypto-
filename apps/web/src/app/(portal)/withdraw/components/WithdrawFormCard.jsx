'use client';

import * as React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Lock,
  Plus,
  ShieldAlert,
  Star,
  Wallet,
} from 'lucide-react';
import { Button, CopyButton, formatUsdt } from '@navrix/ui';
import { useUiStore } from '../../../../store/ui-store';
import {
  formatNetworkFeeTag,
  NetworkCoinIcon,
  normalizeNetCodeClient,
  SearchableNetworkSelect,
  validateAddressForNetworkClient,
} from '../../../../components/PayoutNetworkControls';

function clampTwo(n) {
  return Math.max(0, Math.floor((Number(n) || 0) * 100) / 100);
}

function computeClientFeeBreakdown(amount, feeConfig) {
  const num = Number(amount);
  if (!Number.isFinite(num) || num <= 0) {
    return { platformFee: 0, networkFee: 0, totalFee: 0, netAmount: 0 };
  }
  const feeType = String(feeConfig?.feeType || 'FIXED').toUpperCase();
  const feeVal = Math.max(0, Number(feeConfig?.feeValue || 0));
  const netFee = Math.max(0, Number(feeConfig?.networkFee || 0));
  const platformFee = feeType === 'PERCENT' ? (num * feeVal) / 100 : feeVal;
  const totalFee = platformFee + netFee;
  const netAmount = Math.max(0, num - totalFee);
  return { platformFee, networkFee: netFee, totalFee, netAmount };
}

export function WithdrawFormCard({
  summary,
  loading,
  selectedNetwork,
  onSelectNetwork,
  selectedWalletId,
  onSelectWalletId,
  onOpenAddWallet,
  onReviewSubmit,
}) {
  const balanceHidden = useUiStore((s) => s.balanceHidden);

  const [sourceBucket, setSourceBucket] = React.useState('AUTO');
  const [amountInput, setAmountInput] = React.useState('');
  const [validationError, setValidationError] = React.useState(null);

  const supportedNetworks = React.useMemo(
    () => (Array.isArray(summary?.supportedNetworks) ? summary.supportedNetworks : []),
    [summary],
  );
  const allPayoutWallets = React.useMemo(
    () => (Array.isArray(summary?.payoutWallets) ? summary.payoutWallets : []),
    [summary],
  );

  // Filter saved wallets matching the currently chosen blockchain network
  const matchingWallets = React.useMemo(() => {
    if (!selectedNetwork) return [];
    const targetCode = normalizeNetCodeClient(selectedNetwork.network);
    return allPayoutWallets.filter((w) => normalizeNetCodeClient(w.network) === targetCode);
  }, [allPayoutWallets, selectedNetwork]);

  const activeWallet = React.useMemo(() => {
    if (matchingWallets.length === 0) return null;
    return (
      matchingWallets.find((w) => w.id === selectedWalletId) ||
      matchingWallets.find((w) => w.isDefault) ||
      matchingWallets[0]
    );
  }, [matchingWallets, selectedWalletId]);

  const earningsAvailable = Number(summary?.withdrawableEarnings ?? 0);
  const principalAvailable = Number(summary?.availablePrincipal ?? 0);
  const totalAvailable = Number(summary?.availableBalance ?? 0);

  const assetSymbol = selectedNetwork?.symbol || 'USDT';
  const minW = Number(selectedNetwork?.minWithdrawal ?? summary?.minWithdrawal ?? 20);
  const maxW = Number(selectedNetwork?.maxWithdrawal ?? summary?.maxWithdrawal ?? 50000);
  const minProfitW = Math.max(minW, Number(summary?.minProfitWithdrawal ?? minW));
  const feeConfig = React.useMemo(
    () =>
      selectedNetwork
        ? {
            feeType: selectedNetwork.feeType,
            feeValue: selectedNetwork.feeValue,
            networkFee: selectedNetwork.networkFee,
          }
        : summary?.feeConfig || { feeType: 'FIXED', feeValue: 0, networkFee: 0 },
    [selectedNetwork, summary],
  );

  const effectiveMinW = sourceBucket === 'PROFIT' ? minProfitW : minW;

  const isGlobalPaused = Boolean(summary?.maintenanceMode || summary?.withdrawalsEnabled === false);
  const isNetworkAvailable = Boolean(
    selectedNetwork && selectedNetwork.isAvailableForWithdrawal !== false && !isGlobalPaused,
  );

  const walletAddressCheck = React.useMemo(() => {
    if (!activeWallet || !selectedNetwork) return { ok: false, message: '' };
    return validateAddressForNetworkClient(activeWallet.address, selectedNetwork.network);
  }, [activeWallet, selectedNetwork]);

  const lockUntil = activeWallet?.lockUntil || null;
  const walletLocked = Boolean(lockUntil && new Date(lockUntil) > new Date());

  const maxForSource =
    sourceBucket === 'PROFIT'
      ? earningsAvailable
      : sourceBucket === 'PRINCIPAL'
        ? principalAvailable
        : totalAvailable;

  const numericAmount = Number(amountInput);
  const hasValidNum = Number.isFinite(numericAmount) && numericAmount > 0;
  const feePreview = React.useMemo(
    () => computeClientFeeBreakdown(amountInput, feeConfig),
    [amountInput, feeConfig],
  );

  const liveAmountIssue = React.useMemo(() => {
    if (!amountInput) return null;
    if (!hasValidNum) return 'Enter a valid numeric withdrawal amount.';
    if (numericAmount < effectiveMinW) {
      return `Minimum withdrawal on ${selectedNetwork?.standardLabel || 'this network'} is ${formatUsdt(effectiveMinW)} ${assetSymbol}.`;
    }
    if (numericAmount > maxW) {
      return `Maximum withdrawal on ${selectedNetwork?.standardLabel || 'this network'} is ${formatUsdt(maxW)} ${assetSymbol}.`;
    }
    if (numericAmount > maxForSource + 1e-8) {
      return `Insufficient balance in selected bucket (available: ${formatUsdt(maxForSource)} ${assetSymbol}).`;
    }
    if (feePreview.netAmount <= 0) {
      return `Amount must exceed network & processing fees (${formatUsdt(feePreview.totalFee)} ${assetSymbol}).`;
    }
    return null;
  }, [
    amountInput,
    hasValidNum,
    numericAmount,
    effectiveMinW,
    maxW,
    maxForSource,
    feePreview,
    selectedNetwork,
    assetSymbol,
  ]);

  const canSubmit =
    !loading &&
    isNetworkAvailable &&
    Boolean(activeWallet) &&
    walletAddressCheck.ok &&
    !walletLocked &&
    hasValidNum &&
    !liveAmountIssue;

  const handleQuickPct = (pct) => {
    setValidationError(null);
    const target = clampTwo(Math.min(maxForSource, maxW) * pct);
    setAmountInput(target > 0 ? String(target) : '');
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    setValidationError(null);

    if (!selectedNetwork) {
      setValidationError('Please select a supported cryptocurrency network.');
      return;
    }
    if (!isNetworkAvailable) {
      setValidationError(
        `${selectedNetwork.standardLabel} withdrawals are temporarily disabled by administration.`,
      );
      return;
    }
    if (!activeWallet) {
      setValidationError(
        `Add a ${selectedNetwork.standardLabel} payout wallet before submitting a withdrawal.`,
      );
      return;
    }
    if (!walletAddressCheck.ok) {
      setValidationError(walletAddressCheck.message);
      return;
    }
    if (walletLocked) {
      setValidationError(
        `Selected payout wallet is on a temporary security hold until ${new Date(lockUntil).toLocaleString()}.`,
      );
      return;
    }
    if (!hasValidNum || liveAmountIssue) {
      setValidationError(liveAmountIssue || 'Enter a valid withdrawal amount.');
      return;
    }

    onReviewSubmit({
      amount: Number(numericAmount.toFixed(2)),
      sourceBucket,
      sourceLabel:
        sourceBucket === 'PROFIT'
          ? 'Earnings'
          : sourceBucket === 'PRINCIPAL'
            ? 'Principal'
            : 'All Available Balance',
      asset: assetSymbol,
      network: selectedNetwork.network,
      platformWalletId: selectedNetwork.id,
      networkLabel: selectedNetwork.networkLabel,
      standardLabel: selectedNetwork.standardLabel,
      payoutWalletId: activeWallet.id,
      walletLabel: activeWallet.label,
      destinationAddress: activeWallet.address,
      feeAmount: feePreview.totalFee,
      platformFee: feePreview.platformFee,
      networkFee: feePreview.networkFee,
      netAmount: feePreview.netAmount,
    });
  };

  const sourceOptions = [
    {
      id: 'AUTO',
      label: 'All Available',
      sub: 'Earnings first, then Principal',
      balance: totalAvailable,
    },
    {
      id: 'PROFIT',
      label: 'Earnings Only',
      sub: `Min ${formatUsdt(minProfitW)} ${assetSymbol}`,
      balance: earningsAvailable,
    },
    {
      id: 'PRINCIPAL',
      label: 'Principal Only',
      sub: 'Unlocked capital',
      balance: principalAvailable,
    },
  ];

  return (
    <section className="rounded-2xl border border-white/[0.07] bg-[#0e1118] p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/[0.06] pb-4">
        <div>
          <h2 className="text-base sm:text-lg font-bold text-slate-100">Request Withdrawal</h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Select a Master Admin supported network, choose your payout wallet, and review live
            fees.
          </p>
        </div>
        {selectedNetwork && (
          <div className="inline-flex items-center gap-2 rounded-xl border border-amber-500/25 bg-amber-500/[0.06] px-3 py-1.5 text-xs">
            <NetworkCoinIcon symbol={assetSymbol} size="sm" />
            <div>
              <div className="font-bold text-amber-300">{selectedNetwork.standardLabel}</div>
              <div className="text-[10px] text-slate-400">
                Fee: {formatNetworkFeeTag(feeConfig, assetSymbol)}
              </div>
            </div>
          </div>
        )}
      </div>

      {isGlobalPaused && (
        <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-rose-500/35 bg-rose-500/10 p-3.5 text-xs text-rose-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
          <div>
            <div className="font-bold text-rose-300">Withdrawals Temporarily Paused</div>
            <p className="mt-0.5 text-rose-200/90">
              Platform-wide withdrawals are paused during maintenance. Your funds remain safe.
            </p>
          </div>
        </div>
      )}

      <form onSubmit={handleSubmit} className="mt-5 space-y-5">
        {/* Step 1: Dynamic Supported Network Selector */}
        <div>
          <SearchableNetworkSelect
            networks={supportedNetworks}
            value={selectedNetwork?.id || ''}
            onChange={(net) => {
              setValidationError(null);
              onSelectNetwork(net);
            }}
            disabled={loading}
          />
          {selectedNetwork && !selectedNetwork.isAvailableForWithdrawal && (
            <div className="mt-2 flex items-center gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>
                Withdrawals on {selectedNetwork.standardLabel} are currently disabled by admin.
                Select another active network.
              </span>
            </div>
          )}
        </div>

        {/* Step 2: Saved Payout Wallets for Selected Network (+ Inline Add Wallet) */}
        <div>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Payout Wallet {selectedNetwork ? `(${selectedNetwork.standardLabel})` : ''}
            </span>
            {selectedNetwork && (
              <button
                type="button"
                onClick={() => onOpenAddWallet(selectedNetwork.id)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-amber-400 hover:text-amber-300"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add New Wallet</span>
              </button>
            )}
          </div>

          <AnimatePresence mode="wait">
            {loading ? (
              <div className="h-20 animate-pulse rounded-xl bg-white/[0.04]" />
            ) : matchingWallets.length === 0 ? (
              <motion.div
                key="empty-wallet"
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className="rounded-xl border border-amber-500/30 bg-amber-500/[0.06] p-4"
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-start gap-2.5 text-xs text-amber-100">
                    <Wallet className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                    <div>
                      <div className="font-bold text-amber-300">
                        No {selectedNetwork?.standardLabel || 'matching'} wallet saved yet
                      </div>
                      <p className="mt-0.5 text-amber-200/80">
                        Add a verified wallet for this network right here to proceed cleanly.
                      </p>
                    </div>
                  </div>
                  <Button
                    type="button"
                    variant="gold"
                    size="sm"
                    onClick={() => onOpenAddWallet(selectedNetwork?.id)}
                    className="shrink-0"
                  >
                    <Plus className="mr-1.5 h-3.5 w-3.5" />
                    Add Wallet
                  </Button>
                </div>
              </motion.div>
            ) : (
              <motion.div
                key={`wallets-${selectedNetwork?.id}`}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className="space-y-2"
              >
                {matchingWallets.map((w) => {
                  const selected = activeWallet?.id === w.id;
                  const isLocked = Boolean(w.lockUntil && new Date(w.lockUntil) > new Date());
                  return (
                    <div
                      key={w.id}
                      onClick={() => {
                        setValidationError(null);
                        onSelectWalletId(w.id);
                      }}
                      className={`cursor-pointer rounded-xl border p-3.5 transition-all ${
                        selected
                          ? 'border-amber-400/70 bg-amber-500/[0.07]'
                          : 'border-white/[0.08] bg-[#07080b] hover:border-white/[0.16]'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <input
                            type="radio"
                            name="selected-payout-wallet"
                            checked={selected}
                            onChange={() => onSelectWalletId(w.id)}
                            className="h-3.5 w-3.5 accent-amber-400"
                          />
                          <span className="truncate text-xs font-bold text-slate-100">
                            {w.label}
                          </span>
                          {w.isDefault && (
                            <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                              <Star className="h-2.5 w-2.5 fill-emerald-400" /> Default
                            </span>
                          )}
                          {isLocked ? (
                            <span className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-300">
                              <Clock className="h-2.5 w-2.5" /> Hold
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[10px] font-medium text-emerald-400">
                              <CheckCircle2 className="h-3 w-3" /> Verified
                            </span>
                          )}
                        </div>
                        <CopyButton value={w.address} />
                      </div>
                      <div className="mt-1.5 pl-5 font-mono text-[11px] sm:text-xs text-slate-300 break-all">
                        {w.address}
                      </div>
                    </div>
                  );
                })}
              </motion.div>
            )}
          </AnimatePresence>

          {activeWallet && !walletAddressCheck.ok && (
            <div className="mt-2 flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 p-2.5 text-xs text-rose-300">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{walletAddressCheck.message}</span>
            </div>
          )}

          {walletLocked && (
            <div className="mt-2 flex items-start gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 p-2.5 text-xs text-amber-200">
              <Lock className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              <span>
                Security hold active until {new Date(lockUntil).toLocaleString()} after recent edit.
              </span>
            </div>
          )}
        </div>

        {/* Step 3: Balance Source Selector */}
        <div>
          <span className="mb-2 block text-xs font-semibold uppercase tracking-wider text-slate-400">
            Withdrawal Source
          </span>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {sourceOptions.map((opt) => {
              const selected = sourceBucket === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setSourceBucket(opt.id);
                    setValidationError(null);
                  }}
                  className={`rounded-xl border px-3 py-2.5 text-left transition-all ${
                    selected
                      ? 'border-amber-400/70 bg-amber-500/[0.08]'
                      : 'border-white/[0.08] bg-[#07080b] hover:border-white/[0.18]'
                  }`}
                >
                  <div className="text-xs font-bold text-slate-100">{opt.label}</div>
                  <div className="mt-0.5 font-mono text-xs font-bold text-amber-300 tabular-nums">
                    {balanceHidden ? '••••' : `${formatUsdt(opt.balance)} ${assetSymbol}`}
                  </div>
                  <div className="text-[10px] text-slate-400">{opt.sub}</div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Step 4: Amount Input & Dynamic Limits Caption */}
        <div>
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <label
              htmlFor="wdr-amount-input"
              className="text-xs font-semibold uppercase tracking-wider text-slate-400"
            >
              Amount ({assetSymbol})
            </label>
            <div className="flex items-center gap-1">
              {[
                { label: '25%', pct: 0.25 },
                { label: '50%', pct: 0.5 },
                { label: '75%', pct: 0.75 },
                { label: 'MAX', pct: 1 },
              ].map((b) => (
                <button
                  key={b.label}
                  type="button"
                  onClick={() => handleQuickPct(b.pct)}
                  className="rounded-md border border-white/[0.1] bg-white/[0.03] px-2 py-0.5 text-[10px] font-bold text-slate-300 hover:border-amber-400/50 hover:text-amber-300"
                >
                  {b.label}
                </button>
              ))}
            </div>
          </div>

          <div className="relative">
            <input
              id="wdr-amount-input"
              type="number"
              step="0.01"
              min="0"
              value={amountInput}
              onChange={(e) => {
                setAmountInput(e.target.value);
                setValidationError(null);
              }}
              placeholder={`Enter amount (${effectiveMinW} – ${Number(maxW).toLocaleString()})`}
              className="w-full rounded-xl border border-white/[0.1] bg-[#07080b] px-4 py-3 pr-20 font-mono text-base font-bold text-slate-100 placeholder:text-xs placeholder:font-sans placeholder:text-slate-600 focus:border-amber-400/75 focus:outline-none tabular-nums"
            />
            <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 rounded-md border border-amber-500/25 bg-amber-500/10 px-2 py-0.5 font-mono text-xs font-bold text-amber-300">
              {assetSymbol}
            </span>
          </div>

          {/* Dynamic Min/Max Limits Caption Directly Below Input */}
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400 tabular-nums">
            <span>
              Min: <strong className="text-slate-200">{formatUsdt(effectiveMinW)}</strong>{' '}
              {assetSymbol} · Max: <strong className="text-slate-200">{formatUsdt(maxW)}</strong>{' '}
              {assetSymbol}
            </span>
            <span>
              Available:{' '}
              <strong className="text-emerald-400">
                {balanceHidden ? '••••' : `${formatUsdt(maxForSource)} ${assetSymbol}`}
              </strong>
            </span>
          </div>

          {(liveAmountIssue || validationError) && (
            <div className="mt-2 flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{validationError || liveAmountIssue}</span>
            </div>
          )}
        </div>

        {/* Live Net Receivable & Fee Preview */}
        <div className="rounded-xl border border-white/[0.08] bg-[#07090e] p-4 space-y-2 text-xs tabular-nums">
          <div className="flex items-center justify-between gap-2">
            <span className="text-slate-400">Selected Network</span>
            <span className="font-semibold text-amber-300">
              {selectedNetwork?.standardLabel || '—'}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-slate-400">Processing Fee</span>
            <span className="font-mono text-slate-300">
              {formatUsdt(feePreview.platformFee)} {assetSymbol}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-slate-400">Network Fee</span>
            <span className="font-mono text-slate-300">
              {formatUsdt(feePreview.networkFee)} {assetSymbol}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 border-t border-white/[0.07] pt-2">
            <span className="font-semibold text-slate-200">Net Amount to Receive</span>
            <span className="font-mono text-sm sm:text-base font-extrabold text-emerald-400">
              {formatUsdt(feePreview.netAmount)} {assetSymbol}
            </span>
          </div>
        </div>

        <Button
          type="submit"
          variant="gold"
          size="lg"
          disabled={!canSubmit}
          className="w-full justify-center text-sm font-bold"
        >
          <span>Review &amp; Confirm Withdrawal</span>
          <ArrowRight className="ml-2 h-4 w-4" />
        </Button>
      </form>
    </section>
  );
}
