import type { ActorContext } from './bootstrap.ts';

export type DbWriteOp = 'insert' | 'update' | 'upsert' | 'delete';

export const ALLOWED_PUBLIC_TABLES = new Set([
  'tenants',
  'profiles',
  'user_roles',
  'user_tenants',
  'super_admin_scopes',
  'user_resource_access',
  'courses',
  'course_tenants',
  'topics',
  'topic_tenants',
  'topic_media',
  'topic_revisions',
  'topic_script_translations',
  'course_canvases',
  'topic_frames',
  'topic_subframes',
  'free_frames',
  'canvas_elements',
  'presentation_steps',
  'course_templates',
  'media_items',
  'media_tenants',
  'media_folders',
  'media_folder_items',
  'media_tags',
  'albums',
  'album_media',
  'album_tenants',
  'sentence_media_links',
  'podcast_plays',
  'knowledge_resources',
  'course_kb_links',
  'ai_prompt_presets',
  'ai_usage',
  'rate_limit',
  'app_events',
  'client_errors',
  'audit_log',
  'access_requests',
  'email_templates',
  'email_outbox',
  'watermark_settings',
]);

export const SUPER_ADMIN_ONLY_READ_TABLES = new Set([
  'audit_log',
  'client_errors',
  'app_events',
  'access_requests',
  'email_outbox',
  'email_templates',
]);

export const SUPER_ADMIN_ONLY_WRITE_TABLES = new Set([
  'tenants',
  'user_roles',
  'user_tenants',
  'super_admin_scopes',
  'user_resource_access',
  'course_tenants',
  'topic_tenants',
  'media_tenants',
  'album_tenants',
  'access_requests',
  'email_templates',
  'email_outbox',
  'watermark_settings',
]);

export const SELF_LOG_INSERT_TABLES = new Set([
  'app_events',
  'client_errors',
  'podcast_plays',
]);

export const EDITOR_WRITE_TABLES = new Set([
  'courses',
  'topics',
  'topic_media',
  'topic_revisions',
  'topic_script_translations',
  'course_canvases',
  'topic_frames',
  'topic_subframes',
  'free_frames',
  'canvas_elements',
  'presentation_steps',
  'course_templates',
  'sentence_media_links',
  'knowledge_resources',
  'course_kb_links',
  'ai_prompt_presets',
]);

export const MEDIA_WRITE_TABLES = new Set([
  'media_items',
  'media_folders',
  'media_folder_items',
  'media_tags',
  'albums',
  'album_media',
]);

export const TENANT_SCOPED_TABLES = new Set([
  'courses',
  'topics',
  'topic_revisions',
  'topic_script_translations',
  'course_canvases',
  'topic_frames',
  'topic_subframes',
  'free_frames',
  'canvas_elements',
  'presentation_steps',
  'course_templates',
  'media_items',
  'media_folders',
  'albums',
  'podcast_plays',
  'knowledge_resources',
  'ai_prompt_presets',
]);

export function isAllowedTable(tableName: string): boolean {
  return ALLOWED_PUBLIC_TABLES.has(tableName);
}

export function canReadTable(actor: ActorContext, tableName: string): boolean {
  if (!isAllowedTable(tableName)) return false;
  if (actor.isSuperAdmin) return true;
  if (SUPER_ADMIN_ONLY_READ_TABLES.has(tableName)) return false;
  // Identity/bootstrap tables are readable by any signed-in user (row-filtered to self where applicable)
  if (
    tableName === 'profiles' ||
    tableName === 'user_roles' ||
    tableName === 'user_tenants' ||
    tableName === 'user_resource_access' ||
    tableName === 'tenants' ||
    tableName === 'watermark_settings' ||
    tableName === 'ai_usage'
  ) {
    return true;
  }
  // Content tables require at least one assigned role
  return actor.roles.length > 0;
}

export function canWriteTable(
  actor: ActorContext,
  tableName: string,
  op: DbWriteOp,
  rowAdminName?: string | null,
): boolean {
  if (!isAllowedTable(tableName)) return false;
  if (actor.isSuperAdmin) return true;

  if (SELF_LOG_INSERT_TABLES.has(tableName) && op === 'insert') {
    return true;
  }

  if (tableName === 'profiles' && op === 'update') {
    return true; // Caller is restricted to updating their own non-privileged profile fields (e.g. voice_prefs)
  }

  if (SUPER_ADMIN_ONLY_WRITE_TABLES.has(tableName)) {
    return false;
  }

  if (rowAdminName && !actor.tenantSlugs.includes(rowAdminName)) {
    return false;
  }

  const effectiveSlug = rowAdminName ?? actor.tenantSlug;
  const hasRoleInTenant = (role: string): boolean => {
    if (actor.globalRoles.includes(role)) return true;
    if (effectiveSlug && actor.rolesByTenant[effectiveSlug]?.includes(role)) return true;
    return actor.roles.includes(role) && (!effectiveSlug || actor.tenantSlugs.includes(effectiveSlug));
  };

  if (EDITOR_WRITE_TABLES.has(tableName)) {
    return hasRoleInTenant('editor');
  }

  if (MEDIA_WRITE_TABLES.has(tableName)) {
    return hasRoleInTenant('media') || hasRoleInTenant('uploader') || hasRoleInTenant('editor');
  }

  return false;
}

/**
 * Sanitize storage object paths to prevent path traversal and invalid keys.
 */
export function sanitizeStoragePath(rawPath: string): string | null {
  if (!rawPath || typeof rawPath !== 'string') return null;
  let decoded: string;
  try {
    decoded = decodeURIComponent(rawPath);
  } catch {
    decoded = rawPath;
  }
  if (decoded.includes('\0') || decoded.includes('\\')) return null;
  const cleaned = decoded.replace(/^\/+/, '').replace(/\/+/g, '/');
  if (!cleaned || cleaned.length > 1024) return null;
  const segments = cleaned.split('/');
  if (segments.some((s) => s === '' || s === '.' || s === '..')) return null;
  return cleaned;
}

/**
 * Parse a PostgREST-style select column list safely against a table's allowed columns.
 */
export function parseSelectColumns(selectSpec: string | undefined, validColumns: Set<string>): string[] {
  if (!selectSpec || selectSpec.trim() === '' || selectSpec.trim() === '*') {
    return Array.from(validColumns);
  }
  const requested = selectSpec
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (requested.includes('*')) {
    return Array.from(validColumns);
  }
  const filtered = requested.filter((c) => validColumns.has(c));
  return filtered.length > 0 ? filtered : Array.from(validColumns);
}

/**
 * Filter an arbitrary payload object to only valid columns for a table.
 */
export function pickValidColumns(
  payload: Record<string, unknown>,
  validColumns: Set<string>,
  forbiddenColumns?: Set<string>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(payload)) {
    if (!validColumns.has(k)) continue;
    if (forbiddenColumns?.has(k)) continue;
    if (v === undefined) continue;
    out[k] = v;
  }
  return out;
}
