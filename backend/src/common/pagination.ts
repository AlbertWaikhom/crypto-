export interface PaginationMeta {
  page: number;
  limit: number;
  totalRecords: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
}

export interface ParsedPaginationQuery {
  page: number;
  limit: number;
  skip: number;
  q: string;
  status: string;
  type: string;
  sortBy: string;
  sortOrder: 'asc' | 'desc';
  dateFrom: Date | null;
  dateTo: Date | null;
  isPaginated: boolean;
  isPdfExport: boolean;
  exportScope: 'page' | 'all';
}

const ALLOWED_PAGE_SIZES = new Set([10, 25, 50, 100]);
export const MAX_PDF_EXPORT_ROWS = 2000;

export function parsePaginationQuery(
  rawQuery: Record<string, unknown> | undefined,
  options: {
    defaultLimit?: number;
    defaultSortBy?: string;
    allowedSortFields?: string[];
  } = {},
): ParsedPaginationQuery {
  const qObj = rawQuery || {};
  const defaultLimit = options.defaultLimit ?? 10;
  const rawPage = qObj.page !== undefined ? Number(qObj.page) : 1;
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;

  const rawLimit = qObj.limit !== undefined ? Number(qObj.limit) : defaultLimit;
  let limit = Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.floor(rawLimit) : defaultLimit;
  if (limit > 100) limit = 100;
  // Normalize standard sizes if close, otherwise preserve bounded [1..100]
  if (qObj.limit === undefined && !ALLOWED_PAGE_SIZES.has(limit)) {
    limit = 10;
  }

  const rawSearch = typeof qObj.q === 'string' ? qObj.q.trim().slice(0, 120) : '';
  const status =
    typeof qObj.status === 'string' ? qObj.status.trim().toUpperCase().slice(0, 48) : '';
  const type = typeof qObj.type === 'string' ? qObj.type.trim().toUpperCase().slice(0, 48) : '';

  const defaultSortBy = options.defaultSortBy || 'createdAt';
  const allowedFields = options.allowedSortFields || [defaultSortBy];
  const reqSortBy = typeof qObj.sortBy === 'string' ? qObj.sortBy.trim() : defaultSortBy;
  const sortBy = allowedFields.includes(reqSortBy) ? reqSortBy : defaultSortBy;

  const rawOrder =
    typeof qObj.sortOrder === 'string' ? qObj.sortOrder.trim().toLowerCase() : 'desc';
  const sortOrder: 'asc' | 'desc' = rawOrder === 'asc' ? 'asc' : 'desc';

  let dateFrom: Date | null = null;
  if (typeof qObj.dateFrom === 'string' && qObj.dateFrom.trim()) {
    const parsed = new Date(qObj.dateFrom.trim());
    if (!Number.isNaN(parsed.getTime())) dateFrom = parsed;
  }
  let dateTo: Date | null = null;
  if (typeof qObj.dateTo === 'string' && qObj.dateTo.trim()) {
    const parsed = new Date(qObj.dateTo.trim());
    if (!Number.isNaN(parsed.getTime())) {
      // If YYYY-MM-DD date string was passed without time, extend to end of UTC day
      if (/^\d{4}-\d{2}-\d{2}$/.test(qObj.dateTo.trim())) {
        parsed.setUTCHours(23, 59, 59, 999);
      }
      dateTo = parsed;
    }
  }

  const isPaginated =
    qObj.page !== undefined ||
    qObj.paginated === 'true' ||
    qObj.paginated === '1' ||
    qObj.q !== undefined ||
    qObj.sortBy !== undefined;

  const isPdfExport = String(qObj.export || '').toLowerCase() === 'pdf';
  const exportScope: 'page' | 'all' =
    String(qObj.scope || 'page').toLowerCase() === 'all' ? 'all' : 'page';

  return {
    page,
    limit,
    skip: (page - 1) * limit,
    q: rawSearch,
    status,
    type,
    sortBy,
    sortOrder,
    dateFrom,
    dateTo,
    isPaginated,
    isPdfExport,
    exportScope,
  };
}

export function buildPaginationMeta(
  page: number,
  limit: number,
  totalRecords: number,
): PaginationMeta {
  const totalPages = Math.max(1, Math.ceil(totalRecords / Math.max(1, limit)));
  const clampedPage = Math.min(Math.max(1, page), totalPages);
  return {
    page: clampedPage,
    limit,
    totalRecords,
    totalPages,
    hasNextPage: clampedPage < totalPages,
    hasPreviousPage: clampedPage > 1,
  };
}

export function buildDeterministicOrderBy(
  sortBy: string,
  sortOrder: 'asc' | 'desc',
): Array<Record<string, 'asc' | 'desc'>> {
  if (sortBy === 'id') {
    return [{ id: sortOrder }];
  }
  return [{ [sortBy]: sortOrder }, { id: sortOrder }];
}

export function buildDateRangeFilter(
  dateFrom: Date | null,
  dateTo: Date | null,
): { gte?: Date; lte?: Date } | undefined {
  if (!dateFrom && !dateTo) return undefined;
  const f: { gte?: Date; lte?: Date } = {};
  if (dateFrom) f.gte = dateFrom;
  if (dateTo) f.lte = dateTo;
  return f;
}
