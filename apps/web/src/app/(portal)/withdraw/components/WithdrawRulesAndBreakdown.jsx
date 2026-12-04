'use client';

import * as React from 'react';
import Link from 'next/link';
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import {
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  PieChart as PieIcon,
  ShieldCheck,
} from 'lucide-react';
import { formatUsdt } from '@navrix/ui';
import { useUiStore } from '../../../../store/ui-store';

function WithdrawRulesAndBreakdownComponent({ summary, selectedNetwork }) {
  const balanceHidden = useUiStore((s) => s.balanceHidden);
  const [rulesExpanded, setRulesExpanded] = React.useState(false);

  const earnings = Math.max(0, Number(summary?.withdrawableEarnings ?? 0));
  const principal = Math.max(0, Number(summary?.availablePrincipal ?? 0));
  const totalAvailable = earnings + principal;

  const assetSymbol = selectedNetwork?.symbol || 'USDT';
  const minW = Number(selectedNetwork?.minWithdrawal ?? summary?.minWithdrawal ?? 20);
  const maxW = Number(selectedNetwork?.maxWithdrawal ?? summary?.maxWithdrawal ?? 50000);
  const minProfitW = Math.max(minW, Number(summary?.minProfitWithdrawal ?? minW));
  const feeConfig = selectedNetwork
    ? {
        feeType: selectedNetwork.feeType,
        feeValue: selectedNetwork.feeValue,
        networkFee: selectedNetwork.networkFee,
      }
    : summary?.feeConfig || { feeType: 'FIXED', feeValue: 0, networkFee: 0 };

  const chartSlices = React.useMemo(() => {
    const raw = [
      { name: 'Withdrawable Earnings', value: earnings, color: '#F5B82E' },
      { name: 'Available Principal', value: principal, color: '#38BDF8' },
    ].filter((s) => s.value > 0);
    if (raw.length === 0) {
      return [
        { name: 'No Available Balance', value: 1, color: 'rgba(148,163,184,0.16)', isEmpty: true },
      ];
    }
    return raw;
  }, [earnings, principal]);

  const earningsPct = totalAvailable > 0 ? ((earnings / totalAvailable) * 100).toFixed(1) : '0.0';
  const principalPct = totalAvailable > 0 ? ((principal / totalAvailable) * 100).toFixed(1) : '0.0';

  const coreRules = [
    {
      title: selectedNetwork ? `${selectedNetwork.standardLabel} Limits` : 'Earnings Withdrawal',
      text: `Withdraw between ${formatUsdt(minW)} and ${formatUsdt(maxW)} ${assetSymbol} (earnings minimum: ${formatUsdt(minProfitW)} ${assetSymbol}).`,
    },
    {
      title: 'Principal Unlock',
      text: 'Invested capital remains locked until maturity, then moves to Available Principal automatically.',
    },
    {
      title: 'Escrow Reservation',
      text: 'Submitted withdrawals immediately lock funds so no duplicate or overdraft requests can occur.',
    },
  ];

  const extendedRules = [
    {
      title: 'Multi-Network Wallet Security',
      text: 'Payouts route exclusively to your verified saved wallets matching the selected blockchain standard.',
    },
    {
      title: 'Fee Transparency',
      text:
        feeConfig.feeValue === 0 && feeConfig.networkFee === 0
          ? `Platform fee for ${selectedNetwork?.standardLabel || 'this network'} is currently 0.00 ${assetSymbol}.`
          : `Active fee structure: ${
              feeConfig.feeType === 'PERCENT'
                ? `${feeConfig.feeValue}% platform fee`
                : `${formatUsdt(feeConfig.feeValue)} ${assetSymbol} platform fee`
            } + ${formatUsdt(feeConfig.networkFee)} ${assetSymbol} network fee.`,
    },
    {
      title: '24/7 Request Window',
      text: 'Automated yield credits pause on Saturdays & Sundays, while withdrawal requests remain open 24/7.',
    },
  ];

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
      {/* Withdrawal Rules Card */}
      <section className="lg:col-span-5 flex flex-col justify-between rounded-2xl border border-white/[0.07] bg-[#0e1118] p-5">
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-base font-bold text-slate-100">
              <ShieldCheck className="h-4 w-4 text-amber-400" />
              <span>Withdrawal Rules</span>
            </h2>
            <Link
              href="/investments"
              className="inline-flex items-center gap-1 text-xs font-semibold text-amber-400 hover:text-amber-300"
            >
              <span>View Active Investments</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <ul className="mt-4 space-y-2.5">
            {coreRules.map((rule) => (
              <li
                key={rule.title}
                className="flex items-start gap-2.5 rounded-xl border border-white/[0.05] bg-white/[0.02] px-3 py-2.5 text-xs"
              >
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400 mt-0.5" />
                <div>
                  <strong className="text-slate-100">{rule.title}:</strong>{' '}
                  <span className="text-slate-400">{rule.text}</span>
                </div>
              </li>
            ))}

            {rulesExpanded
              ? extendedRules.map((rule) => (
                  <li
                    key={rule.title}
                    className="flex items-start gap-2.5 rounded-xl border border-white/[0.05] bg-white/[0.02] px-3 py-2.5 text-xs"
                  >
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-amber-400 mt-0.5" />
                    <div>
                      <strong className="text-slate-100">{rule.title}:</strong>{' '}
                      <span className="text-slate-400">{rule.text}</span>
                    </div>
                  </li>
                ))
              : null}
          </ul>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/[0.06]">
          <button
            type="button"
            onClick={() => setRulesExpanded((prev) => !prev)}
            className="inline-flex items-center gap-1 text-xs font-semibold text-amber-400 hover:text-amber-300"
          >
            <span>{rulesExpanded ? 'Show Fewer Rules' : 'Show Full Settlement Rules'}</span>
            {rulesExpanded ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>

          <Link
            href="/settings?tab=wallet"
            className="text-xs font-medium text-slate-400 hover:text-slate-200"
          >
            Manage Payout Wallet →
          </Link>
        </div>
      </section>

      {/* Withdrawal Breakdown Donut Card */}
      <section className="lg:col-span-7 flex flex-col justify-between rounded-2xl border border-white/[0.07] bg-[#0e1118] p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold text-slate-100">
              <PieIcon className="h-4 w-4 text-amber-400" />
              <span>Withdrawal Breakdown</span>
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Immediate withdrawable balance split (excludes locked capital &amp; pending requests)
            </p>
          </div>
          <span className="font-mono text-xs font-semibold text-slate-300 tabular-nums">
            Total Available:{' '}
            <strong className="text-slate-100">
              {balanceHidden ? '••••' : formatUsdt(totalAvailable)} USDT
            </strong>
          </span>
        </div>

        <div className="my-4 flex flex-col items-center gap-6 sm:flex-row sm:items-center">
          <div className="relative h-[160px] w-[160px] shrink-0">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={chartSlices}
                  dataKey="value"
                  nameKey="name"
                  innerRadius="68%"
                  outerRadius="92%"
                  paddingAngle={totalAvailable > 0 ? 3 : 0}
                  stroke="none"
                  isAnimationActive={false}
                >
                  {chartSlices.map((entry) => (
                    <Cell key={entry.name} fill={entry.color} />
                  ))}
                </Pie>
                {totalAvailable > 0 ? (
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0f131d',
                      borderColor: 'rgba(255,255,255,0.12)',
                      borderRadius: '10px',
                      fontSize: '11px',
                    }}
                    formatter={(v) => [`${formatUsdt(v)} USDT`, 'Eligible']}
                  />
                ) : null}
              </PieChart>
            </ResponsiveContainer>

            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Available
              </span>
              <span className="mt-0.5 font-mono text-sm font-extrabold text-slate-100 tabular-nums">
                {balanceHidden ? '••••' : formatUsdt(totalAvailable)}
              </span>
              <span className="text-[10px] font-semibold text-slate-400">USDT</span>
            </div>
          </div>

          <div className="w-full min-w-0 flex-1 space-y-3">
            <div className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3.5 py-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="h-3 w-3 shrink-0 rounded-full bg-[#F5B82E]" />
                <div className="min-w-0">
                  <div className="truncate text-xs font-semibold text-slate-200">
                    Withdrawable Earnings
                  </div>
                  <div className="text-[11px] text-slate-500">Settled daily yield credits</div>
                </div>
              </div>
              <div className="text-right shrink-0 tabular-nums">
                <div className="font-mono text-xs font-bold text-slate-100">
                  {balanceHidden ? '••••' : `${formatUsdt(earnings)} USDT`}
                </div>
                <div className="text-[11px] font-semibold text-amber-300">{earningsPct}%</div>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3.5 py-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="h-3 w-3 shrink-0 rounded-full bg-[#38BDF8]" />
                <div className="min-w-0">
                  <div className="truncate text-xs font-semibold text-slate-200">
                    Available Principal
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Matured capital &amp; wallet balance
                  </div>
                </div>
              </div>
              <div className="text-right shrink-0 tabular-nums">
                <div className="font-mono text-xs font-bold text-slate-100">
                  {balanceHidden ? '••••' : `${formatUsdt(principal)} USDT`}
                </div>
                <div className="text-[11px] font-semibold text-sky-300">{principalPct}%</div>
              </div>
            </div>

            {totalAvailable <= 0 ? (
              <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] px-3.5 py-2.5 text-[11px] text-slate-400">
                No unlocked balance available yet. Credited weekday yields and matured investment
                principal appear here automatically.
              </div>
            ) : null}
          </div>
        </div>
      </section>
    </div>
  );
}

export const WithdrawRulesAndBreakdown = React.memo(WithdrawRulesAndBreakdownComponent);
