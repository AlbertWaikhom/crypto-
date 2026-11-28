'use client';
import * as React from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Bell,
  ChevronDown,
  FileText,
  LogOut,
  Menu,
  Search,
  Settings,
  ShieldCheck,
  TrendingUp,
  User,
  X,
} from 'lucide-react';
import { BRAND_CONFIG } from '@navrix/config';
import { cn } from '@navrix/ui';
import { apiRequest } from '../lib/api';
import { useDebouncedValue } from './TableControls';
import styles from './portal-header.module.css';

function resolvePortalTitle(pathname) {
  if (pathname.startsWith('/plans')) {
    return {
      title: 'Investment Plans',
      subtitle: 'Period-based allocation options & transparent return terms',
    };
  }
  if (pathname.startsWith('/investments')) {
    return {
      title: 'My Investments',
      subtitle: 'Active investment positions, daily yield schedules & maturity tracking',
    };
  }
  if (pathname.startsWith('/interest-history')) {
    return {
      title: 'Yield History',
      subtitle: 'Recorded daily yield allocations and adjustments',
    };
  }
  if (pathname.startsWith('/deposit')) {
    return {
      title: 'Deposit USDT',
      subtitle: 'Fund your investment wallet securely via BEP-20 USDT',
    };
  }
  if (pathname.startsWith('/withdraw')) {
    return {
      title: 'Withdraw USDT',
      subtitle: 'Withdraw available principal and settled earnings',
    };
  }
  if (pathname.startsWith('/transactions')) {
    return {
      title: 'Transaction History',
      subtitle: 'Complete searchable financial activity and balance records',
    };
  }
  if (pathname.startsWith('/statements')) {
    return {
      title: 'Account Statements',
      subtitle: 'Download filtered PDF portfolio and transaction statements',
    };
  }
  if (pathname.startsWith('/markets')) {
    return {
      title: 'Market Overview',
      subtitle: 'Optional live cryptocurrency market feed and price reference',
    };
  }
  if (pathname.startsWith('/referrals')) {
    return {
      title: 'Refer & Earn',
      subtitle: 'Invite partners and track referral rewards',
    };
  }
  if (pathname.startsWith('/notifications')) {
    return {
      title: 'Notifications',
      subtitle: 'Yield allocations, maturity releases & account updates',
    };
  }
  if (pathname.startsWith('/profile') || pathname.startsWith('/settings')) {
    return {
      title: 'Settings',
      subtitle: 'Account details, payout wallet and preferences',
    };
  }
  if (pathname.startsWith('/security')) {
    return {
      title: 'Security',
      subtitle: 'Two-factor protection, password & active sessions',
    };
  }
  return {
    title: 'Investment Portfolio',
    subtitle: 'Track, grow and manage your investments in one place.',
  };
}

function getInitials(name) {
  const clean = String(name || 'N').trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return clean.slice(0, 2).toUpperCase();
}

export function PortalHeader({ pathname, unreadCount, user, onOpenMobileNav, onSignOut }) {
  const router = useRouter();
  const meta = resolvePortalTitle(pathname);

  const [searchTerm, setSearchTerm] = React.useState('');
  const [searchFocused, setSearchFocused] = React.useState(false);
  const [searchResults, setSearchResults] = React.useState(null);
  const [searchLoading, setSearchLoading] = React.useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = React.useState(false);

  const debouncedQuery = useDebouncedValue(searchTerm, 250);
  const searchInputRef = React.useRef(null);
  const searchWrapRef = React.useRef(null);
  const accountMenuRef = React.useRef(null);

  // Close menus on route navigation
  React.useEffect(() => {
    setSearchFocused(false);
    setAccountMenuOpen(false);
  }, [pathname]);

  // Keyboard shortcut Ctrl+K / Cmd+K for global search
  React.useEffect(() => {
    const onKeyDown = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
        setSearchFocused(true);
      } else if (e.key === 'Escape') {
        setSearchFocused(false);
        setAccountMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Click outside listeners
  React.useEffect(() => {
    const onPointerDown = (e) => {
      if (searchWrapRef.current && !searchWrapRef.current.contains(e.target)) {
        setSearchFocused(false);
      }
      if (accountMenuRef.current && !accountMenuRef.current.contains(e.target)) {
        setAccountMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, []);

  // Debounced live search with AbortController to cancel stale requests
  React.useEffect(() => {
    const q = debouncedQuery.trim();
    if (!q) {
      setSearchResults(null);
      setSearchLoading(false);
      return;
    }

    const controller = new AbortController();
    setSearchLoading(true);

    apiRequest(`/portfolio/search?q=${encodeURIComponent(q)}`, { signal: controller.signal })
      .then((res) => {
        if (!controller.signal.aborted) {
          setSearchResults(res);
          setSearchLoading(false);
        }
      })
      .catch((err) => {
        if (err?.name === 'AbortError' || controller.signal.aborted) return;
        setSearchLoading(false);
      });

    return () => controller.abort();
  }, [debouncedQuery]);

  const flattenedResults = React.useMemo(() => {
    if (!searchResults) return [];
    const groups = [
      { category: 'Plans', items: searchResults.plans || [] },
      { category: 'Investments', items: searchResults.investments || [] },
      { category: 'Deposits', items: searchResults.deposits || [] },
      { category: 'Withdrawals', items: searchResults.withdrawals || [] },
      { category: 'Yield History', items: searchResults.yields || [] },
    ];
    return groups.filter((g) => g.items.length > 0);
  }, [searchResults]);

  const initials = getInitials(user?.name);

  return (
    <header className={styles.header}>
      <div className={styles.left}>
        <button
          type="button"
          onClick={onOpenMobileNav}
          className={styles.mobileMenuBtn}
          aria-label="Open navigation menu"
        >
          <Menu className="h-4 w-4" />
        </button>

        <Link href="/dashboard" className={styles.mobileLogo}>
          <Image src="/brand/logo-mark.png" alt={BRAND_CONFIG.name} width={22} height={22} />
        </Link>

        <div className={styles.titleBlock}>
          <h1 className={styles.pageTitle}>{meta.title}</h1>
          <p className={styles.pageSub}>{meta.subtitle}</p>
        </div>
      </div>

      <div className={styles.right}>
        {/* Global Search */}
        <div ref={searchWrapRef} className={styles.searchWrap}>
          <Search className="h-3.5 w-3.5 text-slate-400 shrink-0" />
          <input
            ref={searchInputRef}
            type="text"
            value={searchTerm}
            onFocus={() => setSearchFocused(true)}
            onChange={(e) => {
              setSearchTerm(e.target.value);
              setSearchFocused(true);
            }}
            placeholder="Search investments, plans, transactions..."
            className={styles.searchInput}
            aria-label="Search investments, plans, and transactions"
          />
          {searchTerm ? (
            <button
              type="button"
              onClick={() => {
                setSearchTerm('');
                setSearchResults(null);
              }}
              className="text-slate-400 hover:text-slate-200"
              aria-label="Clear search"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : (
            <kbd className={styles.kbdHint}>Ctrl K</kbd>
          )}

          {searchFocused && (searchTerm.trim().length > 0 || searchLoading) ? (
            <div className={styles.searchDropdown}>
              {searchLoading ? (
                <div className="px-3 py-3 text-xs text-slate-400">
                  Searching portfolio records...
                </div>
              ) : flattenedResults.length === 0 ? (
                <div className="px-3 py-3 text-xs text-slate-400">
                  No matching plans, investments, or transactions for &ldquo;{searchTerm}&rdquo;.
                </div>
              ) : (
                flattenedResults.map((grp) => (
                  <div key={grp.category} className="border-b border-white/5 last:border-none py-1">
                    <div className="px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      {grp.category}
                    </div>
                    {grp.items.map((item) => (
                      <button
                        key={`${grp.category}-${item.uid}`}
                        type="button"
                        onClick={() => {
                          setSearchFocused(false);
                          setSearchTerm('');
                          router.push(item.href);
                        }}
                        className={styles.searchResultRow}
                      >
                        <span className="truncate text-xs font-semibold text-slate-100">
                          {item.title}
                        </span>
                        <span className="truncate text-[11px] text-slate-400">{item.subtitle}</span>
                      </button>
                    ))}
                  </div>
                ))
              )}
            </div>
          ) : null}
        </div>

        {/* Notifications */}
        <Link href="/notifications" className={styles.iconBtn} aria-label="Notifications">
          <Bell className="h-4 w-4" />
          {unreadCount > 0 ? (
            <span className={styles.badge}>{unreadCount > 9 ? '9+' : unreadCount}</span>
          ) : null}
        </Link>

        {/* Account Profile Dropdown */}
        <div ref={accountMenuRef} className="relative">
          <button
            type="button"
            onClick={() => setAccountMenuOpen((prev) => !prev)}
            className={styles.profileTrigger}
            aria-expanded={accountMenuOpen}
            aria-label="Open account menu"
          >
            <span className={styles.headerAvatar}>{initials}</span>
            <span className="hidden xl:flex flex-col items-start text-left">
              <span className="text-xs font-semibold text-slate-100 leading-tight max-w-[110px] truncate">
                {user?.name || 'Investor'}
              </span>
              <span className="text-[10px] text-amber-400/90 font-mono leading-tight">
                {user?.uid || 'USR-000000'}
              </span>
            </span>
            <ChevronDown
              className={cn(
                'h-3.5 w-3.5 text-slate-400 transition-transform duration-150',
                accountMenuOpen && 'rotate-180',
              )}
            />
          </button>

          {accountMenuOpen && (
            <div className={styles.accountDropdown}>
              <div className="px-3 py-2.5 border-b border-white/10">
                <div className="text-xs font-semibold text-slate-100 truncate">{user?.name}</div>
                <div className="text-[11px] text-slate-400 truncate">{user?.email}</div>
                <div className="mt-1 font-mono text-[10px] text-amber-400">
                  Account ID: {user?.uid || 'USR-000000'}
                </div>
              </div>

              <div className="py-1">
                <Link
                  href="/settings"
                  onClick={() => setAccountMenuOpen(false)}
                  className={styles.dropdownItem}
                >
                  <Settings className="h-3.5 w-3.5 text-slate-400" />
                  <span>Account Settings</span>
                </Link>
                <Link
                  href="/security"
                  onClick={() => setAccountMenuOpen(false)}
                  className={styles.dropdownItem}
                >
                  <ShieldCheck className="h-3.5 w-3.5 text-slate-400" />
                  <span>Security &amp; Sessions</span>
                </Link>
                <Link
                  href="/statements"
                  onClick={() => setAccountMenuOpen(false)}
                  className={styles.dropdownItem}
                >
                  <FileText className="h-3.5 w-3.5 text-slate-400" />
                  <span>Account Statements</span>
                </Link>
                <Link
                  href="/markets"
                  onClick={() => setAccountMenuOpen(false)}
                  className={styles.dropdownItem}
                >
                  <TrendingUp className="h-3.5 w-3.5 text-slate-400" />
                  <span>Market Overview</span>
                </Link>
              </div>

              <div className="border-t border-white/10 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setAccountMenuOpen(false);
                    onSignOut?.();
                  }}
                  className={cn(styles.dropdownItem, 'w-full text-rose-400! hover:bg-rose-500/10!')}
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Sign Out</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
