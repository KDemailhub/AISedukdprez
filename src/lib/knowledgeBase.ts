import { supabase } from '@/integrations/supabase/client';
import { mutate } from '@/lib/db/write';

/**
 * Ensures a resource exists in the knowledge base (standalone) and is linked to
 * the given course. KB entries are independent — course deletion only removes
 * course_kb_links, not the KB entry.
 *
 * This used to swallow every failure in a `catch { console.warn }`, so a
 * rejected insert looked like a success to the user. It is a tier-1 write now:
 * it goes through `mutate()`, which verifies the database actually returned a
 * row and records a rejection for the header's write-status indicator.
 *
 * It still does not throw — auto-tagging is a side effect of saving a topic and
 * must not fail the save — but the failure is reported, never silent. Callers
 * that want to react get `false` back.
 */
export async function ensureKBResource(
  courseId: string,
  resourceType: 'topic' | 'media' | 'course',
  resourceId: string,
  adminName?: string | null
): Promise<boolean> {
  try {
    // 1. Find or create the standalone KB entry.
    const { data: found, error: findErr } = await (supabase as any)
      .from('knowledge_resources')
      .select('id')
      .eq('resource_type', resourceType)
      .eq('resource_id', resourceId)
      .limit(1)
      .maybeSingle();
    if (findErr) throw findErr;

    let kbEntryId: string | undefined = found?.id;

    if (!kbEntryId) {
      const rows = await mutate<{ id: string }>(
        { table: 'knowledge_resources', op: 'insert', label: 'Knowledge base entry' },
        () =>
          (supabase as any)
            .from('knowledge_resources')
            .insert({
              course_id: courseId,
              resource_type: resourceType,
              resource_id: resourceId,
              // Kept for write paths that already know the tenant; the database
              // trigger fills it in when omitted.
              ...(adminName ? { admin_name: adminName } : {}),
            })
            .select('id'),
      );
      kbEntryId = rows[0]?.id;
    }

    if (!kbEntryId) return false;

    // 2. Link it to the course. Already-linked is a legitimate no-op, so check
    //    first rather than treating "zero rows" as a rejection.
    const { data: link, error: linkErr } = await (supabase as any)
      .from('course_kb_links')
      .select('id')
      .eq('kb_entry_id', kbEntryId)
      .eq('course_id', courseId)
      .limit(1)
      .maybeSingle();
    if (linkErr) throw linkErr;

    if (!link?.id) {
      await mutate(
        { table: 'course_kb_links', op: 'insert', label: 'Knowledge base link' },
        () =>
          (supabase as any)
            .from('course_kb_links')
            .insert({ kb_entry_id: kbEntryId, course_id: courseId })
            .select('id'),
      );
    }
    return true;
  } catch (err) {
    // Reported through the write-status indicator by mutate(); logged here for
    // diagnostics. Never rethrown: it must not fail the user's actual save.
    console.error('[KB] Auto-tag failed:', err);
    return false;
  }
}
