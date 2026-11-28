'use client';

import * as React from 'react';
import { Settings, Sparkles, User, Wallet } from 'lucide-react';

export const SETTINGS_TABS = [
  {
    id: 'wallet',
    label: 'Payout Wallet',
    title: 'Payout Wallet',
    subtitle: 'Manage your registered BNB Smart Chain (BEP-20) withdrawal destination.',
    icon: Wallet,
  },
  {
    id: 'profile',
    label: 'Profile & Security',
    title: 'Profile & Security',
    subtitle: 'Manage your personal information, account preferences, and update your password.',
    icon: User,
  },
  {
    id: 'tutorial',
    label: 'Tutorial Mode',
    title: 'Tutorial Mode',
    subtitle: 'Replay the platform walkthrough or configure first-login guided tips.',
    icon: Sparkles,
  },
];

export function SettingsTabsHeader({ activeTabId, onSelectTab, walletActive, tutorialDone }) {
  const activeTab = SETTINGS_TABS.find((t) => t.id === activeTabId) || SETTINGS_TABS[1];

  return (
    <header className="space-y-4">
      <div className="flex items-start gap-3">
        <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-amber-400/25 bg-amber-500/10 text-amber-400">
          <Settings className="h-5 w-5" />
        </div>
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-50">
            {activeTab.title}
          </h1>
          <p className="mt-0.5 text-xs sm:text-sm text-slate-400">{activeTab.subtitle}</p>
        </div>
      </div>

      {/* 3-Tab Segmented Navigation */}
      <nav
        aria-label="Account settings tabs"
        role="tablist"
        className="grid grid-cols-3 gap-1.5 rounded-2xl border border-white/[0.08] bg-[#0e1118] p-1.5"
      >
        {SETTINGS_TABS.map((tab) => {
          const Icon = tab.icon;
          const isCurrent = tab.id === activeTab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isCurrent}
              onClick={() => onSelectTab(tab.id)}
              className={`flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 rounded-xl px-1.5 sm:px-3 py-2 sm:py-2.5 text-[11px] sm:text-sm font-semibold text-center leading-tight transition-all cursor-pointer ${
                isCurrent
                  ? 'border border-amber-400/70 bg-amber-500/[0.09] text-amber-300 shadow-xs'
                  : 'border border-transparent text-slate-400 hover:bg-white/[0.03] hover:text-slate-100'
              }`}
            >
              <Icon
                className={`h-4 w-4 shrink-0 ${isCurrent ? 'text-amber-400' : 'text-slate-400'}`}
              />
              <span>{tab.label}</span>
              {tab.id === 'wallet' && walletActive ? (
                <span
                  className="hidden sm:inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400"
                  title="Wallet registered"
                />
              ) : null}
              {tab.id === 'tutorial' && tutorialDone ? (
                <span
                  className="hidden sm:inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400"
                  title="Walkthrough completed"
                />
              ) : null}
            </button>
          );
        })}
      </nav>
    </header>
  );
}
