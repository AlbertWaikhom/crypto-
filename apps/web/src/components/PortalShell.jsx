'use client';
import * as React from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Bell,
  Briefcase,
  Coins,
  FileText,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  Share2,
  TrendingUp,
  X,
} from 'lucide-react';
import { BRAND_CONFIG } from '@navrix/config';
import { isAdminRole, isMasterAdminRole } from '@navrix/types';
import { Button, cn, MobileDock } from '@navrix/ui';
import { useUiStore } from '../store/ui-store';
import { apiRequest } from '../lib/api';
import { usePortfolioRealtimeSync } from '../lib/portfolio-events';
import { PortalHeader } from './PortalHeader';
import { InteractiveTutorialTour } from './InteractiveTutorialTour';
import { SignOutConfirmModal } from './SignOutConfirmModal';
import { ErrorBoundary } from './ErrorBoundary';
import styles from './portal-shell.module.css';

const NAV_GROUPS = [
  {
    heading: 'Portfolio',
    items: [
      {
        href: '/dashboard',
        label: 'Investment Portfolio',
        icon: LayoutDashboard,
        tourId: 'nav-dashboard',
      },
      { href: '/plans', label: 'Investment Plans', icon: TrendingUp, tourId: 'nav-plans' },
      { href: '/investments', label: 'My Investments', icon: Briefcase, tourId: 'nav-investments' },
      { href: '/interest-history', label: 'Yield History', icon: Coins, tourId: 'nav-yield' },
    ],
  },
  {
    heading: 'Wallet & Transactions',
    items: [
      { href: '/deposit', label: 'Deposit USDT', icon: ArrowDownToLine, tourId: 'nav-deposit' },
      { href: '/withdraw', label: 'Withdraw USDT', icon: ArrowUpFromLine, tourId: 'nav-withdraw' },
      { href: '/transactions', label: 'Transaction History', icon: History, tourId: 'nav-ledger' },
      {
        href: '/statements',
        label: 'Account Statements',
        icon: FileText,
        tourId: 'nav-statements',
      },
    ],
  },
  {
    heading: 'Rewards',
    items: [{ href: '/referrals', label: 'Refer & Earn', icon: Share2, tourId: 'nav-referrals' }],
  },
  {
    heading: 'Account',
    items: [
      { href: '/notifications', label: 'Notifications', icon: Bell, tourId: 'nav-notifications' },
      { href: '/settings', label: 'Settings', icon: Settings, tourId: 'nav-settings' },
    ],
  },
];

function getInitials(name) {
  const clean = String(name || 'N').trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return clean.slice(0, 2).toUpperCase();
}

export function PortalShell({ children }) {
  const pathname = usePathname();
  const router = useRouter();
  const {
    user,
    accessToken,
    hydrated,
    mobileNavOpen,
    setMobileNavOpen,
    sidebarCollapsed,
    toggleSidebarCollapsed,
    clearSession,
  } = useUiStore();

  usePortfolioRealtimeSync(Boolean(accessToken && user && !isAdminRole(user.role)));

  React.useEffect(() => {
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, [pathname]);

  React.useEffect(() => {
    if (!hydrated) return;
    if (!accessToken || !user) {
      router.replace('/login');
      return;
    }
    if (isAdminRole(user.role)) {
      router.replace(isMasterAdminRole(user.role) ? '/admin/master' : '/admin/dashboard');
      return;
    }
    if (user.status === 'PENDING_DELETION' || user.status === 'AWAITING_SETTLEMENT') {
      router.replace('/account-deletion-pending');
    }
  }, [hydrated, accessToken, user, router]);

  React.useEffect(() => {
    if (!mobileNavOpen) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setMobileNavOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileNavOpen, setMobileNavOpen]);

  const { data: notifData } = useQuery({
    queryKey: ['notifications-badge'],
    queryFn: () => apiRequest('/notifications?limit=5'),
    enabled: Boolean(accessToken && user && !isAdminRole(user.role)),
    refetchInterval: () =>
      typeof document !== 'undefined' && document.visibilityState === 'visible' ? 60_000 : false,
  });
  const unreadCount = notifData?.unreadCount ?? 0;

  const [showSignOutModal, setShowSignOutModal] = React.useState(false);
  const [isSigningOut, setIsSigningOut] = React.useState(false);

  const handleConfirmLogout = async () => {
    setIsSigningOut(true);
    setMobileNavOpen(false);
    try {
      await apiRequest('/auth/logout', { method: 'POST' }, false);
    } catch {
      // ignore network error
    }
    clearSession();
    setIsSigningOut(false);
    setShowSignOutModal(false);
    router.replace('/login');
  };

  if (!hydrated || !accessToken || !user || isAdminRole(user.role)) {
    return (
      <div className="flex h-dvh items-center justify-center bg-[#07080b]">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-amber-400 border-t-transparent" />
      </div>
    );
  }

  const isRouteActive = (href) => {
    if (href === '/investments') {
      return pathname === '/investments' || pathname.startsWith('/investments/');
    }
    if (href === '/settings') {
      return pathname === '/settings' || pathname === '/profile' || pathname === '/security';
    }
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  const dockItems = [
    {
      id: 'dashboard',
      label: 'Portfolio',
      icon: <LayoutDashboard className="h-[18px] w-[18px]" />,
      active: isRouteActive('/dashboard'),
      tourId: 'dock-dashboard',
      onSelect: () => {
        setMobileNavOpen(false);
        router.push('/dashboard');
      },
    },
    {
      id: 'plans',
      label: 'Plans',
      icon: <TrendingUp className="h-[18px] w-[18px]" />,
      active: isRouteActive('/plans'),
      tourId: 'dock-plans',
      onSelect: () => {
        setMobileNavOpen(false);
        router.push('/plans');
      },
    },
    {
      id: 'investments',
      label: 'Investments',
      icon: <Briefcase className="h-[18px] w-[18px]" />,
      active: isRouteActive('/investments') || isRouteActive('/interest-history'),
      tourId: 'dock-investments',
      onSelect: () => {
        setMobileNavOpen(false);
        router.push('/investments');
      },
    },
    {
      id: 'deposit',
      label: 'Deposit',
      icon: <ArrowDownToLine className="h-[18px] w-[18px]" />,
      active: isRouteActive('/deposit'),
      tourId: 'dock-deposit',
      onSelect: () => {
        setMobileNavOpen(false);
        router.push('/deposit');
      },
    },
    {
      id: 'more',
      label: 'More',
      icon: <Menu className="h-[18px] w-[18px]" />,
      active:
        mobileNavOpen ||
        isRouteActive('/withdraw') ||
        isRouteActive('/transactions') ||
        isRouteActive('/statements') ||
        isRouteActive('/notifications') ||
        isRouteActive('/settings') ||
        isRouteActive('/security'),
      badge: unreadCount,
      tourId: 'dock-more',
      onSelect: () => setMobileNavOpen(!mobileNavOpen),
    },
  ];

  const initials = getInitials(user.name);

  return (
    <div className={cn(styles.shell, sidebarCollapsed && styles.shellCollapsed)}>
      {mobileNavOpen ? (
        <div className={styles.scrim} onClick={() => setMobileNavOpen(false)} aria-hidden="true" />
      ) : null}

      <aside
        className={cn(
          styles.sidebar,
          sidebarCollapsed && styles.sidebarCollapsed,
          mobileNavOpen && styles.sidebarOpen,
        )}
        aria-label="Investor Navigation"
      >
        <div className={styles.brandHeader}>
          <Link
            href="/dashboard"
            onClick={() => setMobileNavOpen(false)}
            className={styles.brandRow}
            title={BRAND_CONFIG.name}
          >
            <div className={styles.logoFrame}>
              <Image
                src="/brand/logo-mark.png"
                alt={BRAND_CONFIG.name}
                width={24}
                height={24}
                priority
              />
            </div>
            {!sidebarCollapsed && (
              <div className={styles.brandTextWrap}>
                <div className={styles.brandName}>{BRAND_CONFIG.name}</div>
                <div className={styles.brandSub}>{BRAND_CONFIG.motto}</div>
              </div>
            )}
          </Link>

          <button
            type="button"
            onClick={toggleSidebarCollapsed}
            className={styles.collapseBtn}
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen className="h-4 w-4" />
            ) : (
              <PanelLeftClose className="h-4 w-4" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setMobileNavOpen(false)}
            className={styles.closeBtn}
            aria-label="Close navigation"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className={styles.navScrollArea}>
          {NAV_GROUPS.map((group) => (
            <div key={group.heading} className={styles.navGroup}>
              {!sidebarCollapsed ? (
                <div className={styles.navGroupTitle}>{group.heading}</div>
              ) : (
                <div className={styles.navDivider} aria-hidden="true" />
              )}
              <nav className={styles.navList}>
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = isRouteActive(item.href);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      prefetch={true}
                      onClick={() => setMobileNavOpen(false)}
                      data-tour={item.tourId}
                      title={sidebarCollapsed ? item.label : undefined}
                      className={cn(
                        styles.navItem,
                        active && styles.navItemActive,
                        sidebarCollapsed && styles.navItemCollapsed,
                      )}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      {!sidebarCollapsed && <span className="flex-1 truncate">{item.label}</span>}
                      {!sidebarCollapsed && item.href === '/notifications' && unreadCount > 0 ? (
                        <span className={styles.badgePill}>{unreadCount}</span>
                      ) : null}
                      {sidebarCollapsed && item.href === '/notifications' && unreadCount > 0 ? (
                        <span className={styles.collapsedDot} />
                      ) : null}
                    </Link>
                  );
                })}
              </nav>
            </div>
          ))}
        </div>

        <div className={styles.sidebarFooter}>
          <div className={cn(styles.userCard, sidebarCollapsed && styles.userCardCollapsed)}>
            <div className={cn(styles.avatarCircle, 'overflow-hidden')}>
              {user?.avatarUrl ? (
                <img
                  src={user.avatarUrl}
                  alt={user.name || 'User avatar'}
                  className="h-full w-full object-cover"
                />
              ) : (
                initials
              )}
            </div>
            {!sidebarCollapsed && (
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-1.5">
                  <span className="truncate text-xs font-semibold text-slate-100">{user.name}</span>
                  <span className={styles.activePill}>Active</span>
                </div>
                <div className="mt-0.5 truncate font-mono text-[10px] text-amber-400/90">
                  {user.uid || 'USR-000000'}
                </div>
              </div>
            )}
          </div>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setShowSignOutModal(true)}
            title={sidebarCollapsed ? 'Sign Out' : undefined}
            className={cn(styles.logoutBtn, sidebarCollapsed && 'justify-center! px-0!')}
          >
            <LogOut className="h-3.5 w-3.5 shrink-0" />
            {!sidebarCollapsed && <span>Sign Out</span>}
          </Button>
        </div>
      </aside>

      <div className={styles.workspacePanel}>
        <PortalHeader
          pathname={pathname}
          unreadCount={unreadCount}
          user={user}
          onOpenMobileNav={() => setMobileNavOpen(true)}
          onSignOut={() => setShowSignOutModal(true)}
        />

        <main className={styles.contentMain}>
          <div className={styles.contentInner}>
            <ErrorBoundary>{children}</ErrorBoundary>
            <div className={styles.mobileDockClearance} aria-hidden="true" />
          </div>
        </main>
      </div>

      <div className={styles.mobileDockWrap}>
        <MobileDock items={dockItems} dockId="nv-portal-dock" />
      </div>

      <InteractiveTutorialTour />

      <SignOutConfirmModal
        isOpen={showSignOutModal}
        onExit={handleConfirmLogout}
        onDeny={() => setShowSignOutModal(false)}
        user={user}
        isExiting={isSigningOut}
      />
    </div>
  );
}
