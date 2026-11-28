'use client';

import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiRequest } from '../../../lib/api';
import { PortfolioHero } from './components/PortfolioHero';
import { PortfolioKpiGrid } from './components/PortfolioKpiGrid';
import { InvestmentPerformanceChart } from './components/InvestmentPerformanceChart';
import { PortfolioAllocationPanel } from './components/PortfolioAllocationPanel';
import { DashboardInvestmentsSection } from './components/DashboardInvestmentsSection';
import { UpcomingMaturitiesCard } from './components/UpcomingMaturitiesCard';
import { DailyYieldSummaryCard } from './components/DailyYieldSummaryCard';
import { RecentActivityPanel } from './components/RecentActivityPanel';
import { DashboardSkeleton, PortfolioErrorBanner } from './components/PortalFeedbackStates';

export default function CustomerDashboardPage() {
  const [range, setRange] = React.useState('30d');
  const [activityFilter, setActivityFilter] = React.useState('all');

  const {
    data: overview,
    isLoading: overviewLoading,
    isError: overviewError,
    error: overviewErrorObj,
    refetch: refetchOverview,
    isFetching: overviewFetching,
  } = useQuery({
    queryKey: ['portfolio-overview'],
    queryFn: ({ signal }) => apiRequest('/portfolio/overview', { signal }),
    refetchInterval: () =>
      typeof document !== 'undefined' && document.visibilityState === 'visible' ? 60_000 : false,
  });

  const { data: performance, isFetching: perfFetching } = useQuery({
    queryKey: ['portfolio-performance', range],
    queryFn: ({ signal }) => apiRequest(`/portfolio/performance?range=${range}`, { signal }),
    placeholderData: (prev) => prev,
    enabled: !overviewError,
  });

  const { data: activity, isFetching: activityFetching } = useQuery({
    queryKey: ['portfolio-activity', activityFilter],
    queryFn: ({ signal }) =>
      apiRequest(`/portfolio/activity?filter=${activityFilter}&limit=5`, { signal }),
    placeholderData: (prev) => prev,
    enabled: !overviewError,
  });

  const handleRangeChange = React.useCallback((nextRange) => {
    setRange(nextRange);
  }, []);

  const handleFilterChange = React.useCallback((nextFilter) => {
    setActivityFilter(nextFilter);
  }, []);

  if (overviewLoading && !overview) {
    return <DashboardSkeleton />;
  }

  if (overviewError && !overview) {
    return (
      <div className="space-y-5">
        <PortfolioErrorBanner
          message={overviewErrorObj?.message}
          onRetry={() => refetchOverview()}
          retrying={overviewFetching}
        />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {overviewError ? (
        <PortfolioErrorBanner
          message={overviewErrorObj?.message}
          onRetry={() => refetchOverview()}
          retrying={overviewFetching}
        />
      ) : null}

      {/* Row 1: Portfolio Overview Hero */}
      <PortfolioHero overview={overview} />

      {/* Row 2: 6 Clean Financial Summary Cards */}
      <PortfolioKpiGrid overview={overview} />

      {/* Row 3: Investment Performance Chart (8 cols) + Portfolio Allocation (4 cols) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="lg:col-span-8">
          <InvestmentPerformanceChart
            performance={performance}
            range={range}
            onRangeChange={handleRangeChange}
            isFetching={perfFetching}
          />
        </div>

        <div className="lg:col-span-4">
          <PortfolioAllocationPanel overview={overview} />
        </div>
      </div>

      {/* Row 4: Dedicated My Investments Section */}
      <DashboardInvestmentsSection overview={overview} />

      {/* Row 5: Upcoming Maturities & Daily Yield Summary */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <UpcomingMaturitiesCard overview={overview} />
        <DailyYieldSummaryCard overview={overview} />
      </div>

      {/* Row 6: Unified Recent Activity (5 items) */}
      <RecentActivityPanel
        activity={activity}
        filter={activityFilter}
        onFilterChange={handleFilterChange}
        isFetching={activityFetching}
      />
    </div>
  );
}
