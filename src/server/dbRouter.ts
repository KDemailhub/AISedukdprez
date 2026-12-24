import { Router } from 'express';
import crypto from 'node:crypto';
import { pool } from '../db/index.ts';
import * as schema from '../db/schema.ts';
import { requireAuth, type AuthRequest } from '../middleware/auth.ts';
import {
  canReadTable,
  canWriteTable,
  isAllowedTable,
  parseSelectColumns,
  pickValidColumns,
  type DbWriteOp,
} from './rbac.ts';
import {
  buildSelectVisibilityClauses,
  buildWriteVisibilityClauses,
} from './visibility.ts';
import { broadcastTableChange } from './realtimeRouter.ts';
import { checkAndIncrementAiUsage, checkAndIncrementRateLimit, invalidateActorCache } from './bootstrap.ts';

const IDENTITY_CACHE_TABLES = new Set([
  'profiles',
  'user_roles',
  'user_tenants',
  'super_admin_scopes',
  'tenants',
]);

const TABLE_SCHEMAS: Record<string, any> = {
  tenants: schema.tenants,
  profiles: schema.profiles,
  user_roles: schema.user_roles,
  user_tenants: schema.user_tenants,
  super_admin_scopes: schema.super_admin_scopes,
  user_resource_access: schema.user_resource_access,
  courses: schema.courses,
  course_tenants: schema.course_tenants,
  topics: schema.topics,
  topic_tenants: schema.topic_tenants,
  topic_media: schema.topic_media,
  topic_revisions: schema.topic_revisions,
  topic_script_translations: schema.topic_script_translations,
  course_canvases: schema.course_canvases,
  topic_frames: schema.topic_frames,
  topic_subframes: schema.topic_subframes,
  free_frames: schema.free_frames,
  canvas_elements: schema.canvas_elements,
  presentation_steps: schema.presentation_steps,
  course_templates: schema.course_templates,
  media_items: schema.media_items,
  media_tenants: schema.media_tenants,
  media_folders: schema.media_folders,
  media_folder_items: schema.media_folder_items,
  media_tags: schema.media_tags,
  albums: schema.albums,
  album_media: schema.album_media,
  album_tenants: schema.album_tenants,
  sentence_media_links: schema.sentence_media_links,
  podcast_plays: schema.podcast_plays,
  knowledge_resources: schema.knowledge_resources,
  course_kb_links: schema.course_kb_links,
  ai_prompt_presets: schema.ai_prompt_presets,
  ai_usage: schema.ai_usage,
  rate_limit: schema.rate_limit,
  app_events: schema.app_events,
  client_errors: schema.client_errors,
  audit_log: schema.audit_log,
  access_requests: schema.access_requests,
  email_templates: schema.email_templates,
  email_outbox: schema.email_outbox,
  watermark_settings: schema.watermark_settings,
};

const TABLE_COLUMNS = new Map<string, Set<string>>();
for (const [name, tbl] of Object.entries(TABLE_SCHEMAS)) {
  const cols = new Set<string>();
  for (const col of Object.values(tbl)) {
    if (col && typeof col === 'object' && 'name' in col && typeof (col as any).name === 'string') {
      cols.add((col as any).name);
    }
  }
  TABLE_COLUMNS.set(name, cols);
}

const NON_SUPER_ADMIN_PROFILE_FORBIDDEN = new Set([
  'id',
  'user_id',
  'tenant_id',
  'ai_credits_limit',
  'allowed_course_ids',
  'allowed_topic_ids',
  'access_code_hash',
  'access_code_salt',
  'access_code_updated_at',
  'access_expires_at',
  'access_version',
  'created_at',
]);

const NEVER_SELECT_COLUMNS = new Set(['access_code_hash', 'access_code_salt']);

interface FilterClause {
  op: 'eq' | 'neq' | 'gt' | 'gte' | 'lt' | 'lte' | 'like' | 'ilike' | 'is' | 'in' | 'not' | 'contains';
  column: string;
  value: unknown;
  subOp?: string;
}

interface OrderClause {
  column: string;
  ascending?: boolean;
  nullsFirst?: boolean;
}

interface DbQueryBody {
  op: 'select' | DbWriteOp;
  select?: string;
  filters?: FilterClause[];
  orders?: OrderClause[];
  limit?: number;
  range?: [number, number];
  count?: 'exact' | 'planned' | 'estimated';
  head?: boolean;
  single?: boolean;
  maybeSingle?: boolean;
  returning?: boolean;
  payload?: Record<string, unknown> | Record<string, unknown>[];
  onConflict?: string;
  ignoreDuplicates?: boolean;
}

function quoteIdent(ident: string): string {
  // Always validated against TABLE_COLUMNS / ALLOWED_PUBLIC_TABLES before reaching here
  return `"${ident.replace(/"/g, '""')}"`;
}

function buildWhereClause(
  filters: FilterClause[],
  validColumns: Set<string>,
  params: unknown[],
  extraSqlClauses: string[] = [],
): string {
  const parts: string[] = [...extraSqlClauses];

  for (const f of filters) {
    if (!validColumns.has(f.column)) continue;
    const col = quoteIdent(f.column);

    switch (f.op) {
      case 'eq':
        params.push(f.value);
        parts.push(`${col} = $${params.length}`);
        break;
      case 'neq':
        params.push(f.value);
        parts.push(`${col} IS DISTINCT FROM $${params.length}`);
        break;
      case 'gt':
        params.push(f.value);
        parts.push(`${col} > $${params.length}`);
        break;
      case 'gte':
        params.push(f.value);
        parts.push(`${col} >= $${params.length}`);
        break;
      case 'lt':
        params.push(f.value);
        parts.push(`${col} < $${params.length}`);
        break;
      case 'lte':
        params.push(f.value);
        parts.push(`${col} <= $${params.length}`);
        break;
      case 'like':
        params.push(f.value);
        parts.push(`${col} LIKE $${params.length}`);
        break;
      case 'ilike':
        params.push(f.value);
        parts.push(`${col} ILIKE $${params.length}`);
        break;
      case 'is':
        if (f.value === null) {
          parts.push(`${col} IS NULL`);
        } else if (typeof f.value === 'boolean') {
          parts.push(`${col} IS ${f.value ? 'TRUE' : 'FALSE'}`);
        }
        break;
      case 'in': {
        const arr = Array.isArray(f.value) ? f.value : [];
        if (arr.length === 0) {
          parts.push('FALSE');
        } else {
          const nonNull = arr.filter((v) => v !== null && v !== undefined);
          const hasNull = arr.some((v) => v === null);
          const sub: string[] = [];
          if (nonNull.length > 0) {
            params.push(nonNull);
            sub.push(`${col} = ANY($${params.length})`);
          }
          if (hasNull) {
            sub.push(`${col} IS NULL`);
          }
          parts.push(`(${sub.join(' OR ')})`);
        }
        break;
      }
      case 'contains':
        params.push(f.value);
        parts.push(`${col} @> $${params.length}`);
        break;
      case 'not':
        if (f.subOp === 'is' && f.value === null) {
          parts.push(`${col} IS NOT NULL`);
        } else if (f.subOp === 'eq') {
          params.push(f.value);
          parts.push(`${col} IS DISTINCT FROM $${params.length}`);
        } else if (f.subOp === 'in' && Array.isArray(f.value)) {
          if (f.value.length > 0) {
            params.push(f.value);
            parts.push(`NOT (${col} = ANY($${params.length}))`);
          }
        }
        break;
    }
  }

  return parts.length > 0 ? `WHERE ${parts.join(' AND ')}` : '';
}

function getColumnTypesJsonSet(tableName: string): Set<string> {
  const tbl = TABLE_SCHEMAS[tableName];
  const jsonCols = new Set<string>();
  if (!tbl) return jsonCols;
  for (const col of Object.values(tbl)) {
    if (col && typeof col === 'object' && 'dataType' in col && (col as any).dataType === 'json') {
      jsonCols.add((col as any).name);
    }
  }
  return jsonCols;
}

export const dbRouter = Router();

dbRouter.get('/auth/me', requireAuth, async (req: AuthRequest, res) => {
  res.json({ actor: req.actor });
});

dbRouter.post('/db/:table', requireAuth, async (req: AuthRequest, res) => {
  const tableName = String(req.params['table'] ?? '');
  const actor = req.actor!;

  if (!isAllowedTable(tableName)) {
    res.status(400).json({ data: null, error: { message: `Table '${tableName}' is not accessible`, code: '42P01' } });
    return;
  }

  const validColumns = TABLE_COLUMNS.get(tableName)!;
  const jsonColumns = getColumnTypesJsonSet(tableName);
  const body = (req.body ?? {}) as DbQueryBody;
  const op = body.op ?? 'select';
  const filters = Array.isArray(body.filters) ? body.filters : [];
  const orders = Array.isArray(body.orders) ? body.orders : [];

  try {
    // ---------------------------------------------------------------------
    // SELECT
    // ---------------------------------------------------------------------
    if (op === 'select') {
      if (!canReadTable(actor, tableName)) {
        res.status(403).json({
          data: null,
          error: { message: `Permission denied to read ${tableName}`, code: '42501' },
        });
        return;
      }

      const params: unknown[] = [];
      const extraWhere = buildSelectVisibilityClauses(actor, tableName, validColumns, params);

      const whereSql = buildWhereClause(filters, validColumns, params, extraWhere);
      const safeSelectCols = parseSelectColumns(body.select, validColumns).filter(
        (c) => !NEVER_SELECT_COLUMNS.has(c),
      );
      const selectCols = safeSelectCols.map(quoteIdent).join(', ');
      const tableIdent = quoteIdent(tableName);

      let countValue: number | null = null;
      if (body.count === 'exact' || body.head) {
        const countRes = await pool.query(`SELECT COUNT(*)::int AS cnt FROM ${tableIdent} ${whereSql}`, params);
        countValue = countRes.rows[0]?.cnt ?? 0;
        if (body.head) {
          res.json({ data: null, count: countValue, error: null });
          return;
        }
      }

      const orderParts: string[] = [];
      for (const o of orders) {
        if (!validColumns.has(o.column)) continue;
        const dir = o.ascending === false ? 'DESC' : 'ASC';
        const nulls = o.nullsFirst === true ? 'NULLS FIRST' : o.nullsFirst === false ? 'NULLS LAST' : '';
        orderParts.push(`${quoteIdent(o.column)} ${dir} ${nulls}`.trim());
      }
      const orderSql = orderParts.length > 0 ? `ORDER BY ${orderParts.join(', ')}` : '';

      let limitSql = '';
      if (Array.isArray(body.range) && body.range.length === 2) {
        const from = Math.max(0, Math.floor(Number(body.range[0]) || 0));
        const to = Math.max(from, Math.floor(Number(body.range[1]) || from));
        limitSql = `LIMIT ${Math.min(to - from + 1, 5000)} OFFSET ${from}`;
      } else if (typeof body.limit === 'number' && Number.isFinite(body.limit)) {
        limitSql = `LIMIT ${Math.min(Math.max(1, Math.floor(body.limit)), 5000)}`;
      }

      const result = await pool.query(
        `SELECT ${selectCols} FROM ${tableIdent} ${whereSql} ${orderSql} ${limitSql}`,
        params,
      );

      if (body.single) {
        if (result.rows.length === 0) {
          res.json({ data: null, error: { message: 'Row not found', code: 'PGRST116' } });
          return;
        }
        res.json({ data: result.rows[0], count: countValue, error: null });
        return;
      }

      if (body.maybeSingle) {
        res.json({ data: result.rows[0] ?? null, count: countValue, error: null });
        return;
      }

      res.json({ data: result.rows, count: countValue, error: null });
      return;
    }

    // ---------------------------------------------------------------------
    // INSERT / UPSERT
    // ---------------------------------------------------------------------
    if (op === 'insert' || op === 'upsert') {
      const rawRows = Array.isArray(body.payload)
        ? body.payload
        : body.payload && typeof body.payload === 'object'
          ? [body.payload]
          : [];
      if (rawRows.length === 0) {
        res.json({ data: [], error: null });
        return;
      }

      for (const r of rawRows) {
        const targetAdmin = typeof r['admin_name'] === 'string' ? r['admin_name'] : actor.tenantSlug;
        if (!canWriteTable(actor, tableName, op, targetAdmin)) {
          res.status(403).json({
            data: null,
            error: { message: `Permission denied to ${op} into ${tableName}`, code: '42501' },
          });
          return;
        }
      }

      const cleanedRows = rawRows.map((r) => {
        const clean = pickValidColumns(r, validColumns);
        if (validColumns.has('id') && !clean['id']) {
          clean['id'] = crypto.randomUUID();
        }
        if (validColumns.has('user_id') && !clean['user_id']) {
          clean['user_id'] = actor.uid;
        } else if (!actor.isSuperAdmin && validColumns.has('user_id') && tableName !== 'profiles') {
          clean['user_id'] = actor.uid;
        }
        if (validColumns.has('admin_name') && clean['admin_name'] === undefined && actor.tenantSlug) {
          clean['admin_name'] = actor.tenantSlug;
        }
        return clean;
      });

      const colUnion = Array.from(new Set(cleanedRows.flatMap((r) => Object.keys(r))));
      if (colUnion.length === 0) {
        res.status(400).json({ data: null, error: { message: 'No valid columns provided' } });
        return;
      }

      const params: unknown[] = [];
      const valueTuples: string[] = [];
      for (const row of cleanedRows) {
        const placeholders: string[] = [];
        for (const col of colUnion) {
          const val = row[col];
          if (val === undefined) {
            placeholders.push('DEFAULT');
          } else {
            params.push(jsonColumns.has(col) && val !== null ? JSON.stringify(val) : val);
            placeholders.push(jsonColumns.has(col) ? `$${params.length}::jsonb` : `$${params.length}`);
          }
        }
        valueTuples.push(`(${placeholders.join(', ')})`);
      }

      const tableIdent = quoteIdent(tableName);
      const colListSql = colUnion.map(quoteIdent).join(', ');
      let conflictSql = '';
      if (op === 'upsert') {
        const conflictCols = (body.onConflict || 'id')
          .split(',')
          .map((c) => c.trim())
          .filter((c) => validColumns.has(c));
        if (conflictCols.length > 0) {
          const targetSql = conflictCols.map(quoteIdent).join(', ');
          if (body.ignoreDuplicates) {
            conflictSql = `ON CONFLICT (${targetSql}) DO NOTHING`;
          } else {
            const updatable = colUnion.filter((c) => !conflictCols.includes(c) && c !== 'created_at');
            if (updatable.length > 0) {
              const setParts = updatable.map((c) => `${quoteIdent(c)} = EXCLUDED.${quoteIdent(c)}`);
              if (validColumns.has('updated_at') && !updatable.includes('updated_at')) {
                setParts.push(`"updated_at" = NOW()`);
              }
              conflictSql = `ON CONFLICT (${targetSql}) DO UPDATE SET ${setParts.join(', ')}`;
            } else {
              conflictSql = `ON CONFLICT (${targetSql}) DO NOTHING`;
            }
          }
        }
      }

      const returningCols = body.returning
        ? `RETURNING ${parseSelectColumns(body.select, validColumns).map(quoteIdent).join(', ')}`
        : '';

      const result = await pool.query(
        `INSERT INTO ${tableIdent} (${colListSql}) VALUES ${valueTuples.join(', ')} ${conflictSql} ${returningCols}`,
        params,
      );

      // Keep M:N tenant junctions in sync on new resource inserts
      if (actor.tenantId && result.rows.length > 0) {
        await syncResourceTenants(tableName, result.rows, actor.tenantId).catch(() => {});
      }

      if (IDENTITY_CACHE_TABLES.has(tableName)) invalidateActorCache();
      broadcastTableChange(tableName, op === 'upsert' ? 'UPDATE' : 'INSERT', actor.tenantSlug);

      if (!body.returning) {
        res.json({ data: null, error: null });
        return;
      }
      if (body.single) {
        res.json({ data: result.rows[0] ?? null, error: null });
        return;
      }
      if (body.maybeSingle) {
        res.json({ data: result.rows[0] ?? null, error: null });
        return;
      }
      res.json({ data: result.rows, error: null });
      return;
    }

    // ---------------------------------------------------------------------
    // UPDATE
    // ---------------------------------------------------------------------
    if (op === 'update') {
      if (!canWriteTable(actor, tableName, 'update')) {
        res.status(403).json({
          data: null,
          error: { message: `Permission denied to update ${tableName}`, code: '42501' },
        });
        return;
      }

      const rawPayload = (body.payload && !Array.isArray(body.payload) ? body.payload : {}) as Record<string, unknown>;
      const forbidden = !actor.isSuperAdmin && tableName === 'profiles' ? NON_SUPER_ADMIN_PROFILE_FORBIDDEN : undefined;
      const clean = pickValidColumns(rawPayload, validColumns, forbidden);

      if (validColumns.has('updated_at') && clean['updated_at'] === undefined) {
        clean['updated_at'] = new Date().toISOString();
      }

      const entries = Object.entries(clean);
      if (entries.length === 0) {
        res.json({ data: body.returning ? [] : null, error: null });
        return;
      }

      const params: unknown[] = [];
      const setClauses: string[] = [];
      for (const [col, val] of entries) {
        params.push(jsonColumns.has(col) && val !== null ? JSON.stringify(val) : val);
        setClauses.push(
          jsonColumns.has(col)
            ? `${quoteIdent(col)} = $${params.length}::jsonb`
            : `${quoteIdent(col)} = $${params.length}`,
        );
      }

      const extraWhere = buildWriteVisibilityClauses(actor, tableName, validColumns, params);

      const whereSql = buildWhereClause(filters, validColumns, params, extraWhere);
      if (!whereSql) {
        res.status(400).json({ data: null, error: { message: 'UPDATE requires a filter condition' } });
        return;
      }

      const returningCols = body.returning
        ? `RETURNING ${parseSelectColumns(body.select, validColumns).map(quoteIdent).join(', ')}`
        : '';

      const result = await pool.query(
        `UPDATE ${quoteIdent(tableName)} SET ${setClauses.join(', ')} ${whereSql} ${returningCols}`,
        params,
      );

      if (IDENTITY_CACHE_TABLES.has(tableName)) invalidateActorCache();
      broadcastTableChange(tableName, 'UPDATE', actor.tenantSlug);

      if (!body.returning) {
        res.json({ data: null, error: null });
        return;
      }
      if (body.single || body.maybeSingle) {
        res.json({ data: result.rows[0] ?? null, error: null });
        return;
      }
      res.json({ data: result.rows, error: null });
      return;
    }

    // ---------------------------------------------------------------------
    // DELETE
    // ---------------------------------------------------------------------
    if (op === 'delete') {
      if (!canWriteTable(actor, tableName, 'delete')) {
        res.status(403).json({
          data: null,
          error: { message: `Permission denied to delete from ${tableName}`, code: '42501' },
        });
        return;
      }

      const params: unknown[] = [];
      const extraWhere = buildWriteVisibilityClauses(actor, tableName, validColumns, params);

      const whereSql = buildWhereClause(filters, validColumns, params, extraWhere);
      if (!whereSql) {
        res.status(400).json({ data: null, error: { message: 'DELETE requires a filter condition' } });
        return;
      }

      const returningCols = body.returning
        ? `RETURNING ${parseSelectColumns(body.select, validColumns).map(quoteIdent).join(', ')}`
        : '';

      const result = await pool.query(
        `DELETE FROM ${quoteIdent(tableName)} ${whereSql} ${returningCols}`,
        params,
      );

      if (IDENTITY_CACHE_TABLES.has(tableName)) invalidateActorCache();
      broadcastTableChange(tableName, 'DELETE', actor.tenantSlug);

      if (!body.returning) {
        res.json({ data: null, error: null });
        return;
      }
      res.json({ data: result.rows, error: null });
      return;
    }

    res.status(400).json({ data: null, error: { message: `Unsupported op '${op}'` } });
  } catch (err: any) {
    console.error(`[dbRouter] ${op} ${tableName} failed:`, err);
    res.status(400).json({
      data: null,
      error: { message: err?.message || 'Database query failed', code: err?.code },
    });
  }
});

async function syncResourceTenants(tableName: string, rows: any[], tenantId: string): Promise<void> {
  const map: Record<string, { junction: string; col: string }> = {
    courses: { junction: 'course_tenants', col: 'course_id' },
    topics: { junction: 'topic_tenants', col: 'topic_id' },
    media_items: { junction: 'media_tenants', col: 'media_id' },
    albums: { junction: 'album_tenants', col: 'album_id' },
  };
  const cfg = map[tableName];
  if (!cfg) return;
  for (const row of rows) {
    if (!row?.id) continue;
    await pool.query(
      `INSERT INTO "${cfg.junction}" ("${cfg.col}", "tenant_id") VALUES ($1, $2) ON CONFLICT DO NOTHING`,
      [row.id, tenantId],
    );
  }
}

// ---------------------------------------------------------------------------
// RPC Endpoint (/api/rpc/:fn)
// ---------------------------------------------------------------------------
const REORDER_TABLE_CONFIG: Record<string, { orderCol: string; scopeCol: string }> = {
  topic_frames: { orderCol: 'order_index', scopeCol: 'course_id' },
  topic_subframes: { orderCol: 'order_index', scopeCol: 'topic_id' },
  presentation_steps: { orderCol: 'step_index', scopeCol: 'course_id' },
  topic_media: { orderCol: 'sort_order', scopeCol: 'topic_id' },
  album_media: { orderCol: 'sort_order', scopeCol: 'album_id' },
};

dbRouter.post('/rpc/:fn', requireAuth, async (req: AuthRequest, res) => {
  const fn = String(req.params['fn'] ?? '');
  const args = (req.body ?? {}) as Record<string, unknown>;
  const actor = req.actor!;

  try {
    switch (fn) {
      case 'is_super_admin': {
        res.json({ data: actor.isSuperAdmin, error: null });
        return;
      }

      case 'current_tenant_slug': {
        res.json({ data: actor.tenantSlug, error: null });
        return;
      }

      case 'has_role': {
        const role = String(args['_role'] ?? '');
        res.json({ data: actor.isSuperAdmin || actor.roles.includes(role), error: null });
        return;
      }

      case 'check_rate_limit': {
        const action = String(args['_action'] ?? 'default');
        const maxPerMin = Number(args['_max_per_minute'] ?? 30);
        const ok = await checkAndIncrementRateLimit(actor.uid, action, maxPerMin);
        res.json({ data: ok, error: null });
        return;
      }

      case 'check_and_increment_ai_usage': {
        const usage = await checkAndIncrementAiUsage(actor);
        res.json({ data: usage, error: null });
        return;
      }

      case 'reorder_sequence': {
        const table = String(args['_table'] ?? '');
        const ids = Array.isArray(args['_ids']) ? (args['_ids'] as string[]) : [];
        const scopeId = typeof args['_scope_id'] === 'string' ? args['_scope_id'] : null;
        const cfg = REORDER_TABLE_CONFIG[table];
        if (!cfg) {
          res.status(400).json({ data: null, error: { message: `Unsupported reorder table: ${table}` } });
          return;
        }
        if (!canWriteTable(actor, table, 'update')) {
          res.status(403).json({ data: null, error: { message: 'Permission denied', code: '42501' } });
          return;
        }
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          let updated = 0;
          for (let i = 0; i < ids.length; i++) {
            const params: unknown[] = [i, ids[i]];
            let scopeClause = '';
            if (scopeId) {
              params.push(scopeId);
              scopeClause = `AND ${quoteIdent(cfg.scopeCol)} = $3`;
            }
            const r = await client.query(
              `UPDATE ${quoteIdent(table)} SET ${quoteIdent(cfg.orderCol)} = $1 WHERE "id" = $2 ${scopeClause}`,
              params,
            );
            updated += r.rowCount ?? 0;
          }
          if (updated !== ids.length) {
            await client.query('ROLLBACK');
            res.json({ data: 0, error: null });
            return;
          }
          await client.query('COMMIT');
          res.json({ data: updated, error: null });
        } catch (err) {
          await client.query('ROLLBACK');
          throw err;
        } finally {
          client.release();
        }
        return;
      }

      case 'refresh_media_file_missing': {
        if (!actor.isSuperAdmin) {
          res.status(403).json({ data: null, error: { message: 'Super admin required', code: '42501' } });
          return;
        }
        const r = await pool.query(`
          UPDATE "media_items" m
          SET "file_missing" = NOT EXISTS (
            SELECT 1 FROM "media_blobs" b WHERE b."bucket" = 'media' AND b."path" = m."storage_path"
          ),
          "file_missing_checked_at" = NOW()
          WHERE m."is_deleted" = FALSE
        `);
        res.json({ data: r.rowCount ?? 0, error: null });
        return;
      }

      default:
        res.status(404).json({ data: null, error: { message: `Unknown RPC function: ${fn}`, code: 'PGRST202' } });
    }
  } catch (err: any) {
    console.error(`[rpc] ${fn} failed:`, err);
    res.status(500).json({ data: null, error: { message: err?.message || 'RPC error' } });
  }
});
