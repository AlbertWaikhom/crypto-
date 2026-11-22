'use client';
import * as React from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CalendarClock,
  CheckCircle2,
  Clock,
  Info,
  Lock,
  ShieldAlert,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';
import { Button, EmptyState, formatUsdt, StatusBadge } from '@navrix/ui';
import { apiRequest, ClientApiError } from '../../../lib/api';
import {
  buildQueryString,
  PaginationBar,
  TableToolbar,
  useDebouncedValue,
} from '../../../components/TableControls';
import styles from './investments.module.css';

function computeLockProgress(startDate, maturityDate, status) {
  if (status === 'COMPLETED' || status === 'MATURED') return { pct: 100, daysLeft: 0 };
  const start = new Date(startDate).getTime();
  const end = new Date(maturityDate).getTime();
  const now = Date.now();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    return { pct: 0, daysLeft: 0 };
  }
  const pct = Math.max(0, Math.min(100, Math.round(((now - start) / (end - start)) * 100)));
  const daysLeft = Math.max(0, Math.ceil((end - now) / 86400_000));
  return { pct, daysLeft };
}

function formatIndicativeYield(p) {
  const hasMin = p.indicativeMinRate !== null && p.indicativeMinRate !== undefined;
  const hasMax = p.indicativeMaxRate !== null && p.indicativeMaxRate !== undefined;
  if (hasMin && hasMax) {
    return `${Number(p.indicativeMinRate).toFixed(2)}% – ${Number(p.indicativeMaxRate).toFixed(2)}%`;
  }
  if (Number(p.interestRate) > 0) {
    return `Up to ${Number(p.interestRate).toFixed(2)}%`;
  }
  return 'Admin-Controlled Variable';
}

export default function InvestmentsPage() {
  const queryClient = useQueryClient();

  const [detailPlan, setDetailPlan] = React.useState(null);
  const [allocatePlan, setAllocatePlan] = React.useState(null);
  const [allocAmount, setAllocAmount] = React.useState('');
  const [allocSubmitting, setAllocSubmitting] = React.useState(false);
  const [allocError, setAllocError] = React.useState(null);
  const [allocSuccess, setAllocSuccess] = React.useState(null);

  const { data: wallet } = useQuery({
    queryKey: ['wallet-overview'],
    queryFn: () => apiRequest('/wallet'),
  });

  const { data: plans = [] } = useQuery({
    queryKey: ['investment-plans'],
    queryFn: () => apiRequest('/investments/plans'),
  });

  const { data: summaryInvestments = [] } = useQuery({
    queryKey: ['my-investments-summary'],
    queryFn: () => apiRequest('/investments'),
  });

  const [invPage, setInvPage] = React.useState(1);
  const [invLimit, setInvLimit] = React.useState(10);
  const [invSearch, setInvSearch] = React.useState('');
  const [invStatus, setInvStatus] = React.useState('');
  const [invSort, setInvSort] = React.useState('createdAt:desc');
  const debouncedInvSearch = useDebouncedValue(invSearch, 300);

  const [invSortBy, invSortOrder] = invSort.split(':');
  const invQueryParams = React.useMemo(
    () => ({
      paginated: 1,
      page: invPage,
      limit: invLimit,
      q: debouncedInvSearch || undefined,
      status: invStatus || undefined,
      sortBy: invSortBy,
      sortOrder: invSortOrder,
    }),
    [invPage, invLimit, debouncedInvSearch, invStatus, invSortBy, invSortOrder],
  );

  const { data: investmentsResp, isFetching: investmentsLoading } = useQuery({
    queryKey: ['my-investments', invQueryParams],
    queryFn: () => apiRequest(`/investments${buildQueryString(invQueryParams)}`),
    placeholderData: (prev) => prev,
  });

  const investments = Array.isArray(investmentsResp)
    ? investmentsResp
    : investmentsResp?.items || [];
  const invPagination = investmentsResp?.pagination || {
    page: invPage,
    limit: invLimit,
    totalRecords: investments.length,
    totalPages: 1,
  };

  const totalInvested = React.useMemo(
    () => summaryInvestments.reduce((acc, i) => acc + Number(i.principalAmount || 0), 0),
    [summaryInvestments],
  );
  const totalYield = React.useMemo(
    () => summaryInvestments.reduce((acc, i) => acc + Number(i.interestAmount || 0), 0),
    [summaryInvestments],
  );
  const activePositions = summaryInvestments.filter(
    (i) => i.status === 'ACTIVE' || i.status === 'MATURED',
  );

  const openAllocateModal = (plan) => {
    setAllocatePlan(plan);
    const defaultMin = Math.max(1, Number(plan.minAmount || 50));
    setAllocAmount(String(defaultMin));
    setAllocError(null);
  };

  const handleAllocateFromWallet = async (e) => {
    e.preventDefault();
    if (!allocatePlan) return;
    setAllocError(null);
    setAllocSubmitting(true);
    try {
      const created = await apiRequest('/investments', {
        method: 'POST',
        body: JSON.stringify({
          planCode: allocatePlan.code,
          amount: Number(allocAmount),
        }),
      });
      setAllocatePlan(null);
      setAllocSuccess(
        `${formatUsdt(created.principalAmount)} USDT locked into ${allocatePlan.name} (${created.investmentUid}). Maturity: ${new Date(created.maturityDate).toLocaleDateString()}.`,
      );
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['my-investments'] }),
        queryClient.invalidateQueries({ queryKey: ['wallet-overview'] }),
      ]);
    } catch (err) {
      setAllocError(
        err instanceof ClientApiError
          ? err.message
          : 'Unable to lock wallet funds into this vault plan.',
      );
    } finally {
      setAllocSubmitting(false);
    }
  };

  const availableBal = Number(wallet?.availableBalance || 0);

  return (
    <div>
      <div className="mb-4 sm:mb-6 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-extrabold">Investments &amp; Yield Vaults</h1>
          <p className="mt-0.5 text-xs sm:text-sm opacity-70">
            Lock principal for a fixed plan duration. Credited yield is distributed by platform
            administration and tracked separately as withdrawable profit.
          </p>
        </div>
        <Link href="/deposit" className="w-full sm:w-auto">
          <Button variant="gold" className="w-full sm:w-auto">
            Deposit USDT
          </Button>
        </Link>
      </div>

      {/* Investment Overview Cards */}
      <section className={styles.kpiStrip}>
        <div className={styles.kpiCard}>
          <span className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider opacity-65">
            <span>Available Principal</span>
            <Wallet className="h-3.5 w-3.5 text-emerald-400" />
          </span>
          <span className="font-mono text-lg sm:text-xl font-extrabold text-emerald-400 truncate">
            {formatUsdt(wallet?.availablePrincipal ?? wallet?.availableBalance)} USDT
          </span>
          <span className="text-[11px] opacity-60">Ready to lock or withdraw</span>
        </div>

        <div className={`${styles.kpiCard} ${styles.kpiCardGold}`}>
          <span className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider opacity-65">
            <span>Locked Vault Capital</span>
            <Lock className="h-3.5 w-3.5 text-amber-400" />
          </span>
          <span className="font-mono text-lg sm:text-xl font-extrabold text-amber-400 truncate">
            {formatUsdt(wallet?.lockedInvestmentCapital ?? wallet?.investedBalance)} USDT
          </span>
          <span className="text-[11px] opacity-60">
            {activePositions.length} active position{activePositions.length === 1 ? '' : 's'}
          </span>
        </div>

        <div className={styles.kpiCard}>
          <span className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider opacity-65">
            <span>Total Credited Yield</span>
            <TrendingUp className="h-3.5 w-3.5 text-emerald-400" />
          </span>
          <span className="font-mono text-lg sm:text-xl font-extrabold text-emerald-400 truncate">
            +{formatUsdt(totalYield)} USDT
          </span>
          <span className="text-[11px] opacity-60">
            Cumulative allocated: {formatUsdt(totalInvested)} USDT
          </span>
        </div>

        <div className={styles.kpiCard}>
          <span className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider opacity-65">
            <span>Withdrawable Profit</span>
            <CheckCircle2 className="h-3.5 w-3.5 text-sky-400" />
          </span>
          <span className="font-mono text-lg sm:text-xl font-extrabold text-sky-400 truncate">
            {formatUsdt(wallet?.availableProfit)} USDT
          </span>
          <Link
            href="/withdraw"
            className="text-[11px] font-semibold text-amber-400 hover:underline"
          >
            Withdraw profit →
          </Link>
        </div>
      </section>

      {allocSuccess ? (
        <div className="mb-5 rounded-2xl border border-emerald-500/40 bg-emerald-950/25 p-4 text-xs text-emerald-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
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

      {/* Available Investment Vault Plans */}
      {plans.length > 0 ? (
        <section className={styles.plansGrid}>
          {plans.map((p) => {
            const isPaused = Boolean(p.isPaused);
            return (
              <div key={p.code} className={styles.planCard}>
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-xs font-bold text-amber-400">{p.code}</span>
                    <div className="flex items-center gap-1.5">
                      {isPaused ? (
                        <span className="rounded-full bg-rose-500/15 px-2.5 py-0.5 text-[11px] font-bold text-rose-300">
                          PAUSED
                        </span>
                      ) : null}
                      <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-bold text-amber-300">
                        {formatIndicativeYield(p)}
                      </span>
                    </div>
                  </div>
                  <h2 className="mt-2 text-base sm:text-lg font-bold">{p.name}</h2>
                  <p className="mt-1 text-xs opacity-75 leading-relaxed">{p.description}</p>
                </div>

                <div className="space-y-2.5 border-t border-slate-700/50 pt-3">
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="rounded-lg bg-slate-900/50 border border-slate-800/70 p-2">
                      <div className="text-[10px] uppercase opacity-60">Lock Duration</div>
                      <div className="mt-0.5 font-mono font-bold text-amber-300">
                        {p.durationDays} Days
                      </div>
                    </div>
                    <div className="rounded-lg bg-slate-900/50 border border-slate-800/70 p-2">
                      <div className="text-[10px] uppercase opacity-60">Allocation Range</div>
                      <div className="mt-0.5 font-mono font-bold">
                        {formatUsdt(p.minAmount, 0)} – {formatUsdt(p.maxAmount, 0)} USDT
                      </div>
                    </div>
                  </div>

                  <div className="flex items-start gap-1.5 text-[11px] text-slate-400">
                    <ShieldAlert className="h-3.5 w-3.5 text-amber-400 shrink-0 mt-0.5" />
                    <span>
                      Indicative range only — yield is manually audited &amp; credited by admin.
                      Principal locked for full {p.durationDays}-day period.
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
                      View Details
                    </Button>
                    <div className="flex items-center gap-2">
                      <Link href={`/deposit?plan=${p.code}`}>
                        <Button variant="secondary" size="sm" className="text-xs">
                          Deposit &amp; Lock
                        </Button>
                      </Link>
                      <Button
                        type="button"
                        variant="gold"
                        size="sm"
                        disabled={isPaused}
                        onClick={() => openAllocateModal(p)}
                        className="text-xs"
                      >
                        <Lock className="h-3.5 w-3.5" />
                        Invest Now
                      </Button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </section>
      ) : null}

      {/* My Investment Positions */}
      <section className={styles.listPanel}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold">Your Investment Positions</h2>
          <span className="text-xs opacity-65">
            Principal unlocks cleanly once maturity date is reached
          </span>
        </div>

        <TableToolbar
          searchValue={invSearch}
          onSearchChange={(val) => {
            setInvSearch(val);
            setInvPage(1);
          }}
          searchPlaceholder="Search INV-ID or vault plan..."
          statusValue={invStatus}
          onStatusChange={(val) => {
            setInvStatus(val);
            setInvPage(1);
          }}
          statusOptions={[
            { value: '', label: 'All Statuses' },
            { value: 'ACTIVE', label: 'Active' },
            { value: 'MATURED', label: 'Matured' },
            { value: 'COMPLETED', label: 'Completed' },
            { value: 'CANCELLED', label: 'Cancelled' },
          ]}
          sortValue={invSort}
          onSortChange={(val) => {
            setInvSort(val);
            setInvPage(1);
          }}
          sortOptions={[
            { value: 'createdAt:desc', label: 'Newest First' },
            { value: 'createdAt:asc', label: 'Oldest First' },
            { value: 'principalAmount:desc', label: 'Highest Principal' },
            { value: 'maturityDate:asc', label: 'Soonest Maturity' },
          ]}
          pdfConfig={{
            endpoint: '/investments',
            queryParams: invQueryParams,
            mode: 'portal',
            filenameBase: 'navrix-investments',
          }}
          onReset={() => {
            setInvSearch('');
            setInvStatus('');
            setInvSort('createdAt:desc');
            setInvPage(1);
          }}
        />

        {investments.length === 0 ? (
          <EmptyState
            title="No Investment Records"
            description="No investment positions match your current filters, or allocate USDT into a vault plan above."
          />
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden lg:block overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-700/60 text-xs uppercase opacity-65">
                    <th className="py-3 pr-4">Investment ID</th>
                    <th className="py-3 pr-4">Vault Plan</th>
                    <th className="py-3 pr-4">Locked Principal</th>
                    <th className="py-3 pr-4">Credited Yield</th>
                    <th className="py-3 pr-4">Lock Timeline</th>
                    <th className="py-3 pr-4">Status</th>
                    <th className="py-3 text-right">Details</th>
                  </tr>
                </thead>
                <tbody>
                  {investments.map((inv) => {
                    const { pct, daysLeft } = computeLockProgress(
                      inv.startDate,
                      inv.maturityDate,
                      inv.status,
                    );
                    return (
                      <tr
                        key={inv.investmentUid}
                        className="border-b border-slate-800/50 last:border-none"
                      >
                        <td className="py-3.5 pr-4 font-mono text-xs font-bold text-amber-400">
                          {inv.investmentUid}
                        </td>
                        <td className="py-3.5 pr-4 text-xs font-semibold">
                          {inv.plan?.name || inv.termsSnapshot?.name || 'Vault Allocation'}
                        </td>
                        <td className="py-3.5 pr-4 font-mono font-bold">
                          {formatUsdt(inv.principalAmount)} USDT
                        </td>
                        <td className="py-3.5 pr-4 font-mono text-emerald-400 font-semibold">
                          +{formatUsdt(inv.interestAmount)} USDT
                        </td>
                        <td className="py-3.5 pr-4 min-w-[160px]">
                          <div className="flex items-center justify-between text-[11px] opacity-75 mb-1">
                            <span>{new Date(inv.maturityDate).toLocaleDateString()}</span>
                            <span>
                              {inv.status === 'COMPLETED'
                                ? 'Released'
                                : daysLeft === 0
                                  ? 'Matured'
                                  : `${daysLeft}d left`}
                            </span>
                          </div>
                          <div className={styles.progressTrack}>
                            <div className={styles.progressFill} style={{ width: `${pct}%` }} />
                          </div>
                        </td>
                        <td className="py-3.5 pr-4">
                          <StatusBadge status={inv.status} />
                        </td>
                        <td className="py-3.5 text-right">
                          <Link href={`/investments/${inv.investmentUid}`}>
                            <Button variant="outline" size="sm">
                              View
                            </Button>
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile & Tablet Cards */}
            <div className="lg:hidden space-y-3">
              {investments.map((inv) => {
                const { pct, daysLeft } = computeLockProgress(
                  inv.startDate,
                  inv.maturityDate,
                  inv.status,
                );
                return (
                  <div
                    key={inv.investmentUid}
                    className="rounded-xl border border-slate-700/60 bg-slate-900/50 p-3.5 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-bold text-amber-400">
                        {inv.investmentUid}
                      </span>
                      <StatusBadge status={inv.status} />
                    </div>
                    <div className="text-xs font-semibold opacity-90">
                      {inv.plan?.name || inv.termsSnapshot?.name || 'Vault Allocation'}
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-xs pt-0.5">
                      <div>
                        <div className="text-[10px] uppercase opacity-60">Locked Principal</div>
                        <div className="font-mono font-bold">
                          {formatUsdt(inv.principalAmount)} USDT
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] uppercase opacity-60">Credited Yield</div>
                        <div className="font-mono font-bold text-emerald-400">
                          +{formatUsdt(inv.interestAmount)} USDT
                        </div>
                      </div>
                    </div>
                    <div>
                      <div className="flex items-center justify-between text-[11px] opacity-75 mb-1">
                        <span>Matures {new Date(inv.maturityDate).toLocaleDateString()}</span>
                        <span>{daysLeft === 0 ? 'Mature' : `${daysLeft}d left`}</span>
                      </div>
                      <div className={styles.progressTrack}>
                        <div className={styles.progressFill} style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                    <Link href={`/investments/${inv.investmentUid}`} className="block pt-1">
                      <Button variant="outline" size="sm" className="w-full">
                        Inspect Position &amp; Yield Ledger
                      </Button>
                    </Link>
                  </div>
                );
              })}
            </div>

            <PaginationBar
              page={invPagination.page}
              totalPages={invPagination.totalPages}
              totalRecords={invPagination.totalRecords}
              limit={invLimit}
              onPageChange={setInvPage}
              onLimitChange={(nextLim) => {
                setInvLimit(nextLim);
                setInvPage(1);
              }}
              loading={investmentsLoading}
              itemLabel="positions"
            />
          </>
        )}
      </section>

      {/* View Vault Details Modal */}
      {detailPlan ? (
        <div className={styles.modalBackdrop} onClick={() => setDetailPlan(null)}>
          <div className={styles.modalPanel} onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="font-mono text-xs font-bold text-amber-400">{detailPlan.code}</div>
                <h3 className="mt-0.5 text-lg font-extrabold">{detailPlan.name}</h3>
              </div>
              <button
                type="button"
                onClick={() => setDetailPlan(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-2 text-xs leading-relaxed opacity-80">{detailPlan.description}</p>
            <div className="mt-4 space-y-2 rounded-xl border border-slate-700/60 bg-slate-900/50 p-3.5 text-xs">
              <div className="flex justify-between gap-2">
                <span className="opacity-65">Lock Period</span>
                <span className="font-mono font-bold">{detailPlan.durationDays} Days</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="opacity-65">Deposit Bounds</span>
                <span className="font-mono font-bold">
                  {formatUsdt(detailPlan.minAmount, 0)} – {formatUsdt(detailPlan.maxAmount, 0)} USDT
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="opacity-65">Indicative Cycle Range</span>
                <span className="font-mono font-bold text-amber-400">
                  {formatIndicativeYield(detailPlan)}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="opacity-65">Cumulative Yield Cap</span>
                <span className="font-mono font-bold">
                  {detailPlan.maxCumulativeYieldRate
                    ? `${Number(detailPlan.maxCumulativeYieldRate).toFixed(2)}% Max`
                    : 'Governance Controlled'}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="opacity-65">Yield Policy</span>
                <span className="font-mono">
                  {detailPlan.yieldCreditPolicy || 'ADMIN_MANUAL_CREDIT'}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="opacity-65">Supported Assets / Networks</span>
                <span className="font-mono">
                  {detailPlan.supportedAssets || 'USDT'} ·{' '}
                  {detailPlan.supportedNetworks || 'BEP-20'}
                </span>
              </div>
            </div>
            {detailPlan.termsText ? (
              <div className="mt-3 rounded-xl border border-slate-700/50 bg-slate-950/60 p-3 text-[11px] leading-relaxed opacity-80">
                <strong className="block mb-1 text-slate-200">Vault Contract Terms:</strong>
                {detailPlan.termsText}
              </div>
            ) : null}
            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <Button variant="secondary" size="sm" onClick={() => setDetailPlan(null)}>
                Close
              </Button>
              <Button
                variant="gold"
                size="sm"
                disabled={detailPlan.isPaused}
                onClick={() => {
                  const chosen = detailPlan;
                  setDetailPlan(null);
                  openAllocateModal(chosen);
                }}
              >
                Allocate Capital
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Allocate Capital from Wallet Modal */}
      {allocatePlan ? (
        <div className={styles.modalBackdrop} onClick={() => setAllocatePlan(null)}>
          <div className={styles.modalPanel} onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="font-mono text-xs font-bold text-amber-400">
                  LOCK PRINCIPAL IN VAULT
                </div>
                <h3 className="mt-0.5 text-lg font-extrabold">{allocatePlan.name}</h3>
              </div>
              <button
                type="button"
                onClick={() => setAllocatePlan(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-3 rounded-xl border border-slate-700/60 bg-slate-900/60 p-3 text-xs flex items-center justify-between gap-2">
              <span className="opacity-70">Your Available Wallet Balance</span>
              <span className="font-mono font-extrabold text-emerald-400">
                {formatUsdt(availableBal)} USDT
              </span>
            </div>

            {availableBal < Number(allocatePlan.minAmount || 0) ? (
              <div className="mt-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs text-amber-200 space-y-2">
                <p>
                  Your Available Wallet balance is below this vault&apos;s minimum of{' '}
                  <strong>{formatUsdt(allocatePlan.minAmount, 0)} USDT</strong>. Deposit USDT first
                  to fund this vault.
                </p>
                <Link href={`/deposit?plan=${allocatePlan.code}`} className="inline-block">
                  <Button variant="gold" size="sm">
                    Go to Deposit USDT →
                  </Button>
                </Link>
              </div>
            ) : null}

            {allocError ? (
              <div className="mt-3 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-300">
                {allocError}
              </div>
            ) : null}

            <form onSubmit={handleAllocateFromWallet} className="mt-4 space-y-4">
              <div>
                <label className="mb-1.5 block text-xs font-semibold">
                  Allocation Amount (USDT)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min={Math.max(0.01, Number(allocatePlan.minAmount || 1))}
                  max={Number(allocatePlan.maxAmount || 1000000)}
                  required
                  value={allocAmount}
                  onChange={(e) => setAllocAmount(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 font-mono text-sm text-white outline-none focus:border-amber-400"
                />
                <div className="mt-1 flex items-center justify-between text-[11px] opacity-65">
                  <span>
                    Range: {formatUsdt(allocatePlan.minAmount, 0)} –{' '}
                    {formatUsdt(allocatePlan.maxAmount, 0)} USDT
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setAllocAmount(
                        String(
                          Math.min(availableBal, Number(allocatePlan.maxAmount || availableBal)),
                        ),
                      )
                    }
                    className="font-semibold text-amber-400 hover:underline"
                  >
                    Use Max Available
                  </button>
                </div>
              </div>

              <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 text-xs text-amber-100 space-y-1.5">
                <div className="flex items-center gap-1.5 font-bold text-amber-300">
                  <CalendarClock className="h-4 w-4" />
                  <span>Capital Lock Preview</span>
                </div>
                <div className="flex justify-between">
                  <span className="opacity-75">Lock Duration</span>
                  <span className="font-mono font-bold">{allocatePlan.durationDays} Days</span>
                </div>
                <div className="flex justify-between">
                  <span className="opacity-75">Estimated Maturity Date</span>
                  <span className="font-mono font-bold">
                    {new Date(
                      Date.now() + Number(allocatePlan.durationDays || 30) * 86400_000,
                    ).toLocaleDateString()}
                  </span>
                </div>
                <p className="pt-1 text-[11px] opacity-80 leading-relaxed">
                  Locked principal cannot be withdrawn until maturity. Credited profits are tracked
                  separately as Available Profit.
                </p>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-1">
                <Button type="button" variant="secondary" onClick={() => setAllocatePlan(null)}>
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="gold"
                  isLoading={allocSubmitting}
                  disabled={availableBal < Number(allocatePlan.minAmount || 0)}
                >
                  <Clock className="h-4 w-4" />
                  Confirm Lock &amp; Invest
                </Button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
