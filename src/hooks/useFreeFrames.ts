import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { getAdminName, getLicenseFromSession } from '@/lib/license';
import { mutate } from '@/lib/db/write';


export interface FreeFrame {
  id: string;
  course_id: string;
  admin_name: string | null;
  x: number;
  y: number;
  width: number;
  height: number;
  zoom: number;
  rotation: number;
  label: string | null;
  background_color: string | null;
  background_url: string | null;
  opacity: number;
  created_at: string;
  updated_at: string;
}

/**
 * Standalone cinematic viewports (intros, dividers, zoom-outs) that are not
 * tied to any topic card. They only appear in the cinematic path when the
 * user adds a `free` step referencing one.
 */
export function useFreeFrames(courseId: string | null) {
  const [freeFrames, setFreeFrames] = useState<FreeFrame[]>([]);
  const [loading, setLoading] = useState(false);

  const fetchAll = useCallback(async () => {
    if (!courseId) { setFreeFrames([]); return; }
    setLoading(true);
    try {
      const { data, error } = await (supabase as any)
        .from('free_frames')
        .select('*')
        .eq('course_id', courseId)
        .order('created_at', { ascending: true });
      if (error) throw error;
      setFreeFrames((data as FreeFrame[]) ?? []);
    } catch (err) {
      console.error('[useFreeFrames] fetch failed', err);
      setFreeFrames([]);
    } finally {
      setLoading(false);
    }
  }, [courseId]);

  useEffect(() => { fetchAll(); }, [fetchAll]);

  const addFreeFrame = useCallback(async (
    props: Partial<Pick<FreeFrame, 'x' | 'y' | 'width' | 'height' | 'zoom' | 'rotation' | 'label' | 'background_color' | 'background_url' | 'opacity'>>
  ): Promise<FreeFrame | null> => {
    if (!courseId) return null;
    const adminName = getAdminName(getLicenseFromSession());
    const row = {
      course_id: courseId,
      admin_name: adminName || null,
      x: props.x ?? 0,
      y: props.y ?? 0,
      width: props.width ?? 1600,
      height: props.height ?? 900,
      zoom: props.zoom ?? 1,
      rotation: props.rotation ?? 0,
      label: props.label ?? null,
      background_color: props.background_color ?? null,
      background_url: props.background_url ?? null,
      opacity: props.opacity ?? 1,
    };
    const { data, error } = await (supabase as any)
      .from('free_frames')
      .insert(row)
      .select()
      .single();
    if (error) { console.error('[useFreeFrames] add failed', error); return null; }
    setFreeFrames((prev) => [...prev, data as FreeFrame]);
    return data as FreeFrame;
  }, [courseId]);

  const updateFreeFrame = useCallback(async (id: string, updates: Partial<FreeFrame>) => {
    let before: FreeFrame[] = [];
    setFreeFrames((prev) => { before = prev; return prev.map((f) => (f.id === id ? { ...f, ...updates } : f)); });
    try {
      await mutate({ table: 'free_frames', op: 'update', id, label: 'Frame' }, () =>
        (supabase as any).from('free_frames').update(updates).eq('id', id).select('id'));
    } catch (err) {
      setFreeFrames(before); // don't leave the canvas showing an unsaved change
      throw err;
    }
  }, []);

  const deleteFreeFrame = useCallback(async (id: string) => {
    let before: FreeFrame[] = [];
    setFreeFrames((prev) => { before = prev; return prev.filter((f) => f.id !== id); });
    try {
      await mutate({ table: 'free_frames', op: 'delete', id, label: 'Remove frame' }, () =>
        (supabase as any).from('free_frames').delete().eq('id', id).select('id'));
    } catch (err) {
      setFreeFrames(before);
      throw err;
    }
  }, []);


  return { freeFrames, loading, fetchAll, addFreeFrame, updateFreeFrame, deleteFreeFrame };
}