'use client';

import * as React from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Blocks,
  Clock,
  Coins,
  Crown,
  FileSpreadsheet,
  Gavel,
  LayoutDashboard,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  ScrollText,
  Settings,
  Share2,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import { BRAND_CONFIG } from '@navrix/config';
import { isAdminRole, isMasterAdminRole } from '@navrix/types';
import { Button, cn, DecryptedText, MobileDock, type MobileDockItem } from '@navrix/ui';
import { useAdminStore } from '../store/admin-store';
import { adminApi } from '../lib/api';
import { AdminHeader } from './AdminHeader';
import { InteractiveTutorialTour } from '../../components/InteractiveTutorialTour';
import { SignOutConfirmModal } from '../../components/SignOutConfirmModal';
import { ErrorBoundary } from '../../components/ErrorBoundary';
import styles from './admin-shell.module.css';

const UNIFIED_LOGIN_URL = '/login';

interface AdminNavGroup {
  heading: string;
  items: Array<{
    href: string;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    masterOnly: boolean;
    tourId?: string;
  }>;
}

const ADMIN_GROUPS: AdminNavGroup[] = [
  {
    heading: 'Command',
    items: [
      {
        href: '/admin/master',
        label: 'Master Ops Command',
        icon: Crown,
        masterOnly: true,
        tourId: 'admin-command-deck',
      },
      {
        href: '/admin/dashboard',
        label: 'Ops Deck',
        icon: LayoutDashboard,
        masterOnly: false,
        tourId: 'admin-command-deck',
      },
    ],
  },
  {
    heading: 'Treasury Ops',
    items: [
      {
        href: '/admin/deposits',
        label: 'Deposits Queue',
        icon: ArrowDownToLine,
        masterOnly: false,
        tourId: 'admin-deposits',
      },
      {
        href: '/admin/withdrawals',
        label: 'Withdrawals',
        icon: ArrowUpFromLine,
        masterOnly: false,
        tourId: 'admin-withdrawals',
      },
      {
        href: '/admin/investments',
        label: 'Investments',
        icon: TrendingUp,
        masterOnly: false,
        tourId: 'admin-investments',
      },
      { href: '/admin/interest', label: 'Automated Yield', icon: Coins, masterOnly: false },
    ],
  },
  {
    heading: 'Ledger & Audit',
    items: [
      { href: '/admin/users', label: 'Customers', icon: Users, masterOnly: false },
      {
        href: '/admin/referrals',
        label: 'Referral Chain',
        icon: Share2,
        masterOnly: false,
        tourId: 'admin-referrals',
      },
      {
        href: '/admin/ledger',
        label: 'Double-Entry Ledger',
        icon: FileSpreadsheet,
        masterOnly: false,
        tourId: 'admin-ledger',
      },
      {
        href: '/admin/blockchain-transactions',
        label: 'On-Chain Verifier',
        icon: Blocks,
        masterOnly: false,
      },
      { href: '/admin/audit-logs', label: 'Audit Trail', icon: ScrollText, masterOnly: false },
      {
        href: '/admin/account-deletions',
        label: 'Deletion Requests',
        icon: Clock,
        masterOnly: false,
      },
      {
        href: '/admin/terminations',
        label: 'Termination History',
        icon: Gavel,
        masterOnly: false,
      },
    ],
  },
  {
    heading: 'Governance',
    items: [
      {
        href: '/admin/settings',
        label: 'Settings',
        icon: Settings,
        masterOnly: false,
        tourId: 'admin-settings',
      },
    ],
  },
];

export function AdminShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const {
    theme,
    accessToken,
    user,
    hydrated,
    mobileOpen,
    sidebarCollapsed,
    setMobileOpen,
    toggleSidebarCollapsed,
    clearAdminSession,
    hydrate,
  } = useAdminStore();

  React.useEffect(() => {
    hydrate();
  }, [hydrate]);

  React.useEffect(() => {
    if (hydrated && (!accessToken || !user || !isAdminRole(user.role))) {
      clearAdminSession();
      router.replace(UNIFIED_LOGIN_URL);
    }
  }, [hydrated, accessToken, user, clearAdminSession, router]);

  React.useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileOpen, setMobileOpen]);

  const [showSignOutModal, setShowSignOutModal] = React.useState(false);
  const [isSigningOut, setIsSigningOut] = React.useState(false);

  const handleConfirmLogout = async () => {
    setIsSigningOut(true);
    setMobileOpen(false);
    try {
      await adminApi('/auth/logout', { method: 'POST' }, false);
    } catch {
      // ignore
    }
    clearAdminSession();
    setIsSigningOut(false);
    setShowSignOutModal(false);
    router.replace(UNIFIED_LOGIN_URL);
  };

  if (!hydrated || !accessToken || !user) {
    return (
      <div className="flex h-dvh items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-amber-400 border-t-transparent" />
      </div>
    );
  }

  const isMaster = isMasterAdminRole(user.role);
  const isRouteActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`);
  const isFixedDashboard = pathname === '/admin/dashboard' && !isMaster;

  const dockItems: MobileDockItem[] = [
    isMaster
      ? {
          id: 'master-ops',
          label: 'Command',
          icon: <Crown className="h-[18px] w-[18px]" />,
          active: isRouteActive('/admin/master') || isRouteActive('/admin/dashboard'),
          onSelect: () => {
            setMobileOpen(false);
            router.push('/admin/master');
          },
        }
      : {
          id: 'ops',
          label: 'Ops Deck',
          icon: <LayoutDashboard className="h-[18px] w-[18px]" />,
          active: isRouteActive('/admin/dashboard'),
          onSelect: () => {
            setMobileOpen(false);
            router.push('/admin/dashboard');
          },
        },
    {
      id: 'users',
      label: 'Users',
      icon: <Users className="h-[18px] w-[18px]" />,
      active: isRouteActive('/admin/users'),
      onSelect: () => {
        setMobileOpen(false);
        router.push('/admin/users');
      },
    },
    {
      id: 'deposits',
      label: 'Deposits',
      icon: <ArrowDownToLine className="h-[18px] w-[18px]" />,
      active: isRouteActive('/admin/deposits'),
      onSelect: () => {
        setMobileOpen(false);
        router.push('/admin/deposits');
      },
    },
    {
      id: 'withdrawals',
      label: 'Payouts',
      icon: <ArrowUpFromLine className="h-[18px] w-[18px]" />,
      active: isRouteActive('/admin/withdrawals'),
      onSelect: () => {
        setMobileOpen(false);
        router.push('/admin/withdrawals');
      },
    },
    {
      id: 'more',
      label: 'Console',
      icon: <Menu className="h-[18px] w-[18px]" />,
      active:
        mobileOpen ||
        isRouteActive('/admin/investments') ||
        isRouteActive('/admin/interest') ||
        isRouteActive('/admin/ledger') ||
        isRouteActive('/admin/blockchain-transactions') ||
        isRouteActive('/admin/audit-logs') ||
        isRouteActive('/admin/account-deletions') ||
        isRouteActive('/admin/terminations') ||
        isRouteActive('/admin/settings'),
      onSelect: () => setMobileOpen(!mobileOpen),
    },
  ];

  const desktopCollapsed = sidebarCollapsed && !mobileOpen;

  return (
    <div className={cn(styles.shell, desktopCollapsed && styles.shellCollapsed)}>
      {mobileOpen ? (
        <div className={styles.scrim} onClick={() => setMobileOpen(false)} aria-hidden="true" />
      ) : null}

      {/* Visually Separated Fixed Admin Sidebar Panel */}
      <aside
        className={cn(
          styles.sidebar,
          desktopCollapsed && styles.sidebarCollapsed,
          mobileOpen && styles.sidebarOpen,
        )}
        aria-label="Administrative Navigation"
      >
        <div className={cn(styles.brandHeader, desktopCollapsed && styles.brandHeaderCollapsed)}>
          <Link
            href={isMaster ? '/admin/master' : '/admin/dashboard'}
            onClick={() => setMobileOpen(false)}
            className={styles.brandRow}
            title={
              desktopCollapsed
                ? `${BRAND_CONFIG.name} — ${isMaster ? 'Master Command' : 'Ops Console'}`
                : undefined
            }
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
            {!desktopCollapsed ? (
              <div>
                <div className={styles.brandTitle}>{BRAND_CONFIG.name}</div>
                <div className={styles.brandRoleSub}>
                  {isMaster ? 'MASTER OPS COMMAND' : 'OPS CONSOLE'}
                </div>
              </div>
            ) : null}
          </Link>
          <button
            type="button"
            onClick={toggleSidebarCollapsed}
            className={styles.collapseBtn}
            aria-label={desktopCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={desktopCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {desktopCollapsed ? (
              <PanelLeftOpen className="h-3.5 w-3.5" />
            ) : (
              <PanelLeftClose className="h-3.5 w-3.5" />
            )}
          </button>
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            className={styles.closeBtn}
            aria-label="Close navigation"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className={styles.navScrollArea}>
          {ADMIN_GROUPS.map((group) => {
            const visibleItems = group.items.filter((i) => {
              if (group.heading === 'Command' && isMaster && i.href === '/admin/dashboard') {
                return false;
              }
              return !i.masterOnly || isMaster;
            });
            if (visibleItems.length === 0) return null;
            return (
              <div key={group.heading} className={styles.navGroup}>
                {desktopCollapsed ? (
                  <div className={styles.navDivider} title={group.heading} />
                ) : (
                  <div className={styles.navGroupTitle}>{group.heading}</div>
                )}
                <nav className={styles.navList}>
                  {visibleItems.map((item) => {
                    const Icon = item.icon;
                    const active = isRouteActive(item.href);
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        onClick={() => setMobileOpen(false)}
                        data-tour={item.tourId}
                        title={desktopCollapsed ? item.label : undefined}
                        aria-label={item.label}
                        className={cn(
                          styles.navLink,
                          desktopCollapsed && styles.navLinkCollapsed,
                          active && styles.navLinkActive,
                        )}
                      >
                        <Icon className="h-[15px] w-[15px] shrink-0" />
                        {!desktopCollapsed ? <span className="truncate">{item.label}</span> : null}
                      </Link>
                    );
                  })}
                </nav>
              </div>
            );
          })}
        </div>

        <div className={styles.sidebarFooter}>
          {desktopCollapsed ? (
            <div
              className={cn(styles.operatorCard, styles.operatorCardCollapsed)}
              title={`${user.name} (${user.uid}) · ${user.role}\n${user.email}`}
            >
              <span className="text-[10px] font-extrabold text-amber-400">
                {user.name
                  .replace(/^\[[^\]]+\]\s*/, '')
                  .trim()
                  .split(/\s+/)
                  .map((p) => p[0])
                  .join('')
                  .slice(0, 2)
                  .toUpperCase()}
              </span>
              <span className={styles.roleTag}>{isMaster ? 'MA' : 'AD'}</span>
            </div>
          ) : (
            <div className={styles.operatorCard}>
              <div className="flex items-center justify-between gap-1.5">
                <span className="text-[10px] font-bold text-amber-400">
                  <DecryptedText text={user.uid} />
                </span>
                <span className={styles.roleTag}>{user.role}</span>
              </div>
              <div className="mt-0.5 truncate text-xs font-bold">{user.name}</div>
              <div className="truncate text-[10px] opacity-60">{user.email}</div>
            </div>
          )}

          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setShowSignOutModal(true)}
            title={desktopCollapsed ? 'Sign Out' : undefined}
            aria-label="Sign Out"
            className={cn(styles.logoutBtn, desktopCollapsed && styles.logoutBtnCollapsed)}
          >
            <LogOut className="h-3.5 w-3.5 shrink-0" />
            {!desktopCollapsed ? 'Sign Out' : null}
          </Button>
        </div>
      </aside>

      {/* Visually Separated Right Workspace Panel */}
      <div className={styles.workspacePanel}>
        <AdminHeader
          pathname={pathname}
          isMaster={isMaster}
          onOpenMobileMenu={() => setMobileOpen(true)}
        />

        <main
          className={cn(
            styles.contentScrollArea,
            isFixedDashboard && styles.contentScrollAreaFixed,
          )}
        >
          <div className={cn(styles.contentInner, isFixedDashboard && styles.contentInnerFixed)}>
            <ErrorBoundary>{children}</ErrorBoundary>
            {/* Native Mobile Dock Safe-Area Clearance Spacer across all admin views */}
            <div className={styles.mobileDockClearance} aria-hidden="true" />
          </div>
        </main>
      </div>

      <div className={styles.mobileDockWrap}>
        <MobileDock items={dockItems} dockId="nv-admin-dock" />
      </div>

      {/* Interactive Step-by-Step Operator & Review Tour */}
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
