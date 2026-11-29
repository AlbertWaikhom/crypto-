'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowUpFromLine, RefreshCw } from 'lucide-react';
import { adminApi, AdminApiError } from '../../../lib/api';
import { buildQueryString, useDebouncedValue } from '../../../../components/TableControls';
import { useToast } from '../../../../components/ToastProvider';
import { WithdrawalSummaryCards } from './components/WithdrawalSummaryCards';
import { WithdrawalsTable } from './components/WithdrawalsTable';
import { WithdrawalReviewPanel } from './components/WithdrawalReviewPanel';
import {
  ApproveConfirmationModal,
  RejectWithdrawalModal,
} from './components/WithdrawalDecisionModals';
import type {
  PaginatedWithdrawalsResponse,
  WithdrawalRow,
  WithdrawalsSummaryResponse,
} from './types';
import styles from './withdrawals.module.css';

export default function AdminWithdrawalsPage() {
  const queryClient = useQueryClient();
  const toast = useToast() as unknown as {
    success: (title: string, description?: string) => void;
    error: (title: string, description?: string) => void;
  };

  const [page, setPage] = React.useState(1);
  const [limit, setLimit] = React.useState(10);
  const [search, setSearch] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState('');
  const [dateFrom, setDateFrom] = React.useState('');
  const [dateTo, setDateTo] = React.useState('');
  const [sort, setSort] = React.useState('createdAt:desc');
  const debouncedSearch = useDebouncedValue(search, 300);

  const [selectedUid, setSelectedUid] = React.useState<string | null>(null);
  const [mobileDrawerOpen, setMobileDrawerOpen] = React.useState(false);
  const [txHashInput, setTxHashInput] = React.useState('');
  const [showApproveModal, setShowApproveModal] = React.useState(false);
  const [decisionModalMode, setDecisionModalMode] = React.useState<'reject' | 'fail' | null>(null);

  const [sortBy, sortOrder] = sort.split(':');
  const queryParams = React.useMemo(
    () => ({
      paginated: 1,
      page,
      limit,
      q: debouncedSearch || undefined,
      status: statusFilter || undefined,
      dateFrom: dateFrom || undefined,
      dateTo: dateTo || undefined,
      sortBy,
      sortOrder,
    }),
    [page, limit, debouncedSearch, statusFilter, dateFrom, dateTo, sortBy, sortOrder],
  );

  React.useEffect(() => {
    setPage(1);
  }, [debouncedSearch, statusFilter, dateFrom, dateTo, sort, limit]);

  const summaryQuery = useQuery<WithdrawalsSummaryResponse>({
    queryKey: ['admin-withdrawals-summary'],
    queryFn: () => adminApi<WithdrawalsSummaryResponse>('/admin/withdrawals/summary'),
    refetchInterval: 20_000,
  });

  const withdrawalsQuery = useQuery<PaginatedWithdrawalsResponse>({
    queryKey: ['admin-withdrawals', queryParams],
    queryFn: () =>
      adminApi<PaginatedWithdrawalsResponse>(`/admin/withdrawals${buildQueryString(queryParams)}`),
    refetchInterval: 20_000,
  });

  const rows = withdrawalsQuery.data?.items || [];

  // Auto-select first row on initial load if none selected yet
  React.useEffect(() => {
    if (rows.length === 0) {
      setSelectedUid(null);
      return;
    }
    const stillVisible = rows.some((r) => r.withdrawalUid === selectedUid);
    if (!stillVisible) {
      setSelectedUid(rows[0].withdrawalUid);
      setTxHashInput('');
    }
  }, [rows, selectedUid]);

  const selectedRow = React.useMemo(
    () => rows.find((r) => r.withdrawalUid === selectedUid) || null,
    [rows, selectedUid],
  );

  const handleSelectRow = React.useCallback((row: WithdrawalRow) => {
    setSelectedUid(row.withdrawalUid);
    setTxHashInput('');
    setMobileDrawerOpen(true);
  }, []);

  const syncAfterAction = React.useCallback(
    async (updatedPartial?: Partial<WithdrawalRow> & { withdrawalUid?: string }) => {
      if (updatedPartial?.withdrawalUid) {
        queryClient.setQueryData<PaginatedWithdrawalsResponse>(
          ['admin-withdrawals', queryParams],
          (prev) => {
            if (!prev) return prev;
            return {
              ...prev,
              items: prev.items.map((item) =>
                item.withdrawalUid === updatedPartial.withdrawalUid
                  ? { ...item, ...updatedPartial }
                  : item,
              ),
            };
          },
        );
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin-withdrawals'] }),
        queryClient.invalidateQueries({ queryKey: ['admin-withdrawals-summary'] }),
      ]);
    },
    [queryClient, queryParams],
  );

  const handleErrorToast = React.useCallback(
    (title: string, err: unknown) => {
      if (err instanceof AdminApiError) {
        toast.error(title, err.message);
      } else if (err instanceof Error) {
        toast.error(title, err.message);
      } else {
        toast.error(title, 'An unexpected error occurred.');
      }
    },
    [toast],
  );

  const approveMutation = useMutation({
    mutationFn: (uid: string) =>
      adminApi<WithdrawalRow>(`/admin/withdrawals/${uid}/approve`, {
        method: 'POST',
        body: JSON.stringify({}),
      }),
    onSuccess: async (updated) => {
      setShowApproveModal(false);
      await syncAfterAction(updated);
      toast.success(
        'Withdrawal Approved',
        `${updated.withdrawalUid} is ready for payment confirmation.`,
      );
    },
    onError: (err) => handleErrorToast('Approval Failed', err),
  });

  const rejectMutation = useMutation({
    mutationFn: ({ uid, reason }: { uid: string; reason: string }) =>
      adminApi<WithdrawalRow>(`/admin/withdrawals/${uid}/reject`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
      }),
    onSuccess: async (updated) => {
      setDecisionModalMode(null);
      await syncAfterAction(updated);
      toast.success(
        'Withdrawal Rejected',
        `${updated.withdrawalUid} was rejected and funds returned to available balance.`,
      );
    },
    onError: (err) => handleErrorToast('Rejection Failed', err),
  });

  const failMutation = useMutation({
    mutationFn: ({ uid, reason }: { uid: string; reason: string }) =>
      adminApi<WithdrawalRow>(`/admin/withdrawals/${uid}/fail`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
      }),
    onSuccess: async (updated) => {
      setDecisionModalMode(null);
      await syncAfterAction(updated);
      toast.success(
        'Payment Marked Failed',
        `${updated.withdrawalUid} refunded back to customer available balance.`,
      );
    },
    onError: (err) => handleErrorToast('Update Failed', err),
  });

  const completeMutation = useMutation({
    mutationFn: ({ uid, transactionHash }: { uid: string; transactionHash: string }) =>
      adminApi<{ withdrawal: WithdrawalRow }>(`/admin/withdrawals/${uid}/complete`, {
        method: 'POST',
        body: JSON.stringify({ transactionHash }),
      }),
    onSuccess: async (data) => {
      setTxHashInput('');
      await syncAfterAction(data.withdrawal);
      toast.success(
        'Payment Confirmed',
        `${data.withdrawal.withdrawalUid} verified on-chain and marked as Paid.`,
      );
    },
    onError: (err) => handleErrorToast('Payment Verification Failed', err),
  });

  const isAnyMutationPending =
    approveMutation.isPending ||
    rejectMutation.isPending ||
    failMutation.isPending ||
    completeMutation.isPending;

  const handleResetFilters = () => {
    setSearch('');
    setStatusFilter('');
    setDateFrom('');
    setDateTo('');
    setSort('createdAt:desc');
    setLimit(10);
    setPage(1);
  };

  return (
    <div className={styles.pageRoot}>
      {/* Page Title & Quick Refresh */}
      <header className={styles.headerRow}>
        <div className={styles.headerTitleWrap}>
          <div className={styles.headerIconBox}>
            <ArrowUpFromLine className="h-5 w-5" />
          </div>
          <div>
            <h1 className={styles.headerTitle}>Withdrawals</h1>
            <p className={styles.headerSubtitle}>Review and manage withdrawal requests.</p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            summaryQuery.refetch();
            withdrawalsQuery.refetch();
          }}
          disabled={summaryQuery.isFetching || withdrawalsQuery.isFetching}
          className={styles.refreshBtn}
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${
              summaryQuery.isFetching || withdrawalsQuery.isFetching ? 'animate-spin' : ''
            }`}
          />
          Refresh
        </button>
      </header>

      {/* Real-Time Clickable Summary Cards */}
      <WithdrawalSummaryCards
        summary={summaryQuery.data}
        isLoading={summaryQuery.isLoading}
        activeStatus={statusFilter}
        onSelectStatus={setStatusFilter}
      />

      {/* Main Split Workspace: Queue Table (Left) + Review/Payment Panel (Right) */}
      <div className={styles.workspaceGrid}>
        <WithdrawalsTable
          rows={rows}
          selectedUid={selectedUid}
          onSelectRow={handleSelectRow}
          isLoading={withdrawalsQuery.isLoading}
          isFetching={withdrawalsQuery.isFetching}
          page={withdrawalsQuery.data?.pagination?.page || page}
          limit={limit}
          totalPages={withdrawalsQuery.data?.pagination?.totalPages || 1}
          totalRecords={withdrawalsQuery.data?.pagination?.totalRecords || rows.length}
          search={search}
          statusFilter={statusFilter}
          dateFrom={dateFrom}
          dateTo={dateTo}
          sort={sort}
          onSearchChange={setSearch}
          onStatusChange={setStatusFilter}
          onDateFromChange={setDateFrom}
          onDateToChange={setDateTo}
          onSortChange={setSort}
          onPageChange={setPage}
          onLimitChange={setLimit}
          onResetFilters={handleResetFilters}
          pdfQueryParams={queryParams}
        />

        <WithdrawalReviewPanel
          row={selectedRow}
          mobileOpen={mobileDrawerOpen}
          onCloseMobile={() => setMobileDrawerOpen(false)}
          txHashInput={txHashInput}
          onTxHashChange={setTxHashInput}
          isBusy={isAnyMutationPending}
          isConfirmingPayment={completeMutation.isPending}
          onOpenApproveModal={() => setShowApproveModal(true)}
          onOpenRejectModal={() => setDecisionModalMode('reject')}
          onOpenFailModal={() => setDecisionModalMode('fail')}
          onConfirmPayment={() => {
            if (!selectedRow) return;
            completeMutation.mutate({
              uid: selectedRow.withdrawalUid,
              transactionHash: txHashInput.trim(),
            });
          }}
        />
      </div>

      {/* Confirmation Modals */}
      <ApproveConfirmationModal
        row={selectedRow}
        isOpen={showApproveModal}
        isLoading={approveMutation.isPending}
        onClose={() => setShowApproveModal(false)}
        onConfirm={() => {
          if (selectedRow) approveMutation.mutate(selectedRow.withdrawalUid);
        }}
      />

      <RejectWithdrawalModal
        row={selectedRow}
        mode={decisionModalMode}
        isLoading={rejectMutation.isPending || failMutation.isPending}
        onClose={() => setDecisionModalMode(null)}
        onConfirm={(reason) => {
          if (!selectedRow || !decisionModalMode) return;
          if (decisionModalMode === 'reject') {
            rejectMutation.mutate({ uid: selectedRow.withdrawalUid, reason });
          } else {
            failMutation.mutate({ uid: selectedRow.withdrawalUid, reason });
          }
        }}
      />
    </div>
  );
}
