'use client';

import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@navrix/ui';
import { apiRequest } from '../../../lib/api';
import { useToast } from '../../../components/ToastProvider';
import { buildQueryString, useDebouncedValue } from '../../../components/TableControls';
import { ReferralsHeader } from './components/ReferralsHeader';
import { ReferralsKpiGrid } from './components/ReferralsKpiGrid';
import { ReferralLinkBanner } from './components/ReferralLinkBanner';
import { CommissionAndCalculator } from './components/CommissionAndCalculator';
import { MyNetworkOverview } from './components/MyNetworkOverview';
import { ReferralHistoryTable } from './components/ReferralHistoryTable';
import { ProgramRulesModal } from './components/ProgramRulesModal';
import styles from './referrals.module.css';

export default function ReferralsPage() {
  const toast = useToast();

  const [rulesOpen, setRulesOpen] = React.useState(false);
  const [qrOpen, setQrOpen] = React.useState(false);

  const [histPage, setHistPage] = React.useState(1);
  const [histLimit, setHistLimit] = React.useState(10);
  const [searchInput, setSearchInput] = React.useState('');
  const debouncedSearch = useDebouncedValue(searchInput, 300);
  const [levelFilter, setLevelFilter] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState('');

  React.useEffect(() => {
    setHistPage(1);
  }, [debouncedSearch, levelFilter, statusFilter]);

  const {
    data: overview,
    isLoading: overviewLoading,
    error: overviewError,
  } = useQuery({
    queryKey: ['referrals-overview'],
    queryFn: () => apiRequest('/referrals/overview'),
    staleTime: 30_000,
  });

  const histQueryParams = React.useMemo(
    () => ({
      paginated: 1,
      page: histPage,
      limit: histLimit,
      q: debouncedSearch || undefined,
      level: levelFilter || undefined,
      status: statusFilter || undefined,
      sortBy: 'createdAt',
      sortOrder: 'desc',
    }),
    [histPage, histLimit, debouncedSearch, levelFilter, statusFilter],
  );

  const { data: histResponse, isLoading: histLoading } = useQuery({
    queryKey: ['referrals-history', histQueryParams],
    queryFn: () => apiRequest(`/referrals/history${buildQueryString(histQueryParams)}`),
    placeholderData: (prev) => prev,
  });

  const histItems = histResponse?.items || [];
  const histPagination = histResponse?.pagination || {
    page: histPage,
    limit: histLimit,
    totalRecords: histItems.length,
    totalPages: 1,
  };

  const resolvedReferralLink = React.useMemo(() => {
    const raw = overview?.referralLink || '';
    if (!raw || typeof window === 'undefined') return raw;
    if (window.location.protocol === 'https:' && raw.startsWith('http://')) {
      return `https://${raw.slice('http://'.length)}`;
    }
    return raw;
  }, [overview?.referralLink]);

  const copyToClipboard = React.useCallback(
    async (text, successTitle, successDesc) => {
      if (!text) return;
      try {
        await navigator.clipboard.writeText(text);
        toast.success(successTitle, successDesc);
      } catch {
        toast.error('Copy Failed', 'Please copy the text manually.');
      }
    },
    [toast],
  );

  const handleCopyLink = React.useCallback(() => {
    copyToClipboard(
      resolvedReferralLink,
      'Referral Link Copied',
      'Share your link to earn up to 10 levels of commission.',
    );
  }, [copyToClipboard, resolvedReferralLink]);

  const handleCopyCode = React.useCallback(() => {
    copyToClipboard(
      overview?.referralCode,
      'Referral Code Copied',
      'New investors can enter this code at registration.',
    );
  }, [copyToClipboard, overview?.referralCode]);

  const handleShareLink = React.useCallback(async () => {
    const link = resolvedReferralLink;
    if (!link) return;
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title: 'Join Navrix Investment Platform',
          text: `Register on Navrix with my referral code ${overview?.referralCode || ''}:`,
          url: link,
        });
        return;
      } catch (err) {
        if (err?.name === 'AbortError') return;
      }
    }
    handleCopyLink();
  }, [handleCopyLink, overview?.referralCode, resolvedReferralLink]);

  const handleUpdateFilter = React.useCallback((key, value) => {
    if (key === 'search') setSearchInput(value);
    else if (key === 'level') setLevelFilter(value);
    else if (key === 'status') setStatusFilter(value);
  }, []);

  const handleResetFilters = React.useCallback(() => {
    setSearchInput('');
    setLevelFilter('');
    setStatusFilter('');
    setHistPage(1);
  }, []);

  if (overviewLoading) {
    return (
      <div className={styles.pageWrap}>
        <div className="h-14 rounded-xl bg-white/[0.04] animate-pulse" />
        <div className={styles.kpiGrid}>
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-32 rounded-xl bg-white/[0.04] animate-pulse" />
          ))}
        </div>
        <div className="h-28 rounded-xl bg-white/[0.04] animate-pulse" />
        <div className={styles.midGrid}>
          <div className="h-64 rounded-xl bg-white/[0.04] animate-pulse" />
          <div className="h-64 rounded-xl bg-white/[0.04] animate-pulse" />
        </div>
      </div>
    );
  }

  if (overviewError) {
    return (
      <div className={styles.pageWrap}>
        <div className={`${styles.card} p-6 text-center text-sm text-rose-300`}>
          Unable to load referral program details: {overviewError.message}
        </div>
      </div>
    );
  }

  return (
    <div className={styles.pageWrap}>
      <ReferralsHeader onOpenRules={() => setRulesOpen(true)} onShareLink={handleShareLink} />

      <ReferralsKpiGrid overview={overview} />

      <ReferralLinkBanner
        referralLink={resolvedReferralLink}
        referralCode={overview?.referralCode}
        onCopyLink={handleCopyLink}
        onCopyCode={handleCopyCode}
        onOpenQr={() => setQrOpen(true)}
      />

      <CommissionAndCalculator />

      <MyNetworkOverview
        breakdown={overview?.breakdown || []}
        hierarchy={overview?.hierarchy || []}
      />

      <ReferralHistoryTable
        items={histItems}
        pagination={histPagination}
        loading={histLoading}
        filters={{ search: searchInput, level: levelFilter, status: statusFilter }}
        queryParams={histQueryParams}
        onUpdateFilter={handleUpdateFilter}
        onResetFilters={handleResetFilters}
        onPageChange={setHistPage}
        onLimitChange={(nextLim) => {
          setHistLimit(nextLim);
          setHistPage(1);
        }}
      />

      <ProgramRulesModal open={rulesOpen} onClose={() => setRulesOpen(false)} />

      {qrOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setQrOpen(false);
          }}
        >
          <div className="w-full max-w-sm rounded-2xl border border-white/10 bg-[#0e1118] p-6 text-center shadow-2xl">
            <h3 className="text-base font-bold text-slate-50">Scan Referral QR Code</h3>
            <p className="mt-1 text-xs text-slate-400">
              Referral Code:{' '}
              <strong className="font-mono text-amber-300">{overview?.referralCode}</strong>
            </p>
            <div className="mx-auto my-4 inline-flex rounded-xl bg-white p-3">
              <img
                src={`https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(
                  resolvedReferralLink || '',
                )}`}
                alt="Referral QR Code"
                className="h-44 w-44"
              />
            </div>
            <div className="flex gap-2">
              <Button type="button" size="sm" className="flex-1" onClick={handleCopyLink}>
                Copy Link
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={() => setQrOpen(false)}>
                Close
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
