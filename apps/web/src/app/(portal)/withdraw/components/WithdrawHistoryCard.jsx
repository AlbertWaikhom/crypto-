'use client';

import * as React from 'react';
import { Download, Eye, FileSpreadsheet, RotateCcw, Search } from 'lucide-react';
import { EmptyState, formatUsdt, WithdrawalStatusBadge } from '@navrix/ui';
import {
  buildQueryString,
  PaginationBar,
  PdfExportButton,
} from '../../../../components/TableControls';
import { useUiStore } from '../../../../store/ui-store';
import { getStandardTagClient } from '../../../../components/PayoutNetworkControls';

function formatSourceLabel(bucket) {
  const b = String(bucket || 'AUTO').toUpperCase();
  if (b === 'PROFIT') return 'Earnings';
  if (b === 'PRINCIPAL') return 'Principal';
  return 'All Available';
}

async function downloadCsvWithAuth(queryParams) {
  let token = useUiStore.getState().accessToken;
  const query = buildQueryString({
    ...(queryParams || {}),
    export: 'csv',
    scope: 'all',
    paginated: '1',
  });
  const url = `/api/v1/withdrawals${query}`;
  const run = (tok) =>
    fetch(url, {
      method: 'GET',
      credentials: 'include',
      headers: tok ? { Authorization: `Bearer ${tok}` } : {},
    });

  let res = await run(token);
  if (res.status === 401) {
    try {
      const ref = await fetch('/api/v1/auth/refresh', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      if (ref.ok) {
        const json = await ref.json();
        if (json?.success && json?.data?.accessToken) {
          useUiStore.getState().setSession(json.data.accessToken, json.data.user);
          token = json.data.accessToken;
          res = await run(token);
        }
      }
    } catch {
      // ignore refresh error
    }
  }
  if (!res.ok) {
    throw new Error(`CSV download failed (${res.status}).`);
  }
  const blob = await res.blob();
  const objUrl = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objUrl;
  a.download = `navrix-withdrawals-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.URL.revokeObjectURL(objUrl);
}

export function WithdrawHistoryCard({
  summary,
  withdrawals,
  pagination,
  loading,
  filters,
  queryParams,
  onUpdateFilter,
  onResetFilters,
  onSelectWithdrawal,
}) {
  const balanceHidden = useUiStore((s) => s.balanceHidden);
  const [csvBusy, setCsvBusy] = React.useState(false);
  const [csvErr, setCsvErr] = React.useState('');

  const totalWithdrawn = Number(summary?.totalWithdrawn ?? 0);

  const handleExportCsv = async () => {
    setCsvErr('');
    setCsvBusy(true);
    try {
      await downloadCsvWithAuth(queryParams);
    } catch (err) {
      setCsvErr(err instanceof Error ? err.message : 'Failed to export CSV.');
    } finally {
      setCsvBusy(false);
    }
  };

  return (
    <section className="flex flex-col justify-between rounded-2xl border border-white/[0.07] bg-[#0e1118] p-5 sm:p-6 min-w-0">
      <div>
        {/* Title & Lifetime Total */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-slate-100">Withdrawal History</h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Click any withdrawal row to view fees, timeline milestones, and blockchain receipt.
            </p>
          </div>
          <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] px-3 py-1.5 text-right tabular-nums">
            <div className="text-[10px] uppercase tracking-wider text-slate-400">
              Total Withdrawn
            </div>
            <div className="font-mono text-xs sm:text-sm font-bold text-emerald-400">
              {balanceHidden ? '••••••' : `${formatUsdt(totalWithdrawn)} USDT`}
            </div>
          </div>
        </div>

        {/* Filter Controls */}
        <div className="mt-4 space-y-2.5">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative flex-1 min-w-0">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
              <input
                type="text"
                value={filters.search}
                onChange={(e) => onUpdateFilter('search', e.target.value)}
                placeholder="Search WDR-ID, Tx hash, or wallet..."
                aria-label="Search withdrawals"
                className="w-full rounded-xl border border-white/[0.08] bg-[#07080b] py-2 pl-8 pr-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-amber-400/75 focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={filters.status}
                onChange={(e) => onUpdateFilter('status', e.target.value)}
                aria-label="Filter by status"
                className="rounded-xl border border-white/[0.08] bg-[#07080b] px-2.5 py-2 text-xs text-slate-200 focus:border-amber-400/75 focus:outline-none"
              >
                <option value="">All Statuses</option>
                <option value="PENDING_REVIEW">Pending Review</option>
                <option value="APPROVED">Approved · Queued</option>
                <option value="PROCESSING">Processing</option>
                <option value="COMPLETED">Completed</option>
                <option value="REJECTED">Rejected</option>
                <option value="FAILED">Failed</option>
              </select>

              <select
                value={filters.sourceBucket}
                onChange={(e) => onUpdateFilter('sourceBucket', e.target.value)}
                aria-label="Filter by source"
                className="rounded-xl border border-white/[0.08] bg-[#07080b] px-2.5 py-2 text-xs text-slate-200 focus:border-amber-400/75 focus:outline-none"
              >
                <option value="">All Sources</option>
                <option value="PROFIT">Earnings</option>
                <option value="PRINCIPAL">Principal</option>
                <option value="AUTO">All Available</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="date"
                value={filters.dateFrom}
                onChange={(e) => onUpdateFilter('dateFrom', e.target.value)}
                aria-label="From date"
                className="rounded-xl border border-white/[0.08] bg-[#07080b] px-2.5 py-1.5 text-[11px] text-slate-200 focus:border-amber-400/75 focus:outline-none"
              />
              <span className="text-[11px] text-slate-500">to</span>
              <input
                type="date"
                value={filters.dateTo}
                onChange={(e) => onUpdateFilter('dateTo', e.target.value)}
                aria-label="To date"
                className="rounded-xl border border-white/[0.08] bg-[#07080b] px-2.5 py-1.5 text-[11px] text-slate-200 focus:border-amber-400/75 focus:outline-none"
              />

              <select
                value={filters.sort}
                onChange={(e) => onUpdateFilter('sort', e.target.value)}
                aria-label="Sort order"
                className="rounded-xl border border-white/[0.08] bg-[#07080b] px-2.5 py-1.5 text-[11px] text-slate-200 focus:border-amber-400/75 focus:outline-none"
              >
                <option value="createdAt:desc">Newest First</option>
                <option value="createdAt:asc">Oldest First</option>
                <option value="amount:desc">Highest Amount</option>
                <option value="amount:asc">Lowest Amount</option>
              </select>

              <button
                type="button"
                onClick={onResetFilters}
                className="inline-flex items-center gap-1 rounded-xl border border-white/[0.08] bg-white/[0.03] px-2.5 py-1.5 text-[11px] font-medium text-slate-300 hover:border-white/20 hover:text-slate-100"
              >
                <RotateCcw className="h-3 w-3" />
                <span>Reset</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={csvBusy}
                onClick={handleExportCsv}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.1] bg-white/[0.03] px-3 py-1.5 text-xs font-semibold text-slate-200 hover:border-amber-400/40 hover:text-amber-300 disabled:opacity-50"
              >
                {csvBusy ? (
                  <Download className="h-3.5 w-3.5 animate-pulse" />
                ) : (
                  <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-400" />
                )}
                <span>{csvBusy ? 'Exporting...' : 'Export CSV'}</span>
              </button>

              <PdfExportButton
                endpoint="/withdrawals"
                queryParams={queryParams}
                mode="portal"
                filenameBase="navrix-withdrawals"
                label="Download PDF"
              />
            </div>
          </div>

          {csvErr ? <div className="text-xs text-rose-400">{csvErr}</div> : null}
        </div>

        {/* Table & Responsive Cards */}
        <div className="mt-4">
          {withdrawals.length === 0 ? (
            <EmptyState
              title="No Withdrawals Match Filter"
              description="Submitted withdrawal requests and completed payouts will appear here."
            />
          ) : (
            <>
              {/* Desktop Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left text-[11px]">
                  <thead>
                    <tr className="border-b border-white/[0.08] text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      <th className="py-2 pr-2">Withdrawal ID</th>
                      <th className="py-2 pr-2 text-right">Amount</th>
                      <th className="py-2 pr-2">Source</th>
                      <th className="py-2 pr-2">Net</th>
                      <th className="py-2 pr-2 text-right">Fee</th>
                      <th className="py-2 pr-2 text-right">Receive</th>
                      <th className="py-2 pr-2">Date</th>
                      <th className="py-2 pr-2">Status</th>
                      <th className="py-2 text-right">Details</th>
                    </tr>
                  </thead>
                  <tbody>
                    {withdrawals.map((w) => (
                      <tr
                        key={w.withdrawalUid}
                        onClick={() => onSelectWithdrawal(w)}
                        className="cursor-pointer border-b border-white/[0.05] last:border-none transition-colors hover:bg-white/[0.025]"
                      >
                        <td className="py-2.5 pr-2 font-mono font-bold text-amber-300 whitespace-nowrap">
                          {w.withdrawalUid}
                        </td>
                        <td className="py-2.5 pr-2 text-right font-mono font-semibold text-slate-100 whitespace-nowrap tabular-nums">
                          {balanceHidden ? '••••' : formatUsdt(w.amount)}
                        </td>
                        <td className="py-2.5 pr-2 text-slate-300 whitespace-nowrap">
                          {formatSourceLabel(w.sourceBucket)}
                        </td>
                        <td className="py-2.5 pr-2 text-slate-400 whitespace-nowrap">
                          {getStandardTagClient(w.network)}
                        </td>
                        <td className="py-2.5 pr-2 text-right font-mono text-slate-400 whitespace-nowrap tabular-nums">
                          {formatUsdt(w.feeAmount || 0)}
                        </td>
                        <td className="py-2.5 pr-2 text-right font-mono font-semibold text-emerald-400 whitespace-nowrap tabular-nums">
                          {balanceHidden ? '••••' : formatUsdt(w.netAmount || w.amount)}
                        </td>
                        <td
                          className="py-2.5 pr-2 text-slate-400 whitespace-nowrap"
                          title={new Date(w.createdAt).toLocaleString()}
                        >
                          {new Date(w.createdAt).toLocaleDateString(undefined, {
                            month: 'short',
                            day: 'numeric',
                          })}
                        </td>
                        <td className="py-2.5 pr-2">
                          <WithdrawalStatusBadge status={w.status} />
                        </td>
                        <td className="py-2.5 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectWithdrawal(w);
                            }}
                            aria-label={`View details for ${w.withdrawalUid}`}
                            className="inline-flex items-center gap-1 rounded-lg border border-white/[0.08] bg-white/[0.03] px-2 py-1 text-[11px] font-medium text-slate-200 hover:border-amber-400/40 hover:text-amber-300"
                          >
                            <Eye className="h-3 w-3" />
                            <span>View</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile Stacked Cards */}
              <div className="space-y-2.5 md:hidden">
                {withdrawals.map((w) => (
                  <button
                    key={w.withdrawalUid}
                    type="button"
                    onClick={() => onSelectWithdrawal(w)}
                    className="w-full rounded-xl border border-white/[0.07] bg-[#07080b] p-3.5 text-left transition-colors hover:border-amber-400/35"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-bold text-amber-300">
                        {w.withdrawalUid}
                      </span>
                      <WithdrawalStatusBadge status={w.status} />
                    </div>
                    <div className="mt-2 flex items-baseline justify-between gap-2">
                      <span className="font-mono text-sm font-extrabold text-slate-100 tabular-nums">
                        {balanceHidden ? '••••' : `${formatUsdt(w.amount)} USDT`}
                      </span>
                      <span className="font-mono text-[11px] font-semibold text-emerald-400 tabular-nums">
                        Net:{' '}
                        {balanceHidden ? '••••' : `${formatUsdt(w.netAmount || w.amount)} USDT`}
                      </span>
                    </div>
                    <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-400">
                      <span>
                        {formatSourceLabel(w.sourceBucket)} · {getStandardTagClient(w.network)} ·
                        Fee {formatUsdt(w.feeAmount || 0)}
                      </span>
                      <span>{new Date(w.createdAt).toLocaleDateString()}</span>
                    </div>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Pagination Bar */}
      {pagination.totalRecords > 0 ? (
        <div className="mt-4 pt-2 border-t border-white/[0.06]">
          <PaginationBar
            page={pagination.page}
            totalPages={pagination.totalPages}
            totalRecords={pagination.totalRecords}
            limit={filters.limit}
            pageSizeOptions={[5, 10, 25, 50]}
            onPageChange={(nextPage) => onUpdateFilter('page', nextPage)}
            onLimitChange={(nextLimit) => onUpdateFilter('limit', nextLimit)}
            loading={loading}
            itemLabel="withdrawals"
          />
        </div>
      ) : null}
    </section>
  );
}
