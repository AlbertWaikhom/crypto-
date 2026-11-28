'use client';

import * as React from 'react';
import { Clock, Info, Layers, Lock, TrendingUp, Wallet } from 'lucide-react';
import { formatUsdt } from '@navrix/ui';
import { useUiStore } from '../../../../store/ui-store';

function SummaryCard({
  label,
  value,
  subtext,
  icon: Icon,
  accentClass,
  valueClass,
  tooltip,
  loading,
  balanceHidden,
}) {
  return (
    <div className="group relative flex flex-col justify-between rounded-2xl border border-white/[0.07] bg-[#0e1118] px-4 py-3.5 transition-colors hover:border-white/[0.14]">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border ${accentClass}`}
          >
            <Icon className="h-3.5 w-3.5" />
          </span>
          <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-400 leading-tight">
            {label}
          </span>
        </div>
        {tooltip ? (
          <span
            title={tooltip}
            className="shrink-0 text-slate-500 hover:text-slate-300 cursor-help"
          >
            <Info className="h-3.5 w-3.5" />
          </span>
        ) : null}
      </div>

      <div className="mt-2.5 flex items-baseline gap-1.5 tabular-nums">
        {loading ? (
          <span className="h-6 w-24 animate-pulse rounded bg-white/10" />
        ) : (
          <>
            <span className={`text-lg sm:text-xl font-extrabold tracking-tight ${valueClass}`}>
              {balanceHidden ? '••••••' : formatUsdt(value)}
            </span>
            <span className="text-[11px] font-semibold text-slate-400">USDT</span>
          </>
        )}
      </div>

      {subtext ? <div className="mt-1 text-[11px] text-slate-500 truncate">{subtext}</div> : null}
    </div>
  );
}

function WithdrawSummaryGridComponent({ summary, loading }) {
  const balanceHidden = useUiStore((s) => s.balanceHidden);

  const earnings = Number(summary?.withdrawableEarnings ?? 0);
  const principal = Number(summary?.availablePrincipal ?? 0);
  const lockedCapital = Number(summary?.lockedInvestmentCapital ?? 0);
  const pending = Number(summary?.pendingWithdrawals ?? 0);
  const pendingCount = Number(summary?.pendingWithdrawalsCount ?? 0);
  const minW = Number(summary?.minWithdrawal ?? 20);
  const minProfitW = Number(summary?.minProfitWithdrawal ?? minW);

  return (
    <section
      aria-label="Withdrawal Balance Overview"
      className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5"
    >
      <SummaryCard
        label="Withdrawable Earnings"
        value={earnings}
        subtext="Settled yields eligible anytime"
        icon={TrendingUp}
        accentClass="border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
        valueClass="text-emerald-400"
        tooltip="Settled daily yields credited to your account that are eligible for withdrawal."
        loading={loading}
        balanceHidden={balanceHidden}
      />

      <SummaryCard
        label="Available Principal"
        value={principal}
        subtext="Unlocked & uninvested balance"
        icon={Wallet}
        accentClass="border-sky-500/30 bg-sky-500/10 text-sky-400"
        valueClass="text-slate-100"
        tooltip="Matured investment principal and uninvested wallet funds eligible for withdrawal."
        loading={loading}
        balanceHidden={balanceHidden}
      />

      <SummaryCard
        label="Locked Investment Capital"
        value={lockedCapital}
        subtext="Locked until plan maturity"
        icon={Lock}
        accentClass="border-slate-500/30 bg-slate-500/10 text-slate-300"
        valueClass="text-slate-200"
        tooltip="Principal actively deployed across ongoing investment plans; automatically unlocks at maturity."
        loading={loading}
        balanceHidden={balanceHidden}
      />

      <SummaryCard
        label="Pending Withdrawals"
        value={pending}
        subtext={
          pendingCount > 0
            ? `${pendingCount} request${pendingCount > 1 ? 's' : ''} in review/payout`
            : 'No pending requests'
        }
        icon={Clock}
        accentClass="border-amber-500/30 bg-amber-500/10 text-amber-400"
        valueClass={pending > 0 ? 'text-amber-300' : 'text-slate-200'}
        tooltip="Funds currently reserved across Pending Review, Approved, and Processing withdrawals."
        loading={loading}
        balanceHidden={balanceHidden}
      />

      <SummaryCard
        label="Minimum Withdrawal"
        value={minW}
        subtext={
          minProfitW !== minW
            ? `Earnings min: ${formatUsdt(minProfitW)} USDT`
            : `Max ${formatUsdt(summary?.maxWithdrawal ?? 50000)} USDT/req`
        }
        icon={Layers}
        accentClass="border-amber-500/25 bg-amber-500/10 text-amber-300"
        valueClass="text-slate-100"
        tooltip="Minimum USDT amount required per withdrawal request according to active platform and plan rules."
        loading={loading}
        balanceHidden={false}
      />
    </section>
  );
}

export const WithdrawSummaryGrid = React.memo(WithdrawSummaryGridComponent);
