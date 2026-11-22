'use client';
import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import { EmptyState, formatUsdt } from '@navrix/ui';
import { apiRequest } from '../../../lib/api';
import {
  buildQueryString,
  PaginationBar,
  TableToolbar,
  useDebouncedValue,
} from '../../../components/TableControls';
import styles from './interest-history.module.css';

export default function InterestHistoryPage() {
  const [page, setPage] = React.useState(1);
  const [limit, setLimit] = React.useState(10);
  const [search, setSearch] = React.useState('');
  const [sort, setSort] = React.useState('creditedAt:desc');
  const debouncedSearch = useDebouncedValue(search, 300);

  const [sortBy, sortOrder] = sort.split(':');
  const queryParams = React.useMemo(
    () => ({
      paginated: 1,
      page,
      limit,
      q: debouncedSearch || undefined,
      sortBy,
      sortOrder,
    }),
    [page, limit, debouncedSearch, sortBy, sortOrder],
  );

  const { data, isFetching } = useQuery({
    queryKey: ['my-interest-history', queryParams],
    queryFn: () => apiRequest(`/investments/interest-history${buildQueryString(queryParams)}`),
    placeholderData: (prev) => prev,
  });

  const records = Array.isArray(data) ? data : data?.items || [];
  const pagination = data?.pagination || {
    page,
    limit,
    totalRecords: records.length,
    totalPages: 1,
  };

  return (
    <div>
      <div className="mb-4 sm:mb-6">
        <h1 className="text-xl sm:text-2xl font-extrabold">Interest &amp; Yield History</h1>
        <p className="mt-0.5 text-xs sm:text-sm opacity-70">
          Every yield credit generates a dedicated ledger entry and is protected against duplicate
          period payouts.
        </p>
      </div>

      <section className={styles.panel}>
        <TableToolbar
          searchValue={search}
          onSearchChange={(val) => {
            setSearch(val);
            setPage(1);
          }}
          searchPlaceholder="Search INT-ID, INV-ID, or period key..."
          sortValue={sort}
          onSortChange={(val) => {
            setSort(val);
            setPage(1);
          }}
          sortOptions={[
            { value: 'creditedAt:desc', label: 'Newest Credited' },
            { value: 'creditedAt:asc', label: 'Oldest Credited' },
            { value: 'amount:desc', label: 'Highest Yield' },
            { value: 'amount:asc', label: 'Lowest Yield' },
          ]}
          pdfConfig={{
            endpoint: '/investments/interest-history',
            queryParams,
            mode: 'portal',
            filenameBase: 'navrix-yield-history',
          }}
          onReset={() => {
            setSearch('');
            setSort('creditedAt:desc');
            setPage(1);
          }}
        />

        {records.length === 0 ? (
          <EmptyState
            title="No Interest Records Found"
            description="Yield distributions matching your current filters will appear here."
          />
        ) : (
          <>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full min-w-[660px] text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-700/60 text-xs uppercase opacity-65">
                    <th className="py-3 pr-4">Interest ID</th>
                    <th className="py-3 pr-4">Investment</th>
                    <th className="py-3 pr-4">Period</th>
                    <th className="py-3 pr-4">Principal Snapshot</th>
                    <th className="py-3 pr-4">Model / Rate</th>
                    <th className="py-3 pr-4">Credited</th>
                    <th className="py-3 text-right">Date</th>
                  </tr>
                </thead>
                <tbody>
                  {records.map((r) => (
                    <tr
                      key={r.interestUid}
                      className="border-b border-slate-800/50 last:border-none"
                    >
                      <td className="py-3.5 pr-4 font-mono text-xs font-semibold text-amber-400">
                        {r.interestUid}
                      </td>
                      <td className="py-3.5 pr-4 font-mono text-xs">
                        {r.investment?.investmentUid || '—'}
                      </td>
                      <td className="py-3.5 pr-4 font-mono text-xs">{r.periodKey}</td>
                      <td className="py-3.5 pr-4 font-mono text-xs">
                        {formatUsdt(r.principalSnapshot)} USDT
                      </td>
                      <td className="py-3.5 pr-4 text-xs">
                        {r.calculationModel} ({formatUsdt(r.rateApplied)}%)
                      </td>
                      <td className="py-3.5 pr-4 font-mono font-bold text-emerald-400">
                        +{formatUsdt(r.amount)} USDT
                      </td>
                      <td className="py-3.5 text-right text-xs opacity-75">
                        {new Date(r.creditedAt).toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="md:hidden space-y-2.5">
              {records.map((r) => (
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
                  <div className="flex items-center justify-between text-xs opacity-80">
                    <span className="font-mono">{r.investment?.investmentUid || '—'}</span>
                    <span>
                      {r.calculationModel} · {formatUsdt(r.rateApplied)}%
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[11px] opacity-60">
                    <span>Period: {r.periodKey}</span>
                    <span>{new Date(r.creditedAt).toLocaleDateString()}</span>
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
              itemLabel="yield credits"
            />
          </>
        )}
      </section>
    </div>
  );
}
