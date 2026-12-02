import { Global, Injectable } from '@nestjs/common';
import { Prisma, PrismaTransactionClient } from '@navrix/database';
import { AuditAction } from '@navrix/types';
import { PrismaService } from '../common/prisma.service';
import {
  buildDateRangeFilter,
  buildDeterministicOrderBy,
  buildPaginationMeta,
  MAX_PDF_EXPORT_ROWS,
} from '../common/pagination';
import { stealthAuditExclusionClause } from '../common/stealth-admin';

export interface RecordAuditParams {
  adminId?: string | null;
  actorRole?: string | null;
  action: AuditAction | string;
  targetType: string;
  targetId: string;
  oldValue?: unknown;
  newValue?: unknown;
  ipAddress?: string | null;
  userAgent?: string | null;
  requestId?: string | null;
}

function toJsonSafe(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(
    JSON.stringify(value, (_key, v) => (typeof v === 'bigint' ? v.toString() : v)),
  ) as Prisma.InputJsonValue;
}

/**
 * Immutable Audit Trail Service.
 * Strictly append-only — provides ZERO update or delete methods.
 */
@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async record(params: RecordAuditParams, tx?: PrismaTransactionClient) {
    const client = tx ?? this.prisma;
    return client.auditLog.create({
      data: {
        adminId: params.adminId ?? null,
        actorRole: params.actorRole ?? null,
        action: params.action,
        targetType: params.targetType,
        targetId: params.targetId,
        oldValue: params.oldValue !== undefined ? toJsonSafe(params.oldValue) : Prisma.JsonNull,
        newValue: params.newValue !== undefined ? toJsonSafe(params.newValue) : Prisma.JsonNull,
        ipAddress: params.ipAddress ?? null,
        userAgent: params.userAgent ? params.userAgent.slice(0, 500) : null,
        requestId: params.requestId ?? null,
      },
    });
  }

  async listLogs(params: {
    page?: number;
    limit?: number;
    action?: string;
    targetType?: string;
    q?: string;
    dateFrom?: Date | null;
    dateTo?: Date | null;
    sortBy?: string;
    sortOrder?: 'asc' | 'desc';
    exportAll?: boolean;
    includeStealth?: boolean;
  }) {
    const safePage = Math.max(1, params.page || 1);
    const safeLimit = Math.min(100, Math.max(1, params.limit || 10));
    const where: Prisma.AuditLogWhereInput = {};
    if (!params.includeStealth) {
      where.AND = [stealthAuditExclusionClause()];
    }
    if (params.action) where.action = params.action;
    if (params.targetType) where.targetType = params.targetType;
    if (params.q?.trim()) {
      const q = params.q.trim();
      where.OR = [
        { action: { contains: q } },
        { targetType: { contains: q } },
        { targetId: { contains: q } },
        { admin: { is: { name: { contains: q } } } },
        { admin: { is: { publicUid: { contains: q } } } },
      ];
    }
    const createdRange = buildDateRangeFilter(params.dateFrom || null, params.dateTo || null);
    if (createdRange) where.createdAt = createdRange;

    const total = await this.prisma.auditLog.count({ where });
    const pagination = buildPaginationMeta(safePage, safeLimit, total);
    const take = params.exportAll ? MAX_PDF_EXPORT_ROWS : pagination.limit;
    const skip = params.exportAll ? 0 : (pagination.page - 1) * pagination.limit;

    const items = await this.prisma.auditLog.findMany({
      where,
      orderBy: buildDeterministicOrderBy(params.sortBy || 'createdAt', params.sortOrder || 'desc'),
      skip,
      take,
      include: {
        admin: {
          select: {
            publicUid: true,
            name: true,
            email: true,
            role: true,
          },
        },
      },
    });

    return { items, total, page: pagination.page, limit: pagination.limit, pagination };
  }
}

@Global()
@Injectable()
export class AuditModuleMarker {}
