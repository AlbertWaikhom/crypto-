'use client';
import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import { EmptyState, formatUsdt, StatusBadge } from '@navrix/ui';
import { apiRequest } from '../../../lib/api';
import {
  buildQueryString,
  PaginationBar,
  TableToolbar,
  useDebouncedValue,
} from '../../../components/TableControls';
import styles from './transactions.module.css';

export default function TransactionsPage() {
  const [page, setPage] = React.useState(1);
  const [limit, setLimit] = React.useState(10);
  const [search, setSearch] = React.useState('');
  const [filterType, setFilterType] = React.useState('');
  const [sort, setSort] = React.useState('createdAt:desc');
  const debouncedSearch = useDebouncedValue(search, 300);

  const [sortBy, sortOrder] = sort.split(':');
  const queryParams = React.useMemo(
    () => ({
      paginated: 1,
      page,
      limit,
      q: debouncedSearch || undefined,
      type: filterType || undefined,
      sortBy,
      sortOrder,
    }),
    [page, limit, debouncedSearch, filterType, sortBy, sortOrder],
  );

  const { data, isFetching } = useQuery({
    queryKey: ['wallet-ledger', queryParams],
    queryFn: () => apiRequest(`/wallet/ledger${buildQueryString(queryParams)}`),
    placeholderData: (prev) => prev,
  });

  const entries = data?.items ?? [];
  const pagination = data?.pagination || {
    page: data?.page || page,
    limit: data?.limit || limit,
    totalRecords: data?.total ?? entries.length,
    totalPages: Math.max(1, Math.ceil((data?.total ?? entries.length) / limit)),
  };

  return (
    <div>
      <div className="mb-4 sm:mb-6">
        <h1 className="text-xl sm:text-2xl font-extrabold">Immutable Ledger History</h1>
        <p className="mt-0.5 text-xs sm:text-sm opacity-70">
          Append-only double-entry audit trail recording balance before and balance after every
          mutation
        </p>
      </div>

      <section className={styles.panel}>
        <TableToolbar
          searchValue={search}
          onSearchChange={(val) => {
            setSearch(val);
            setPage(1);
          }}
          searchPlaceholder="Search Ledger ID, Reference ID, or asset..."
          statusValue={filterType}
          onStatusChange={(val) => {
            setFilterType(val);
            setPage(1);
          }}
          statusOptions={[
            { value: '', label: 'All Ledger Types' },
            { value: 'DEPOSIT', label: 'DEPOSIT' },
            { value: 'VAULT_ALLOCATION', label: 'VAULT_ALLOCATION' },
            { value: 'INTEREST', label: 'INTEREST' },
            { value: 'PRINCIPAL_RELEASE', label: 'PRINCIPAL_RELEASE' },
            { value: 'WITHDRAWAL', label: 'WITHDRAWAL' },
            { value: 'REFERRAL_COMMISSION', label: 'REFERRAL_COMMISSION' },
            { value: 'ADJUSTMENT', label: 'ADJUSTMENT' },
            { value: 'REFUND', label: 'REFUND' },
          ]}
          sortValue={sort}
          onSortChange={(val) => {
            setSort(val);
            setPage(1);
          }}
          sortOptions={[
            { value: 'createdAt:desc', label: 'Newest First' },
            { value: 'createdAt:asc', label: 'Oldest First' },
            { value: 'amount:desc', label: 'Largest Amount' },
            { value: 'amount:asc', label: 'Smallest Amount' },
          ]}
          pdfConfig={{
            endpoint: '/wallet/ledger',
            queryParams,
            mode: 'portal',
            filenameBase: 'navrix-ledger-history',
          }}
          onReset={() => {
            setSearch('');
            setFilterType('');
            setSort('createdAt:desc');
            setPage(1);
          }}
        />

        {entries.length === 0 ? (
          <EmptyState
            title="No Ledger Entries Found"
            description="Your immutable ledger entries matching the current search or filter criteria will appear here."
          />
        ) : (
          <>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full min-w-[680px] text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-700/60 text-xs uppercase opacity-65">
                    <th className="py-3 pr-4">Ledger ID</th>
                    <th className="py-3 pr-4">Type</th>
                    <th className="py-3 pr-4">Amount</th>
                    <th className="py-3 pr-4">Balance Before</th>
                    <th className="py-3 pr-4">Balance After</th>
                    <th className="py-3 pr-4">Reference</th>
                    <th className="py-3 text-right">Date</th>
                  </tr>
                </thead>
                <tbody>
                  {entries.map((e) => (
                    <tr key={e.ledgerUid} className="border-b border-slate-800/50 last:border-none">
                      <td className="py-3.5 pr-4 font-mono text-xs text-amber-400">
                        {e.ledgerUid}
                      </td>
                      <td className="py-3.5 pr-4">
                        <StatusBadge status={e.transactionType} />
                      </td>
                      <td
                        className={`py-3.5 pr-4 font-mono font-bold ${
                          e.direction === 'CREDIT' ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {e.direction === 'CREDIT' ? '+' : '-'}
                        {formatUsdt(e.amount)} {e.asset}
                      </td>
                      <td className="py-3.5 pr-4 font-mono text-xs opacity-75">
                        {formatUsdt(e.balanceBefore)} {e.asset}
                      </td>
                      <td className="py-3.5 pr-4 font-mono text-xs font-semibold">
                        {formatUsdt(e.balanceAfter)} {e.asset}
                      </td>
                      <td className="py-3.5 pr-4 font-mono text-xs">{e.referenceId}</td>
                      <td className="py-3.5 text-right text-xs opacity-70">
                        {new Date(e.createdAt).toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="md:hidden space-y-2.5">
              {entries.map((e) => (
                <div
                  key={e.ledgerUid}
                  className="rounded-xl border border-slate-700/60 bg-slate-900/50 p-3.5 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-bold text-amber-400">
                      {e.ledgerUid}
                    </span>
                    <StatusBadge status={e.transactionType} />
                  </div>
                  <div className="flex items-baseline justify-between gap-2">
                    <span
                      className={`font-mono text-sm font-extrabold ${
                        e.direction === 'CREDIT' ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {e.direction === 'CREDIT' ? '+' : '-'}
                      {formatUsdt(e.amount)} {e.asset}
                    </span>
                    <span className="font-mono text-[11px] opacity-75">
                      Bal: {formatUsdt(e.balanceAfter)} {e.asset}
                    </span>
                  </div>
                  <div className="font-mono text-[11px] opacity-65 truncate">
                    Ref: {e.referenceId}
                  </div>
                  <div className="text-[11px] opacity-60">
                    {new Date(e.createdAt).toLocaleString()}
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
              itemLabel="ledger entries"
            />
          </>
        )}
      </section>
    </div>
  );
}
