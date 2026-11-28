'use client';

import * as React from 'react';
import { useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { motion, AnimatePresence } from 'framer-motion';
import {
  CheckCircle2,
  ChevronDown,
  Coins,
  Crown,
  FileText,
  HelpCircle,
  Layers,
  RotateCcw,
  Settings,
  ShieldAlert,
  Sparkles,
  TrendingUp,
  Wallet,
  Wifi,
  WifiOff,
  Radio,
  Plus,
  Trash2,
} from 'lucide-react';
import { isMasterAdminRole } from '@navrix/types';
import { Button, CopyButton } from '@navrix/ui';
import { adminApi, AdminApiError } from '../../../lib/api';
import { useAdminStore } from '../../../store/admin-store';
import { startTutorialTour } from '../../../../components/InteractiveTutorialTour';
import AdminStaffGovernancePage from '../admin-users/adminusers';
import AdminWalletsPage from '../wallets/adminwallets';
import AdminVaultsPage from '../vaults/adminvaults';
import styles from './settings.module.css';

interface SystemSettingRow {
  key: string;
  value: string;
  category: string;
  description: string | null;
  isPublic: boolean;
  updatedAt: string;
}

interface MarketSymbolConfig {
  id: string;
  symbol: string;
  baseAsset: string;
  quoteAsset: string;
  name: string;
  stream: string;
  isActive: boolean;
  displayOrder: number;
}

const ADMIN_TABS = [
  {
    id: 'admin-assignment',
    label: 'Admin Assignment',
    shortLabel: 'Admin Assignment',
    description: 'Operator role hierarchy, staff assignments & RBAC governance',
    icon: Crown,
    masterOnly: true,
  },
  {
    id: 'wallets',
    label: 'Wallet Management',
    shortLabel: 'Wallet Management',
    description: 'Multi-network receiving addresses & deposit limits',
    icon: Wallet,
    masterOnly: false,
  },
  {
    id: 'vaults',
    label: 'Investment Plans',
    shortLabel: 'Investment Plans',
    description: 'Investment duration, period return %, automation & lock terms',
    icon: Layers,
    masterOnly: false,
  },
  {
    id: 'blockchain',
    label: 'Blockchain & Custody',
    shortLabel: 'Blockchain',
    description: 'BEP-20 receiving wallet, contract addresses & confirmations',
    icon: Coins,
    masterOnly: true,
  },
  {
    id: 'market-data',
    label: 'Market Feeds & Symbols',
    shortLabel: 'Market Feeds',
    description: 'Binance WebSocket streams, active symbols & user dashboard visibility',
    icon: TrendingUp,
    masterOnly: true,
  },
  {
    id: 'tutorial',
    label: 'Admin Tutorial System',
    shortLabel: 'Tutorial Mode',
    description: 'Interactive operator tour, auto-launch toggle & reset',
    icon: Sparkles,
    masterOnly: false,
  },
  {
    id: 'audit',
    label: 'Governance & Compliance Policies',
    shortLabel: 'Governance',
    description: 'Security SLAs, double-entry integrity & compliance guidelines',
    icon: FileText,
    masterOnly: false,
  },
];

export default function AdminSystemSettingsPage() {
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const { user, accessToken, setAdminSession } = useAdminStore();
  const isMaster = Boolean(user && isMasterAdminRole(user.role));
  const dropdownRef = React.useRef<HTMLDivElement>(null);

  const visibleTabs = React.useMemo(
    () => ADMIN_TABS.filter((t) => !t.masterOnly || isMaster),
    [isMaster],
  );
  const requestedTab = searchParams.get('tab') || '';
  const defaultTabId = isMaster ? 'admin-assignment' : 'wallets';

  // Tab State (synced cleanly with ?tab= without full reload)
  const [activeTabId, setActiveTabId] = React.useState(() => {
    if (requestedTab && visibleTabs.some((t) => t.id === requestedTab)) {
      return requestedTab;
    }
    return defaultTabId;
  });
  const [dropdownOpen, setDropdownOpen] = React.useState(false);

  const prevRequestedTabRef = React.useRef(requestedTab);

  React.useEffect(() => {
    if (requestedTab !== prevRequestedTabRef.current) {
      prevRequestedTabRef.current = requestedTab;
      if (requestedTab && visibleTabs.some((t) => t.id === requestedTab)) {
        setActiveTabId(requestedTab);
        return;
      }
    }
    if (!visibleTabs.some((t) => t.id === activeTabId)) {
      if (requestedTab && visibleTabs.some((t) => t.id === requestedTab)) {
        setActiveTabId(requestedTab);
      } else {
        setActiveTabId(defaultTabId);
      }
    }
  }, [requestedTab, visibleTabs, activeTabId, defaultTabId]);

  // Close dropdown on outside click
  React.useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setDropdownOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const [feedback, setFeedback] = React.useState<{
    type: 'ok' | 'err';
    message: string;
  } | null>(null);

  // Tutorial State
  const [tutorialUpdating, setTutorialUpdating] = React.useState(false);
  const [tutorialNotice, setTutorialNotice] = React.useState<string | null>(null);

  const tutorialEnabled = user?.tutorialEnabled ?? true;
  const tutorialCompleted = user?.tutorialCompleted ?? false;

  // Market Data Configuration Query & Mutation
  const { data: marketConfig } = useQuery<{
    provider: string;
    wsBaseUrl: string;
    symbols: MarketSymbolConfig[];
  }>({
    queryKey: ['admin-market-data'],
    queryFn: () => adminApi('/admin/market-data'),
    enabled: isMaster && Boolean(accessToken),
  });

  const [marketSymbols, setMarketSymbols] = React.useState<MarketSymbolConfig[]>([]);

  React.useEffect(() => {
    if (marketConfig?.symbols) {
      setMarketSymbols(marketConfig.symbols);
    }
  }, [marketConfig]);

  const updateMarketConfigMutation = useMutation({
    mutationFn: (symbolsToSave: MarketSymbolConfig[]) =>
      adminApi('/admin/market-data', {
        method: 'PUT',
        body: JSON.stringify({ symbols: symbolsToSave }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-market-data'] });
      setFeedback({ type: 'ok', message: 'Market data configuration updated successfully.' });
    },
    onError: (err) => {
      setFeedback({
        type: 'err',
        message: err instanceof AdminApiError ? err.message : 'Failed to update market data.',
      });
    },
  });

  const handleToggleSymbolActive = (symbolId: string) => {
    const updated = marketSymbols.map((s) =>
      s.id === symbolId ? { ...s, isActive: !s.isActive } : s,
    );
    setMarketSymbols(updated);
    updateMarketConfigMutation.mutate(updated);
  };

  const handleRemoveSymbol = (symbolId: string) => {
    if (marketSymbols.length <= 1) {
      alert('At least one market symbol must remain configured.');
      return;
    }
    const updated = marketSymbols.filter((s) => s.id !== symbolId);
    setMarketSymbols(updated);
    updateMarketConfigMutation.mutate(updated);
  };

  // New Symbol Form State
  const [newSymbolInput, setNewSymbolInput] = React.useState({
    symbol: '',
    name: '',
    baseAsset: '',
    quoteAsset: 'USDT',
    stream: '',
  });

  const handleAddSymbol = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSymbolInput.symbol || !newSymbolInput.name) return;
    const cleanSym = newSymbolInput.symbol.toUpperCase().trim();
    const cleanBase = (newSymbolInput.baseAsset || cleanSym.replace('USDT', ''))
      .toUpperCase()
      .trim();
    const cleanStream = (newSymbolInput.stream || `${cleanSym.toLowerCase()}@ticker`).trim();

    const newObj: MarketSymbolConfig = {
      id: cleanSym,
      symbol: cleanSym,
      name: newSymbolInput.name.trim(),
      baseAsset: cleanBase,
      quoteAsset: newSymbolInput.quoteAsset.toUpperCase().trim(),
      stream: cleanStream,
      isActive: true,
      displayOrder: marketSymbols.length + 1,
    };

    const updated = [...marketSymbols, newObj];
    setMarketSymbols(updated);
    updateMarketConfigMutation.mutate(updated);
    setNewSymbolInput({ symbol: '', name: '', baseAsset: '', quoteAsset: 'USDT', stream: '' });
  };

  // Live WebSocket Test Monitor
  const [wsStatus, setWsStatus] = React.useState<'CONNECTING' | 'CONNECTED' | 'DISCONNECTED'>(
    'CONNECTING',
  );
  const [liveTick, setLiveTick] = React.useState<{
    symbol: string;
    price: string;
    change: string;
    changePercent: string;
    high: string;
    low: string;
    volume: string;
    timestamp: number;
  } | null>(null);

  React.useEffect(() => {
    if (activeTabId !== 'market-data') return;
    let ws: WebSocket | null = null;
    let cancelled = false;

    try {
      setWsStatus('CONNECTING');
      ws = new WebSocket('wss://stream.binance.com:9443/ws/btcusdt@ticker');
      ws.onopen = () => {
        if (!cancelled) setWsStatus('CONNECTED');
      };
      ws.onmessage = (event) => {
        if (cancelled) return;
        try {
          const data = JSON.parse(event.data);
          if (data && data.s) {
            setLiveTick({
              symbol: data.s,
              price: data.c,
              change: data.p,
              changePercent: data.P,
              high: data.h,
              low: data.l,
              volume: data.v,
              timestamp: Date.now(),
            });
          }
        } catch {}
      };
      ws.onerror = () => {
        if (!cancelled) setWsStatus('DISCONNECTED');
      };
      ws.onclose = () => {
        if (!cancelled) setWsStatus('DISCONNECTED');
      };
    } catch {
      setWsStatus('DISCONNECTED');
    }

    return () => {
      cancelled = true;
      if (ws) ws.close();
    };
  }, [activeTabId]);

  const handleToggleAdminTutorial = async (enabled: boolean) => {
    setTutorialUpdating(true);
    setTutorialNotice(null);
    try {
      await adminApi('/users/me/tutorial', {
        method: 'PATCH',
        body: JSON.stringify({ tutorialEnabled: enabled }),
      });
      if (user) {
        setAdminSession(accessToken, { ...user, tutorialEnabled: enabled });
      }
      setTutorialNotice(
        enabled
          ? 'Admin Console Tutorial Mode enabled. New operators will be guided automatically.'
          : 'Admin Console Tutorial Mode disabled.',
      );
    } catch {
      // ignore
    } finally {
      setTutorialUpdating(false);
    }
  };

  const handleResetAdminTutorial = async () => {
    setTutorialUpdating(true);
    setTutorialNotice(null);
    try {
      if (user?.uid) {
        sessionStorage.removeItem(`navrix_tour_skipped_${user.uid}`);
      }
      await adminApi('/users/me/tutorial', {
        method: 'PATCH',
        body: JSON.stringify({ reset: true }),
      });
      if (user) {
        setAdminSession(accessToken, {
          ...user,
          tutorialCompleted: false,
          tutorialCompletedAt: null,
        });
      }
      setTutorialNotice('Admin tutorial progress reset. Launching interactive tour...');
      startTutorialTour(0);
    } catch {
      startTutorialTour(0);
    } finally {
      setTutorialUpdating(false);
    }
  };

  const { data: settings = [] } = useQuery({
    queryKey: ['admin-settings'],
    queryFn: () => adminApi<SystemSettingRow[]>('/admin/settings'),
    enabled: isMaster && Boolean(accessToken),
  });

  const handleSelectTab = (id: string) => {
    setActiveTabId(id);
    setDropdownOpen(false);
    if (typeof window !== 'undefined') {
      const nextUrl = `${window.location.pathname}?tab=${encodeURIComponent(id)}`;
      window.history.replaceState(null, '', nextUrl);
    }
  };

  const activeTab = visibleTabs.find((t) => t.id === activeTabId) || visibleTabs[0];
  const ActiveIcon = activeTab.icon;

  return (
    <div className={styles.container}>
      {/* Header */}
      <div className={styles.header}>
        <h1 className={styles.headerTitle}>
          <Settings className="h-6 w-6 text-amber-400 shrink-0" />
          <span>Admin Settings</span>
        </h1>
        <p className={styles.headerDesc}>
          Unified administration hub for staff assignments, receiving wallets, investment vault
          plans, and runtime governance parameters.
        </p>
      </div>

      {/* Compliance Notice Banner */}
      <div className="mb-4 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 sm:px-4 py-3 text-xs text-amber-200 flex items-start gap-2.5">
        <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5 text-amber-400" />
        <div className="min-w-0">
          <strong>Compliance &amp; Custody Notice:</strong> Only public receiving wallet addresses
          belong in configuration. Never enter private keys or seed phrases. Double-entry
          transactions are append-only.
        </div>
      </div>

      {/* Category Dropdown Under Header (Mobile & Touch Optimized) */}
      <div className={styles.dropdownWrapper} ref={dropdownRef}>
        <div className="text-[11px] font-semibold uppercase tracking-wider text-amber-400/80 mb-1.5 flex items-center justify-between">
          <span>Admin Settings Section</span>
          <span className="text-slate-400 font-normal">Tap to switch category</span>
        </div>

        <button
          type="button"
          onClick={() => setDropdownOpen(!dropdownOpen)}
          className={styles.dropdownTrigger}
          aria-expanded={dropdownOpen}
          aria-haspopup="listbox"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-400/15 border border-amber-400/30 text-amber-400">
              <ActiveIcon className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold text-white truncate">{activeTab.label}</span>
                {activeTab.id === 'tutorial' && tutorialCompleted && (
                  <span className="inline-flex items-center rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-300 border border-emerald-500/40">
                    Done
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-400 truncate">{activeTab.description}</p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0 ml-3 text-amber-400">
            <span className="text-xs font-semibold hidden sm:inline">Change</span>
            <motion.div animate={{ rotate: dropdownOpen ? 180 : 0 }} transition={{ duration: 0.2 }}>
              <ChevronDown className="h-5 w-5" />
            </motion.div>
          </div>
        </button>

        {/* Animated Dropdown Menu */}
        <AnimatePresence>
          {dropdownOpen && (
            <motion.div
              key="admin-settings-dropdown"
              initial={{ opacity: 0, y: -8, scaleY: 0.95 }}
              animate={{ opacity: 1, y: 0, scaleY: 1 }}
              exit={{ opacity: 0, y: -8, scaleY: 0.95 }}
              transition={{ duration: 0.16, ease: 'easeOut' }}
              style={{ transformOrigin: 'top center' }}
              className={styles.dropdownMenu}
              role="listbox"
            >
              {visibleTabs.map((tab) => {
                const TabIcon = tab.icon;
                const isCurrent = tab.id === activeTabId;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => handleSelectTab(tab.id)}
                    className={`${styles.dropdownItem} ${isCurrent ? styles.dropdownItemActive : ''}`}
                    role="option"
                    aria-selected={isCurrent}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                          isCurrent
                            ? 'bg-amber-400/20 text-amber-300 border border-amber-400/40'
                            : 'bg-slate-800/80 text-slate-400'
                        }`}
                      >
                        <TabIcon className="h-4 w-4" />
                      </div>
                      <div className="min-w-0 text-left">
                        <div className="text-xs font-bold text-white truncate">{tab.label}</div>
                        <div className="text-[11px] text-slate-400 truncate">{tab.description}</div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0 ml-2">
                      {tab.id === 'tutorial' && tutorialCompleted && (
                        <span className="inline-flex rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                          Done
                        </span>
                      )}
                      {isCurrent && <CheckCircle2 className="h-4 w-4 text-amber-400" />}
                    </div>
                  </button>
                );
              })}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Desktop Horizontal Tabs */}
      <div className={styles.desktopTabs} role="tablist" aria-label="Settings Sections">
        {visibleTabs.map((tab) => {
          const TabIcon = tab.icon;
          const isCurrent = tab.id === activeTabId;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isCurrent}
              onClick={() => handleSelectTab(tab.id)}
              className={`${styles.tabBtn} ${isCurrent ? styles.tabBtnActive : ''}`}
            >
              <TabIcon className="h-4 w-4 shrink-0" />
              <span>{tab.shortLabel}</span>
              {tab.id === 'tutorial' && tutorialCompleted && (
                <span className="h-2 w-2 rounded-full bg-emerald-400 ml-0.5" />
              )}
            </button>
          );
        })}
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`mb-5 rounded-xl border px-4 py-3 text-sm font-medium flex items-center justify-between gap-3 ${
            feedback.type === 'ok'
              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
              : 'border-rose-500/40 bg-rose-500/10 text-rose-300'
          }`}
        >
          <span>{feedback.message}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs underline hover:opacity-80"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Animated Tab Switcher Container */}
      <AnimatePresence mode="wait">
        <motion.div
          key={activeTabId}
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -14 }}
          transition={{ duration: 0.2, ease: 'easeOut' }}
          className="w-full"
        >
          {/* TAB: ADMIN ASSIGNMENT */}
          {activeTabId === 'admin-assignment' && isMaster && <AdminStaffGovernancePage embedded />}

          {/* TAB: WALLET MANAGEMENT */}
          {activeTabId === 'wallets' && <AdminWalletsPage embedded />}

          {/* TAB: VAULT MANAGEMENT */}
          {activeTabId === 'vaults' && <AdminVaultsPage embedded />}

          {/* TAB: BLOCKCHAIN & CUSTODY */}
          {activeTabId === 'blockchain' && isMaster && (
            <div className="space-y-4">
              <section className={styles.panel}>
                <h2 className="text-base sm:text-lg font-bold mb-4 flex items-center gap-2">
                  <Coins className="h-5 w-5 text-amber-400" />
                  <span>BEP-20 Network &amp; Treasury Wallets</span>
                </h2>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Receiving Treasury Address */}
                  <div className="p-4 rounded-xl border border-amber-500/30 bg-amber-950/15">
                    <div className="text-xs font-semibold text-amber-300 uppercase tracking-wider mb-1">
                      Platform Receiving Treasury Address
                    </div>
                    <div className="text-[11px] text-slate-400 mb-2">
                      Inbound investor deposits are matched and routed to this address.
                    </div>
                    <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-700 font-mono text-xs text-amber-300 break-all flex items-center justify-between gap-2">
                      <span>
                        {settings.find((s) => s.key === 'RECEIVING_WALLET_ADDRESS')?.value ||
                          '0x98386622d3937c0A3582E07aEc06041C3fb7b521'}
                      </span>
                      <CopyButton
                        value={
                          settings.find((s) => s.key === 'RECEIVING_WALLET_ADDRESS')?.value ||
                          '0x98386622d3937c0A3582E07aEc06041C3fb7b521'
                        }
                        label="Copy"
                      />
                    </div>
                  </div>

                  {/* USDT Contract Address */}
                  <div className="p-4 rounded-xl border border-emerald-500/30 bg-emerald-950/15">
                    <div className="text-xs font-semibold text-emerald-300 uppercase tracking-wider mb-1">
                      BEP-20 USDT Token Contract
                    </div>
                    <div className="text-[11px] text-slate-400 mb-2">
                      Official Binance-Peg BSC USD smart contract used for token validation.
                    </div>
                    <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-700 font-mono text-xs text-emerald-300 break-all flex items-center justify-between gap-2">
                      <span>
                        {settings.find((s) => s.key === 'USDT_CONTRACT_ADDRESS')?.value ||
                          '0x55d398326f99059fF775485246999027B3197955'}
                      </span>
                      <CopyButton
                        value={
                          settings.find((s) => s.key === 'USDT_CONTRACT_ADDRESS')?.value ||
                          '0x55d398326f99059fF775485246999027B3197955'
                        }
                        label="Copy"
                      />
                    </div>
                  </div>

                  {/* Blockchain Mode */}
                  <div className="p-4 rounded-xl border border-slate-700 bg-slate-900/60">
                    <div className="text-xs font-semibold text-white uppercase tracking-wider mb-1">
                      Execution Mode
                    </div>
                    <div className="text-[11px] text-slate-400 mb-2">
                      RPC provider network mode (TESTNET vs MAINNET)
                    </div>
                    <div className="font-mono text-sm font-bold text-amber-400">
                      {settings.find((s) => s.key === 'BLOCKCHAIN_MODE')?.value || 'TESTNET'}
                    </div>
                  </div>

                  {/* Required Confirmations */}
                  <div className="p-4 rounded-xl border border-slate-700 bg-slate-900/60">
                    <div className="text-xs font-semibold text-white uppercase tracking-wider mb-1">
                      Required BSC Confirmations
                    </div>
                    <div className="text-[11px] text-slate-400 mb-2">
                      Number of mined blocks required before automated verification
                    </div>
                    <div className="font-mono text-sm font-bold text-amber-400">
                      {settings.find((s) => s.key === 'REQUIRED_CONFIRMATIONS')?.value || '12'}{' '}
                      Blocks
                    </div>
                  </div>
                </div>
              </section>
            </div>
          )}

          {/* TAB: MARKET DATA & FEEDS */}
          {activeTabId === 'market-data' && isMaster && (
            <div className="space-y-5">
              {/* Live WebSocket Feed Diagnostics */}
              <section className={styles.panel}>
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
                  <div>
                    <div className="text-xs font-bold uppercase tracking-wider text-amber-400">
                      WebSocket Telemetry
                    </div>
                    <h2 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
                      <Radio className="h-5 w-5 text-amber-400" />
                      Live Binance WebSocket Feed Diagnostics
                    </h2>
                  </div>

                  <div>
                    {wsStatus === 'CONNECTED' ? (
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 px-3 py-1 text-xs font-bold text-emerald-300">
                        <Wifi className="h-3.5 w-3.5 text-emerald-400 animate-pulse" />
                        Live Feed Connected (Binance)
                      </span>
                    ) : wsStatus === 'CONNECTING' ? (
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 border border-amber-500/30 px-3 py-1 text-xs font-bold text-amber-300">
                        <Radio className="h-3.5 w-3.5 text-amber-400 animate-spin" />
                        Connecting to WebSocket...
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-500/15 border border-rose-500/30 px-3 py-1 text-xs font-bold text-rose-300">
                        <WifiOff className="h-3.5 w-3.5 text-rose-400" />
                        Disconnected
                      </span>
                    )}
                  </div>
                </div>

                <div className="mt-4 p-3 rounded-xl bg-slate-950/80 border border-slate-800 text-xs font-mono text-slate-300 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-slate-500">Active Test Stream:</span>
                    <span className="text-amber-400 font-bold">
                      wss://stream.binance.com:9443/ws/btcusdt@ticker
                    </span>
                  </div>
                  {liveTick && (
                    <div className="text-slate-400 text-[11px]">
                      Last Tick: {new Date(liveTick.timestamp).toLocaleTimeString()}
                    </div>
                  )}
                </div>

                {liveTick ? (
                  <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="p-3 rounded-xl border border-slate-800 bg-slate-900/60">
                      <div className="text-[11px] text-slate-400 uppercase tracking-wider">
                        Live BTC Price
                      </div>
                      <div className="mt-1 font-mono text-base sm:text-lg font-bold text-amber-300">
                        $
                        {Number(liveTick.price).toLocaleString('en-US', {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}
                      </div>
                    </div>
                    <div className="p-3 rounded-xl border border-slate-800 bg-slate-900/60">
                      <div className="text-[11px] text-slate-400 uppercase tracking-wider">
                        24h Change
                      </div>
                      <div
                        className={`mt-1 font-mono text-base sm:text-lg font-bold ${Number(liveTick.changePercent) >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}
                      >
                        {Number(liveTick.changePercent) >= 0 ? '+' : ''}
                        {Number(liveTick.changePercent).toFixed(2)}%
                      </div>
                    </div>
                    <div className="p-3 rounded-xl border border-slate-800 bg-slate-900/60">
                      <div className="text-[11px] text-slate-400 uppercase tracking-wider">
                        24h High
                      </div>
                      <div className="mt-1 font-mono text-sm sm:text-base font-bold text-slate-200">
                        $
                        {Number(liveTick.high).toLocaleString('en-US', {
                          minimumFractionDigits: 2,
                        })}
                      </div>
                    </div>
                    <div className="p-3 rounded-xl border border-slate-800 bg-slate-900/60">
                      <div className="text-[11px] text-slate-400 uppercase tracking-wider">
                        24h Low
                      </div>
                      <div className="mt-1 font-mono text-sm sm:text-base font-bold text-slate-200">
                        $
                        {Number(liveTick.low).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="mt-4 py-6 text-center text-xs text-slate-400">
                    Awaiting live ticker payload from Binance WebSocket...
                  </div>
                )}
              </section>

              {/* Supported Market Assets & Dashboard Visibility */}
              <section className={styles.panel}>
                <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                  <div>
                    <h2 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
                      <TrendingUp className="h-5 w-5 text-amber-400" />
                      Supported Market Assets &amp; Dashboard Feeds
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-400">
                      Manage which assets appear on the User Dashboard real-time market chart.
                      Changes take effect immediately.
                    </p>
                  </div>
                </div>

                <div className="space-y-3">
                  {marketSymbols.map((item) => (
                    <div
                      key={item.id}
                      className="p-4 rounded-xl border border-slate-800 bg-slate-900/60 flex flex-wrap items-center justify-between gap-4"
                    >
                      <div className="flex items-center gap-3">
                        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-400/10 border border-amber-400/20 text-amber-400 font-bold font-mono text-xs">
                          {item.baseAsset}
                        </div>
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-sm text-white">{item.name}</span>
                            <span className="font-mono text-xs px-2 py-0.5 rounded bg-slate-800 border border-slate-700 text-amber-400">
                              {item.symbol}
                            </span>
                          </div>
                          <div className="mt-0.5 text-xs font-mono text-slate-400">
                            Stream: <span className="text-slate-300">{item.stream}</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => handleToggleSymbolActive(item.id)}
                          className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold transition-all ${
                            item.isActive
                              ? 'bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/25'
                              : 'bg-slate-800 border border-slate-700 text-slate-400 hover:bg-slate-750'
                          }`}
                        >
                          <span
                            className={`h-2 w-2 rounded-full ${item.isActive ? 'bg-emerald-400' : 'bg-slate-500'}`}
                          />
                          {item.isActive ? 'Visible on Dashboard' : 'Hidden from Dashboard'}
                        </button>

                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleRemoveSymbol(item.id)}
                          className="text-rose-400 hover:text-rose-300 hover:bg-rose-950/30 text-xs"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Add Custom Symbol Section */}
                <div className="mt-6 pt-5 border-t border-slate-800">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-amber-400 mb-3 flex items-center gap-1.5">
                    <Plus className="h-4 w-4" /> Add Custom Market Asset
                  </h3>
                  <form
                    onSubmit={handleAddSymbol}
                    className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3"
                  >
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                        Symbol (e.g. XRPUSDT)
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="XRPUSDT"
                        value={newSymbolInput.symbol}
                        onChange={(e) =>
                          setNewSymbolInput({ ...newSymbolInput, symbol: e.target.value })
                        }
                        className="w-full rounded-lg bg-slate-950 border border-slate-800 px-3 py-2 text-xs font-mono text-white focus:border-amber-400 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                        Asset Name
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="Ripple / Tether"
                        value={newSymbolInput.name}
                        onChange={(e) =>
                          setNewSymbolInput({ ...newSymbolInput, name: e.target.value })
                        }
                        className="w-full rounded-lg bg-slate-950 border border-slate-800 px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                        Base Asset
                      </label>
                      <input
                        type="text"
                        placeholder="XRP"
                        value={newSymbolInput.baseAsset}
                        onChange={(e) =>
                          setNewSymbolInput({ ...newSymbolInput, baseAsset: e.target.value })
                        }
                        className="w-full rounded-lg bg-slate-950 border border-slate-800 px-3 py-2 text-xs font-mono text-white focus:border-amber-400 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                        Binance Stream
                      </label>
                      <input
                        type="text"
                        placeholder="xrpusdt@ticker"
                        value={newSymbolInput.stream}
                        onChange={(e) =>
                          setNewSymbolInput({ ...newSymbolInput, stream: e.target.value })
                        }
                        className="w-full rounded-lg bg-slate-950 border border-slate-800 px-3 py-2 text-xs font-mono text-white focus:border-amber-400 focus:outline-none"
                      />
                    </div>
                    <div className="flex items-end">
                      <Button
                        type="submit"
                        variant="gold"
                        size="sm"
                        isLoading={updateMarketConfigMutation.isPending}
                        className="w-full text-xs h-[38px]"
                      >
                        <Plus className="h-3.5 w-3.5 mr-1" /> Add Asset
                      </Button>
                    </div>
                  </form>
                </div>
              </section>
            </div>
          )}

          {/* TAB 3: ADMIN TUTORIAL SYSTEM */}
          {activeTabId === 'tutorial' && (
            <section className={styles.panel}>
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-amber-400/15 border border-amber-400/30 text-amber-400 shrink-0">
                    <Sparkles className="h-5 w-5" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2.5">
                      <h2 className="text-base sm:text-lg font-bold text-white">
                        Admin Console Interactive Tutorial
                      </h2>
                      {tutorialCompleted ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-0.5 text-xs font-bold text-emerald-300">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Completed
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 border border-amber-500/30 px-2.5 py-0.5 text-xs font-bold text-amber-300">
                          <HelpCircle className="h-3.5 w-3.5" />
                          Ready / Incomplete
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-slate-400 max-w-2xl">
                      Comprehensive interactive walkthrough covering the Ops Command Deck, Deposits
                      Verification Queue, Outbound Withdrawals Escrow, 10-Tier Referral Chain
                      Management, Yield Engine, and Immutable Double-Entry Ledger.
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
                  <Button
                    type="button"
                    variant="gold"
                    onClick={() => startTutorialTour(0)}
                    className="gap-1.5 flex-1 sm:flex-initial"
                  >
                    <Sparkles className="h-4 w-4" />
                    Review Tutorial
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={tutorialUpdating}
                    onClick={handleResetAdminTutorial}
                    className="gap-1.5 text-xs opacity-80 hover:opacity-100 flex-1 sm:flex-initial"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Reset &amp; Restart
                  </Button>
                </div>
              </div>

              {tutorialNotice && (
                <div className="mt-4 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-300">
                  {tutorialNotice}
                </div>
              )}

              <div className="mt-5 pt-4 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-4">
                <div className="min-w-0 max-w-xl">
                  <div className="text-xs font-semibold text-slate-200">
                    Auto-Launch Tutorial on Admin First-Time Logins
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    Automatically launch the guided onboarding tour for new operators who have not
                    yet completed it.
                  </div>
                </div>

                <label className="relative inline-flex cursor-pointer items-center shrink-0">
                  <input
                    type="checkbox"
                    checked={tutorialEnabled}
                    disabled={tutorialUpdating}
                    onChange={(e) => handleToggleAdminTutorial(e.target.checked)}
                    className="peer sr-only"
                  />
                  <div className="h-6 w-11 rounded-full bg-slate-800 peer-checked:bg-amber-500 peer-focus:ring-2 peer-focus:ring-amber-400/20 after:absolute after:top-[2px] after:left-[2px] after:h-5 after:w-5 after:rounded-full after:bg-white after:transition-all after:content-[''] peer-checked:after:translate-x-full peer-checked:after:border-white" />
                </label>
              </div>

              {/* Admin Tour Breakdown Cards */}
              <div className="mt-6 pt-5 border-t border-slate-800/80">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-3">
                  Admin Tour Modules
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  <div className="p-3.5 rounded-xl border border-slate-800 bg-slate-900/40 text-xs">
                    <div className="font-bold text-amber-300">1. Command Deck</div>
                    <div className="text-slate-400 mt-1">
                      Real-time treasury, aggregate equity, 24h SLA alerts.
                    </div>
                  </div>
                  <div className="p-3.5 rounded-xl border border-slate-800 bg-slate-900/40 text-xs">
                    <div className="font-bold text-amber-300">2. Deposits Verification</div>
                    <div className="text-slate-400 mt-1">
                      BSC cryptographic validation, confirmations, manual overrides.
                    </div>
                  </div>
                  <div className="p-3.5 rounded-xl border border-slate-800 bg-slate-900/40 text-xs">
                    <div className="font-bold text-amber-300">3. Outbound Escrow</div>
                    <div className="text-slate-400 mt-1">
                      Mandatory user wallet verification, approvals &amp; security holds.
                    </div>
                  </div>
                  <div className="p-3.5 rounded-xl border border-slate-800 bg-slate-900/40 text-xs">
                    <div className="font-bold text-amber-300">4. Referral Chain</div>
                    <div className="text-slate-400 mt-1">
                      10-tier tree hierarchy, commission percentages, qualification.
                    </div>
                  </div>
                  <div className="p-3.5 rounded-xl border border-slate-800 bg-slate-900/40 text-xs">
                    <div className="font-bold text-amber-300">5. Yield Engine</div>
                    <div className="text-slate-400 mt-1">
                      Automated cron accruals, audit logs, and distribution safety.
                    </div>
                  </div>
                  <div className="p-3.5 rounded-xl border border-slate-800 bg-slate-900/40 text-xs">
                    <div className="font-bold text-amber-300">6. Double-Entry Ledger</div>
                    <div className="text-slate-400 mt-1">
                      Append-only journal where Debits strictly equal Credits.
                    </div>
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* TAB 4: GOVERNANCE & COMPLIANCE POLICIES */}
          {activeTabId === 'audit' && (
            <section className={styles.panel}>
              <h2 className="text-base sm:text-lg font-bold mb-4 flex items-center gap-2">
                <FileText className="h-5 w-5 text-amber-400" />
                <span>Governance, Security SLAs &amp; Invariant Rules</span>
              </h2>

              <div className="space-y-4 text-xs text-slate-300">
                <div className="p-4 rounded-xl border border-slate-800 bg-slate-900/50 space-y-2">
                  <div className="font-bold text-amber-300 text-sm">
                    1. Double-Entry Accounting Invariant
                  </div>
                  <p className="leading-relaxed text-slate-400">
                    The platform enforces a mathematical zero-sum invariant: for every ledger
                    journal entry, the sum of debits must strictly equal the sum of credits. Direct
                    balance mutations are prohibited.
                  </p>
                </div>

                <div className="p-4 rounded-xl border border-slate-800 bg-slate-900/50 space-y-2">
                  <div className="font-bold text-amber-300 text-sm">
                    2. Mandatory Destination Wallet Validation
                  </div>
                  <p className="leading-relaxed text-slate-400">
                    Withdrawals are strictly routed to the investor&apos;s registered BEP-20 wallet
                    ID. Modifying a destination wallet automatically applies a security hold before
                    outbound settlement is permissible.
                  </p>
                </div>

                <div className="p-4 rounded-xl border border-slate-800 bg-slate-900/50 space-y-2">
                  <div className="font-bold text-amber-300 text-sm">
                    3. Administrative Audit Trail
                  </div>
                  <p className="leading-relaxed text-slate-400">
                    All administrative updates (system parameter modifications, manual transaction
                    approvals, operator logins) are permanently written to MySQL{' '}
                    <code className="text-amber-400 font-mono">admin_audit_logs</code>.
                  </p>
                </div>
              </div>
            </section>
          )}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
