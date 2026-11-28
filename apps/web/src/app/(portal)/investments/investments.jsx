'use client';

import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertCircle } from 'lucide-react';
import { Button } from '@navrix/ui';
import { apiRequest } from '../../../lib/api';
import { buildQueryString, useDebouncedValue } from '../../../components/TableControls';
import { InvestmentsHeader } from './components/InvestmentsHeader';
import { InvestmentsKpiGrid } from './components/InvestmentsKpiGrid';
import { InvestmentPositionsGrid } from './components/InvestmentPositionsGrid';
import { AllInvestmentsTable } from './components/AllInvestmentsTable';
import styles from './investments.module.css';

const LazyInvestmentTrajectoryChart = React.lazy(() =>
  import('./components/InvestmentTrajectoryChart').then((m) => ({
    default: m.InvestmentTrajectoryChart,
  })),
);

const LazyInvestmentDetailModal = React.lazy(() =>
  import('./components/InvestmentDetailModal').then((m) => ({
    default: m.InvestmentDetailModal,
  })),
);

export default function InvestmentsPage() {
  const [chartRange, setChartRange] = React.useState('30d');
  const [chartDateFrom, setChartDateFrom] = React.useState('');
  const [chartDateTo, setChartDateTo] = React.useState('');

  const [selectedInvestment, setSelectedInvestment] = React.useState(null);

  const [filters, setFilters] = React.useState({
    page: 1,
    limit: 10,
    search: '',
    status: '',
    dateFrom: '',
    dateTo: '',
    sort: 'createdAt:desc',
  });

  const debouncedSearch = useDebouncedValue(filters.search, 300);

  const { data: wallet } = useQuery({
    queryKey: ['wallet-overview'],
    queryFn: () => apiRequest('/wallet'),
    staleTime: 15_000,
  });

  const summaryParams = React.useMemo(
    () => ({
      range: chartDateFrom ? 'custom' : chartRange,
      dateFrom: chartDateFrom || undefined,
      dateTo: chartDateTo || undefined,
    }),
    [chartRange, chartDateFrom, chartDateTo],
  );

  const {
    data: portfolio,
    isLoading: portfolioLoading,
    error: portfolioError,
    refetch: refetchPortfolio,
  } = useQuery({
    queryKey: ['my-portfolio-summary', summaryParams],
    queryFn: () => apiRequest(`/investments/portfolio-summary${buildQueryString(summaryParams)}`),
    staleTime: 15_000,
    placeholderData: (prev) => prev,
  });

  const [sortBy, sortOrder] = filters.sort.split(':');
  const tableParams = React.useMemo(
    () => ({
      paginated: 1,
      page: filters.page,
      limit: filters.limit,
      q: debouncedSearch || undefined,
      status: filters.status || undefined,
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
      filters.dateFrom,
      filters.dateTo,
      sortBy,
      sortOrder,
    ],
  );

  const {
    data: investmentsResp,
    isFetching: investmentsLoading,
    error: invError,
    refetch: refetchInvestments,
  } = useQuery({
    queryKey: ['my-investments', tableParams],
    queryFn: () => apiRequest(`/investments${buildQueryString(tableParams)}`),
    placeholderData: (prev) => prev,
  });

  const investments = Array.isArray(investmentsResp)
    ? investmentsResp
    : investmentsResp?.items || [];
  const pagination = investmentsResp?.pagination || {
    page: filters.page,
    limit: filters.limit,
    totalRecords: investments.length,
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
      dateFrom: '',
      dateTo: '',
      sort: 'createdAt:desc',
    }));
  }, []);

  const hasError = Boolean(portfolioError || invError);

  return (
    <div className={styles.pageContainer}>
      <InvestmentsHeader />

      {hasError ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-500/35 bg-rose-500/10 p-4 text-xs text-rose-200">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 text-rose-400 shrink-0" />
            <span>Some investment metrics could not be loaded.</span>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              void refetchPortfolio();
              void refetchInvestments();
            }}
          >
            Retry
          </Button>
        </div>
      ) : null}

      <InvestmentsKpiGrid portfolio={portfolio} wallet={wallet} loading={portfolioLoading} />

      <React.Suspense
        fallback={<div className={`${styles.panel} h-[280px] animate-pulse bg-white/[0.03]`} />}
      >
        <LazyInvestmentTrajectoryChart
          series={portfolio?.performanceSeries || []}
          range={chartRange}
          dateFrom={chartDateFrom}
          dateTo={chartDateTo}
          loading={portfolioLoading}
          onSelectRange={setChartRange}
          onChangeCustomDates={(from, to) => {
            setChartDateFrom(from);
            setChartDateTo(to);
          }}
        />
      </React.Suspense>

      <InvestmentPositionsGrid
        investments={investments}
        loading={investmentsLoading}
        onSelectInvestment={setSelectedInvestment}
      />

      <AllInvestmentsTable
        investments={investments}
        pagination={pagination}
        loading={investmentsLoading}
        filters={filters}
        queryParams={tableParams}
        onUpdateFilter={handleUpdateFilter}
        onResetFilters={handleResetFilters}
        onSelectInvestment={setSelectedInvestment}
      />

      {selectedInvestment ? (
        <React.Suspense fallback={null}>
          <LazyInvestmentDetailModal
            investment={selectedInvestment}
            onClose={() => setSelectedInvestment(null)}
          />
        </React.Suspense>
      ) : null}
    </div>
  );
}
