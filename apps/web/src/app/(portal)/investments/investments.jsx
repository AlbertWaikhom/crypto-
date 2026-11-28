'use client';
import * as React from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Area,
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  CalendarClock,
  CheckCircle2,
  Clock,
  Coins,
  Info,
  Layers,
  Lock,
  ShieldAlert,
  Sparkles,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';
import { Button, EmptyState, formatUsdt, StatusBadge } from '@navrix/ui';
import { apiRequest, ClientApiError } from '../../../lib/api';
import { notifyPortfolioUpdated } from '../../../lib/portfolio-events';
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

function resolvePlanTotalReturn(p) {
  const totalRate = Number(
    p.totalReturnRate || p.interestRate || p.indicativeMaxRate || p.indicativeMinRate || 0,
  );
  return totalRate;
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

  const { data: portfolio } = useQuery({
    queryKey: ['my-portfolio-summary'],
    queryFn: () => apiRequest('/investments/portfolio-summary'),
  });

  const { data: plans = [] } = useQuery({
    queryKey: ['investment-plans'],
    queryFn: () => apiRequest('/investments/plans'),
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
      const totalReturnPct = resolvePlanTotalReturn(allocatePlan);
      const expectedRet = (
        (Number(created.principalAmount || allocAmount) * totalReturnPct) /
        100
      ).toFixed(2);
      setAllocSuccess(
        `${formatUsdt(created.principalAmount)} USDT locked in ${allocatePlan.name} (${created.investmentUid}). Expected scheduled maturity return: +${expectedRet} USDT by ${new Date(created.maturityDate).toLocaleDateString()}.`,
      );
      notifyPortfolioUpdated('investment');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['my-investments'] }),
        queryClient.invalidateQueries({ queryKey: ['my-portfolio-summary'] }),
        queryClient.invalidateQueries({ queryKey: ['wallet-overview'] }),
      ]);
    } catch (err) {
      setAllocError(
        err instanceof ClientApiError
          ? err.message
          : 'Unable to lock available funds into this investment plan.',
      );
    } finally {
      setAllocSubmitting(false);
    }
  };

  const availableBal = Number(wallet?.availableBalance || 0);
  const todayYieldNum = Number(portfolio?.todayYieldAllocation ?? 0);
  const performanceSeries = portfolio?.performanceSeries || [];

  return (
    <div>
      {/* Header */}
      <div className="mb-4 sm:mb-6 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-extrabold">
            Investment Plans &amp; My Investments
          </h1>
          <p className="mt-0.5 text-xs sm:text-sm opacity-70">
            Automated period-based yield allocation schedule with double-entry ledger tracking and
            automatic principal settlement at maturity.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 w-full sm:w-auto">
          <Link href="/interest-history" className="flex-1 sm:flex-initial">
            <Button variant="secondary" className="w-full">
              <Coins className="h-4 w-4 text-amber-400" />
              Yield History
            </Button>
          </Link>
          <Link href="/deposit" className="flex-1 sm:flex-initial">
            <Button variant="gold" className="w-full">
              Deposit USDT
            </Button>
          </Link>
        </div>
      </div>

      {/* Portfolio KPI Cards */}
      <section className={styles.kpiStrip}>
        <div className={`${styles.kpiCard} ${styles.kpiCardGold}`}>
          <span className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider opacity-65">
            <span>Invested Capital</span>
            <Lock className="h-3.5 w-3.5 text-amber-400" />
          </span>
          <span className="font-mono text-lg sm:text-xl font-extrabold text-amber-400 truncate">
            {formatUsdt(portfolio?.investedCapital ?? wallet?.investedBalance)} USDT
          </span>
          <span className="text-[11px] opacity-65">
            {portfolio?.activeInvestmentsCount ?? 0} Active Investments ·{' '}
            {portfolio?.completedCount ?? 0} Completed
          </span>
        </div>

        <div className={styles.kpiCard}>
          <span className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider opacity-65">
            <span>Daily Yield (Today)</span>
            <TrendingUp
              className={`h-3.5 w-3.5 ${todayYieldNum < 0 ? 'text-rose-400' : 'text-emerald-400'}`}
            />
          </span>
          <span
            className={`font-mono text-lg sm:text-xl font-extrabold truncate ${
              todayYieldNum < 0 ? 'text-rose-400' : 'text-emerald-400'
            }`}
          >
            {todayYieldNum >= 0 ? '+' : ''}
            {formatUsdt(todayYieldNum)} USDT
          </span>
          <span className="text-[11px] opacity-65">
            {portfolio?.isWeekendNow && todayYieldNum === 0
              ? 'Weekend Break · Resumes Monday'
              : 'Scheduled daily allocation (Mon–Fri)'}
          </span>
        </div>

        <div className={styles.kpiCard}>
          <span className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider opacity-65">
            <span>Total Earnings</span>
            <Sparkles className="h-3.5 w-3.5 text-emerald-400" />
          </span>
          <span className="font-mono text-lg sm:text-xl font-extrabold text-emerald-400 truncate">
            +{formatUsdt(portfolio?.totalAccumulatedEarnings ?? wallet?.totalInterestEarned)} USDT
          </span>
          <span className="text-[11px] opacity-65">
            Expected at maturity: {formatUsdt(portfolio?.expectedMaturityReturn ?? 0)} USDT
          </span>
        </div>

        <div className={styles.kpiCard}>
          <span className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider opacity-65">
            <span>Available Balance</span>
            <Wallet className="h-3.5 w-3.5 text-sky-400" />
          </span>
          <span className="font-mono text-lg sm:text-xl font-extrabold text-sky-400 truncate">
            {formatUsdt(portfolio?.availableBalance ?? wallet?.availableBalance)} USDT
          </span>
          <div className="flex items-center justify-between text-[11px]">
            <span className="opacity-65">
              Withdrawable yield:{' '}
              {formatUsdt(portfolio?.availableProfit ?? wallet?.availableProfit)}
            </span>
            <Link href="/withdraw" className="font-semibold text-amber-400 hover:underline">
              Withdraw →
            </Link>
          </div>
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

      {/* Interactive Investment Performance Chart */}
      <section className={`${styles.listPanel} mb-5`}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base sm:text-lg font-bold flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-amber-400" />
              <span>Investment Performance &amp; Scheduled Trajectory</span>
            </h2>
            <p className="text-xs opacity-65">
              Daily settled allocations (green), negative adjustments (red), and projected
              cumulative period curve (gold).
            </p>
          </div>
          <div className="flex items-center gap-3 text-[11px]">
            <span className="inline-flex items-center gap-1.5 text-emerald-400">
              <span className="h-2 w-2 rounded-full bg-emerald-400" /> Positive Allocation
            </span>
            <span className="inline-flex items-center gap-1.5 text-rose-400">
              <span className="h-2 w-2 rounded-full bg-rose-400" /> Adjustment
            </span>
            <span className="inline-flex items-center gap-1.5 text-amber-400">
              <span className="h-2 w-2 rounded-full bg-amber-400" /> Cumulative Return
            </span>
          </div>
        </div>

        {performanceSeries.length === 0 ? (
          <EmptyState
            compact
            title="No Performance Data Yet"
            description="Select an investment plan below to generate your automated daily yield schedule and live performance trajectory."
          />
        ) : (
          <div className="h-[235px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                data={performanceSeries}
                margin={{ top: 8, right: 12, left: -12, bottom: 0 }}
              >
                <defs>
                  <linearGradient id="nvPerfCurve" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#F5B82E" stopOpacity={0.34} />
                    <stop offset="95%" stopColor="#F5B82E" stopOpacity={0.0} />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  strokeDasharray="3 3"
                  vertical={false}
                  stroke="rgba(148, 163, 184, 0.1)"
                />
                <XAxis
                  dataKey="label"
                  stroke="#64748b"
                  fontSize={10}
                  tickLine={false}
                  axisLine={false}
                />
                <YAxis stroke="#64748b" fontSize={10} tickLine={false} axisLine={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: 'rgba(11, 17, 32, 0.96)',
                    borderColor: 'rgba(245, 184, 46, 0.35)',
                    borderRadius: '10px',
                    fontSize: '11px',
                  }}
                  formatter={(value, name) => {
                    const num = Number(value);
                    const lbl =
                      name === 'cumulativeReturn'
                        ? 'Cumulative Trajectory'
                        : name === 'dailySettled'
                          ? 'Daily Settled Allocation'
                          : 'Upcoming Scheduled';
                    return [`${num >= 0 ? '+' : ''}${formatUsdt(num)} USDT`, lbl];
                  }}
                />
                <Bar dataKey="dailySettled" radius={[4, 4, 0, 0]} maxBarSize={18} isAnimationActive>
                  {performanceSeries.map((entry, idx) => (
                    <Cell
                      key={`bar-${entry.date}-${idx}`}
                      fill={entry.dailySettled < 0 ? '#f43f5e' : '#10b981'}
                    />
                  ))}
                </Bar>
                <Area
                  type="monotone"
                  dataKey="cumulativeReturn"
                  stroke="#F5B82E"
                  strokeWidth={2.2}
                  fill="url(#nvPerfCurve)"
                  isAnimationActive
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>

      {/* Investment Plans Grid */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base sm:text-lg font-bold flex items-center gap-2">
          <Layers className="h-4 w-4 text-amber-400" />
          <span>Investment Plans</span>
        </h2>
        <span className="text-xs opacity-65">
          Automated daily yield distribution · Original plan terms locked upon investment
        </span>
      </div>

      {plans.length > 0 ? (
        <section className={styles.plansGrid}>
          {plans.map((p) => {
            const isPaused = Boolean(p.isPaused);
            const totalReturnPct = resolvePlanTotalReturn(p);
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
                      ) : (
                        <span className="rounded-full bg-sky-500/15 px-2.5 py-0.5 text-[11px] font-bold text-sky-300">
                          Auto Daily Yield
                        </span>
                      )}
                      <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-bold text-emerald-300">
                        {totalReturnPct.toFixed(2)}% Period Return
                      </span>
                    </div>
                  </div>
                  <h3 className="mt-2 text-base sm:text-lg font-bold">{p.name}</h3>
                  <p className="mt-1 text-xs opacity-75 leading-relaxed">{p.description}</p>
                </div>

                <div className="space-y-2.5 border-t border-slate-700/50 pt-3">
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="rounded-lg bg-slate-900/50 border border-slate-800/70 p-2">
                      <div className="text-[10px] uppercase opacity-60">Duration &amp; Lock</div>
                      <div className="mt-0.5 font-mono font-bold text-amber-300">
                        {p.durationDays} Days
                      </div>
                    </div>
                    <div className="rounded-lg bg-slate-900/50 border border-slate-800/70 p-2">
                      <div className="text-[10px] uppercase opacity-60">Investment Range</div>
                      <div className="mt-0.5 font-mono font-bold">
                        {formatUsdt(p.minAmount, 0)} – {formatUsdt(p.maxAmount, 0)}{' '}
                        {p.supportedAssets || 'USDT'}
                      </div>
                    </div>
                    <div className="rounded-lg bg-slate-900/50 border border-slate-800/70 p-2">
                      <div className="text-[10px] uppercase opacity-60">Total Period Return</div>
                      <div className="mt-0.5 font-mono font-bold text-emerald-400">
                        {totalReturnPct.toFixed(2)}% ({p.durationDays}d)
                      </div>
                    </div>
                    <div className="rounded-lg bg-slate-900/50 border border-slate-800/70 p-2">
                      <div className="text-[10px] uppercase opacity-60">Min Withdrawal</div>
                      <div className="mt-0.5 font-mono font-bold text-sky-300">
                        {formatUsdt(p.minProfitWithdrawal ?? 20, 0)} {p.supportedAssets || 'USDT'}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-start gap-1.5 text-[11px] text-slate-400">
                    <ShieldAlert className="h-3.5 w-3.5 text-amber-400 shrink-0 mt-0.5" />
                    <span>
                      {p.yieldSchedule === 'EVERY_DAY'
                        ? `Yield Credit Schedule: Daily (Mon–Sun). Reconciles on Day ${p.durationDays} (subject to disclosed terms & available funding).`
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
                      Plan Terms
                    </Button>
                    <div className="flex items-center gap-2">
                      <Link href={`/deposit?plan=${p.code}`}>
                        <Button variant="secondary" size="sm" className="text-xs">
                          Deposit &amp; Invest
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

      {/* My Investments Table */}
      <section className={styles.listPanel}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold">My Investments</h2>
            <p className="text-xs opacity-65">
              Projected vs settled earnings, remaining investment days, and automated maturity
              unlocks.
            </p>
          </div>
          <span className="font-mono text-xs font-bold text-amber-400">
            {invPagination.totalRecords} Position{invPagination.totalRecords === 1 ? '' : 's'}
          </span>
        </div>

        <TableToolbar
          searchValue={invSearch}
          onSearchChange={(val) => {
            setInvSearch(val);
            setInvPage(1);
          }}
          searchPlaceholder="Search INV-ID or plan name..."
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
            { value: 'principalAmount:desc', label: 'Highest Invested' },
            { value: 'maturityDate:asc', label: 'Soonest Maturity' },
          ]}
          pdfConfig={{
            endpoint: '/investments',
            queryParams: invQueryParams,
            mode: 'portal',
            filenameBase: 'navrix-my-investments',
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
            title="No Active Investments Yet"
            description="Select an Investment Plan above or deposit USDT to launch an automated period investment."
          />
        ) : (
          <>
            <div className="hidden lg:block overflow-x-auto">
              <table className="w-full min-w-[880px] text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-700/60 text-xs uppercase opacity-65">
                    <th className="py-3 pr-4">Investment ID</th>
                    <th className="py-3 pr-4">Investment Plan</th>
                    <th className="py-3 pr-4">Invested Capital</th>
                    <th className="py-3 pr-4">Settled / Expected</th>
                    <th className="py-3 pr-4">Start &amp; Maturity</th>
                    <th className="py-3 pr-4">Progress</th>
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
                    const settled = Number(inv.accruedYieldNet ?? inv.interestAmount ?? 0);
                    const expected = Number(
                      inv.expectedTotalReturn && Number(inv.expectedTotalReturn) > 0
                        ? inv.expectedTotalReturn
                        : (Number(inv.principalAmount) *
                            Number(inv.totalReturnRate || inv.interestRate || 0)) /
                            100,
                    );
                    return (
                      <tr
                        key={inv.investmentUid}
                        className="border-b border-slate-800/50 last:border-none"
                      >
                        <td className="py-3.5 pr-4 font-mono text-xs font-bold text-amber-400">
                          {inv.investmentUid}
                        </td>
                        <td className="py-3.5 pr-4 text-xs">
                          <div className="font-semibold">
                            {inv.plan?.name || inv.termsSnapshot?.name || 'Investment Plan'}
                          </div>
                          <div className="opacity-60 font-mono">
                            {Number(inv.totalReturnRate || inv.interestRate || 0).toFixed(2)}%
                            Period
                          </div>
                        </td>
                        <td className="py-3.5 pr-4 font-mono font-bold">
                          {formatUsdt(inv.principalAmount)} USDT
                        </td>
                        <td className="py-3.5 pr-4 font-mono text-xs">
                          <div
                            className={`font-bold ${
                              settled < 0 ? 'text-rose-400' : 'text-emerald-400'
                            }`}
                          >
                            {settled >= 0 ? '+' : ''}
                            {formatUsdt(settled)} USDT
                          </div>
                          <div className="text-[11px] opacity-60">
                            Target: {formatUsdt(expected)} USDT
                          </div>
                        </td>
                        <td className="py-3.5 pr-4 text-xs">
                          <div>{new Date(inv.startDate).toLocaleDateString()}</div>
                          <div className="opacity-65">
                            → {new Date(inv.maturityDate).toLocaleDateString()} ({daysLeft}d left)
                          </div>
                        </td>
                        <td className="py-3.5 pr-4 w-32">
                          <div className="flex justify-between text-[10px] opacity-70 mb-1">
                            <span>{pct}%</span>
                            <span>
                              {inv.lastYieldDay ?? 0}/
                              {inv.plan?.durationDays ?? inv.termsSnapshot?.durationDays ?? 30}d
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
                          <Link
                            href={`/investments/${inv.investmentUid}`}
                            className="text-xs font-semibold text-amber-400 hover:underline"
                          >
                            View Schedule →
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="lg:hidden space-y-3">
              {investments.map((inv) => {
                const { pct, daysLeft } = computeLockProgress(
                  inv.startDate,
                  inv.maturityDate,
                  inv.status,
                );
                const settled = Number(inv.accruedYieldNet ?? inv.interestAmount ?? 0);
                const expected = Number(inv.expectedTotalReturn ?? 0);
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
                      {inv.plan?.name || inv.termsSnapshot?.name || 'Investment Plan'}
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-xs pt-0.5">
                      <div>
                        <div className="text-[10px] uppercase opacity-60">Invested Capital</div>
                        <div className="font-mono font-bold">
                          {formatUsdt(inv.principalAmount)} USDT
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] uppercase opacity-60">Settled / Expected</div>
                        <div
                          className={`font-mono font-bold ${
                            settled < 0 ? 'text-rose-400' : 'text-emerald-400'
                          }`}
                        >
                          {settled >= 0 ? '+' : ''}
                          {formatUsdt(settled)} / {formatUsdt(expected)} USDT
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
                        Inspect Daily Yield Schedule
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
              itemLabel="investments"
            />
          </>
        )}
      </section>

      {/* Plan Terms Modal */}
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
                <span className="opacity-65">Capital Lock-In Period</span>
                <span className="font-mono font-bold">{detailPlan.durationDays} Days</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="opacity-65">Investment Bounds</span>
                <span className="font-mono font-bold">
                  {formatUsdt(detailPlan.minAmount, 0)} – {formatUsdt(detailPlan.maxAmount, 0)}{' '}
                  {detailPlan.supportedAssets || 'USDT'}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="opacity-65">Total Scheduled Return</span>
                <span className="font-mono font-bold text-emerald-400">
                  {resolvePlanTotalReturn(detailPlan).toFixed(2)}% over {detailPlan.durationDays}d
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="opacity-65">Distribution Model</span>
                <span className="font-mono text-right">Automated Variable Daily Schedule</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="opacity-65">Min Profit Withdrawal</span>
                <span className="font-mono font-bold text-sky-300">
                  {formatUsdt(detailPlan.minProfitWithdrawal ?? 20, 0)}{' '}
                  {detailPlan.supportedAssets || 'USDT'}
                </span>
              </div>
            </div>
            <div className="mt-3 rounded-xl border border-slate-700/50 bg-slate-950/60 p-3 text-[11px] leading-relaxed opacity-85">
              <strong className="block mb-1 text-slate-200">
                Disclosures &amp; Settlement Terms:
              </strong>
              {detailPlan.termsText ||
                'Returns follow an automated period schedule with variable daily allocations and negative adjustments reconciled at maturity. Returns are not live trading profits or guaranteed yields and remain subject to disclosed terms and platform funding availability.'}
            </div>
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
                Invest Now
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Invest Modal */}
      {allocatePlan ? (
        <div className={styles.modalBackdrop} onClick={() => setAllocatePlan(null)}>
          <div className={styles.modalPanel} onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="font-mono text-xs font-bold text-amber-400">
                  START INVESTMENT PLAN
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
              <span className="opacity-70">Your Available Balance</span>
              <span className="font-mono font-extrabold text-emerald-400">
                {formatUsdt(availableBal)} USDT
              </span>
            </div>

            {availableBal < Number(allocatePlan.minAmount || 0) ? (
              <div className="mt-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs text-amber-200 space-y-2">
                <p>
                  Available balance is below this plan&apos;s minimum of{' '}
                  <strong>{formatUsdt(allocatePlan.minAmount, 0)} USDT</strong>.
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
                  Invested Capital (USDT)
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
                  <span>Scheduled Maturity Summary</span>
                </div>
                <div className="flex justify-between">
                  <span className="opacity-75">Period Duration</span>
                  <span className="font-mono font-bold">{allocatePlan.durationDays} Days</span>
                </div>
                <div className="flex justify-between">
                  <span className="opacity-75">Expected Maturity Return</span>
                  <span className="font-mono font-bold text-emerald-300">
                    +
                    {formatUsdt(
                      (Number(allocAmount || 0) * resolvePlanTotalReturn(allocatePlan)) / 100,
                    )}{' '}
                    USDT ({resolvePlanTotalReturn(allocatePlan).toFixed(2)}%)
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="opacity-75">Maturity Release Date</span>
                  <span className="font-mono font-bold">
                    {new Date(
                      Date.now() + Number(allocatePlan.durationDays || 30) * 86400_000,
                    ).toLocaleDateString()}
                  </span>
                </div>
                <p className="pt-1 text-[11px] opacity-80 leading-relaxed">
                  Principal stays locked until maturity. Daily scheduled yield allocations post
                  automatically subject to disclosed investment terms and funding availability.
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
                  Confirm Investment
                </Button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
