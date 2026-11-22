import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useUiStore } from '../store/ui-store';
import { useAdminStore } from '../admin/store/admin-store';
import styles from './TableControls.module.css';

const API_BASE = '/api/v1';

export function useDebouncedValue<T>(value: T, delayMs = 300): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}

export function buildQueryString(
  params: Record<string, string | number | boolean | null | undefined>,
): string {
  const sp = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && String(v).trim() !== '') {
      sp.set(k, String(v));
    }
  });
  const qs = sp.toString();
  return qs ? `?${qs}` : '';
}

function resolveBearerToken(mode: 'portal' | 'admin'): string | null {
  if (mode === 'admin') {
    const adminToken = useAdminStore.getState().accessToken;
    if (adminToken) return adminToken;
    if (typeof window !== 'undefined') {
      try {
        const stored = window.sessionStorage.getItem('navrix_admin_token');
        if (stored) return stored;
      } catch {
        // ignore storage errors
      }
    }
    return useUiStore.getState().accessToken || null;
  }
  return useUiStore.getState().accessToken || null;
}

async function refreshSessionToken(mode: 'portal' | 'admin'): Promise<string | null> {
  try {
    const res = await fetch(`${API_BASE}/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    if (!res.ok) return null;
    const json = await res.json();
    if (json?.success && json?.data?.accessToken) {
      if (mode === 'admin') {
        useAdminStore.getState().setAdminSession(json.data.accessToken, json.data.user);
      } else {
        useUiStore.getState().setSession(json.data.accessToken, json.data.user);
      }
      return json.data.accessToken;
    }
    return null;
  } catch {
    return null;
  }
}

export async function downloadAuthenticatedPdf(options: {
  endpoint: string;
  queryParams?: Record<string, string | number | boolean | null | undefined>;
  scope: 'page' | 'all';
  mode?: 'portal' | 'admin';
  filenameBase?: string;
}): Promise<void> {
  const mode = options.mode || 'portal';
  const query = buildQueryString({
    ...(options.queryParams || {}),
    export: 'pdf',
    scope: options.scope,
    paginated: '1',
  });
  const cleanEndpoint = options.endpoint.startsWith('/')
    ? options.endpoint
    : `/${options.endpoint}`;
  const url = `${API_BASE}${cleanEndpoint}${query}`;

  let token = resolveBearerToken(mode);
  const executeFetch = async (authToken: string | null) => {
    const headers = new Headers();
    if (authToken) headers.set('Authorization', `Bearer ${authToken}`);
    return fetch(url, {
      method: 'GET',
      credentials: 'include',
      headers,
    });
  };

  let res = await executeFetch(token);
  if (res.status === 401) {
    token = await refreshSessionToken(mode);
    if (token) {
      res = await executeFetch(token);
    }
  }

  if (!res.ok) {
    let errMsg = `PDF export failed (HTTP ${res.status})`;
    try {
      const json = await res.json();
      if (json?.error?.message) errMsg = json.error.message;
    } catch {
      // ignore parse error
    }
    throw new Error(errMsg);
  }

  const blob = await res.blob();
  const disposition = res.headers.get('content-disposition') || '';
  const match = disposition.match(/filename="?([^"]+)"?/i);
  const fallbackName = `${options.filenameBase || 'navrix-report'}-${new Date().toISOString().slice(0, 10)}.pdf`;
  const filename = match?.[1] || fallbackName;

  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
}

export interface PdfExportButtonProps {
  endpoint: string;
  queryParams?: Record<string, string | number | boolean | null | undefined>;
  mode?: 'portal' | 'admin';
  filenameBase?: string;
  label?: string;
  disabled?: boolean;
}

export function PdfExportButton({
  endpoint,
  queryParams,
  mode = 'portal',
  filenameBase,
  label = 'Download PDF',
  disabled = false,
}: PdfExportButtonProps) {
  const [open, setOpen] = useState(false);
  const [downloading, setDownloading] = useState<'page' | 'all' | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open]);

  const handleDownload = async (scope: 'page' | 'all') => {
    setOpen(false);
    setErrorMsg('');
    setDownloading(scope);
    try {
      await downloadAuthenticatedPdf({
        endpoint,
        queryParams,
        scope,
        mode,
        filenameBase,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'PDF download failed.');
    } finally {
      setDownloading(null);
    }
  };

  return (
    <div ref={wrapRef} className={styles.pdfWrap}>
      <button
        type="button"
        disabled={disabled || Boolean(downloading)}
        onClick={() => setOpen((prev) => !prev)}
        className={styles.pdfBtn}
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <span aria-hidden="true">📄</span>
        <span>{downloading ? 'Generating PDF...' : label}</span>
        <span aria-hidden="true" style={{ fontSize: 10 }}>
          ▾
        </span>
      </button>

      {open ? (
        <div className={styles.pdfMenu} role="menu">
          <button
            type="button"
            role="menuitem"
            className={styles.pdfMenuItem}
            onClick={() => void handleDownload('page')}
          >
            <span className={styles.pdfMenuTitle}>Export Current Page</span>
            <span className={styles.pdfMenuSub}>Downloads visible table page as A4 PDF</span>
          </button>
          <button
            type="button"
            role="menuitem"
            className={styles.pdfMenuItem}
            onClick={() => void handleDownload('all')}
          >
            <span className={styles.pdfMenuTitle}>Export All Filtered Records</span>
            <span className={styles.pdfMenuSub}>Includes every matched row (up to 2,000)</span>
          </button>
        </div>
      ) : null}

      {errorMsg ? (
        <div className={styles.pdfError} role="alert">
          {errorMsg}
        </div>
      ) : null}
    </div>
  );
}

export interface TableToolbarProps {
  searchValue: string;
  onSearchChange: (val: string) => void;
  searchPlaceholder?: string;
  statusValue?: string;
  onStatusChange?: (val: string) => void;
  statusOptions?: Array<{ value: string; label: string }>;
  sortValue?: string;
  onSortChange?: (val: string) => void;
  sortOptions?: Array<{ value: string; label: string }>;
  extraFilters?: React.ReactNode;
  pdfConfig?: PdfExportButtonProps;
  onReset?: () => void;
}

export function TableToolbar({
  searchValue,
  onSearchChange,
  searchPlaceholder = 'Search ID, hash, email, or keyword...',
  statusValue,
  onStatusChange,
  statusOptions,
  sortValue,
  onSortChange,
  sortOptions,
  extraFilters,
  pdfConfig,
  onReset,
}: TableToolbarProps) {
  return (
    <div className={styles.toolbar}>
      <div className={styles.toolbarLeft}>
        <div className={styles.searchWrap}>
          <span className={styles.searchIcon} aria-hidden="true">
            🔍
          </span>
          <input
            type="text"
            value={searchValue}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
            className={styles.searchInput}
          />
          {searchValue ? (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              className={styles.clearBtn}
              aria-label="Clear search"
            >
              ✕
            </button>
          ) : null}
        </div>

        {statusOptions && onStatusChange ? (
          <select
            value={statusValue ?? ''}
            onChange={(e) => onStatusChange(e.target.value)}
            className={styles.select}
            aria-label="Filter by status"
          >
            {statusOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        ) : null}

        {sortOptions && onSortChange ? (
          <select
            value={sortValue ?? sortOptions[0]?.value ?? ''}
            onChange={(e) => onSortChange(e.target.value)}
            className={styles.select}
            aria-label="Sort order"
          >
            {sortOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        ) : null}

        {extraFilters}

        {onReset ? (
          <button type="button" onClick={onReset} className={styles.resetBtn}>
            Reset
          </button>
        ) : null}
      </div>

      {pdfConfig ? (
        <div className={styles.toolbarRight}>
          <PdfExportButton {...pdfConfig} />
        </div>
      ) : null}
    </div>
  );
}

export interface PaginationBarProps {
  page: number;
  totalPages: number;
  totalRecords: number;
  limit: number;
  onPageChange: (nextPage: number) => void;
  onLimitChange?: (nextLimit: number) => void;
  loading?: boolean;
  itemLabel?: string;
  pageSizeOptions?: number[];
}

export function PaginationBar({
  page,
  totalPages,
  totalRecords,
  limit,
  onPageChange,
  onLimitChange,
  loading = false,
  itemLabel = 'records',
  pageSizeOptions = [10, 25, 50, 100],
}: PaginationBarProps) {
  const safeTotalPages = Math.max(1, totalPages || 1);
  const safePage = Math.min(Math.max(1, page || 1), safeTotalPages);
  const startIdx = totalRecords === 0 ? 0 : (safePage - 1) * limit + 1;
  const endIdx = totalRecords === 0 ? 0 : Math.min(totalRecords, safePage * limit);

  const pageTokens = useMemo(() => {
    const tokens: Array<number | 'ellipsis-left' | 'ellipsis-right'> = [];
    if (safeTotalPages <= 7) {
      for (let i = 1; i <= safeTotalPages; i += 1) tokens.push(i);
      return tokens;
    }

    tokens.push(1);
    const windowStart = Math.max(2, safePage - 1);
    const windowEnd = Math.min(safeTotalPages - 1, safePage + 1);

    if (windowStart > 2) tokens.push('ellipsis-left');
    for (let i = windowStart; i <= windowEnd; i += 1) tokens.push(i);
    if (windowEnd < safeTotalPages - 1) tokens.push('ellipsis-right');
    tokens.push(safeTotalPages);
    return tokens;
  }, [safePage, safeTotalPages]);

  return (
    <nav className={styles.paginationWrap} aria-label="Table pagination">
      <div className={styles.paginationInfo}>
        <span>
          Showing <strong>{startIdx}</strong>–<strong>{endIdx}</strong> of{' '}
          <strong>{totalRecords.toLocaleString()}</strong> {itemLabel}
        </span>
        <span>
          · Page <strong>{safePage}</strong> of <strong>{safeTotalPages}</strong>
        </span>

        {onLimitChange ? (
          <label className={styles.pageSizeWrap}>
            <span>Rows:</span>
            <select
              value={limit}
              disabled={loading}
              onChange={(e) => onLimitChange(Number(e.target.value))}
              className={styles.pageSizeSelect}
              aria-label="Rows per page"
            >
              {pageSizeOptions.map((sz) => (
                <option key={sz} value={sz}>
                  {sz}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </div>

      <div className={styles.pageControls}>
        <button
          type="button"
          className={styles.pageBtn}
          disabled={loading || safePage <= 1}
          onClick={() => onPageChange(1)}
          aria-label="First page"
          title="First page"
        >
          «
        </button>
        <button
          type="button"
          className={styles.pageBtn}
          disabled={loading || safePage <= 1}
          onClick={() => onPageChange(safePage - 1)}
        >
          Prev
        </button>

        {pageTokens.map((tok) =>
          typeof tok === 'number' ? (
            <button
              key={tok}
              type="button"
              disabled={loading}
              onClick={() => onPageChange(tok)}
              aria-current={tok === safePage ? 'page' : undefined}
              className={`${styles.pageBtn} ${tok === safePage ? styles.pageBtnActive : ''}`}
            >
              {tok}
            </button>
          ) : (
            <span key={tok} className={styles.ellipsis} aria-hidden="true">
              …
            </span>
          ),
        )}

        <button
          type="button"
          className={styles.pageBtn}
          disabled={loading || safePage >= safeTotalPages}
          onClick={() => onPageChange(safePage + 1)}
        >
          Next
        </button>
        <button
          type="button"
          className={styles.pageBtn}
          disabled={loading || safePage >= safeTotalPages}
          onClick={() => onPageChange(safeTotalPages)}
          aria-label="Last page"
          title="Last page"
        >
          »
        </button>
      </div>
    </nav>
  );
}
