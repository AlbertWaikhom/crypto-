'use client';

import * as React from 'react';
import { LiveMarketStation } from '../../../components/LiveMarketStation';

export default function MarketOverviewPage() {
  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-white/[0.07] bg-[#0e1118] px-5 py-3.5 text-xs text-slate-400">
        Optional live cryptocurrency market feed for reference only. Your investment plans, daily
        yield allocations, and portfolio balances operate independently of crypto spot price ticks.
      </div>
      <div className="min-h-[420px]">
        <LiveMarketStation />
      </div>
    </div>
  );
}
