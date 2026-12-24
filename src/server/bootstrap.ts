import { eq, sql, and } from 'drizzle-orm';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { db } from '../db/index.ts';
import {
  tenants,
  profiles,
  user_roles,
  user_tenants,
  super_admin_scopes,
  user_resource_access,
  email_templates,
  watermark_settings,
} from '../db/schema.ts';

export interface ActorContext {
  uid: string;
  email: string;
  displayName: string | null;
  isSuperAdmin: boolean;
  tenantId: string | null;
  tenantSlug: string | null;
  tenantIds: string[];
  tenantSlugs: string[];
  roles: string[];
  rolesByTenant: Record<string, string[]>;
  globalRoles: string[];
  scopes: string[] | null;
  scopeTenantIds: string[] | null;
  allowedCourseIds: string[] | null;
  allowedTopicIds: string[] | null;
  aiCreditsLimit: number | null;
  accessExpiresAt: string | null;
  hasAccessCode: boolean;
  accessVersion: number;
}

const DEFAULT_TENANT_SLUG = 'inkd';
const DEFAULT_TENANT_NAME = 'Kartik Dholakia';
const BOOTSTRAP_SUPER_ADMIN_EMAILS = new Set([
  'illuld76@gmail.com',
  'inkd@kdx.8shield.net',
]);

let defaultsSeeded = false;
let cachedDefaultTenantId: string | null = null;
let defaultsPromise: Promise<{ defaultTenantId: string }> | null = null;

const ACTOR_CACHE_TTL_MS = 15_000;
const actorCache = new Map<string, { actor: ActorContext; expiresAt: number }>();
const bootstrappedUids = new Set<string>();

export function invalidateActorCache(uid?: string): void {
  if (uid) {
    actorCache.delete(uid);
  } else {
    actorCache.clear();
  }
}

export async function ensureSystemDefaults(): Promise<{ defaultTenantId: string }> {
  if (defaultsSeeded && cachedDefaultTenantId) {
    return { defaultTenantId: cachedDefaultTenantId };
  }
  if (defaultsPromise) return defaultsPromise;

  defaultsPromise = (async () => {
    const existing = await db
      .select()
      .from(tenants)
      .where(eq(tenants.slug, DEFAULT_TENANT_SLUG))
      .limit(1);

    let defaultTenantId: string;
    if (existing.length > 0) {
      defaultTenantId = existing[0].id;
    } else {
      const inserted = await db
        .insert(tenants)
        .values({ slug: DEFAULT_TENANT_SLUG, display_name: DEFAULT_TENANT_NAME })
        .onConflictDoNothing({ target: tenants.slug })
        .returning();
      if (inserted.length > 0) {
        defaultTenantId = inserted[0].id;
      } else {
        const refetch = await db
          .select()
          .from(tenants)
          .where(eq(tenants.slug, DEFAULT_TENANT_SLUG))
          .limit(1);
        defaultTenantId = refetch[0].id;
      }
    }

    if (!defaultsSeeded) {
      defaultsSeeded = true;
      try {
        // Seed default watermark settings for default tenant
        await db
          .insert(watermark_settings)
          .values({
            tenant_id: defaultTenantId,
            caption_text: 'inKD · Dr. Kartik Dholakia',
            logo_url: '/inkd-mark.png',
            enabled_existing: false,
            enabled_new: true,
          })
          .onConflictDoNothing({ target: watermark_settings.tenant_id });

        // Seed default global email templates if none exist
        const tplCount = await db
          .select({ c: sql<number>`count(*)::int` })
          .from(email_templates);
        if ((tplCount[0]?.c ?? 0) === 0) {
          await db.insert(email_templates).values([
            {
              tenant_id: null,
              template_key: 'access-otp',
              trigger_event: 'access_request_otp',
              subject: 'Your inKD verification code: {{otp}}',
              body_html:
                '<p>Hi {{firstName}},</p><p>Your verification code is <strong>{{otp}}</strong>. It expires in {{expiresIn}}.</p><p>— inKD Team</p>',
              body_text: 'Hi {{firstName}}, your verification code is {{otp}}. It expires in {{expiresIn}}.',
              placeholders: ['firstName', 'otp', 'expiresIn'],
              enabled: true,
            },
            {
              tenant_id: null,
              template_key: 'access-approved',
              trigger_event: 'access_request_approved',
              subject: 'Your inKD workspace access is ready',
              body_html:
                '<p>Hi {{firstName}},</p><p>Your access request has been approved. Sign in with Google using <strong>{{email}}</strong> to enter your workspace.</p><p>— inKD Team</p>',
              body_text: 'Hi {{firstName}}, your access request has been approved. Sign in with {{email}}.',
              placeholders: ['firstName', 'email', 'tenantName'],
              enabled: true,
            },
            {
              tenant_id: null,
              template_key: 'user-invited',
              trigger_event: 'user_invited',
              subject: 'You have been invited to inKD',
              body_html:
                '<p>Hi {{displayName}},</p><p>You have been invited to join <strong>{{tenantName}}</strong> on inKD. Sign in using {{email}}.</p>',
              body_text: 'Hi {{displayName}}, you have been invited to {{tenantName}} on inKD.',
              placeholders: ['displayName', 'email', 'tenantName'],
              enabled: true,
            },
          ]);
        }
      } catch (err) {
        defaultsSeeded = false;
        console.error('[bootstrap] Failed seeding defaults:', err);
      }
    }

    cachedDefaultTenantId = defaultTenantId;
    return { defaultTenantId };
  })().finally(() => {
    defaultsPromise = null;
  });

  return defaultsPromise;
}

export async function ensureAndLoadActor(decoded: DecodedIdToken): Promise<ActorContext> {
  const uid = decoded.uid;
  const cached = actorCache.get(uid);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.actor;
  }

  // Fast path: once a uid has been bootstrapped in this server lifecycle,
  // just reload their identity without re-running provisioning writes.
  if (bootstrappedUids.has(uid)) {
    const fastActor = await loadActorByUid(uid);
    if (fastActor) {
      actorCache.set(uid, { actor: fastActor, expiresAt: Date.now() + ACTOR_CACHE_TTL_MS });
      return fastActor;
    }
    bootstrappedUids.delete(uid);
  }

  const email = (decoded.email ?? '').trim().toLowerCase();
  const displayName = (decoded.name as string | undefined) ?? null;

  const { defaultTenantId } = await ensureSystemDefaults();

  // Check if an admin pre-invited a profile by email with a placeholder user_id
  let existingByUid = await db
    .select()
    .from(profiles)
    .where(eq(profiles.user_id, uid))
    .limit(1);

  if (existingByUid.length === 0 && email) {
    const invitedProfile = await db
      .select()
      .from(profiles)
      .where(eq(profiles.email, email))
      .limit(1);
    if (invitedProfile.length > 0 && invitedProfile[0].user_id.startsWith('invited:')) {
      const oldUid = invitedProfile[0].user_id;
      await db
        .update(profiles)
        .set({ user_id: uid, display_name: invitedProfile[0].display_name || displayName, updated_at: new Date().toISOString() })
        .where(eq(profiles.id, invitedProfile[0].id));
      await db.update(user_roles).set({ user_id: uid }).where(eq(user_roles.user_id, oldUid));
      await db.update(user_tenants).set({ user_id: uid }).where(eq(user_tenants.user_id, oldUid));
      await db.update(user_resource_access).set({ user_id: uid }).where(eq(user_resource_access.user_id, oldUid));
      existingByUid = await db.select().from(profiles).where(eq(profiles.user_id, uid)).limit(1);
    }
  }

  if (existingByUid.length === 0) {
    await db
      .insert(profiles)
      .values({
        user_id: uid,
        email: email || null,
        display_name: displayName,
        tenant_id: null,
      })
      .onConflictDoUpdate({
        target: profiles.user_id,
        set: {
          email: email || undefined,
          updated_at: new Date().toISOString(),
        },
      });
  }

  // Auto-bootstrap super_admin if no super_admin exists yet OR if email is a designated owner
  const saCountRows = await db
    .select({ c: sql<number>`count(*)::int` })
    .from(user_roles)
    .where(eq(user_roles.role, 'super_admin'));
  const hasAnySuperAdmin = (saCountRows[0]?.c ?? 0) > 0;
  const shouldBootstrapOwner = !hasAnySuperAdmin || (email !== '' && BOOTSTRAP_SUPER_ADMIN_EMAILS.has(email));

  if (shouldBootstrapOwner) {
    const existingRoles = await db
      .select()
      .from(user_roles)
      .where(eq(user_roles.user_id, uid));
    const hasSA = existingRoles.some((r) => r.role === 'super_admin');
    if (!hasSA) {
      await db.insert(user_roles).values({
        user_id: uid,
        role: 'super_admin',
        tenant_id: null,
      });
    }
    const functionalRoles = ['editor', 'media', 'uploader', 'presenter', 'podcast'];
    for (const role of functionalRoles) {
      if (!existingRoles.some((r) => r.role === role)) {
        await db.insert(user_roles).values({
          user_id: uid,
          role,
          tenant_id: defaultTenantId,
        });
      }
    }
    await db
      .update(profiles)
      .set({
        tenant_id: defaultTenantId,
        display_name: existingByUid[0]?.display_name || displayName || DEFAULT_TENANT_NAME,
        updated_at: new Date().toISOString(),
      })
      .where(eq(profiles.user_id, uid));
    await db
      .insert(user_tenants)
      .values({ user_id: uid, tenant_id: defaultTenantId, is_primary: true })
      .onConflictDoUpdate({
        target: [user_tenants.user_id, user_tenants.tenant_id],
        set: { is_primary: true },
      });
  }

  // Load authoritative identity
  const [profRows, roleRows, membershipRows, allTenants, scopeRows] = await Promise.all([
    db.select().from(profiles).where(eq(profiles.user_id, uid)).limit(1),
    db.select().from(user_roles).where(eq(user_roles.user_id, uid)),
    db.select().from(user_tenants).where(eq(user_tenants.user_id, uid)),
    db.select().from(tenants),
    db.select().from(super_admin_scopes).where(eq(super_admin_scopes.user_id, uid)),
  ]);

  const prof = profRows[0] ?? null;
  const slugById = new Map<string, string>(allTenants.map((t) => [t.id, t.slug]));
  const isSuperAdmin = roleRows.some((r) => r.role === 'super_admin');
  const roles = Array.from(new Set(roleRows.filter((r) => r.role !== 'super_admin').map((r) => r.role)));
  const tenantId = prof?.tenant_id ?? null;
  const tenantSlug = tenantId ? slugById.get(tenantId) ?? null : null;

  const memberTenantIds = membershipRows.map((m) => m.tenant_id);
  const tenantIds = Array.from(new Set([...memberTenantIds, ...(tenantId ? [tenantId] : [])]));

  const memberSlugs = membershipRows
    .map((m) => slugById.get(m.tenant_id))
    .filter((s): s is string => Boolean(s));
  const tenantSlugs = Array.from(new Set([...memberSlugs, ...(tenantSlug ? [tenantSlug] : [])]));

  const rolesByTenant: Record<string, string[]> = {};
  const globalRoles: string[] = [];
  for (const r of roleRows) {
    if (r.role === 'super_admin') continue;
    if (!r.tenant_id) {
      globalRoles.push(r.role);
      continue;
    }
    const s = slugById.get(r.tenant_id);
    if (s) {
      (rolesByTenant[s] ??= []).push(r.role);
    }
  }

  const scopeTenantIds =
    isSuperAdmin && scopeRows.length > 0
      ? scopeRows.map((s) => s.tenant_id)
      : null;

  const scopes =
    isSuperAdmin && scopeRows.length > 0
      ? scopeRows.map((s) => slugById.get(s.tenant_id)).filter((s): s is string => Boolean(s))
      : null;

  const actor: ActorContext = {
    uid,
    email: prof?.email ?? email,
    displayName: prof?.display_name ?? displayName,
    isSuperAdmin,
    tenantId,
    tenantSlug,
    tenantIds,
    tenantSlugs,
    roles,
    rolesByTenant,
    globalRoles,
    scopes: scopes && scopes.length > 0 ? scopes : null,
    scopeTenantIds: scopeTenantIds && scopeTenantIds.length > 0 ? scopeTenantIds : null,
    allowedCourseIds: prof?.allowed_course_ids ?? null,
    allowedTopicIds: prof?.allowed_topic_ids ?? null,
    aiCreditsLimit: prof?.ai_credits_limit ?? null,
    accessExpiresAt: prof?.access_expires_at ?? null,
    hasAccessCode: Boolean(prof?.access_code_hash),
    accessVersion: prof?.access_version ?? 1,
  };
  bootstrappedUids.add(uid);
  actorCache.set(uid, { actor, expiresAt: Date.now() + ACTOR_CACHE_TTL_MS });
  return actor;
}

export async function loadActorByUid(uid: string): Promise<ActorContext | null> {
  const cached = actorCache.get(uid);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.actor;
  }
  const [profRows, roleRows, membershipRows, allTenants, scopeRows] = await Promise.all([
    db.select().from(profiles).where(eq(profiles.user_id, uid)).limit(1),
    db.select().from(user_roles).where(eq(user_roles.user_id, uid)),
    db.select().from(user_tenants).where(eq(user_tenants.user_id, uid)),
    db.select().from(tenants),
    db.select().from(super_admin_scopes).where(eq(super_admin_scopes.user_id, uid)),
  ]);

  const prof = profRows[0];
  if (!prof) return null;

  const slugById = new Map<string, string>(allTenants.map((t) => [t.id, t.slug]));
  const isSuperAdmin = roleRows.some((r) => r.role === 'super_admin');
  const roles = Array.from(new Set(roleRows.filter((r) => r.role !== 'super_admin').map((r) => r.role)));
  const tenantId = prof.tenant_id ?? null;
  const tenantSlug = tenantId ? slugById.get(tenantId) ?? null : null;

  const memberTenantIds = membershipRows.map((m) => m.tenant_id);
  const tenantIds = Array.from(new Set([...memberTenantIds, ...(tenantId ? [tenantId] : [])]));

  const memberSlugs = membershipRows
    .map((m) => slugById.get(m.tenant_id))
    .filter((s): s is string => Boolean(s));
  const tenantSlugs = Array.from(new Set([...memberSlugs, ...(tenantSlug ? [tenantSlug] : [])]));

  const rolesByTenant: Record<string, string[]> = {};
  const globalRoles: string[] = [];
  for (const r of roleRows) {
    if (r.role === 'super_admin') continue;
    if (!r.tenant_id) {
      globalRoles.push(r.role);
      continue;
    }
    const s = slugById.get(r.tenant_id);
    if (s) {
      (rolesByTenant[s] ??= []).push(r.role);
    }
  }

  const scopeTenantIds =
    isSuperAdmin && scopeRows.length > 0 ? scopeRows.map((s) => s.tenant_id) : null;
  const scopes =
    isSuperAdmin && scopeRows.length > 0
      ? scopeRows.map((s) => slugById.get(s.tenant_id)).filter((s): s is string => Boolean(s))
      : null;

  const actor: ActorContext = {
    uid,
    email: prof.email ?? '',
    displayName: prof.display_name ?? null,
    isSuperAdmin,
    tenantId,
    tenantSlug,
    tenantIds,
    tenantSlugs,
    roles,
    rolesByTenant,
    globalRoles,
    scopes: scopes && scopes.length > 0 ? scopes : null,
    scopeTenantIds: scopeTenantIds && scopeTenantIds.length > 0 ? scopeTenantIds : null,
    allowedCourseIds: prof.allowed_course_ids ?? null,
    allowedTopicIds: prof.allowed_topic_ids ?? null,
    aiCreditsLimit: prof.ai_credits_limit ?? null,
    accessExpiresAt: prof.access_expires_at ?? null,
    hasAccessCode: Boolean(prof.access_code_hash),
    accessVersion: prof.access_version ?? 1,
  };
  actorCache.set(uid, { actor, expiresAt: Date.now() + ACTOR_CACHE_TTL_MS });
  return actor;
}

export async function logAudit(
  actor: { uid: string; email?: string | null },
  action: string,
  targetType: string | null,
  targetId: string | null,
  details: Record<string, unknown> = {},
): Promise<void> {
  try {
    const { audit_log } = await import('../db/schema.ts');
    await db.insert(audit_log).values({
      actor_id: actor.uid,
      actor_email: actor.email ?? null,
      action,
      target_type: targetType,
      target_id: targetId,
      details,
    });
  } catch (err) {
    console.error('[audit] insert failed:', err);
  }
}

export async function ensureTenantMembership(userId: string, tenantId: string | null): Promise<void> {
  await db
    .update(user_tenants)
    .set({ is_primary: false })
    .where(eq(user_tenants.user_id, userId));
  if (tenantId) {
    await db
      .insert(user_tenants)
      .values({ user_id: userId, tenant_id: tenantId, is_primary: true })
      .onConflictDoUpdate({
        target: [user_tenants.user_id, user_tenants.tenant_id],
        set: { is_primary: true },
      });
  }
}

export async function hasTenantAccess(actor: ActorContext, slug: string | null | undefined): Promise<boolean> {
  if (actor.isSuperAdmin) {
    if (!actor.scopes || actor.scopes.length === 0) return true;
    return !slug || actor.scopes.includes(slug);
  }
  if (!slug) return actor.tenantSlugs.length > 0;
  return actor.tenantSlugs.includes(slug);
}

export async function hasAnyRoleForActor(actor: ActorContext, required: string[]): Promise<boolean> {
  if (actor.isSuperAdmin) return true;
  return required.some((r) => actor.roles.includes(r));
}

export async function checkAndIncrementRateLimit(
  userId: string,
  action: string,
  maxPerMinute = 30,
): Promise<boolean> {
  const { rate_limit } = await import('../db/schema.ts');
  const oneMinuteAgo = new Date(Date.now() - 60_000).toISOString();
  const existing = await db
    .select()
    .from(rate_limit)
    .where(and(eq(rate_limit.user_id, userId), eq(rate_limit.action, action)))
    .limit(1);

  if (existing.length === 0) {
    await db.insert(rate_limit).values({
      user_id: userId,
      action,
      count: 1,
      window_start: new Date().toISOString(),
    });
    return true;
  }

  const row = existing[0];
  if (row.window_start < oneMinuteAgo) {
    await db
      .update(rate_limit)
      .set({ count: 1, window_start: new Date().toISOString() })
      .where(eq(rate_limit.id, row.id));
    return true;
  }

  if (row.count >= maxPerMinute) {
    return false;
  }

  await db
    .update(rate_limit)
    .set({ count: row.count + 1 })
    .where(eq(rate_limit.id, row.id));
  return true;
}

export async function checkAndIncrementAiUsage(
  actor: ActorContext,
): Promise<{ allowed: boolean; used: number; limit: number | null; month: string }> {
  const { ai_usage } = await import('../db/schema.ts');
  const now = new Date();
  const month = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
  const limit = actor.isSuperAdmin ? null : actor.aiCreditsLimit;

  const existing = await db
    .select()
    .from(ai_usage)
    .where(and(eq(ai_usage.user_id, actor.uid), eq(ai_usage.month, month)))
    .limit(1);

  const current = existing[0]?.count ?? 0;
  if (limit !== null && current >= limit) {
    return { allowed: false, used: current, limit, month };
  }

  if (existing.length === 0) {
    await db
      .insert(ai_usage)
      .values({ user_id: actor.uid, month, count: 1, updated_at: now.toISOString() })
      .onConflictDoUpdate({
        target: [ai_usage.user_id, ai_usage.month],
        set: { count: sql`${ai_usage.count} + 1`, updated_at: now.toISOString() },
      });
    return { allowed: true, used: 1, limit, month };
  }

  await db
    .update(ai_usage)
    .set({ count: current + 1, updated_at: now.toISOString() })
    .where(eq(ai_usage.id, existing[0].id));
  return { allowed: true, used: current + 1, limit, month };
}
