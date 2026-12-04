export interface WithdrawalUserInfo {
  publicUid: string;
  name: string;
  email: string;
  payoutWalletAddress?: string | null;
  payoutWalletUpdatedAt?: string | null;
}

export interface WithdrawalRow {
  id?: string;
  withdrawalUid: string;
  amount: string;
  feeAmount: string;
  networkFee?: string;
  netAmount: string;
  sourceBucket?: string;
  asset: string;
  network: string;
  destinationAddress: string;
  walletVerified?: boolean;
  status: string;
  transactionHash: string | null;
  rejectionReason: string | null;
  createdAt: string;
  reviewedAt: string | null;
  completedAt: string | null;
  user: WithdrawalUserInfo;
  admin?: { publicUid: string; name: string } | null;
}

export interface PaginatedWithdrawalsResponse {
  items: WithdrawalRow[];
  total: number;
  page: number;
  limit: number;
  pagination: {
    page: number;
    limit: number;
    totalRecords: number;
    totalPages: number;
    hasNextPage?: boolean;
    hasPreviousPage?: boolean;
  };
}

export interface WithdrawalsSummaryResponse {
  pendingCount: number;
  approvedCount: number;
  processingCount: number;
  paidCount: number;
  rejectedCount: number;
  failedCount: number;
  totalCount: number;
  pendingAmountUsdt: string;
  approvedAmountUsdt: string;
  processingAmountUsdt: string;
  paidAmountUsdt: string;
  rejectedAmountUsdt: string;
  failedAmountUsdt: string;
  totalAmountUsdt: string;
  totalNetAmountUsdt: string;
}

export const WITHDRAWAL_STATUS_OPTIONS = [
  { value: '', label: 'All Statuses' },
  { value: 'PENDING_REVIEW', label: 'Pending' },
  { value: 'APPROVED', label: 'Approved' },
  { value: 'PROCESSING', label: 'Processing' },
  { value: 'COMPLETED', label: 'Paid' },
  { value: 'REJECTED', label: 'Rejected' },
  { value: 'FAILED', label: 'Failed' },
];

export const WITHDRAWAL_SORT_OPTIONS = [
  { value: 'createdAt:desc', label: 'Newest First' },
  { value: 'createdAt:asc', label: 'Oldest First' },
  { value: 'netAmount:desc', label: 'Highest Amount' },
  { value: 'netAmount:asc', label: 'Lowest Amount' },
];

export const REJECTION_PRESET_REASONS = [
  'Invalid wallet address',
  'Insufficient eligible balance',
  'Wallet verification failed',
  'Suspicious transaction',
  'Duplicate request',
  'Other',
] as const;

export function getNetworkDisplayLabel(network: string | null | undefined): string {
  const upper = String(network || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  if (
    !upper ||
    upper === 'BNBSMARTCHAIN' ||
    upper === 'BSC' ||
    upper === 'BEP20' ||
    upper === 'BNB'
  ) {
    return 'BNB Smart Chain (BEP-20)';
  }
  if (upper === 'TRC20' || upper === 'TRON') return 'TRON (TRC-20)';
  if (upper === 'ERC20' || upper === 'ETHEREUM' || upper === 'ETH') return 'Ethereum (ERC-20)';
  if (upper === 'POLYGON' || upper === 'MATIC' || upper === 'POL') return 'Polygon (PoS)';
  if (upper === 'BTC' || upper === 'BITCOIN') return 'Bitcoin (BTC)';
  if (upper === 'SOL' || upper === 'SOLANA') return 'Solana (SOL)';
  return network || 'BNB Smart Chain (BEP-20)';
}

export function getSourceDisplayLabel(sourceBucket: string | null | undefined): string {
  const upper = String(sourceBucket || '').toUpperCase();
  if (upper === 'PROFIT') return 'Earnings';
  if (upper === 'PRINCIPAL') return 'Principal';
  return 'Available Balance';
}

export function formatAdminDateTime(iso: string | null | undefined): {
  date: string;
  time: string;
} {
  if (!iso) return { date: '—', time: '' };
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return { date: '—', time: '' };
  return {
    date: parsed.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    }),
    time: parsed.toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
    }),
  };
}
