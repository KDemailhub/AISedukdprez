import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { getAdminName, getLicenseFromSession } from '@/lib/license';
import { mutate, commitReorder } from '@/lib/db/write';


export type StepKind = 'topic' | 'subframe' | 'free';
export type StepTransition = 'zoom' | 'pan' | 'fade';

export interface PresentationStep {
  id: string;
  course_id: string;
  admin_name: string | null;
  step_index: number;
  kind: StepKind;
  ref_id: string;
  hold_ms: number;
  enter_transition: StepTransition;
  label: string | null;
  hidden: boolean;
  created_at: string;
  updated_at: string;
}

/**
 * Courses whose seed insert is currently in flight. Module-level on purpose:
 * two mounted components (editor + presenter) must not both seed the same
 * course. Belt and braces with the UNIQUE (course_id, kind, ref_id) constraint.
 */
const seedingCourses = new Set<string>();

/**
 * The cinematic presentation path for a course. Independent of topic order:
 * a step can reference a topic_frame, a topic_subframe, or a free_frame.
 */
export function usePresentationSteps(courseId: string | null) {
  const [steps, setSteps] = useState<PresentationStep[]>([]);
  const [loading, setLoading] = useState(false);
  /** Latest steps, for rolling an optimistic change back when a write is refused. */
  const stepsRef = useRef<PresentationStep[]>([]);
  useEffect(() => { stepsRef.current = steps; }, [steps]);
  /**
   * The course id whose fetch has actually completed. `steps.length === 0` is
   * NOT proof that a course has no path — it is also true while the first
   * fetch is in flight, which is how a remount used to seed a second copy.
   */
  const loadedForCourseRef = useRef<string | null>(null);



  const fetchAll = useCallback(async () => {
    if (!courseId) { setSteps([]); loadedForCourseRef.current = null; return; }
    setLoading(true);
    try {
      const { data, error } = await (supabase as any)
        .from('presentation_steps')
        .select('*')
        .eq('course_id', courseId)
        .order('step_index', { ascending: true });
      if (error) throw error;
      setSteps((data as PresentationStep[]) ?? []);
      loadedForCourseRef.current = courseId;
    } catch (err) {
      console.error('[usePresentationSteps] fetch failed', err);
      setSteps([]);
      loadedForCourseRef.current = null; // an errored fetch never authorises seeding
    } finally {
      setLoading(false);
    }
  }, [courseId]);

  useEffect(() => { loadedForCourseRef.current = null; fetchAll(); }, [fetchAll]);


  const addStep = useCallback(async (
    kind: StepKind,
    ref_id: string,
    opts?: { label?: string; hold_ms?: number; enter_transition?: StepTransition }
  ): Promise<PresentationStep | null> => {
    if (!courseId) return null;
    const adminName = getAdminName(getLicenseFromSession());
    const nextIndex = steps.length ? Math.max(...steps.map((s) => s.step_index)) + 1 : 0;
    const row = {
      course_id: courseId,
      admin_name: adminName || null,
      step_index: nextIndex,
      kind,
      ref_id,
      label: opts?.label ?? null,
      hold_ms: opts?.hold_ms ?? 0,
      enter_transition: opts?.enter_transition ?? 'zoom',
      hidden: false,
    };
    const { data, error } = await (supabase as any)
      .from('presentation_steps')
      .insert(row)
      .select()
      .single();
    if (error) { console.error('[usePresentationSteps] add failed', error); return null; }
    setSteps((prev) => [...prev, data as PresentationStep]);
    return data as PresentationStep;
  }, [courseId, steps]);

  const updateStep = useCallback(async (id: string, updates: Partial<PresentationStep>) => {
    const before = stepsRef.current;
    setSteps((prev) => prev.map((s) => (s.id === id ? { ...s, ...updates } : s)));
    try {
      await mutate({ table: 'presentation_steps', op: 'update', id, label: 'Presentation step' }, () =>
        (supabase as any).from('presentation_steps').update(updates).eq('id', id).select('id'));
    } catch (err) {
      setSteps(before); // never leave the screen showing a change that did not land
      throw err;
    }
  }, []);

  const deleteStep = useCallback(async (id: string) => {
    const before = stepsRef.current;
    setSteps((prev) => prev.filter((s) => s.id !== id));
    try {
      await mutate({ table: 'presentation_steps', op: 'delete', id, label: 'Remove presentation step' }, () =>
        (supabase as any).from('presentation_steps').delete().eq('id', id).select('id'));
    } catch (err) {
      setSteps(before);
      throw err;
    }
  }, []);

  const deleteStepsByRef = useCallback(async (kind: StepKind, ref_id: string) => {
    const before = stepsRef.current;
    const targets = before.filter((s) => s.kind === kind && s.ref_id === ref_id);
    setSteps((prev) => prev.filter((s) => !(s.kind === kind && s.ref_id === ref_id)));
    if (targets.length === 0) return; // nothing to remove; not a failure
    try {
      await mutate({ table: 'presentation_steps', op: 'delete', id: ref_id, label: 'Remove presentation steps' }, () =>
        (supabase as any).from('presentation_steps').delete().eq('kind', kind).eq('ref_id', ref_id).select('id'));
    } catch (err) {
      setSteps(before);
      throw err;
    }
  }, []);

  const reorderSteps = useCallback(async (orderedIds: string[]) => {
    setSteps((prev) => {
      const map = new Map(prev.map((s) => [s.id, s]));
      return orderedIds.map((id, i) => ({ ...(map.get(id) as PresentationStep), step_index: i }));
    });
    // N independent updates: some can land while others are refused. Rolling
    // the UI back would hide a genuinely half-reordered path, so on any
    // refusal we refetch and show the real order.
    await commitReorder({
      ctx: { table: 'presentation_steps', label: 'Presentation order' },
      table: 'presentation_steps',
      ids: orderedIds,
      fallbackBuilds: orderedIds.map((id, i) => () =>
        (supabase as any).from('presentation_steps').update({ step_index: i }).eq('id', id).select('id')),
      refetch: fetchAll,
    });
  }, [fetchAll]);


  /**
   * Ensure there's exactly one step per visible topic frame if the path is
   * empty. Non-destructive: never removes existing steps.
   *
   * Three independent guards, because this used to be the duplication source:
   * (1) the course's fetch must have COMPLETED (not merely returned nothing yet),
   * (2) a module-level lock stops a second mounted component seeding in parallel,
   * (3) the write is an idempotent upsert on (course_id, kind, ref_id), so even a
   *     lost race writes nothing extra.
   */
  const seedFromTopicFrames = useCallback(async (
    frames: { id: string; hidden: boolean; order_index: number }[]
  ) => {
    if (!courseId || frames.length === 0) return;
    if (loadedForCourseRef.current !== courseId) return; // fetch still in flight
    if (stepsRef.current.length > 0) return;             // path already exists
    if (seedingCourses.has(courseId)) return;            // another mount is seeding
    const adminName = getAdminName(getLicenseFromSession());
    const rows = frames
      .filter((f) => !f.hidden)
      .sort((a, b) => a.order_index - b.order_index)
      .map((f, i) => ({
        course_id: courseId,
        admin_name: adminName || null,
        step_index: i,
        kind: 'topic' as StepKind,
        ref_id: f.id,
        hold_ms: 0,
        enter_transition: 'zoom' as StepTransition,
        hidden: false,
      }));
    if (rows.length === 0) return;
    seedingCourses.add(courseId);
    try {
      const { error } = await (supabase as any)
        .from('presentation_steps')
        .upsert(rows, { onConflict: 'course_id,kind,ref_id', ignoreDuplicates: true });
      if (error) { console.error('[usePresentationSteps] seed failed', error); return; }
      // Read back rather than trusting the insert: with ignoreDuplicates the
      // response omits rows another client already created.
      await fetchAll();
    } finally {
      seedingCourses.delete(courseId);
    }
  }, [courseId, fetchAll]);


  return { steps, loading, fetchAll, addStep, updateStep, deleteStep, deleteStepsByRef, reorderSteps, seedFromTopicFrames };
}