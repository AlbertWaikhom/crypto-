'use client';

import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import { ShieldCheck } from 'lucide-react';
import { EmptyState, formatUsdt } from '@navrix/ui';
import { adminApi } from '../../../lib/api';
import {
  buildQueryString,
  PaginationBar,
  TableToolbar,
  useDebouncedValue,
} from '../../../../components/TableControls';
import styles from './ledger.module.css';

interface LedgerRow {
  ledgerUid: string;
  transactionType: string;
  direction: 'CREDIT' | 'DEBIT';
  asset: string;
  amount: string;
  balanceBefore: string;
  balanceAfter: string;
  referenceType: string;
  referenceId: string;
  description: string;
  createdAt: string;
  user: { publicUid: string; name: string; email: string };
}

export default function AdminImmutableLedgerPage() {
  const [page, setPage] = React.useState(1);
  const [limit, setLimit] = React.useState(10);
  const [search, setSearch] = React.useState('');
  const [typeFilter, setTypeFilter] = React.useState('');
  const [sort, setSort] = React.useState('createdAt:desc');
  const debouncedSearch = useDebouncedValue(search, 300);

  const [sortBy, sortOrder] = sort.split(':');
  const queryParams = React.useMemo(
    () => ({
      paginated: 1,
      page,
      limit,
      q: debouncedSearch || undefined,
      type: typeFilter || undefined,
      sortBy,
      sortOrder,
    }),
    [page, limit, debouncedSearch, typeFilter, sortBy, sortOrder],
  );

  const { data, isFetching } = useQuery({
    queryKey: ['admin-ledger', queryParams],
    queryFn: () =>
      adminApi<{
        items: LedgerRow[];
        total: number;
        page: number;
        limit: number;
        pagination?: { totalRecords: number; totalPages: number };
      }>(`/admin/ledger${buildQueryString(queryParams)}`),
    placeholderData: (prev) => prev,
  });

  const items = data?.items ?? [];
  const total = data?.pagination?.totalRecords ?? data?.total ?? 0;
  const totalPages = data?.pagination?.totalPages ?? Math.max(1, Math.ceil(total / limit));

  return (
    <div>
      <div className={styles.toolbar}>
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold">Immutable Double-Entry Ledger</h1>
          <p className="mt-0.5 text-xs sm:text-sm opacity-70">
            Append-only financial records — entries are never deleted or mutated; corrections
            strictly use reversing entries
          </p>
        </div>

        <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/35 bg-emerald-500/10 px-3.5 py-1.5 text-xs font-bold text-emerald-300">
          <ShieldCheck className="h-4 w-4" />
          {total.toLocaleString()} Immutable Entries
        </span>
      </div>

      <section className={styles.panel}>
        <TableToolbar
          searchValue={search}
          onSearchChange={(val) => {
            setSearch(val);
            setPage(1);
          }}
          searchPlaceholder="Search Ledger ID, Customer UID/Name, Reference..."
          statusValue={typeFilter}
          onStatusChange={(val) => {
            setTypeFilter(val);
            setPage(1);
          }}
          statusOptions={[
            { value: '', label: 'All Entry Types' },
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
            endpoint: '/admin/ledger',
            queryParams,
            mode: 'admin',
            filenameBase: 'navrix-admin-ledger',
          }}
          onReset={() => {
            setSearch('');
            setTypeFilter('');
            setSort('createdAt:desc');
            setPage(1);
          }}
        />

        {items.length === 0 ? (
          <EmptyState
            title="Ledger Is Empty"
            description="Approved deposits, interest credits, and settled withdrawals matching your filter will appear here."
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-700/60 text-xs uppercase opacity-65">
                    <th className="py-3 pr-4">Ledger ID</th>
                    <th className="py-3 pr-4">Account</th>
                    <th className="py-3 pr-4">Type</th>
                    <th className="py-3 pr-4">Amount</th>
                    <th className="py-3 pr-4">Balance Before</th>
                    <th className="py-3 pr-4">Balance After</th>
                    <th className="py-3 pr-4">Reference</th>
                    <th className="py-3">Timestamp</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((entry) => {
                    const isCredit = entry.direction === 'CREDIT';
                    return (
                      <tr
                        key={entry.ledgerUid}
                        className="border-b border-slate-800/50 last:border-none"
                      >
                        <td className="py-3.5 pr-4 font-mono text-xs font-bold text-amber-400">
                          {entry.ledgerUid}
                        </td>
                        <td className="py-3.5 pr-4 text-xs">
                          <div className="font-semibold">{entry.user.name}</div>
                          <div className="font-mono opacity-65">{entry.user.publicUid}</div>
                        </td>
                        <td className="py-3.5 pr-4 font-mono text-xs font-bold">
                          {entry.transactionType}
                        </td>
                        <td
                          className={`py-3.5 pr-4 font-mono text-xs font-extrabold ${
                            isCredit ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          {isCredit ? '+' : '-'}
                          {formatUsdt(entry.amount)} {entry.asset}
                        </td>
                        <td className="py-3.5 pr-4 font-mono text-xs opacity-75">
                          {formatUsdt(entry.balanceBefore)}
                        </td>
                        <td className="py-3.5 pr-4 font-mono text-xs font-semibold">
                          {formatUsdt(entry.balanceAfter)}
                        </td>
                        <td className="py-3.5 pr-4 text-xs">
                          <div className="font-mono font-semibold">{entry.referenceId}</div>
                          <div className="max-w-[240px] truncate opacity-65">
                            {entry.description}
                          </div>
                        </td>
                        <td className="py-3.5 text-xs opacity-70 whitespace-nowrap">
                          {new Date(entry.createdAt).toLocaleString()}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <PaginationBar
              page={page}
              totalPages={totalPages}
              totalRecords={data?.pagination?.totalRecords ?? data?.total ?? entries.length}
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
