'use client';

import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import { ScrollText } from 'lucide-react';
import { EmptyState } from '@navrix/ui';
import { adminApi } from '../../../lib/api';
import {
  buildQueryString,
  PaginationBar,
  TableToolbar,
  useDebouncedValue,
} from '../../../../components/TableControls';
import styles from './audit-logs.module.css';

interface AuditRow {
  id: string;
  action: string;
  actorRole: string | null;
  targetType: string;
  targetId: string;
  oldValue: unknown;
  newValue: unknown;
  ipAddress: string | null;
  createdAt: string;
  admin?: {
    publicUid: string;
    name: string;
    email: string;
    role: string;
  } | null;
}

const AUDIT_ACTIONS = [
  'DEPOSIT_VERIFIED',
  'DEPOSIT_APPROVED',
  'DEPOSIT_REJECTED',
  'INTEREST_CREATED',
  'INVESTMENT_PLAN_UPDATED',
  'WITHDRAWAL_APPROVED',
  'WITHDRAWAL_REJECTED',
  'WITHDRAWAL_COMPLETED',
  'USER_SUSPENDED',
  'USER_ACTIVATED',
  'USER_ROLE_CHANGED',
  'SYSTEM_SETTING_CHANGED',
  'EMERGENCY_PAUSE_TOGGLED',
];

export default function AdminAuditLogsPage() {
  const [page, setPage] = React.useState(1);
  const [limit, setLimit] = React.useState(10);
  const [search, setSearch] = React.useState('');
  const [actionFilter, setActionFilter] = React.useState('');
  const [sort, setSort] = React.useState('createdAt:desc');
  const debouncedSearch = useDebouncedValue(search, 300);

  const [sortBy, sortOrder] = sort.split(':');
  const queryParams = React.useMemo(
    () => ({
      paginated: 1,
      page,
      limit,
      q: debouncedSearch || undefined,
      action: actionFilter || undefined,
      sortBy,
      sortOrder,
    }),
    [page, limit, debouncedSearch, actionFilter, sortBy, sortOrder],
  );

  const { data, isFetching } = useQuery({
    queryKey: ['admin-audit-logs', queryParams],
    queryFn: () =>
      adminApi<{
        items: AuditRow[];
        total: number;
        page: number;
        limit: number;
        pagination?: { totalRecords: number; totalPages: number };
      }>(`/admin/audit-logs${buildQueryString(queryParams)}`),
    placeholderData: (prev) => prev,
  });

  const items = data?.items ?? [];
  const total = data?.pagination?.totalRecords ?? data?.total ?? 0;
  const totalPages = data?.pagination?.totalPages ?? Math.max(1, Math.ceil(total / limit));

  return (
    <div>
      <div className={styles.toolbar}>
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold flex items-center gap-2">
            <ScrollText className="h-5 w-5 sm:h-6 sm:w-6 shrink-0 text-amber-400" />
            <span>Immutable Administrative Audit Trail</span>
          </h1>
          <p className="mt-0.5 text-xs sm:text-sm opacity-70">
            Read-only tamper-evident log of every privileged financial and governance action
            (AuditService exposes zero update/delete methods)
          </p>
        </div>

        <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1 font-mono text-xs font-bold text-amber-400">
          {total.toLocaleString()} Audit Events
        </span>
      </div>

      <section className={styles.panel}>
        <TableToolbar
          searchValue={search}
          onSearchChange={(val) => {
            setSearch(val);
            setPage(1);
          }}
          searchPlaceholder="Search Actor, Target ID, Target Type, or IP..."
          statusValue={actionFilter}
          onStatusChange={(val) => {
            setActionFilter(val);
            setPage(1);
          }}
          statusOptions={[
            { value: '', label: 'All Audit Actions' },
            ...AUDIT_ACTIONS.map((act) => ({ value: act, label: act })),
          ]}
          sortValue={sort}
          onSortChange={(val) => {
            setSort(val);
            setPage(1);
          }}
          sortOptions={[
            { value: 'createdAt:desc', label: 'Newest Events' },
            { value: 'createdAt:asc', label: 'Oldest Events' },
          ]}
          pdfConfig={{
            endpoint: '/admin/audit-logs',
            queryParams,
            mode: 'admin',
            filenameBase: 'navrix-admin-audit-trail',
          }}
          onReset={() => {
            setSearch('');
            setActionFilter('');
            setSort('createdAt:desc');
            setPage(1);
          }}
        />

        {items.length === 0 ? (
          <EmptyState
            title="No Audit Records Found"
            description="Every administrative verification, approval, rejection, and configuration change is logged here."
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[740px] text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-700/60 text-xs uppercase opacity-65">
                    <th className="py-3 pr-4">Timestamp</th>
                    <th className="py-3 pr-4">Actor</th>
                    <th className="py-3 pr-4">Action</th>
                    <th className="py-3 pr-4">Target</th>
                    <th className="py-3 pr-4">State Diff (Old -&gt; New)</th>
                    <th className="py-3">Origin IP</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((log) => (
                    <tr
                      key={log.id}
                      className="border-b border-slate-800/50 last:border-none align-top"
                    >
                      <td className="py-3.5 pr-4 text-xs opacity-75 whitespace-nowrap">
                        {new Date(log.createdAt).toLocaleString()}
                      </td>
                      <td className="py-3.5 pr-4 text-xs">
                        <div className="font-semibold">{log.admin?.name || 'System'}</div>
                        <div className="font-mono text-[11px] opacity-65">
                          {log.admin?.publicUid || 'SYS'} ·{' '}
                          {log.actorRole || log.admin?.role || 'SYSTEM'}
                        </div>
                      </td>
                      <td className="py-3.5 pr-4">
                        <span className="rounded bg-amber-500/15 px-2 py-0.5 font-mono text-xs font-bold text-amber-300">
                          {log.action}
                        </span>
                      </td>
                      <td className="py-3.5 pr-4 font-mono text-xs">
                        <div className="text-[11px] opacity-60">{log.targetType}</div>
                        <div className="font-bold">{log.targetId}</div>
                      </td>
                      <td className="py-3.5 pr-4">
                        <div className={styles.diffBox}>
                          {log.oldValue ? (
                            <div className="text-rose-300/90">- {JSON.stringify(log.oldValue)}</div>
                          ) : null}
                          {log.newValue ? (
                            <div className="text-emerald-300">+ {JSON.stringify(log.newValue)}</div>
                          ) : null}
                        </div>
                      </td>
                      <td className="py-3.5 font-mono text-xs opacity-70">
                        {log.ipAddress || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <PaginationBar
              page={page}
              totalPages={totalPages}
              totalRecords={data?.pagination?.totalRecords ?? total}
              limit={limit}
              onPageChange={setPage}
              onLimitChange={(nextLim) => {
                setLimit(nextLim);
                setPage(1);
              }}
              loading={isFetching}
              itemLabel="audit logs"
            />
          </>
        )}
      </section>
    </div>
  );
}
