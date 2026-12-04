'use client';

import * as React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  KeyRound,
  Lock,
  Mail,
  Plus,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import { Button } from '@navrix/ui';
import { apiRequest, ClientApiError } from '../lib/api';

export function normalizeNetCodeClient(raw) {
  const token = String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  if (
    !token ||
    token === 'BNBSMARTCHAIN' ||
    token === 'BSC' ||
    token === 'BEP20' ||
    token === 'BNB'
  ) {
    return 'BEP20';
  }
  if (token === 'TRC20' || token === 'TRON' || token === 'TRX') return 'TRC20';
  if (token === 'ERC20' || token === 'ETHEREUM' || token === 'ETH') return 'ERC20';
  if (token === 'POLYGON' || token === 'MATIC' || token === 'POL') return 'POLYGON';
  if (token === 'BTC' || token === 'BITCOIN') return 'BTC';
  if (token === 'SOL' || token === 'SOLANA') return 'SOL';
  return token;
}

export function getStandardTagClient(network) {
  const code = normalizeNetCodeClient(network);
  if (code === 'BEP20') return 'BEP-20';
  if (code === 'TRC20') return 'TRC-20';
  if (code === 'ERC20') return 'ERC-20';
  if (code === 'POLYGON') return 'Polygon (PoS)';
  if (code === 'BTC') return 'Bitcoin';
  if (code === 'ETH') return 'Ethereum';
  if (code === 'SOL') return 'Solana';
  return network || 'BEP-20';
}

export function getNetworkLongLabelClient(network) {
  const code = normalizeNetCodeClient(network);
  if (code === 'BEP20') return 'BNB Smart Chain (BEP-20)';
  if (code === 'TRC20') return 'TRON Network (TRC-20)';
  if (code === 'ERC20') return 'Ethereum (ERC-20)';
  if (code === 'POLYGON') return 'Polygon (PoS)';
  if (code === 'BTC') return 'Bitcoin Native';
  if (code === 'ETH') return 'Ethereum Native';
  if (code === 'SOL') return 'Solana Network';
  return String(network || 'BNB Smart Chain (BEP-20)');
}

export function getNetworkAddressHint(network) {
  const code = normalizeNetCodeClient(network);
  if (code === 'TRC20') return 'Starts with T (34 Base58 characters)';
  if (code === 'BTC') return 'Starts with bc1..., 1..., or 3...';
  if (code === 'SOL') return '32–44 character Solana Base58 address';
  return '0x followed by 40 hexadecimal characters';
}

export function validateAddressForNetworkClient(address, network) {
  const trimmed = String(address || '').trim();
  const code = normalizeNetCodeClient(network);
  const hint = getNetworkAddressHint(code);
  if (!trimmed) {
    return { ok: false, message: 'Enter a destination wallet address.', hint };
  }
  if (code === 'BEP20' || code === 'ERC20' || code === 'POLYGON' || code === 'ETH') {
    if (!/^0x[a-fA-F0-9]{40}$/.test(trimmed)) {
      return {
        ok: false,
        message: `Invalid ${getStandardTagClient(code)} address — must be 0x + 40 hex chars.`,
        hint,
      };
    }
    if (/^0x0{40}$/i.test(trimmed)) {
      return { ok: false, message: 'The burn/zero address cannot receive payouts.', hint };
    }
    return { ok: true, message: '', hint };
  }
  if (code === 'TRC20') {
    if (!/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(trimmed)) {
      return {
        ok: false,
        message: 'Invalid TRON (TRC-20) address — must start with "T" and be 34 Base58 characters.',
        hint,
      };
    }
    return { ok: true, message: '', hint };
  }
  if (code === 'BTC') {
    if (!/^(bc1[ac-hj-np-z02-9]{25,62}|[13][a-km-zA-HJ-NP-Z1-9]{25,34})$/.test(trimmed)) {
      return {
        ok: false,
        message: 'Invalid Bitcoin address — use SegWit (bc1...) or Legacy (1.../3...) format.',
        hint,
      };
    }
    return { ok: true, message: '', hint };
  }
  if (code === 'SOL') {
    if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(trimmed)) {
      return {
        ok: false,
        message: 'Invalid Solana address (expected 32–44 Base58 characters).',
        hint,
      };
    }
    return { ok: true, message: '', hint };
  }
  if (trimmed.length < 16 || trimmed.length > 128 || /\s/.test(trimmed)) {
    return { ok: false, message: 'Enter a valid blockchain address (16–128 characters).', hint };
  }
  return { ok: true, message: '', hint };
}

export function getNetworkExplorerTxUrl(network, txHash) {
  const hash = String(txHash || '').trim();
  if (!hash) return null;
  const code = normalizeNetCodeClient(network);
  if (code === 'TRC20') return `https://tronscan.org/#/transaction/${hash}`;
  if (code === 'ERC20' || code === 'ETH') return `https://etherscan.io/tx/${hash.toLowerCase()}`;
  if (code === 'POLYGON') return `https://polygonscan.com/tx/${hash.toLowerCase()}`;
  if (code === 'BTC') return `https://mempool.space/tx/${hash}`;
  if (code === 'SOL') return `https://solscan.io/tx/${hash}`;
  return `https://bscscan.com/tx/${hash.toLowerCase()}`;
}

export function formatNetworkFeeTag(feeConfig, symbol = 'USDT') {
  if (!feeConfig) return 'No Fee';
  const fv = Number(feeConfig.feeValue ?? feeConfig.withdrawalFeeValue ?? 0);
  const nf = Number(feeConfig.networkFee ?? feeConfig.withdrawalNetworkFee ?? 0);
  const ft = String(feeConfig.feeType ?? feeConfig.withdrawalFeeType ?? 'FIXED').toUpperCase();
  const parts = [];
  if (fv > 0) {
    parts.push(ft === 'PERCENT' ? `${fv}%` : `${fv} ${symbol}`);
  }
  if (nf > 0) {
    parts.push(`+${nf} ${symbol} gas`);
  }
  return parts.length > 0 ? parts.join(' ') : '0 Fee';
}

const COIN_THEMES = {
  USDT: {
    bg: 'bg-emerald-500/15',
    border: 'border-emerald-500/35',
    text: 'text-emerald-300',
    badge: '₮',
  },
  USDC: { bg: 'bg-sky-500/15', border: 'border-sky-500/35', text: 'text-sky-300', badge: '$' },
  BTC: { bg: 'bg-amber-500/15', border: 'border-amber-500/35', text: 'text-amber-300', badge: '₿' },
  ETH: {
    bg: 'bg-indigo-500/15',
    border: 'border-indigo-500/35',
    text: 'text-indigo-300',
    badge: 'Ξ',
  },
  BNB: {
    bg: 'bg-yellow-500/15',
    border: 'border-yellow-500/35',
    text: 'text-yellow-300',
    badge: 'B',
  },
  SOL: {
    bg: 'bg-violet-500/15',
    border: 'border-violet-500/35',
    text: 'text-violet-300',
    badge: '◎',
  },
};

export function NetworkCoinIcon({ symbol = 'USDT', size = 'md' }) {
  const sym = String(symbol || 'USDT').toUpperCase();
  const theme = COIN_THEMES[sym] || COIN_THEMES.USDT;
  const dims = size === 'sm' ? 'h-7 w-7 text-xs' : 'h-9 w-9 text-sm';
  return (
    <div
      aria-hidden="true"
      className={`flex shrink-0 items-center justify-center rounded-xl border font-extrabold ${dims} ${theme.bg} ${theme.border} ${theme.text}`}
    >
      {theme.badge}
    </div>
  );
}

export function SearchableNetworkSelect({
  networks = [],
  value = '',
  onChange,
  disabled = false,
  label = 'Cryptocurrency & Blockchain Network',
  placeholder = 'Select a supported network...',
}) {
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState('');
  const containerRef = React.useRef(null);

  React.useEffect(() => {
    const onDocClick = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const selected = React.useMemo(
    () => networks.find((n) => n.id === value || `${n.symbol}:${n.network}` === value) || null,
    [networks, value],
  );

  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return networks;
    return networks.filter(
      (n) =>
        n.name?.toLowerCase().includes(q) ||
        n.symbol?.toLowerCase().includes(q) ||
        n.network?.toLowerCase().includes(q) ||
        n.standardLabel?.toLowerCase().includes(q) ||
        n.networkLabel?.toLowerCase().includes(q),
    );
  }, [networks, query]);

  return (
    <div ref={containerRef} className="relative">
      {label && (
        <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-400">
          {label}
        </label>
      )}
      <button
        type="button"
        disabled={disabled || networks.length === 0}
        onClick={() => setOpen((o) => !o)}
        className={`flex w-full items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-all ${
          open
            ? 'border-amber-400/75 bg-[#090c12] ring-2 ring-amber-400/15'
            : 'border-white/[0.1] bg-[#07080b] hover:border-amber-400/45'
        } ${disabled ? 'cursor-not-allowed opacity-60' : ''}`}
        aria-expanded={open}
      >
        {selected ? (
          <div className="flex min-w-0 items-center gap-3">
            <NetworkCoinIcon symbol={selected.symbol} size="sm" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-sm font-bold text-slate-100">{selected.standardLabel}</span>
                {!selected.isAvailableForWithdrawal && (
                  <span className="rounded bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-rose-300">
                    Paused
                  </span>
                )}
              </div>
              <div className="truncate text-[11px] text-slate-400">
                {selected.networkLabel} · Min {selected.minWithdrawal} – Max{' '}
                {Number(selected.maxWithdrawal).toLocaleString()} {selected.symbol}
              </div>
            </div>
          </div>
        ) : (
          <span className="text-sm text-slate-400">
            {networks.length === 0 ? 'No active admin networks configured' : placeholder}
          </span>
        )}
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-slate-400 transition-transform duration-200 ${
            open ? 'rotate-180 text-amber-400' : ''
          }`}
        />
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -6, scale: 0.99 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.99 }}
            transition={{ duration: 0.16, ease: 'easeOut' }}
            className="absolute left-0 right-0 z-40 mt-2 overflow-hidden rounded-2xl border border-white/[0.12] bg-[#0e121b] shadow-2xl"
          >
            <div className="border-b border-white/[0.07] p-2.5">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search USDT, TRC-20, ERC-20, BEP-20..."
                  autoFocus
                  className="w-full rounded-xl border border-white/[0.08] bg-[#07090e] py-2 pl-8 pr-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-amber-400/70 focus:outline-none"
                />
              </div>
            </div>

            <div className="max-h-64 overflow-y-auto p-1.5 space-y-1">
              {filtered.length === 0 ? (
                <div className="px-3 py-4 text-center text-xs text-slate-400">
                  No matching networks configured by administrator.
                </div>
              ) : (
                filtered.map((net) => {
                  const isSelected = selected && selected.id === net.id;
                  const unavailable = !net.isAvailableForWithdrawal;
                  return (
                    <button
                      key={net.id}
                      type="button"
                      onClick={() => {
                        onChange(net);
                        setOpen(false);
                        setQuery('');
                      }}
                      className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition-colors ${
                        isSelected
                          ? 'border border-amber-500/40 bg-amber-500/[0.08]'
                          : 'border border-transparent hover:bg-white/[0.04]'
                      } ${unavailable ? 'opacity-65' : ''}`}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <NetworkCoinIcon symbol={net.symbol} size="sm" />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-xs font-bold text-slate-100">
                              {net.standardLabel}
                            </span>
                            <span className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                              {formatNetworkFeeTag(net, net.symbol)}
                            </span>
                            {unavailable && (
                              <span className="rounded bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-rose-300">
                                Disabled
                              </span>
                            )}
                          </div>
                          <div className="truncate text-[11px] text-slate-400">
                            {net.networkLabel} · {net.minWithdrawal}–
                            {Number(net.maxWithdrawal).toLocaleString()} {net.symbol}
                          </div>
                        </div>
                      </div>
                      {isSelected && <Check className="h-4 w-4 shrink-0 text-amber-400" />}
                    </button>
                  );
                })
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export function AddEditPayoutWalletModal({
  open,
  onClose,
  networks = [],
  initialNetworkId = '',
  editingWallet = null,
  me = null,
  onSaved,
}) {
  const activeNetworks = React.useMemo(
    () => networks.filter((n) => n.isAvailableForWithdrawal !== false),
    [networks],
  );

  const [selectedNetId, setSelectedNetId] = React.useState('');
  const [label, setLabel] = React.useState('');
  const [address, setAddress] = React.useState('');
  const [confirmAddress, setConfirmAddress] = React.useState('');
  const [isDefault, setIsDefault] = React.useState(false);

  const hasPassword = me?.security?.hasPassword !== false;
  const [authMethod, setAuthMethod] = React.useState(hasPassword ? 'PASSWORD' : 'OTP');
  const [password, setPassword] = React.useState('');
  const [otp, setOtp] = React.useState('');
  const [otpSentInfo, setOtpSentInfo] = React.useState('');
  const [sendingOtp, setSendingOtp] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState(null);

  React.useEffect(() => {
    if (!open) return;
    setError(null);
    setPassword('');
    setOtp('');
    setOtpSentInfo('');
    setAuthMethod(me?.security?.hasPassword === false ? 'OTP' : 'PASSWORD');

    if (editingWallet) {
      const matched =
        networks.find(
          (n) =>
            normalizeNetCodeClient(n.network) === normalizeNetCodeClient(editingWallet.network),
        ) || activeNetworks[0];
      setSelectedNetId(matched?.id || '');
      setLabel(editingWallet.label || '');
      setAddress(editingWallet.address || '');
      setConfirmAddress(editingWallet.address || '');
      setIsDefault(Boolean(editingWallet.isDefault));
    } else {
      const matched =
        activeNetworks.find((n) => n.id === initialNetworkId || n.network === initialNetworkId) ||
        activeNetworks[0];
      setSelectedNetId(matched?.id || '');
      setLabel('');
      setAddress('');
      setConfirmAddress('');
      setIsDefault(false);
    }
  }, [open, editingWallet, initialNetworkId, networks, activeNetworks, me]);

  const selectedNetworkObj = React.useMemo(
    () => networks.find((n) => n.id === selectedNetId) || activeNetworks[0] || networks[0] || null,
    [networks, activeNetworks, selectedNetId],
  );

  const addrCheck = React.useMemo(
    () =>
      validateAddressForNetworkClient(
        address,
        selectedNetworkObj?.network || editingWallet?.network || 'BEP20',
      ),
    [address, selectedNetworkObj, editingWallet],
  );

  const handleSendOtp = async () => {
    setError(null);
    setSendingOtp(true);
    try {
      const res = await apiRequest('/users/me/payout-wallet/otp', {
        method: 'POST',
        body: '{}',
      });
      setOtpSentInfo(
        res?.otpPreview
          ? `6-digit code sent to ${res.maskedEmail} (Dev preview: ${res.otpPreview})`
          : `6-digit security code sent to ${res?.maskedEmail || 'your email'}.`,
      );
    } catch (err) {
      setError(err instanceof ClientApiError ? err.message : 'Unable to send email code.');
    } finally {
      setSendingOtp(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);

    if (!selectedNetworkObj) {
      setError('No active blockchain network is available. Please contact support.');
      return;
    }
    if (!addrCheck.ok) {
      setError(addrCheck.message);
      return;
    }
    if (confirmAddress.trim().toLowerCase() !== address.trim().toLowerCase()) {
      setError('Confirmation address does not match the wallet address entered above.');
      return;
    }
    if (authMethod === 'PASSWORD' && !password) {
      setError('Enter your account password to confirm saving this payout wallet.');
      return;
    }
    if (authMethod === 'OTP' && otp.replace(/\D/g, '').length !== 6) {
      setError('Enter the 6-digit verification code sent to your email.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        address: address.trim(),
        confirmAddress: confirmAddress.trim(),
        network: selectedNetworkObj.network,
        asset: selectedNetworkObj.symbol,
        label:
          label.trim() ||
          `${selectedNetworkObj.symbol} (${getStandardTagClient(selectedNetworkObj.network)})`,
        isDefault,
        ...(authMethod === 'PASSWORD' ? { password } : { otp: otp.replace(/\D/g, '') }),
      };

      const updatedMe = editingWallet
        ? await apiRequest(`/users/me/payout-wallets/${editingWallet.id}`, {
            method: 'PATCH',
            body: JSON.stringify(payload),
          })
        : await apiRequest('/users/me/payout-wallets', {
            method: 'POST',
            body: JSON.stringify(payload),
          });

      onSaved?.(updatedMe, payload);
      onClose?.();
    } catch (err) {
      setError(err instanceof ClientApiError ? err.message : 'Failed to save payout wallet.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 10 }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
            className="w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-2xl border border-white/[0.12] bg-[#0e1118] p-5 sm:p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-white/[0.08] pb-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-amber-400/25 bg-amber-500/10 text-amber-400">
                  {editingWallet ? (
                    <ShieldCheck className="h-4 w-4" />
                  ) : (
                    <Plus className="h-4 w-4" />
                  )}
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-100">
                    {editingWallet ? 'Edit Payout Wallet' : 'Add Payout Wallet'}
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Validated automatically against Master Admin supported blockchain networks.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-white/5 hover:text-slate-100"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="mt-4 space-y-4">
              <SearchableNetworkSelect
                networks={activeNetworks.length > 0 ? activeNetworks : networks}
                value={selectedNetId}
                onChange={(net) => setSelectedNetId(net.id)}
                label="Supported Network"
              />

              <div>
                <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Wallet Label (Optional)
                </label>
                <input
                  type="text"
                  maxLength={60}
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder={
                    selectedNetworkObj
                      ? `e.g. Primary ${selectedNetworkObj.symbol} (${getStandardTagClient(selectedNetworkObj.network)})`
                      : 'e.g. My Binance Wallet'
                  }
                  className="w-full rounded-xl border border-white/[0.09] bg-[#07080b] px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-600 focus:border-amber-400/75 focus:outline-none"
                />
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <label className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Destination Wallet Address
                  </label>
                  <span className="text-[11px] text-slate-500">
                    {selectedNetworkObj ? getNetworkAddressHint(selectedNetworkObj.network) : ''}
                  </span>
                </div>
                <input
                  type="text"
                  required
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder={
                    selectedNetworkObj?.network === 'TRC20'
                      ? 'T...'
                      : selectedNetworkObj?.network === 'BTC'
                        ? 'bc1q...'
                        : '0x...'
                  }
                  className={`w-full rounded-xl border bg-[#07080b] px-3.5 py-2.5 font-mono text-xs sm:text-sm text-slate-100 placeholder:text-slate-600 focus:outline-none ${
                    address && !addrCheck.ok
                      ? 'border-rose-500/60 focus:border-rose-400'
                      : address && addrCheck.ok
                        ? 'border-emerald-500/50 focus:border-emerald-400'
                        : 'border-white/[0.09] focus:border-amber-400/75'
                  }`}
                />
                {address && !addrCheck.ok && (
                  <p className="mt-1 text-[11px] text-rose-400">{addrCheck.message}</p>
                )}
                {address && addrCheck.ok && (
                  <p className="mt-1 flex items-center gap-1 text-[11px] text-emerald-400">
                    <CheckCircle2 className="h-3 w-3" /> Valid{' '}
                    {getStandardTagClient(selectedNetworkObj?.network)} address format
                  </p>
                )}
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Confirm Wallet Address
                </label>
                <input
                  type="text"
                  required
                  value={confirmAddress}
                  onChange={(e) => setConfirmAddress(e.target.value)}
                  placeholder="Re-enter wallet address to confirm"
                  className="w-full rounded-xl border border-white/[0.09] bg-[#07080b] px-3.5 py-2.5 font-mono text-xs sm:text-sm text-slate-100 placeholder:text-slate-600 focus:border-amber-400/75 focus:outline-none"
                />
              </div>

              <label className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-white/[0.02] px-3.5 py-2.5 cursor-pointer">
                <div>
                  <div className="text-xs font-semibold text-slate-200">
                    Set as Default Payout Wallet
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Automatically pre-selected when requesting withdrawals.
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={isDefault}
                  onChange={(e) => setIsDefault(e.target.checked)}
                  className="h-4 w-4 rounded border-white/20 bg-[#07080b] accent-amber-400"
                />
              </label>

              {/* Re-verification Challenge */}
              <div className="rounded-xl border border-white/[0.08] bg-[#07090e] p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                    <Lock className="h-3.5 w-3.5 text-amber-400" />
                    Security Verification
                  </span>
                  {hasPassword && (
                    <div className="inline-flex rounded-lg border border-white/10 bg-black/40 p-0.5 text-[11px]">
                      <button
                        type="button"
                        onClick={() => setAuthMethod('PASSWORD')}
                        className={`flex items-center gap-1 rounded-md px-2 py-1 font-medium transition-colors ${
                          authMethod === 'PASSWORD'
                            ? 'bg-amber-500/20 text-amber-300'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        <KeyRound className="h-3 w-3" /> Password
                      </button>
                      <button
                        type="button"
                        onClick={() => setAuthMethod('OTP')}
                        className={`flex items-center gap-1 rounded-md px-2 py-1 font-medium transition-colors ${
                          authMethod === 'OTP'
                            ? 'bg-amber-500/20 text-amber-300'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        <Mail className="h-3 w-3" /> Email Code
                      </button>
                    </div>
                  )}
                </div>

                {authMethod === 'PASSWORD' ? (
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your Navrix account password"
                    autoComplete="current-password"
                    className="w-full rounded-xl border border-white/[0.09] bg-[#0a0d14] px-3 py-2 text-xs sm:text-sm text-slate-100 placeholder:text-slate-500 focus:border-amber-400/75 focus:outline-none"
                  />
                ) : (
                  <div className="space-y-2">
                    <div className="flex gap-2">
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        value={otp}
                        onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder="6-digit email code"
                        className="flex-1 rounded-xl border border-white/[0.09] bg-[#0a0d14] px-3 py-2 font-mono text-sm tracking-widest text-slate-100 placeholder:text-slate-500 focus:border-amber-400/75 focus:outline-none"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        isLoading={sendingOtp}
                        onClick={handleSendOtp}
                      >
                        {otpSentInfo ? 'Resend' : 'Send Code'}
                      </Button>
                    </div>
                    {otpSentInfo && <p className="text-[11px] text-emerald-400">{otpSentInfo}</p>}
                  </div>
                )}
              </div>

              {error && (
                <div className="flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-300">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
                <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
                  Cancel
                </Button>
                <Button type="submit" variant="gold" isLoading={saving} disabled={!addrCheck.ok}>
                  {editingWallet ? 'Save Wallet Changes' : 'Save Payout Wallet'}
                </Button>
              </div>
            </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
