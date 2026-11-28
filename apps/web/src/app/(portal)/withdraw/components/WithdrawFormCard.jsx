'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  ArrowUpFromLine,
  CheckCircle2,
  Coins,
  Info,
  Layers,
  Lock,
  ShieldAlert,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { Button, CopyButton, formatUsdt } from '@navrix/ui';
import { useUiStore } from '../../../../store/ui-store';

function computeClientFeePreview(amountNum, feeConfig) {
  if (!Number.isFinite(amountNum) || amountNum <= 0) {
    return { feeAmount: 0, platformFee: 0, networkFee: 0, netAmount: 0 };
  }
  const feeType = feeConfig?.feeType || 'FIXED';
  const feeValue = Math.max(0, Number(feeConfig?.feeValue || 0));
  const networkFee = Math.max(0, Number(feeConfig?.networkFee || 0));
  const rawPlatform = feeType === 'PERCENT' ? (amountNum * feeValue) / 100 : feeValue;
  const platformFee = Number(rawPlatform.toFixed(4));
  const feeAmount = Number((platformFee + networkFee).toFixed(4));
  const netAmount = Math.max(0, Number((amountNum - feeAmount).toFixed(4)));
  return { feeAmount, platformFee, networkFee, netAmount };
}

export function WithdrawFormCard({
  summary,
  loading,
  sourceBucket,
  onSelectSource,
  amount,
  onChangeAmount,
  onOpenConfirm,
}) {
  const balanceHidden = useUiStore((s) => s.balanceHidden);

  const earningsNum = Number(summary?.withdrawableEarnings ?? 0);
  const principalNum = Number(summary?.availablePrincipal ?? 0);
  const totalAvailNum = Number(summary?.availableTotal ?? 0);
  const minW = Number(summary?.minWithdrawal ?? 20);
  const minProfitW = Number(summary?.minProfitWithdrawal ?? minW);
  const maxW = Number(summary?.maxWithdrawal ?? 50000);

  const walletAddress = summary?.payoutWallet?.address || '';
  const networkLabel = summary?.payoutWallet?.networkLabel || 'BNB Smart Chain (BEP-20)';
  const lockUntil = summary?.payoutWallet?.lockUntil || null;
  const isPaused = Boolean(summary?.maintenanceMode || summary?.withdrawalsEnabled === false);

  const sourceOptions = React.useMemo(() => {
    const canEarnings = earningsNum >= minProfitW;
    const canPrincipal = principalNum >= minW;
    const canAuto = totalAvailNum >= minW;
    return [
      {
        id: 'PROFIT',
        label: 'Earnings',
        amount: earningsNum,
        minReq: minProfitW,
        enabled: canEarnings,
        icon: TrendingUp,
        hint:
          earningsNum <= 0
            ? 'No settled earnings yet'
            : earningsNum < minProfitW
              ? `Requires min ${formatUsdt(minProfitW)} USDT`
              : 'Settled yield earnings',
      },
      {
        id: 'PRINCIPAL',
        label: 'Principal',
        amount: principalNum,
        minReq: minW,
        enabled: canPrincipal,
        icon: Coins,
        hint:
          principalNum <= 0
            ? 'Locked until maturity'
            : principalNum < minW
              ? `Requires min ${formatUsdt(minW)} USDT`
              : 'Unlocked principal balance',
      },
      {
        id: 'AUTO',
        label: 'All Available',
        amount: totalAvailNum,
        minReq: minW,
        enabled: canAuto,
        icon: Layers,
        hint:
          totalAvailNum <= 0
            ? 'No withdrawable funds'
            : totalAvailNum < minW
              ? `Requires min ${formatUsdt(minW)} USDT`
              : 'Earnings + principal combined',
      },
    ];
  }, [earningsNum, principalNum, totalAvailNum, minProfitW, minW]);

  const activeSource = sourceOptions.find((s) => s.id === sourceBucket) || sourceOptions[2];
  const effectiveMin = activeSource.minReq;
  const activeMax = Math.min(activeSource.amount, maxW);

  const parsedAmount = Number(amount);
  const hasTyped = String(amount).trim().length > 0;
  const feePreview = computeClientFeePreview(parsedAmount, summary?.feeConfig);

  let validationError = '';
  if (hasTyped) {
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      validationError = 'Enter a valid positive USDT withdrawal amount.';
    } else if (parsedAmount < effectiveMin) {
      validationError = `Minimum withdrawal for ${activeSource.label} is ${formatUsdt(effectiveMin)} USDT.`;
    } else if (parsedAmount > activeSource.amount) {
      validationError = `Exceeds ${activeSource.label} balance (${formatUsdt(activeSource.amount)} USDT).`;
    } else if (parsedAmount > maxW) {
      validationError = `Maximum single withdrawal limit is ${formatUsdt(maxW)} USDT.`;
    } else if (feePreview.netAmount <= 0) {
      validationError = `Amount must exceed the transaction fee (${formatUsdt(feePreview.feeAmount)} USDT).`;
    }
  }

  const canSubmit =
    !loading &&
    !isPaused &&
    Boolean(walletAddress) &&
    !lockUntil &&
    hasTyped &&
    !validationError &&
    parsedAmount >= effectiveMin &&
    parsedAmount <= activeMax &&
    feePreview.netAmount > 0;

  const handleSelectMax = () => {
    const capped = Math.min(activeSource.amount, maxW);
    if (capped <= 0) return;
    onChangeAmount(capped.toFixed(2));
  };

  const handleSubmitForm = (e) => {
    e.preventDefault();
    if (!canSubmit) return;
    onOpenConfirm({
      sourceBucket: activeSource.id,
      sourceLabel: activeSource.label,
      amount: parsedAmount,
      feeAmount: feePreview.feeAmount,
      platformFee: feePreview.platformFee,
      networkFee: feePreview.networkFee,
      netAmount: feePreview.netAmount,
      destinationAddress: walletAddress,
      networkLabel,
    });
  };

  return (
    <section className="rounded-2xl border border-white/[0.07] bg-[#0e1118] p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-base sm:text-lg font-bold text-slate-100">
            <ArrowUpFromLine className="h-4 w-4 text-amber-400" />
            <span>Withdraw Funds</span>
          </h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Select a balance source, enter the amount, and review fees before confirming.
          </p>
        </div>

        <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-300">
          <span className="flex h-4 w-4 items-center justify-center rounded-full bg-emerald-500 text-[10px] font-extrabold text-slate-950">
            ₮
          </span>
          USDT · BEP-20
        </span>
      </div>

      {isPaused ? (
        <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-amber-500/35 bg-amber-500/10 p-3.5 text-xs text-amber-200">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400 mt-0.5" />
          <div>
            Withdrawals are currently paused by platform administration during maintenance. Your
            balances remain safe and intact.
          </div>
        </div>
      ) : null}

      <form onSubmit={handleSubmitForm} className="mt-5 space-y-5">
        {/* Source Selection */}
        <div>
          <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-2">
            Withdrawal Source
          </label>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            {sourceOptions.map((opt) => {
              const Icon = opt.icon;
              const isSelected = sourceBucket === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  disabled={!opt.enabled}
                  onClick={() => {
                    onSelectSource(opt.id);
                    onChangeAmount('');
                  }}
                  className={`flex flex-col items-start rounded-xl border p-3 text-left transition-all ${
                    isSelected
                      ? 'border-amber-400/75 bg-amber-500/[0.08]'
                      : opt.enabled
                        ? 'border-white/[0.08] bg-white/[0.02] hover:border-white/20 hover:bg-white/[0.04]'
                        : 'border-white/[0.05] bg-white/[0.01] opacity-55 cursor-not-allowed'
                  }`}
                >
                  <div className="flex w-full items-center justify-between gap-1.5">
                    <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                      <Icon
                        className={`h-3.5 w-3.5 ${isSelected ? 'text-amber-400' : 'text-slate-400'}`}
                      />
                      {opt.label}
                    </span>
                    {isSelected ? (
                      <span className="h-2 w-2 rounded-full bg-amber-400" aria-hidden="true" />
                    ) : null}
                  </div>
                  <div className="mt-1.5 font-mono text-sm font-bold text-slate-100 tabular-nums">
                    {balanceHidden ? '••••' : formatUsdt(opt.amount)}{' '}
                    <span className="text-[11px] font-normal text-slate-400">USDT</span>
                  </div>
                  <div className="mt-0.5 text-[10px] text-slate-400 leading-tight">{opt.hint}</div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Amount Input */}
        <div>
          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <label htmlFor="withdraw-amount-input" className="font-semibold text-slate-300">
              Withdrawal Amount (USDT)
            </label>
            <span className="text-slate-400 tabular-nums">
              Available:{' '}
              <strong className="font-mono text-slate-200">
                {balanceHidden ? '••••' : formatUsdt(activeSource.amount)} USDT
              </strong>
            </span>
          </div>

          <div
            className={`flex items-center gap-2 rounded-xl border bg-[#07080b] px-3.5 py-2 transition-colors ${
              validationError
                ? 'border-rose-500/70'
                : 'border-white/[0.09] focus-within:border-amber-400/75'
            }`}
          >
            <input
              id="withdraw-amount-input"
              type="number"
              step="0.01"
              min="0"
              inputMode="decimal"
              value={amount}
              onChange={(e) => onChangeAmount(e.target.value)}
              placeholder={`Min ${formatUsdt(effectiveMin)} USDT`}
              disabled={!activeSource.enabled || isPaused}
              className="w-full bg-transparent text-base font-bold text-slate-100 placeholder:text-slate-600 focus:outline-none tabular-nums"
            />
            <span className="shrink-0 rounded-md bg-white/[0.05] px-2 py-1 text-[11px] font-semibold text-slate-300">
              USDT
            </span>
            <button
              type="button"
              disabled={!activeSource.enabled || activeMax <= 0 || isPaused}
              onClick={handleSelectMax}
              className="shrink-0 rounded-lg border border-amber-400/35 bg-amber-500/10 px-2.5 py-1 text-[11px] font-bold text-amber-300 transition-colors hover:bg-amber-500/20 disabled:opacity-40"
            >
              Max
            </button>
          </div>

          {validationError ? (
            <div className="mt-1.5 flex items-center gap-1.5 text-xs text-rose-400">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              <span>{validationError}</span>
            </div>
          ) : (
            <div className="mt-1.5 text-[11px] text-slate-400">
              Minimum withdrawal for {activeSource.label}:{' '}
              <span className="font-mono font-semibold text-slate-300">
                {formatUsdt(effectiveMin)} USDT
              </span>{' '}
              · Max per request:{' '}
              <span className="font-mono font-semibold text-slate-300">
                {formatUsdt(maxW)} USDT
              </span>
            </div>
          )}
        </div>

        {/* Registered Destination Wallet */}
        <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-300">
              <Wallet className="h-3.5 w-3.5 text-amber-400" />
              <span>Destination Wallet</span>
            </span>

            {!walletAddress ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-rose-500/30 bg-rose-500/10 px-2 py-0.5 text-[10px] font-semibold text-rose-300">
                Not Registered
              </span>
            ) : lockUntil ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/35 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                <Lock className="h-3 w-3" /> Security Hold
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                <CheckCircle2 className="h-3 w-3" /> Verified · Registered
              </span>
            )}
          </div>

          {walletAddress ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.06] bg-[#07080b] px-3 py-2">
                <span className="truncate font-mono text-xs text-slate-100">{walletAddress}</span>
                <div className="flex shrink-0 items-center gap-2">
                  <CopyButton value={walletAddress} />
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                <span>Routed strictly to your verified BEP-20 wallet.</span>
                <Link
                  href="/settings?tab=wallet"
                  className="inline-flex items-center gap-1 font-semibold text-amber-400 hover:text-amber-300"
                >
                  <span>Manage Wallet</span>
                  <ArrowRight className="h-3 w-3" />
                </Link>
              </div>
              {lockUntil ? (
                <div className="flex items-start gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 p-2.5 text-[11px] text-amber-200">
                  <ShieldAlert className="h-4 w-4 shrink-0 text-amber-400 mt-0.5" />
                  <span>
                    Recent wallet change triggered a temporary 24h security hold until{' '}
                    <strong className="font-mono">{new Date(lockUntil).toLocaleString()}</strong>.
                  </span>
                </div>
              ) : null}
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-500/25 bg-rose-500/[0.07] p-3 text-xs">
              <span className="text-rose-200">
                Register your external BNB Smart Chain (BEP-20) wallet in Account Settings before
                submitting a withdrawal.
              </span>
              <Link
                href="/settings?tab=wallet"
                className="inline-flex items-center gap-1 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-400 transition-colors"
              >
                Register Wallet
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          )}
        </div>

        {/* Network & Fee Settlement Breakdown */}
        <div className="grid grid-cols-1 gap-3 rounded-xl border border-white/[0.07] bg-white/[0.02] p-3.5 sm:grid-cols-3">
          <div>
            <div className="text-[11px] text-slate-400">Network</div>
            <div className="mt-0.5 text-xs font-bold text-amber-300">{networkLabel}</div>
          </div>
          <div>
            <div className="flex items-center gap-1 text-[11px] text-slate-400">
              <span>Transaction Fee</span>
              <span
                title={`Platform Fee: ${formatUsdt(feePreview.platformFee)} USDT · Network Fee: ${formatUsdt(feePreview.networkFee)} USDT`}
                className="cursor-help text-slate-500 hover:text-slate-300"
              >
                <Info className="h-3 w-3" />
              </span>
            </div>
            <div className="mt-0.5 font-mono text-xs font-bold text-slate-200 tabular-nums">
              {formatUsdt(hasTyped ? feePreview.feeAmount : summary?.feeConfig?.networkFee || 0)}{' '}
              USDT
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">You Will Receive</div>
            <div className="mt-0.5 font-mono text-sm font-extrabold text-emerald-400 tabular-nums">
              {hasTyped && !validationError ? formatUsdt(feePreview.netAmount) : '0.00'} USDT
            </div>
          </div>
        </div>

        {/* Compatibility Notice */}
        <div className="flex items-start gap-2 rounded-xl border border-amber-500/20 bg-amber-500/[0.05] px-3 py-2.5 text-[11px] text-slate-300">
          <Info className="h-3.5 w-3.5 shrink-0 text-amber-400 mt-0.5" />
          <span>
            Confirm your registered destination address supports{' '}
            <strong className="text-slate-100">USDT on BNB Smart Chain (BEP-20)</strong>. Transfers
            cannot be reversed once settled on-chain.
          </span>
        </div>

        <Button
          type="submit"
          variant="gold"
          disabled={!canSubmit}
          className="w-full py-3 text-sm font-bold"
        >
          <ArrowUpFromLine className="h-4 w-4" />
          <span>
            {hasTyped && parsedAmount > 0 && !validationError
              ? `Review & Withdraw ${formatUsdt(parsedAmount)} USDT`
              : 'Review & Withdraw USDT'}
          </span>
        </Button>
      </form>
    </section>
  );
}
