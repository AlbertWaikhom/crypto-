'use client';

import * as React from 'react';
import { usePathname, useRouter } from 'next/navigation';
import {
  ArrowDownToLine,
  ArrowRight,
  ArrowUpFromLine,
  Award,
  Check,
  ChevronLeft,
  ChevronRight,
  Coins,
  Cpu,
  Crown,
  FileSpreadsheet,
  HelpCircle,
  LayoutDashboard,
  Layers,
  Network,
  RotateCcw,
  Settings,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { isAdminRole } from '@navrix/types';
import { useUiStore } from '../store/ui-store';
import { useAdminStore } from '../admin/store/admin-store';
import { apiRequest } from '../lib/api';
import styles from './interactive-tutorial-tour.module.css';

// ---------------------------------------------------------------------------
// 1. Role-Based Tutorial Step Definitions
// ---------------------------------------------------------------------------

const USER_TUTORIAL_STEPS = [
  {
    id: 'vault-balances',
    title: 'Portfolio Overview & Vault Balances',
    subtitle: 'Track your sovereign BEP-20 USDT equity in real-time',
    description:
      'View your Available Balance (ready for deployment or withdrawal), Invested Balance (actively working in quantitative vaults), and lifetime Yield Accruals with cryptographic precision.',
    targetSelector: '[data-tour="vault-balances"], [data-tour="dock-dashboard"]',
    fallbackRoute: '/dashboard',
    highlightHint: 'Dashboard · Real-Time Equity',
    icon: Wallet,
  },
  {
    id: 'vault-plans',
    title: 'Investment Plans & My Investments',
    subtitle: 'Automated period-based return allocations',
    description:
      'Explore period-based investment plans with automated daily yield allocations and scheduled adjustments reconciled upon maturity.',
    targetSelector: '[data-tour="dock-investments"], [data-tour="nav-investments"]',
    fallbackRoute: '/investments',
    highlightHint: 'Navigation · Investment Plans',
    icon: TrendingUp,
  },
  {
    id: 'yield-credits',
    title: 'Yield History & Performance',
    subtitle: 'Automated daily allocations recorded on our double-entry ledger',
    description:
      'Monitor every scheduled daily yield allocation and adjustment in Yield History. Settled earnings are tracked clearly in your Available Balance.',
    targetSelector: '[data-tour="nav-yield"], [data-tour="dock-investments"]',
    fallbackRoute: '/interest-history',
    highlightHint: 'Navigation · Yield History',
    icon: Coins,
  },
  {
    id: 'deposit-usdt',
    title: 'Dedicated On-Chain Deposits',
    subtitle: 'BEP-20 USDT transfer with 12-block SLA verification',
    description:
      'Generate dynamic deposit orders mapped to your public USR-xxxx identifier. Send BEP-20 USDT from Binance, Trust Wallet, or MetaMask and submit the 66-character tx hash.',
    targetSelector: '[data-tour="dock-deposit"], [data-tour="nav-deposit"]',
    fallbackRoute: '/deposit',
    highlightHint: 'Navigation · Deposit USDT',
    icon: ArrowDownToLine,
  },
  {
    id: 'withdraw-usdt',
    title: 'Frictionless Withdrawals',
    subtitle: 'Atomic escrow settlement directly to your BSC wallet',
    description:
      'Request principal or yield payouts at any time. Liquidity is escrow-locked during SLA review to prevent overdrafts, then dispatched directly on-chain to your destination address.',
    targetSelector: '[data-tour="dock-withdraw"], [data-tour="nav-withdraw"]',
    fallbackRoute: '/withdraw',
    highlightHint: 'Navigation · Withdraw USDT',
    icon: ArrowUpFromLine,
  },
  {
    id: 'referral-system',
    title: 'Multi-Level Refer & Earn (10 Levels)',
    subtitle: 'Earn continuous commission from your affiliate network',
    description:
      'Share your unique referral link to earn 8% on Level 1 direct referrals, 4% on Level 2, 2% on Levels 3–5, and 1% on Levels 6–10. Inspect your visual downline organogram and instant ledger payouts.',
    targetSelector: '[data-tour="nav-referrals"], [data-tour="dock-more"]',
    fallbackRoute: '/referrals',
    highlightHint: 'Navigation · Refer & Earn',
    icon: Share2Icon,
  },
  {
    id: 'settings-profile',
    title: 'Profile, Password & Payout Wallet',
    subtitle: 'Manage your account identity, password & BEP-20 payout wallet',
    description:
      'Update your profile details, customize language and notification preferences, rotate your account password, and verify your mandatory BEP-20 payout wallet from one consolidated workspace.',
    targetSelector: '[data-tour="nav-settings"], [data-tour="dock-more"]',
    fallbackRoute: '/settings',
    highlightHint: 'Navigation · Account Settings',
    icon: ShieldCheck,
  },
];

const ADMIN_TUTORIAL_STEPS = [
  {
    id: 'admin-command-deck',
    title: 'Master Ops Command & Telemetry',
    subtitle: 'Unified treasury operations, solvency proof & SLA metrics',
    description:
      'Monitor aggregate USDT wallet equity, double-entry solvency proofs, pending deposit/withdrawal queues, circuit breakers, and active platform sessions in one command console.',
    targetSelector:
      '[data-tour="admin-command-deck"], [data-tour="dock-dashboard"], [data-tour="admin-nav-dashboard"]',
    fallbackRoute: '/admin/master',
    highlightHint: 'Command · Master Ops Command',
    icon: LayoutDashboard,
  },
  {
    id: 'admin-deposits',
    title: 'Deposits Queue & BSC Verification',
    subtitle: 'Cryptographic transaction validation & SLA reviews',
    description:
      'Review inbound BEP-20 USDT submissions. Query BSC on-chain blocks, inspect transaction hashes, and approve deposits to atomically credit investments and distribute multi-level referral commissions.',
    targetSelector: '[data-tour="admin-deposits"], [data-tour="admin-nav-deposits"]',
    fallbackRoute: '/admin/deposits',
    highlightHint: 'Treasury Ops · Deposits Queue',
    icon: ArrowDownToLine,
  },
  {
    id: 'admin-withdrawals',
    title: 'Withdrawals Escrow & Processing',
    subtitle: 'Authorize outbound payouts with liquidity protection',
    description:
      'Verify withdrawal requests, review destination addresses, and confirm on-chain payouts. Balance transitions are atomically locked to prevent double-spending or overdrafts.',
    targetSelector: '[data-tour="admin-withdrawals"], [data-tour="admin-nav-withdrawals"]',
    fallbackRoute: '/admin/withdrawals',
    highlightHint: 'Treasury Ops · Withdrawals',
    icon: ArrowUpFromLine,
  },
  {
    id: 'admin-referrals',
    title: 'Multi-Level Referral Chain Management',
    subtitle: '10-Level affiliate tree, downlines & payout audit',
    description:
      'Inspect the complete multi-tier affiliate organogram down to 10 levels. Track network investment volume, audit every commission credited, and manually assign or update referrers with cycle validation.',
    targetSelector: '[data-tour="admin-referrals"], [data-tour="admin-nav-referrals"]',
    fallbackRoute: '/admin/referrals',
    highlightHint: 'Ledger & Audit · Referral Chain',
    icon: Network,
  },
  {
    id: 'admin-investments',
    title: 'Investment Plans & Automated Yield',
    subtitle: 'Portfolio monitoring and scheduled yield engine',
    description:
      'Configure period-based investment plans, monitor liabilities vs available funding, and inspect automated daily yield scheduler logs.',
    targetSelector: '[data-tour="admin-investments"], [data-tour="admin-nav-investments"]',
    fallbackRoute: '/admin/investments',
    highlightHint: 'Treasury Ops · Automated Yield',
    icon: TrendingUp,
  },
  {
    id: 'admin-ledger',
    title: 'Double-Entry Ledger & On-Chain Audit',
    subtitle: 'Zero-discrepancy mathematical accounting records',
    description:
      'Every financial mutation creates an immutable double-entry ledger entry. Cross-reference internal balances against Binance Smart Chain on-chain contracts with mathematical certainty.',
    targetSelector: '[data-tour="admin-ledger"], [data-tour="admin-nav-ledger"]',
    fallbackRoute: '/admin/ledger',
    highlightHint: 'Ledger & Audit · Immutable Ledger',
    icon: FileSpreadsheet,
  },
  {
    id: 'admin-settings',
    title: 'Unified Admin Settings & Governance',
    subtitle: 'Admin assignments, wallets, vaults, runtime limits & tutorial controls',
    description:
      'Manage admin staff roles, receiving wallet addresses, investment vault plans, deposit/withdrawal bounds, and operator tutorial settings from one unified console.',
    targetSelector: '[data-tour="admin-settings"], [data-tour="admin-nav-settings"]',
    fallbackRoute: '/admin/settings',
    highlightHint: 'Governance · Settings',
    icon: Settings,
  },
];

function Share2Icon(props) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="24"
      height="24"
      stroke="currentColor"
      strokeWidth="2"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      <circle cx="18" cy="5" r="3" />
      <circle cx="6" cy="12" r="3" />
      <circle cx="18" cy="19" r="3" />
      <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" />
      <line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
    </svg>
  );
}

/**
 * Resolve the first truly visible DOM element among comma-separated fallback selectors.
 * Filters out off-screen elements (e.g. desktop sidebars translated to left: -280px on mobile).
 */
export function resolveVisibleTarget(selectorString) {
  if (!selectorString || typeof document === 'undefined') return null;
  const parts = selectorString
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  for (const sel of parts) {
    try {
      const el = document.querySelector(sel);
      if (!el) continue;

      const rect = el.getBoundingClientRect();
      const style = window.getComputedStyle(el);

      // Must not be hidden via display, visibility, opacity 0, or zero dimensions
      if (
        style.display === 'none' ||
        style.visibility === 'hidden' ||
        parseFloat(style.opacity || '1') === 0 ||
        rect.width <= 0 ||
        rect.height <= 0
      ) {
        continue;
      }

      // Element must be inside horizontal viewport (not translated off-screen like hidden sidebars)
      if (rect.right <= 0 || rect.left >= window.innerWidth) {
        continue;
      }

      return el;
    } catch {
      // Continue to next selector
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// 2. Interactive Tutorial Tour Overlay Component
// ---------------------------------------------------------------------------

export function InteractiveTutorialTour() {
  const router = useRouter();
  const pathname = usePathname();
  const uiUser = useUiStore((s) => s.user);
  const uiToken = useUiStore((s) => s.accessToken);
  const setUiSession = useUiStore((s) => s.setSession);

  const adminUser = useAdminStore((s) => s.user);
  const adminToken = useAdminStore((s) => s.accessToken);
  const setAdminSession = useAdminStore((s) => s.setAdminSession);

  const isAdminPath = Boolean(pathname && pathname.startsWith('/admin'));
  const user = isAdminPath ? adminUser || uiUser : uiUser || adminUser;
  const accessToken = isAdminPath ? adminToken || uiToken : uiToken || adminToken;

  const [isOpen, setIsOpen] = React.useState(false);
  const [currentStepIndex, setCurrentStepIndex] = React.useState(0);
  const [targetRect, setTargetRect] = React.useState(null);
  const [tooltipPos, setTooltipPos] = React.useState({
    top: '50%',
    left: '50%',
    transform: 'translate(-50%, -50%)',
  });

  // Determine role-based steps
  const isAdmin = Boolean(user && isAdminRole(user.role));
  const steps = isAdmin ? ADMIN_TUTORIAL_STEPS : USER_TUTORIAL_STEPS;
  const currentStep = steps[currentStepIndex] || steps[0];
  const totalSteps = steps.length;
  const IconComponent = currentStep.icon;

  // 1. Automatic First-Time Login Trigger
  React.useEffect(() => {
    if (!user || !accessToken) return;

    // Trigger tour on first login if tutorialEnabled is true AND not yet completed
    const shouldAutoLaunch =
      user.tutorialEnabled !== false &&
      user.tutorialCompleted !== true &&
      !sessionStorage.getItem(`navrix_tour_skipped_${user.uid}`);

    if (shouldAutoLaunch) {
      const timer = setTimeout(() => {
        setIsOpen(true);
        setCurrentStepIndex(0);
      }, 750);
      return () => clearTimeout(timer);
    }
  }, [user, accessToken]);

  // 2. Listen for manual "Review Tutorial" dispatch event from Settings or Header
  React.useEffect(() => {
    const handleStartEvent = (e) => {
      const stepIdx = e?.detail?.stepIndex ?? 0;
      setCurrentStepIndex(stepIdx);
      setIsOpen(true);
    };

    window.addEventListener('navrix:start-tutorial', handleStartEvent);
    return () => window.removeEventListener('navrix:start-tutorial', handleStartEvent);
  }, []);

  // 3. Highlight and elevate active target element with crystal clear readability
  React.useEffect(() => {
    if (!isOpen || !currentStep) return undefined;

    const targetEl = resolveVisibleTarget(currentStep.targetSelector);

    if (targetEl) {
      targetEl.classList.add(styles.targetHighlighted);
    }

    return () => {
      if (targetEl) {
        targetEl.classList.remove(styles.targetHighlighted);
      }
      document.querySelectorAll(`.${styles.targetHighlighted}`).forEach((el) => {
        el.classList.remove(styles.targetHighlighted);
      });
    };
  }, [isOpen, currentStepIndex, currentStep]);

  // 4. Spotlight Target Element Locator & Bounding Box Calculation
  const updateTargetPosition = React.useCallback(() => {
    if (!isOpen || !currentStep) return;

    const targetEl = resolveVisibleTarget(currentStep.targetSelector);
    const isMobile = typeof window !== 'undefined' && window.innerWidth <= 640;
    const isTablet =
      typeof window !== 'undefined' && window.innerWidth > 640 && window.innerWidth <= 1024;

    if (targetEl) {
      // Target found on current screen
      const rect = targetEl.getBoundingClientRect();
      const isFixedElement =
        typeof window !== 'undefined' &&
        (window.getComputedStyle(targetEl).position === 'fixed' ||
          window.getComputedStyle(targetEl).position === 'sticky');

      // Scroll into view if not a fixed dock/header and out of vertical viewport
      if (!isFixedElement) {
        if (isMobile) {
          if (rect.top < 60 || rect.bottom > window.innerHeight * 0.55) {
            targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
        } else {
          if (rect.top < 0 || rect.bottom > window.innerHeight) {
            targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }
        }
      }

      setTargetRect({
        top: Math.max(4, rect.top - 6),
        left: Math.max(4, rect.left - 6),
        width: rect.width + 12,
        height: rect.height + 12,
      });

      if (isMobile) {
        // MOBILE UX: Dock as Native-Grade Bottom Sheet or Top Sheet
        // If target is in the lower portion of the screen (e.g. mobile dock), place card at TOP
        const isTargetInBottomHalf = rect.bottom > window.innerHeight * 0.65;

        if (isTargetInBottomHalf) {
          setTooltipPos({
            top: 'calc(0.75rem + env(safe-area-inset-top, 0px))',
            bottom: 'auto',
            left: '0.75rem',
            right: '0.75rem',
            width: 'calc(100vw - 1.5rem)',
            maxWidth: '100%',
            transform: 'none',
          });
        } else {
          setTooltipPos({
            top: 'auto',
            bottom: 'calc(0.5rem + env(safe-area-inset-bottom, 0px))',
            left: '0.5rem',
            right: '0.5rem',
            width: 'calc(100vw - 1rem)',
            maxWidth: '100%',
            transform: 'none',
          });
        }
      } else {
        // TABLET & DESKTOP: Floating Card with viewport boundary clamping
        const cardWidth = Math.min(isTablet ? 410 : 440, window.innerWidth - 32);
        const cardHeight = isTablet ? 320 : 330;
        const spaceBelow = window.innerHeight - rect.bottom;
        const spaceAbove = rect.top;

        let topPos;
        const leftPos = Math.max(16, Math.min(rect.left, window.innerWidth - cardWidth - 16));

        if (spaceBelow >= cardHeight + 20) {
          // Place below target
          topPos = rect.bottom + 14;
        } else if (spaceAbove >= cardHeight + 20) {
          // Place above target
          topPos = Math.max(16, rect.top - cardHeight - 14);
        } else {
          // Center vertically beside or in window
          topPos = Math.max(16, (window.innerHeight - cardHeight) / 2);
        }

        // Clamp topPos within screen bounds
        topPos = Math.max(16, Math.min(topPos, window.innerHeight - cardHeight - 16));

        setTooltipPos({
          top: `${topPos}px`,
          bottom: 'auto',
          left: `${leftPos}px`,
          right: 'auto',
          width: `${cardWidth}px`,
          maxWidth: `${cardWidth}px`,
          transform: 'none',
        });
      }
    } else {
      // Target not on screen: center tooltip card gracefully or dock as bottom sheet
      setTargetRect(null);
      if (isMobile) {
        setTooltipPos({
          top: 'auto',
          bottom: 'calc(0.5rem + env(safe-area-inset-bottom, 0px))',
          left: '0.5rem',
          right: '0.5rem',
          width: 'calc(100vw - 1rem)',
          maxWidth: '100%',
          transform: 'none',
        });
      } else {
        setTooltipPos({
          top: '50%',
          bottom: 'auto',
          left: '50%',
          right: 'auto',
          width: `${Math.min(440, window.innerWidth - 32)}px`,
          maxWidth: '440px',
          transform: 'translate(-50%, -50%)',
        });
      }
    }
  }, [isOpen, currentStep]);

  React.useEffect(() => {
    if (!isOpen) return undefined;
    updateTargetPosition();

    const handleResize = () => updateTargetPosition();
    window.addEventListener('resize', handleResize);
    window.addEventListener('scroll', handleResize, true);

    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('scroll', handleResize, true);
    };
  }, [isOpen, currentStepIndex, updateTargetPosition]);

  // 4. Step Navigation
  const handleNext = () => {
    if (currentStepIndex < totalSteps - 1) {
      setCurrentStepIndex((prev) => prev + 1);
    } else {
      handleComplete(true);
    }
  };

  const handlePrev = () => {
    if (currentStepIndex > 0) {
      setCurrentStepIndex((prev) => prev - 1);
    }
  };

  const handleSkip = () => {
    handleComplete(false);
  };

  // 5. Completion & Persistence to Database
  const handleComplete = async (markedAsCompleted = true) => {
    setIsOpen(false);
    if (!user) return;

    if (markedAsCompleted) {
      try {
        const res = await apiRequest(
          '/users/me/tutorial',
          {
            method: 'PATCH',
            body: JSON.stringify({ tutorialCompleted: true }),
          },
          false,
        );
        const updated = res?.data ? { ...user, ...res.data } : { ...user, tutorialCompleted: true };
        if (isAdmin) {
          setAdminSession(accessToken, updated);
        } else {
          setUiSession(accessToken, updated);
        }
      } catch {
        const updated = { ...user, tutorialCompleted: true };
        if (isAdmin) {
          setAdminSession(accessToken, updated);
        } else {
          setUiSession(accessToken, updated);
        }
      }
    } else {
      // Remember skip in current session
      sessionStorage.setItem(`navrix_tour_skipped_${user.uid}`, 'true');
    }
  };

  if (!isOpen) return null;

  return (
    <div className={styles.overlayBackdrop} role="dialog" aria-modal="true">
      {/* Clickable backdrop area for closing/skipping when clicking outside */}
      <div className={styles.backdropClickArea} onClick={handleSkip} />

      {/* Darkened backdrop only when NO element is targeted (centered modal fallback) */}
      {!targetRect && <div className={styles.backdropShade} onClick={handleSkip} />}

      {/* Spotlight cutout around the active element (giant box-shadow shades outside, inside is 100% clear) */}
      {targetRect && (
        <div
          className={styles.spotlightFrame}
          style={{
            top: `${targetRect.top}px`,
            left: `${targetRect.left}px`,
            width: `${targetRect.width}px`,
            height: `${targetRect.height}px`,
          }}
        />
      )}

      {/* Floating / Docked Tutorial Tooltip Card */}
      <div
        className={styles.tooltipCard}
        style={{
          top: tooltipPos.top,
          bottom: tooltipPos.bottom,
          left: tooltipPos.left,
          right: tooltipPos.right,
          width: tooltipPos.width,
          maxWidth: tooltipPos.maxWidth,
          transform: tooltipPos.transform,
        }}
      >
        {/* Header */}
        <div className={styles.cardHeader}>
          <div className={styles.stepMetaRow}>
            <span className={styles.roleBadge}>
              <Sparkles className="w-3 h-3 text-amber-400" />
              {isAdmin ? 'Admin Ops Tour' : 'Investor Portal Tour'}
            </span>
            <span className={styles.stepIndicator}>
              Step {currentStepIndex + 1} of {totalSteps}
            </span>
          </div>

          <button
            type="button"
            onClick={handleSkip}
            className={styles.closeBtn}
            title="Skip Tutorial"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className={styles.cardBody}>
          <div className={styles.titleRow}>
            <div className={styles.iconCircle}>
              <IconComponent className="w-5 h-5" />
            </div>
            <div>
              <h3 className={styles.stepTitle}>{currentStep.title}</h3>
              <p className="text-xs text-amber-300 font-medium">{currentStep.subtitle}</p>
            </div>
          </div>

          <p className={styles.stepDescription}>{currentStep.description}</p>

          <div className="flex flex-wrap items-center justify-between gap-2 mt-2">
            {currentStep.highlightHint && (
              <div className={styles.highlightPill}>
                <Sparkles className="w-3.5 h-3.5" />
                <span>{currentStep.highlightHint}</span>
              </div>
            )}
            {currentStep.fallbackRoute && pathname !== currentStep.fallbackRoute && (
              <button
                type="button"
                onClick={() => {
                  router.push(currentStep.fallbackRoute);
                }}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-400 hover:text-amber-300 transition-colors underline-offset-4 hover:underline"
              >
                <span>Navigate to view</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>

        {/* Footer & Controls */}
        <div className={styles.cardFooter}>
          <div className={styles.footerMetaRow}>
            {/* Progress dots */}
            <div className={styles.progressDots}>
              {steps.map((s, idx) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setCurrentStepIndex(idx)}
                  className={`${styles.dot} ${idx === currentStepIndex ? styles.dotActive : ''}`}
                  title={`Jump to ${s.title}`}
                />
              ))}
            </div>
            <button type="button" onClick={handleSkip} className={styles.skipLink}>
              Skip Tour
            </button>
          </div>

          {/* Navigation buttons */}
          <div className={styles.btnGroup}>
            <button
              type="button"
              onClick={handlePrev}
              disabled={currentStepIndex === 0}
              className={`${styles.navBtn} ${styles.prevBtn}`}
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              Back
            </button>
            <button
              type="button"
              onClick={handleNext}
              className={`${styles.navBtn} ${styles.nextBtn}`}
            >
              {currentStepIndex === totalSteps - 1 ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  Finish
                </>
              ) : (
                <>
                  Next
                  <ChevronRight className="w-3.5 h-3.5" />
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Trigger helper to programmatically restart the tutorial from anywhere
 */
export function startTutorialTour(stepIndex = 0) {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('navrix:start-tutorial', { detail: { stepIndex } }));
  }
}
