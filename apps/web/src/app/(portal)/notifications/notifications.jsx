'use client';
import * as React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, cn, EmptyState } from '@navrix/ui';
import { apiRequest } from '../../../lib/api';
import {
  buildQueryString,
  PaginationBar,
  TableToolbar,
  useDebouncedValue,
} from '../../../components/TableControls';
import styles from './notifications.module.css';

export default function NotificationsPage() {
  const queryClient = useQueryClient();
  const [page, setPage] = React.useState(1);
  const [limit, setLimit] = React.useState(10);
  const [search, setSearch] = React.useState('');
  const [readFilter, setReadFilter] = React.useState('');
  const debouncedSearch = useDebouncedValue(search, 300);

  const queryParams = React.useMemo(
    () => ({
      paginated: 1,
      page,
      limit,
      q: debouncedSearch || undefined,
      unreadOnly: readFilter === 'unread' ? 'true' : undefined,
    }),
    [page, limit, debouncedSearch, readFilter],
  );

  const { data, isFetching } = useQuery({
    queryKey: ['my-notifications', queryParams],
    queryFn: () => apiRequest(`/notifications${buildQueryString(queryParams)}`),
    placeholderData: (prev) => prev,
  });

  const handleMarkAllRead = async () => {
    await apiRequest('/notifications/read-all', { method: 'POST' });
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['my-notifications'] }),
      queryClient.invalidateQueries({ queryKey: ['notifications-badge'] }),
    ]);
  };

  const items = data?.items ?? [];
  const pagination = data?.pagination || {
    page: data?.page || page,
    limit: data?.limit || limit,
    totalRecords: data?.total ?? items.length,
    totalPages: Math.max(1, Math.ceil((data?.total ?? items.length) / limit)),
  };

  return (
    <div>
      <div className="mb-4 sm:mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold">Notifications</h1>
          <p className="mt-0.5 text-xs sm:text-sm opacity-70">
            Real-time alerts for deposits, blockchain detections, yield credits, and withdrawals.
          </p>
        </div>
        {(data?.unreadCount ?? 0) > 0 ? (
          <Button variant="outline" size="sm" onClick={handleMarkAllRead}>
            Mark All Read ({data.unreadCount})
          </Button>
        ) : null}
      </div>

      <section className={styles.panel}>
        <TableToolbar
          searchValue={search}
          onSearchChange={(val) => {
            setSearch(val);
            setPage(1);
          }}
          searchPlaceholder="Search alerts by title, message, or event type..."
          statusValue={readFilter}
          onStatusChange={(val) => {
            setReadFilter(val);
            setPage(1);
          }}
          statusOptions={[
            { value: '', label: 'All Alerts' },
            { value: 'unread', label: 'Unread Only' },
          ]}
          onReset={() => {
            setSearch('');
            setReadFilter('');
            setPage(1);
          }}
        />

        {items.length === 0 ? (
          <EmptyState
            title="No Notifications Found"
            description="System alerts matching your search or filter will appear here."
          />
        ) : (
          <>
            {items.map((n) => (
              <div key={n.id} className={cn(styles.item, !n.isRead && styles.itemUnread)}>
                <div className="min-w-0">
                  <div className="text-sm font-bold break-words">{n.title}</div>
                  <p className="mt-1 text-xs opacity-85 break-words">{n.message}</p>
                  <div className="mt-1.5 text-[11px] opacity-60">
                    {new Date(n.createdAt).toLocaleString()} · {n.eventType}
                  </div>
                </div>
                {!n.isRead ? (
                  <span className="shrink-0 rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-bold text-slate-950">
                    NEW
                  </span>
                ) : null}
              </div>
            ))}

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
              itemLabel="notifications"
            />
          </>
        )}
      </section>
    </div>
  );
}
