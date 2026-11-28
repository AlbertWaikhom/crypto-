'use client';

import * as React from 'react';
import { FileText, Share2, Users } from 'lucide-react';
import { Button } from '@navrix/ui';

export function ReferralsHeader({ onOpenRules, onShareLink }) {
  return (
    <header className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-start gap-3">
        <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-amber-400/25 bg-amber-500/10 text-amber-400">
          <Users className="h-5 w-5" />
        </div>
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-50">
            Refer &amp; Earn
          </h1>
          <p className="mt-0.5 text-xs sm:text-sm text-slate-400">
            Earn commission rewards up to 10 levels from your network&apos;s investments.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2.5 shrink-0">
        <Button type="button" variant="outline" size="sm" onClick={onOpenRules}>
          <FileText className="h-3.5 w-3.5 text-slate-300" />
          Program Rules
        </Button>
        <Button
          type="button"
          size="sm"
          onClick={onShareLink}
          className="bg-gradient-to-r from-[#f5b82e] to-[#d99b1e] text-[#090b10] font-semibold hover:brightness-105 border-0"
        >
          <Share2 className="h-3.5 w-3.5" />
          Share Referral Link
        </Button>
      </div>
    </header>
  );
}
