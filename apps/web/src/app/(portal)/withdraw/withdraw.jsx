'use client';
import * as React from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Lock,
  ShieldCheck,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { Button, CopyButton, EmptyState, formatUsdt, shortenHex, StatusBadge } from '@navrix/ui';
import { apiRequest, ClientApiError } from '../../../lib/api';
import {
  buildQueryString,
  PaginationBar,
  TableToolbar,
  useDebouncedValue,
} from '../../../components/TableControls';
import styles from './withdraw.module.css';

export default function WithdrawPage() {
  const queryClient = useQueryClient();
  const [amount, setAmount] = React.useState('');
  const [sourceBucket, setSourceBucket] = React.useState('PROFIT');
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState(null);
  const [successMsg, setSuccessMsg] = React.useState(null);

  const { data: me } = useQuery({
    queryKey: ['users-me'],
    queryFn: () => apiRequest('/users/me'),
  });

  const { data: wallet } = useQuery({
    queryKey: ['wallet-overview'],
    queryFn: () => apiRequest('/wallet'),
  });

  const [wPage, setWPage] = React.useState(1);
  const [wLimit, setWLimit] = React.useState(10);
  const [wSearch, setWSearch] = React.useState('');
  const [wStatus, setWStatus] = React.useState('');
  const [wSort, setWSort] = React.useState('createdAt:desc');
  const debouncedWSearch = useDebouncedValue(wSearch, 300);

  const [wSortBy, wSortOrder] = wSort.split(':');
  const wQueryParams = React.useMemo(
    () => ({
      paginated: 1,
      page: wPage,
      limit: wLimit,
      q: debouncedWSearch || undefined,
      status: wStatus || undefined,
      sortBy: wSortBy,
      sortOrder: wSortOrder,
    }),
    [wPage, wLimit, debouncedWSearch, wStatus, wSortBy, wSortOrder],
  );

  const { data: withdrawalsResp, isFetching: withdrawalsLoading } = useQuery({
    queryKey: ['my-withdrawals', wQueryParams],
    queryFn: () => apiRequest(`/withdrawals${buildQueryString(wQueryParams)}`),
    placeholderData: (prev) => prev,
  });

  const withdrawals = Array.isArray(withdrawalsResp)
    ? withdrawalsResp
    : withdrawalsResp?.items || [];
  const wPagination = withdrawalsResp?.pagination || {
    page: wPage,
    limit: wLimit,
    totalRecords: withdrawals.length,
    totalPages: 1,
  };

  const registeredWallet = me?.payoutWallet?.address;
  const isSecurityHold = Boolean(me?.payoutWallet?.lockUntil);

  const availableProfitNum = Number(wallet?.availableProfit || 0);
  const availablePrincipalNum = Number(wallet?.availablePrincipal || 0);
  const availableTotalNum = Number(wallet?.availableBalance || 0);
  const lockedInvestmentNum = Number(
    wallet?.lockedInvestmentCapital ?? wallet?.investedBalance ?? 0,
  );
  const minWithdrawalNum = Number(wallet?.minWithdrawal || 20);

  const activeSourceMax = sourceBucket === 'PROFIT' ? availableProfitNum : availableTotalNum;
  const belowMinForSource = activeSourceMax < minWithdrawalNum;

  const handleRequestWithdrawal = async (e) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    if (!registeredWallet) {
      setError(
        'A mandatory Wallet ID must be registered in Profile Settings before requesting a withdrawal.',
      );
      return;
    }

    const numAmt = Number(amount);
    if (!Number.isFinite(numAmt) || numAmt < minWithdrawalNum) {
      setError(`Minimum withdrawal amount is ${formatUsdt(minWithdrawalNum)} USDT.`);
      return;
    }
    if (sourceBucket === 'PROFIT' && numAmt > availableProfitNum) {
      setError(
        `Insufficient withdrawable profit (${formatUsdt(availableProfitNum)} USDT available). Locked vault principal cannot be withdrawn before maturity.`,
      );
      return;
    }
    if (numAmt > availableTotalNum) {
      setError(
        `Insufficient available balance (${formatUsdt(availableTotalNum)} USDT). Locked vault capital (${formatUsdt(lockedInvestmentNum)} USDT) remains locked until maturity.`,
      );
      return;
    }

    setSubmitting(true);
    try {
      const created = await apiRequest('/withdrawals', {
        method: 'POST',
        body: JSON.stringify({
          amount: numAmt,
          sourceBucket,
        }),
      });
      setAmount('');
      setSuccessMsg(
        `Withdrawal ${created.withdrawalUid} submitted. ${formatUsdt(numAmt)} USDT moved to Withdrawal Escrow pending admin settlement.`,
      );
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['wallet-overview'] }),
        queryClient.invalidateQueries({ queryKey: ['my-withdrawals'] }),
      ]);
    } catch (err) {
      setError(
        err instanceof ClientApiError ? err.message : 'Unable to submit withdrawal request.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div>
      <div className="mb-4 sm:mb-6">
        <h1 className="text-xl sm:text-2xl font-extrabold">Withdraw USDT</h1>
        <p className="mt-0.5 text-xs sm:text-sm opacity-70">
          Withdraw earned profits anytime above the {formatUsdt(minWithdrawalNum, 0)} USDT minimum,
          or withdraw unlocked principal after vault maturity.
        </p>
      </div>

      {/* Separated Capital & Profit Summary Strip */}
      <div className="mb-5 grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-2xl border border-emerald-500/35 bg-slate-900/60 p-4">
          <div className="flex items-center justify-between text-xs opacity-70">
            <span>Withdrawable Profit</span>
            <TrendingUp className="h-4 w-4 text-emerald-400" />
          </div>
          <div className="mt-1 font-mono text-xl font-extrabold text-emerald-400">
            {formatUsdt(availableProfitNum)} USDT
          </div>
          <div className="mt-0.5 text-[11px] opacity-65">
            Available before maturity (Min: {formatUsdt(minWithdrawalNum, 0)} USDT)
          </div>
        </div>

        <div className="rounded-2xl border border-sky-500/35 bg-slate-900/60 p-4">
          <div className="flex items-center justify-between text-xs opacity-70">
            <span>Available Principal</span>
            <Wallet className="h-4 w-4 text-sky-400" />
          </div>
          <div className="mt-1 font-mono text-xl font-extrabold text-sky-400">
            {formatUsdt(availablePrincipalNum)} USDT
          </div>
          <div className="mt-0.5 text-[11px] opacity-65">
            Unlocked principal &amp; wallet deposits
          </div>
        </div>

        <div className="rounded-2xl border border-amber-500/35 bg-slate-900/60 p-4">
          <div className="flex items-center justify-between text-xs opacity-70">
            <span>Locked Vault Capital</span>
            <Lock className="h-4 w-4 text-amber-400" />
          </div>
          <div className="mt-1 font-mono text-xl font-extrabold text-amber-400">
            {formatUsdt(lockedInvestmentNum)} USDT
          </div>
          <div className="mt-0.5 text-[11px] opacity-65">Locked until vault maturity date</div>
        </div>
      </div>

      {/* Mandatory Wallet ID Status Alert */}
      {!registeredWallet ? (
        <div className="mb-5 rounded-2xl border border-rose-500/40 bg-rose-950/25 p-4 sm:p-5 text-rose-200 shadow-lg">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-500/20 border border-rose-500/30 text-rose-400">
                <AlertCircle className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-white">Mandatory Wallet ID Setup Required</h3>
                <p className="text-xs text-rose-300/90 mt-0.5 leading-relaxed">
                  Before requesting withdrawals, save your personal BEP-20 USDT destination Wallet
                  ID in Profile Settings.
                </p>
              </div>
            </div>
            <Link
              href="/profile"
              className="inline-flex items-center gap-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 px-4 py-2 text-xs font-bold transition-all shadow shrink-0"
            >
              <span>Setup Wallet ID</span>
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      ) : isSecurityHold ? (
        <div className="mb-5 rounded-2xl border border-amber-500/40 bg-amber-950/25 p-4 sm:p-5 text-amber-200 shadow-lg">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/20 border border-amber-500/30 text-amber-400">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-white">Withdrawal Security Hold Active</h3>
              <p className="text-xs text-amber-300/90 mt-0.5 leading-relaxed">
                Your registered Wallet ID was recently updated. Withdrawals remain locked until{' '}
                <strong className="text-white font-mono">
                  {new Date(me.payoutWallet.lockUntil).toLocaleString()}
                </strong>
                .
              </p>
            </div>
          </div>
        </div>
      ) : null}

      <div className={styles.grid}>
        <section className={styles.card}>
          <div className="mb-4">
            <label className="mb-2 block text-xs font-semibold opacity-80">
              Withdrawal Source Bucket
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setSourceBucket('PROFIT')}
                className={`rounded-xl border p-2.5 text-left transition ${
                  sourceBucket === 'PROFIT'
                    ? 'border-emerald-400 bg-emerald-500/15 text-white'
                    : 'border-slate-700/70 bg-slate-900/40 text-slate-300 hover:border-slate-500'
                }`}
              >
                <div className="text-xs font-bold">Earned Profit Only</div>
                <div className="mt-0.5 font-mono text-[11px] text-emerald-400">
                  {formatUsdt(availableProfitNum)} USDT
                </div>
              </button>
              <button
                type="button"
                onClick={() => setSourceBucket('AUTO')}
                className={`rounded-xl border p-2.5 text-left transition ${
                  sourceBucket === 'AUTO'
                    ? 'border-amber-400 bg-amber-500/15 text-white'
                    : 'border-slate-700/70 bg-slate-900/40 text-slate-300 hover:border-slate-500'
                }`}
              >
                <div className="text-xs font-bold">Total Available</div>
                <div className="mt-0.5 font-mono text-[11px] text-amber-400">
                  {formatUsdt(availableTotalNum)} USDT
                </div>
              </button>
            </div>
          </div>

          {error ? (
            <div className="mb-4 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-300">
              {error}
            </div>
          ) : null}

          {successMsg ? (
            <div className="mb-4 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs text-emerald-300">
              {successMsg}
            </div>
          ) : null}

          <form onSubmit={handleRequestWithdrawal} className="space-y-4">
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label htmlFor="wdr-amount" className="text-xs font-semibold">
                  Withdrawal Amount (USDT)
                </label>
                <button
                  type="button"
                  onClick={() => setAmount(String(activeSourceMax))}
                  className="text-[11px] font-semibold text-amber-400 hover:underline"
                >
                  Max: {formatUsdt(activeSourceMax)}
                </button>
              </div>
              <input
                id="wdr-amount"
                type="number"
                step="0.01"
                min={minWithdrawalNum}
                required
                disabled={!registeredWallet || isSecurityHold}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder={`${minWithdrawalNum}.00`}
                className={styles.input}
              />
              {belowMinForSource ? (
                <p className="mt-1.5 text-[11px] text-amber-300">
                  Available balance in this bucket ({formatUsdt(activeSourceMax)} USDT) is currently
                  below the minimum withdrawal threshold of {formatUsdt(minWithdrawalNum)} USDT.
                </p>
              ) : null}
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between text-xs font-semibold">
                <span className="flex items-center gap-1.5">
                  <Wallet className="h-3.5 w-3.5 text-amber-400" />
                  <span>Destination Wallet ID</span>
                </span>
                {registeredWallet ? (
                  <span className="inline-flex items-center gap-1 text-[11px] text-emerald-400 font-medium">
                    <ShieldCheck className="h-3 w-3" />
                    Auto-Routed
                  </span>
                ) : (
                  <Link href="/profile" className="text-[11px] text-amber-400 hover:underline">
                    Add Wallet ID →
                  </Link>
                )}
              </div>

              {registeredWallet ? (
                <div className="rounded-xl border border-slate-700/80 bg-slate-900/80 p-3 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-mono text-xs font-bold text-amber-300 truncate">
                      {registeredWallet}
                    </div>
                    <div className="text-[10px] text-slate-400 mt-0.5">
                      Network: BNB Smart Chain (BEP-20) · Managed via Profile Settings
                    </div>
                  </div>
                  <CopyButton value={registeredWallet} label="Copy" />
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-rose-500/40 bg-rose-950/20 p-3 text-xs text-rose-300 flex items-center justify-between">
                  <span>No Wallet ID saved</span>
                  <Link href="/profile" className="font-bold underline text-rose-200">
                    Register in Settings
                  </Link>
                </div>
              )}
            </div>

            <Button
              type="submit"
              variant="gold"
              size="lg"
              disabled={!registeredWallet || isSecurityHold || belowMinForSource || submitting}
              isLoading={submitting}
              className="w-full"
            >
              {!registeredWallet
                ? 'Register Wallet ID to Withdraw'
                : isSecurityHold
                  ? 'Withdrawals Temporarily On Hold'
                  : belowMinForSource
                    ? `Minimum Withdrawal is ${formatUsdt(minWithdrawalNum, 0)} USDT`
                    : 'Lock Funds & Submit Withdrawal'}
            </Button>
          </form>
        </section>

        <section className={styles.card}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold">Withdrawal History</h2>
            <span className="text-xs opacity-65">
              Escrow: {formatUsdt(wallet?.lockedBalance)} USDT
            </span>
          </div>

          <TableToolbar
            searchValue={wSearch}
            onSearchChange={(val) => {
              setWSearch(val);
              setWPage(1);
            }}
            searchPlaceholder="Search WDR-ID or outbound Tx Hash..."
            statusValue={wStatus}
            onStatusChange={(val) => {
              setWStatus(val);
              setWPage(1);
            }}
            statusOptions={[
              { value: '', label: 'All Statuses' },
              { value: 'PENDING_ADMIN_REVIEW', label: 'Pending Review' },
              { value: 'APPROVED', label: 'Approved' },
              { value: 'COMPLETED', label: 'Completed' },
              { value: 'REJECTED', label: 'Rejected' },
            ]}
            sortValue={wSort}
            onSortChange={(val) => {
              setWSort(val);
              setWPage(1);
            }}
            sortOptions={[
              { value: 'createdAt:desc', label: 'Newest First' },
              { value: 'createdAt:asc', label: 'Oldest First' },
              { value: 'amount:desc', label: 'Highest Amount' },
              { value: 'amount:asc', label: 'Lowest Amount' },
            ]}
            pdfConfig={{
              endpoint: '/withdrawals',
              queryParams: wQueryParams,
              mode: 'portal',
              filenameBase: 'navrix-withdrawals',
            }}
            onReset={() => {
              setWSearch('');
              setWStatus('');
              setWSort('createdAt:desc');
              setWPage(1);
            }}
          />

          {withdrawals.length === 0 ? (
            <EmptyState
              title="No Withdrawals Found"
              description="Outbound USDT payout requests matching your filter criteria will appear here."
            />
          ) : (
            <>
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full min-w-[560px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-700/60 text-xs uppercase opacity-65">
                      <th className="py-3 pr-3">ID</th>
                      <th className="py-3 pr-3">Amount</th>
                      <th className="py-3 pr-3">Source</th>
                      <th className="py-3 pr-3">Outbound Tx</th>
                      <th className="py-3 pr-3">Date</th>
                      <th className="py-3 text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {withdrawals.map((w) => (
                      <tr
                        key={w.withdrawalUid}
                        className="border-b border-slate-800/50 last:border-none"
                      >
                        <td className="py-3 pr-3 font-mono text-xs text-amber-400">
                          {w.withdrawalUid}
                        </td>
                        <td className="py-3 pr-3 font-mono font-bold">
                          {formatUsdt(w.amount)} USDT
                        </td>
                        <td className="py-3 pr-3 text-xs opacity-75">
                          {w.sourceBucket === 'PROFIT' ? 'Profit' : 'Available'}
                        </td>
                        <td className="py-3 pr-3 font-mono text-xs opacity-80">
                          {shortenHex(w.transactionHash, 6, 4)}
                        </td>
                        <td className="py-3 pr-3 text-xs opacity-70">
                          {new Date(w.createdAt).toLocaleDateString()}
                        </td>
                        <td className="py-3 text-right">
                          <StatusBadge status={w.status} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="md:hidden space-y-2.5">
                {withdrawals.map((w) => (
                  <div
                    key={w.withdrawalUid}
                    className="rounded-xl border border-slate-700/60 bg-slate-900/50 p-3 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-bold text-amber-400">
                        {w.withdrawalUid}
                      </span>
                      <StatusBadge status={w.status} />
                    </div>
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="font-mono text-sm font-extrabold">
                        {formatUsdt(w.amount)} USDT
                      </span>
                      <span className="text-[11px] opacity-65">
                        {w.sourceBucket === 'PROFIT' ? 'Earned Profit' : 'Available'}
                      </span>
                    </div>
                    <div className="text-[11px] opacity-60">
                      {new Date(w.createdAt).toLocaleString()}
                    </div>
                    {w.transactionHash ? (
                      <div className="font-mono text-[11px] opacity-70 truncate">
                        Tx: {shortenHex(w.transactionHash, 8, 6)}
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>

              <PaginationBar
                page={wPagination.page}
                totalPages={wPagination.totalPages}
                totalRecords={wPagination.totalRecords}
                limit={wLimit}
                onPageChange={setWPage}
                onLimitChange={(nextLim) => {
                  setWLimit(nextLim);
                  setWPage(1);
                }}
                loading={withdrawalsLoading}
                itemLabel="withdrawals"
              />
            </>
          )}
        </section>
      </div>
    </div>
  );
}
