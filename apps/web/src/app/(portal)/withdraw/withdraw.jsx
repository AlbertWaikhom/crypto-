'use client';

import * as React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest, ClientApiError } from '../../../lib/api';
import { notifyPortfolioUpdated } from '../../../lib/portfolio-events';
import { buildQueryString, useDebouncedValue } from '../../../components/TableControls';
import { WithdrawHero } from './components/WithdrawHero';
import { WithdrawSummaryGrid } from './components/WithdrawSummaryGrid';
import { WithdrawFormCard } from './components/WithdrawFormCard';
import { WithdrawHistoryCard } from './components/WithdrawHistoryCard';
import { WithdrawConfirmModal } from './components/WithdrawConfirmModal';
import { WithdrawRulesAndBreakdown } from './components/WithdrawRulesAndBreakdown';
import styles from './withdraw.module.css';

const LazyWithdrawDetailModal = React.lazy(() =>
  import('./components/WithdrawDetailModal').then((m) => ({
    default: m.WithdrawDetailModal,
  })),
);

export default function WithdrawPage() {
  const queryClient = useQueryClient();

  const [sourceBucket, setSourceBucket] = React.useState('PROFIT');
  const [amount, setAmount] = React.useState('');
  const [sourceInitialized, setSourceInitialized] = React.useState(false);

  // Confirm Modal State
  const [confirmDraft, setConfirmDraft] = React.useState(null);
  const [submitting, setSubmitting] = React.useState(false);
  const [submitError, setSubmitError] = React.useState('');
  const [createdReceipt, setCreatedReceipt] = React.useState(null);

  // Detail Modal State
  const [detailTarget, setDetailTarget] = React.useState(null);

  // History Filters & Pagination (default 5 rows per design spec)
  const [filters, setFilters] = React.useState({
    page: 1,
    limit: 5,
    search: '',
    status: '',
    sourceBucket: '',
    dateFrom: '',
    dateTo: '',
    sort: 'createdAt:desc',
  });

  const debouncedSearch = useDebouncedValue(filters.search, 300);

  const { data: summary, isLoading: summaryLoading } = useQuery({
    queryKey: ['withdrawal-summary'],
    queryFn: () => apiRequest('/withdrawals/summary'),
    staleTime: 10_000,
  });

  // Smart initial default: pick Earnings if eligible, else All Available / Principal
  React.useEffect(() => {
    if (sourceInitialized || !summary) return;
    const earnings = Number(summary.withdrawableEarnings ?? 0);
    const principal = Number(summary.availablePrincipal ?? 0);
    const minW = Number(summary.minWithdrawal ?? 20);
    const minProfitW = Number(summary.minProfitWithdrawal ?? minW);

    if (earnings >= minProfitW) {
      setSourceBucket('PROFIT');
    } else if (principal >= minW && earnings < minProfitW) {
      setSourceBucket('PRINCIPAL');
    } else {
      setSourceBucket('AUTO');
    }
    setSourceInitialized(true);
  }, [summary, sourceInitialized]);

  const [sortBy, sortOrder] = filters.sort.split(':');
  const queryParams = React.useMemo(
    () => ({
      paginated: 1,
      page: filters.page,
      limit: filters.limit,
      q: debouncedSearch || undefined,
      status: filters.status || undefined,
      sourceBucket: filters.sourceBucket || undefined,
      dateFrom: filters.dateFrom || undefined,
      dateTo: filters.dateTo || undefined,
      sortBy,
      sortOrder,
    }),
    [
      filters.page,
      filters.limit,
      debouncedSearch,
      filters.status,
      filters.sourceBucket,
      filters.dateFrom,
      filters.dateTo,
      sortBy,
      sortOrder,
    ],
  );

  const { data: withdrawalsResp, isFetching: historyLoading } = useQuery({
    queryKey: ['my-withdrawals', queryParams],
    queryFn: () => apiRequest(`/withdrawals${buildQueryString(queryParams)}`),
    placeholderData: (prev) => prev,
  });

  const withdrawals = Array.isArray(withdrawalsResp)
    ? withdrawalsResp
    : withdrawalsResp?.items || [];
  const pagination = withdrawalsResp?.pagination || {
    page: filters.page,
    limit: filters.limit,
    totalRecords: withdrawals.length,
    totalPages: 1,
  };

  const handleUpdateFilter = React.useCallback((key, value) => {
    setFilters((prev) => {
      if (key === 'page') return { ...prev, page: value };
      return { ...prev, [key]: value, page: 1 };
    });
  }, []);

  const handleResetFilters = React.useCallback(() => {
    setFilters((prev) => ({
      page: 1,
      limit: prev.limit,
      search: '',
      status: '',
      sourceBucket: '',
      dateFrom: '',
      dateTo: '',
      sort: 'createdAt:desc',
    }));
  }, []);

  const handleConfirmWithdrawal = async ({
    amount: reqAmount,
    sourceBucket: reqBucket,
    totpCode,
    securityPassword,
    idempotencyKey,
  }) => {
    setSubmitting(true);
    setSubmitError('');
    try {
      const created = await apiRequest('/withdrawals', {
        method: 'POST',
        headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
        body: JSON.stringify({
          amount: Number(reqAmount),
          sourceBucket: reqBucket,
          network: 'BNB_SMART_CHAIN',
          totpCode,
          securityPassword,
        }),
      });

      setCreatedReceipt(created);
      setAmount('');
      notifyPortfolioUpdated('withdrawal');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['withdrawal-summary'] }),
        queryClient.invalidateQueries({ queryKey: ['wallet-overview'] }),
        queryClient.invalidateQueries({ queryKey: ['portfolio-overview'] }),
        queryClient.invalidateQueries({ queryKey: ['portfolio-activity'] }),
        queryClient.invalidateQueries({ queryKey: ['my-withdrawals'] }),
        queryClient.invalidateQueries({ queryKey: ['user-ledger'] }),
      ]);
    } catch (err) {
      setSubmitError(
        err instanceof ClientApiError ? err.message : 'Unable to submit withdrawal request.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className={styles.pageWrap}>
      <WithdrawHero summary={summary} />

      <WithdrawSummaryGrid summary={summary} loading={summaryLoading} />

      <div className={styles.mainGrid}>
        <WithdrawFormCard
          summary={summary}
          loading={summaryLoading}
          sourceBucket={sourceBucket}
          onSelectSource={setSourceBucket}
          amount={amount}
          onChangeAmount={setAmount}
          onOpenConfirm={(draft) => {
            setSubmitError('');
            setCreatedReceipt(null);
            setConfirmDraft(draft);
          }}
        />

        <WithdrawHistoryCard
          summary={summary}
          withdrawals={withdrawals}
          pagination={pagination}
          loading={historyLoading}
          filters={filters}
          queryParams={queryParams}
          onUpdateFilter={handleUpdateFilter}
          onResetFilters={handleResetFilters}
          onSelectWithdrawal={(row) => setDetailTarget(row)}
        />
      </div>

      <WithdrawRulesAndBreakdown summary={summary} />

      <WithdrawConfirmModal
        open={Boolean(confirmDraft)}
        draft={confirmDraft}
        summary={summary}
        submitting={submitting}
        submitError={submitError}
        createdReceipt={createdReceipt}
        onClose={() => {
          setConfirmDraft(null);
          setCreatedReceipt(null);
          setSubmitError('');
        }}
        onConfirm={handleConfirmWithdrawal}
        onViewCreatedDetails={(createdRow) => {
          setConfirmDraft(null);
          setCreatedReceipt(null);
          setDetailTarget(createdRow);
        }}
      />

      {detailTarget ? (
        <React.Suspense fallback={null}>
          <LazyWithdrawDetailModal
            withdrawal={detailTarget}
            reviewSlaHours={Number(summary?.reviewSlaHours ?? 24)}
            onClose={() => setDetailTarget(null)}
          />
        </React.Suspense>
      ) : null}
    </div>
  );
}
