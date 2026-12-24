import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { getAdminName, getLicenseFromSession } from '@/lib/license';
import { mutate, commitReorder } from '@/lib/db/write';


export type SubframeTransition = 'zoom' | 'pan' | 'fade';

export interface TopicSubframe {
  id: string;
  topic_id: string;
  course_id: string;
  admin_name: string | null;
  x: number;
  y: number;
  zoom: number;
  rotation: number;
  width: number;
  height: number;
  label: string | null;
  order_index: number;
  hold_ms: number;
  enter_transition: SubframeTransition;
  created_at: string;
  updated_at: string;
}

/**
 * Sub-frames are extra Prezi-style zoom targets *inside* a topic. Cinematic
 * playback visits the topic frame, then each sub-frame in order. They do not
 * affect conventional Presenter mode or the topic card in the canvas editor.
 */
export function useTopicSubframes(courseId: string | null) {
  const [subframes, setSubframes] = useState<TopicSubframe[]>([]);
  const [loading, setLoading] = useState(false);

  const fetchAll = useCallback(async () => {
    if (!courseId) { setSubframes([]); return; }
    setLoading(true);
    try {
      const { data, error } = await (supabase as any)
        .from('topic_subframes')
        .select('*')
        .eq('course_id', courseId)
        .order('order_index', { ascending: true });
      if (error) throw error;
      setSubframes((data as TopicSubframe[]) ?? []);
    } catch (err) {
      console.error('[useTopicSubframes] fetch failed', err);
      setSubframes([]);
    } finally {
      setLoading(false);
    }
  }, [courseId]);

  useEffect(() => { fetchAll(); }, [fetchAll]);

  const addSubframe = useCallback(async (
    topicId: string,
    props: { x: number; y: number; zoom?: number; rotation?: number; label?: string; hold_ms?: number; width?: number; height?: number }
  ): Promise<TopicSubframe | null> => {
    if (!courseId) return null;
    const adminName = getAdminName(getLicenseFromSession());
    const siblings = subframes.filter((s) => s.topic_id === topicId);
    const row = {
      topic_id: topicId,
      course_id: courseId,
      admin_name: adminName || null,
      x: props.x,
      y: props.y,
      zoom: props.zoom ?? 1,
      rotation: props.rotation ?? 0,
      width: props.width ?? 1200,
      height: props.height ?? 700,
      label: props.label ?? null,
      order_index: siblings.length,
      hold_ms: props.hold_ms ?? 0,
      enter_transition: 'zoom' as SubframeTransition,
    };
    const { data, error } = await (supabase as any)
      .from('topic_subframes')
      .insert(row)
      .select()
      .single();
    if (error) { console.error('[useTopicSubframes] add failed', error); return null; }
    setSubframes((prev) => [...prev, data as TopicSubframe]);
    return data as TopicSubframe;
  }, [courseId, subframes]);

  const updateSubframe = useCallback(async (id: string, updates: Partial<TopicSubframe>) => {
    let before: TopicSubframe[] = [];
    setSubframes((prev) => { before = prev; return prev.map((s) => (s.id === id ? { ...s, ...updates } : s)); });
    try {
      await mutate({ table: 'topic_subframes', op: 'update', id, label: 'Sub-frame' }, () =>
        (supabase as any).from('topic_subframes').update(updates).eq('id', id).select('id'));
    } catch (err) {
      setSubframes(before);
      throw err;
    }
  }, []);

  const deleteSubframe = useCallback(async (id: string) => {
    let before: TopicSubframe[] = [];
    setSubframes((prev) => { before = prev; return prev.filter((s) => s.id !== id); });
    try {
      await mutate({ table: 'topic_subframes', op: 'delete', id, label: 'Remove sub-frame' }, () =>
        (supabase as any).from('topic_subframes').delete().eq('id', id).select('id'));
    } catch (err) {
      setSubframes(before);
      throw err;
    }
  }, []);

  const reorderForTopic = useCallback(async (topicId: string, orderedIds: string[]) => {
    setSubframes((prev) => {
      const map = new Map(prev.map((s) => [s.id, s]));
      const reordered = orderedIds
        .map((id, i) => ({ ...(map.get(id) as TopicSubframe), order_index: i }));
      const others = prev.filter((s) => s.topic_id !== topicId);
      return [...others, ...reordered];
    });
    // Independent updates; a partial commit is possible, so refetch on refusal.
    await commitReorder({
      ctx: { table: 'topic_subframes', label: 'Sub-frame order' },
      table: 'topic_subframes',
      ids: orderedIds,
      fallbackBuilds: orderedIds.map((id, i) => () =>
        (supabase as any).from('topic_subframes').update({ order_index: i }).eq('id', id).select('id')),
      refetch: fetchAll,
    });
  }, [fetchAll]);


  const forTopic = useCallback(
    (topicId: string) =>
      subframes.filter((s) => s.topic_id === topicId).sort((a, b) => a.order_index - b.order_index),
    [subframes]
  );

  return { subframes, loading, fetchAll, addSubframe, updateSubframe, deleteSubframe, reorderForTopic, forTopic };
}