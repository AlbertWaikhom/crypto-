'use client';

import * as React from 'react';

export * from './reactbits';

export function cn(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(' ');
}

export function formatUsdt(value: string | number | null | undefined, decimals = 2): string {
  const num = Number(value ?? 0);
  if (!Number.isFinite(num)) return '0.00';
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: Math.max(decimals, 4),
  }).format(num);
}

export function shortenHex(value: string | null | undefined, start = 6, end = 4): string {
  if (!value) return '—';
  if (value.length <= start + end + 3) return value;
  return `${value.slice(0, start)}...${value.slice(-end)}`;
}

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'gold' | 'secondary' | 'outline' | 'danger' | 'ghost';
  size?: 'sm' | 'md' | 'lg';
  isLoading?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    { className, variant = 'gold', size = 'md', isLoading = false, disabled, children, ...props },
    ref,
  ) => {
    const base =
      'inline-flex items-center justify-center gap-2 rounded-xl font-semibold transition-all duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70 disabled:opacity-50 disabled:cursor-not-allowed';
    const variants: Record<NonNullable<ButtonProps['variant']>, string> = {
      gold: 'bg-gradient-to-r from-amber-500 via-yellow-500 to-amber-600 text-slate-950 shadow-md shadow-amber-500/20 hover:brightness-110',
      secondary: 'bg-slate-800/90 text-slate-100 border border-slate-700 hover:bg-slate-700/90',
      outline: 'border border-amber-500/40 bg-transparent text-amber-300 hover:bg-amber-500/10',
      danger: 'bg-rose-600/90 text-white border border-rose-500/40 hover:bg-rose-500',
      ghost: 'bg-transparent text-slate-300 hover:bg-slate-800/60 hover:text-white',
    };
    const sizes: Record<NonNullable<ButtonProps['size']>, string> = {
      sm: 'px-3.5 py-2 text-xs min-h-[36px]',
      md: 'px-4 py-2.5 text-sm min-h-[42px]',
      lg: 'px-6 py-3 text-base min-h-[48px]',
    };

    return (
      <button
        ref={ref}
        disabled={disabled || isLoading}
        className={cn(base, variants[variant], sizes[size], className)}
        {...props}
      >
        {isLoading ? (
          <span
            aria-hidden="true"
            className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent"
          />
        ) : null}
        {children}
      </button>
    );
  },
);
Button.displayName = 'Button';

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  glow?: boolean;
}

export function Card({ className, glow = false, children, ...props }: CardProps) {
  return (
    <div
      className={cn(
        'min-w-0 max-w-full rounded-2xl border p-4 sm:p-6 transition-colors',
        glow ? 'border-amber-500/35 shadow-lg shadow-amber-500/10' : 'border-slate-800/80',
        className,
      )}
      style={{
        backgroundColor: 'var(--nv-surface, rgba(15, 23, 42, 0.82))',
        borderColor: glow ? undefined : 'var(--nv-border, rgba(51, 65, 85, 0.65))',
      }}
      {...props}
    >
      {children}
    </div>
  );
}

export interface StatusBadgeProps {
  status: string;
  className?: string;
}

export function StatusBadge({ status, className }: StatusBadgeProps) {
  const normalized = (status || '').toUpperCase();
  let palette = 'bg-slate-500/15 text-slate-300 border-slate-500/30';

  if (
    [
      'APPROVED',
      'COMPLETED',
      'ACTIVE',
      'VERIFIED',
      'CREDITED',
      'DEPOSIT',
      'INTEREST',
      'PRINCIPAL_RELEASE',
      'RESTORED',
      'SETTLED_AND_CLOSED',
    ].includes(normalized)
  ) {
    palette = 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35';
  } else if (['MATURED', 'VAULT_ALLOCATION', 'PROCESSING'].includes(normalized)) {
    palette = 'bg-sky-500/15 text-sky-300 border-sky-500/35';
  } else if (
    [
      'PENDING_PAYMENT',
      'PAYMENT_SUBMITTED',
      'UNDER_REVIEW',
      'BLOCKCHAIN_DETECTED',
      'PENDING_REVIEW',
      'PENDING',
      'CONFIRMING',
      'PENDING_VERIFICATION',
      'PENDING_DELETION',
      'AWAITING_SETTLEMENT',
      'DELETION_PROCESSING',
    ].includes(normalized)
  ) {
    palette = 'bg-amber-500/15 text-amber-300 border-amber-500/35';
  } else if (
    [
      'REJECTED',
      'FAILED',
      'FAILED_VERIFICATION',
      'SUSPENDED',
      'EXPIRED',
      'CANCELLED',
      'ADMIN_TERMINATED',
      'DELETED',
      'PERMANENTLY_CLOSED',
    ].includes(normalized)
  ) {
    palette = 'bg-rose-500/15 text-rose-300 border-rose-500/35';
  }

  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tracking-tight whitespace-nowrap',
        palette,
        className,
      )}
    >
      {normalized.replace(/_/g, ' ')}
    </span>
  );
}

export function WithdrawalStatusBadge({ status, className }: StatusBadgeProps) {
  const normalized = (status || '').toUpperCase();
  let palette = 'bg-slate-500/15 text-slate-300 border-slate-500/30';
  let label = normalized.replace(/_/g, ' ');

  if (normalized === 'COMPLETED' || normalized === 'PAID') {
    palette = 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35';
    label = 'Paid';
  } else if (normalized === 'PROCESSING') {
    palette = 'bg-sky-500/15 text-sky-300 border-sky-500/35';
    label = 'Processing';
  } else if (normalized === 'APPROVED') {
    palette = 'bg-sky-500/15 text-sky-300 border-sky-500/35';
    label = 'Approved';
  } else if (normalized === 'PENDING_REVIEW' || normalized === 'PENDING') {
    palette = 'bg-amber-500/15 text-amber-300 border-amber-500/35';
    label = 'Pending';
  } else if (normalized === 'REJECTED') {
    palette = 'bg-rose-500/15 text-rose-300 border-rose-500/35';
    label = 'Rejected';
  } else if (normalized === 'FAILED') {
    palette = 'bg-rose-500/15 text-rose-300 border-rose-500/35';
    label = 'Failed';
  }

  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tracking-tight whitespace-nowrap',
        palette,
        className,
      )}
    >
      {label}
    </span>
  );
}

export interface EmptyStateProps {
  title: string;
  description: string;
  action?: React.ReactNode;
  compact?: boolean;
}

export function EmptyState({ title, description, action, compact = false }: EmptyStateProps) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-700/70 text-center',
        compact ? 'px-4 py-5' : 'px-5 py-9',
      )}
    >
      <div
        className={cn(
          'flex items-center justify-center rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-400 font-bold shadow-inner',
          compact ? 'mb-2 h-8 w-8 text-xs' : 'mb-3 h-11 w-11',
        )}
      >
        N
      </div>
      <h3 className={cn('font-bold', compact ? 'text-xs sm:text-sm' : 'text-sm sm:text-base')}>
        {title}
      </h3>
      <p
        className={cn(
          'mt-1 max-w-sm opacity-70 leading-relaxed',
          compact ? 'text-[11px] sm:text-xs' : 'text-xs sm:text-sm',
        )}
      >
        {description}
      </p>
      {action ? <div className={compact ? 'mt-2.5' : 'mt-4'}>{action}</div> : null}
    </div>
  );
}

export interface CopyButtonProps {
  value: string;
  label?: string;
  className?: string;
}

export function CopyButton({ value, label = 'Copy', className }: CopyButtonProps) {
  const [copied, setCopied] = React.useState(false);

  const handleCopy = async (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={handleCopy}
      title={copied ? 'Copied!' : label || 'Copy to clipboard'}
      aria-label={copied ? 'Copied!' : label || 'Copy to clipboard'}
      className={cn('inline-flex items-center gap-1.5', className)}
    >
      {copied ? (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={2.25}
          strokeLinecap="round"
          strokeLinejoin="round"
          className="h-3.5 w-3.5 shrink-0 text-emerald-400"
          aria-hidden="true"
        >
          <polyline points="20 6 9 17 4 12" />
        </svg>
      ) : (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          className="h-3.5 w-3.5 shrink-0"
          aria-hidden="true"
        >
          <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
          <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
        </svg>
      )}
      {label ? <span>{copied ? 'Copied!' : label}</span> : null}
    </Button>
  );
}
