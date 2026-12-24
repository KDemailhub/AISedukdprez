import type { ActorContext } from './bootstrap.ts';
import { pool } from '../db/index.ts';
import { TENANT_SCOPED_TABLES } from './rbac.ts';

function pushParam(params: unknown[], val: unknown): string {
  params.push(val);
  return `$${params.length}`;
}

function getEffectiveSlugs(actor: ActorContext): string[] {
  if (actor.isSuperAdmin && actor.scopes && actor.scopes.length > 0) {
    return actor.scopes;
  }
  return actor.tenantSlugs;
}

function getEffectiveTenantIds(actor: ActorContext): string[] {
  if (actor.isSuperAdmin && actor.scopeTenantIds && actor.scopeTenantIds.length > 0) {
    return actor.scopeTenantIds;
  }
  return actor.tenantIds;
}

function isUnscopedSuperAdmin(actor: ActorContext): boolean {
  return actor.isSuperAdmin && (!actor.scopes || actor.scopes.length === 0);
}

/**
 * Mirrors original SQL `public.can_see_course(_uid, _cid)`:
 * - Unscoped super-admin sees all
 * - Primary tenant (`admin_name`) membership
 * - M:N shared tenant (`course_tenants`) membership
 * - Explicit per-user grant (`user_resource_access`)
 * - Respects profile `allowed_course_ids` narrowing when set (while still honoring explicit grants)
 */
export function buildCourseVisibilitySql(
  actor: ActorContext,
  params: unknown[],
  idExpr = '"courses"."id"',
  adminExpr = '"courses"."admin_name"',
): string {
  if (isUnscopedSuperAdmin(actor)) return 'TRUE';

  const slugs = getEffectiveSlugs(actor);
  const tIds = getEffectiveTenantIds(actor);
  const tenantChecks: string[] = [];

  if (slugs.length > 0) {
    const pSlugs = pushParam(params, slugs);
    tenantChecks.push(`${adminExpr} = ANY(${pSlugs})`);
  }
  if (tIds.length > 0) {
    const pTids = pushParam(params, tIds);
    tenantChecks.push(
      `EXISTS (SELECT 1 FROM "course_tenants" ct WHERE ct."course_id" = ${idExpr} AND ct."tenant_id" = ANY(${pTids}))`,
    );
  }

  let tenantClause = tenantChecks.length > 0 ? `(${tenantChecks.join(' OR ')})` : 'FALSE';

  if (!actor.isSuperAdmin && actor.allowedCourseIds && actor.allowedCourseIds.length > 0) {
    const pAllowed = pushParam(params, actor.allowedCourseIds);
    tenantClause = `(${tenantClause} AND ${idExpr} = ANY(${pAllowed}))`;
  }

  if (actor.isSuperAdmin) {
    return tenantClause;
  }

  const pUid = pushParam(params, actor.uid);
  const explicitGrant = `EXISTS (SELECT 1 FROM "user_resource_access" ura WHERE ura."user_id" = ${pUid} AND ura."resource_type" = 'course' AND ura."resource_id" = ${idExpr} AND (ura."expires_at" IS NULL OR ura."expires_at" > NOW()))`;
  return `(${tenantClause} OR ${explicitGrant})`;
}

/**
 * Mirrors original SQL `public.can_see_topic(_uid, _tid)`:
 * - Unscoped super-admin sees all
 * - Primary tenant (`admin_name`)
 * - M:N shared tenant (`topic_tenants`)
 * - Explicit per-user grant (`user_resource_access` for topic)
 * - Transitive inheritance from parent course visibility (`courses` / `course_tenants` / course grant)
 * - Respects profile `allowed_topic_ids` narrowing when set (while still honoring explicit grants)
 */
export function buildTopicVisibilitySql(
  actor: ActorContext,
  params: unknown[],
  idExpr = '"topics"."id"',
  adminExpr = '"topics"."admin_name"',
  courseIdExpr = '"topics"."course_id"',
): string {
  if (isUnscopedSuperAdmin(actor)) return 'TRUE';

  const slugs = getEffectiveSlugs(actor);
  const tIds = getEffectiveTenantIds(actor);
  const checks: string[] = [];

  if (slugs.length > 0) {
    const pSlugs = pushParam(params, slugs);
    checks.push(`${adminExpr} = ANY(${pSlugs})`);
  }
  if (tIds.length > 0) {
    const pTids = pushParam(params, tIds);
    checks.push(
      `EXISTS (SELECT 1 FROM "topic_tenants" tt WHERE tt."topic_id" = ${idExpr} AND tt."tenant_id" = ANY(${pTids}))`,
    );
  }

  // Inherit visibility from parent course (primary tenant, course_tenants M:N share, or explicit course grant)
  const parentCourseSql = buildCourseVisibilitySql(actor, params, 'c_vis."id"', 'c_vis."admin_name"');
  checks.push(
    `EXISTS (SELECT 1 FROM "courses" c_vis WHERE c_vis."id" = ${courseIdExpr} AND ${parentCourseSql})`,
  );

  let inheritedClause = checks.length > 0 ? `(${checks.join(' OR ')})` : 'FALSE';

  if (!actor.isSuperAdmin && actor.allowedTopicIds && actor.allowedTopicIds.length > 0) {
    const pAllowed = pushParam(params, actor.allowedTopicIds);
    inheritedClause = `(${inheritedClause} AND ${idExpr} = ANY(${pAllowed}))`;
  }

  if (actor.isSuperAdmin) {
    return inheritedClause;
  }

  const pUid = pushParam(params, actor.uid);
  const explicitGrant = `EXISTS (SELECT 1 FROM "user_resource_access" ura WHERE ura."user_id" = ${pUid} AND ura."resource_type" = 'topic' AND ura."resource_id" = ${idExpr} AND (ura."expires_at" IS NULL OR ura."expires_at" > NOW()))`;
  return `(${inheritedClause} OR ${explicitGrant})`;
}

/**
 * Mirrors original SQL `public.can_see_album(_uid, _aid)`:
 * - Unscoped super-admin sees all
 * - Primary tenant (`admin_name`)
 * - M:N shared tenant (`album_tenants`)
 * - Explicit per-user grant (`user_resource_access` for album)
 */
export function buildAlbumVisibilitySql(
  actor: ActorContext,
  params: unknown[],
  idExpr = '"albums"."id"',
  adminExpr = '"albums"."admin_name"',
): string {
  if (isUnscopedSuperAdmin(actor)) return 'TRUE';

  const slugs = getEffectiveSlugs(actor);
  const tIds = getEffectiveTenantIds(actor);
  const checks: string[] = [];

  if (slugs.length > 0) {
    const pSlugs = pushParam(params, slugs);
    checks.push(`${adminExpr} = ANY(${pSlugs})`);
  }
  if (tIds.length > 0) {
    const pTids = pushParam(params, tIds);
    checks.push(
      `EXISTS (SELECT 1 FROM "album_tenants" at_vis WHERE at_vis."album_id" = ${idExpr} AND at_vis."tenant_id" = ANY(${pTids}))`,
    );
  }
  if (!actor.isSuperAdmin) {
    const pUid = pushParam(params, actor.uid);
    checks.push(
      `EXISTS (SELECT 1 FROM "user_resource_access" ura WHERE ura."user_id" = ${pUid} AND ura."resource_type" = 'album' AND ura."resource_id" = ${idExpr} AND (ura."expires_at" IS NULL OR ura."expires_at" > NOW()))`,
    );
  }

  return checks.length > 0 ? `(${checks.join(' OR ')})` : 'FALSE';
}

/**
 * Mirrors original SQL `public.can_see_media(_uid, _mid)` + `can_view_media_via_podcast`
 * plus transitive album & cinematic canvas inheritance:
 * A user sees a media item if ANY of the following holds:
 *  1. Unscoped super-admin
 *  2. Primary tenant ownership (`admin_name`)
 *  3. M:N tenant share (`media_tenants`)
 *  4. Explicit per-user grant (`user_resource_access` for media)
 *  5. Linked to a visible topic via `topic_media` (Course Editor / Presenter)
 *  6. Linked to a visible topic via `sentence_media_links` (Podcast Player)
 *  7. Contained in a visible shared album via `album_media` (Media Gallery / Slideshow)
 *  8. Placed on a visible course canvas via `canvas_elements` (Cinematic Presenter)
 */
export function buildMediaVisibilitySql(
  actor: ActorContext,
  params: unknown[],
  idExpr = '"media_items"."id"',
  adminExpr = '"media_items"."admin_name"',
): string {
  if (isUnscopedSuperAdmin(actor)) return 'TRUE';

  const slugs = getEffectiveSlugs(actor);
  const tIds = getEffectiveTenantIds(actor);
  const checks: string[] = [];

  if (slugs.length > 0) {
    const pSlugs = pushParam(params, slugs);
    checks.push(`${adminExpr} = ANY(${pSlugs})`);
  }
  if (tIds.length > 0) {
    const pTids = pushParam(params, tIds);
    checks.push(
      `EXISTS (SELECT 1 FROM "media_tenants" mt_vis WHERE mt_vis."media_id" = ${idExpr} AND mt_vis."tenant_id" = ANY(${pTids}))`,
    );
  }
  if (!actor.isSuperAdmin) {
    const pUid = pushParam(params, actor.uid);
    checks.push(
      `EXISTS (SELECT 1 FROM "user_resource_access" ura WHERE ura."user_id" = ${pUid} AND ura."resource_type" = 'media' AND ura."resource_id" = ${idExpr} AND (ura."expires_at" IS NULL OR ura."expires_at" > NOW()))`,
    );
  }

  // Transitive via topic_media (Course / Presenter)
  const tmTopicSql = buildTopicVisibilitySql(actor, params, 'tp_tm."id"', 'tp_tm."admin_name"', 'tp_tm."course_id"');
  checks.push(
    `EXISTS (SELECT 1 FROM "topic_media" tm_vis JOIN "topics" tp_tm ON tp_tm."id" = tm_vis."topic_id" WHERE tm_vis."media_id" = ${idExpr} AND ${tmTopicSql})`,
  );

  // Transitive via sentence_media_links (Podcast Player)
  const smlTopicSql = buildTopicVisibilitySql(
    actor,
    params,
    'tp_sml."id"',
    'tp_sml."admin_name"',
    'tp_sml."course_id"',
  );
  checks.push(
    `EXISTS (SELECT 1 FROM "sentence_media_links" sml_vis JOIN "topics" tp_sml ON tp_sml."id" = sml_vis."topic_id" WHERE sml_vis."media_id" = ${idExpr} AND ${smlTopicSql})`,
  );

  // Transitive via album_media (Shared Albums / Gallery)
  const amAlbumSql = buildAlbumVisibilitySql(actor, params, 'al_am."id"', 'al_am."admin_name"');
  checks.push(
    `EXISTS (SELECT 1 FROM "album_media" am_vis JOIN "albums" al_am ON al_am."id" = am_vis."album_id" WHERE am_vis."media_id" = ${idExpr} AND ${amAlbumSql})`,
  );

  return `(${checks.join(' OR ')})`;
}

const COURSE_CHILD_TABLES = new Set([
  'course_canvases',
  'course_kb_links',
  'canvas_elements',
  'presentation_steps',
  'free_frames',
]);

const TOPIC_CHILD_TABLES = new Set([
  'topic_frames',
  'topic_subframes',
  'topic_media',
  'sentence_media_links',
  'topic_revisions',
  'topic_script_translations',
]);

/**
 * Returns additional parameterized WHERE clauses enforcing row-level visibility on SELECT.
 */
export function buildSelectVisibilityClauses(
  actor: ActorContext,
  tableName: string,
  validColumns: Set<string>,
  params: unknown[],
): string[] {
  // Self-scoped identity / personal tables for non-super-admins
  if (!actor.isSuperAdmin) {
    if (
      tableName === 'profiles' ||
      tableName === 'user_roles' ||
      tableName === 'user_tenants' ||
      tableName === 'user_resource_access' ||
      tableName === 'ai_usage'
    ) {
      const pUid = pushParam(params, actor.uid);
      return [`"user_id" = ${pUid}`];
    }
  }

  if (isUnscopedSuperAdmin(actor)) {
    return [];
  }

  // Primary hierarchical resource tables
  if (tableName === 'courses') {
    return [buildCourseVisibilitySql(actor, params)];
  }
  if (tableName === 'topics') {
    return [buildTopicVisibilitySql(actor, params)];
  }
  if (tableName === 'albums') {
    return [buildAlbumVisibilitySql(actor, params)];
  }
  if (tableName === 'media_items') {
    return [buildMediaVisibilitySql(actor, params)];
  }

  // Sub-resource tables inherit parent visibility
  const tblRef = `"${tableName}"`;
  if (COURSE_CHILD_TABLES.has(tableName) && validColumns.has('course_id')) {
    const cSql = buildCourseVisibilitySql(actor, params, 'c_p."id"', 'c_p."admin_name"');
    return [`EXISTS (SELECT 1 FROM "courses" c_p WHERE c_p."id" = ${tblRef}."course_id" AND ${cSql})`];
  }
  if (TOPIC_CHILD_TABLES.has(tableName) && validColumns.has('topic_id')) {
    const tSql = buildTopicVisibilitySql(actor, params, 'tp_p."id"', 'tp_p."admin_name"', 'tp_p."course_id"');
    return [`EXISTS (SELECT 1 FROM "topics" tp_p WHERE tp_p."id" = ${tblRef}."topic_id" AND ${tSql})`];
  }
  if (tableName === 'album_media' && validColumns.has('album_id')) {
    const aSql = buildAlbumVisibilitySql(actor, params, 'al_p."id"', 'al_p."admin_name"');
    return [`EXISTS (SELECT 1 FROM "albums" al_p WHERE al_p."id" = ${tblRef}."album_id" AND ${aSql})`];
  }

  // Remaining tenant-scoped tables (folders, templates, KB resources, podcast_plays, presets)
  if (TENANT_SCOPED_TABLES.has(tableName) && validColumns.has('admin_name')) {
    const slugs = getEffectiveSlugs(actor);
    if (slugs.length > 0) {
      const pSlugs = pushParam(params, slugs);
      return [`("admin_name" = ANY(${pSlugs}) OR "admin_name" IS NULL)`];
    }
    return ['FALSE'];
  }

  return [];
}

/**
 * Mirrors original SQL `can_write_course`, `can_write_topic`, `can_write_album`, `can_write_media`:
 * Write access requires primary tenant ownership OR M:N shared-tenant membership (NOT mere transitive view access!).
 */
export function buildWriteVisibilityClauses(
  actor: ActorContext,
  tableName: string,
  validColumns: Set<string>,
  params: unknown[],
): string[] {
  if (isUnscopedSuperAdmin(actor)) return [];

  if (!actor.isSuperAdmin && tableName === 'profiles') {
    const pUid = pushParam(params, actor.uid);
    return [`"user_id" = ${pUid}`];
  }

  const slugs = getEffectiveSlugs(actor);
  const tIds = getEffectiveTenantIds(actor);

  const junctionMap: Record<string, { junction: string; fkCol: string }> = {
    courses: { junction: 'course_tenants', fkCol: 'course_id' },
    topics: { junction: 'topic_tenants', fkCol: 'topic_id' },
    albums: { junction: 'album_tenants', fkCol: 'album_id' },
    media_items: { junction: 'media_tenants', fkCol: 'media_id' },
  };

  const jCfg = junctionMap[tableName];
  if (jCfg) {
    const tblRef = `"${tableName}"`;
    const checks: string[] = [];
    if (slugs.length > 0) {
      const pSlugs = pushParam(params, slugs);
      checks.push(`(${tblRef}."admin_name" = ANY(${pSlugs}) OR ${tblRef}."admin_name" IS NULL)`);
    }
    if (tIds.length > 0) {
      const pTids = pushParam(params, tIds);
      checks.push(
        `EXISTS (SELECT 1 FROM "${jCfg.junction}" jw WHERE jw."${jCfg.fkCol}" = ${tblRef}."id" AND jw."tenant_id" = ANY(${pTids}))`,
      );
    }
    return [checks.length > 0 ? `(${checks.join(' OR ')})` : 'FALSE'];
  }

  // Child tables of courses (e.g., course_canvases, canvas_elements, free_frames, presentation_steps)
  // inherit writeability from their parent course (primary tenant OR M:N course_tenants share)
  const tblRef = `"${tableName}"`;
  if (COURSE_CHILD_TABLES.has(tableName) && validColumns.has('course_id')) {
    const cChecks: string[] = [];
    if (slugs.length > 0) {
      const pSlugs = pushParam(params, slugs);
      cChecks.push(`(c_w."admin_name" = ANY(${pSlugs}) OR c_w."admin_name" IS NULL)`);
    }
    if (tIds.length > 0) {
      const pTids = pushParam(params, tIds);
      cChecks.push(
        `EXISTS (SELECT 1 FROM "course_tenants" ct_w WHERE ct_w."course_id" = c_w."id" AND ct_w."tenant_id" = ANY(${pTids}))`,
      );
    }
    if (cChecks.length === 0) return ['FALSE'];
    return [
      `EXISTS (SELECT 1 FROM "courses" c_w WHERE c_w."id" = ${tblRef}."course_id" AND (${cChecks.join(' OR ')}))`,
    ];
  }

  // Child tables of topics (e.g., topic_frames, topic_subframes, topic_media, sentence_media_links)
  // inherit writeability from their parent topic OR its parent course
  if (TOPIC_CHILD_TABLES.has(tableName) && validColumns.has('topic_id')) {
    const tChecks: string[] = [];
    if (slugs.length > 0) {
      const pSlugs = pushParam(params, slugs);
      tChecks.push(`(tp_w."admin_name" = ANY(${pSlugs}) OR tp_w."admin_name" IS NULL)`);
      const pCourseSlugs = pushParam(params, slugs);
      tChecks.push(
        `EXISTS (SELECT 1 FROM "courses" c_tw WHERE c_tw."id" = tp_w."course_id" AND (c_tw."admin_name" = ANY(${pCourseSlugs}) OR c_tw."admin_name" IS NULL))`,
      );
    }
    if (tIds.length > 0) {
      const pTids = pushParam(params, tIds);
      tChecks.push(
        `EXISTS (SELECT 1 FROM "topic_tenants" tt_w WHERE tt_w."topic_id" = tp_w."id" AND tt_w."tenant_id" = ANY(${pTids}))`,
      );
      const pCourseTids = pushParam(params, tIds);
      tChecks.push(
        `EXISTS (SELECT 1 FROM "course_tenants" ct_tw WHERE ct_tw."course_id" = tp_w."course_id" AND ct_tw."tenant_id" = ANY(${pCourseTids}))`,
      );
    }
    if (tChecks.length === 0) return ['FALSE'];
    return [
      `EXISTS (SELECT 1 FROM "topics" tp_w WHERE tp_w."id" = ${tblRef}."topic_id" AND (${tChecks.join(' OR ')}))`,
    ];
  }

  if (TENANT_SCOPED_TABLES.has(tableName) && validColumns.has('admin_name')) {
    if (slugs.length > 0) {
      const pSlugs = pushParam(params, slugs);
      return [`("admin_name" = ANY(${pSlugs}) OR "admin_name" IS NULL)`];
    }
    return ['FALSE'];
  }

  return [];
}

/**
 * Mirrors original Storage RLS migration `20260913184432`:
 * Allows signing/reading a storage object if:
 *  - Unscoped super-admin
 *  - Object folder prefix matches one of the actor's tenants (or scopes)
 *  - Actor uploaded the blob (`media_blobs.owner_uid = actor.uid`)
 *  - Object matches a `media_items` row (or its `.poster.*` thumbnail) that passes `can_see_media`
 *  - Object is referenced as a background on a visible course canvas or topic frame
 */
export async function canActorSeeStoragePath(
  actor: ActorContext,
  bucket: string,
  objectPath: string,
): Promise<boolean> {
  if (isUnscopedSuperAdmin(actor)) return true;

  const effectiveSlugs = getEffectiveSlugs(actor);
  const firstSegment = objectPath.split('/')[0];
  if (firstSegment && effectiveSlugs.includes(firstSegment)) {
    return true;
  }

  // Always allow the original uploader to read back their own blob
  const ownerCheck = await pool.query(
    `SELECT 1 FROM "media_blobs" WHERE "bucket" = $1 AND "storage_path" = $2 AND "owner_uid" = $3 LIMIT 1`,
    [bucket, objectPath, actor.uid],
  );
  if (ownerCheck.rows.length > 0) return true;

  if (bucket !== 'media') {
    return false;
  }

  const params: unknown[] = [objectPath];
  const mediaVis = buildMediaVisibilitySql(actor, params, 'm."id"', 'm."admin_name"');
  const courseVis = buildCourseVisibilitySql(actor, params, 'c_bg."id"', 'c_bg."admin_name"');
  const topicVis = buildTopicVisibilitySql(actor, params, 't_bg."id"', 't_bg."admin_name"', 't_bg."course_id"');
  const sqlQuery = `
    SELECT 1
    FROM "media_items" m
    WHERE (
      m."storage_path" = $1
      OR $1 LIKE (m."storage_path" || '.poster.%')
    )
    AND ${mediaVis}
    UNION ALL
    SELECT 1
    FROM "course_canvases" cc
    JOIN "courses" c_bg ON c_bg."id" = cc."course_id"
    WHERE cc."background_url" LIKE ('%' || $1)
    AND ${courseVis}
    UNION ALL
    SELECT 1
    FROM "topic_frames" tf
    JOIN "topics" t_bg ON t_bg."id" = tf."topic_id"
    WHERE tf."background_url" LIKE ('%' || $1)
    AND ${topicVis}
    LIMIT 1
  `;
  const res = await pool.query(sqlQuery, params);
  return res.rows.length > 0;
}

/**
 * Batch storage visibility check for `/sign-batch` so signing 100 thumbnails stays fast in 1 query.
 */
export async function filterVisibleStoragePaths(
  actor: ActorContext,
  bucket: string,
  cleanPaths: string[],
): Promise<Set<string>> {
  if (cleanPaths.length === 0) return new Set();
  if (isUnscopedSuperAdmin(actor)) return new Set(cleanPaths);

  const allowed = new Set<string>();
  const effectiveSlugs = getEffectiveSlugs(actor);
  const needsDbCheck: string[] = [];

  for (const p of cleanPaths) {
    const firstSeg = p.split('/')[0];
    if (firstSeg && effectiveSlugs.includes(firstSeg)) {
      allowed.add(p);
    } else {
      needsDbCheck.push(p);
    }
  }

  if (needsDbCheck.length === 0) return allowed;

  // Check blobs uploaded directly by this actor first
  const ownedRes = await pool.query(
    `SELECT "storage_path" FROM "media_blobs" WHERE "bucket" = $1 AND "storage_path" = ANY($2) AND "owner_uid" = $3`,
    [bucket, needsDbCheck, actor.uid],
  );
  const remaining: string[] = [];
  const ownedSet = new Set<string>(ownedRes.rows.map((r) => String(r.storage_path)));
  for (const p of needsDbCheck) {
    if (ownedSet.has(p)) {
      allowed.add(p);
    } else if (bucket === 'media') {
      remaining.push(p);
    }
  }

  if (remaining.length === 0) return allowed;

  // Map potential poster paths back to their base storage_path too
  const basePathSet = new Set<string>();
  for (const p of remaining) {
    basePathSet.add(p);
    const posterIdx = p.indexOf('.poster.');
    if (posterIdx > 0) {
      basePathSet.add(p.slice(0, posterIdx));
    }
  }

  const params: unknown[] = [Array.from(basePathSet)];
  const mediaVis = buildMediaVisibilitySql(actor, params, 'm."id"', 'm."admin_name"');
  const res = await pool.query(
    `SELECT DISTINCT m."storage_path" FROM "media_items" m WHERE m."storage_path" = ANY($1) AND ${mediaVis}`,
    params,
  );
  const visibleBases = new Set<string>(res.rows.map((r) => String(r.storage_path)));

  for (const p of remaining) {
    if (visibleBases.has(p)) {
      allowed.add(p);
      continue;
    }
    const posterIdx = p.indexOf('.poster.');
    if (posterIdx > 0 && visibleBases.has(p.slice(0, posterIdx))) {
      allowed.add(p);
    }
  }

  return allowed;
}
