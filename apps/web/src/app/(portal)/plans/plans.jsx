'use client';

import * as React from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Info, Layers, ShieldAlert, TrendingUp, Wallet, X } from 'lucide-react';
import { Button, EmptyState, formatUsdt } from '@navrix/ui';
import { apiRequest, ClientApiError } from '../../../lib/api';
import { notifyPortfolioUpdated } from '../../../lib/portfolio-events';

function resolvePlanTotalReturn(p) {
  return Number(
    p.totalReturnRate || p.interestRate || p.indicativeMaxRate || p.indicativeMinRate || 0,
  );
}

function parsePlanNetworks(raw) {
  const seen = new Set();
  const list = [];
  for (const part of String(raw || '').split(',')) {
    const clean = part.trim().toUpperCase();
    if (!clean) continue;
    const norm = clean.replace(/[\s_-]+/g, '');
    if (!seen.has(norm)) {
      seen.add(norm);
      list.push(clean);
    }
  }
  return list.length > 0 ? list : ['BEP20'];
}

export default function InvestmentPlansPage() {
  const queryClient = useQueryClient();
  const searchParams = useSearchParams();
  const highlightCode = (searchParams?.get('highlight') || '').toUpperCase();

  const [detailPlan, setDetailPlan] = React.useState(null);
  const [allocatePlan, setAllocatePlan] = React.useState(null);
  const [preferredNetworks, setPreferredNetworks] = React.useState({});
  const [allocAmount, setAllocAmount] = React.useState('');
  const [allocSubmitting, setAllocSubmitting] = React.useState(false);
  const [allocError, setAllocError] = React.useState(null);
  const [allocSuccess, setAllocSuccess] = React.useState(null);

  const { data: wallet } = useQuery({
    queryKey: ['wallet-overview'],
    queryFn: ({ signal }) => apiRequest('/wallet', { signal }),
  });

  const { data: plans = [], isLoading } = useQuery({
    queryKey: ['investment-plans'],
    queryFn: ({ signal }) => apiRequest('/investments/plans', { signal }),
  });

  const availableBal = Number(wallet?.availableBalance || 0);

  const openAllocateModal = (plan) => {
    setAllocatePlan(plan);
    setAllocAmount(String(Math.max(1, Number(plan.minAmount || 50))));
    setAllocError(null);
  };

  const handleAllocate = async (e) => {
    e.preventDefault();
    if (!allocatePlan) return;
    setAllocError(null);
    setAllocSubmitting(true);
    try {
      const created = await apiRequest('/investments', {
        method: 'POST',
        body: JSON.stringify({ planCode: allocatePlan.code, amount: Number(allocAmount) }),
      });
      setAllocatePlan(null);
      const totalReturnPct = resolvePlanTotalReturn(allocatePlan);
      const expectedRet = (
        (Number(created.principalAmount || allocAmount) * totalReturnPct) /
        100
      ).toFixed(2);
      setAllocSuccess(
        `${formatUsdt(created.principalAmount)} USDT locked in ${allocatePlan.name} (${created.investmentUid}). Scheduled maturity return target: +${expectedRet} USDT by ${new Date(created.maturityDate).toLocaleDateString()}.`,
      );
      notifyPortfolioUpdated('investment');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['my-investments'] }),
        queryClient.invalidateQueries({ queryKey: ['portfolio-overview'] }),
        queryClient.invalidateQueries({ queryKey: ['wallet-overview'] }),
      ]);
    } catch (err) {
      setAllocError(
        err instanceof ClientApiError ? err.message : 'Unable to activate investment plan.',
      );
    } finally {
      setAllocSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header Summary Strip */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-white/[0.07] bg-[#0e1118] px-5 py-4">
        <div>
          <h2 className="flex items-center gap-2 text-base sm:text-lg font-bold text-slate-100">
            <Layers className="h-4 w-4 text-amber-400" />
            <span>Available Period Investment Plans</span>
          </h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Automated daily yield distribution with locked plan terms &amp; maturity settlement
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="rounded-xl border border-white/10 bg-[#080a0f] px-3.5 py-2 text-xs tabular-nums">
            <span className="text-slate-400">Available Wallet Balance: </span>
            <strong className="text-sky-400">{formatUsdt(availableBal)} USDT</strong>
          </div>
          <Link href="/deposit">
            <Button variant="gold" size="sm">
              <Wallet className="h-3.5 w-3.5" />
              <span>Deposit USDT</span>
            </Button>
          </Link>
        </div>
      </div>

      {allocSuccess ? (
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-emerald-500/35 bg-emerald-950/25 p-4 text-xs text-emerald-200">
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
            <span>{allocSuccess}</span>
          </div>
          <button
            type="button"
            onClick={() => setAllocSuccess(null)}
            className="text-emerald-300 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      ) : null}

      {isLoading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3 animate-pulse">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-[290px] rounded-2xl border border-white/[0.06] bg-[#0e1118]"
            />
          ))}
        </div>
      ) : plans.length === 0 ? (
        <EmptyState
          title="No Active Investment Plans"
          description="Plans configured by administration will appear here automatically once enabled."
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {plans.map((p) => {
            const isPaused = Boolean(p.isPaused);
            const totalReturnPct = resolvePlanTotalReturn(p);
            const isHighlighted = highlightCode && p.code === highlightCode;
            const supportedNets = parsePlanNetworks(p.supportedNetworks);
            const selectedNetwork = preferredNetworks[p.code] || supportedNets[0];

            return (
              <div
                key={p.code}
                className={`flex flex-col justify-between rounded-2xl border p-5 transition-colors ${
                  isHighlighted
                    ? 'border-amber-400/60 bg-[#121622]'
                    : 'border-white/[0.07] bg-[#0e1118] hover:border-white/15'
                }`}
              >
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-xs font-bold text-amber-400">{p.code}</span>
                    <div className="flex items-center gap-1.5">
                      {isPaused ? (
                        <span className="rounded-full bg-rose-500/15 px-2.5 py-0.5 text-[10px] font-bold text-rose-300">
                          PAUSED
                        </span>
                      ) : (
                        <span className="rounded-full bg-sky-500/15 px-2.5 py-0.5 text-[10px] font-bold text-sky-300">
                          Auto Daily Yield
                        </span>
                      )}
                      <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-bold text-emerald-300 tabular-nums">
                        {totalReturnPct.toFixed(2)}% Total Return
                      </span>
                    </div>
                  </div>

                  <h3 className="mt-2.5 text-base font-bold text-slate-100">{p.name}</h3>
                  <p className="mt-1 text-xs leading-relaxed text-slate-400">{p.description}</p>
                </div>

                <div className="mt-4 space-y-3 border-t border-white/[0.07] pt-3.5">
                  <div className="grid grid-cols-2 gap-2 text-xs tabular-nums">
                    <div className="rounded-xl border border-white/[0.06] bg-[#080a0f] p-2.5">
                      <div className="text-[10px] uppercase text-slate-500">Duration</div>
                      <div className="mt-0.5 font-bold text-amber-300">{p.durationDays} Days</div>
                    </div>
                    <div className="rounded-xl border border-white/[0.06] bg-[#080a0f] p-2.5">
                      <div className="text-[10px] uppercase text-slate-500">Range</div>
                      <div className="mt-0.5 font-bold text-slate-100">
                        {formatUsdt(p.minAmount, 0)} – {formatUsdt(p.maxAmount, 0)} USDT
                      </div>
                    </div>
                    <div className="rounded-xl border border-white/[0.06] bg-[#080a0f] p-2.5">
                      <div className="text-[10px] uppercase text-slate-500">Scheduled Return</div>
                      <div className="mt-0.5 font-bold text-emerald-400">
                        {totalReturnPct.toFixed(2)}% ({p.durationDays}d)
                      </div>
                    </div>
                    <div className="rounded-xl border border-white/[0.06] bg-[#080a0f] p-2.5">
                      <div className="text-[10px] uppercase text-slate-500">Min Withdrawal</div>
                      <div className="mt-0.5 font-bold text-sky-300">
                        {formatUsdt(p.minProfitWithdrawal ?? 20, 0)} USDT
                      </div>
                    </div>
                  </div>

                  <div className="rounded-xl border border-white/[0.06] bg-[#080a0f] px-3 py-2.5">
                    <div className="flex items-center justify-between gap-2 text-[10px] uppercase text-slate-400">
                      <span>Supported Networks ({p.supportedAssets || 'USDT'})</span>
                      {supportedNets.length > 1 ? (
                        <span className="text-[10px] text-amber-300">Choose preferred</span>
                      ) : null}
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {supportedNets.map((net) => {
                        const activeNet = selectedNetwork === net;
                        return (
                          <button
                            key={net}
                            type="button"
                            onClick={() =>
                              setPreferredNetworks((prev) => ({ ...prev, [p.code]: net }))
                            }
                            className={`rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-bold transition ${
                              activeNet
                                ? 'border-amber-400/70 bg-amber-400/15 text-amber-300'
                                : 'border-white/10 bg-white/[0.03] text-slate-300 hover:border-amber-400/35'
                            }`}
                          >
                            {net}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex items-start gap-1.5 text-[11px] text-slate-400">
                    <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                    <span>
                      {p.yieldSchedule === 'EVERY_DAY'
                        ? 'Yield Credit Schedule: Daily (Monday–Sunday). Allocations reconcile on the final day (subject to disclosed terms & available funding).'
                        : 'Yield Credit Schedule: Monday–Friday. Yield credits are processed Monday through Friday. No scheduled yields are credited on Saturdays or Sundays.'}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setDetailPlan(p)}
                    >
                      <Info className="h-3.5 w-3.5" />
                      <span>Plan Terms</span>
                    </Button>
                    <div className="flex items-center gap-2">
                      {!isPaused ? (
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => openAllocateModal(p)}
                        >
                          <TrendingUp className="h-3.5 w-3.5 text-amber-400" />
                          <span>Invest Balance</span>
                        </Button>
                      ) : null}
                      <Link
                        href={`/deposit?plan=${encodeURIComponent(p.code)}&network=${encodeURIComponent(selectedNetwork)}`}
                      >
                        <Button variant="gold" size="sm" disabled={isPaused}>
                          {isPaused ? 'Paused' : 'Deposit & Invest'}
                        </Button>
                      </Link>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Plan Terms Modal */}
      {detailPlan ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          onClick={() => setDetailPlan(null)}
        >
          <div
            className="w-full max-w-lg rounded-2xl border border-white/15 bg-[#0e1118] p-5 text-sm shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="font-mono text-xs font-bold text-amber-400">{detailPlan.code}</div>
                <h3 className="text-lg font-bold text-slate-100">{detailPlan.name}</h3>
              </div>
              <button
                type="button"
                onClick={() => setDetailPlan(null)}
                className="text-slate-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-2 text-xs text-slate-300 leading-relaxed">{detailPlan.description}</p>
            <div className="mt-4 rounded-xl border border-white/10 bg-[#080a0f] p-3.5 text-xs space-y-1.5 text-slate-300">
              <div>
                <strong className="text-slate-100">Duration:</strong> {detailPlan.durationDays} Days
              </div>
              <div>
                <strong className="text-slate-100">Total Period Return:</strong>{' '}
                {resolvePlanTotalReturn(detailPlan).toFixed(2)}%
              </div>
              <div>
                <strong className="text-slate-100">Supported Networks:</strong>{' '}
                {parsePlanNetworks(detailPlan.supportedNetworks).join(', ')} (
                {detailPlan.supportedAssets || 'USDT'})
              </div>
              <div>
                <strong className="text-slate-100">Disclosure:</strong>{' '}
                {detailPlan.termsText ||
                  'Returns are distributed as scheduled daily plan allocations with positive and negative adjustments reconciled at maturity, subject to disclosed terms and available funding.'}
              </div>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <Button variant="ghost" size="sm" onClick={() => setDetailPlan(null)}>
                Close
              </Button>
              {!detailPlan.isPaused ? (
                <Button
                  variant="gold"
                  size="sm"
                  onClick={() => {
                    const chosen = detailPlan;
                    setDetailPlan(null);
                    openAllocateModal(chosen);
                  }}
                >
                  Invest Available Balance
                </Button>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      {/* Allocate from Wallet Modal */}
      {allocatePlan ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          onClick={() => setAllocatePlan(null)}
        >
          <form
            onSubmit={handleAllocate}
            className="w-full max-w-md rounded-2xl border border-white/15 bg-[#0e1118] p-5 text-sm shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="font-mono text-xs font-bold text-amber-400">
                  {allocatePlan.code}
                </div>
                <h3 className="text-base font-bold text-slate-100">
                  Invest in {allocatePlan.name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setAllocatePlan(null)}
                className="text-slate-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="rounded-xl border border-white/10 bg-[#080a0f] p-3 text-xs space-y-1">
              <div className="flex justify-between">
                <span className="text-slate-400">Available Balance</span>
                <span className="font-bold text-sky-400 tabular-nums">
                  {formatUsdt(availableBal)} USDT
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Allowed Range</span>
                <span className="text-slate-200 tabular-nums">
                  {formatUsdt(allocatePlan.minAmount, 0)} – {formatUsdt(allocatePlan.maxAmount, 0)}{' '}
                  USDT
                </span>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                Investment Amount (USDT)
              </label>
              <input
                type="number"
                step="0.01"
                min={Number(allocatePlan.minAmount || 1)}
                max={Number(allocatePlan.maxAmount || 1000000)}
                value={allocAmount}
                onChange={(e) => setAllocAmount(e.target.value)}
                required
                className="w-full rounded-xl border border-white/15 bg-[#07080b] px-3 py-2.5 text-sm text-slate-100 outline-none focus:border-amber-400"
              />
            </div>

            {allocError ? (
              <div className="rounded-xl border border-rose-500/35 bg-rose-950/30 p-2.5 text-xs text-rose-200">
                {allocError}
              </div>
            ) : null}

            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" size="sm" onClick={() => setAllocatePlan(null)}>
                Cancel
              </Button>
              <Button type="submit" variant="gold" size="sm" isLoading={allocSubmitting}>
                Confirm Investment
              </Button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
}
