/**
 * useTopicRevisions — read and write topic revision history.
 *
 * Append-only: each save inserts a row. A DB trigger trims to the latest 20
 * per topic. Restoring a revision is non-destructive (caller updates the
 * topic; original revision row stays).
 */
import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';

export interface TopicRevision {
  id: string;
  topic_id: string;
  admin_name: string | null;
  title: string | null;
  content: string | null;
  podcast_script: string | null;
  saved_by: string | null;
  created_at: string;
}

export function useTopicRevisions(topicId: string | null) {
  const [revisions, setRevisions] = useState<TopicRevision[]>([]);
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async () => {
    if (!topicId) {
      setRevisions([]);
      return;
    }
    setLoading(true);
    try {
      const { data } = await supabase
        .from('topic_revisions')
        .select('*')
        .eq('topic_id', topicId)
        .order('created_at', { ascending: false });
      setRevisions((data ?? []) as TopicRevision[]);
    } finally {
      setLoading(false);
    }
  }, [topicId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const snapshot = useCallback(
    async (params: {
      adminName: string | null;
      title: string;
      content: string;
      podcastScript?: string | null;
    }) => {
      if (!topicId) return;
      const { data: u } = await supabase.auth.getUser();
      await supabase.from('topic_revisions').insert({
        topic_id: topicId,
        admin_name: params.adminName ?? undefined,
        title: params.title,
        content: params.content,
        podcast_script: params.podcastScript ?? undefined,
        saved_by: u?.user?.id ?? undefined,
      });
      void refresh();
    },
    [topicId, refresh],
  );

  return { revisions, loading, refresh, snapshot };
}
