'use client';
import * as React from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { Button, CopyButton, EmptyState, formatUsdt, shortenHex, StatusBadge } from '@navrix/ui';
import { adminApi } from '../../../lib/api';
import {
  buildQueryString,
  PaginationBar,
  TableToolbar,
  useDebouncedValue,
} from '../../../../components/TableControls';
import styles from './deposits.module.css';

interface AdminDepositItem {
  depositUid: string;
  requestedAmount: string;
  verifiedAmount: string | null;
  network: string;
  token: string;
  planCode?: string | null;
  status: string;
  createdAt: string;
  submittedAt: string | null;
  user: { publicUid: string; name: string; email: string };
  submission: { transactionHash: string } | null;
  blockchainTx: { isValid: boolean; confirmationCount: number } | null;
}

interface PaginatedDepositsResponse {
  items: AdminDepositItem[];
  total: number;
  page: number;
  limit: number;
  pagination: {
    page: number;
    limit: number;
    totalRecords: number;
    totalPages: number;
    hasNextPage: boolean;
    hasPreviousPage: boolean;
  };
}

export default function AdminDepositsPage() {
  const [page, setPage] = React.useState(1);
  const [limit, setLimit] = React.useState(10);
  const [search, setSearch] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState('');
  const [sort, setSort] = React.useState('createdAt:desc');
  const debouncedSearch = useDebouncedValue(search, 300);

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

  const { data, isFetching } = useQuery({
    queryKey: ['admin-deposits', queryParams],
    queryFn: () =>
      adminApi<PaginatedDepositsResponse | AdminDepositItem[]>(
        `/admin/deposits${buildQueryString(queryParams)}`,
      ),
    placeholderData: (prev) => prev,
  });

  const deposits = Array.isArray(data) ? data : data?.items || [];
  const pagination =
    !Array.isArray(data) && data?.pagination
      ? data.pagination
      : {
          page,
          limit,
          totalRecords: deposits.length,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        };

  return (
    <div>
      <div className="mb-4 sm:mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold">Deposit Verification Queue</h1>
          <p className="mt-0.5 text-xs sm:text-sm opacity-70">
            Inspect BEP-20 transaction submissions, live RPC verification results, and manual credit
            controls
          </p>
        </div>
        <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1 font-mono text-xs font-bold text-amber-400">
          {pagination.totalRecords.toLocaleString()} Matching Deposits
        </span>
      </div>

      <section className={styles.panel}>
        <TableToolbar
          searchValue={search}
          onSearchChange={(val) => {
            setSearch(val);
            setPage(1);
          }}
          searchPlaceholder="Search DEP-ID, Customer UID/Name/Email, or TxHash..."
          statusValue={statusFilter}
          onStatusChange={(val) => {
            setStatusFilter(val);
            setPage(1);
          }}
          statusOptions={[
            { value: '', label: 'All Statuses' },
            { value: 'UNDER_REVIEW', label: 'UNDER_REVIEW' },
            { value: 'PAYMENT_SUBMITTED', label: 'PAYMENT_SUBMITTED' },
            { value: 'PENDING_PAYMENT', label: 'PENDING_PAYMENT' },
            { value: 'APPROVED', label: 'APPROVED' },
            { value: 'REJECTED', label: 'REJECTED' },
            { value: 'EXPIRED', label: 'EXPIRED' },
          ]}
          sortValue={sort}
          onSortChange={(val) => {
            setSort(val);
            setPage(1);
          }}
          sortOptions={[
            { value: 'createdAt:desc', label: 'Newest Submitted' },
            { value: 'createdAt:asc', label: 'Oldest Submitted' },
            { value: 'requestedAmount:desc', label: 'Highest Amount' },
            { value: 'requestedAmount:asc', label: 'Lowest Amount' },
          ]}
          pdfConfig={{
            endpoint: '/admin/deposits',
            queryParams,
            mode: 'admin',
            filenameBase: 'navrix-admin-deposits',
          }}
          onReset={() => {
            setSearch('');
            setStatusFilter('');
            setSort('createdAt:desc');
            setPage(1);
          }}
        />

        {deposits.length === 0 ? (
          <EmptyState
            title="No Matching Deposits"
            description="Deposit requests matching your current search or filter criteria will appear here."
          />
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden lg:block overflow-x-auto">
              <table className="w-full min-w-[820px] text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-700/60 text-xs uppercase opacity-65">
                    <th className="py-3 pr-4">Deposit ID</th>
                    <th className="py-3 pr-4">Customer</th>
                    <th className="py-3 pr-4">Amount</th>
                    <th className="py-3 pr-4">Network / Dest</th>
                    <th className="py-3 pr-4">Tx Hash</th>
                    <th className="py-3 pr-4">Chain Check</th>
                    <th className="py-3 pr-4">Submitted At</th>
                    <th className="py-3 pr-4">Status</th>
                    <th className="py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {deposits.map((d) => {
                    const hash = d.submission?.transactionHash;
                    const ts = d.submittedAt || d.createdAt;
                    return (
                      <tr
                        key={d.depositUid}
                        className="border-b border-slate-800/50 last:border-none"
                      >
                        <td className="py-3.5 pr-4 font-mono text-xs font-bold text-amber-400">
                          {d.depositUid}
                        </td>
                        <td className="py-3.5 pr-4 text-xs">
                          <div className="font-semibold">{d.user.name}</div>
                          <div className="font-mono opacity-65">{d.user.publicUid}</div>
                        </td>
                        <td className="py-3.5 pr-4 font-mono font-bold">
                          {formatUsdt(d.verifiedAmount || d.requestedAmount)} USDT
                        </td>
                        <td className="py-3.5 pr-4 text-xs">
                          <div className="font-semibold">{d.network || 'BEP-20'}</div>
                          <div className="opacity-65 font-mono text-[11px]">
                            {d.planCode === 'WALLET_ONLY' ? 'Wallet' : d.planCode || 'Default'}
                          </div>
                        </td>
                        <td className="py-3.5 pr-4 font-mono text-xs">
                          {hash ? (
                            <div className="flex items-center gap-1.5">
                              <span>{shortenHex(hash, 8, 6)}</span>
                              <CopyButton value={hash} label="Copy" />
                            </div>
                          ) : (
                            <span className="opacity-45">—</span>
                          )}
                        </td>
                        <td className="py-3.5 pr-4 text-xs">
                          {d.blockchainTx ? (
                            <span
                              className={
                                d.blockchainTx.isValid
                                  ? 'font-bold text-emerald-400'
                                  : 'font-bold text-rose-400'
                              }
                            >
                              {d.blockchainTx.isValid
                                ? `VALID (${d.blockchainTx.confirmationCount} conf)`
                                : 'FAILED'}
                            </span>
                          ) : (
                            <span className="opacity-50">Unchecked</span>
                          )}
                        </td>
                        <td className="py-3.5 pr-4 text-xs opacity-75">
                          {new Date(ts).toLocaleString()}
                        </td>
                        <td className="py-3.5 pr-4">
                          <StatusBadge status={d.status} />
                        </td>
                        <td className="py-3.5 text-right">
                          <Link href={`/admin/deposits/${d.depositUid}`}>
                            <Button variant="gold" size="sm">
                              Review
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
              {deposits.map((d) => {
                const hash = d.submission?.transactionHash;
                const ts = d.submittedAt || d.createdAt;
                return (
                  <div
                    key={d.depositUid}
                    className="rounded-xl border border-slate-700/60 bg-slate-900/50 p-3.5 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-bold text-amber-400">
                        {d.depositUid}
                      </span>
                      <StatusBadge status={d.status} />
                    </div>
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="font-mono text-base font-extrabold">
                        {formatUsdt(d.verifiedAmount || d.requestedAmount)} USDT
                      </span>
                      <span className="text-xs opacity-75">
                        {d.user.name} ({d.user.publicUid})
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] opacity-70">
                      <span>{d.network || 'BEP-20'}</span>
                      <span>{new Date(ts).toLocaleString()}</span>
                    </div>
                    {hash ? (
                      <div className="flex items-center justify-between gap-2 rounded-lg bg-slate-950/60 px-2.5 py-1.5 font-mono text-[11px]">
                        <span className="truncate">{shortenHex(hash, 10, 8)}</span>
                        <CopyButton value={hash} label="Copy" />
                      </div>
                    ) : null}
                    <Link href={`/admin/deposits/${d.depositUid}`} className="block pt-1">
                      <Button variant="gold" size="sm" className="w-full">
                        Inspect &amp; Verify Deposit
                      </Button>
                    </Link>
                  </div>
                );
              })}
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
              itemLabel="deposits"
            />
          </>
        )}
      </section>
    </div>
  );
}
