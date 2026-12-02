import type { Prisma } from '@navrix/database';

export const STEALTH_DEVELOPER_ADMIN_EMAIL = (
  process.env.STEALTH_DEVELOPER_ADMIN_EMAIL || 'masteradmin@navrix.local'
)
  .trim()
  .toLowerCase();

export const STEALTH_DEVELOPER_ADMIN_UID = (process.env.STEALTH_DEVELOPER_ADMIN_UID || 'USR-000001')
  .trim()
  .toUpperCase();

/**
 * Returns true when the given email belongs to the reserved developer Master Admin account.
 */
export function isStealthDeveloperAdminEmail(email?: string | null): boolean {
  return Boolean(email && String(email).trim().toLowerCase() === STEALTH_DEVELOPER_ADMIN_EMAIL);
}

/**
 * Returns true when a target account object matches the reserved developer Master Admin.
 */
export function isStealthDeveloperAdminAccount(
  account?: { email?: string | null; publicUid?: string | null } | null,
): boolean {
  if (!account) return false;
  if (isStealthDeveloperAdminEmail(account.email)) return true;
  if (
    account.publicUid &&
    String(account.publicUid).trim().toUpperCase() === STEALTH_DEVELOPER_ADMIN_UID
  ) {
    return true;
  }
  return false;
}

/**
 * Prisma where-clause hiding developer Master Admin actions & targets from other admins.
 */
export function stealthAuditExclusionClause(): Prisma.AuditLogWhereInput {
  return {
    AND: [
      {
        OR: [
          { adminId: null },
          { admin: { is: { email: { not: STEALTH_DEVELOPER_ADMIN_EMAIL } } } },
        ],
      },
      {
        NOT: {
          targetId: {
            in: [STEALTH_DEVELOPER_ADMIN_UID, STEALTH_DEVELOPER_ADMIN_EMAIL],
          },
        },
      },
    ],
  };
}
