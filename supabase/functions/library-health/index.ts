// Read-only library health report for super-admins.
//
// Deliberately has NO delete action of any kind: the media bucket is
// irreplaceable and a missing file is a record worth keeping, not a deletion.
import { createClient } from 'npm:@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

const BUCKET = 'media';

/** Recursively list every object in the bucket (Storage lists one level at a time). */
async function listAll(admin: ReturnType<typeof createClient>, prefix = ''): Promise<string[]> {
  const out: string[] = [];
  let offset = 0;
  // eslint-disable-next-line no-constant-condition
  while (true) {
    const { data, error } = await admin.storage.from(BUCKET).list(prefix, { limit: 100, offset });
    if (error) throw new Error(error.message);
    const page = data ?? [];
    for (const entry of page) {
      const path = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.id === null) out.push(...await listAll(admin, path)); // folder
      else out.push(path);
    }
    if (page.length < 100) break;
    offset += page.length;
  }
  return out;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

  const authHeader = req.headers.get('Authorization');
  if (!authHeader?.startsWith('Bearer ')) return json({ error: 'Unauthorized' }, 401);
  const { data: authData } = await admin.auth.getUser(authHeader.slice(7).trim());
  if (!authData?.user) return json({ error: 'Unauthorized' }, 401);
  const { data: roles } = await admin.from('user_roles').select('role').eq('user_id', authData.user.id);
  if (!(roles ?? []).some((r: { role: string }) => r.role === 'super_admin')) return json({ error: 'Forbidden' }, 403);

  try {
    const [{ data: items }, objects, { data: topicLinks }, { data: albumLinks }, { data: sentenceLinks }] =
      await Promise.all([
        admin.from('media_items').select('id, display_name, storage_path, admin_name, file_missing, created_at').eq('is_deleted', false),
        listAll(admin),
        admin.from('topic_media').select('media_id'),
        admin.from('album_media').select('media_id'),
        admin.from('sentence_media_links').select('media_id'),
      ]);

    const rows = items ?? [];
    const objectSet = new Set(objects);
    const pathSet = new Set(rows.map((r) => r.storage_path));
    const attachedIds = new Set((topicLinks ?? []).map((r) => r.media_id));
    const referencedIds = new Set([
      ...attachedIds,
      ...(albumLinks ?? []).map((r) => r.media_id),
      ...(sentenceLinks ?? []).map((r) => r.media_id),
    ]);

    const missing = rows.filter((r) => !objectSet.has(r.storage_path));
    const unreferenced = rows.filter((r) => !referencedIds.has(r.id));
    const orphanedObjects = objects.filter((o) => !pathSet.has(o));

    return json({
      checkedAt: new Date().toISOString(),
      totals: {
        items: rows.length,
        objects: objects.length,
        missing: missing.length,
        orphanedObjects: orphanedObjects.length,
        unreferenced: unreferenced.length,
        attachedToTopics: rows.filter((r) => attachedIds.has(r.id)).length,
      },
      missing: missing.slice(0, 200),
      orphanedObjects: orphanedObjects.slice(0, 200),
      unreferenced: unreferenced.slice(0, 200),
    });
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : 'Health check failed' }, 500);
  }
});
