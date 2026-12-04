'use client';

import * as React from 'react';
import { useSearchParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest, ClientApiError } from '../../../lib/api';
import { notifyPortfolioUpdated } from '../../../lib/portfolio-events';
import { buildQueryString, useDebouncedValue } from '../../../components/TableControls';
import {
  AddEditPayoutWalletModal,
  normalizeNetCodeClient,
} from '../../../components/PayoutNetworkControls';
import { WithdrawHero } from './components/WithdrawHero';
import { WithdrawSummaryGrid } from './components/WithdrawSummaryGrid';
import { WithdrawFormCard } from './components/WithdrawFormCard';
import { WithdrawHistoryCard } from './components/WithdrawHistoryCard';
import { WithdrawRulesAndBreakdown } from './components/WithdrawRulesAndBreakdown';
import { WithdrawConfirmModal } from './components/WithdrawConfirmModal';
import { WithdrawDetailModal } from './components/WithdrawDetailModal';
import styles from './withdraw.module.css';

const VALID_SOURCES = new Set(['AUTO', 'PROFIT', 'PRINCIPAL']);

export default function WithdrawPage() {
  const queryClient = useQueryClient();
  const searchParams = useSearchParams();

  const urlSource = searchParams?.get('source')?.toUpperCase() || '';
  const initialSource = VALID_SOURCES.has(urlSource) ? urlSource : null;

  const [historyFilters, setHistoryFilters] = React.useState({
    page: 1,
    limit: 5,
    search: '',
    status: '',
    sourceBucket: '',
    dateFrom: '',
    dateTo: '',
    sort: 'createdAt:desc',
  });
  const debouncedSearch = useDebouncedValue(historyFilters.search, 300);

  const [selectedNetworkId, setSelectedNetworkId] = React.useState('');
  const [selectedWalletId, setSelectedWalletId] = React.useState('');
  const [addWalletOpen, setAddWalletOpen] = React.useState(false);
  const [addWalletInitialNetId, setAddWalletInitialNetId] = React.useState('');

  const [pendingDraft, setPendingDraft] = React.useState(null);
  const [createdReceipt, setCreatedReceipt] = React.useState(null);
  const [submitting, setSubmitting] = React.useState(false);
  const [submitError, setSubmitError] = React.useState('');
  const [detailWithdrawal, setDetailWithdrawal] = React.useState(null);

  const { data: summary, isLoading: summaryLoading } = useQuery({
    queryKey: ['withdrawal-summary'],
    queryFn: () => apiRequest('/withdrawals/summary'),
    staleTime: 10_000,
    refetchInterval: 20_000,
  });

  const { data: me } = useQuery({
    queryKey: ['users-me'],
    queryFn: () => apiRequest('/users/me'),
    staleTime: 20_000,
  });

  const supportedNetworks = React.useMemo(
    () => (Array.isArray(summary?.supportedNetworks) ? summary.supportedNetworks : []),
    [summary],
  );
  const payoutWallets = React.useMemo(
    () => (Array.isArray(summary?.payoutWallets) ? summary.payoutWallets : []),
    [summary],
  );

  // Sync default selected network from default saved wallet or first active admin network
  React.useEffect(() => {
    if (supportedNetworks.length === 0) return;
    const stillValid = supportedNetworks.some((n) => n.id === selectedNetworkId);
    if (stillValid) return;

    const defaultWallet = payoutWallets.find((w) => w.isDefault) || payoutWallets[0];
    const matchByDefault = defaultWallet
      ? supportedNetworks.find(
          (n) =>
            normalizeNetCodeClient(n.network) === normalizeNetCodeClient(defaultWallet.network) &&
            n.isAvailableForWithdrawal !== false,
        )
      : null;

    const fallbackNet =
      matchByDefault ||
      supportedNetworks.find((n) => n.isAvailableForWithdrawal !== false) ||
      supportedNetworks[0];

    if (fallbackNet) {
      setSelectedNetworkId(fallbackNet.id);
    }
  }, [supportedNetworks, payoutWallets, selectedNetworkId]);

  const selectedNetwork = React.useMemo(
    () =>
      supportedNetworks.find((n) => n.id === selectedNetworkId) ||
      supportedNetworks.find((n) => n.isAvailableForWithdrawal !== false) ||
      supportedNetworks[0] ||
      null,
    [supportedNetworks, selectedNetworkId],
  );

  // Keep selected wallet synchronized when user switches networks
  React.useEffect(() => {
    if (!selectedNetwork) return;
    const netCode = normalizeNetCodeClient(selectedNetwork.network);
    const matching = payoutWallets.filter((w) => normalizeNetCodeClient(w.network) === netCode);
    if (matching.length === 0) {
      if (selectedWalletId) setSelectedWalletId('');
      return;
    }
    if (!matching.some((w) => w.id === selectedWalletId)) {
      const def = matching.find((w) => w.isDefault) || matching[0];
      setSelectedWalletId(def.id);
    }
  }, [selectedNetwork, payoutWallets, selectedWalletId]);

  const [sortBy, sortOrder] = String(historyFilters.sort || 'createdAt:desc').split(':');
  const historyQueryParams = React.useMemo(
    () => ({
      paginated: 1,
      page: historyFilters.page,
      limit: historyFilters.limit,
      q: debouncedSearch || undefined,
      status: historyFilters.status || undefined,
      sourceBucket: historyFilters.sourceBucket || undefined,
      dateFrom: historyFilters.dateFrom || undefined,
      dateTo: historyFilters.dateTo || undefined,
      sortBy,
      sortOrder,
    }),
    [
      historyFilters.page,
      historyFilters.limit,
      debouncedSearch,
      historyFilters.status,
      historyFilters.sourceBucket,
      historyFilters.dateFrom,
      historyFilters.dateTo,
      sortBy,
      sortOrder,
    ],
  );

  const { data: historyResp, isFetching: historyFetching } = useQuery({
    queryKey: ['my-withdrawals', historyQueryParams],
    queryFn: () => apiRequest(`/withdrawals${buildQueryString(historyQueryParams)}`),
    staleTime: 10_000,
    refetchInterval: 20_000,
    placeholderData: (prev) => prev,
  });

  const withdrawals = Array.isArray(historyResp)
    ? historyResp
    : Array.isArray(historyResp?.items)
      ? historyResp.items
      : [];
  const pagination = historyResp?.pagination || {
    page: historyFilters.page,
    limit: historyFilters.limit,
    totalRecords: withdrawals.length,
    totalPages: 1,
  };

  const handleUpdateFilter = React.useCallback((key, val) => {
    setHistoryFilters((prev) => ({
      ...prev,
      [key]: val,
      page: key === 'page' ? val : 1,
    }));
  }, []);

  const handleResetFilters = React.useCallback(() => {
    setHistoryFilters((prev) => ({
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

  const handleOpenReview = React.useCallback((draft) => {
    setSubmitError('');
    setCreatedReceipt(null);
    setPendingDraft(draft);
  }, []);

  const handleConfirmSubmit = async ({ totpCode, securityPassword, idempotencyKey }) => {
    if (!pendingDraft) return;
    setSubmitting(true);
    setSubmitError('');
    const resolvedIdemKey =
      idempotencyKey ||
      (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `wdr-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`);

    try {
      const created = await apiRequest('/withdrawals', {
        method: 'POST',
        headers: { 'Idempotency-Key': resolvedIdemKey },
        body: JSON.stringify({
          amount: pendingDraft.amount,
          sourceBucket: pendingDraft.sourceBucket,
          asset: pendingDraft.asset,
          network: pendingDraft.network,
          platformWalletId: pendingDraft.platformWalletId,
          payoutWalletId: pendingDraft.payoutWalletId,
          destinationAddress: pendingDraft.destinationAddress,
          ...(totpCode ? { totpCode } : {}),
          ...(securityPassword ? { securityPassword } : {}),
        }),
      });

      setCreatedReceipt(created);
      notifyPortfolioUpdated('withdrawal');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['withdrawal-summary'] }),
        queryClient.invalidateQueries({ queryKey: ['my-withdrawals'] }),
        queryClient.invalidateQueries({ queryKey: ['wallet-overview'] }),
        queryClient.invalidateQueries({ queryKey: ['portfolio-overview'] }),
        queryClient.invalidateQueries({ queryKey: ['portfolio-activity'] }),
        queryClient.invalidateQueries({ queryKey: ['user-ledger'] }),
      ]);
    } catch (err) {
      setSubmitError(
        err instanceof ClientApiError
          ? err.message
          : 'Failed to submit withdrawal request. Please retry.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className={styles.pageWrap}>
      <WithdrawHero summary={summary} selectedNetwork={selectedNetwork} />

      <WithdrawSummaryGrid summary={summary} loading={summaryLoading} />

      <div className={styles.mainGrid}>
        <WithdrawFormCard
          key={`wdr-form-${initialSource || 'default'}`}
          summary={summary}
          loading={summaryLoading}
          selectedNetwork={selectedNetwork}
          onSelectNetwork={(net) => setSelectedNetworkId(net.id)}
          selectedWalletId={selectedWalletId}
          onSelectWalletId={setSelectedWalletId}
          onOpenAddWallet={(netId) => {
            setAddWalletInitialNetId(netId || selectedNetwork?.id || '');
            setAddWalletOpen(true);
          }}
          onReviewSubmit={handleOpenReview}
        />

        <WithdrawHistoryCard
          summary={summary}
          withdrawals={withdrawals}
          pagination={pagination}
          loading={historyFetching}
          filters={historyFilters}
          queryParams={historyQueryParams}
          onUpdateFilter={handleUpdateFilter}
          onResetFilters={handleResetFilters}
          onSelectWithdrawal={(row) => setDetailWithdrawal(row)}
        />
      </div>

      <WithdrawRulesAndBreakdown summary={summary} selectedNetwork={selectedNetwork} />

      <WithdrawConfirmModal
        open={Boolean(pendingDraft)}
        draft={pendingDraft}
        summary={summary}
        submitting={submitting}
        submitError={submitError}
        createdReceipt={createdReceipt}
        onClose={() => {
          setPendingDraft(null);
          setCreatedReceipt(null);
          setSubmitError('');
        }}
        onConfirm={handleConfirmSubmit}
        onViewCreatedDetails={(created) => {
          setPendingDraft(null);
          setCreatedReceipt(null);
          setDetailWithdrawal(created);
        }}
      />

      {detailWithdrawal ? (
        <WithdrawDetailModal
          withdrawal={detailWithdrawal}
          reviewSlaHours={Number(summary?.reviewSlaHours ?? 24)}
          onClose={() => setDetailWithdrawal(null)}
        />
      ) : null}

      <AddEditPayoutWalletModal
        open={addWalletOpen}
        onClose={() => setAddWalletOpen(false)}
        networks={supportedNetworks}
        initialNetworkId={addWalletInitialNetId}
        me={me || { security: summary?.security }}
        onSaved={async (updatedMe, savedPayload) => {
          if (updatedMe) {
            queryClient.setQueryData(['users-me'], updatedMe);
          }
          const matchedNet = supportedNetworks.find(
            (n) =>
              normalizeNetCodeClient(n.network) === normalizeNetCodeClient(savedPayload?.network),
          );
          if (matchedNet) {
            setSelectedNetworkId(matchedNet.id);
          }
          await Promise.all([
            queryClient.invalidateQueries({ queryKey: ['withdrawal-summary'] }),
            queryClient.invalidateQueries({ queryKey: ['users-me'] }),
          ]);
        }}
      />
    </div>
  );
}
