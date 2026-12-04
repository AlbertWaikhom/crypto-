'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  ChevronDown,
  Coins,
  Edit2,
  Lock,
  Plus,
  Power,
  Search,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import { Button, CopyButton, EmptyState } from '@navrix/ui';
import { adminApi, AdminApiError } from '../../../lib/api';
import styles from './wallets.module.css';

interface PlatformWalletItem {
  id: string;
  name: string;
  symbol: string;
  network: string;
  walletAddress: string;
  paymentInstructions: string;
  minDeposit: number;
  maxDeposit: number;
  minWithdrawal?: number;
  maxWithdrawal?: number;
  withdrawalFeeType?: 'FIXED' | 'PERCENT';
  withdrawalFeeValue?: number;
  withdrawalNetworkFee?: number;
  withdrawalsEnabled?: boolean;
  isActive: boolean;
  isDefault?: boolean;
  depositCount?: number;
  totalVolume?: string;
  createdAt: string;
  updatedAt: string;
}

interface WalletNetworkOption {
  id: string;
  label: string;
  symbol: string;
  network: string;
  defaultMin: string;
  defaultMax: string;
  defaultMinWithdrawal?: string;
  defaultMaxWithdrawal?: string;
  addressHint: string;
  instructions: string;
}

const SUPPORTED_WALLET_OPTIONS: WalletNetworkOption[] = [
  {
    id: 'usdt-bep20',
    label: 'USDT — BNB Smart Chain (BEP-20)',
    symbol: 'USDT',
    network: 'BEP20',
    defaultMin: '10',
    defaultMax: '100000',
    defaultMinWithdrawal: '10',
    defaultMaxWithdrawal: '10000',
    addressHint: 'Enter 0x... BEP-20 address',
    instructions:
      'Transfer BEP-20 USDT over BNB Smart Chain (BSC). Funds are automatically detected and credited.',
  },
  {
    id: 'usdt-trc20',
    label: 'USDT — TRON Network (TRC-20)',
    symbol: 'USDT',
    network: 'TRC20',
    defaultMin: '10',
    defaultMax: '100000',
    defaultMinWithdrawal: '20',
    defaultMaxWithdrawal: '5000',
    addressHint: 'Enter T... TRON TRC-20 address',
    instructions:
      'Send TRC-20 USDT strictly via the TRON network. Low network gas fees with rapid settlement.',
  },
  {
    id: 'usdt-erc20',
    label: 'USDT — Ethereum (ERC-20)',
    symbol: 'USDT',
    network: 'ERC20',
    defaultMin: '10',
    defaultMax: '100000',
    defaultMinWithdrawal: '50',
    defaultMaxWithdrawal: '20000',
    addressHint: 'Enter 0x... Ethereum ERC-20 address',
    instructions:
      'Send USDT via Ethereum ERC-20 standard. Ensure adequate ETH is reserved in your outbound wallet for gas fees.',
  },
  {
    id: 'usdc-bep20',
    label: 'USDC — BNB Smart Chain (BEP-20)',
    symbol: 'USDC',
    network: 'BEP20',
    defaultMin: '10',
    defaultMax: '100000',
    defaultMinWithdrawal: '10',
    defaultMaxWithdrawal: '10000',
    addressHint: 'Enter 0x... BEP-20 address',
    instructions:
      'Transfer BEP-20 USDC strictly over BNB Smart Chain (BSC). Verify network before dispatch.',
  },
  {
    id: 'usdc-erc20',
    label: 'USDC — Ethereum (ERC-20)',
    symbol: 'USDC',
    network: 'ERC20',
    defaultMin: '10',
    defaultMax: '100000',
    defaultMinWithdrawal: '50',
    defaultMaxWithdrawal: '20000',
    addressHint: 'Enter 0x... Ethereum ERC-20 address',
    instructions:
      'Send USDC via Ethereum ERC-20 standard. Ensure adequate ETH is available for network gas fees.',
  },
  {
    id: 'btc-native',
    label: 'Bitcoin (BTC Native)',
    symbol: 'BTC',
    network: 'BTC',
    defaultMin: '50',
    defaultMax: '100000',
    defaultMinWithdrawal: '25',
    defaultMaxWithdrawal: '25000',
    addressHint: 'Enter bc1..., 1..., or 3... BTC address',
    instructions:
      'Send Native Bitcoin (BTC) to this address. Requires 3 blockchain network confirmations.',
  },
  {
    id: 'eth-native',
    label: 'Ethereum (ETH Native)',
    symbol: 'ETH',
    network: 'ETH',
    defaultMin: '50',
    defaultMax: '100000',
    defaultMinWithdrawal: '25',
    defaultMaxWithdrawal: '25000',
    addressHint: 'Enter 0x... Ethereum address',
    instructions:
      'Send native ETH directly to this receiving treasury address. Requires 12 network block confirmations.',
  },
  {
    id: 'bnb-bep20',
    label: 'BNB — BNB Smart Chain (BEP-20)',
    symbol: 'BNB',
    network: 'BEP20',
    defaultMin: '10',
    defaultMax: '100000',
    defaultMinWithdrawal: '10',
    defaultMaxWithdrawal: '10000',
    addressHint: 'Enter 0x... BNB Smart Chain address',
    instructions:
      'Send native BNB over BNB Smart Chain (BEP-20). Do not dispatch via BEP-2 memo networks.',
  },
  {
    id: 'sol-native',
    label: 'Solana (SOL Native)',
    symbol: 'SOL',
    network: 'SOL',
    defaultMin: '20',
    defaultMax: '100000',
    defaultMinWithdrawal: '15',
    defaultMaxWithdrawal: '15000',
    addressHint: 'Enter Solana base58 address',
    instructions:
      'Send native SOL strictly on the Solana network. Rapid finality confirmations apply.',
  },
  {
    id: 'usdt-polygon',
    label: 'USDT — Polygon (POS)',
    symbol: 'USDT',
    network: 'POLYGON',
    defaultMin: '10',
    defaultMax: '100000',
    defaultMinWithdrawal: '10',
    defaultMaxWithdrawal: '10000',
    addressHint: 'Enter 0x... Polygon POS address',
    instructions:
      'Send USDT strictly via the Polygon POS network. Ensure adequate POL/MATIC for gas fees.',
  },
];

export default function AdminWalletsPage({ embedded = false }: { embedded?: boolean }) {
  const queryClient = useQueryClient();
  const [search, setSearch] = React.useState('');
  const [modalOpen, setModalOpen] = React.useState(false);
  const [editingWallet, setEditingWallet] = React.useState<PlatformWalletItem | null>(null);

  // Form State
  const [selectedOptionId, setSelectedOptionId] = React.useState('usdt-bep20');
  const [formName, setFormName] = React.useState(SUPPORTED_WALLET_OPTIONS[0].label);
  const [formSymbol, setFormSymbol] = React.useState(SUPPORTED_WALLET_OPTIONS[0].symbol);
  const [formNetwork, setFormNetwork] = React.useState(SUPPORTED_WALLET_OPTIONS[0].network);
  const [formAddress, setFormAddress] = React.useState('');
  const [formInstructions, setFormInstructions] = React.useState(
    SUPPORTED_WALLET_OPTIONS[0].instructions,
  );
  const [formMin, setFormMin] = React.useState(SUPPORTED_WALLET_OPTIONS[0].defaultMin);
  const [formMax, setFormMax] = React.useState(SUPPORTED_WALLET_OPTIONS[0].defaultMax);
  const [formMinWithdrawal, setFormMinWithdrawal] = React.useState('10');
  const [formMaxWithdrawal, setFormMaxWithdrawal] = React.useState('10000');
  const [formWithdrawalFeeType, setFormWithdrawalFeeType] = React.useState<'FIXED' | 'PERCENT'>(
    'FIXED',
  );
  const [formWithdrawalFeeValue, setFormWithdrawalFeeValue] = React.useState('0');
  const [formWithdrawalNetworkFee, setFormWithdrawalNetworkFee] = React.useState('0');
  const [formWithdrawalsEnabled, setFormWithdrawalsEnabled] = React.useState(true);
  const [formActive, setFormActive] = React.useState(true);

  const [feedback, setFeedback] = React.useState<{
    type: 'ok' | 'err';
    message: string;
  } | null>(null);

  const { data: wallets = [] } = useQuery({
    queryKey: ['admin-wallets'],
    queryFn: () => adminApi<PlatformWalletItem[]>('/admin/wallets'),
  });

  // Include legacy wallet identity cleanly in dropdown when editing an older custom-named record
  const walletDropdownOptions = React.useMemo<WalletNetworkOption[]>(() => {
    if (!editingWallet) return SUPPORTED_WALLET_OPTIONS;
    const exactMatch = SUPPORTED_WALLET_OPTIONS.find(
      (opt) => opt.label.toLowerCase() === editingWallet.name.trim().toLowerCase(),
    );
    if (exactMatch) return SUPPORTED_WALLET_OPTIONS;

    return [
      {
        id: 'legacy-existing',
        label: editingWallet.name,
        symbol: editingWallet.symbol.toUpperCase(),
        network: editingWallet.network.toUpperCase(),
        defaultMin: String(editingWallet.minDeposit),
        defaultMax: String(editingWallet.maxDeposit),
        addressHint: 'Enter receiving wallet address',
        instructions: editingWallet.paymentInstructions || '',
      },
      ...SUPPORTED_WALLET_OPTIONS,
    ];
  }, [editingWallet]);

  const activeOption = React.useMemo(
    () =>
      walletDropdownOptions.find((opt) => opt.id === selectedOptionId) || walletDropdownOptions[0],
    [walletDropdownOptions, selectedOptionId],
  );

  const saveMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        name: formName.trim(),
        symbol: formSymbol.trim().toUpperCase(),
        network: formNetwork.trim().toUpperCase(),
        walletAddress: formAddress.trim(),
        paymentInstructions: formInstructions.trim(),
        minDeposit: Number(formMin) || 10,
        maxDeposit: Number(formMax) || 100000,
        minWithdrawal: Number(formMinWithdrawal) || 10,
        maxWithdrawal: Number(formMaxWithdrawal) || 10000,
        withdrawalFeeType: formWithdrawalFeeType,
        withdrawalFeeValue: Number(formWithdrawalFeeValue) || 0,
        withdrawalNetworkFee: Number(formWithdrawalNetworkFee) || 0,
        withdrawalsEnabled: formWithdrawalsEnabled,
        isActive: formActive,
      };
      if (editingWallet) {
        return adminApi(`/admin/wallets/${editingWallet.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
      }
      return adminApi('/admin/wallets', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    onSuccess: () => {
      setFeedback({
        type: 'ok',
        message: editingWallet
          ? `Wallet "${formName}" updated successfully.`
          : `New receiving wallet "${formName}" added successfully.`,
      });
      setModalOpen(false);
      setEditingWallet(null);
      void queryClient.invalidateQueries({ queryKey: ['admin-wallets'] });
      void queryClient.invalidateQueries({ queryKey: ['withdrawal-summary'] });
    },
    onError: (err) => {
      setFeedback({
        type: 'err',
        message: err instanceof AdminApiError ? err.message : 'Failed to save wallet.',
      });
    },
  });

  const toggleStatusMutation = useMutation({
    mutationFn: async ({ id, isActive }: { id: string; isActive: boolean }) => {
      return adminApi(`/admin/wallets/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ isActive }),
      });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin-wallets'] });
      void queryClient.invalidateQueries({ queryKey: ['withdrawal-summary'] });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      return adminApi(`/admin/wallets/${id}`, {
        method: 'DELETE',
      });
    },
    onSuccess: () => {
      setFeedback({ type: 'ok', message: 'Wallet removed successfully.' });
      void queryClient.invalidateQueries({ queryKey: ['admin-wallets'] });
      void queryClient.invalidateQueries({ queryKey: ['withdrawal-summary'] });
    },
    onError: (err) => {
      setFeedback({
        type: 'err',
        message: err instanceof AdminApiError ? err.message : 'Failed to remove wallet.',
      });
    },
  });

  const openAddModal = () => {
    const initial = SUPPORTED_WALLET_OPTIONS[0];
    setEditingWallet(null);
    setSelectedOptionId(initial.id);
    setFormName(initial.label);
    setFormSymbol(initial.symbol);
    setFormNetwork(initial.network);
    setFormAddress('');
    setFormInstructions(initial.instructions);
    setFormMin(initial.defaultMin);
    setFormMax(initial.defaultMax);
    setFormMinWithdrawal(initial.defaultMinWithdrawal || '10');
    setFormMaxWithdrawal(initial.defaultMaxWithdrawal || '10000');
    setFormWithdrawalFeeType('FIXED');
    setFormWithdrawalFeeValue('0');
    setFormWithdrawalNetworkFee('0');
    setFormWithdrawalsEnabled(true);
    setFormActive(true);
    setModalOpen(true);
  };

  const openEditModal = (w: PlatformWalletItem) => {
    setEditingWallet(w);
    const exactMatch = SUPPORTED_WALLET_OPTIONS.find(
      (opt) => opt.label.toLowerCase() === w.name.trim().toLowerCase(),
    );
    setSelectedOptionId(exactMatch ? exactMatch.id : 'legacy-existing');
    setFormName(w.name);
    setFormSymbol(w.symbol);
    setFormNetwork(w.network);
    setFormAddress(w.walletAddress);
    setFormInstructions(w.paymentInstructions || '');
    setFormMin(String(w.minDeposit));
    setFormMax(String(w.maxDeposit));
    setFormMinWithdrawal(String(w.minWithdrawal ?? 20));
    setFormMaxWithdrawal(String(w.maxWithdrawal ?? 50000));
    setFormWithdrawalFeeType(w.withdrawalFeeType === 'PERCENT' ? 'PERCENT' : 'FIXED');
    setFormWithdrawalFeeValue(String(w.withdrawalFeeValue ?? 0));
    setFormWithdrawalNetworkFee(String(w.withdrawalNetworkFee ?? 0));
    setFormWithdrawalsEnabled(w.withdrawalsEnabled !== false);
    setFormActive(w.isActive);
    setModalOpen(true);
  };

  const handleSelectWalletOption = (optionId: string) => {
    const option = walletDropdownOptions.find((opt) => opt.id === optionId);
    if (!option) return;

    setSelectedOptionId(option.id);
    setFormName(option.label);
    setFormSymbol(option.symbol);
    setFormNetwork(option.network);

    if (!editingWallet) {
      setFormInstructions(option.instructions);
      setFormMin(option.defaultMin);
      setFormMax(option.defaultMax);
      setFormMinWithdrawal(option.defaultMinWithdrawal || '10');
      setFormMaxWithdrawal(option.defaultMaxWithdrawal || '10000');
    } else if (
      !formInstructions.trim() ||
      SUPPORTED_WALLET_OPTIONS.some((o) => o.instructions === formInstructions.trim())
    ) {
      setFormInstructions(option.instructions);
    }
  };

  const filteredWallets = wallets.filter(
    (w) =>
      w.name.toLowerCase().includes(search.toLowerCase()) ||
      w.symbol.toLowerCase().includes(search.toLowerCase()) ||
      w.network.toLowerCase().includes(search.toLowerCase()) ||
      w.walletAddress.toLowerCase().includes(search.toLowerCase()),
  );

  const activeCount = wallets.filter((w) => w.isActive).length;
  const totalVolume = wallets.reduce(
    (acc, w) => acc + (w.totalVolume ? Number(w.totalVolume) : 0),
    0,
  );
  const totalDeposits = wallets.reduce((acc, w) => acc + (w.depositCount || 0), 0);

  const getBadgeClass = (network: string) => {
    const norm = network.toUpperCase();
    if (norm.includes('TRC') || norm === 'TRON') return styles.badgeTRC20;
    if (norm.includes('BEP') || norm.includes('BSC')) return styles.badgeBEP20;
    if (norm.includes('ERC') || norm.includes('POLY') || norm.includes('SOL')) {
      return styles.badgeERC20;
    }
    if (norm === 'BTC') return styles.badgeBTC;
    if (norm === 'ETH') return styles.badgeETH;
    return styles.badgeBEP20;
  };

  return (
    <div className={styles.container}>
      {/* Header */}
      <div className={styles.header}>
        {!embedded ? (
          <div className="min-w-0 flex-1">
            <h1 className={styles.headerTitle}>
              <Wallet className="h-5 w-5 sm:h-6 sm:w-6 text-amber-400 shrink-0" />
              <span>Platform Receiving Wallets</span>
            </h1>
            <p className={styles.headerDesc}>
              Manage multiple receiving wallet addresses across networks (USDT BEP20, TRC20, ERC20,
              USDC, BTC, ETH). Only active wallets are presented to investors during deposit
              allocation.
            </p>
          </div>
        ) : (
          <div className="min-w-0 flex-1">
            <h2 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
              <Wallet className="h-5 w-5 text-amber-400 shrink-0" />
              <span>Platform Receiving Wallets</span>
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Manage active multi-network receiving addresses visible during investor deposits.
            </p>
          </div>
        )}

        <Button
          type="button"
          variant="gold"
          onClick={openAddModal}
          className="w-full sm:w-auto justify-center gap-2 shrink-0"
        >
          <Plus className="h-4 w-4" />
          Add Platform Wallet
        </Button>
      </div>

      {/* Stats Ribbon */}
      <div className={styles.statsGrid}>
        <div className={styles.statCard}>
          <div className={styles.statLabel}>Total Wallets</div>
          <div className={styles.statValue}>{wallets.length}</div>
        </div>
        <div className={styles.statCard}>
          <div className={styles.statLabel}>Active for Users</div>
          <div className="text-emerald-400 text-lg sm:text-xl font-mono font-extrabold flex items-center gap-1.5">
            <CheckCircle2 className="h-4 w-4 sm:h-5 sm:w-5 shrink-0" />
            <span>{activeCount} Active</span>
          </div>
        </div>
        <div className={styles.statCard}>
          <div className={styles.statLabel}>Routed Deposits</div>
          <div className={styles.statValue}>{totalDeposits}</div>
        </div>
        <div className={styles.statCard}>
          <div className={styles.statLabel}>Total Volume Handled</div>
          <div className="text-amber-400 text-lg sm:text-xl font-mono font-extrabold truncate">
            ${totalVolume.toLocaleString('en-US', { minimumFractionDigits: 2 })}
          </div>
        </div>
      </div>

      {feedback && (
        <div
          className={`mb-5 rounded-xl border p-3 sm:p-3.5 text-xs sm:text-sm font-medium flex items-center justify-between gap-3 ${
            feedback.type === 'ok'
              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
              : 'border-rose-500/40 bg-rose-500/10 text-rose-300'
          }`}
        >
          <span className="min-w-0 break-words">{feedback.message}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs underline hover:opacity-80 shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Wallets List Section */}
      <section className={styles.card}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <h2 className="text-base sm:text-lg font-bold flex items-center gap-2">
            <Coins className="h-5 w-5 text-amber-400 shrink-0" />
            <span>Configured Payment Networks</span>
          </h2>

          <div className="relative w-full sm:w-64">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter by name, network, address..."
              className={`${styles.input} text-xs py-2 pl-8`}
            />
            <Search className="h-4 w-4 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
          </div>
        </div>

        {filteredWallets.length === 0 ? (
          <EmptyState
            title="No Wallets Found"
            description="Add your first platform receiving wallet or adjust your filter query."
          />
        ) : (
          <div className="space-y-3.5">
            {filteredWallets.map((wallet) => (
              <div
                key={wallet.id}
                className={`rounded-2xl border p-3.5 sm:p-5 transition-all ${
                  wallet.isActive
                    ? 'border-slate-700/80 bg-slate-900/70 hover:border-amber-500/40'
                    : 'border-slate-800 bg-slate-950/40 opacity-70'
                }`}
              >
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 mb-1.5">
                      <span className="text-sm sm:text-base font-bold text-white break-words">
                        {wallet.name}
                      </span>
                      <span className={`${styles.networkBadge} ${getBadgeClass(wallet.network)}`}>
                        {wallet.network}
                      </span>
                      <span className="font-mono text-[11px] sm:text-xs px-2 py-0.5 rounded bg-slate-800 text-slate-300">
                        {wallet.symbol}
                      </span>
                      {wallet.isActive ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-full border border-emerald-500/20">
                          <CheckCircle2 className="h-3 w-3 shrink-0" />
                          Active (Visible to Users)
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-400 bg-slate-800 px-2 py-0.5 rounded-full">
                          Disabled (Hidden)
                        </span>
                      )}
                      {wallet.withdrawalsEnabled !== false && wallet.isActive ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-300 bg-amber-500/10 px-2 py-0.5 rounded-full border border-amber-500/20">
                          Payouts Enabled
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-300 bg-rose-500/10 px-2 py-0.5 rounded-full border border-rose-500/20">
                          Payouts Paused
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] sm:text-xs text-amber-300 mt-2 bg-slate-950/80 p-2.5 rounded-xl border border-slate-800">
                      <span className="break-all font-semibold min-w-0 flex-1">
                        {wallet.walletAddress}
                      </span>
                      <CopyButton value={wallet.walletAddress} label="Copy" />
                    </div>

                    {wallet.paymentInstructions && (
                      <div className="text-xs text-slate-400 mt-2.5 leading-relaxed break-words">
                        <strong className="text-slate-300">Instructions: </strong>
                        {wallet.paymentInstructions}
                      </div>
                    )}

                    <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-400">
                      <span>
                        Deposit: <strong className="text-white">{wallet.minDeposit}</strong>–
                        <strong className="text-white">{wallet.maxDeposit}</strong> {wallet.symbol}
                      </span>
                      <span>
                        Withdraw:{' '}
                        <strong className="text-amber-300">
                          {wallet.minWithdrawal ?? 20}–{wallet.maxWithdrawal ?? 50000}
                        </strong>{' '}
                        {wallet.symbol}
                      </span>
                      <span>
                        Payout Fee:{' '}
                        <strong className="text-slate-200">
                          {Number(wallet.withdrawalFeeValue || 0) > 0
                            ? wallet.withdrawalFeeType === 'PERCENT'
                              ? `${wallet.withdrawalFeeValue}%`
                              : `${wallet.withdrawalFeeValue} ${wallet.symbol}`
                            : '0'}
                          {Number(wallet.withdrawalNetworkFee || 0) > 0
                            ? ` + ${wallet.withdrawalNetworkFee} net`
                            : ''}
                        </strong>
                      </span>
                      <span>
                        Deposits:{' '}
                        <strong className="text-amber-400">{wallet.depositCount || 0}</strong>
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0 pt-2.5 md:pt-0 border-t md:border-t-0 border-slate-800 w-full md:w-auto justify-end">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        toggleStatusMutation.mutate({
                          id: wallet.id,
                          isActive: !wallet.isActive,
                        })
                      }
                      className="flex-1 sm:flex-initial justify-center text-xs gap-1.5"
                    >
                      <Power
                        className={`h-3.5 w-3.5 ${
                          wallet.isActive ? 'text-emerald-400' : 'text-slate-500'
                        }`}
                      />
                      {wallet.isActive ? 'Deactivate' : 'Activate'}
                    </Button>

                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => openEditModal(wallet)}
                      className="flex-1 sm:flex-initial justify-center text-xs gap-1.5"
                    >
                      <Edit2 className="h-3.5 w-3.5" />
                      Edit
                    </Button>

                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        if (
                          confirm(
                            `Are you sure you want to remove wallet "${wallet.name}"? Active user sessions will no longer see this address.`,
                          )
                        ) {
                          deleteMutation.mutate(wallet.id);
                        }
                      }}
                      className="flex-1 sm:flex-initial justify-center text-xs gap-1.5 text-rose-300 hover:text-rose-200 border-rose-500/30 hover:border-rose-500/60"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Remove
                    </Button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Add / Edit Wallet Modal */}
      {modalOpen && (
        <div className={styles.modalBackdrop}>
          <div
            className={styles.modalContent}
            role="dialog"
            aria-modal="true"
            aria-labelledby="wallet-modal-title"
          >
            {/* Pinned Header */}
            <div className={styles.modalHeader}>
              <h2 id="wallet-modal-title" className={styles.modalTitle}>
                <Wallet className="h-5 w-5 text-amber-400 shrink-0" />
                <span>
                  {editingWallet ? 'Edit Platform Wallet' : 'Add New Platform Receiving Wallet'}
                </span>
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close wallet dialog"
                className={styles.modalCloseBtn}
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                saveMutation.mutate();
              }}
              className={styles.modalForm}
            >
              {/* Scrollable Form Body */}
              <div className={styles.modalBody}>
                {/* Dropdown Selector replacing editable Quick Presets */}
                <div>
                  <label htmlFor="wallet-network-select" className={styles.label}>
                    Select Wallet / Payment Network
                  </label>
                  <div className={styles.selectWrap}>
                    <select
                      id="wallet-network-select"
                      value={selectedOptionId}
                      onChange={(e) => handleSelectWalletOption(e.target.value)}
                      className={styles.selectInput}
                    >
                      {walletDropdownOptions.map((option) => (
                        <option key={option.id} value={option.id}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                    <ChevronDown className={styles.selectChevron} aria-hidden="true" />
                  </div>
                </div>

                {/* Disabled / Locked Wallet Name */}
                <div>
                  <div className={styles.labelRow}>
                    <label htmlFor="wallet-method-name" className={styles.labelNoMargin}>
                      Wallet / Method Name
                    </label>
                    <span className={styles.lockedBadge}>
                      <Lock className="h-3 w-3" />
                      <span>Locked to selected network</span>
                    </span>
                  </div>
                  <input
                    id="wallet-method-name"
                    type="text"
                    required
                    disabled
                    readOnly
                    value={formName}
                    className={`${styles.input} ${styles.inputDisabled}`}
                  />
                </div>

                {/* Disabled / Locked Symbol & Network Identifier */}
                <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
                  <div>
                    <label htmlFor="wallet-asset-symbol" className={styles.label}>
                      Asset Symbol
                    </label>
                    <input
                      id="wallet-asset-symbol"
                      type="text"
                      required
                      disabled
                      readOnly
                      value={formSymbol}
                      className={`${styles.input} ${styles.inputDisabled} font-mono`}
                    />
                  </div>
                  <div>
                    <label htmlFor="wallet-network-id" className={styles.label}>
                      Network Identifier
                    </label>
                    <input
                      id="wallet-network-id"
                      type="text"
                      required
                      disabled
                      readOnly
                      value={formNetwork}
                      className={`${styles.input} ${styles.inputDisabled} font-mono`}
                    />
                  </div>
                </div>

                {/* Receiving Address */}
                <div>
                  <label htmlFor="wallet-receiving-address" className={styles.label}>
                    Receiving Wallet Address
                  </label>
                  <input
                    id="wallet-receiving-address"
                    type="text"
                    required
                    value={formAddress}
                    onChange={(e) => setFormAddress(e.target.value.trim())}
                    placeholder={activeOption?.addressHint || 'Enter 0x..., T..., bc1... address'}
                    className={`${styles.input} font-mono`}
                  />
                </div>

                {/* Min & Max Deposit */}
                <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
                  <div>
                    <label htmlFor="wallet-min-deposit" className={styles.label}>
                      Minimum Deposit ({formSymbol})
                    </label>
                    <input
                      id="wallet-min-deposit"
                      type="number"
                      min="1"
                      required
                      value={formMin}
                      onChange={(e) => setFormMin(e.target.value)}
                      className={styles.input}
                    />
                  </div>
                  <div>
                    <label htmlFor="wallet-max-deposit" className={styles.label}>
                      Maximum Deposit ({formSymbol})
                    </label>
                    <input
                      id="wallet-max-deposit"
                      type="number"
                      min="1"
                      required
                      value={formMax}
                      onChange={(e) => setFormMax(e.target.value)}
                      className={styles.input}
                    />
                  </div>
                </div>

                {/* Withdrawal Limits & Fee Configuration (Single Source of Truth) */}
                <div className="rounded-xl border border-amber-500/20 bg-amber-500/[0.04] p-3 space-y-2.5">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-amber-300">
                    Investor Withdrawal Limits &amp; Fee Rules
                  </div>
                  <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
                    <div>
                      <label htmlFor="wallet-min-withdrawal" className={styles.label}>
                        Min Withdrawal ({formSymbol})
                      </label>
                      <input
                        id="wallet-min-withdrawal"
                        type="number"
                        min="0.01"
                        step="0.01"
                        required
                        value={formMinWithdrawal}
                        onChange={(e) => setFormMinWithdrawal(e.target.value)}
                        className={styles.input}
                      />
                    </div>
                    <div>
                      <label htmlFor="wallet-max-withdrawal" className={styles.label}>
                        Max Withdrawal ({formSymbol})
                      </label>
                      <input
                        id="wallet-max-withdrawal"
                        type="number"
                        min="0.01"
                        step="0.01"
                        required
                        value={formMaxWithdrawal}
                        onChange={(e) => setFormMaxWithdrawal(e.target.value)}
                        className={styles.input}
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label htmlFor="wallet-fee-type" className={styles.label}>
                        Fee Type
                      </label>
                      <select
                        id="wallet-fee-type"
                        value={formWithdrawalFeeType}
                        onChange={(e) =>
                          setFormWithdrawalFeeType(
                            e.target.value === 'PERCENT' ? 'PERCENT' : 'FIXED',
                          )
                        }
                        className={styles.input}
                      >
                        <option value="FIXED">Fixed</option>
                        <option value="PERCENT">Percent %</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="wallet-fee-value" className={styles.label}>
                        {formWithdrawalFeeType === 'PERCENT' ? 'Fee (%)' : `Fee (${formSymbol})`}
                      </label>
                      <input
                        id="wallet-fee-value"
                        type="number"
                        min="0"
                        max={formWithdrawalFeeType === 'PERCENT' ? '50' : undefined}
                        step="0.01"
                        value={formWithdrawalFeeValue}
                        onChange={(e) => setFormWithdrawalFeeValue(e.target.value)}
                        className={styles.input}
                      />
                    </div>
                    <div>
                      <label htmlFor="wallet-network-fee" className={styles.label}>
                        Net Fee ({formSymbol})
                      </label>
                      <input
                        id="wallet-network-fee"
                        type="number"
                        min="0"
                        step="0.01"
                        value={formWithdrawalNetworkFee}
                        onChange={(e) => setFormWithdrawalNetworkFee(e.target.value)}
                        className={styles.input}
                      />
                    </div>
                  </div>
                </div>

                {/* Payment Instructions */}
                <div>
                  <label htmlFor="wallet-payment-instructions" className={styles.label}>
                    Payment Instructions for Users
                  </label>
                  <textarea
                    id="wallet-payment-instructions"
                    rows={2}
                    value={formInstructions}
                    onChange={(e) => setFormInstructions(e.target.value)}
                    placeholder="Guidelines shown to users when sending funds (e.g. required network, minimum gas, confirmations)"
                    className={`${styles.input} resize-none`}
                  />
                </div>
              </div>

              {/* Pinned Footer so toggle & buttons stay visible on all screen sizes */}
              <div className={styles.modalFooter}>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-slate-900 border border-slate-800">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-white">Active Payment Network</div>
                      <div className="text-[11px] text-slate-400 leading-snug">
                        Show this network on deposits &amp; investor dashboards.
                      </div>
                    </div>

                    <label className="relative inline-flex cursor-pointer items-center shrink-0">
                      <input
                        type="checkbox"
                        checked={formActive}
                        onChange={(e) => setFormActive(e.target.checked)}
                        className="peer sr-only"
                      />
                      <div className="h-6 w-11 rounded-full bg-slate-800 peer-checked:bg-amber-500 peer-focus:ring-2 peer-focus:ring-amber-400/20 after:absolute after:top-[2px] after:left-[2px] after:h-5 after:w-5 after:rounded-full after:bg-white after:transition-all after:content-[''] peer-checked:after:translate-x-full peer-checked:after:border-white" />
                    </label>
                  </div>

                  <div className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-slate-900 border border-slate-800">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-white">Allow Withdrawals</div>
                      <div className="text-[11px] text-slate-400 leading-snug">
                        Allow payouts &amp; payout wallets on this network.
                      </div>
                    </div>

                    <label className="relative inline-flex cursor-pointer items-center shrink-0">
                      <input
                        type="checkbox"
                        checked={formWithdrawalsEnabled}
                        onChange={(e) => setFormWithdrawalsEnabled(e.target.checked)}
                        className="peer sr-only"
                      />
                      <div className="h-6 w-11 rounded-full bg-slate-800 peer-checked:bg-emerald-500 peer-focus:ring-2 peer-focus:ring-emerald-400/20 after:absolute after:top-[2px] after:left-[2px] after:h-5 after:w-5 after:rounded-full after:bg-white after:transition-all after:content-[''] peer-checked:after:translate-x-full peer-checked:after:border-white" />
                    </label>
                  </div>
                </div>

                <div className={styles.modalActions}>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setModalOpen(false)}
                    disabled={saveMutation.isPending}
                    className="flex-1 sm:flex-initial justify-center"
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    variant="gold"
                    isLoading={saveMutation.isPending}
                    className="flex-1 sm:flex-initial justify-center"
                  >
                    {editingWallet ? 'Update Wallet' : 'Save & Publish Wallet'}
                  </Button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
