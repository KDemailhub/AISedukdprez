// One-off, resumable migration: copies media files that live in a previous
// backend project into this project's `media` bucket, then rewrites the row.
//
// Rules baked in:
//  - copy is VERIFIED (object exists + byte length matches source) BEFORE the row is rewritten
//  - never overwrites an existing object (upsert:false)
//  - never deletes anything except a partial object this run just created
//  - work list is derived every run, so it is idempotent and resumable
import { createClient } from 'npm:@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

const BUCKET = 'media';
const CONCURRENCY = 6;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  const admin = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  );

  // super-admin only (or the one-off operator job token)
  const jobToken = Deno.env.get('MEDIA_MIGRATION_TOKEN');
  const presented = req.headers.get('x-migration-token');
  if (!jobToken || presented !== jobToken) {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader?.startsWith('Bearer ')) return json({ error: 'Unauthorized' }, 401);
    const { data: authData } = await admin.auth.getUser(authHeader.slice(7).trim());
    if (!authData?.user) return json({ error: 'Unauthorized' }, 401);
    const { data: roles } = await admin.from('user_roles').select('role').eq('user_id', authData.user.id);
    if (!(roles ?? []).some((r: any) => r.role === 'super_admin')) return json({ error: 'Forbidden' }, 403);
  }

  const body = await req.json().catch(() => ({}));
  const limit: number = Math.min(Number(body.limit ?? 40), 60);
  const dryRun: boolean = body.dryRun === true;

  // ---- derive the work list: live rows whose storage_path has no object ----
  const { data: work, error: workErr } = await admin.rpc('legacy_media_to_migrate', { _limit: limit });
  if (workErr) return json({ error: workErr.message }, 500);
  const rows = (work ?? []) as Array<{
    id: string; user_id: string; admin_name: string; storage_path: string; public_url: string;
  }>;
  if (dryRun) return json({ dryRun: true, pending: rows.length, sample: rows.slice(0, 3) });

  const publicBase = `${Deno.env.get('SUPABASE_URL')}/storage/v1/object/public/${BUCKET}/`;
  const results: any[] = [];

  const runOne = async (row: typeof rows[number]) => {
    const basename = decodeURIComponent(row.storage_path.split('/').pop() ?? '');
    const target = `${row.admin_name ?? 'kdx'}/${row.user_id}/${basename}`;
    try {
      if (!row.public_url) throw new Error('no source url');

      const res = await fetch(row.public_url);
      if (!res.ok) throw new Error(`source HTTP ${res.status}`);
      const bytes = new Uint8Array(await res.arrayBuffer());
      const contentType = res.headers.get('content-type') ?? 'application/octet-stream';
      if (bytes.byteLength === 0) throw new Error('source empty');

      const { error: upErr } = await admin.storage
        .from(BUCKET)
        .upload(target, bytes, { contentType, upsert: false });
      if (upErr) throw new Error(`upload: ${upErr.message}`);

      // verify: object exists and size matches
      const dir = target.slice(0, target.lastIndexOf('/'));
      const { data: listed, error: listErr } = await admin.storage
        .from(BUCKET).list(dir, { search: basename, limit: 100 });
      if (listErr) throw new Error(`verify list: ${listErr.message}`);
      const found = (listed ?? []).find((o: any) => o.name === basename);
      const size = found?.metadata?.size;
      if (!found) throw new Error('verify: object not found after upload');
      if (typeof size === 'number' && size !== bytes.byteLength) {
        await admin.storage.from(BUCKET).remove([target]); // only the partial file we just wrote
        throw new Error(`verify: size ${size} != ${bytes.byteLength}`);
      }

      // rewrite the row only now, guarded on the old path
      const { data: updated, error: updErr } = await admin
        .from('media_items')
        .update({
          storage_path: target,
          public_url: publicBase + target.split('/').map(encodeURIComponent).join('/'),
          file_missing: false,
          file_missing_checked_at: new Date().toISOString(),
        })
        .eq('id', row.id)
        .eq('storage_path', row.storage_path)
        .select('id');
      if (updErr) throw new Error(`row update: ${updErr.message}`);
      if (!updated || updated.length === 0) throw new Error('row update affected 0 rows');

      results.push({ id: row.id, ok: true, target, bytes: bytes.byteLength });
    } catch (e) {
      results.push({ id: row.id, ok: false, target, error: e instanceof Error ? e.message : String(e) });
    }
  };

  for (let i = 0; i < rows.length; i += CONCURRENCY) {
    await Promise.all(rows.slice(i, i + CONCURRENCY).map(runOne));
  }

  const copied = results.filter((r) => r.ok).length;
  return json({
    attempted: rows.length,
    copied,
    failed: results.length - copied,
    failures: results.filter((r) => !r.ok),
  });
});
