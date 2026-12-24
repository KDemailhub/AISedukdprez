import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { getAdminName, getLicenseFromSession } from '@/lib/license';
import { readSnapshot, saveSnapshot } from '@/lib/offline/db';
import { getSnapshotUserId } from '@/lib/offline/identity';
import { isOffline } from '@/lib/offline/state';
import { newId, offlineWrite } from '@/lib/offline/mutations';
import { mutate } from '@/lib/db/write';


export interface CourseCanvas {
  id: string;
  course_id: string;
  admin_name: string | null;
  background_url: string | null;
  background_color: string | null;
  width: number;
  height: number;
  default_transition_ms: number;
  default_frame_bg?: string | null;
  default_frame_opacity?: number;
  editor_pan_x?: number;
  editor_pan_y?: number;
  editor_zoom?: number;
  editor_rotation?: number;
  created_at: string;
  updated_at: string;
}

export function useCourseCanvas(courseId: string | null) {
  const [canvas, setCanvas] = useState<CourseCanvas | null>(null);
  const [loading, setLoading] = useState(false);

  const fetchCanvas = useCallback(async () => {
    if (!courseId) {
      setCanvas(null);
      return;
    }
    setLoading(true);
    const userId = await getSnapshotUserId();
    const snapshotName = `course-canvas:${courseId}`;
    if (isOffline() && userId) {
      setCanvas(await readSnapshot<CourseCanvas>(userId, snapshotName));
      setLoading(false);
      return;
    }
    try {
      const { data, error } = await (supabase as any)
        .from('course_canvases')
        .select('*')
        .eq('course_id', courseId)
        .maybeSingle();
      if (error) throw error;
      setCanvas(data ?? null);
      if (userId && data) void saveSnapshot(userId, snapshotName, data);
    } catch (err) {
      console.error('[useCourseCanvas] fetch failed', err);
      if (userId) setCanvas(await readSnapshot<CourseCanvas>(userId, snapshotName));
    } finally {
      setLoading(false);
    }
  }, [courseId]);

  useEffect(() => {
    fetchCanvas();
  }, [fetchCanvas]);

  const enableCanvas = useCallback(async (): Promise<CourseCanvas | null> => {
    if (!courseId) return null;
    const adminName = getAdminName(getLicenseFromSession());
    if (isOffline()) {
      const now = new Date().toISOString();
      const optimistic: CourseCanvas = {
        id: newId(), course_id: courseId, admin_name: adminName || null,
        background_url: null, background_color: null, width: 8000, height: 5000,
        default_transition_ms: 1400, default_frame_bg: null, default_frame_opacity: 1,
        editor_pan_x: 0, editor_pan_y: 0, editor_zoom: 1, editor_rotation: 0,
        created_at: now, updated_at: now,
      };
      await offlineWrite(
        { entity: 'course_canvas', op: 'insert', entityId: optimistic.id, patch: optimistic as unknown as Record<string, unknown>, label: 'Course canvas' },
        async () => optimistic,
      );
      setCanvas(optimistic);
      const userId = await getSnapshotUserId();
      if (userId) await saveSnapshot(userId, `course-canvas:${courseId}`, optimistic);
      return optimistic;
    }
    // If a canvas already exists for this course, return it instead of
    // attempting an insert that will trip the unique constraint.
    const existing = await (supabase as any)
      .from('course_canvases')
      .select('*')
      .eq('course_id', courseId)
      .maybeSingle();
    if (existing?.data) {
      setCanvas(existing.data);
      return existing.data;
    }
    const { data, error } = await (supabase as any)
      .from('course_canvases')
      .insert({ course_id: courseId, admin_name: adminName || null })
      .select()
      .single();
    if (error) {
      // Race: another caller inserted between our SELECT and INSERT — refetch.
      if ((error as any)?.code === '23505') {
        const retry = await (supabase as any)
          .from('course_canvases')
          .select('*')
          .eq('course_id', courseId)
          .maybeSingle();
        if (retry?.data) { setCanvas(retry.data); return retry.data; }
      }
      console.error('[useCourseCanvas] enable failed', error);
      return null;
    }
    setCanvas(data);
    return data;
  }, [courseId]);

  const updateCanvas = useCallback(
    async (updates: Partial<Omit<CourseCanvas, 'id' | 'course_id' | 'created_at' | 'updated_at'>>) => {
      if (!courseId) return;
      let target = canvas;
      if (!target) {
        target = await enableCanvas();
        if (!target) {
          throw new Error('Could not initialize course canvas for saving.');
        }
      }
      const previous = target;
      const next = { ...target, ...updates } as CourseCanvas;
      setCanvas(next);
      try {
        let authoritative: CourseCanvas = next;
        await offlineWrite(
          {
            entity: 'course_canvas',
            op: 'update',
            entityId: target.id,
            patch: updates as Record<string, unknown>,
            baseUpdatedAt: target.updated_at,
            label: 'Course canvas',
          },
          async () => {
            const first = await (supabase as any)
              .from('course_canvases')
              .update(updates)
              .eq('id', target!.id)
              .select('*');
            if (first.error) throw first.error;
            if (Array.isArray(first.data) && first.data.length > 0) {
              authoritative = first.data[0] as CourseCanvas;
              return;
            }
            // Stale local/cached UUID — reconcile by course_id (unique per course)
            const byCourse = await (supabase as any)
              .from('course_canvases')
              .update(updates)
              .eq('course_id', courseId)
              .select('*');
            if (byCourse.error) throw byCourse.error;
            if (Array.isArray(byCourse.data) && byCourse.data.length > 0) {
              authoritative = byCourse.data[0] as CourseCanvas;
              return;
            }
            // Row did not exist in DB yet — upsert cleanly on course_id
            const adminName = getAdminName(getLicenseFromSession()) || target!.admin_name || null;
            const upserted = await mutate(
              { table: 'course_canvases', op: 'insert', id: target!.id, label: 'Course canvas' },
              () =>
                (supabase as any)
                  .from('course_canvases')
                  .upsert({ course_id: courseId, admin_name: adminName, ...updates }, { onConflict: 'course_id' })
                  .select('*'),
            );
            if (Array.isArray(upserted) && upserted.length > 0) {
              authoritative = upserted[0] as CourseCanvas;
            }
          },
        );
        setCanvas(authoritative);
        void getSnapshotUserId().then((userId) => userId && saveSnapshot(userId, `course-canvas:${courseId}`, authoritative));
      } catch (error) {
        setCanvas(previous);
        console.error('[useCourseCanvas] update failed', error);
        throw error;
      }
    },
    [canvas, courseId, enableCanvas]
  );

  return { canvas, loading, enableCanvas, updateCanvas, refetch: fetchCanvas };
}
