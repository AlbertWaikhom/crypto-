'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Archive,
  CheckCircle2,
  Edit3,
  Layers,
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { Button, EmptyState, formatUsdt } from '@navrix/ui';
import { adminApi, AdminApiError } from '../../../lib/api';
import styles from '../interest/interest.module.css';

interface VaultPlanRow {
  id: string;
  code: string;
  name: string;
  description: string | null;
  interestModel: string;
  interestRate: string;
  indicativeMinRate: string | null;
  indicativeMaxRate: string | null;
  maxCumulativeYieldRate: string | null;
  calculationFrequency: string;
  durationDays: number;
  minAmount: string;
  maxAmount: string;
  supportedAssets: string | null;
  supportedNetworks: string | null;
  yieldCreditPolicy: string;
  minProfitWithdrawal: string | null;
  termsText: string | null;
  isActive: boolean;
  isPaused: boolean;
  isArchived: boolean;
  stats?: {
    activeCount: number;
    totalCount: number;
    activePrincipal: string;
    totalInterest: string;
  };
}

const DEFAULT_FORM = {
  code: '',
  name: '',
  description: '',
  interestModel: 'PERCENTAGE',
  interestRate: '5',
  indicativeMinRate: '2',
  indicativeMaxRate: '6',
  maxCumulativeYieldRate: '25',
  calculationFrequency: 'ADMIN_MANUAL',
  durationDays: '30',
  minAmount: '50',
  maxAmount: '100000',
  supportedAssets: 'USDT',
  supportedNetworks: 'BEP-20',
  yieldCreditPolicy: 'MANUAL_ADMIN',
  minProfitWithdrawal: '20',
  termsText:
    'Principal remains locked for the configured duration. Credited profits are tracked separately and withdrawable above minimum threshold.',
  isActive: true,
  isPaused: false,
};

export default function AdminVaultsPage() {
  const queryClient = useQueryClient();
  const [form, setForm] = React.useState(DEFAULT_FORM);
  const [editingCode, setEditingCode] = React.useState<string | null>(null);
  const [showArchived, setShowArchived] = React.useState(false);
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

  const savePlanMutation = useMutation({
    mutationFn: () => {
      const payload = {
        code: form.code.trim().toUpperCase(),
        name: form.name.trim(),
        description: form.description.trim() || undefined,
        interestModel: form.interestModel,
        interestRate: Number(form.interestRate || 0),
        indicativeMinRate:
          form.indicativeMinRate !== '' ? Number(form.indicativeMinRate) : undefined,
        indicativeMaxRate:
          form.indicativeMaxRate !== '' ? Number(form.indicativeMaxRate) : undefined,
        maxCumulativeYieldRate:
          form.maxCumulativeYieldRate !== '' ? Number(form.maxCumulativeYieldRate) : undefined,
        calculationFrequency: form.calculationFrequency.trim() || 'ADMIN_MANUAL',
        durationDays: Number(form.durationDays || 30),
        minAmount: Number(form.minAmount || 0),
        maxAmount: Number(form.maxAmount || 0),
        supportedAssets: form.supportedAssets.trim() || 'USDT',
        supportedNetworks: form.supportedNetworks.trim() || 'BEP-20',
        yieldCreditPolicy: form.yieldCreditPolicy,
        minProfitWithdrawal:
          form.minProfitWithdrawal !== '' ? Number(form.minProfitWithdrawal) : 20,
        termsText: form.termsText.trim() || undefined,
        isActive: form.isActive,
        isPaused: form.isPaused,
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
      setFeedback({
        type: 'ok',
        message: `Vault plan ${saved.code} (${saved.name}) saved and audited cleanly.`,
      });
      setEditingCode(null);
      setForm(DEFAULT_FORM);
      void queryClient.invalidateQueries({ queryKey: ['admin-investment-plans'] });
      void queryClient.invalidateQueries({ queryKey: ['investment-plans'] });
    },
    onError: (err) => {
      setFeedback({
        type: 'err',
        message: err instanceof AdminApiError ? err.message : 'Unable to save vault plan.',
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
          ? `Vault ${vars.code} permanently deleted.`
          : `Vault ${vars.code} archived while preserving active investor contracts.`,
      });
      void queryClient.invalidateQueries({ queryKey: ['admin-investment-plans'] });
      void queryClient.invalidateQueries({ queryKey: ['investment-plans'] });
    },
    onError: (err) => {
      setFeedback({
        type: 'err',
        message: err instanceof AdminApiError ? err.message : 'Unable to archive/delete vault.',
      });
    },
  });

  const handleEditPlan = (p: VaultPlanRow) => {
    setEditingCode(p.code);
    setForm({
      code: p.code,
      name: p.name,
      description: p.description || '',
      interestModel: p.interestModel || 'PERCENTAGE',
      interestRate: String(Number(p.interestRate ?? 0)),
      indicativeMinRate:
        p.indicativeMinRate !== null && p.indicativeMinRate !== undefined
          ? String(Number(p.indicativeMinRate))
          : '',
      indicativeMaxRate:
        p.indicativeMaxRate !== null && p.indicativeMaxRate !== undefined
          ? String(Number(p.indicativeMaxRate))
          : '',
      maxCumulativeYieldRate:
        p.maxCumulativeYieldRate !== null && p.maxCumulativeYieldRate !== undefined
          ? String(Number(p.maxCumulativeYieldRate))
          : '',
      calculationFrequency: p.calculationFrequency || 'ADMIN_MANUAL',
      durationDays: String(p.durationDays || 30),
      minAmount: String(Number(p.minAmount || 0)),
      maxAmount: String(Number(p.maxAmount || 0)),
      supportedAssets: p.supportedAssets || 'USDT',
      supportedNetworks: p.supportedNetworks || 'BEP-20',
      yieldCreditPolicy: p.yieldCreditPolicy || 'MANUAL_ADMIN',
      minProfitWithdrawal:
        p.minProfitWithdrawal !== null && p.minProfitWithdrawal !== undefined
          ? String(Number(p.minProfitWithdrawal))
          : '20',
      termsText: p.termsText || '',
      isActive: p.isActive,
      isPaused: p.isPaused,
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold">Investment Vault Management</h1>
          <p className="mt-0.5 text-xs sm:text-sm opacity-70">
            Configure lock durations, min/max allocation bounds, indicative yield bands, and
            cumulative yield safety caps.
          </p>
        </div>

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
          className={`mb-5 rounded-xl border p-3.5 text-xs flex items-center gap-2 ${
            feedback.type === 'ok'
              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
              : 'border-rose-500/40 bg-rose-500/10 text-rose-300'
          }`}
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{feedback.message}</span>
        </div>
      ) : null}

      <div className={styles.grid}>
        {/* Left: Create / Edit Vault Plan Form */}
        <section className={styles.panel}>
          <div className="mb-4 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {editingCode ? (
                <Edit3 className="h-5 w-5 text-amber-400" />
              ) : (
                <Plus className="h-5 w-5 text-amber-400" />
              )}
              <h2 className="text-lg font-bold">
                {editingCode ? `Edit Vault: ${editingCode}` : 'Create New Vault Plan'}
              </h2>
            </div>
            {editingCode ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setEditingCode(null);
                  setForm(DEFAULT_FORM);
                }}
              >
                New Plan
              </Button>
            ) : null}
          </div>

          <form
            className={styles.fieldGrid}
            onSubmit={(e) => {
              e.preventDefault();
              savePlanMutation.mutate();
            }}
          >
            <div className={styles.fieldGridTwo}>
              <div>
                <label className={styles.label}>Vault Code (Unique Slug) *</label>
                <input
                  type="text"
                  required
                  disabled={Boolean(editingCode)}
                  value={form.code}
                  onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
                  placeholder="NAVRIX-PRIME-90D"
                  className={`${styles.input} font-mono`}
                />
              </div>
              <div>
                <label className={styles.label}>Vault Display Name *</label>
                <input
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="Prime Institutional Vault (90 Days)"
                  className={styles.input}
                />
              </div>
            </div>

            <div>
              <label className={styles.label}>Description / Summary</label>
              <input
                type="text"
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                placeholder="Long-term USDT allocation vault with separated profit payouts"
                className={styles.input}
              />
            </div>

            <div className={styles.fieldGridTwo}>
              <div>
                <label className={styles.label}>Lock Duration (Days) *</label>
                <input
                  type="number"
                  min="1"
                  required
                  value={form.durationDays}
                  onChange={(e) => setForm({ ...form, durationDays: e.target.value })}
                  className={`${styles.input} font-mono`}
                />
              </div>
              <div>
                <label className={styles.label}>Yield Credit Policy</label>
                <select
                  value={form.yieldCreditPolicy}
                  onChange={(e) => setForm({ ...form, yieldCreditPolicy: e.target.value })}
                  className={styles.input}
                >
                  <option value="MANUAL_ADMIN">MANUAL_ADMIN (Admin Controlled)</option>
                  <option value="HYBRID_REVIEW">HYBRID_REVIEW (Admin Review Required)</option>
                </select>
              </div>
            </div>

            <div className={styles.fieldGridTwo}>
              <div>
                <label className={styles.label}>Min Deposit (USDT) *</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  required
                  value={form.minAmount}
                  onChange={(e) => setForm({ ...form, minAmount: e.target.value })}
                  className={`${styles.input} font-mono`}
                />
              </div>
              <div>
                <label className={styles.label}>Max Deposit (USDT) *</label>
                <input
                  type="number"
                  min="1"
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
                <label className={styles.label}>Indicative Min Rate (%)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={form.indicativeMinRate}
                  onChange={(e) => setForm({ ...form, indicativeMinRate: e.target.value })}
                  placeholder="2.00"
                  className={`${styles.input} font-mono`}
                />
              </div>
              <div>
                <label className={styles.label}>Indicative Max Rate (%)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={form.indicativeMaxRate}
                  onChange={(e) => setForm({ ...form, indicativeMaxRate: e.target.value })}
                  placeholder="6.00"
                  className={`${styles.input} font-mono`}
                />
              </div>
            </div>

            <div className={styles.fieldGridTwo}>
              <div>
                <label className={styles.label}>Cumulative Yield Cap (% Max)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={form.maxCumulativeYieldRate}
                  onChange={(e) => setForm({ ...form, maxCumulativeYieldRate: e.target.value })}
                  placeholder="25.00"
                  className={`${styles.input} font-mono`}
                />
              </div>
              <div>
                <label className={styles.label}>Min Profit Withdrawal (USDT)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={form.minProfitWithdrawal}
                  onChange={(e) => setForm({ ...form, minProfitWithdrawal: e.target.value })}
                  className={`${styles.input} font-mono`}
                />
              </div>
            </div>

            <div className={styles.fieldGridTwo}>
              <div>
                <label className={styles.label}>Supported Assets</label>
                <input
                  type="text"
                  value={form.supportedAssets}
                  onChange={(e) => setForm({ ...form, supportedAssets: e.target.value })}
                  className={styles.input}
                />
              </div>
              <div>
                <label className={styles.label}>Supported Networks</label>
                <input
                  type="text"
                  value={form.supportedNetworks}
                  onChange={(e) => setForm({ ...form, supportedNetworks: e.target.value })}
                  className={styles.input}
                />
              </div>
            </div>

            <div>
              <label className={styles.label}>Contract Lock Terms Text</label>
              <textarea
                rows={3}
                value={form.termsText}
                onChange={(e) => setForm({ ...form, termsText: e.target.value })}
                className={styles.input}
              />
            </div>

            <div className="flex flex-wrap items-center gap-4 text-xs">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.isActive}
                  onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
                />
                <span>Visible &amp; Active</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.isPaused}
                  onChange={(e) => setForm({ ...form, isPaused: e.target.checked })}
                />
                <span>Paused for New Allocations</span>
              </label>
            </div>

            <Button type="submit" variant="gold" isLoading={savePlanMutation.isPending}>
              <ShieldCheck className="h-4 w-4" />
              {editingCode ? 'Update Vault Plan' : 'Create Vault Plan'}
            </Button>
          </form>
        </section>

        {/* Right: Configured Vaults & Live Telemetry */}
        <section className={styles.panel}>
          <div className="mb-4 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Layers className="h-5 w-5 text-amber-400" />
              <h2 className="text-lg font-bold">Configured Vault Plans ({plans.length})</h2>
            </div>
          </div>

          {isLoading ? (
            <div className="py-12 text-center text-xs opacity-65">Loading vault plans...</div>
          ) : plans.length === 0 ? (
            <EmptyState
              title="No Vault Plans Found"
              description="Create your first vault plan on the left to accept USDT allocations."
            />
          ) : (
            <div className="space-y-3">
              {plans.map((p) => (
                <div key={p.code} className={styles.planCard}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-mono text-xs font-bold text-amber-400">{p.code}</span>
                      <div className="text-sm font-bold">{p.name}</div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {p.isArchived ? (
                        <span className="rounded-full bg-slate-700/60 px-2 py-0.5 text-[10px] font-bold text-slate-300">
                          ARCHIVED
                        </span>
                      ) : p.isPaused ? (
                        <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                          PAUSED
                        </span>
                      ) : p.isActive ? (
                        <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                          ACTIVE
                        </span>
                      ) : (
                        <span className="rounded-full bg-rose-500/20 px-2 py-0.5 text-[10px] font-bold text-rose-300">
                          INACTIVE
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="mt-2 grid grid-cols-2 sm:grid-cols-4 gap-2 rounded-lg bg-slate-950/40 p-2.5 text-[11px]">
                    <div>
                      <div className="opacity-60">Duration</div>
                      <div className="font-mono font-bold">{p.durationDays} Days</div>
                    </div>
                    <div>
                      <div className="opacity-60">Bounds</div>
                      <div className="font-mono font-bold">
                        {formatUsdt(p.minAmount, 0)}–{formatUsdt(p.maxAmount, 0)}
                      </div>
                    </div>
                    <div>
                      <div className="opacity-60">Active Locks</div>
                      <div className="font-mono font-bold text-amber-300">
                        {p.stats?.activeCount ?? 0} ({formatUsdt(p.stats?.activePrincipal ?? 0, 0)}{' '}
                        USDT)
                      </div>
                    </div>
                    <div>
                      <div className="opacity-60">Yield Cap</div>
                      <div className="font-mono font-bold text-emerald-400">
                        {p.maxCumulativeYieldRate
                          ? `${Number(p.maxCumulativeYieldRate).toFixed(1)}% Max`
                          : 'Manual'}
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
                          toggleStatusMutation.mutate({ code: p.code, isPaused: !p.isPaused })
                        }
                      >
                        {p.isPaused ? (
                          <>
                            <PlayCircle className="h-3.5 w-3.5 text-emerald-400" />
                            Resume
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
                      onClick={() =>
                        archiveMutation.mutate({
                          code: p.code,
                          hard: (p.stats?.totalCount ?? 0) === 0,
                        })
                      }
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
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
