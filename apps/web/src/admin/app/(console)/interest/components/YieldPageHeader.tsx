'use client';

import * as React from 'react';
import { CalendarCheck2, Play, RefreshCw } from 'lucide-react';
import { Button } from '@navrix/ui';
import styles from '../interest.module.css';

interface YieldPageHeaderProps {
  isRefreshing: boolean;
  maturityPending: boolean;
  sweepPending: boolean;
  onRefresh: () => void;
  onOpenMaturityModal: () => void;
  onOpenSweepModal: () => void;
}

export function YieldPageHeader({
  isRefreshing,
  maturityPending,
  sweepPending,
  onRefresh,
  onOpenMaturityModal,
  onOpenSweepModal,
}: YieldPageHeaderProps) {
  return (
    <section className={styles.heroBanner}>
      <div className="min-w-0 flex-1">
        <h1 className="text-lg sm:text-xl font-bold tracking-tight text-slate-50">
          Automated Yield Management
        </h1>
        <p className="mt-0.5 text-xs sm:text-sm text-slate-400">
          Monitor scheduled investment returns, yield distributions, funding coverage, maturities
          and execution activity.
        </p>
      </div>

      <div className="flex w-full flex-wrap items-center gap-2 lg:w-auto lg:shrink-0">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onRefresh}
          disabled={isRefreshing}
        >
          <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
          <span>Refresh Data</span>
        </Button>

        <Button
          type="button"
          variant="secondary"
          size="sm"
          isLoading={maturityPending}
          onClick={onOpenMaturityModal}
        >
          <CalendarCheck2 className="h-3.5 w-3.5 text-amber-400" />
          <span>Process Maturities</span>
        </Button>

        <Button
          type="button"
          variant="gold"
          size="sm"
          isLoading={sweepPending}
          onClick={onOpenSweepModal}
        >
          <Play className="h-3.5 w-3.5" />
          <span>Run Due Yield Sweep</span>
        </Button>
      </div>
    </section>
  );
}
