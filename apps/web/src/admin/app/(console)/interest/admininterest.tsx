'use client';

import * as React from 'react';
import { useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  CalendarCheck2,
  CheckCircle2,
  Coins,
  Search,
  ShieldAlert,
  Unlock,
} from 'lucide-react';
import { isMasterAdminRole } from '@navrix/types';
import { Button, EmptyState, formatUsdt, StatusBadge } from '@navrix/ui';
import { useAdminStore } from '../../../store/admin-store';
import { adminApi, AdminApiError } from '../../../lib/api';
import {
  buildQueryString,
  PaginationBar,
  TableToolbar,
  useDebouncedValue,
} from '../../../../components/TableControls';
import styles from './interest.module.css';

interface AdminInterestRecordRow {
  interestUid: string;
  periodKey: string;
  calculationModel: string;
  rateApplied: string;
  principalSnapshot: string;
  amount: string;
  creditedAt: string;
  user?: { publicUid: string; name: string; email: string } | null;
  investment?: { investmentUid: string; principalAmount: string } | null;
}

interface PaginatedInterestRecords {
  items: AdminInterestRecordRow[];
  total: number;
  page: number;
  limit: number;
  pagination: { page: number; limit: number; totalRecords: number; totalPages: number };
}

interface AdminInvestmentRow {
  investmentUid: string;
  principalAmount: string;
  interestModel: string;
  interestRate: string;
  interestAmount: string;
  startDate: string;
  maturityDate: string;
  status: string;
  termsSnapshot?: {
    name?: string;
    maxCumulativeYieldRate?: string | null;
  } | null;
  plan?: {
    code: string;
    name: string;
    maxCumulativeYieldRate?: string | null;
  } | null;
  user: {
    publicUid: string;
    name: string;
    email: string;
    wallets?: Array<{
      availableBalance: string;
      availableProfit: string;
      lockedBalance: string;
      investedBalance: string;
    }>;
  };
}

const CALC_MODELS = ['PERCENTAGE', 'FIXED_AMOUNT'] as const;

function AdminInterestEngineContent() {
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const user = useAdminStore((s) => s.user);
  const isMaster = user ? isMasterAdminRole(user.role) : false;

  const preselectedUid = searchParams.get('investment') || '';
  const [searchQuery, setSearchQuery] = React.useState('');
  const [selectedInvUid, setSelectedInvUid] = React.useState(preselectedUid);
  const [calcModel, setCalcModel] = React.useState<string>('PERCENTAGE');
  const [rateOrAmount, setRateOrAmount] = React.useState('2');
  const [periodKey, setPeriodKey] = React.useState(() => {
    const d = new Date();
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-CYCLE-1`;
  });
  const [description, setDescription] = React.useState('');
  const [sendEmail, setSendEmail] = React.useState(false);
  const [allowOverride, setAllowOverride] = React.useState(false);
  const [overrideReason, setOverrideReason] = React.useState('');

  const [feedback, setFeedback] = React.useState<{
    type: 'ok' | 'err';
    message: string;
  } | null>(null);

  const { data: investments = [], isLoading } = useQuery({
    queryKey: ['admin-investments', searchQuery],
    queryFn: () =>
      adminApi<AdminInvestmentRow[]>(
        `/admin/investments${searchQuery.trim() ? `?q=${encodeURIComponent(searchQuery.trim())}` : ''}`,
      ),
  });

  const activeInvestments = React.useMemo(
    () => investments.filter((i) => i.status === 'ACTIVE'),
    [investments],
  );
  const maturedInvestments = React.useMemo(
    () => investments.filter((i) => i.status === 'MATURED'),
    [investments],
  );

  React.useEffect(() => {
    if (!selectedInvUid && activeInvestments.length > 0) {
      setSelectedInvUid(activeInvestments[0].investmentUid);
    }
  }, [activeInvestments, selectedInvUid]);

  const currentInv = React.useMemo(
    () => investments.find((i) => i.investmentUid === selectedInvUid) || null,
    [investments, selectedInvUid],
  );

  // Live automatic calculation preview
  const principalNum = Number(currentInv?.principalAmount || 0);
  const existingYieldNum = Number(currentInv?.interestAmount || 0);
  const inputNum = Number(rateOrAmount || 0);
  const calculatedProfitNum =
    !Number.isFinite(inputNum) || inputNum <= 0
      ? 0
      : calcModel === 'FIXED_AMOUNT'
        ? inputNum
        : Number(((principalNum * inputNum) / 100).toFixed(4));
  const projectedYieldNum = existingYieldNum + calculatedProfitNum;
  const effectiveCapPctRaw =
    currentInv?.termsSnapshot?.maxCumulativeYieldRate ??
    currentInv?.plan?.maxCumulativeYieldRate ??
    null;
  const effectiveCapPct = effectiveCapPctRaw ? Number(effectiveCapPctRaw) : null;
  const maxAllowedTotal =
    effectiveCapPct && principalNum > 0 ? (principalNum * effectiveCapPct) / 100 : null;
  const exceedsCap = maxAllowedTotal !== null && projectedYieldNum > maxAllowedTotal + 0.00001;

  const userWallet = currentInv?.user?.wallets?.[0];
  const beforeAvail = Number(userWallet?.availableBalance || 0);
  const beforeProfit = Number(userWallet?.availableProfit || 0);

  const creditMutation = useMutation({
    mutationFn: () =>
      adminApi<{
        interestRecord: { interestUid: string; amount: string; periodKey: string };
        ledgerEntry: { ledgerUid: string };
      }>(`/admin/investments/${selectedInvUid}/interest`, {
        method: 'POST',
        body: JSON.stringify({
          calculationModel: calcModel,
          rateOrAmount: Number(rateOrAmount),
          periodKey: periodKey.trim(),
          description: description.trim() || undefined,
          allowPolicyOverride: allowOverride && isMaster,
          overrideReason: allowOverride ? overrideReason.trim() : undefined,
          sendEmail,
        }),
      }),
    onSuccess: (res) => {
      setFeedback({
        type: 'ok',
        message: `Credited +${formatUsdt(res.interestRecord.amount)} USDT (${res.interestRecord.interestUid}) for ${selectedInvUid} -> Ledger ${res.ledgerEntry.ledgerUid}.`,
      });
      setAllowOverride(false);
      setOverrideReason('');
      void queryClient.invalidateQueries({ queryKey: ['admin-investments'] });
      void queryClient.invalidateQueries({ queryKey: ['admin-interest-records'] });
      void queryClient.invalidateQueries({ queryKey: ['admin-dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['admin-master'] });
    },
    onError: (err) => {
      setFeedback({
        type: 'err',
        message:
          err instanceof AdminApiError ? `${err.code}: ${err.message}` : 'Interest credit failed.',
      });
    },
  });

  const processMaturitiesMutation = useMutation({
    mutationFn: () =>
      adminApi<{ maturedCount: number; releasedCount: number }>(
        '/admin/investments/process-maturities',
        { method: 'POST' },
      ),
    onSuccess: (res) => {
      setFeedback({
        type: 'ok',
        message: `Maturity check complete: ${res.maturedCount} transitioned to MATURED, ${res.releasedCount} auto-released.`,
      });
      void queryClient.invalidateQueries({ queryKey: ['admin-investments'] });
      void queryClient.invalidateQueries({ queryKey: ['admin-dashboard'] });
    },
    onError: (err) => {
      setFeedback({
        type: 'err',
        message: err instanceof AdminApiError ? err.message : 'Maturity sweep failed.',
      });
    },
  });

  const releasePrincipalMutation = useMutation({
    mutationFn: (uid: string) =>
      adminApi(`/admin/investments/${encodeURIComponent(uid)}/release-principal`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Admin Maturity Principal Release' }),
      }),
    onSuccess: (_res, uid) => {
      setFeedback({
        type: 'ok',
        message: `Matured principal for ${uid} unlocked cleanly to Investor Available Balance.`,
      });
      void queryClient.invalidateQueries({ queryKey: ['admin-investments'] });
      void queryClient.invalidateQueries({ queryKey: ['admin-interest-records'] });
      void queryClient.invalidateQueries({ queryKey: ['admin-dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['admin-master'] });
    },
    onError: (err) => {
      setFeedback({
        type: 'err',
        message: err instanceof AdminApiError ? err.message : 'Principal release failed.',
      });
    },
  });

  const [histPage, setHistPage] = React.useState(1);
  const [histLimit, setHistLimit] = React.useState(10);
  const [histSearch, setHistSearch] = React.useState('');
  const [histSort, setHistSort] = React.useState('creditedAt:desc');
  const debouncedHistSearch = useDebouncedValue(histSearch, 300);

  const [histSortBy, histSortOrder] = histSort.split(':');
  const histQueryParams = React.useMemo(
    () => ({
      paginated: 1,
      page: histPage,
      limit: histLimit,
      q: debouncedHistSearch || undefined,
      sortBy: histSortBy,
      sortOrder: histSortOrder,
    }),
    [histPage, histLimit, debouncedHistSearch, histSortBy, histSortOrder],
  );

  const { data: histResp, isFetching: histFetching } = useQuery({
    queryKey: ['admin-interest-records', histQueryParams],
    queryFn: () =>
      adminApi<PaginatedInterestRecords>(
        `/admin/interest-records${buildQueryString(histQueryParams)}`,
      ),
    placeholderData: (prev) => prev,
  });

  const histRecords = histResp?.items || [];
  const histPagination = histResp?.pagination || {
    page: histPage,
    limit: histLimit,
    totalRecords: histResp?.total ?? histRecords.length,
    totalPages: Math.max(1, Math.ceil((histResp?.total ?? histRecords.length) / histLimit)),
  };

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold">Investment Yield Management</h1>
          <p className="mt-0.5 text-xs sm:text-sm opacity-70">
            Search active vaults, preview exact percentage profit credits, and release matured
            principal back to user wallets.
          </p>
        </div>

        <Button
          type="button"
          variant="secondary"
          size="sm"
          isLoading={processMaturitiesMutation.isPending}
          onClick={() => processMaturitiesMutation.mutate()}
        >
          <CalendarCheck2 className="h-4 w-4 text-amber-400" />
          Check &amp; Process Due Maturities
        </Button>
      </div>

      {feedback ? (
        <div
          className={`mb-5 rounded-xl border p-3.5 text-xs flex items-start gap-2 ${
            feedback.type === 'ok'
              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
              : 'border-rose-500/40 bg-rose-500/10 text-rose-300'
          }`}
        >
          <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{feedback.message}</span>
        </div>
      ) : null}

      <div className={styles.grid}>
        {/* Left: Searchable Active Positions Directory */}
        <section className={styles.panel}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base sm:text-lg font-bold">
              Active Positions ({activeInvestments.length})
            </h2>
            {maturedInvestments.length > 0 ? (
              <span className="rounded-full bg-amber-500/20 px-2.5 py-0.5 text-xs font-bold text-amber-300">
                {maturedInvestments.length} Matured Awaiting Release
              </span>
            ) : null}
          </div>

          <div className="relative mb-3">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search user name, email, USR-UID, INV-ID..."
              className={`${styles.input} pl-9`}
            />
          </div>

          {isLoading ? (
            <div className="py-10 text-center text-xs opacity-65">Loading positions...</div>
          ) : activeInvestments.length === 0 && maturedInvestments.length === 0 ? (
            <EmptyState
              title="No Matching Positions"
              description="Approved vault deposits or wallet vault locks appear here."
            />
          ) : (
            <div className="space-y-2.5 max-h-[540px] overflow-y-auto pr-1">
              {[...maturedInvestments, ...activeInvestments].map((inv) => {
                const isSelected = inv.investmentUid === selectedInvUid;
                const isMatured = inv.status === 'MATURED';
                return (
                  <div
                    key={inv.investmentUid}
                    onClick={() => !isMatured && setSelectedInvUid(inv.investmentUid)}
                    className={`rounded-xl border p-3 transition cursor-pointer ${
                      isSelected
                        ? 'border-amber-400 bg-amber-500/10'
                        : 'border-slate-700/60 bg-slate-950/35 hover:border-slate-500'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-xs font-bold text-amber-400">
                        {inv.investmentUid}
                      </span>
                      <StatusBadge status={inv.status} />
                    </div>
                    <div className="mt-1 flex flex-wrap items-baseline justify-between gap-2">
                      <div className="text-xs font-semibold">
                        {inv.user.name}{' '}
                        <span className="font-mono opacity-60">({inv.user.publicUid})</span>
                      </div>
                      <div className="font-mono text-xs font-bold">
                        {formatUsdt(inv.principalAmount)} USDT
                      </div>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[11px] opacity-75">
                      <span>{inv.plan?.name || inv.termsSnapshot?.name || 'Vault'}</span>
                      <span className="font-mono text-emerald-400">
                        Yield: +{formatUsdt(inv.interestAmount)} USDT
                      </span>
                    </div>
                    {isMatured ? (
                      <div className="mt-2.5 pt-2 border-t border-slate-700/50 flex items-center justify-between gap-2">
                        <span className="text-[11px] text-amber-300">
                          Reached maturity {new Date(inv.maturityDate).toLocaleDateString()}
                        </span>
                        <Button
                          type="button"
                          variant="gold"
                          size="sm"
                          isLoading={releasePrincipalMutation.isPending}
                          onClick={(e) => {
                            e.stopPropagation();
                            releasePrincipalMutation.mutate(inv.investmentUid);
                          }}
                        >
                          <Unlock className="h-3.5 w-3.5" />
                          Release Principal
                        </Button>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Right: Profit Distribution Preview & Confirm Panel */}
        <section className={styles.panel}>
          <div className="flex items-center gap-2 mb-4">
            <Coins className="h-5 w-5 text-amber-400" />
            <h2 className="text-lg font-bold">Credit Manual Profit</h2>
          </div>

          {!currentInv ? (
            <EmptyState
              title="Select an Active Investment"
              description="Click any ACTIVE investment card on the left to preview yield calculations and credit profit."
            />
          ) : (
            <form
              className={styles.fieldGrid}
              onSubmit={(e) => {
                e.preventDefault();
                creditMutation.mutate();
              }}
            >
              {/* Selected Position Context Summary */}
              <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3.5 text-xs space-y-1">
                <div className="flex items-center justify-between font-bold text-amber-300">
                  <span className="font-mono">{currentInv.investmentUid}</span>
                  <span>{currentInv.plan?.name || 'Vault'}</span>
                </div>
                <div className="text-slate-200">
                  Investor: <strong>{currentInv.user.name}</strong> ({currentInv.user.email})
                </div>
                <div className="flex flex-wrap justify-between gap-2 pt-1 font-mono text-[11px]">
                  <span>Locked Principal: {formatUsdt(principalNum)} USDT</span>
                  <span className="text-emerald-400">
                    Prior Yield: +{formatUsdt(existingYieldNum)} USDT
                  </span>
                </div>
              </div>

              <div className={styles.fieldGridTwo}>
                <div>
                  <label className={styles.label}>Calculation Method</label>
                  <select
                    value={calcModel}
                    onChange={(e) => setCalcModel(e.target.value)}
                    className={styles.input}
                  >
                    {CALC_MODELS.map((m) => (
                      <option key={m} value={m}>
                        {m === 'PERCENTAGE' ? 'Percentage (%) of Principal' : 'Fixed USDT Amount'}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className={styles.label}>
                    {calcModel === 'FIXED_AMOUNT'
                      ? 'Fixed Profit (USDT)'
                      : 'Interest Percentage (%)'}
                  </label>
                  <input
                    type="number"
                    step="0.0001"
                    min="0.0001"
                    value={rateOrAmount}
                    onChange={(e) => setRateOrAmount(e.target.value)}
                    className={`${styles.input} font-mono`}
                    required
                  />
                </div>
              </div>

              <div className={styles.fieldGridTwo}>
                <div>
                  <label className={styles.label}>Period Key (Idempotency Key)</label>
                  <input
                    type="text"
                    value={periodKey}
                    onChange={(e) => setPeriodKey(e.target.value)}
                    placeholder="2026-11-CYCLE-1"
                    className={`${styles.input} font-mono`}
                    required
                  />
                </div>
                <div>
                  <label className={styles.label}>Audit Memo (Optional)</label>
                  <input
                    type="text"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Bi-weekly vault profit distribution"
                    className={styles.input}
                  />
                </div>
              </div>

              {/* Real-Time Auto-Calculation Preview Card */}
              <div className="rounded-xl border border-slate-700/70 bg-slate-950/55 p-3.5 text-xs space-y-2">
                <div className="font-bold text-slate-200">Calculation &amp; Balance Preview</div>
                <div className="flex justify-between">
                  <span className="opacity-70">Calculated Credit Profit</span>
                  <span className="font-mono font-extrabold text-emerald-400">
                    +{formatUsdt(calculatedProfitNum)} USDT
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="opacity-70">Projected Cumulative Yield</span>
                  <span className="font-mono font-bold">
                    +{formatUsdt(projectedYieldNum)} USDT{' '}
                    {principalNum > 0
                      ? `(${((projectedYieldNum / principalNum) * 100).toFixed(2)}%)`
                      : ''}
                  </span>
                </div>
                {maxAllowedTotal !== null ? (
                  <div className="flex justify-between">
                    <span className="opacity-70">Plan Cumulative Cap ({effectiveCapPct}%)</span>
                    <span
                      className={`font-mono font-bold ${exceedsCap ? 'text-rose-400' : 'text-amber-300'}`}
                    >
                      {formatUsdt(maxAllowedTotal)} USDT max
                    </span>
                  </div>
                ) : null}
                <div className="border-t border-slate-800 pt-2 flex justify-between">
                  <span className="opacity-70">Investor Withdrawable Profit</span>
                  <span className="font-mono">
                    {formatUsdt(beforeProfit)} →{' '}
                    <strong className="text-emerald-400">
                      {formatUsdt(beforeProfit + calculatedProfitNum)} USDT
                    </strong>
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="opacity-70">Investor Available Balance</span>
                  <span className="font-mono">
                    {formatUsdt(beforeAvail)} →{' '}
                    <strong>{formatUsdt(beforeAvail + calculatedProfitNum)} USDT</strong>
                  </span>
                </div>
              </div>

              {exceedsCap ? (
                <div className="rounded-xl border border-rose-500/45 bg-rose-500/10 p-3 text-xs text-rose-200 space-y-2">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
                    <span>
                      Cumulative yield ({formatUsdt(projectedYieldNum)} USDT) exceeds this
                      vault&apos;s maximum cumulative cap ({formatUsdt(maxAllowedTotal)} USDT).
                    </span>
                  </div>
                  {isMaster ? (
                    <div className="space-y-2 pt-1">
                      <label className="inline-flex items-center gap-2 font-semibold text-amber-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={allowOverride}
                          onChange={(e) => setAllowOverride(e.target.checked)}
                        />
                        <ShieldAlert className="h-3.5 w-3.5" />
                        <span>Master Admin Policy Override (Audited)</span>
                      </label>
                      {allowOverride ? (
                        <input
                          type="text"
                          required
                          value={overrideReason}
                          onChange={(e) => setOverrideReason(e.target.value)}
                          placeholder="Mandatory audit reason for exceeding cumulative cap..."
                          className={styles.input}
                        />
                      ) : null}
                    </div>
                  ) : null}
                </div>
              ) : null}

              <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={sendEmail}
                  onChange={(e) => setSendEmail(e.target.checked)}
                />
                <span>Send profit notification email to investor</span>
              </label>

              <div className="flex flex-wrap gap-2.5">
                <Button
                  type="submit"
                  variant="gold"
                  isLoading={creditMutation.isPending}
                  disabled={
                    !selectedInvUid ||
                    !periodKey.trim() ||
                    calculatedProfitNum <= 0 ||
                    (exceedsCap && !allowOverride)
                  }
                  className="flex-1"
                >
                  <Coins className="h-4 w-4" />
                  Confirm Yield Credit (+{formatUsdt(calculatedProfitNum)} USDT)
                </Button>
                <Button type="button" variant="secondary" onClick={() => setSelectedInvUid('')}>
                  Cancel
                </Button>
              </div>
            </form>
          )}
        </section>
      </div>

      {/* Platform-Wide Yield Distribution History */}
      <section className={`${styles.panel} mt-6`}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold">Yield Distribution History</h2>
            <p className="text-xs opacity-65">
              Immutable manual profit credits issued across all customer investment positions
            </p>
          </div>
          <span className="font-mono text-xs font-bold text-amber-400">
            {histPagination.totalRecords.toLocaleString()} Credits Recorded
          </span>
        </div>

        <TableToolbar
          searchValue={histSearch}
          onSearchChange={(val) => {
            setHistSearch(val);
            setHistPage(1);
          }}
          searchPlaceholder="Search INT-ID, INV-ID, Investor UID/Name, or Period Key..."
          sortValue={histSort}
          onSortChange={(val) => {
            setHistSort(val);
            setHistPage(1);
          }}
          sortOptions={[
            { value: 'creditedAt:desc', label: 'Newest Credited' },
            { value: 'creditedAt:asc', label: 'Oldest Credited' },
            { value: 'amount:desc', label: 'Highest Yield' },
            { value: 'amount:asc', label: 'Lowest Yield' },
          ]}
          pdfConfig={{
            endpoint: '/admin/interest-records',
            queryParams: histQueryParams,
            mode: 'admin',
            filenameBase: 'navrix-admin-yield-history',
          }}
          onReset={() => {
            setHistSearch('');
            setHistSort('creditedAt:desc');
            setHistPage(1);
          }}
        />

        {histRecords.length === 0 ? (
          <EmptyState
            title="No Yield Distribution Records"
            description="Yield credits matching your search criteria will appear here."
          />
        ) : (
          <>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-700/60 text-xs uppercase opacity-65">
                    <th className="py-3 pr-4">Interest ID</th>
                    <th className="py-3 pr-4">Investor</th>
                    <th className="py-3 pr-4">Investment</th>
                    <th className="py-3 pr-4">Period Key</th>
                    <th className="py-3 pr-4">Model / Rate</th>
                    <th className="py-3 pr-4">Credited Profit</th>
                    <th className="py-3 text-right">Timestamp</th>
                  </tr>
                </thead>
                <tbody>
                  {histRecords.map((r) => (
                    <tr
                      key={r.interestUid}
                      className="border-b border-slate-800/50 last:border-none"
                    >
                      <td className="py-3 pr-4 font-mono text-xs font-bold text-amber-400">
                        {r.interestUid}
                      </td>
                      <td className="py-3 pr-4 text-xs">
                        <div className="font-semibold">{r.user?.name || 'Investor'}</div>
                        <div className="font-mono opacity-65">{r.user?.publicUid || '—'}</div>
                      </td>
                      <td className="py-3 pr-4 font-mono text-xs">
                        {r.investment?.investmentUid || '—'}
                      </td>
                      <td className="py-3 pr-4 font-mono text-xs">{r.periodKey}</td>
                      <td className="py-3 pr-4 text-xs">
                        {r.calculationModel} ({formatUsdt(r.rateApplied)}%)
                      </td>
                      <td className="py-3 pr-4 font-mono font-bold text-emerald-400">
                        +{formatUsdt(r.amount)} USDT
                      </td>
                      <td className="py-3 text-right text-xs opacity-70 whitespace-nowrap">
                        {new Date(r.creditedAt).toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="md:hidden space-y-2.5">
              {histRecords.map((r) => (
                <div
                  key={r.interestUid}
                  className="rounded-xl border border-slate-700/60 bg-slate-900/50 p-3.5 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-bold text-amber-400">
                      {r.interestUid}
                    </span>
                    <span className="font-mono text-xs font-bold text-emerald-400">
                      +{formatUsdt(r.amount)} USDT
                    </span>
                  </div>
                  <div className="text-xs font-semibold">
                    {r.user?.name || 'Investor'} ·{' '}
                    <span className="font-mono opacity-70">{r.investment?.investmentUid}</span>
                  </div>
                  <div className="flex items-center justify-between text-[11px] opacity-65">
                    <span>
                      {r.periodKey} · {formatUsdt(r.rateApplied)}%
                    </span>
                    <span>{new Date(r.creditedAt).toLocaleDateString()}</span>
                  </div>
                </div>
              ))}
            </div>

            <PaginationBar
              page={histPagination.page}
              totalPages={histPagination.totalPages}
              totalRecords={histPagination.totalRecords}
              limit={histLimit}
              onPageChange={setHistPage}
              onLimitChange={(nextLim) => {
                setHistLimit(nextLim);
                setHistPage(1);
              }}
              loading={histFetching}
              itemLabel="yield credits"
            />
          </>
        )}
      </section>
    </div>
  );
}

export default function AdminInterestEnginePage() {
  return (
    <React.Suspense
      fallback={
        <div className="py-12 text-center text-sm opacity-70">Loading yield management...</div>
      }
    >
      <AdminInterestEngineContent />
    </React.Suspense>
  );
}
