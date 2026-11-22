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
  Coins,
  FileSpreadsheet,
  LayoutDashboard,
  LogOut,
  Menu,
  Settings,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  UserCheck,
  Share2,
  X,
} from 'lucide-react';
import { BRAND_CONFIG } from '@navrix/config';
import { isAdminRole, isMasterAdminRole } from '@navrix/types';
import { Button, cn, DecryptedText, MobileDock } from '@navrix/ui';
import { useUiStore } from '../store/ui-store';
import { apiRequest } from '../lib/api';
import { PortalHeader } from './PortalHeader';
import { InteractiveTutorialTour } from './InteractiveTutorialTour';
import { SignOutConfirmModal } from './SignOutConfirmModal';
import { ErrorBoundary } from './ErrorBoundary';
import styles from './portal-shell.module.css';

const NAV_GROUPS = [
  {
    heading: 'Portfolio',
    items: [
      { href: '/dashboard', label: 'Overview', icon: LayoutDashboard, tourId: 'nav-dashboard' },
      { href: '/investments', label: 'Vault Plans', icon: TrendingUp, tourId: 'nav-investments' },
      { href: '/interest-history', label: 'Yield Credits', icon: Coins, tourId: 'nav-yield' },
    ],
  },
  {
    heading: 'Treasury',
    items: [
      { href: '/deposit', label: 'Deposit USDT', icon: ArrowDownToLine, tourId: 'nav-deposit' },
      { href: '/withdraw', label: 'Withdraw USDT', icon: ArrowUpFromLine, tourId: 'nav-withdraw' },
      { href: '/transactions', label: 'Audit Ledger', icon: FileSpreadsheet, tourId: 'nav-ledger' },
    ],
  },
  {
    heading: 'Growth & Rewards',
    items: [{ href: '/referrals', label: 'Refer & Earn', icon: Share2, tourId: 'nav-referrals' }],
  },
  {
    heading: 'Governance',
    items: [
      { href: '/notifications', label: 'Notifications', icon: Bell, tourId: 'nav-notifications' },
      { href: '/settings', label: 'Settings', icon: Settings, tourId: 'nav-settings' },
      { href: '/security', label: 'Security', icon: ShieldCheck, tourId: 'nav-security' },
    ],
  },
];
export function PortalShell({ children }) {
  const pathname = usePathname();
  const router = useRouter();
  const contentScrollAreaRef = React.useRef(null);
  const { user, accessToken, hydrated, mobileNavOpen, setMobileNavOpen, clearSession } =
    useUiStore();

  React.useEffect(() => {
    if (contentScrollAreaRef.current) {
      contentScrollAreaRef.current.scrollTop = 0;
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
      <div className="flex h-dvh items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-amber-400 border-t-transparent" />
      </div>
    );
  }
  const isRouteActive = (href) => pathname === href || pathname.startsWith(`${href}/`);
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
      id: 'investments',
      label: 'Vaults',
      icon: <TrendingUp className="h-[18px] w-[18px]" />,
      active: isRouteActive('/investments') || isRouteActive('/interest-history'),
      tourId: 'dock-investments',
      onSelect: () => {
        setMobileNavOpen(false);
        router.push('/investments');
      },
    },
    {
      id: 'withdraw',
      label: 'Withdraw',
      icon: <ArrowUpFromLine className="h-[18px] w-[18px]" />,
      active: isRouteActive('/withdraw'),
      tourId: 'dock-withdraw',
      onSelect: () => {
        setMobileNavOpen(false);
        router.push('/withdraw');
      },
    },
    {
      id: 'more',
      label: 'More',
      icon: <Menu className="h-[18px] w-[18px]" />,
      active:
        mobileNavOpen ||
        isRouteActive('/transactions') ||
        isRouteActive('/notifications') ||
        isRouteActive('/settings') ||
        isRouteActive('/profile') ||
        isRouteActive('/security'),
      badge: unreadCount,
      tourId: 'dock-more',
      onSelect: () => setMobileNavOpen(!mobileNavOpen),
    },
  ];
  return (
    <div className={styles.shell}>
      {mobileNavOpen ? (
        <div className={styles.scrim} onClick={() => setMobileNavOpen(false)} aria-hidden="true" />
      ) : null}

      {/* Visually Separated Fixed Sidebar Panel */}
      <aside
        className={cn(styles.sidebar, mobileNavOpen && styles.sidebarOpen)}
        aria-label="Customer Navigation"
      >
        <div className={styles.brandHeader}>
          <Link
            href="/dashboard"
            onClick={() => setMobileNavOpen(false)}
            className={styles.brandRow}
          >
            <div className={styles.logoFrame}>
              <Image
                src="/brand/logo-mark.png"
                alt={BRAND_CONFIG.name}
                width={26}
                height={26}
                priority
              />
            </div>
            <div>
              <div className={styles.brandName}>{BRAND_CONFIG.name}</div>
              <div className={styles.brandSub}>{BRAND_CONFIG.motto}</div>
            </div>
          </Link>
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
              <div className={styles.navGroupTitle}>{group.heading}</div>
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
                      className={cn(styles.navItem, active && styles.navItemActive)}
                    >
                      <Icon className="h-[15px] w-[15px] shrink-0" />
                      <span className="flex-1 truncate">{item.label}</span>
                      {item.href === '/notifications' && unreadCount > 0 ? (
                        <span className={styles.badgePill}>{unreadCount}</span>
                      ) : null}
                    </Link>
                  );
                })}
              </nav>
            </div>
          ))}
        </div>

        <div className={styles.sidebarFooter}>
          <div className={styles.userCard}>
            <div className="flex items-center justify-between gap-1.5">
              <span className="text-[10px] font-bold text-amber-400">
                <DecryptedText text={user.uid || 'USR-000000'} />
              </span>
              <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-bold text-emerald-300">
                <Sparkles className="h-2.5 w-2.5" />
                ACTIVE
              </span>
            </div>
            <div className="mt-0.5 truncate text-xs font-bold">{user.name}</div>
            <div className="truncate text-[10px] opacity-60">{user.email}</div>
          </div>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setShowSignOutModal(true)}
            className={styles.logoutBtn}
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </Button>
        </div>
      </aside>

      {/* Visually Separated Main Workspace Container (Static Header + Inner Scroll Only) */}
      <div className={styles.workspacePanel}>
        <PortalHeader
          pathname={pathname}
          unreadCount={unreadCount}
          onOpenMobileNav={() => setMobileNavOpen(true)}
        />

        <main ref={contentScrollAreaRef} className={styles.contentScrollArea}>
          <div className={styles.contentInner}>
            <ErrorBoundary>{children}</ErrorBoundary>
            {/* Native Mobile Dock Safe-Area Clearance Spacer across all customer views */}
            <div className={styles.mobileDockClearance} aria-hidden="true" />
          </div>
        </main>
      </div>

      <div className={styles.mobileDockWrap}>
        <MobileDock items={dockItems} dockId="nv-portal-dock" />
      </div>

      {/* Interactive Step-by-Step Onboarding & Review Tour */}
      <InteractiveTutorialTour />

      {/* Sign Out Confirmation Modal (Exit & Deny) */}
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
