'use client';

import * as React from 'react';
import Link from 'next/link';
import { ArrowDownToLine, Coins } from 'lucide-react';
import { Button } from '@navrix/ui';

export function InvestmentsHeader() {
  return (
    <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <div className="text-[11px] font-bold uppercase tracking-widest text-amber-400">
          My Investments
        </div>
        <h1 className="mt-0.5 text-xl sm:text-2xl font-extrabold tracking-tight text-slate-50">
          Investment Portfolio &amp; Positions
        </h1>
        <p className="mt-1 text-xs sm:text-sm text-slate-400">
          Track your active investments, settled earnings, maturity timelines, and overall portfolio
          performance. Investment plans are managed on the{' '}
          <Link href="/plans" className="font-semibold text-amber-400 hover:underline">
            Investment Plans
          </Link>{' '}
          page.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2 shrink-0">
        <Link href="/interest-history">
          <Button variant="secondary" size="sm">
            <Coins className="h-4 w-4 text-amber-400" />
            <span>Yield History</span>
          </Button>
        </Link>
        <Link href="/deposit">
          <Button variant="gold" size="sm">
            <ArrowDownToLine className="h-4 w-4" />
            <span>Deposit USDT</span>
          </Button>
        </Link>
      </div>
    </header>
  );
}
