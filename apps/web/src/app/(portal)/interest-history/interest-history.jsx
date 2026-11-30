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

function formatEntryTypeLabel(record) {
  const t = String(record.entryType || '').toUpperCase();
  if (t === 'HISTORICAL_RECONCILIATION') return 'Historical Yield Reconciliation';
  if (t === 'ADMIN_ADJUSTMENT') return 'Manual Yield Credit';
  if (t === 'FINAL_RECONCILIATION') return 'Final Reconciliation';
  if (t === 'NEGATIVE_ADJUSTMENT' || Number(record.amount) < 0) return 'Scheduled Adjustment';
  if (record.isAutomated === false) return 'Manual Yield Credit';
  return 'Daily Yield Credit';
}

function formatIstTimestamp(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return `${d.toLocaleString('en-US', {
    timeZone: 'Asia/Kolkata',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  })} IST`;
}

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
        <h1 className="text-xl sm:text-2xl font-extrabold">Yield History</h1>
        <p className="mt-0.5 text-xs sm:text-sm opacity-70">
          Permanent transaction ledger of scheduled daily yield allocations, negative adjustments,
          and final maturity reconciliations. Yield credits for Monday–Friday plans exclude
          Saturdays and Sundays.
        </p>
      </div>

      <section className={styles.panel}>
        <TableToolbar
          searchValue={search}
          onSearchChange={(val) => {
            setSearch(val);
            setPage(1);
          }}
          searchPlaceholder="Search INT-ID, INV-ID, or DAY-001..."
          sortValue={sort}
          onSortChange={(val) => {
            setSort(val);
            setPage(1);
          }}
          sortOptions={[
            { value: 'creditedAt:desc', label: 'Newest First' },
            { value: 'creditedAt:asc', label: 'Oldest First' },
            { value: 'amount:desc', label: 'Highest Allocation' },
            { value: 'amount:asc', label: 'Lowest / Adjustments' },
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
            title="No Yield Records Found"
            description="Automated daily yield distributions and adjustments will appear here."
          />
        ) : (
          <>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full min-w-[680px] text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-700/60 text-xs uppercase opacity-65">
                    <th className="py-3 pr-4">Record ID</th>
                    <th className="py-3 pr-4">Investment</th>
                    <th className="py-3 pr-4">Period</th>
                    <th className="py-3 pr-4">Type</th>
                    <th className="py-3 pr-4">Capital Snapshot</th>
                    <th className="py-3 pr-4">Daily Rate</th>
                    <th className="py-3 pr-4">Settled Amount</th>
                    <th className="py-3 text-right">Date</th>
                  </tr>
                </thead>
                <tbody>
                  {records.map((r) => {
                    const amtNum = Number(r.amount || 0);
                    const isNeg = amtNum < 0;
                    return (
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
                        <td className="py-3.5 pr-4 text-xs">
                          <span
                            className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              isNeg
                                ? 'bg-rose-500/15 text-rose-300'
                                : 'bg-emerald-500/15 text-emerald-300'
                            }`}
                          >
                            {formatEntryTypeLabel(r)}
                          </span>
                        </td>
                        <td className="py-3.5 pr-4 font-mono text-xs">
                          {formatUsdt(r.principalSnapshot)} USDT
                        </td>
                        <td
                          className={`py-3.5 pr-4 font-mono text-xs ${
                            Number(r.rateApplied) < 0 ? 'text-rose-400' : 'text-slate-200'
                          }`}
                        >
                          {Number(r.rateApplied) >= 0 ? '+' : ''}
                          {Number(r.rateApplied).toFixed(2)}%
                        </td>
                        <td
                          className={`py-3.5 pr-4 font-mono font-bold ${
                            isNeg ? 'text-rose-400' : 'text-emerald-400'
                          }`}
                        >
                          {isNeg ? '' : '+'}
                          {formatUsdt(r.amount)} USDT
                        </td>
                        <td className="py-3.5 text-right text-xs opacity-75">
                          {formatIstTimestamp(r.creditedAt)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="md:hidden space-y-2.5">
              {records.map((r) => {
                const amtNum = Number(r.amount || 0);
                const isNeg = amtNum < 0;
                return (
                  <div
                    key={r.interestUid}
                    className="rounded-xl border border-slate-700/60 bg-slate-900/50 p-3.5 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-bold text-amber-400">
                        {r.interestUid}
                      </span>
                      <span
                        className={`font-mono text-xs font-bold ${
                          isNeg ? 'text-rose-400' : 'text-emerald-400'
                        }`}
                      >
                        {isNeg ? '' : '+'}
                        {formatUsdt(r.amount)} USDT
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-xs opacity-80">
                      <span className="font-mono">{r.investment?.investmentUid || '—'}</span>
                      <span>
                        {formatEntryTypeLabel(r)} · {Number(r.rateApplied) >= 0 ? '+' : ''}
                        {Number(r.rateApplied).toFixed(2)}%
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] opacity-60">
                      <span>Period: {r.periodKey}</span>
                      <span>{new Date(r.creditedAt).toLocaleDateString()}</span>
                    </div>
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
              itemLabel="yield records"
            />
          </>
        )}
      </section>
    </div>
  );
}
