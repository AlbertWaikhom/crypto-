'use client';

import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Eye, Gavel, X } from 'lucide-react';
import { TERMINATION_REASON_LABELS } from '@navrix/types';
import { Button, EmptyState, formatUsdt, StatusBadge } from '@navrix/ui';
import { adminApi } from '../../../lib/api';
import {
  buildQueryString,
  PaginationBar,
  TableToolbar,
  useDebouncedValue,
} from '../../../../components/TableControls';

interface TerminationRow {
  id: string;
  terminationUid: string;
  targetUserUid: string;
  targetNameSnapshot: string;
  targetEmailSnapshot: string;
  adminUserUid: string;
  reasonCategory: string;
  reasonCategoryLabel: string;
  reasonDescription: string;
  previousStatus: string;
  resultingStatus: string;
  settlementStatus: string;
  terminatedAt: string;
  closureCompletedAt: string | null;
  financialSnapshot?: {
    availableWalletBalance?: string;
    lockedInvestmentCapital?: string;
    pendingWithdrawals?: string;
    activeInvestmentCount?: number;
  } | null;
}

export default function AdminTerminationsPage() {
  const [page, setPage] = React.useState(1);
  const [limit, setLimit] = React.useState(10);
  const [search, setSearch] = React.useState('');
  const [settlementFilter, setSettlementFilter] = React.useState('');
  const [reasonFilter, setReasonFilter] = React.useState('');
  const [sort, setSort] = React.useState('terminatedAt:desc');
  const [selectedRow, setSelectedRow] = React.useState<TerminationRow | null>(null);
  const debouncedSearch = useDebouncedValue(search, 300);

  const [sortBy, sortOrder] = sort.split(':');
  const queryParams = React.useMemo(
    () => ({
      paginated: 1,
      page,
      limit,
      q: debouncedSearch || undefined,
      status: settlementFilter || undefined,
      reasonCategory: reasonFilter || undefined,
      sortBy,
      sortOrder,
    }),
    [page, limit, debouncedSearch, settlementFilter, reasonFilter, sortBy, sortOrder],
  );

  const { data, isFetching } = useQuery({
    queryKey: ['admin-terminations', queryParams],
    queryFn: () =>
      adminApi<{
        items: TerminationRow[];
        total: number;
        pagination: { page: number; limit: number; totalRecords: number; totalPages: number };
      }>(`/admin/terminations${buildQueryString(queryParams)}`),
    placeholderData: (prev) => prev,
  });

  const items = data?.items || [];
  const pagination = data?.pagination || {
    page,
    limit,
    totalRecords: data?.total ?? items.length,
    totalPages: 1,
  };

  return (
    <div>
      <div className="mb-4 sm:mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold flex items-center gap-2">
            <Gavel className="h-5 w-5 text-rose-400 shrink-0" />
            <span>Administrative Account Termination History</span>
          </h1>
          <p className="mt-0.5 text-xs sm:text-sm opacity-70">
            Append-only enforcement audit log documenting reasons, acting administrators, and
            financial settlement posture
          </p>
        </div>
        <span className="rounded-full border border-rose-500/35 bg-rose-500/10 px-3 py-1 font-mono text-xs font-bold text-rose-300">
          {pagination.totalRecords.toLocaleString()} Termination Records
        </span>
      </div>

      <section className="rounded-2xl border border-slate-800 bg-[#0c1322]/90 p-4 sm:p-5">
        <TableToolbar
          searchValue={search}
          onSearchChange={(val) => {
            setSearch(val);
            setPage(1);
          }}
          searchPlaceholder="Search TRM-ID, User UID, Admin UID, or Reason..."
          statusValue={settlementFilter}
          onStatusChange={(val) => {
            setSettlementFilter(val);
            setPage(1);
          }}
          statusOptions={[
            { value: '', label: 'All Settlement Statuses' },
            { value: 'AWAITING_SETTLEMENT', label: 'AWAITING_SETTLEMENT' },
            { value: 'SETTLED_AND_CLOSED', label: 'SETTLED_AND_CLOSED' },
          ]}
          extraFilters={
            <select
              value={reasonFilter}
              onChange={(e) => {
                setReasonFilter(e.target.value);
                setPage(1);
              }}
              aria-label="Filter by termination reason category"
              className="rounded-[10px] border border-white/12 bg-[#060a12]/90 px-3 py-2 text-[13px] text-slate-200 outline-none"
            >
              <option value="">All Reason Categories</option>
              {Object.entries(TERMINATION_REASON_LABELS).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          }
          sortValue={sort}
          onSortChange={(val) => {
            setSort(val);
            setPage(1);
          }}
          sortOptions={[
            { value: 'terminatedAt:desc', label: 'Newest First' },
            { value: 'terminatedAt:asc', label: 'Oldest First' },
          ]}
          pdfConfig={{
            endpoint: '/admin/terminations',
            queryParams,
            mode: 'admin',
            filenameBase: 'navrix-admin-terminations',
          }}
          onReset={() => {
            setSearch('');
            setSettlementFilter('');
            setReasonFilter('');
            setSort('terminatedAt:desc');
            setPage(1);
          }}
        />

        {items.length === 0 ? (
          <EmptyState
            title="No Administrative Terminations Recorded"
            description="Direct administrative account terminations and documented enforcement reasons will appear here."
          />
        ) : (
          <>
            <div className="hidden lg:block overflow-x-auto">
              <table className="w-full min-w-[920px] text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-700/60 text-xs uppercase opacity-65">
                    <th className="py-3 pr-4">Termination Ref</th>
                    <th className="py-3 pr-4">Target User</th>
                    <th className="py-3 pr-4">Admin ID</th>
                    <th className="py-3 pr-4">Reason Category</th>
                    <th className="py-3 pr-4">Explanation</th>
                    <th className="py-3 pr-4">Status Transition</th>
                    <th className="py-3 pr-4">Settlement</th>
                    <th className="py-3 pr-4">Date &amp; Time</th>
                    <th className="py-3 text-right">Details</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((row) => (
                    <tr
                      key={row.terminationUid}
                      className="border-b border-slate-800/50 last:border-none"
                    >
                      <td className="py-3.5 pr-4 font-mono text-xs font-bold text-rose-400">
                        {row.terminationUid}
                      </td>
                      <td className="py-3.5 pr-4 text-xs">
                        <div className="font-semibold">{row.targetNameSnapshot}</div>
                        <div className="font-mono opacity-65">{row.targetUserUid}</div>
                      </td>
                      <td className="py-3.5 pr-4 font-mono text-xs font-semibold text-amber-300">
                        {row.adminUserUid}
                      </td>
                      <td className="py-3.5 pr-4 text-xs font-semibold">
                        {row.reasonCategoryLabel}
                      </td>
                      <td className="py-3.5 pr-4 text-xs opacity-75 max-w-[200px] truncate">
                        {row.reasonDescription}
                      </td>
                      <td className="py-3.5 pr-4 text-xs">
                        <span className="font-mono text-[11px] opacity-65">
                          {row.previousStatus} →{' '}
                        </span>
                        <StatusBadge status={row.resultingStatus} />
                      </td>
                      <td className="py-3.5 pr-4">
                        <StatusBadge status={row.settlementStatus} />
                      </td>
                      <td className="py-3.5 pr-4 text-xs opacity-75 whitespace-nowrap">
                        {new Date(row.terminatedAt).toLocaleString()}
                      </td>
                      <td className="py-3.5 text-right">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setSelectedRow(row)}
                          className="gap-1 text-xs"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          Details
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards */}
            <div className="lg:hidden space-y-3">
              {items.map((row) => (
                <div
                  key={row.terminationUid}
                  className="rounded-xl border border-slate-700/60 bg-slate-900/50 p-3.5 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-bold text-rose-400">
                      {row.terminationUid}
                    </span>
                    <StatusBadge status={row.settlementStatus} />
                  </div>
                  <div className="text-xs font-semibold">
                    {row.targetNameSnapshot} ({row.targetUserUid}) · By {row.adminUserUid}
                  </div>
                  <div className="text-xs text-amber-300 font-semibold">
                    {row.reasonCategoryLabel}
                  </div>
                  <p className="text-[11px] opacity-75 line-clamp-2">{row.reasonDescription}</p>
                  <Button
                    variant="outline"
                    size="sm"
                    className="w-full"
                    onClick={() => setSelectedRow(row)}
                  >
                    View Enforcement Record
                  </Button>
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
              itemLabel="terminations"
            />
          </>
        )}
      </section>

      {selectedRow ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
          onClick={() => setSelectedRow(null)}
        >
          <div
            className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl border border-rose-500/40 bg-[#0c1322] p-6 shadow-2xl space-y-4 text-xs text-slate-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <h2 className="text-lg font-extrabold text-white font-mono">
                  {selectedRow.terminationUid}
                </h2>
                <p className="text-[11px] text-slate-400">
                  Immutable Administrative Termination Record
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedRow(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-800 bg-slate-900/50 p-4">
              <div>
                <span className="text-slate-400">Target Account</span>
                <div className="font-bold text-white mt-0.5">
                  {selectedRow.targetNameSnapshot} ({selectedRow.targetUserUid})
                </div>
              </div>
              <div>
                <span className="text-slate-400">Acting Admin</span>
                <div className="font-mono font-bold text-amber-300 mt-0.5">
                  {selectedRow.adminUserUid}
                </div>
              </div>
              <div>
                <span className="text-slate-400">Previous → Current</span>
                <div className="mt-1 flex items-center gap-1.5">
                  <StatusBadge status={selectedRow.previousStatus} />
                  <span>→</span>
                  <StatusBadge status={selectedRow.resultingStatus} />
                </div>
              </div>
              <div>
                <span className="text-slate-400">Settlement Posture</span>
                <div className="mt-1">
                  <StatusBadge status={selectedRow.settlementStatus} />
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-rose-500/30 bg-rose-950/20 p-4 space-y-2">
              <div className="font-bold text-rose-300">{selectedRow.reasonCategoryLabel}</div>
              <p className="text-slate-200 whitespace-pre-wrap leading-relaxed">
                {selectedRow.reasonDescription}
              </p>
            </div>

            {selectedRow.financialSnapshot ? (
              <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-1.5">
                <div className="font-bold text-amber-400 uppercase tracking-wider text-[11px]">
                  Financial Obligations at Termination
                </div>
                <div className="flex justify-between">
                  <span>Available Balance</span>
                  <span className="font-mono font-bold">
                    {formatUsdt(selectedRow.financialSnapshot.availableWalletBalance)} USDT
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Locked Investment Capital</span>
                  <span className="font-mono font-bold">
                    {formatUsdt(selectedRow.financialSnapshot.lockedInvestmentCapital)} USDT
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Pending Withdrawals</span>
                  <span className="font-mono font-bold">
                    {formatUsdt(selectedRow.financialSnapshot.pendingWithdrawals)} USDT
                  </span>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
