'use client';

import * as React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { Button } from '@navrix/ui';

export function DashboardSkeleton() {
  return (
    <div className="space-y-5 animate-pulse" aria-label="Loading portfolio overview">
      <div className="h-[144px] w-full rounded-2xl border border-white/[0.06] bg-[#0e1118]" />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {Array.from({ length: 6 }).map((_, idx) => (
          <div key={idx} className="h-[92px] rounded-xl border border-white/[0.06] bg-[#0e1118]" />
        ))}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="h-[370px] rounded-2xl border border-white/[0.06] bg-[#0e1118] lg:col-span-8" />
        <div className="h-[370px] rounded-2xl border border-white/[0.06] bg-[#0e1118] lg:col-span-4" />
      </div>

      <div className="h-[260px] w-full rounded-2xl border border-white/[0.06] bg-[#0e1118]" />
    </div>
  );
}

export function PortfolioErrorBanner({ message, onRetry, retrying = false }) {
  return (
    <div
      role="alert"
      className="flex flex-col gap-3 rounded-2xl border border-rose-500/30 bg-rose-950/20 p-5 sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="flex items-start gap-3">
        <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-500/15 text-rose-400">
          <AlertTriangle className="h-4 w-4" />
        </span>
        <div>
          <h3 className="text-sm font-bold text-rose-200">
            Unable to load confirmed portfolio data
          </h3>
          <p className="mt-0.5 text-xs text-rose-200/80">
            {message ||
              'Your connection was interrupted or the service is temporarily unavailable.'}
          </p>
        </div>
      </div>

      {onRetry ? (
        <Button type="button" variant="outline" size="sm" onClick={onRetry} isLoading={retrying}>
          <RefreshCw className="h-3.5 w-3.5" />
          <span>Retry</span>
        </Button>
      ) : null}
    </div>
  );
}
