'use client';

import * as React from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarCheck2, Coins, Unlock, XCircle } from 'lucide-react';
import { Button, EmptyState, formatUsdt, StatusBadge } from '@navrix/ui';
import { adminApi, AdminApiError } from '../../../lib/api';
import {
  buildQueryString,
  PaginationBar,
  TableToolbar,
  useDebouncedValue,
} from '../../../../components/TableControls';
import styles from './investments.module.css';

interface InvestmentRow {
  investmentUid: string;
  principalAmount: string;
  asset: string;
  startDate: string;
  maturityDate: string | null;
  interestModel: string;
  interestRate: string;
  interestAmount: string;
  status: string;
  user: { publicUid: string; name: string; email: string };
  plan?: { code: string; name: string } | null;
  interestRecords: Array<{
    interestUid: string;
    periodKey: string;
    amount: string;
    creditedAt: string;
  }>;
}

interface PaginatedInvestmentsResponse {
  items: InvestmentRow[];
  total: number;
  page: number;
  limit: number;
  pagination: {
    page: number;
    limit: number;
    totalRecords: number;
    totalPages: number;
  };
}

export default function AdminInvestmentsPage() {
  const queryClient = useQueryClient();
  const [page, setPage] = React.useState(1);
  const [limit, setLimit] = React.useState(10);
  const [searchQuery, setSearchQuery] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState('');
  const [sort, setSort] = React.useState('createdAt:desc');
  const debouncedSearch = useDebouncedValue(searchQuery, 300);
  const [feedback, setFeedback] = React.useState<{ type: 'ok' | 'err'; message: string } | null>(
    null,
  );

  const [sortBy, sortOrder] = sort.split(':');
  const queryParams = React.useMemo(
    () => ({
      paginated: 1,
      page,
      limit,
      q: debouncedSearch || undefined,
      status: statusFilter || undefined,
      sortBy,
      sortOrder,
    }),
    [page, limit, debouncedSearch, statusFilter, sortBy, sortOrder],
  );

  const { data, isLoading, isFetching } = useQuery({
    queryKey: ['admin-investments', queryParams],
    queryFn: () =>
      adminApi<PaginatedInvestmentsResponse | InvestmentRow[]>(
        `/admin/investments${buildQueryString(queryParams)}`,
      ),
    placeholderData: (prev) => prev,
  });

  const { data: summaryInvestments = [] } = useQuery({
    queryKey: ['admin-investments-summary'],
    queryFn: () => adminApi<InvestmentRow[]>('/admin/investments'),
  });

  const investments = Array.isArray(data) ? data : data?.items || [];
  const pagination =
    !Array.isArray(data) && data?.pagination
      ? data.pagination
      : { page, limit, totalRecords: investments.length, totalPages: 1 };

  const processMaturitiesMutation = useMutation({
    mutationFn: () =>
      adminApi<{ maturedCount: number; releasedCount: number }>(
        '/admin/investments/process-maturities',
        { method: 'POST' },
      ),
    onSuccess: (res) => {
      setFeedback({
        type: 'ok',
        message: `Processed ${res.maturedCount} due maturities (${res.releasedCount} released automatically).`,
      });
      void queryClient.invalidateQueries({ queryKey: ['admin-investments'] });
    },
    onError: (err) => {
      setFeedback({
        type: 'err',
        message: err instanceof AdminApiError ? err.message : 'Maturity check failed.',
      });
    },
  });

  const releaseMutation = useMutation({
    mutationFn: (uid: string) =>
      adminApi(`/admin/investments/${encodeURIComponent(uid)}/release-principal`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Admin Registry Principal Release' }),
      }),
    onSuccess: (_res, uid) => {
      setFeedback({ type: 'ok', message: `Released principal for ${uid} back to investor.` });
      void queryClient.invalidateQueries({ queryKey: ['admin-investments'] });
    },
    onError: (err) => {
      setFeedback({
        type: 'err',
        message: err instanceof AdminApiError ? err.message : 'Principal release failed.',
      });
    },
  });

  const cancelMutation = useMutation({
    mutationFn: (vars: { uid: string; reason: string }) =>
      adminApi(`/admin/investments/${encodeURIComponent(vars.uid)}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason: vars.reason }),
      }),
    onSuccess: (_res, vars) => {
      setFeedback({
        type: 'ok',
        message: `Cancelled lock ${vars.uid} and unlocked principal to user Available Balance.`,
      });
      void queryClient.invalidateQueries({ queryKey: ['admin-investments'] });
    },
    onError: (err) => {
      setFeedback({
        type: 'err',
        message: err instanceof AdminApiError ? err.message : 'Cancel lock failed.',
      });
    },
  });

  const activeCount = summaryInvestments.filter((i) => i.status === 'ACTIVE').length;
  const maturedCount = summaryInvestments.filter((i) => i.status === 'MATURED').length;
  const totalPrincipal = summaryInvestments.reduce(
    (sum, i) => sum + Number(i.principalAmount || 0),
    0,
  );
  const totalYield = summaryInvestments.reduce((sum, i) => sum + Number(i.interestAmount || 0), 0);

  return (
    <div>
      <div className={styles.header}>
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold">Investment Vault Positions</h1>
          <p className="mt-0.5 text-xs sm:text-sm opacity-70">
            Track locked vault capital, trigger maturity checks, release matured principal, or jump
            directly to manual yield credits.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            isLoading={processMaturitiesMutation.isPending}
            onClick={() => processMaturitiesMutation.mutate()}
          >
            <CalendarCheck2 className="h-4 w-4 text-amber-400" />
            Sweep Maturities
          </Button>
          <Link href="/admin/interest">
            <Button variant="gold" size="sm">
              <Coins className="h-4 w-4" />
              Yield Management
            </Button>
          </Link>
        </div>
      </div>

      {feedback ? (
        <div
          className={`mb-4 rounded-xl border p-3 text-xs ${
            feedback.type === 'ok'
              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
              : 'border-rose-500/40 bg-rose-500/10 text-rose-300'
          }`}
        >
          {feedback.message}
        </div>
      ) : null}

      <div className={styles.summaryGrid}>
        <div className={styles.metricCard}>
          <div className="text-xs uppercase tracking-wider opacity-65">Active / Matured Locks</div>
          <div className="mt-1 font-mono text-xl sm:text-2xl font-extrabold text-amber-400">
            {activeCount} active · {maturedCount} matured
          </div>
        </div>
        <div className={styles.metricCard}>
          <div className="text-xs uppercase tracking-wider opacity-65">
            Total Principal Allocated
          </div>
          <div className="mt-1 font-mono text-xl sm:text-2xl font-extrabold">
            {formatUsdt(totalPrincipal)} USDT
          </div>
        </div>
        <div className={styles.metricCard}>
          <div className="text-xs uppercase tracking-wider opacity-65">
            Cumulative Yield Credited
          </div>
          <div className="mt-1 font-mono text-xl sm:text-2xl font-extrabold text-emerald-400">
            +{formatUsdt(totalYield)} USDT
          </div>
        </div>
      </div>

      <section className={styles.panel}>
        <TableToolbar
          searchValue={searchQuery}
          onSearchChange={(val) => {
            setSearchQuery(val);
            setPage(1);
          }}
          searchPlaceholder="Search INV-ID, Investor Name/Email/UID, or Vault..."
          statusValue={statusFilter}
          onStatusChange={(val) => {
            setStatusFilter(val);
            setPage(1);
          }}
          statusOptions={[
            { value: '', label: 'All Statuses' },
            { value: 'ACTIVE', label: 'ACTIVE' },
            { value: 'MATURED', label: 'MATURED' },
            { value: 'COMPLETED', label: 'COMPLETED' },
            { value: 'CANCELLED', label: 'CANCELLED' },
          ]}
          sortValue={sort}
          onSortChange={(val) => {
            setSort(val);
            setPage(1);
          }}
          sortOptions={[
            { value: 'createdAt:desc', label: 'Newest Position' },
            { value: 'createdAt:asc', label: 'Oldest Position' },
            { value: 'principalAmount:desc', label: 'Highest Principal' },
            { value: 'maturityDate:asc', label: 'Soonest Maturity' },
          ]}
          pdfConfig={{
            endpoint: '/admin/investments',
            queryParams,
            mode: 'admin',
            filenameBase: 'navrix-admin-investments',
          }}
          onReset={() => {
            setSearchQuery('');
            setStatusFilter('');
            setSort('createdAt:desc');
            setPage(1);
          }}
        />

        {isLoading ? (
          <div className="py-10 text-center text-xs opacity-65">Loading investments...</div>
        ) : investments.length === 0 ? (
          <EmptyState
            title="No Investment Records Found"
            description="No investment contracts match the current filter."
          />
        ) : (
          <>
            <div className="hidden lg:block overflow-x-auto">
              <table className="w-full min-w-[840px] text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-700/60 text-xs uppercase opacity-65">
                    <th className="py-3 pr-4">Investment ID</th>
                    <th className="py-3 pr-4">Investor</th>
                    <th className="py-3 pr-4">Vault Plan</th>
                    <th className="py-3 pr-4">Principal</th>
                    <th className="py-3 pr-4">Credited Yield</th>
                    <th className="py-3 pr-4">Maturity</th>
                    <th className="py-3 pr-4">Status</th>
                    <th className="py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {investments.map((inv) => (
                    <tr
                      key={inv.investmentUid}
                      className="border-b border-slate-800/50 last:border-none"
                    >
                      <td className="py-3.5 pr-4 font-mono text-xs font-bold text-amber-400">
                        {inv.investmentUid}
                      </td>
                      <td className="py-3.5 pr-4 text-xs">
                        <div className="font-semibold">{inv.user.name}</div>
                        <div className="font-mono opacity-65">{inv.user.publicUid}</div>
                      </td>
                      <td className="py-3.5 pr-4 text-xs">
                        <div className="font-semibold">{inv.plan?.name || 'Standard Vault'}</div>
                        <div className="font-mono opacity-60">{inv.plan?.code || 'CUSTOM'}</div>
                      </td>
                      <td className="py-3.5 pr-4 font-mono font-bold">
                        {formatUsdt(inv.principalAmount)} {inv.asset}
                      </td>
                      <td className="py-3.5 pr-4 font-mono text-emerald-400 font-bold">
                        +{formatUsdt(inv.interestAmount)} USDT
                        <div className="text-[11px] font-normal opacity-65">
                          {inv.interestRecords.length} cycle(s)
                        </div>
                      </td>
                      <td className="py-3.5 pr-4 text-xs opacity-75">
                        {inv.maturityDate
                          ? new Date(inv.maturityDate).toLocaleDateString()
                          : 'Open'}
                      </td>
                      <td className="py-3.5 pr-4">
                        <StatusBadge status={inv.status} />
                      </td>
                      <td className="py-3.5 text-right">
                        <div className="flex justify-end gap-1.5">
                          {inv.status === 'ACTIVE' ? (
                            <>
                              <Link
                                href={`/admin/interest?investment=${encodeURIComponent(inv.investmentUid)}`}
                              >
                                <Button variant="secondary" size="sm">
                                  Credit Yield
                                </Button>
                              </Link>
                              <Button
                                type="button"
                                variant="danger"
                                size="sm"
                                onClick={() => {
                                  const reason = window.prompt(
                                    `Enter audit reason to cancel lock ${inv.investmentUid} and return ${formatUsdt(inv.principalAmount)} USDT:`,
                                    'Admin emergency unlock',
                                  );
                                  if (reason && reason.trim().length >= 5) {
                                    cancelMutation.mutate({
                                      uid: inv.investmentUid,
                                      reason: reason.trim(),
                                    });
                                  }
                                }}
                              >
                                <XCircle className="h-3.5 w-3.5" />
                              </Button>
                            </>
                          ) : null}
                          {inv.status === 'MATURED' ? (
                            <Button
                              type="button"
                              variant="gold"
                              size="sm"
                              onClick={() => releaseMutation.mutate(inv.investmentUid)}
                            >
                              <Unlock className="h-3.5 w-3.5" />
                              Release
                            </Button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards */}
            <div className="lg:hidden space-y-3">
              {investments.map((inv) => (
                <div
                  key={inv.investmentUid}
                  className="rounded-xl border border-slate-700/60 bg-slate-900/50 p-3.5 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-bold text-amber-400">
                      {inv.investmentUid}
                    </span>
                    <StatusBadge status={inv.status} />
                  </div>
                  <div className="text-xs font-semibold">
                    {inv.user.name} ·{' '}
                    <span className="opacity-70">{inv.plan?.name || 'Vault'}</span>
                  </div>
                  <div className="flex items-baseline justify-between gap-2 font-mono text-xs">
                    <span className="font-bold">{formatUsdt(inv.principalAmount)} USDT</span>
                    <span className="text-emerald-400 font-bold">
                      +{formatUsdt(inv.interestAmount)} USDT Yield
                    </span>
                  </div>
                  <div className="pt-1 flex flex-wrap gap-2">
                    {inv.status === 'ACTIVE' ? (
                      <Link
                        href={`/admin/interest?investment=${encodeURIComponent(inv.investmentUid)}`}
                        className="flex-1"
                      >
                        <Button variant="secondary" size="sm" className="w-full">
                          Credit Yield
                        </Button>
                      </Link>
                    ) : null}
                    {inv.status === 'MATURED' ? (
                      <Button
                        type="button"
                        variant="gold"
                        size="sm"
                        className="flex-1"
                        onClick={() => releaseMutation.mutate(inv.investmentUid)}
                      >
                        Release Principal
                      </Button>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
            <PaginationBar
              page={pagination.page}
              totalPages={pagination.totalPages}
              totalRecords={pagination.totalRecords}
              limit={limit}
              onPageChange={setPage}
              onLimitChange={(nextLim) => {
                setLimit(nextLim);
                setPage(1);
              }}
              loading={isFetching}
              itemLabel="investments"
            />
          </>
        )}
      </section>
    </div>
  );
}
