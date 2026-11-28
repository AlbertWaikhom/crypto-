export enum UserRole {
  USER = 'USER',
  ADMIN = 'ADMIN',
  SUPER_ADMIN = 'SUPER_ADMIN',
  MASTER_ADMIN = 'MASTER_ADMIN',
}

export const ROLE_RANK: Record<UserRole, number> = {
  [UserRole.USER]: 1,
  [UserRole.ADMIN]: 2,
  [UserRole.SUPER_ADMIN]: 3,
  [UserRole.MASTER_ADMIN]: 4,
};

export function isAdminRole(role?: string | null): boolean {
  return role === UserRole.ADMIN || role === UserRole.SUPER_ADMIN || role === UserRole.MASTER_ADMIN;
}

export function isMasterAdminRole(role?: string | null): boolean {
  return role === UserRole.MASTER_ADMIN || role === UserRole.SUPER_ADMIN;
}

export enum UserStatus {
  ACTIVE = 'ACTIVE',
  SUSPENDED = 'SUSPENDED',
  PENDING_VERIFICATION = 'PENDING_VERIFICATION',
  PENDING_DELETION = 'PENDING_DELETION',
  AWAITING_SETTLEMENT = 'AWAITING_SETTLEMENT',
  ADMIN_TERMINATED = 'ADMIN_TERMINATED',
  DELETION_PROCESSING = 'DELETION_PROCESSING',
  DELETED = 'DELETED',
}

export enum AccountDeletionStatus {
  PENDING_DELETION = 'PENDING_DELETION',
  RESTORED = 'RESTORED',
  AWAITING_SETTLEMENT = 'AWAITING_SETTLEMENT',
  PROCESSING = 'PROCESSING',
  PERMANENTLY_CLOSED = 'PERMANENTLY_CLOSED',
  FAILED = 'FAILED',
}

export enum TerminationReasonCategory {
  SUSPECTED_FRAUD_OR_CRIMINAL_ACTIVITY = 'SUSPECTED_FRAUD_OR_CRIMINAL_ACTIVITY',
  MISLEADING_OR_FRAUDULENT_CONDUCT = 'MISLEADING_OR_FRAUDULENT_CONDUCT',
  VIOLENCE_THREATS_OR_HARASSMENT = 'VIOLENCE_THREATS_OR_HARASSMENT',
  TERMS_AND_CONDITIONS_VIOLATION = 'TERMS_AND_CONDITIONS_VIOLATION',
  SUSPICIOUS_FINANCIAL_ACTIVITY = 'SUSPICIOUS_FINANCIAL_ACTIVITY',
  ACCOUNT_ABUSE_OR_MISUSE = 'ACCOUNT_ABUSE_OR_MISUSE',
  OTHER = 'OTHER',
}

export const TERMINATION_REASON_LABELS: Record<TerminationReasonCategory, string> = {
  [TerminationReasonCategory.SUSPECTED_FRAUD_OR_CRIMINAL_ACTIVITY]:
    'Suspected Fraud or Criminal Activity',
  [TerminationReasonCategory.MISLEADING_OR_FRAUDULENT_CONDUCT]: 'Misleading or Fraudulent Conduct',
  [TerminationReasonCategory.VIOLENCE_THREATS_OR_HARASSMENT]: 'Violence, Threats, or Harassment',
  [TerminationReasonCategory.TERMS_AND_CONDITIONS_VIOLATION]:
    'Violation of Platform Terms & Conditions',
  [TerminationReasonCategory.SUSPICIOUS_FINANCIAL_ACTIVITY]: 'Suspicious Financial Activity',
  [TerminationReasonCategory.ACCOUNT_ABUSE_OR_MISUSE]: 'Account Abuse or Misuse',
  [TerminationReasonCategory.OTHER]: 'Other — Specify Reason',
};

export enum BlockchainMode {
  MOCK = 'MOCK',
  TESTNET = 'TESTNET',
  MAINNET = 'MAINNET',
}

export enum BlockchainNetwork {
  BNB_SMART_CHAIN = 'BNB_SMART_CHAIN',
}

export enum DepositStatus {
  PENDING_PAYMENT = 'PENDING_PAYMENT',
  PAYMENT_SUBMITTED = 'PAYMENT_SUBMITTED',
  BLOCKCHAIN_DETECTED = 'BLOCKCHAIN_DETECTED',
  UNDER_REVIEW = 'UNDER_REVIEW',
  APPROVED = 'APPROVED',
  REJECTED = 'REJECTED',
  FAILED_VERIFICATION = 'FAILED_VERIFICATION',
  EXPIRED = 'EXPIRED',
  CANCELLED = 'CANCELLED',
}

/**
 * Authoritative Deposit State Transition Machine.
 * Arbitrary status transitions are strictly forbidden.
 */
export const DEPOSIT_STATE_TRANSITIONS: Record<DepositStatus, DepositStatus[]> = {
  [DepositStatus.PENDING_PAYMENT]: [
    DepositStatus.PAYMENT_SUBMITTED,
    DepositStatus.FAILED_VERIFICATION,
    DepositStatus.EXPIRED,
    DepositStatus.CANCELLED,
  ],
  [DepositStatus.PAYMENT_SUBMITTED]: [
    DepositStatus.BLOCKCHAIN_DETECTED,
    DepositStatus.UNDER_REVIEW,
    DepositStatus.FAILED_VERIFICATION,
    DepositStatus.REJECTED,
  ],
  [DepositStatus.BLOCKCHAIN_DETECTED]: [
    DepositStatus.UNDER_REVIEW,
    DepositStatus.APPROVED,
    DepositStatus.REJECTED,
  ],
  [DepositStatus.UNDER_REVIEW]: [
    DepositStatus.BLOCKCHAIN_DETECTED,
    DepositStatus.APPROVED,
    DepositStatus.FAILED_VERIFICATION,
    DepositStatus.REJECTED,
  ],
  [DepositStatus.FAILED_VERIFICATION]: [
    DepositStatus.PAYMENT_SUBMITTED,
    DepositStatus.UNDER_REVIEW,
    DepositStatus.BLOCKCHAIN_DETECTED,
    DepositStatus.APPROVED,
    DepositStatus.REJECTED,
  ],
  [DepositStatus.APPROVED]: [],
  [DepositStatus.REJECTED]: [],
  [DepositStatus.EXPIRED]: [],
  [DepositStatus.CANCELLED]: [],
};

export function canTransitionDepositStatus(from: DepositStatus, to: DepositStatus): boolean {
  return DEPOSIT_STATE_TRANSITIONS[from]?.includes(to) ?? false;
}

export enum LedgerTransactionType {
  DEPOSIT = 'DEPOSIT',
  INTEREST = 'INTEREST',
  WITHDRAWAL = 'WITHDRAWAL',
  WITHDRAWAL_REVERSAL = 'WITHDRAWAL_REVERSAL',
  ADJUSTMENT = 'ADJUSTMENT',
  FEE = 'FEE',
  REFUND = 'REFUND',
  COMMISSION = 'COMMISSION',
  VAULT_ALLOCATION = 'VAULT_ALLOCATION',
  PRINCIPAL_RELEASE = 'PRINCIPAL_RELEASE',
}

export enum InvestmentStatus {
  PENDING = 'PENDING',
  ACTIVE = 'ACTIVE',
  MATURED = 'MATURED',
  COMPLETED = 'COMPLETED',
  PAUSED = 'PAUSED',
  CANCELLED = 'CANCELLED',
}

export enum InterestCalculationModel {
  FIXED_AMOUNT = 'FIXED_AMOUNT',
  PERCENTAGE = 'PERCENTAGE',
  DAILY = 'DAILY',
  WEEKLY = 'WEEKLY',
  MONTHLY = 'MONTHLY',
  MATURITY = 'MATURITY',
}

export enum WithdrawalStatus {
  PENDING_REVIEW = 'PENDING_REVIEW',
  APPROVED = 'APPROVED',
  PROCESSING = 'PROCESSING',
  COMPLETED = 'COMPLETED',
  REJECTED = 'REJECTED',
  FAILED = 'FAILED',
}

export const WITHDRAWAL_STATE_TRANSITIONS: Record<WithdrawalStatus, WithdrawalStatus[]> = {
  [WithdrawalStatus.PENDING_REVIEW]: [WithdrawalStatus.APPROVED, WithdrawalStatus.REJECTED],
  [WithdrawalStatus.APPROVED]: [
    WithdrawalStatus.PROCESSING,
    WithdrawalStatus.COMPLETED,
    WithdrawalStatus.REJECTED,
    WithdrawalStatus.FAILED,
  ],
  [WithdrawalStatus.PROCESSING]: [WithdrawalStatus.COMPLETED, WithdrawalStatus.FAILED],
  [WithdrawalStatus.COMPLETED]: [],
  [WithdrawalStatus.REJECTED]: [],
  [WithdrawalStatus.FAILED]: [],
};

export function canTransitionWithdrawalStatus(
  from: WithdrawalStatus,
  to: WithdrawalStatus,
): boolean {
  return WITHDRAWAL_STATE_TRANSITIONS[from]?.includes(to) ?? false;
}

export enum AuditAction {
  ADMIN_LOGIN = 'ADMIN_LOGIN',
  MASTER_ADMIN_ACTION = 'MASTER_ADMIN_ACTION',
  USER_SUSPENDED = 'USER_SUSPENDED',
  USER_ACTIVATED = 'USER_ACTIVATED',
  USER_ROLE_CHANGED = 'USER_ROLE_CHANGED',
  USER_PASSWORD_CHANGED = 'USER_PASSWORD_CHANGED',
  DEPOSIT_VERIFIED = 'DEPOSIT_VERIFIED',
  DEPOSIT_APPROVED = 'DEPOSIT_APPROVED',
  DEPOSIT_REJECTED = 'DEPOSIT_REJECTED',
  INTEREST_CREATED = 'INTEREST_CREATED',
  INTEREST_APPROVED = 'INTEREST_APPROVED',
  YIELD_ALLOCATED = 'YIELD_ALLOCATED',
  YIELD_ADJUSTMENT = 'YIELD_ADJUSTMENT',
  YIELD_SCHEDULER_RUN = 'YIELD_SCHEDULER_RUN',
  INVESTMENT_PLAN_UPDATED = 'INVESTMENT_PLAN_UPDATED',
  INVESTMENT_PLAN_ARCHIVED = 'INVESTMENT_PLAN_ARCHIVED',
  INVESTMENT_ACTIVATED = 'INVESTMENT_ACTIVATED',
  INVESTMENT_MATURED = 'INVESTMENT_MATURED',
  INVESTMENT_MATURITY_SETTLED = 'INVESTMENT_MATURITY_SETTLED',
  PRINCIPAL_RELEASED = 'PRINCIPAL_RELEASED',
  INVESTMENT_CANCELLED = 'INVESTMENT_CANCELLED',
  WITHDRAWAL_APPROVED = 'WITHDRAWAL_APPROVED',
  WITHDRAWAL_PROCESSING = 'WITHDRAWAL_PROCESSING',
  WITHDRAWAL_REJECTED = 'WITHDRAWAL_REJECTED',
  WITHDRAWAL_FAILED = 'WITHDRAWAL_FAILED',
  WITHDRAWAL_COMPLETED = 'WITHDRAWAL_COMPLETED',
  BALANCE_ADJUSTMENT = 'BALANCE_ADJUSTMENT',
  SYSTEM_SETTING_CHANGED = 'SYSTEM_SETTING_CHANGED',
  EMERGENCY_PAUSE_TOGGLED = 'EMERGENCY_PAUSE_TOGGLED',
  REFERRAL_COMMISSION_DISTRIBUTED = 'REFERRAL_COMMISSION_DISTRIBUTED',
  PAYOUT_WALLET_UPDATED = 'PAYOUT_WALLET_UPDATED',
  PASSWORD_CHANGED = 'PASSWORD_CHANGED',
  ACCOUNT_DELETION_REQUESTED = 'ACCOUNT_DELETION_REQUESTED',
  ACCOUNT_RESTORED = 'ACCOUNT_RESTORED',
  ACCOUNT_DELETION_EXPIRED = 'ACCOUNT_DELETION_EXPIRED',
  ACCOUNT_DELETION_AWAITING_SETTLEMENT = 'ACCOUNT_DELETION_AWAITING_SETTLEMENT',
  ACCOUNT_PERMANENTLY_CLOSED = 'ACCOUNT_PERMANENTLY_CLOSED',
  ADMIN_ACCOUNT_TERMINATED = 'ADMIN_ACCOUNT_TERMINATED',
  ACCOUNT_DELETION_JOB_FAILED = 'ACCOUNT_DELETION_JOB_FAILED',
}

export enum NotificationEventType {
  DEPOSIT_SUBMITTED = 'DEPOSIT_SUBMITTED',
  BLOCKCHAIN_TX_DETECTED = 'BLOCKCHAIN_TX_DETECTED',
  DEPOSIT_APPROVED = 'DEPOSIT_APPROVED',
  DEPOSIT_REJECTED = 'DEPOSIT_REJECTED',
  INVESTMENT_ACTIVATED = 'INVESTMENT_ACTIVATED',
  INVESTMENT_MATURED = 'INVESTMENT_MATURED',
  INVESTMENT_MATURITY_SETTLED = 'INVESTMENT_MATURITY_SETTLED',
  PRINCIPAL_RELEASED = 'PRINCIPAL_RELEASED',
  INTEREST_CREDITED = 'INTEREST_CREDITED',
  YIELD_ALLOCATED = 'YIELD_ALLOCATED',
  YIELD_ADJUSTMENT = 'YIELD_ADJUSTMENT',
  WITHDRAWAL_REQUESTED = 'WITHDRAWAL_REQUESTED',
  WITHDRAWAL_APPROVED = 'WITHDRAWAL_APPROVED',
  WITHDRAWAL_PROCESSING = 'WITHDRAWAL_PROCESSING',
  WITHDRAWAL_COMPLETED = 'WITHDRAWAL_COMPLETED',
  WITHDRAWAL_REJECTED = 'WITHDRAWAL_REJECTED',
  WITHDRAWAL_FAILED = 'WITHDRAWAL_FAILED',
  REFERRAL_COMMISSION_RECEIVED = 'REFERRAL_COMMISSION_RECEIVED',
  PAYOUT_WALLET_UPDATED = 'PAYOUT_WALLET_UPDATED',
  PASSWORD_CHANGED = 'PASSWORD_CHANGED',
  ACCOUNT_DELETION_REQUESTED = 'ACCOUNT_DELETION_REQUESTED',
  ACCOUNT_RESTORED = 'ACCOUNT_RESTORED',
  ACCOUNT_AWAITING_SETTLEMENT = 'ACCOUNT_AWAITING_SETTLEMENT',
  ACCOUNT_PERMANENTLY_CLOSED = 'ACCOUNT_PERMANENTLY_CLOSED',
  ADMIN_ACCOUNT_TERMINATED = 'ADMIN_ACCOUNT_TERMINATED',
}

export enum KycStatus {
  NOT_SUBMITTED = 'NOT_SUBMITTED',
  PENDING_REVIEW = 'PENDING_REVIEW',
  VERIFIED = 'VERIFIED',
  REJECTED = 'REJECTED',
}

export interface ApiErrorPayload {
  code: string;
  message: string;
  details?: unknown;
}

export interface ApiErrorResponse {
  success: false;
  error: ApiErrorPayload;
}

export interface ApiSuccessResponse<T> {
  success: true;
  data: T;
  meta?: {
    page?: number;
    limit?: number;
    total?: number;
    requestId?: string;
  };
}

export type ApiResponse<T> = ApiSuccessResponse<T> | ApiErrorResponse;

export interface PublicUserDto {
  uid: string;
  name: string;
  email: string;
  phone: string | null;
  role: UserRole;
  status: UserStatus;
  emailVerified: boolean;
  avatarUrl: string | null;
  twoFactorEnabled: boolean;
  tutorialEnabled?: boolean;
  tutorialCompleted?: boolean;
  tutorialCompletedAt?: string | null;
  createdAt: string;
}

export interface WalletOverviewDto {
  asset: string;
  totalBalance: string;
  totalAccountedAssets?: string;
  availableBalance: string;
  availablePrincipal?: string;
  availableProfit?: string;
  lockedBalance: string;
  lockedProfit?: string;
  investedBalance: string;
  lockedInvestmentCapital?: string;
  pendingDeposits: string;
  pendingWithdrawals: string;
  totalInterestEarned: string;
  totalCreditedProfit?: string;
  withdrawnProfit?: string;
}

export interface BlockchainVerificationSummary {
  isValid: boolean;
  mode: BlockchainMode;
  transactionHash: string;
  network: BlockchainNetwork;
  chainId: number;
  blockNumber: string | null;
  blockTimestamp: string | null;
  fromAddress: string | null;
  toAddress: string | null;
  tokenContract: string | null;
  tokenAmount: string | null;
  confirmationCount: number;
  requiredConfirmations: number;
  failureCode?: string;
  failureReason?: string;
}

export const REFERRAL_TIER_RATES: Record<number, number> = {
  1: 0.08, // Level 1 (Direct Referral): 8%
  2: 0.04, // Level 2: 4%
  3: 0.02, // Level 3: 2%
  4: 0.02, // Level 4: 2%
  5: 0.02, // Level 5: 2%
  6: 0.01, // Level 6: 1%
  7: 0.01, // Level 7: 1%
  8: 0.01, // Level 8: 1%
  9: 0.01, // Level 9: 1%
  10: 0.01, // Level 10: 1%
};

export interface ReferralHierarchyNode {
  userId: string;
  publicUid: string;
  name: string;
  emailMasked: string;
  level: number;
  joinedAt: string;
  status: string;
  totalInvested: string;
  activeInvestmentsCount: number;
  totalCommissionGeneratedForYou: string;
  children?: ReferralHierarchyNode[];
}

export interface ReferralLevelBreakdown {
  level: number;
  ratePercent: number;
  rateLabel: string;
  referralsCount: number;
  totalInvestment: string;
  commissionEarned: string;
}

export interface ReferralCommissionItem {
  id: string;
  commissionUid: string;
  level: number;
  ratePercent: string;
  investmentAmount: string;
  commissionAmount: string;
  asset: string;
  status: string;
  createdAt: string;
  investorUid: string;
  investorName: string;
  investmentUid: string;
}

export interface UserReferralOverview {
  referralCode: string;
  referralLink: string;
  totalReferrals: number;
  activeReferralsCount?: number;
  directReferrals: number;
  networkReferrals: number;
  activeLevelsCount: number;
  totalEarnedUsdt: string;
  pendingEarnedUsdt?: string;
  availableCommissionUsdt?: string;
  totalNetworkVolumeUsdt: string;
  breakdown: ReferralLevelBreakdown[];
  hierarchy: ReferralHierarchyNode[];
  recentCommissions: ReferralCommissionItem[];
}

export interface AdminReferralChainUser {
  userId: string;
  publicUid: string;
  name: string;
  email: string;
  role: string;
  status: string;
  referralCode: string;
  referredByUid: string | null;
  referredByName: string | null;
  directReferralsCount: number;
  totalDownlineCount: number;
  totalInvested: string;
  totalCommissionsEarned: string;
  totalCommissionsGenerated: string;
  createdAt: string;
}

export interface AdminReferralAuditItem {
  id: string;
  commissionUid: string;
  referrerUid: string;
  referrerName: string;
  investorUid: string;
  investorName: string;
  investmentUid: string;
  level: number;
  ratePercent: string;
  investmentAmount: string;
  commissionAmount: string;
  asset: string;
  status: string;
  createdAt: string;
  ledgerUid?: string | null;
}
