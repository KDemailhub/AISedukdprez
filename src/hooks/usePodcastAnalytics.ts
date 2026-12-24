import { useState, useEffect, useCallback } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { applyAdminFilter } from '@/lib/adminFilter';

export interface PodcastPlayRecord {
  id: string;
  topic_id: string;
  course_id: string;
  played_by: string | null;
  duration_seconds: number;
  completed: boolean;
  admin_name: string | null;
  created_at: string;
}

export interface TopicStats {
  topic_id: string;
  total_plays: number;
  completed_plays: number;
  avg_duration: number;
  completion_rate: number;
}

export function usePodcastAnalytics() {
  const [plays, setPlays] = useState<PodcastPlayRecord[]>([]);
  const [loading, setLoading] = useState(false);

  const fetchPlays = useCallback(async () => {
    setLoading(true);
    try {
      let query = supabase.from('podcast_plays').select('*').order('created_at', { ascending: false }).limit(500);
      query = applyAdminFilter(query);
      const { data, error } = await query;
      if (error) throw error;
      setPlays((data || []) as unknown as PodcastPlayRecord[]);
    } catch (err) {
      console.error('Error fetching podcast plays:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchPlays(); }, [fetchPlays]);

  const recordPlay = async (topicId: string, courseId: string, playedBy?: string, adminName?: string | null): Promise<string | null> => {
    const { data, error } = await (supabase as any)
      .from('podcast_plays')
      .insert({
        topic_id: topicId,
        course_id: courseId,
        played_by: playedBy || null,
        admin_name: adminName || null,
        completed: false,
        duration_seconds: 0,
      })
      .select()
      .single();

    if (error) { console.error('Failed to record play:', error); return null; }
    return data?.id || null;
  };

  const completePlay = async (playId: string, durationSeconds: number) => {
    const { error } = await (supabase as any)
      .from('podcast_plays')
      .update({ completed: true, duration_seconds: durationSeconds })
      .eq('id', playId);
    if (error) console.error('Failed to complete play:', error);
  };

  const getTopicStats = useCallback((topicId: string): TopicStats => {
    const topicPlays = plays.filter(p => p.topic_id === topicId);
    const completedPlays = topicPlays.filter(p => p.completed);
    const totalDuration = topicPlays.reduce((sum, p) => sum + (p.duration_seconds || 0), 0);
    return {
      topic_id: topicId,
      total_plays: topicPlays.length,
      completed_plays: completedPlays.length,
      avg_duration: topicPlays.length > 0 ? Math.round(totalDuration / topicPlays.length) : 0,
      completion_rate: topicPlays.length > 0 ? Math.round((completedPlays.length / topicPlays.length) * 100) : 0,
    };
  }, [plays]);

  const getOverallStats = useCallback(() => {
    const totalPlays = plays.length;
    const completedPlays = plays.filter(p => p.completed).length;
    const totalDuration = plays.reduce((sum, p) => sum + (p.duration_seconds || 0), 0);
    const uniqueTopics = new Set(plays.map(p => p.topic_id)).size;

    return {
      totalPlays,
      completedPlays,
      completionRate: totalPlays > 0 ? Math.round((completedPlays / totalPlays) * 100) : 0,
      avgDuration: totalPlays > 0 ? Math.round(totalDuration / totalPlays) : 0,
      totalDuration,
      uniqueTopics,
    };
  }, [plays]);

  const getMostPlayed = useCallback((limit = 5) => {
    const topicCounts: Record<string, { topic_id: string; course_id: string; count: number }> = {};
    for (const p of plays) {
      if (!topicCounts[p.topic_id]) topicCounts[p.topic_id] = { topic_id: p.topic_id, course_id: p.course_id, count: 0 };
      topicCounts[p.topic_id].count++;
    }
    return Object.values(topicCounts).sort((a, b) => b.count - a.count).slice(0, limit);
  }, [plays]);

  return { plays, loading, fetchPlays, recordPlay, completePlay, getTopicStats, getOverallStats, getMostPlayed };
}
