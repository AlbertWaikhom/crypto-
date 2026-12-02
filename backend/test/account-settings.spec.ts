import * as fsPromises from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import { afterAll, describe, expect, it } from 'vitest';
import { UserRole as PrismaUserRole } from '@navrix/database';
import { AdminService } from '../src/admin/admin.service';
import { AuditService } from '../src/audit/audit.service';
import {
  STEALTH_DEVELOPER_ADMIN_EMAIL,
  stealthAuditExclusionClause,
} from '../src/common/stealth-admin';
import {
  checkPasswordChangeRateLimit,
  clearPasswordChangeRateLimitForTests,
  deleteLocalAvatarIfOwned,
  detectAvatarMagicBytes,
  normalizePreferencesInput,
  normalizeProfileUpdateInput,
  resolveSafeAvatarReadPath,
  saveUserAvatarBuffer,
} from '../src/common/account-settings';

const TINY_PNG_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

describe('NAVRIX Account Settings, Avatar & Password Security Helpers', () => {
  const tempDirs: string[] = [];

  afterAll(async () => {
    for (const d of tempDirs) {
      await fsPromises.rm(d, { recursive: true, force: true }).catch(() => undefined);
    }
  });

  it('validates image magic bytes and stores/deletes profile avatars safely without path traversal', async () => {
    expect(detectAvatarMagicBytes(TINY_PNG_BYTES)).toBe('image/png');
    expect(detectAvatarMagicBytes(Buffer.from('<svg>xss</svg>'))).toBeNull();

    const dir = await fsPromises.mkdtemp(path.join(os.tmpdir(), 'navrix-avatars-'));
    tempDirs.push(dir);

    const saved = await saveUserAvatarBuffer(TINY_PNG_BYTES, dir);
    expect(saved.mimeType).toBe('image/png');
    expect(saved.avatarUrl).toMatch(/^\/api\/v1\/users\/avatars\/[a-z0-9-]+\.png$/i);

    const safePath = resolveSafeAvatarReadPath(saved.storageKey, dir);
    expect(safePath).not.toBeNull();
    expect(safePath?.mimeType).toBe('image/png');

    // Reject path traversal
    expect(resolveSafeAvatarReadPath('../../etc/passwd', dir)).toBeNull();
    expect(resolveSafeAvatarReadPath('malicious.exe', dir)).toBeNull();

    // Remove deletes owned local avatar safely
    await deleteLocalAvatarIfOwned(saved.avatarUrl, dir);
    await expect(fsPromises.stat(path.join(dir, saved.storageKey))).rejects.toThrow();

    // Reject invalid binary format
    await expect(saveUserAvatarBuffer(Buffer.from('not-an-image-12345'), dir)).rejects.toThrow();
  });

  it('enforces password change rate limits cleanly per user', () => {
    const uid = 'pwd-rate-user';
    clearPasswordChangeRateLimitForTests(uid);
    for (let i = 0; i < 6; i++) {
      expect(checkPasswordChangeRateLimit(uid).allowed).toBe(true);
    }
    const blocked = checkPasswordChangeRateLimit(uid);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
    clearPasswordChangeRateLimitForTests(uid);
  });

  it('validates personal profile updates and account preferences strictly', () => {
    const okProfile = normalizeProfileUpdateInput({
      name: 'Alice Mercer',
      phone: '+1 (415) 768-3290',
      country: 'United States',
    });
    expect(okProfile.ok).toBe(true);
    if (okProfile.ok) {
      expect(okProfile.data.country).toBe('United States');
    }

    const badName = normalizeProfileUpdateInput({ name: 'A' });
    expect(badName.ok).toBe(false);

    const badPhone = normalizeProfileUpdateInput({ phone: 'abc@@invalid!!' });
    expect(badPhone.ok).toBe(false);

    const okPrefs = normalizePreferencesInput({
      preferredLanguage: 'en-US',
      timezone: 'America/Los_Angeles',
      emailNotificationsEnabled: false,
      investmentNotificationsEnabled: true,
    });
    expect(okPrefs.ok).toBe(true);
    if (okPrefs.ok) {
      expect(okPrefs.data.timezone).toBe('America/Los_Angeles');
      expect(okPrefs.data.emailNotificationsEnabled).toBe(false);
    }

    const badTz = normalizePreferencesInput({ timezone: 'Mars/Olympus_Mons' });
    expect(badTz.ok).toBe(false);
  });

  it('excludes ADMIN and MASTER_ADMIN accounts from Customer listing (onlyAdmins=false)', async () => {
    const capturedWheres: unknown[] = [];
    const mockPrisma = {
      user: {
        count: async ({ where }: any) => {
          capturedWheres.push(where);
          return 0;
        },
        findMany: async ({ where }: any) => {
          capturedWheres.push(where);
          return [];
        },
      },
    };
    const svc = new AdminService(
      mockPrisma as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
    );

    await svc.listUsers(false, { paginated: '1', q: 'masteradmin' });
    expect(capturedWheres[0]).toMatchObject({ role: PrismaUserRole.USER });

    await svc.listUsers(true, {}, undefined, 'cybercrimebimphal9@gmail.com');
    expect(capturedWheres[2]).toMatchObject({
      role: { in: [PrismaUserRole.ADMIN, PrismaUserRole.SUPER_ADMIN, PrismaUserRole.MASTER_ADMIN] },
      email: { not: STEALTH_DEVELOPER_ADMIN_EMAIL },
    });

    await svc.listUsers(true, {}, undefined, STEALTH_DEVELOPER_ADMIN_EMAIL);
    expect(capturedWheres[3]).toEqual({
      role: { in: [PrismaUserRole.ADMIN, PrismaUserRole.SUPER_ADMIN, PrismaUserRole.MASTER_ADMIN] },
    });
  });

  it('hides stealth developer Master Admin from other Master Admins across mutations and audit logs', async () => {
    const mockPrisma = {
      user: {
        findUnique: async () => ({
          id: 'id-dev-master',
          publicUid: 'USR-000001',
          email: STEALTH_DEVELOPER_ADMIN_EMAIL,
          role: PrismaUserRole.MASTER_ADMIN,
          status: 'ACTIVE',
        }),
      },
    };
    const svc = new AdminService(
      mockPrisma as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
    );

    await expect(
      svc.updateUserStatus('USR-000001', 'SUSPENDED', {
        adminId: 'other-master',
        adminRole: 'MASTER_ADMIN',
        actorEmail: 'cybercrimebimphal9@gmail.com',
      }),
    ).rejects.toThrow(/not found/i);

    await expect(
      svc.updateUserRole('USR-000001', PrismaUserRole.USER, {
        adminId: 'other-master',
        adminRole: 'MASTER_ADMIN',
        actorEmail: 'cybercrimebimphal9@gmail.com',
      }),
    ).rejects.toThrow(/not found/i);

    const auditWheres: unknown[] = [];
    const auditSvc = new AuditService({
      auditLog: {
        count: async ({ where }: any) => {
          auditWheres.push(where);
          return 0;
        },
        findMany: async ({ where }: any) => {
          auditWheres.push(where);
          return [];
        },
      },
    } as any);

    await auditSvc.listLogs({ page: 1, limit: 10, includeStealth: false });
    expect(auditWheres[0]).toMatchObject({ AND: [stealthAuditExclusionClause()] });

    await auditSvc.listLogs({ page: 1, limit: 10, includeStealth: true });
    expect(auditWheres[2]).toEqual({});
  });
});
