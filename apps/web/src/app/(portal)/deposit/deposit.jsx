'use client';
import * as React from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { notifyPortfolioUpdated } from '../../../lib/portfolio-events';
import { QRCodeSVG } from 'qrcode.react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Coins,
  ExternalLink,
  Share2,
  ShieldCheck,
  Upload,
  Wallet,
} from 'lucide-react';
import { BLOCKCHAIN_DEFAULTS } from '@navrix/config';
import {
  Button,
  cn,
  CopyButton,
  EmptyState,
  formatUsdt,
  shortenHex,
  StatusBadge,
} from '@navrix/ui';
import { bscTxHashSchema } from '@navrix/validation';
import { apiRequest, ClientApiError } from '../../../lib/api';
import {
  buildQueryString,
  PaginationBar,
  TableToolbar,
  useDebouncedValue,
} from '../../../components/TableControls';
import styles from './deposit.module.css';

function getLocalDatetimeDefault() {
  const now = new Date();
  const offsetMs = now.getTimezoneOffset() * 60_000;
  return new Date(now.getTime() - offsetMs).toISOString().slice(0, 16);
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read screenshot file.'));
    reader.readAsDataURL(file);
  });
}

export default function DepositPage() {
  const queryClient = useQueryClient();

  const [amount, setAmount] = React.useState('100');
  const [planCode, setPlanCode] = React.useState('WALLET_ONLY');
  const [selectedMethodId, setSelectedMethodId] = React.useState('');
  const [txHash, setTxHash] = React.useState('');
  const [txTime, setTxTime] = React.useState(getLocalDatetimeDefault);
  const [notes, setNotes] = React.useState('');
  const [screenshot, setScreenshot] = React.useState(null);

  const [isDropdownOpen, setIsDropdownOpen] = React.useState(false);
  const dropdownRef = React.useRef(null);
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState(null);
  const [submittedDeposit, setSubmittedDeposit] = React.useState(null);

  React.useEffect(() => {
    function handleClickOutside(event) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setIsDropdownOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const { data: config } = useQuery({
    queryKey: ['deposit-config'],
    queryFn: () => apiRequest('/deposits/config'),
  });

  const [depPage, setDepPage] = React.useState(1);
  const [depLimit, setDepLimit] = React.useState(10);
  const [depSearch, setDepSearch] = React.useState('');
  const [depStatus, setDepStatus] = React.useState('');
  const [depSort, setDepSort] = React.useState('createdAt:desc');
  const debouncedDepSearch = useDebouncedValue(depSearch, 300);

  const [sortBy, sortOrder] = depSort.split(':');
  const depositQueryParams = React.useMemo(
    () => ({
      paginated: 1,
      page: depPage,
      limit: depLimit,
      q: debouncedDepSearch || undefined,
      status: depStatus || undefined,
      sortBy,
      sortOrder,
    }),
    [depPage, depLimit, debouncedDepSearch, depStatus, sortBy, sortOrder],
  );

  const { data: depositsResp, isFetching: depositsLoading } = useQuery({
    queryKey: ['my-deposits', depositQueryParams],
    queryFn: () => apiRequest(`/deposits${buildQueryString(depositQueryParams)}`),
    placeholderData: (prev) => prev,
  });

  const deposits = Array.isArray(depositsResp) ? depositsResp : depositsResp?.items || [];
  const depPagination = depositsResp?.pagination || {
    page: depPage,
    limit: depLimit,
    totalRecords: deposits.length,
    totalPages: 1,
  };

  const allPaymentMethods = React.useMemo(() => {
    if (config?.paymentMethods && config.paymentMethods.length > 0) {
      return config.paymentMethods;
    }
    return [
      {
        id: 'default-bep20',
        name: 'USDT (BNB Smart Chain)',
        symbol: 'USDT',
        network: 'BEP20',
        walletAddress: config?.receivingAddress || BLOCKCHAIN_DEFAULTS.defaultReceivingAddress,
        paymentInstructions:
          'Send BEP-20 USDT only. Transfer will be verified after 12 block confirmations.',
        minDeposit: config?.minDeposit ?? 10,
        maxDeposit: config?.maxDeposit ?? 100000,
        isActive: true,
      },
    ];
  }, [config]);

  const selectedPlanObj = React.useMemo(() => {
    if (!planCode || planCode === 'WALLET_ONLY') return null;
    return (config?.plans ?? []).find((p) => p.code === planCode) || null;
  }, [config, planCode]);

  const normalizeDepositNetToken = (net) => {
    const t = String(net || '')
      .trim()
      .toUpperCase()
      .replace(/[\s_-]+/g, '');
    if (t === 'BNBSMARTCHAIN' || t === 'BSC' || t === 'BEP20') return 'BEP20';
    if (t === 'TRC20' || t === 'TRON') return 'TRC20';
    if (t === 'ERC20' || t === 'ETHEREUM' || t === 'ETH') return 'ERC20';
    return t;
  };

  const paymentMethods = React.useMemo(() => {
    if (!selectedPlanObj) return allPaymentMethods;
    const planAsset = String(selectedPlanObj.supportedAssets || 'USDT')
      .trim()
      .toUpperCase();
    const allowedNets = String(selectedPlanObj.supportedNetworks || '')
      .split(',')
      .map((n) => normalizeDepositNetToken(n))
      .filter(Boolean);
    const filtered = allPaymentMethods.filter((m) => {
      const mAsset = String(m.symbol || '')
        .trim()
        .toUpperCase();
      if (planAsset && mAsset && mAsset !== planAsset) return false;
      if (allowedNets.length === 0) return true;
      return allowedNets.includes(normalizeDepositNetToken(m.network));
    });
    return filtered.length > 0 ? filtered : allPaymentMethods;
  }, [allPaymentMethods, selectedPlanObj]);

  React.useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const urlPlan = params.get('plan');
      const urlMethod = params.get('method');
      const urlNetwork = params.get('network');
      if (urlPlan) setPlanCode(urlPlan);
      if (urlMethod) {
        setSelectedMethodId(urlMethod);
      } else if (urlNetwork && allPaymentMethods.length > 0) {
        const targetNorm = normalizeDepositNetToken(urlNetwork);
        const match = allPaymentMethods.find(
          (m) => normalizeDepositNetToken(m.network) === targetNorm,
        );
        if (match) setSelectedMethodId(match.id);
      }
    }
  }, [allPaymentMethods]);

  React.useEffect(() => {
    if (paymentMethods.length === 0) return;
    const currentValid = paymentMethods.some((m) => m.id === selectedMethodId);
    if (!selectedMethodId || !currentValid) {
      const def = paymentMethods.find((m) => m.isDefault) || paymentMethods[0];
      setSelectedMethodId(def.id);
    }
  }, [paymentMethods, selectedMethodId]);

  const selectedMethod = paymentMethods.find((m) => m.id === selectedMethodId) || paymentMethods[0];
  const receivingAddress =
    selectedMethod?.walletAddress ||
    config?.receivingAddress ||
    BLOCKCHAIN_DEFAULTS.defaultReceivingAddress;

  const isBscMethod = React.useMemo(() => {
    const net = String(selectedMethod?.network || 'BEP20').toUpperCase();
    return net.includes('BEP') || net.includes('BSC') || net.includes('BNB');
  }, [selectedMethod]);

  const handleSubmitDeposit = async (e) => {
    e.preventDefault();
    setError(null);
    setSubmittedDeposit(null);

    const numAmount = Number(amount);
    const minDep = Number(selectedMethod?.minDeposit ?? config?.minDeposit ?? 10);
    const maxDep = Number(selectedMethod?.maxDeposit ?? config?.maxDeposit ?? 100000);
    if (!Number.isFinite(numAmount) || numAmount < minDep || numAmount > maxDep) {
      setError(`Deposit amount must be between ${minDep} and ${formatUsdt(maxDep, 0)} USDT.`);
      return;
    }

    const trimmedHash = txHash.trim();
    if (!trimmedHash) {
      setError('Enter your blockchain transaction hash (TxID) after sending USDT.');
      return;
    }

    if (isBscMethod) {
      const hashCheck = bscTxHashSchema.safeParse(trimmedHash);
      if (!hashCheck.success) {
        setError(
          hashCheck.error.issues[0]?.message ||
            'Enter a valid 66-character BNB Smart Chain transaction hash (0x...).',
        );
        return;
      }
    } else if (trimmedHash.length < 16) {
      setError('Transaction hash / TxID appears incomplete. Paste the full on-chain hash.');
      return;
    }

    setSubmitting(true);
    try {
      let screenshotBase64;
      let screenshotMimeType;
      if (screenshot) {
        screenshotBase64 = await fileToDataUrl(screenshot);
        screenshotMimeType = screenshot.type || 'image/png';
      }

      const created = await apiRequest('/deposits', {
        method: 'POST',
        body: JSON.stringify({
          amount: numAmount,
          network: selectedMethod?.network || 'BNB_SMART_CHAIN',
          token: selectedMethod?.symbol || 'USDT',
          paymentMethodId: selectedMethod?.id || undefined,
          planCode: planCode || 'WALLET_ONLY',
          transactionHash: trimmedHash,
          submittedTxTime: txTime ? new Date(txTime).toISOString() : undefined,
          notes: notes.trim() || undefined,
          screenshotBase64,
          screenshotMimeType,
        }),
      });

      setSubmittedDeposit(created);
      setTxHash('');
      setNotes('');
      setScreenshot(null);
      notifyPortfolioUpdated('deposit');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['my-deposits'] }),
        queryClient.invalidateQueries({ queryKey: ['wallet-overview'] }),
      ]);
    } catch (err) {
      setError(
        err instanceof ClientApiError
          ? err.message
          : 'Unable to submit deposit verification request. Please verify your TxHash and retry.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleShare = async () => {
    const shareText = `${selectedMethod?.symbol || 'USDT'} Deposit (${selectedMethod?.network || BLOCKCHAIN_DEFAULTS.networkDisplayName}): ${receivingAddress}`;
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title: `NAVRIX ${selectedMethod?.symbol || 'USDT'} (${selectedMethod?.network || 'BEP-20'}) Receiving Address`,
          text: shareText,
        });
      } catch {
        // cancelled
      }
    } else if (typeof navigator !== 'undefined' && navigator.clipboard) {
      await navigator.clipboard.writeText(shareText);
    }
  };

  return (
    <div>
      <div className="mb-4 sm:mb-6">
        <h1 className="text-xl sm:text-2xl font-extrabold">Deposit USDT</h1>
        <p className="mt-1 text-xs sm:text-sm opacity-70">
          Transfer USDT to the verified NAVRIX platform wallet and submit your transaction hash in
          one step for verification.
        </p>
      </div>

      {submittedDeposit ? (
        <div className="mb-5 rounded-2xl border border-emerald-500/45 bg-emerald-950/25 p-4 sm:p-5 text-emerald-100 shadow-lg">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-emerald-500/40 bg-emerald-500/15 text-emerald-400">
                <CheckCircle2 className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-bold text-white">
                    Deposit Submitted for Verification
                  </span>
                  <span className="font-mono text-xs font-bold text-amber-400">
                    {submittedDeposit.depositUid}
                  </span>
                  <StatusBadge status={submittedDeposit.status} />
                </div>
                <p className="mt-1 text-xs text-emerald-200/90 leading-relaxed">
                  Submitted {formatUsdt(submittedDeposit.requestedAmount)}{' '}
                  {submittedDeposit.token || 'USDT'} with TxID{' '}
                  <span className="font-mono">
                    {shortenHex(submittedDeposit.transactionHash, 10, 8)}
                  </span>
                  . Compliance &amp; on-chain confirmation checks are active.
                </p>
              </div>
            </div>
            <Link href={`/deposit/${submittedDeposit.depositUid}`} className="shrink-0">
              <Button variant="outline" size="sm" className="w-full sm:w-auto">
                View Receipt
                <ExternalLink className="h-3.5 w-3.5" />
              </Button>
            </Link>
          </div>
        </div>
      ) : null}

      <div className={styles.layoutGrid}>
        <section className={cn(styles.panel, styles.panelGold)}>
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-bold">Submit USDT Deposit</h2>
              <p className="mt-0.5 text-xs opacity-70">
                Limits: {selectedMethod?.minDeposit ?? config?.minDeposit ?? 10} USDT –{' '}
                {formatUsdt(selectedMethod?.maxDeposit ?? config?.maxDeposit ?? 100000, 0)} USDT
              </p>
            </div>
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-semibold text-emerald-300">
              <ShieldCheck className="h-3.5 w-3.5" />
              Single-Step
            </span>
          </div>

          {error ? (
            <div className="mt-4 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-300">
              {error}
            </div>
          ) : null}

          <form onSubmit={handleSubmitDeposit} className="mt-5 space-y-4">
            <div className="relative" ref={dropdownRef}>
              <label className="mb-1.5 flex items-center justify-between gap-2 text-xs font-semibold opacity-80">
                <span>1. Deposit Network &amp; Wallet</span>
                {selectedPlanObj ? (
                  <span className="text-[11px] font-medium text-amber-300">
                    Supported for {selectedPlanObj.name}:{' '}
                    {selectedPlanObj.supportedNetworks || 'BEP20'}
                  </span>
                ) : null}
              </label>
              <div className={styles.dropdownContainer}>
                <button
                  type="button"
                  onClick={() => setIsDropdownOpen((prev) => !prev)}
                  className={cn(
                    styles.dropdownTrigger,
                    isDropdownOpen && styles.dropdownTriggerOpen,
                  )}
                  aria-haspopup="listbox"
                  aria-expanded={isDropdownOpen}
                >
                  <div className={styles.dropdownSelectedLeft}>
                    <div className={styles.dropdownBadgeGroup}>
                      <span className={styles.tokenBadge}>{selectedMethod?.symbol || 'USDT'}</span>
                      <span className={styles.networkBadge}>
                        {selectedMethod?.network || 'BEP20'}
                      </span>
                    </div>
                    <div className={styles.dropdownSelectedInfo}>
                      <div className={styles.dropdownSelectedTitle}>
                        {selectedMethod?.name || 'USDT (BNB Smart Chain)'}
                      </div>
                      <div className={styles.dropdownSelectedSub}>
                        Min: {selectedMethod?.minDeposit ?? 10} {selectedMethod?.symbol || 'USDT'} ·
                        On-chain verification
                      </div>
                    </div>
                  </div>
                  <ChevronDown
                    className={cn(styles.chevronIcon, isDropdownOpen && styles.chevronOpen)}
                  />
                </button>

                {isDropdownOpen && (
                  <div className={styles.dropdownMenu} role="listbox">
                    {paymentMethods.map((m) => {
                      const isSelected = m.id === selectedMethod?.id;
                      return (
                        <div
                          key={m.id}
                          role="option"
                          aria-selected={isSelected}
                          onClick={() => {
                            setSelectedMethodId(m.id);
                            setIsDropdownOpen(false);
                          }}
                          className={cn(
                            styles.dropdownItem,
                            isSelected && styles.dropdownItemActive,
                          )}
                        >
                          <div className={styles.dropdownSelectedLeft}>
                            <div className={styles.dropdownBadgeGroup}>
                              <span className={styles.tokenBadge}>{m.symbol}</span>
                              <span className={styles.networkBadge}>{m.network}</span>
                            </div>
                            <div className={styles.dropdownSelectedInfo}>
                              <div className={styles.dropdownSelectedTitle}>{m.name}</div>
                              <div className={styles.dropdownSelectedSub}>
                                Min: {m.minDeposit} {m.symbol} · Max: {formatUsdt(m.maxDeposit, 0)}{' '}
                                {m.symbol}
                              </div>
                            </div>
                          </div>
                          {isSelected && <Check className="h-4 w-4 text-amber-400 shrink-0" />}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="usdt-amount"
                  className="mb-1.5 block text-xs font-semibold opacity-80"
                >
                  2. Deposit Amount (USDT) *
                </label>
                <input
                  id="usdt-amount"
                  type="number"
                  step="0.01"
                  min={selectedMethod?.minDeposit ?? config?.minDeposit ?? 10}
                  max={selectedMethod?.maxDeposit ?? config?.maxDeposit ?? 100000}
                  required
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className={styles.input}
                />
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {['50', '100', '500', '1000'].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setAmount(preset)}
                      className="rounded-md border border-slate-700/70 bg-slate-900/60 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-300 hover:border-amber-400/50 hover:text-amber-300 transition"
                    >
                      ${preset}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label htmlFor="tx-time" className="mb-1.5 block text-xs font-semibold opacity-80">
                  3. Transaction Date &amp; Time
                </label>
                <input
                  id="tx-time"
                  type="datetime-local"
                  value={txTime}
                  onChange={(e) => setTxTime(e.target.value)}
                  className={styles.input}
                />
                <p className="mt-1 text-[11px] opacity-60">Timestamp when you executed transfer</p>
              </div>
            </div>

            <div>
              <label htmlFor="tx-hash" className="mb-1.5 block text-xs font-semibold opacity-80">
                4. Transaction Hash / TxID *
              </label>
              <input
                id="tx-hash"
                type="text"
                required
                value={txHash}
                onChange={(e) => setTxHash(e.target.value)}
                placeholder="0x..."
                className={cn(styles.input, 'font-mono text-xs')}
              />
              <p className="mt-1 text-[11px] opacity-60">
                Paste the 66-character transaction hash from your wallet or BscScan (never a URL).
              </p>
            </div>

            <div>
              <label
                htmlFor="plan-select"
                className="mb-1.5 block text-xs font-semibold opacity-80"
              >
                5. Credit Destination
              </label>
              <select
                id="plan-select"
                value={planCode}
                onChange={(e) => setPlanCode(e.target.value)}
                className={styles.select}
              >
                <option value="WALLET_ONLY">
                  Available Wallet Principal (Invest later or withdraw freely)
                </option>
                {(config?.plans ?? []).map((p) => (
                  <option key={p.code} value={p.code}>
                    Auto-Lock into {p.name} ({p.durationDays}d · Min {formatUsdt(p.minAmount, 0)}{' '}
                    USDT)
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="deposit-screenshot"
                  className="mb-1.5 block text-xs font-semibold opacity-80"
                >
                  Receipt Screenshot (Optional)
                </label>
                <label
                  htmlFor="deposit-screenshot"
                  className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-slate-600/80 px-3 py-2.5 text-xs hover:border-amber-500/60 transition"
                >
                  <Upload className="h-4 w-4 text-amber-400 shrink-0" />
                  <span className="truncate">
                    {screenshot ? screenshot.name : 'Upload PNG/JPG/WebP'}
                  </span>
                </label>
                <input
                  id="deposit-screenshot"
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(e) => setScreenshot(e.target.files?.[0] ?? null)}
                />
              </div>

              <div>
                <label
                  htmlFor="deposit-notes"
                  className="mb-1.5 block text-xs font-semibold opacity-80"
                >
                  Notes / Memo (Optional)
                </label>
                <input
                  id="deposit-notes"
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optional reference note"
                  className={styles.input}
                />
              </div>
            </div>

            <Button
              type="submit"
              variant="gold"
              size="lg"
              isLoading={submitting}
              className="w-full"
            >
              Submit Deposit for Verification
              <ArrowRight className="h-4 w-4" />
            </Button>
          </form>
        </section>

        <section className={styles.panel}>
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-1.5 font-mono text-xs text-amber-400">
                <Wallet className="h-3.5 w-3.5" />
                {selectedMethod?.symbol || 'USDT'} · {selectedMethod?.network || 'BEP-20'}
              </div>
              <h2 className="text-base sm:text-lg font-bold">Platform Receiving Wallet</h2>
            </div>
            <span className="rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-semibold text-emerald-300">
              {selectedMethod?.network || 'BEP-20'}
            </span>
          </div>

          <div className={styles.qrBox}>
            <QRCodeSVG value={receivingAddress} size={188} level="M" includeMargin={false} />
            <span className="mt-2 text-[11px] font-bold tracking-wide text-slate-700">
              {selectedMethod?.symbol || 'USDT'} ({selectedMethod?.network || 'BEP-20'}) PUBLIC
              ADDRESS
            </span>
          </div>

          <div className={styles.addressBox}>{receivingAddress}</div>

          <div className="mt-3 flex flex-wrap items-center justify-center gap-2.5">
            <CopyButton value={receivingAddress} label="Copy Address" />
            <Button type="button" variant="secondary" size="sm" onClick={handleShare}>
              <Share2 className="h-3.5 w-3.5" />
              Share
            </Button>
          </div>

          {selectedMethod?.paymentInstructions && (
            <div className={styles.instructionsBox}>
              <div className="font-semibold mb-1 text-sky-300 flex items-center gap-1.5">
                <Coins className="h-3.5 w-3.5" /> Instructions ({selectedMethod.network})
              </div>
              <div>{selectedMethod.paymentInstructions}</div>
            </div>
          )}

          <div className="mt-3 rounded-xl border border-slate-700/60 bg-slate-900/50 p-3 text-xs text-slate-300 flex items-start gap-2">
            <Clock className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
            <span>
              <strong>Verification SLA:</strong> On-chain confirmation &amp; admin ledger approval
              completes cleanly within standard review SLA before funds become active.
            </span>
          </div>

          <div className={styles.warningBanner} role="note">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-400" />
              <span>
                <strong>WARNING:</strong> {config?.warning || BLOCKCHAIN_DEFAULTS.networkWarning}
              </span>
            </div>
          </div>
        </section>
      </div>

      <section className={styles.tableWrap}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold">Your Deposit Requests &amp; History</h2>
          <span className="text-xs opacity-65">
            {depPagination.totalRecords?.toLocaleString?.() ?? deposits.length} Total Requests
          </span>
        </div>

        <TableToolbar
          searchValue={depSearch}
          onSearchChange={(val) => {
            setDepSearch(val);
            setDepPage(1);
          }}
          searchPlaceholder="Search DEP-ID, Tx Hash, or destination..."
          statusValue={depStatus}
          onStatusChange={(val) => {
            setDepStatus(val);
            setDepPage(1);
          }}
          statusOptions={[
            { value: '', label: 'All Statuses' },
            { value: 'PENDING_PAYMENT', label: 'Pending Payment' },
            { value: 'UNDER_REVIEW', label: 'Under Review' },
            { value: 'APPROVED', label: 'Approved' },
            { value: 'REJECTED', label: 'Rejected' },
          ]}
          sortValue={depSort}
          onSortChange={(val) => {
            setDepSort(val);
            setDepPage(1);
          }}
          sortOptions={[
            { value: 'createdAt:desc', label: 'Newest First' },
            { value: 'createdAt:asc', label: 'Oldest First' },
            { value: 'requestedAmount:desc', label: 'Highest Amount' },
            { value: 'requestedAmount:asc', label: 'Lowest Amount' },
          ]}
          pdfConfig={{
            endpoint: '/deposits',
            queryParams: depositQueryParams,
            mode: 'portal',
            filenameBase: 'navrix-deposits',
          }}
          onReset={() => {
            setDepSearch('');
            setDepStatus('');
            setDepSort('createdAt:desc');
            setDepPage(1);
          }}
        />

        {deposits.length === 0 ? (
          <EmptyState
            title="No Deposit History"
            description="No deposits match your current search or filter criteria."
          />
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full min-w-[680px] text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-700/60 text-xs uppercase opacity-65">
                    <th className="py-3 pr-4">Deposit ID</th>
                    <th className="py-3 pr-4">Amount</th>
                    <th className="py-3 pr-4">Destination</th>
                    <th className="py-3 pr-4">Tx Hash</th>
                    <th className="py-3 pr-4">Date</th>
                    <th className="py-3 pr-4">Status</th>
                    <th className="py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {deposits.map((d) => (
                    <tr
                      key={d.depositUid}
                      className="border-b border-slate-800/50 last:border-none"
                    >
                      <td className="py-3.5 pr-4 font-mono text-xs font-semibold text-amber-400">
                        {d.depositUid}
                      </td>
                      <td className="py-3.5 pr-4 font-mono font-bold">
                        {formatUsdt(d.verifiedAmount || d.requestedAmount)} USDT
                      </td>
                      <td className="py-3.5 pr-4 text-xs">
                        {d.planCode === 'WALLET_ONLY'
                          ? 'Wallet Principal'
                          : d.planCode || 'Default Vault'}
                      </td>
                      <td className="py-3.5 pr-4 font-mono text-xs opacity-75">
                        {shortenHex(d.transactionHash, 8, 6)}
                      </td>
                      <td className="py-3.5 pr-4 text-xs opacity-70">
                        {new Date(d.createdAt).toLocaleDateString()}
                      </td>
                      <td className="py-3.5 pr-4">
                        <StatusBadge status={d.status} />
                      </td>
                      <td className="py-3.5 text-right">
                        <Link href={`/deposit/${d.depositUid}`}>
                          <Button variant="outline" size="sm">
                            {d.status === 'PENDING_PAYMENT' ? 'Submit Tx Hash' : 'Details'}
                          </Button>
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Card List (320px - 767px) */}
            <div className="md:hidden space-y-3">
              {deposits.map((d) => (
                <div
                  key={d.depositUid}
                  className="rounded-xl border border-slate-700/60 bg-slate-900/50 p-3.5 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-bold text-amber-400">
                      {d.depositUid}
                    </span>
                    <StatusBadge status={d.status} />
                  </div>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-mono text-base font-extrabold">
                      {formatUsdt(d.verifiedAmount || d.requestedAmount)} USDT
                    </span>
                    <span className="text-[11px] opacity-70">
                      {d.planCode === 'WALLET_ONLY' ? 'Wallet Principal' : d.planCode || 'Vault'}
                    </span>
                  </div>
                  {d.transactionHash ? (
                    <div className="font-mono text-[11px] opacity-70 truncate">
                      Tx: {shortenHex(d.transactionHash, 10, 8)}
                    </div>
                  ) : null}
                  <div className="text-[11px] opacity-60">
                    {new Date(d.createdAt).toLocaleString()}
                  </div>
                  <div className="pt-1 flex justify-end">
                    <Link href={`/deposit/${d.depositUid}`} className="w-full">
                      <Button variant="outline" size="sm" className="w-full">
                        {d.status === 'PENDING_PAYMENT' ? 'Submit Tx Hash' : 'View Details'}
                      </Button>
                    </Link>
                  </div>
                </div>
              ))}
            </div>

            <PaginationBar
              page={depPagination.page}
              totalPages={depPagination.totalPages}
              totalRecords={depPagination.totalRecords}
              limit={depLimit}
              onPageChange={setDepPage}
              onLimitChange={(nextLim) => {
                setDepLimit(nextLim);
                setDepPage(1);
              }}
              loading={depositsLoading}
              itemLabel="deposits"
            />
          </>
        )}
      </section>
    </div>
  );
}
