// manage-users — Super-admin user/tenant/role management on Lovable Cloud.
// Auth: requires a valid Supabase JWT belonging to a user with the
// `super_admin` role (checked via the `is_super_admin` SQL helper).
//
// Supported actions:
//   list, list_tenants, tenant_detail, create_tenant, update_tenant, delete_tenant,
//   invite (sends magic link), create (legacy: email+password),
//   update, delete,
//   tenant_list_resources, tenant_attach_resource, tenant_detach_resource,
//   user_access_grant, user_access_revoke

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "*",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

type Admin = ReturnType<typeof createClient>;

async function audit(
  admin: Admin,
  actor: { id: string; email?: string },
  action: string,
  target_type: string | null,
  target_id: string | null,
  details: Record<string, unknown> = {},
) {
  try {
    await admin.from("audit_log").insert({
      actor_id: actor.id,
      actor_email: actor.email ?? null,
      action,
      target_type,
      target_id,
      details,
    });
  } catch (e) {
    console.error("[audit] insert failed", e);
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const authHeader = req.headers.get("Authorization") || "";
    const token = authHeader.replace(/^Bearer\s+/i, "");
    if (!token) return json({ error: "Missing Authorization header" }, 401);

    const admin = createClient(SUPABASE_URL, SERVICE_KEY);
    const { data: userRes, error: userErr } = await admin.auth.getUser(token);
    if (userErr || !userRes?.user) return json({ error: "Invalid session" }, 401);
    const caller = userRes.user;

    const { data: isSA, error: saErr } = await admin.rpc("is_super_admin", { _uid: caller.id });
    if (saErr) return json({ error: saErr.message }, 500);
    if (!isSA) return json({ error: "Unauthorized: SuperAdmin access required" }, 403);

    const body = await req.json().catch(() => ({}));
    const action = body?.action as string;

    switch (action) {
      case "list": {
        const { data: list, error } = await admin.auth.admin.listUsers({ page: 1, perPage: 200 });
        if (error) throw error;

        const ids = list.users.map((u) => u.id);
        const safeIds = ids.length ? ids : ["00000000-0000-0000-0000-000000000000"];
        const [{ data: profiles }, { data: roles }, { data: tenants }] = await Promise.all([
          admin.from("profiles").select("user_id,email,display_name,tenant_id,ai_credits_limit,allowed_course_ids,allowed_topic_ids").in("user_id", safeIds),
          admin.from("user_roles").select("user_id,role,tenant_id").in("user_id", safeIds),
          admin.from("tenants").select("id,slug,display_name").order("display_name"),
        ]);

        const profByUser = new Map((profiles ?? []).map((p: any) => [p.user_id, p]));
        const tenantById = new Map((tenants ?? []).map((t: any) => [t.id, t]));
        const rolesByUser = new Map<string, string[]>();
        (roles ?? []).forEach((r: any) => {
          const arr = rolesByUser.get(r.user_id) ?? [];
          arr.push(r.role);
          rolesByUser.set(r.user_id, arr);
        });

        const users = list.users.map((u) => {
          const p: any = profByUser.get(u.id) ?? null;
          const tenant = p?.tenant_id ? tenantById.get(p.tenant_id) : null;
          const r = rolesByUser.get(u.id) ?? [];
          return {
            id: u.id,
            email: u.email,
            display_name: p?.display_name ?? null,
            created_at: u.created_at,
            last_sign_in_at: u.last_sign_in_at,
            email_confirmed_at: u.email_confirmed_at,
            tenant_id: p?.tenant_id ?? null,
            tenant_slug: tenant?.slug ?? null,
            tenant_display_name: tenant?.display_name ?? null,
            is_super_admin: r.includes("super_admin"),
            roles: r.filter((x) => x !== "super_admin"),
            ai_credits_limit: p?.ai_credits_limit ?? null,
            allowed_course_ids: p?.allowed_course_ids ?? null,
            allowed_topic_ids: p?.allowed_topic_ids ?? null,
            mfa_enabled: Array.isArray((u as any).factors)
              && (u as any).factors.some((f: any) => f?.status === "verified"),
          };
        });
        return json({ users, tenants: tenants ?? [] });
      }

      case "list_tenants": {
        const { data, error } = await admin.from("tenants").select("id,slug,display_name").order("display_name");
        if (error) throw error;
        return json({ tenants: data });
      }

      case "create_tenant": {
        const { slug, display_name } = body;
        if (!slug || !display_name) return json({ error: "slug and display_name required" }, 400);
        const cleanSlug = String(slug).toLowerCase().trim().replace(/[^a-z0-9-]/g, "-");
        const { data, error } = await admin.from("tenants").insert({ slug: cleanSlug, display_name }).select().single();
        if (error) throw error;
        await audit(admin, caller, "tenant.create", "tenant", data.id, { slug: cleanSlug, display_name });
        return json({ tenant: data });
      }

      case "update_tenant": {
        const { tenantId, slug, display_name } = body;
        if (!tenantId) return json({ error: "tenantId required" }, 400);
        const patch: Record<string, unknown> = {};
        if (display_name !== undefined) patch.display_name = display_name;
        if (slug !== undefined) patch.slug = String(slug).toLowerCase().trim().replace(/[^a-z0-9-]/g, "-");
        if (!Object.keys(patch).length) return json({ error: "Nothing to update" }, 400);
        const { data, error } = await admin.from("tenants").update(patch).eq("id", tenantId).select().single();
        if (error) return json({ error: error.message }, 400);
        await audit(admin, caller, "tenant.update", "tenant", tenantId, patch);
        return json({ tenant: data });
      }

      case "tenant_detail": {
        const { tenantId } = body;
        if (!tenantId) return json({ error: "tenantId required" }, 400);
        const { data: tenant, error: tErr } = await admin.from("tenants").select("id,slug,display_name").eq("id", tenantId).maybeSingle();
        if (tErr || !tenant) return json({ error: tErr?.message || "Tenant not found" }, 404);

        // Members: users in user_tenants for this tenant (Phase 2 M:N).
        const { data: memberships } = await admin.from("user_tenants")
          .select("user_id,is_primary").eq("tenant_id", tenantId);
        const memberIds = (memberships ?? []).map((m: any) => m.user_id);
        const { data: profs } = memberIds.length
          ? await admin.from("profiles").select("user_id,email,display_name").in("user_id", memberIds)
          : { data: [] as any[] };
        const safeIds = memberIds.length ? memberIds : ["00000000-0000-0000-0000-000000000000"];
        const { data: roleRows } = await admin.from("user_roles").select("user_id,role").in("user_id", safeIds);
        const rolesByUser = new Map<string, string[]>();
        (roleRows ?? []).forEach((r: any) => {
          const arr = rolesByUser.get(r.user_id) ?? [];
          arr.push(r.role);
          rolesByUser.set(r.user_id, arr);
        });
        const members = (profs ?? []).map((p: any) => ({
          user_id: p.user_id,
          email: p.email,
          display_name: p.display_name,
          roles: (rolesByUser.get(p.user_id) ?? []).filter((r) => r !== "super_admin"),
          is_super_admin: (rolesByUser.get(p.user_id) ?? []).includes("super_admin"),
        }));

        // Catalog counts via M:N junctions (course_tenants / topic_tenants / …).
        const [c, m, t, a] = await Promise.all([
          admin.from("course_tenants").select("course_id", { count: "exact", head: true }).eq("tenant_id", tenantId),
          admin.from("media_tenants").select("media_id", { count: "exact", head: true }).eq("tenant_id", tenantId),
          admin.from("topic_tenants").select("topic_id", { count: "exact", head: true }).eq("tenant_id", tenantId),
          admin.from("album_tenants").select("album_id", { count: "exact", head: true }).eq("tenant_id", tenantId),
        ]);
        return json({
          tenant,
          members,
          catalog: {
            courses: c.count ?? 0,
            media: m.count ?? 0,
            topics: t.count ?? 0,
            albums: a.count ?? 0,
          },
        });
      }

      case "delete_tenant": {
        const { tenantId } = body;
        if (!tenantId) return json({ error: "tenantId required" }, 400);
        const { data: usersWith } = await admin.from("user_tenants").select("user_id").eq("tenant_id", tenantId).limit(1);
        if (usersWith && usersWith.length) return json({ error: "Tenant still has users — reassign them first" }, 400);
        const { error } = await admin.from("tenants").delete().eq("id", tenantId);
        if (error) throw error;
        await audit(admin, caller, "tenant.delete", "tenant", tenantId, {});
        return json({ ok: true });
      }

      case "invite": {
        // Preferred path: emails the user a magic link to set their own password.
        const { email, display_name, tenant_id, roles = [], is_super_admin = false, ai_credits_limit = null, allowed_course_ids = null, allowed_topic_ids = null } = body;
        if (!email) return json({ error: "email required" }, 400);
        const cleanEmail = String(email).trim().toLowerCase();

        const { data: invited, error: iErr } = await admin.auth.admin.inviteUserByEmail(cleanEmail, {
          data: { display_name: display_name || undefined },
        });
        if (iErr || !invited?.user) return json({ error: iErr?.message || "Failed to invite user" }, 400);

        await admin.from("profiles").upsert({
          user_id: invited.user.id,
          email: cleanEmail,
          display_name: display_name || null,
          tenant_id: tenant_id || null,
          ai_credits_limit,
          allowed_course_ids,
          allowed_topic_ids,
        }, { onConflict: "user_id" });
        await syncRoles(admin, invited.user.id, tenant_id || null, roles, is_super_admin);
        await syncPrimaryTenant(admin, invited.user.id, tenant_id || null);
        await audit(admin, caller, "user.invite", "user", invited.user.id, { email: cleanEmail, roles, is_super_admin, tenant_id });
        return json({ user: { id: invited.user.id, email: cleanEmail }, invited: true });
      }

      case "create": {
        // Legacy path: create with explicit password (kept for direct admin-set credentials).
        const { email, password, display_name, tenant_id, roles = [], is_super_admin = false, ai_credits_limit = null, allowed_course_ids = null, allowed_topic_ids = null } = body;
        if (!email || !password) return json({ error: "email and password required" }, 400);
        const { data: created, error: cErr } = await admin.auth.admin.createUser({
          email: String(email).trim().toLowerCase(),
          password,
          email_confirm: true,
          user_metadata: { display_name: display_name || undefined },
        });
        if (cErr || !created.user) return json({ error: cErr?.message || "Failed to create user" }, 400);

        await admin.from("profiles").upsert({
          user_id: created.user.id,
          email: created.user.email,
          display_name: display_name || null,
          tenant_id: tenant_id || null,
          ai_credits_limit,
          allowed_course_ids,
          allowed_topic_ids,
        }, { onConflict: "user_id" });
        await syncRoles(admin, created.user.id, tenant_id || null, roles, is_super_admin);
        await syncPrimaryTenant(admin, created.user.id, tenant_id || null);
        await audit(admin, caller, "user.create", "user", created.user.id, { email: created.user.email, roles, is_super_admin, tenant_id });
        return json({ user: { id: created.user.id, email: created.user.email } });
      }

      case "update": {
        const { userId, email, password, display_name, tenant_id, roles, is_super_admin, ai_credits_limit, allowed_course_ids, allowed_topic_ids } = body;
        if (!userId) return json({ error: "userId required" }, 400);

        const authPatch: Record<string, unknown> = {};
        if (email) authPatch.email = String(email).trim().toLowerCase();
        if (password) authPatch.password = password;
        if (Object.keys(authPatch).length) {
          const { error } = await admin.auth.admin.updateUserById(userId, authPatch);
          if (error) return json({ error: error.message }, 400);
        }

        const profilePatch: Record<string, unknown> = {};
        if (display_name !== undefined) profilePatch.display_name = display_name || null;
        if (tenant_id !== undefined) profilePatch.tenant_id = tenant_id || null;
        if (ai_credits_limit !== undefined) profilePatch.ai_credits_limit = ai_credits_limit;
        if (allowed_course_ids !== undefined) profilePatch.allowed_course_ids = allowed_course_ids;
        if (allowed_topic_ids !== undefined) profilePatch.allowed_topic_ids = allowed_topic_ids;
        if (email) profilePatch.email = String(email).trim().toLowerCase();
        if (Object.keys(profilePatch).length) {
          const { error } = await admin.from("profiles").update(profilePatch).eq("user_id", userId);
          if (error) return json({ error: error.message }, 400);
        }

        // PARTIAL-UPDATE CONTRACT: an absent field is NOT an empty set.
        // `roles` only ever rewrites functional roles; `is_super_admin` only ever
        // rewrites the super_admin grant. Omitting either leaves it untouched.
        if (roles !== undefined || is_super_admin !== undefined || tenant_id !== undefined) {
          const { data: prof } = await admin.from("profiles").select("tenant_id").eq("user_id", userId).maybeSingle();
          const effTenant = tenant_id !== undefined ? (tenant_id || null) : (prof?.tenant_id ?? null);
          if (roles !== undefined) {
            const bad = (roles as string[]).filter((r) => !ASSIGNABLE_ROLES.includes(r));
            if (bad.length) return json({ error: `Unassignable role(s): ${bad.join(", ")}` }, 400);
            await setFunctionalRoles(admin, userId, effTenant, roles as string[]);
          } else if (tenant_id !== undefined) {
            // Retag existing functional roles onto the new tenant without dropping any.
            await admin.from("user_roles").update({ tenant_id: effTenant })
              .eq("user_id", userId).neq("role", "super_admin");
          }
          if (is_super_admin !== undefined) {
            await setSuperAdmin(admin, userId, !!is_super_admin);
          }
        }
        if (tenant_id !== undefined) {
          await syncPrimaryTenant(admin, userId, tenant_id || null);
        }

        await audit(admin, caller, "user.update", "user", userId, {
          email_changed: !!email,
          password_changed: !!password,
          roles_changed: roles !== undefined,
          super_admin_changed: is_super_admin !== undefined,
          tenant_changed: tenant_id !== undefined,
        });
        return json({ ok: true });
      }

      case "delete": {
        const { userId } = body;
        if (!userId) return json({ error: "userId required" }, 400);
        if (userId === caller.id) return json({ error: "Cannot delete yourself" }, 400);
        const { data: prof } = await admin.from("profiles").select("email").eq("user_id", userId).maybeSingle();
        const { error } = await admin.auth.admin.deleteUser(userId);
        if (error) return json({ error: error.message }, 400);
        await admin.from("user_roles").delete().eq("user_id", userId);
        await admin.from("profiles").delete().eq("user_id", userId);
        await audit(admin, caller, "user.delete", "user", userId, { email: (prof as any)?.email ?? null });
        return json({ ok: true });
      }

      case "tenant_list_resources": {
        // { tenantId, kind: 'course'|'topic'|'album'|'media', q?: string }
        const { tenantId, kind, q } = body;
        if (!tenantId || !kind) return json({ error: "tenantId and kind required" }, 400);
        const cfg = RESOURCE_CFG[kind as keyof typeof RESOURCE_CFG];
        if (!cfg) return json({ error: "invalid kind" }, 400);

        const { data: attachedRows } = await admin.from(cfg.junction).select(cfg.fkCol).eq("tenant_id", tenantId);
        const attachedIds = new Set((attachedRows ?? []).map((r: any) => r[cfg.fkCol]));

        let baseQ = admin.from(cfg.table).select(`id,${cfg.titleCol},admin_name`).order(cfg.titleCol).limit(500);
        if (q && String(q).trim()) baseQ = baseQ.ilike(cfg.titleCol, `%${String(q).trim()}%`);
        const { data: all, error } = await baseQ;
        if (error) return json({ error: error.message }, 500);

        const attached: any[] = [];
        const available: any[] = [];
        for (const row of all ?? []) {
          const item = { id: (row as any).id, title: (row as any)[cfg.titleCol], admin_name: (row as any).admin_name };
          if (attachedIds.has(item.id)) attached.push(item); else available.push(item);
        }
        return json({ attached, available });
      }

      case "tenant_attach_resource": {
        const { tenantId, kind, resourceId } = body;
        if (!tenantId || !kind || !resourceId) return json({ error: "tenantId, kind, resourceId required" }, 400);
        const cfg = RESOURCE_CFG[kind as keyof typeof RESOURCE_CFG];
        if (!cfg) return json({ error: "invalid kind" }, 400);
        const { error } = await admin.from(cfg.junction).upsert(
          { [cfg.fkCol]: resourceId, tenant_id: tenantId },
          { onConflict: `${cfg.fkCol},tenant_id` },
        );
        if (error) return json({ error: error.message }, 400);
        await audit(admin, caller, "tenant.attach_resource", kind, resourceId, { tenantId });
        return json({ ok: true });
      }

      case "tenant_detach_resource": {
        const { tenantId, kind, resourceId } = body;
        if (!tenantId || !kind || !resourceId) return json({ error: "tenantId, kind, resourceId required" }, 400);
        const cfg = RESOURCE_CFG[kind as keyof typeof RESOURCE_CFG];
        if (!cfg) return json({ error: "invalid kind" }, 400);
        const { error } = await admin.from(cfg.junction).delete()
          .eq(cfg.fkCol, resourceId).eq("tenant_id", tenantId);
        if (error) return json({ error: error.message }, 400);
        await audit(admin, caller, "tenant.detach_resource", kind, resourceId, { tenantId });
        return json({ ok: true });
      }

      case "user_access_list": {
        const { userId } = body;
        if (!userId) return json({ error: "userId required" }, 400);
        const { data, error } = await admin.from("user_resource_access")
          .select("resource_type,resource_id").eq("user_id", userId);
        if (error) return json({ error: error.message }, 500);
        return json({ grants: data ?? [] });
      }

      case "user_access_grant": {
        const { userId, resourceType, resourceId } = body;
        if (!userId || !resourceType || !resourceId) return json({ error: "userId, resourceType, resourceId required" }, 400);
        if (!["course", "topic", "album", "media"].includes(resourceType)) return json({ error: "invalid resourceType" }, 400);
        const { error } = await admin.from("user_resource_access").upsert(
          { user_id: userId, resource_type: resourceType, resource_id: resourceId },
          { onConflict: "user_id,resource_type,resource_id" },
        );
        if (error) return json({ error: error.message }, 400);
        await audit(admin, caller, "user.access_grant", resourceType, resourceId, { userId });
        return json({ ok: true });
      }

      case "user_access_revoke": {
        const { userId, resourceType, resourceId } = body;
        if (!userId || !resourceType || !resourceId) return json({ error: "userId, resourceType, resourceId required" }, 400);
        const { error } = await admin.from("user_resource_access").delete()
          .eq("user_id", userId).eq("resource_type", resourceType).eq("resource_id", resourceId);
        if (error) return json({ error: error.message }, 400);
        await audit(admin, caller, "user.access_revoke", resourceType, resourceId, { userId });
        return json({ ok: true });
      }

      default:
        return json({ error: `Unknown action: ${action}` }, 400);
    }
  } catch (err: any) {
    return json({ error: err?.message || "Internal error" }, 500);
  }
});

const RESOURCE_CFG = {
  course: { table: "courses", junction: "course_tenants", fkCol: "course_id", titleCol: "title" },
  topic:  { table: "topics",  junction: "topic_tenants",  fkCol: "topic_id",  titleCol: "title" },
  album:  { table: "albums",  junction: "album_tenants",  fkCol: "album_id",  titleCol: "name" },
  media:  { table: "media_items", junction: "media_tenants", fkCol: "media_id", titleCol: "display_name" },
} as const;

// Roles a super-admin may assign through this API. `admin` is intentionally
// excluded: it is referenced by zero RLS policies and zero app checks, so
// granting it would be a no-op that looks like a privilege.
const ASSIGNABLE_ROLES = ["editor", "media", "uploader", "presenter", "podcast"];

/** Replace ONLY the functional (non-super_admin) roles. Never touches super_admin. */
async function setFunctionalRoles(admin: Admin, userId: string, tenantId: string | null, roles: string[]) {
  const wanted = [...new Set(roles.filter((r) => ASSIGNABLE_ROLES.includes(r)))];
  const { error: delErr } = await admin.from("user_roles").delete()
    .eq("user_id", userId).neq("role", "super_admin");
  if (delErr) throw delErr;
  if (wanted.length) {
    const { error } = await admin.from("user_roles").insert(
      wanted.map((role) => ({ user_id: userId, role, tenant_id: tenantId })),
    );
    if (error) throw error;
  }
}

/** Grant or revoke ONLY super_admin. Never touches functional roles. */
async function setSuperAdmin(admin: Admin, userId: string, isSuper: boolean) {
  if (isSuper) {
    // UNIQUE is (user_id, role, tenant_id) and tenant_id is NULL here, so NULLs
    // are distinct — upsert cannot dedupe. Check-then-insert instead.
    const { data: existing } = await admin.from("user_roles")
      .select("id").eq("user_id", userId).eq("role", "super_admin").maybeSingle();
    if (!existing) {
      const { error } = await admin.from("user_roles")
        .insert({ user_id: userId, role: "super_admin", tenant_id: null });
      if (error) throw error;
    }
  } else {
    const { error } = await admin.from("user_roles").delete()
      .eq("user_id", userId).eq("role", "super_admin");
    if (error) throw error;
  }
}

/** Full (re)assignment — only for create/invite, where absent means "none yet". */
async function syncRoles(admin: Admin, userId: string, tenantId: string | null, roles: string[], isSuper: boolean) {
  await setFunctionalRoles(admin, userId, tenantId, roles);
  await setSuperAdmin(admin, userId, isSuper);
}

/**
 * Ensure the user_tenants row exists (Phase 2 M:N model). Legacy code still
 * writes profiles.tenant_id as the primary tenant; we mirror that as an
 * `is_primary` row here so the new RLS helpers (user_in_tenant / can_see_*)
 * grant visibility without a client-side migration.
 */
async function syncPrimaryTenant(admin: Admin, userId: string, tenantId: string | null) {
  // Reset primary flag on all rows for this user, then upsert the primary.
  await admin.from("user_tenants").update({ is_primary: false }).eq("user_id", userId);
  if (tenantId) {
    await admin.from("user_tenants").upsert(
      { user_id: userId, tenant_id: tenantId, is_primary: true },
      { onConflict: "user_id,tenant_id" },
    );
  }
}
