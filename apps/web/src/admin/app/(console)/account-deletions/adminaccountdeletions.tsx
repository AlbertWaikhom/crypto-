'use client';

import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Clock, Eye, ShieldAlert, X } from 'lucide-react';
import { Button, EmptyState, formatUsdt, StatusBadge } from '@navrix/ui';
import { adminApi } from '../../../lib/api';
import {
  buildQueryString,
  PaginationBar,
  TableToolbar,
  useDebouncedValue,
} from '../../../../components/TableControls';

interface AccountDeletionRow {
  id: string;
  requestUid: string;
  userUid: string;
  userNameSnapshot: string;
  userEmailSnapshot: string;
  requestedBy: string;
  requestedAt: string;
  recoveryDeadline: string;
  restoredAt: string | null;
  completedAt: string | null;
  status: string;
  hasPendingFinancials: boolean;
  settlementBlockerSummary: string | null;
  financialSnapshot?: {
    availableWalletBalance?: string;
    lockedInvestmentCapital?: string;
    availableProfit?: string;
    pendingWithdrawals?: string;
    activeInvestmentCount?: number;
  } | null;
}

interface AccountDeletionDetail extends AccountDeletionRow {
  auditTrail?: Array<{
    id: string;
    action: string;
    actorRole: string | null;
    createdAt: string;
    newValue: unknown;
  }>;
}

function formatRemaining(deadlineIso: string, status: string): string {
  if (status === 'RESTORED') return 'Restored by User';
  if (status === 'PERMANENTLY_CLOSED') return 'Closed';
  const diff = new Date(deadlineIso).getTime() - Date.now();
  if (diff <= 0) return 'Expired';
  const h = Math.floor(diff / 3600_000);
  const m = Math.floor((diff % 3600_000) / 60_000);
  return `${h}h ${m}m left`;
}

export default function AdminAccountDeletionsPage() {
  const [page, setPage] = React.useState(1);
  const [limit, setLimit] = React.useState(10);
  const [search, setSearch] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState('');
  const [sort, setSort] = React.useState('requestedAt:desc');
  const [selectedRequestUid, setSelectedRequestUid] = React.useState<string | null>(null);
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
    queryKey: ['admin-account-deletions', queryParams],
    queryFn: () =>
      adminApi<{
        items: AccountDeletionRow[];
        total: number;
        pagination: { page: number; limit: number; totalRecords: number; totalPages: number };
      }>(`/admin/account-deletions${buildQueryString(queryParams)}`),
    placeholderData: (prev) => prev,
  });

  const { data: detail, isFetching: detailLoading } = useQuery({
    queryKey: ['admin-account-deletion-detail', selectedRequestUid],
    queryFn: () =>
      adminApi<AccountDeletionDetail>(`/admin/account-deletions/${selectedRequestUid}`),
    enabled: Boolean(selectedRequestUid),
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
            <Clock className="h-5 w-5 text-amber-400 shrink-0" />
            <span>Account Deletion Requests</span>
          </h1>
          <p className="mt-0.5 text-xs sm:text-sm opacity-70">
            View-only queue of user-initiated account deletions and 24-hour self-service recovery
            deadlines
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/35 bg-amber-500/10 px-3 py-1 font-mono text-xs font-bold text-amber-300">
          <ShieldAlert className="h-3.5 w-3.5" />
          Automated Policy · View-Only Access
        </span>
      </div>

      <section className="rounded-2xl border border-slate-800 bg-[#0c1322]/90 p-4 sm:p-5">
        <TableToolbar
          searchValue={search}
          onSearchChange={(val) => {
            setSearch(val);
            setPage(1);
          }}
          searchPlaceholder="Search Request ID (DEL-...), User UID, Name, or Email..."
          statusValue={statusFilter}
          onStatusChange={(val) => {
            setStatusFilter(val);
            setPage(1);
          }}
          statusOptions={[
            { value: '', label: 'All Deletion Statuses' },
            { value: 'PENDING_DELETION', label: 'Pending Deletion' },
            { value: 'RESTORED', label: 'Restored' },
            { value: 'AWAITING_SETTLEMENT', label: 'Awaiting Settlement' },
            { value: 'PROCESSING', label: 'Processing' },
            { value: 'PERMANENTLY_CLOSED', label: 'Permanently Closed' },
            { value: 'FAILED', label: 'Failed / Attention' },
          ]}
          sortValue={sort}
          onSortChange={(val) => {
            setSort(val);
            setPage(1);
          }}
          sortOptions={[
            { value: 'requestedAt:desc', label: 'Newest Requested' },
            { value: 'requestedAt:asc', label: 'Oldest Requested' },
            { value: 'recoveryDeadline:asc', label: 'Soonest Deadline' },
          ]}
          pdfConfig={{
            endpoint: '/admin/account-deletions',
            queryParams,
            mode: 'admin',
            filenameBase: 'navrix-account-deletion-requests',
          }}
          onReset={() => {
            setSearch('');
            setStatusFilter('');
            setSort('requestedAt:desc');
            setPage(1);
          }}
        />

        {items.length === 0 ? (
          <EmptyState
            title="No Account Deletion Requests"
            description="User-initiated account deletion and 24-hour recovery records will appear here."
          />
        ) : (
          <>
            <div className="hidden lg:block overflow-x-auto">
              <table className="w-full min-w-[840px] text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-700/60 text-xs uppercase opacity-65">
                    <th className="py-3 pr-4">Request ID</th>
                    <th className="py-3 pr-4">User ID</th>
                    <th className="py-3 pr-4">User Name &amp; Email</th>
                    <th className="py-3 pr-4">Requested At</th>
                    <th className="py-3 pr-4">Recovery Deadline</th>
                    <th className="py-3 pr-4">Remaining Time</th>
                    <th className="py-3 pr-4">Status</th>
                    <th className="py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((row) => (
                    <tr
                      key={row.requestUid}
                      className="border-b border-slate-800/50 last:border-none"
                    >
                      <td className="py-3.5 pr-4 font-mono text-xs font-bold text-amber-400">
                        {row.requestUid}
                      </td>
                      <td className="py-3.5 pr-4 font-mono text-xs font-semibold">{row.userUid}</td>
                      <td className="py-3.5 pr-4 text-xs">
                        <div className="font-semibold">{row.userNameSnapshot}</div>
                        <div className="opacity-65">{row.userEmailSnapshot}</div>
                      </td>
                      <td className="py-3.5 pr-4 text-xs opacity-75">
                        {new Date(row.requestedAt).toLocaleString()}
                      </td>
                      <td className="py-3.5 pr-4 text-xs opacity-75">
                        {new Date(row.recoveryDeadline).toLocaleString()}
                      </td>
                      <td className="py-3.5 pr-4 font-mono text-xs text-amber-300">
                        {formatRemaining(row.recoveryDeadline, row.status)}
                      </td>
                      <td className="py-3.5 pr-4">
                        <StatusBadge status={row.status} />
                      </td>
                      <td className="py-3.5 text-right">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setSelectedRequestUid(row.requestUid)}
                          className="gap-1 text-xs"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          View Details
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
                  key={row.requestUid}
                  className="rounded-xl border border-slate-700/60 bg-slate-900/50 p-3.5 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-bold text-amber-400">
                      {row.requestUid}
                    </span>
                    <StatusBadge status={row.status} />
                  </div>
                  <div className="text-xs font-semibold">
                    {row.userNameSnapshot} ({row.userUid})
                  </div>
                  <div className="text-[11px] opacity-70 truncate">{row.userEmailSnapshot}</div>
                  <div className="flex items-center justify-between text-[11px] text-amber-300">
                    <span>Deadline: {new Date(row.recoveryDeadline).toLocaleDateString()}</span>
                    <span className="font-mono font-bold">
                      {formatRemaining(row.recoveryDeadline, row.status)}
                    </span>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    className="w-full"
                    onClick={() => setSelectedRequestUid(row.requestUid)}
                  >
                    View Details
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
              itemLabel="requests"
            />
          </>
        )}
      </section>

      {/* View-Only Details Modal */}
      {selectedRequestUid ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
          onClick={() => setSelectedRequestUid(null)}
        >
          <div
            className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl border border-amber-500/35 bg-[#0c1322] p-6 shadow-2xl space-y-4 text-xs text-slate-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <h2 className="text-lg font-extrabold text-white font-mono">
                  {selectedRequestUid}
                </h2>
                <p className="text-[11px] text-slate-400">
                  Read-Only Deletion Lifecycle Inspection — Administrator overrides are disabled
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedRequestUid(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {detailLoading || !detail ? (
              <div className="py-10 text-center text-slate-400">Loading deletion timeline...</div>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-800 bg-slate-900/50 p-4">
                  <div>
                    <span className="text-slate-400">User ID</span>
                    <div className="font-mono font-bold text-white mt-0.5">{detail.userUid}</div>
                  </div>
                  <div>
                    <span className="text-slate-400">Status</span>
                    <div className="mt-1">
                      <StatusBadge status={detail.status} />
                    </div>
                  </div>
                  <div>
                    <span className="text-slate-400">Requested At</span>
                    <div className="font-mono mt-0.5">
                      {new Date(detail.requestedAt).toLocaleString()}
                    </div>
                  </div>
                  <div>
                    <span className="text-slate-400">Recovery Deadline</span>
                    <div className="font-mono text-amber-300 mt-0.5">
                      {new Date(detail.recoveryDeadline).toLocaleString()}
                    </div>
                  </div>
                </div>

                {detail.financialSnapshot ? (
                  <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-1.5">
                    <div className="font-bold text-amber-400 uppercase tracking-wider text-[11px]">
                      Financial Snapshot at Request
                    </div>
                    <div className="flex justify-between">
                      <span>Available Balance</span>
                      <span className="font-mono font-bold">
                        {formatUsdt(detail.financialSnapshot.availableWalletBalance)} USDT
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>Locked Investment Capital</span>
                      <span className="font-mono font-bold">
                        {formatUsdt(detail.financialSnapshot.lockedInvestmentCapital)} USDT
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>Pending Withdrawals</span>
                      <span className="font-mono font-bold">
                        {formatUsdt(detail.financialSnapshot.pendingWithdrawals)} USDT
                      </span>
                    </div>
                    {detail.settlementBlockerSummary ? (
                      <div className="mt-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-2 text-amber-200">
                        Settlement Hold: {detail.settlementBlockerSummary}
                      </div>
                    ) : null}
                  </div>
                ) : null}

                {detail.auditTrail && detail.auditTrail.length > 0 ? (
                  <div className="space-y-2">
                    <div className="font-bold text-slate-300 uppercase tracking-wider text-[11px]">
                      System Audit Timeline
                    </div>
                    {detail.auditTrail.map((log) => (
                      <div
                        key={log.id}
                        className="rounded-lg border border-slate-800 bg-slate-900/40 p-2.5 flex items-center justify-between gap-2"
                      >
                        <span className="font-mono font-bold text-amber-300">{log.action}</span>
                        <span className="text-[11px] text-slate-400">
                          {new Date(log.createdAt).toLocaleString()}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : null}
              </>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
