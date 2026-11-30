'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Archive,
  CheckCircle2,
  Edit3,
  Layers,
  Lock,
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { Button, cn, EmptyState, formatUsdt } from '@navrix/ui';
import { adminApi, AdminApiError } from '../../../lib/api';
import styles from './vaults.module.css';

interface VaultPlanRow {
  id: string;
  code: string;
  name: string;
  interestRate: string;
  totalReturnRate?: string;
  autoYieldEnabled?: boolean;
  yieldSchedule?: 'WEEKDAYS_ONLY' | 'EVERY_DAY' | string;
  indicativeMinRate: string | null;
  indicativeMaxRate: string | null;
  durationDays: number;
  minAmount: string;
  maxAmount: string;
  supportedAssets: string | null;
  supportedNetworks: string | null;
  minProfitWithdrawal: string | null;
  isActive: boolean;
  isPaused: boolean;
  isArchived: boolean;
  stats?: {
    activeCount: number;
    activeInvestors?: number;
    totalCount: number;
    activePrincipal: string;
    totalInterest: string;
  };
}

interface ActiveWalletAssetsResponse {
  assets: Array<{
    symbol: string;
    networks: string[];
    wallets: Array<{ id: string; name: string; symbol: string; network: string }>;
  }>;
  defaultAsset: string;
}

const DURATION_PRESETS = [7, 15, 30, 60, 90];

function normalizePlanNetToken(net: string): string {
  const token = String(net || '')
    .trim()
    .toUpperCase()
    .replace(/[\s_-]+/g, '');
  if (token === 'BNBSMARTCHAIN' || token === 'BSC' || token === 'BEP20') return 'BEP20';
  if (token === 'TRC20' || token === 'TRON') return 'TRC20';
  if (token === 'ERC20' || token === 'ETHEREUM' || token === 'ETH') return 'ERC20';
  return token;
}

function parsePlanNetworksArray(raw?: string | null): string[] {
  const seen = new Set<string>();
  const list: string[] = [];
  for (const part of String(raw || '').split(',')) {
    const clean = part.trim().toUpperCase();
    if (!clean) continue;
    const norm = normalizePlanNetToken(clean);
    if (!seen.has(norm)) {
      seen.add(norm);
      list.push(clean);
    }
  }
  return list;
}

const DEFAULT_FORM = {
  name: '',
  durationDays: '30',
  minAmount: '50',
  maxAmount: '100000',
  totalReturnRate: '30',
  autoYieldEnabled: true,
  yieldSchedule: 'WEEKDAYS_ONLY' as 'WEEKDAYS_ONLY' | 'EVERY_DAY',
  minProfitWithdrawal: '20',
  supportedAssets: 'USDT',
  supportedNetworks: [] as string[],
  statusValue: 'ACTIVE' as 'ACTIVE' | 'INACTIVE',
};

function buildPreviewSchedule(
  durationDays: number,
  totalRate: number,
  yieldSchedule: 'WEEKDAYS_ONLY' | 'EVERY_DAY' = 'WEEKDAYS_ONLY',
  samplePrincipal = 1000,
) {
  const duration = Math.max(1, Math.round(durationDays || 1));
  const rate = Math.max(0, Number(totalRate || 0));
  const startMs = Date.now();
  const eligibleOffsets: number[] = [];
  let excludedWeekends = 0;

  for (let d = 1; d <= duration; d++) {
    const dt = new Date(startMs + d * 86_400_000);
    const wd = dt.getUTCDay();
    const isWeekend = wd === 0 || wd === 6;
    if (yieldSchedule === 'WEEKDAYS_ONLY' && isWeekend) {
      excludedWeekends += 1;
    } else {
      eligibleOffsets.push(d);
    }
  }

  const n = eligibleOffsets.length;
  if (n === 0) {
    return { rows: [], eligibleCount: 0, excludedWeekends };
  }
  if (n === 1) {
    return {
      eligibleCount: 1,
      excludedWeekends,
      rows: [
        {
          day: 1,
          ratePct: rate,
          amount: Number(((samplePrincipal * rate) / 100).toFixed(2)),
          type: 'Final Reconciliation',
        },
      ],
    };
  }
  const weights: number[] = [];
  for (let d = 1; d <= n; d++) {
    const isNeg = n >= 5 && d >= 3 && d <= n - 2 && d % 6 === 3 && rate > 0;
    weights.push(
      isNeg ? -0.28 : Math.max(0.45, 1.05 + Math.sin(d * 1.37) * 0.34 + Math.cos(d * 0.73) * 0.22),
    );
  }
  const wSum = weights.reduce((a, b) => a + b, 0) || n;
  const rows: Array<{ day: number; ratePct: number; amount: number; type: string }> = [];
  let runRate = 0;
  for (let i = 0; i < n; i++) {
    const isLast = i === n - 1;
    const r = isLast
      ? Number((rate - runRate).toFixed(2))
      : Number(((weights[i] / wSum) * rate).toFixed(2));
    runRate += r;
    rows.push({
      day: i + 1,
      ratePct: r,
      amount: Number(((samplePrincipal * r) / 100).toFixed(2)),
      type: isLast ? 'Final Reconciliation' : r < 0 ? 'Scheduled Adjustment' : 'Daily Allocation',
    });
  }
  return { rows, eligibleCount: n, excludedWeekends };
}

export default function AdminVaultsPage({ embedded = false }: { embedded?: boolean }) {
  const queryClient = useQueryClient();
  const [form, setForm] = React.useState(DEFAULT_FORM);
  const [editingCode, setEditingCode] = React.useState<string | null>(null);
  const [showArchived, setShowArchived] = React.useState(false);
  const [validationError, setValidationError] = React.useState<string | null>(null);
  const [feedback, setFeedback] = React.useState<{ type: 'ok' | 'err'; message: string } | null>(
    null,
  );

  const {
    data: plans = [],
    isLoading,
    refetch,
    isFetching,
  } = useQuery({
    queryKey: ['admin-investment-plans', showArchived],
    queryFn: () =>
      adminApi<VaultPlanRow[]>(`/admin/investment-plans?includeArchived=${showArchived}`),
  });

  const { data: nextCodeResp } = useQuery({
    queryKey: ['admin-vault-next-code'],
    queryFn: () => adminApi<{ nextCode: string }>('/admin/investment-plans/next-code'),
  });

  const { data: walletAssetsResp } = useQuery({
    queryKey: ['admin-vault-wallet-assets'],
    queryFn: () => adminApi<ActiveWalletAssetsResponse>('/admin/investment-plans/wallet-assets'),
  });

  const activeAssets = walletAssetsResp?.assets || [];
  const selectedAssetGroup = React.useMemo(
    () => activeAssets.find((a) => a.symbol === form.supportedAssets) || activeAssets[0] || null,
    [activeAssets, form.supportedAssets],
  );
  const availableNetworks = selectedAssetGroup?.networks || [];

  React.useEffect(() => {
    if (editingCode || activeAssets.length === 0) return;
    const preferredAsset = walletAssetsResp?.defaultAsset || activeAssets[0].symbol;
    const validCurrent = activeAssets.find((a) => a.symbol === form.supportedAssets);
    const chosenGroup =
      validCurrent || activeAssets.find((a) => a.symbol === preferredAsset) || activeAssets[0];
    const nextAsset = chosenGroup.symbol;
    const validSelected = form.supportedNetworks.filter((n) =>
      chosenGroup.networks.some(
        (avail) => normalizePlanNetToken(avail) === normalizePlanNetToken(n),
      ),
    );
    const nextNets =
      validSelected.length > 0
        ? validSelected
        : chosenGroup.networks.length > 0
          ? [chosenGroup.networks[0]]
          : [];

    const sameAsset = nextAsset === form.supportedAssets;
    const sameNets =
      nextNets.length === form.supportedNetworks.length &&
      nextNets.every((n, idx) => n === form.supportedNetworks[idx]);

    if (!sameAsset || !sameNets) {
      setForm((prev) => ({
        ...prev,
        supportedAssets: nextAsset,
        supportedNetworks: nextNets,
      }));
    }
  }, [activeAssets, walletAssetsResp, editingCode, form.supportedAssets, form.supportedNetworks]);

  const handleAssetChange = (nextSymbol: string) => {
    const group = activeAssets.find((a) => a.symbol === nextSymbol);
    setForm((prev) => ({
      ...prev,
      supportedAssets: nextSymbol,
      supportedNetworks: group?.networks?.[0] ? [group.networks[0]] : [],
    }));
  };

  const toggleNetworkSelection = (network: string) => {
    const normTarget = normalizePlanNetToken(network);
    setForm((prev) => {
      const exists = prev.supportedNetworks.some(
        (item) => normalizePlanNetToken(item) === normTarget,
      );
      if (exists) {
        return {
          ...prev,
          supportedNetworks: prev.supportedNetworks.filter(
            (item) => normalizePlanNetToken(item) !== normTarget,
          ),
        };
      }
      return {
        ...prev,
        supportedNetworks: [...prev.supportedNetworks, network],
      };
    });
  };

  const validateClientForm = (): string | null => {
    if (form.name.trim().length < 2) {
      return 'Investment plan name must be at least 2 characters.';
    }
    const duration = Number(form.durationDays);
    if (!Number.isFinite(duration) || duration < 1 || !Number.isInteger(duration)) {
      return 'Investment duration must be a whole number of at least 1 day.';
    }
    const minDep = Number(form.minAmount);
    const maxDep = Number(form.maxAmount);
    if (!Number.isFinite(minDep) || minDep <= 0) {
      return 'Minimum investment amount must be greater than 0 USDT.';
    }
    if (!Number.isFinite(maxDep) || maxDep < minDep) {
      return 'Maximum investment amount must be greater than or equal to minimum amount.';
    }
    const totalRate = Number(form.totalReturnRate);
    if (!Number.isFinite(totalRate) || totalRate < 0) {
      return 'Total return percentage cannot be negative.';
    }
    const minWithdraw = Number(form.minProfitWithdrawal);
    if (!Number.isFinite(minWithdraw) || minWithdraw < 0) {
      return 'Minimum withdrawal amount cannot be negative.';
    }
    if (!editingCode && activeAssets.length === 0) {
      return 'Configure at least one active receiving wallet in Wallet Management first.';
    }
    if (availableNetworks.length > 0 && form.supportedNetworks.length === 0) {
      return 'Select at least one supported blockchain network.';
    }
    return null;
  };

  const savePlanMutation = useMutation({
    mutationFn: () => {
      const resolvedNetworks =
        form.supportedNetworks.length > 0
          ? form.supportedNetworks.join(', ')
          : availableNetworks[0] || undefined;

      const isActive = form.statusValue === 'ACTIVE';
      const totalRate = Number(form.totalReturnRate);
      const payload = {
        name: form.name.trim(),
        durationDays: Math.round(Number(form.durationDays)),
        minAmount: Number(form.minAmount),
        maxAmount: Number(form.maxAmount),
        totalReturnRate: totalRate,
        indicativeMinRate: totalRate,
        indicativeMaxRate: totalRate,
        autoYieldEnabled: Boolean(form.autoYieldEnabled),
        yieldSchedule: form.yieldSchedule,
        minProfitWithdrawal: Number(form.minProfitWithdrawal),
        supportedAssets: form.supportedAssets,
        supportedNetworks: resolvedNetworks,
        isActive,
        isPaused: !isActive,
      };

      if (editingCode) {
        return adminApi<VaultPlanRow>(
          `/admin/investment-plans/${encodeURIComponent(editingCode)}`,
          {
            method: 'PUT',
            body: JSON.stringify(payload),
          },
        );
      }
      return adminApi<VaultPlanRow>('/admin/investment-plans', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    onSuccess: (saved) => {
      setValidationError(null);
      setFeedback({
        type: 'ok',
        message: `Investment plan ${saved.code} (${saved.name}) saved. Existing active positions preserve their original locked terms.`,
      });
      setEditingCode(null);
      setForm({
        ...DEFAULT_FORM,
        supportedAssets: walletAssetsResp?.defaultAsset || activeAssets[0]?.symbol || 'USDT',
        supportedNetworks: activeAssets[0]?.networks?.[0] ? [activeAssets[0].networks[0]] : [],
      });
      void queryClient.invalidateQueries({ queryKey: ['admin-investment-plans'] });
      void queryClient.invalidateQueries({ queryKey: ['admin-vault-next-code'] });
      void queryClient.invalidateQueries({ queryKey: ['admin-yield-plan-overview'] });
      void queryClient.invalidateQueries({ queryKey: ['investment-plans'] });
    },
    onError: (err) => {
      setFeedback({
        type: 'err',
        message: err instanceof AdminApiError ? err.message : 'Unable to save investment plan.',
      });
    },
  });

  const toggleStatusMutation = useMutation({
    mutationFn: (vars: { code: string; isPaused?: boolean; isActive?: boolean }) =>
      adminApi(`/admin/investment-plans/${encodeURIComponent(vars.code)}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ isPaused: vars.isPaused, isActive: vars.isActive }),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin-investment-plans'] });
      void queryClient.invalidateQueries({ queryKey: ['admin-yield-plan-overview'] });
      void queryClient.invalidateQueries({ queryKey: ['investment-plans'] });
    },
  });

  const archiveMutation = useMutation({
    mutationFn: (vars: { code: string; hard: boolean }) =>
      adminApi(
        `/admin/investment-plans/${encodeURIComponent(vars.code)}?hard=${vars.hard ? 'true' : 'false'}`,
        { method: 'DELETE' },
      ),
    onSuccess: (_res, vars) => {
      setFeedback({
        type: 'ok',
        message: vars.hard
          ? `Plan ${vars.code} permanently deleted.`
          : `Plan ${vars.code} archived. Active investments continue under original scheduled terms.`,
      });
      void queryClient.invalidateQueries({ queryKey: ['admin-investment-plans'] });
      void queryClient.invalidateQueries({ queryKey: ['admin-vault-next-code'] });
      void queryClient.invalidateQueries({ queryKey: ['admin-yield-plan-overview'] });
      void queryClient.invalidateQueries({ queryKey: ['investment-plans'] });
    },
    onError: (err) => {
      setFeedback({
        type: 'err',
        message: err instanceof AdminApiError ? err.message : 'Unable to archive/delete plan.',
      });
    },
  });

  const handleEditPlan = (p: VaultPlanRow) => {
    setValidationError(null);
    setEditingCode(p.code);
    const asset = (p.supportedAssets || 'USDT').toUpperCase();
    const assetGroup = activeAssets.find((a) => a.symbol === asset);
    const parsedNets = parsePlanNetworksArray(p.supportedNetworks);
    const resolvedNets =
      parsedNets.length > 0
        ? parsedNets.map((tok) => {
            const match = assetGroup?.networks.find(
              (avail) => normalizePlanNetToken(avail) === normalizePlanNetToken(tok),
            );
            return match || tok;
          })
        : assetGroup?.networks?.[0]
          ? [assetGroup.networks[0]]
          : [];
    const effectiveRate =
      p.totalReturnRate && Number(p.totalReturnRate) > 0
        ? String(Number(p.totalReturnRate))
        : Number(p.interestRate) > 0
          ? String(Number(p.interestRate))
          : String(Number(p.indicativeMaxRate ?? p.indicativeMinRate ?? 0));

    setForm({
      name: p.name,
      durationDays: String(p.durationDays || 30),
      minAmount: String(Number(p.minAmount || 0)),
      maxAmount: String(Number(p.maxAmount || 0)),
      totalReturnRate: effectiveRate,
      autoYieldEnabled: p.autoYieldEnabled !== undefined ? Boolean(p.autoYieldEnabled) : true,
      yieldSchedule: (p.yieldSchedule === 'EVERY_DAY' ? 'EVERY_DAY' : 'WEEKDAYS_ONLY') as
        'WEEKDAYS_ONLY' | 'EVERY_DAY',
      minProfitWithdrawal:
        p.minProfitWithdrawal !== null && p.minProfitWithdrawal !== undefined
          ? String(Number(p.minProfitWithdrawal))
          : '20',
      supportedAssets: asset,
      supportedNetworks: resolvedNets,
      statusValue: p.isActive && !p.isPaused ? 'ACTIVE' : 'INACTIVE',
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const resetForm = () => {
    setEditingCode(null);
    setValidationError(null);
    setForm({
      ...DEFAULT_FORM,
      supportedAssets: walletAssetsResp?.defaultAsset || activeAssets[0]?.symbol || 'USDT',
      supportedNetworks: activeAssets[0]?.networks?.[0] ? [activeAssets[0].networks[0]] : [],
    });
  };

  const displayedPlanCode = editingCode || nextCodeResp?.nextCode || 'NAVRIX-VLT-0001';
  const previewResult = React.useMemo(
    () =>
      buildPreviewSchedule(
        Number(form.durationDays || 30),
        Number(form.totalReturnRate || 0),
        form.yieldSchedule,
        1000,
      ),
    [form.durationDays, form.totalReturnRate, form.yieldSchedule],
  );
  const previewRows = previewResult.rows;
  const sampleDays = React.useMemo(() => {
    if (previewRows.length <= 6) return previewRows;
    return [...previewRows.slice(0, 4), previewRows[previewRows.length - 1]];
  }, [previewRows]);

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        {!embedded ? (
          <div>
            <h1 className="text-xl sm:text-2xl font-extrabold">Investment Plans</h1>
            <p className="mt-0.5 text-xs sm:text-sm opacity-70">
              Configure automated period return schedules, lock durations, and settlement rules.
            </p>
          </div>
        ) : (
          <div>
            <h2 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
              <Layers className="h-5 w-5 text-amber-400" />
              <span>Investment Plan Configuration</span>
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Configure lock duration, total period return %, automated daily yield, and withdrawal
              rules.
            </p>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => setShowArchived((s) => !s)}
          >
            <Archive className="h-3.5 w-3.5" />
            {showArchived ? 'Hide Archived' : 'Show Archived'}
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => refetch()}>
            <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? 'animate-spin' : ''}`} />
            Sync
          </Button>
        </div>
      </div>

      {feedback ? (
        <div
          className={`mb-5 rounded-xl border p-3.5 text-xs flex items-center justify-between gap-3 ${
            feedback.type === 'ok'
              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
              : 'border-rose-500/40 bg-rose-500/10 text-rose-300'
          }`}
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{feedback.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-[11px] underline opacity-80 hover:opacity-100 shrink-0"
          >
            Dismiss
          </button>
        </div>
      ) : null}

      <div className={styles.grid}>
        {/* Left: Plan Creation / Editing Form */}
        <section className={styles.panel}>
          <div className="mb-4 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {editingCode ? (
                <Edit3 className="h-5 w-5 text-amber-400" />
              ) : (
                <Plus className="h-5 w-5 text-amber-400" />
              )}
              <h2 className="text-lg font-bold">
                {editingCode ? 'Edit Investment Plan' : 'Create Investment Plan'}
              </h2>
            </div>
            {editingCode ? (
              <Button type="button" variant="outline" size="sm" onClick={resetForm}>
                Cancel Edit
              </Button>
            ) : null}
          </div>

          <form
            className={styles.fieldGrid}
            onSubmit={(e) => {
              e.preventDefault();
              setFeedback(null);
              const errMsg = validateClientForm();
              if (errMsg) {
                setValidationError(errMsg);
                return;
              }
              setValidationError(null);
              savePlanMutation.mutate();
            }}
          >
            {validationError ? (
              <div className="rounded-xl border border-rose-500/45 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300">
                {validationError}
              </div>
            ) : null}

            <div className={styles.fieldGridTwo}>
              <div>
                <label className={styles.label}>Investment Plan Name *</label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={120}
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="30-Day Core Growth Plan"
                  className={styles.input}
                />
              </div>

              <div>
                <label className={`${styles.label} flex items-center justify-between gap-2`}>
                  <span>Plan Code</span>
                  <span className="inline-flex items-center gap-1 text-[10px] font-mono text-amber-400">
                    <Lock className="h-2.5 w-2.5" />
                    {editingCode ? 'Immutable' : 'Auto-generated'}
                  </span>
                </label>
                <input
                  type="text"
                  readOnly
                  disabled
                  value={displayedPlanCode}
                  className={`${styles.input} font-mono opacity-80 cursor-not-allowed`}
                />
              </div>
            </div>

            {/* Investment Duration & Capital Lock-in Period */}
            <div>
              <label className={styles.label}>
                Investment Duration &amp; Capital Lock-In Period (Days) *
              </label>
              <div className="flex flex-wrap gap-1.5 mb-2">
                {DURATION_PRESETS.map((d) => {
                  const selected = Number(form.durationDays) === d;
                  return (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setForm({ ...form, durationDays: String(d) })}
                      className={`rounded-lg border px-2.5 py-1 text-xs font-mono font-bold transition ${
                        selected
                          ? 'border-amber-400 bg-amber-400/20 text-amber-300'
                          : 'border-slate-700 bg-slate-900/60 text-slate-300 hover:border-amber-400/40'
                      }`}
                    >
                      {d} Days
                    </button>
                  );
                })}
                <span className="inline-flex items-center text-[11px] text-slate-400 ml-1">
                  or custom:
                </span>
              </div>
              <input
                type="number"
                min="1"
                step="1"
                required
                value={form.durationDays}
                onChange={(e) => setForm({ ...form, durationDays: e.target.value })}
                placeholder="Custom days"
                className={`${styles.input} font-mono`}
              />
            </div>

            <div className={styles.fieldGridTwo}>
              <div>
                <label className={styles.label}>Minimum Investment (USDT) *</label>
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  required
                  value={form.minAmount}
                  onChange={(e) => setForm({ ...form, minAmount: e.target.value })}
                  className={`${styles.input} font-mono`}
                />
              </div>
              <div>
                <label className={styles.label}>Maximum Investment (USDT) *</label>
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  required
                  value={form.maxAmount}
                  onChange={(e) => setForm({ ...form, maxAmount: e.target.value })}
                  className={`${styles.input} font-mono`}
                />
              </div>
            </div>

            <div className={styles.fieldGridTwo}>
              <div>
                <label className={styles.label}>Total Period Return (%) *</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  value={form.totalReturnRate}
                  onChange={(e) => setForm({ ...form, totalReturnRate: e.target.value })}
                  className={`${styles.input} font-mono`}
                />
              </div>

              <div>
                <label className={styles.label}>
                  Min Withdrawal Amount ({form.supportedAssets}) *
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  value={form.minProfitWithdrawal}
                  onChange={(e) => setForm({ ...form, minProfitWithdrawal: e.target.value })}
                  className={`${styles.input} font-mono`}
                />
              </div>
            </div>

            <div className={styles.fieldGridTwo}>
              <div>
                <label className={styles.label}>Supported Asset *</label>
                <select
                  value={form.supportedAssets}
                  onChange={(e) => handleAssetChange(e.target.value)}
                  disabled={activeAssets.length === 0 && !editingCode}
                  className={styles.input}
                >
                  {activeAssets.length === 0 ? (
                    <option value={form.supportedAssets}>{form.supportedAssets}</option>
                  ) : (
                    activeAssets.map((a) => (
                      <option key={a.symbol} value={a.symbol}>
                        {a.symbol}
                        {a.networks.length === 1 ? ` (${a.networks[0]})` : ''}
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div>
                <label className={styles.label}>Plan Status</label>
                <select
                  value={form.statusValue}
                  onChange={(e) =>
                    setForm({ ...form, statusValue: e.target.value as 'ACTIVE' | 'INACTIVE' })
                  }
                  className={styles.input}
                >
                  <option value="ACTIVE">Active</option>
                  <option value="INACTIVE">Inactive</option>
                </select>
              </div>
            </div>

            {availableNetworks.length > 0 ? (
              <div>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <label className={cn(styles.label, '!mb-0')}>Supported Networks *</label>
                  {availableNetworks.length > 1 ? (
                    <div className="flex items-center gap-2 text-[11px]">
                      <button
                        type="button"
                        onClick={() =>
                          setForm((prev) => ({
                            ...prev,
                            supportedNetworks: [...availableNetworks],
                          }))
                        }
                        className="font-semibold text-amber-400 hover:underline"
                      >
                        Select All ({availableNetworks.length})
                      </button>
                      <span className="opacity-30">|</span>
                      <span className="opacity-65">{form.supportedNetworks.length} selected</span>
                    </div>
                  ) : null}
                </div>
                <div className={styles.networkSelectorBox}>
                  <div className={styles.networkGrid}>
                    {availableNetworks.map((net) => {
                      const checked = form.supportedNetworks.some(
                        (s) => normalizePlanNetToken(s) === normalizePlanNetToken(net),
                      );
                      return (
                        <button
                          key={net}
                          type="button"
                          role="checkbox"
                          aria-checked={checked}
                          onClick={() => toggleNetworkSelection(net)}
                          className={cn(
                            styles.networkOption,
                            checked && styles.networkOptionSelected,
                          )}
                        >
                          <span className="font-mono">{net}</span>
                          <span
                            className={cn(
                              'flex h-4 w-4 items-center justify-center rounded border text-[10px]',
                              checked
                                ? 'border-amber-400 bg-amber-400 text-slate-950 font-bold'
                                : 'border-white/25 bg-transparent',
                            )}
                          >
                            {checked ? '✓' : ''}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            ) : null}

            {/* Automatic Daily Yield Distribution Toggle */}
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/15 p-3 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-bold text-emerald-300 flex items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5 shrink-0" />
                  Automatic Daily Yield Distribution
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5">
                  Automatically calculates &amp; settles variable daily allocations to reach{' '}
                  <strong className="text-white">
                    {Number(form.totalReturnRate || 0).toFixed(2)}%
                  </strong>{' '}
                  over {Math.max(1, Number(form.durationDays || 1))} days.
                </div>
              </div>
              <input
                type="checkbox"
                checked={form.autoYieldEnabled}
                onChange={(e) => setForm({ ...form, autoYieldEnabled: e.target.checked })}
                className="h-4 w-4 accent-amber-400 cursor-pointer shrink-0"
              />
            </div>

            {/* Yield Credit Schedule Setting */}
            <div>
              <label className={styles.label}>Yield Credit Schedule *</label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {[
                  {
                    value: 'WEEKDAYS_ONLY' as const,
                    title: 'Weekdays Only – Monday to Friday',
                    desc: 'Default · Excludes Saturday & Sunday; full return redistributes across eligible weekdays.',
                  },
                  {
                    value: 'EVERY_DAY' as const,
                    title: 'Every Day – Monday to Sunday',
                    desc: 'Credits daily across all 7 calendar days including weekends.',
                  },
                ].map((opt) => {
                  const selected = form.yieldSchedule === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setForm({ ...form, yieldSchedule: opt.value })}
                      className={`text-left rounded-xl border p-3 transition ${
                        selected
                          ? 'border-amber-400 bg-amber-400/15 text-amber-100'
                          : 'border-slate-700/70 bg-slate-900/50 text-slate-300 hover:border-amber-400/40'
                      }`}
                    >
                      <div className="text-xs font-bold flex items-center justify-between gap-2">
                        <span>{opt.title}</span>
                        {selected ? (
                          <span className="h-2 w-2 rounded-full bg-amber-400 shrink-0" />
                        ) : null}
                      </div>
                      <div className="mt-1 text-[10px] opacity-75 leading-snug">{opt.desc}</div>
                    </button>
                  );
                })}
              </div>
              {editingCode ? (
                <p className="mt-1.5 text-[10px] text-slate-400">
                  Note: Updating schedule applies only to new investments; existing active
                  investments preserve their locked original schedule.
                </p>
              ) : null}
            </div>

            {/* Illustrative Variable Daily Allocation Schedule Preview */}
            <div className="rounded-xl border border-slate-700/70 bg-slate-950/60 p-3 text-xs space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-amber-300">
                  Illustrative Schedule Preview (1,000 USDT · {previewResult.eligibleCount} eligible
                  day{previewResult.eligibleCount === 1 ? '' : 's'}
                  {previewResult.excludedWeekends > 0
                    ? `, ${previewResult.excludedWeekends} weekend days excluded`
                    : ''}
                  )
                </span>
                <span className="font-mono font-bold text-emerald-400">
                  Total: +{((1000 * Number(form.totalReturnRate || 0)) / 100).toFixed(2)} USDT (
                  {Number(form.totalReturnRate || 0).toFixed(2)}%)
                </span>
              </div>
              <div className="space-y-1">
                {sampleDays.map((row) => (
                  <div
                    key={row.day}
                    className="flex items-center justify-between rounded bg-slate-900/75 px-2.5 py-1 text-[11px]"
                  >
                    <span className="text-slate-300">
                      Day {row.day} · <span className="opacity-70">{row.type}</span>
                    </span>
                    <span
                      className={`font-mono font-bold ${
                        row.amount < 0 ? 'text-rose-400' : 'text-emerald-400'
                      }`}
                    >
                      {row.ratePct >= 0 ? '+' : ''}
                      {row.ratePct.toFixed(2)}% ({row.amount >= 0 ? '+' : ''}
                      {row.amount.toFixed(2)} USDT)
                    </span>
                  </div>
                ))}
              </div>
              <div className="flex items-start gap-1.5 text-[10px] text-slate-400 pt-1">
                <ShieldAlert className="h-3.5 w-3.5 text-amber-400 shrink-0 mt-0.5" />
                <span>
                  Scheduled daily allocations &amp; adjustments represent plan distribution rules
                  (not live market trading profits) and depend on disclosed terms &amp; available
                  funding.
                </span>
              </div>
            </div>

            <Button type="submit" variant="gold" isLoading={savePlanMutation.isPending}>
              <ShieldCheck className="h-4 w-4" />
              {editingCode ? 'Update Investment Plan' : 'Create Investment Plan'}
            </Button>
          </form>
        </section>

        {/* Right: Configured Investment Plans */}
        <section className={styles.panel}>
          <div className="mb-4 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Layers className="h-5 w-5 text-amber-400" />
              <h2 className="text-lg font-bold">Configured Investment Plans ({plans.length})</h2>
            </div>
          </div>

          {isLoading ? (
            <div className="py-12 text-center text-xs opacity-65">Loading investment plans...</div>
          ) : plans.length === 0 ? (
            <EmptyState
              title="No Investment Plans Found"
              description="Create your first period-based investment plan to enable automated daily yield distributions."
            />
          ) : (
            <div className="space-y-3">
              {plans.map((p) => {
                const statusLabel = p.isArchived
                  ? 'ARCHIVED'
                  : p.isPaused
                    ? 'PAUSED'
                    : p.isActive
                      ? 'ACTIVE'
                      : 'INACTIVE';
                const statusClass = p.isArchived
                  ? 'bg-slate-700/60 text-slate-300'
                  : p.isPaused
                    ? 'bg-amber-500/20 text-amber-300'
                    : p.isActive
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : 'bg-rose-500/20 text-rose-300';

                const assetLabel = `${p.supportedAssets || 'USDT'}${
                  p.supportedNetworks ? ` · ${p.supportedNetworks}` : ''
                }`;
                const totalReturnNum =
                  p.totalReturnRate && Number(p.totalReturnRate) > 0
                    ? Number(p.totalReturnRate)
                    : Number(p.interestRate || p.indicativeMaxRate || p.indicativeMinRate || 0);

                return (
                  <div key={p.code} className={styles.planCard}>
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="text-sm font-bold text-white flex items-center gap-2">
                          <span>{p.name}</span>
                          <span className="rounded bg-sky-500/15 px-2 py-0.5 text-[10px] font-semibold text-sky-300">
                            {p.autoYieldEnabled !== false ? 'Auto Daily Yield' : 'Auto Paused'}
                          </span>
                          <span className="rounded bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                            {p.yieldSchedule === 'EVERY_DAY'
                              ? 'Every Day (Mon–Sun)'
                              : 'Weekdays (Mon–Fri)'}
                          </span>
                        </div>
                        <span className="font-mono text-xs font-semibold text-amber-400">
                          {p.code}
                        </span>
                      </div>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${statusClass}`}
                      >
                        {statusLabel}
                      </span>
                    </div>

                    <div className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-2.5 rounded-lg bg-slate-950/45 p-3 text-[11px]">
                      <div>
                        <div className="opacity-60">Lock Duration</div>
                        <div className="font-mono font-bold text-white">{p.durationDays} Days</div>
                      </div>
                      <div>
                        <div className="opacity-60">Investment Range</div>
                        <div className="font-mono font-bold text-white">
                          {formatUsdt(p.minAmount, 0)}–{formatUsdt(p.maxAmount, 0)}
                        </div>
                      </div>
                      <div>
                        <div className="opacity-60">Total Return (%)</div>
                        <div className="font-mono font-bold text-emerald-400">
                          {totalReturnNum.toFixed(2)}% / {p.durationDays}d
                        </div>
                      </div>
                      <div>
                        <div className="opacity-60">Min Withdrawal</div>
                        <div className="font-mono font-bold text-white">
                          {formatUsdt(p.minProfitWithdrawal ?? 20, 0)} {p.supportedAssets || 'USDT'}
                        </div>
                      </div>
                      <div>
                        <div className="opacity-60">Supported Asset &amp; Networks</div>
                        <div className="font-mono font-semibold text-amber-300">
                          {p.supportedAssets || 'USDT'}
                        </div>
                        <div className={styles.networkBadgeRow}>
                          {parsePlanNetworksArray(p.supportedNetworks).map((net) => (
                            <span key={net} className={styles.networkPill}>
                              {net}
                            </span>
                          ))}
                        </div>
                      </div>
                      <div>
                        <div className="opacity-60">Active Investors</div>
                        <div className="font-mono font-bold text-white">
                          {(p.stats?.activeInvestors ?? 0).toLocaleString()}
                        </div>
                      </div>
                      <div className="col-span-2">
                        <div className="opacity-60">Invested Capital</div>
                        <div className="font-mono font-bold text-amber-300">
                          {formatUsdt(p.stats?.activePrincipal ?? 0)} {p.supportedAssets || 'USDT'}
                        </div>
                      </div>
                    </div>

                    <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => handleEditPlan(p)}
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        Edit
                      </Button>

                      {!p.isArchived ? (
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() =>
                            toggleStatusMutation.mutate({
                              code: p.code,
                              isActive: p.isPaused || !p.isActive ? true : p.isActive,
                              isPaused: !p.isPaused && p.isActive,
                            })
                          }
                        >
                          {p.isPaused || !p.isActive ? (
                            <>
                              <PlayCircle className="h-3.5 w-3.5 text-emerald-400" />
                              Activate
                            </>
                          ) : (
                            <>
                              <PauseCircle className="h-3.5 w-3.5 text-amber-400" />
                              Pause
                            </>
                          )}
                        </Button>
                      ) : null}

                      <Button
                        type="button"
                        variant="danger"
                        size="sm"
                        onClick={() => {
                          const canDelete = (p.stats?.totalCount ?? 0) === 0;
                          if (
                            canDelete &&
                            !window.confirm(
                              `Delete unused investment plan ${p.code}? This removes it permanently.`,
                            )
                          ) {
                            return;
                          }
                          archiveMutation.mutate({ code: p.code, hard: canDelete });
                        }}
                      >
                        {(p.stats?.totalCount ?? 0) === 0 ? (
                          <>
                            <Trash2 className="h-3.5 w-3.5" />
                            Delete
                          </>
                        ) : (
                          <>
                            <Archive className="h-3.5 w-3.5" />
                            Archive
                          </>
                        )}
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
