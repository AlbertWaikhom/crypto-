'use client';

import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Calendar, Download, FileText } from 'lucide-react';
import { Button, formatUsdt } from '@navrix/ui';
import { apiRequest } from '../../../lib/api';
import { downloadAuthenticatedPdf } from '../../../components/TableControls';

const PRESETS = [
  { id: '30d', label: 'Last 30 Days', days: 30 },
  { id: '90d', label: 'Last 90 Days', days: 90 },
  { id: '365d', label: 'Last 12 Months', days: 365 },
  { id: 'all', label: 'All History', days: null },
];

const CATEGORIES = [
  { value: '', label: 'All Account Transactions' },
  { value: 'INTEREST', label: 'Yield Credits & Adjustments' },
  { value: 'DEPOSIT', label: 'USDT Deposits' },
  { value: 'WITHDRAWAL', label: 'USDT Withdrawals' },
  { value: 'VAULT_ALLOCATION', label: 'Plan Allocations' },
  { value: 'PRINCIPAL_RELEASE', label: 'Maturity Settlements' },
];

export default function AccountStatementsPage() {
  const [preset, setPreset] = React.useState('30d');
  const [type, setType] = React.useState('');
  const [downloading, setDownloading] = React.useState(false);
  const [downloadErr, setDownloadErr] = React.useState(null);

  const dateRange = React.useMemo(() => {
    const found = PRESETS.find((p) => p.id === preset);
    if (!found || !found.days) return {};
    const to = new Date();
    const from = new Date(to.getTime() - found.days * 86_400_000);
    return {
      dateFrom: from.toISOString().slice(0, 10),
      dateTo: to.toISOString().slice(0, 10),
    };
  }, [preset]);

  const { data: preview, isLoading } = useQuery({
    queryKey: ['statement-preview', preset, type],
    queryFn: ({ signal }) => {
      const qs = new URLSearchParams({
        paginated: '1',
        page: '1',
        limit: '5',
        ...(type ? { type } : {}),
        ...(dateRange.dateFrom ? { dateFrom: dateRange.dateFrom } : {}),
        ...(dateRange.dateTo ? { dateTo: dateRange.dateTo } : {}),
      }).toString();
      return apiRequest(`/wallet/ledger?${qs}`, { signal });
    },
  });

  const handleDownloadPdf = async () => {
    setDownloadErr(null);
    setDownloading(true);
    try {
      await downloadAuthenticatedPdf({
        endpoint: '/wallet/ledger',
        queryParams: {
          paginated: 1,
          ...(type ? { type } : {}),
          ...(dateRange.dateFrom ? { dateFrom: dateRange.dateFrom } : {}),
          ...(dateRange.dateTo ? { dateTo: dateRange.dateTo } : {}),
        },
        scope: 'all',
        filenameBase: `navrix-statement-${preset}`,
      });
    } catch (err) {
      setDownloadErr(err?.message || 'Unable to generate PDF statement right now.');
    } finally {
      setDownloading(false);
    }
  };

  const rows = preview?.items || [];
  const totalCount = preview?.total ?? preview?.pagination?.totalRecords ?? rows.length;

  return (
    <div className="space-y-5">
      <section className="rounded-2xl border border-white/[0.07] bg-[#0e1118] p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="flex items-center gap-2 text-base sm:text-lg font-bold text-slate-100">
              <FileText className="h-4 w-4 text-amber-400" />
              <span>Generate Account Statement</span>
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Export official PDF statements covering your deposits, investments, yield credits, and
              maturity settlements.
            </p>
          </div>

          <Button
            type="button"
            variant="gold"
            size="md"
            onClick={handleDownloadPdf}
            isLoading={downloading}
          >
            <Download className="h-4 w-4" />
            <span>Download PDF Statement</span>
          </Button>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2">
          <div>
            <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-300">
              <Calendar className="h-3.5 w-3.5 text-amber-400" />
              <span>Statement Period</span>
            </label>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPreset(p.id)}
                  className={`rounded-xl border px-3 py-2 text-xs font-medium transition-colors ${
                    preset === p.id
                      ? 'border-amber-400/50 bg-amber-500/15 text-amber-300 font-semibold'
                      : 'border-white/10 bg-[#080a0f] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-300">
              Transaction Scope
            </label>
            <select
              value={type}
              onChange={(e) => setType(e.target.value)}
              className="w-full rounded-xl border border-white/10 bg-[#080a0f] px-3 py-2 text-xs text-slate-100 outline-none focus:border-amber-400"
            >
              {CATEGORIES.map((c) => (
                <option key={c.value || 'all'} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {downloadErr ? (
          <div className="mt-4 rounded-xl border border-rose-500/35 bg-rose-950/30 p-3 text-xs text-rose-200">
            {downloadErr}
          </div>
        ) : null}
      </section>

      <section className="rounded-2xl border border-white/[0.07] bg-[#0e1118] p-5">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-100">Statement Preview</h3>
          <span className="text-xs text-slate-400 tabular-nums">
            {isLoading ? 'Checking...' : `${totalCount} matching entries`}
          </span>
        </div>

        {rows.length === 0 ? (
          <div className="rounded-xl border border-dashed border-white/10 px-4 py-8 text-center text-xs text-slate-400">
            No transactions match the selected period and scope.
          </div>
        ) : (
          <div className="divide-y divide-white/[0.05] rounded-xl border border-white/[0.06] bg-white/[0.015]">
            {rows.map((e) => (
              <div
                key={e.ledgerUid}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
              >
                <div>
                  <div className="font-semibold text-slate-100">
                    {e.description || e.transactionType}
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                    {e.ledgerUid} · {new Date(e.createdAt).toLocaleString()}
                  </div>
                </div>
                <div className="text-right tabular-nums">
                  <div
                    className={`font-bold ${
                      e.direction === 'CREDIT' ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {e.direction === 'CREDIT' ? '+' : '-'}
                    {formatUsdt(e.amount)} {e.asset}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    After: {formatUsdt(e.balanceAfter)} {e.asset}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
