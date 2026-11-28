'use client';

import * as React from 'react';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  BarChart3,
  Briefcase,
  Info,
  Percent,
  Wallet,
} from 'lucide-react';
import { cn, formatUsdt } from '@navrix/ui';
import { useUiStore } from '../../../../store/ui-store';

function KpiCard({
  title,
  amount,
  icon: Icon,
  iconTone,
  valueTone,
  tooltip,
  subtext,
  deltaPct,
  hidden,
}) {
  return (
    <div className="group relative flex flex-col justify-between rounded-xl border border-white/[0.07] bg-[#0e1118] px-3.5 py-3 transition-colors hover:border-white/15">
      <div className="flex items-start justify-between gap-1.5">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-white/[0.04] border border-white/[0.06]">
            <Icon className={cn('h-3 w-3', iconTone)} />
          </span>
          <span className="text-[11.5px] font-medium leading-tight text-slate-300">{title}</span>
        </div>

        <span
          className="relative inline-flex cursor-help text-slate-500 hover:text-slate-300"
          tabIndex={0}
          aria-label={tooltip}
        >
          <Info className="h-3.5 w-3.5" />
          <span
            role="tooltip"
            className="pointer-events-none invisible absolute right-0 top-5 z-30 w-52 rounded-lg border border-white/15 bg-[#121622] px-2.5 py-2 text-[11px] font-normal leading-snug text-slate-200 opacity-0 shadow-xl transition-opacity group-hover:visible group-hover:opacity-100 group-focus-within:visible group-focus-within:opacity-100"
          >
            {tooltip}
          </span>
        </span>
      </div>

      <div className="mt-2.5 flex flex-wrap items-baseline justify-between gap-1.5">
        <div
          className={cn('text-base sm:text-lg font-bold tracking-tight tabular-nums', valueTone)}
        >
          {hidden ? '••••' : amount}{' '}
          <span className="text-[11px] font-semibold text-slate-500">USDT</span>
        </div>

        {typeof deltaPct === 'number' && !hidden ? (
          <span
            className={cn(
              'text-[11px] font-semibold tabular-nums',
              deltaPct >= 0 ? 'text-emerald-400' : 'text-rose-400',
            )}
          >
            {deltaPct >= 0 ? '+' : ''}
            {deltaPct.toFixed(1)}%
          </span>
        ) : null}
      </div>

      <div className="mt-1 truncate text-[11px] text-slate-500">{subtext}</div>
    </div>
  );
}

const MemoKpiCard = React.memo(KpiCard);

function PortfolioKpiGridComponent({ overview }) {
  const balanceHidden = useUiStore((s) => s.balanceHidden);

  const available = Number(overview?.availableBalance ?? 0);
  const invested = Number(overview?.investedCapital ?? 0);
  const todayYield = Number(overview?.todayYield ?? 0);
  const totalEarnings = Number(overview?.totalEarnings ?? 0);
  const pendingDep = Number(overview?.pendingDeposits ?? 0);
  const pendingWdr = Number(overview?.pendingWithdrawals ?? 0);

  const cards = React.useMemo(
    () => [
      {
        title: 'Available Balance',
        amount: formatUsdt(available),
        icon: Wallet,
        iconTone: 'text-sky-400',
        valueTone: 'text-slate-100',
        tooltip: 'Confirmed funds ready to invest or withdraw (includes settled earnings).',
        subtext: `${overview?.activeInvestmentsCount ?? 0} active plans running`,
      },
      {
        title: 'Invested Capital',
        amount: formatUsdt(invested),
        icon: Briefcase,
        iconTone: 'text-amber-400',
        valueTone: 'text-slate-100',
        tooltip: 'Original capital currently locked across active investment plans.',
        subtext: `Locked until plan maturity`,
      },
      {
        title: "Today's Yield",
        amount: `${todayYield > 0 ? '+' : ''}${formatUsdt(todayYield)}`,
        icon: Percent,
        iconTone: todayYield < 0 ? 'text-rose-400' : 'text-emerald-400',
        valueTone:
          todayYield > 0 ? 'text-emerald-400' : todayYield < 0 ? 'text-rose-400' : 'text-slate-100',
        tooltip: overview?.dailyYieldSummary?.isWeekendNow
          ? 'Yield credits for Mon–Fri plans pause on weekends and resume Monday.'
          : 'Scheduled daily yield allocations settled today (UTC).',
        deltaPct: overview?.dailyYieldChangePct ?? null,
        subtext:
          overview?.dailyYieldSummary?.isWeekendNow && todayYield === 0
            ? 'Weekend Break · Resumes Mon'
            : `Yesterday: ${formatUsdt(overview?.yesterdayYield ?? 0)} USDT`,
      },
      {
        title: 'Total Earnings',
        amount: `${totalEarnings > 0 ? '+' : ''}${formatUsdt(totalEarnings)}`,
        icon: BarChart3,
        iconTone: totalEarnings < 0 ? 'text-rose-400' : 'text-emerald-400',
        valueTone:
          totalEarnings > 0
            ? 'text-emerald-400'
            : totalEarnings < 0
              ? 'text-rose-400'
              : 'text-slate-100',
        tooltip: 'Cumulative realised yield and adjustments credited across all positions.',
        deltaPct:
          Number(overview?.overallReturnPct ?? 0) !== 0 ? Number(overview.overallReturnPct) : null,
        subtext: `Expected active: ${formatUsdt(overview?.expectedMaturityReturn ?? 0)} USDT`,
      },
      {
        title: 'Pending Deposits',
        amount: formatUsdt(pendingDep),
        icon: ArrowDownToLine,
        iconTone: 'text-amber-300',
        valueTone: 'text-slate-200',
        tooltip: 'Deposits awaiting confirmation. Excluded from confirmed portfolio balance.',
        subtext:
          overview?.pendingDepositsCount > 0
            ? `${overview.pendingDepositsCount} awaiting verification`
            : 'No pending deposits',
      },
      {
        title: 'Pending Withdrawals',
        amount: formatUsdt(pendingWdr),
        icon: ArrowUpFromLine,
        iconTone: 'text-slate-300',
        valueTone: 'text-slate-200',
        tooltip: 'Withdrawal requests queued or locked in escrow pending settlement.',
        subtext:
          overview?.pendingWithdrawalsCount > 0
            ? `${overview.pendingWithdrawalsCount} in settlement queue`
            : 'No pending payouts',
      },
    ],
    [available, invested, todayYield, totalEarnings, pendingDep, pendingWdr, overview],
  );

  return (
    <section
      aria-label="Financial Summary"
      className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6"
    >
      {cards.map((card) => (
        <MemoKpiCard key={card.title} {...card} hidden={balanceHidden} />
      ))}
    </section>
  );
}

export const PortfolioKpiGrid = React.memo(PortfolioKpiGridComponent);
