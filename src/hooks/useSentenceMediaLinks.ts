import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { readSnapshot, saveSnapshot } from '@/lib/offline/db';
import { getSnapshotUserId } from '@/lib/offline/identity';
import { newId, offlineWrite } from '@/lib/offline/mutations';
import { isOffline } from '@/lib/offline/state';
import { mutate } from '@/lib/db/write';


export interface SentenceMediaLink {
  id: string;
  topic_id: string;
  media_id: string;
  sentence_index: number;
  sentence_text: string;
  created_at: string;
}

export function useSentenceMediaLinks(topicId?: string) {
  const [links, setLinks] = useState<SentenceMediaLink[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadedTopicId, setLoadedTopicId] = useState<string | null>(null);
  const requestSeq = useRef(0);

  const fetchLinks = useCallback(async () => {
    const requestId = ++requestSeq.current;
    if (!topicId) {
      setLinks([]);
      setLoadedTopicId(null);
      setLoading(false);
      return;
    }

    // Clear immediately on topic change so a previous topic's linked media
    // never flashes or leaks into the newly selected podcast topic.
    setLinks([]);
    setLoadedTopicId(null);
    setLoading(true);
    const userId = await getSnapshotUserId();
    const snapshotName = `sentence-media-links:${topicId}`;
    if (isOffline() && userId) {
      setLinks((await readSnapshot<SentenceMediaLink[]>(userId, snapshotName)) ?? []);
      setLoadedTopicId(topicId);
      setLoading(false);
      return;
    }
    try {
      const { data, error } = await supabase
        .from('sentence_media_links')
        .select('*')
        .eq('topic_id', topicId)
        .order('sentence_index', { ascending: true });

      if (error) throw error;
      if (requestId === requestSeq.current) {
        setLinks(data || []);
        setLoadedTopicId(topicId);
        if (userId) void saveSnapshot(userId, snapshotName, data || []);
      }
    } catch (err) {
      if (requestId === requestSeq.current) {
        console.error('Error fetching sentence media links:', err);
        setLinks([]);
        setLoadedTopicId(topicId);
      }
    } finally {
      if (requestId === requestSeq.current) {
        setLoading(false);
      }
    }
  }, [topicId]);

  useEffect(() => {
    fetchLinks();
  }, [fetchLinks]);

  const addLink = async (mediaId: string, sentenceIndex: number, sentenceText: string) => {
    if (!topicId) return;
    const existing = links.find((link) => link.sentence_index === sentenceIndex);
    const id = existing?.id ?? newId();
    const patch = { topic_id: topicId, media_id: mediaId, sentence_index: sentenceIndex, sentence_text: sentenceText };
    const { data: saved } = await offlineWrite<SentenceMediaLink>(
      { entity: 'sentence_media_link', op: existing ? 'update' : 'insert', entityId: id, patch, label: `Sentence ${sentenceIndex + 1} media` },
      async () => {
        const { data, error } = await supabase.from('sentence_media_links').upsert(patch, { onConflict: 'topic_id,sentence_index' }).select().single();
        if (error) throw error;
        return data as SentenceMediaLink;
      },
    );
    const data: SentenceMediaLink = saved ?? { id, ...patch, created_at: new Date().toISOString() };

    setLinks(prev => {
      const filtered = prev.filter(l => l.sentence_index !== sentenceIndex);
      return [...filtered, data].sort((a, b) => a.sentence_index - b.sentence_index);
    });
    setLoadedTopicId(topicId);
    const userId = await getSnapshotUserId();
    if (userId) await saveSnapshot(userId, `sentence-media-links:${topicId}`, [...links.filter((link) => link.sentence_index !== sentenceIndex), data].sort((a, b) => a.sentence_index - b.sentence_index));

    return data;
  };

  const removeLink = async (sentenceIndex: number) => {
    if (!topicId) return;
    const existing = links.find((link) => link.sentence_index === sentenceIndex);
    await offlineWrite(
      { entity: 'sentence_media_link', op: 'delete', entityId: existing?.id ?? newId(), patch: { topic_id: topicId, sentence_index: sentenceIndex }, label: `Sentence ${sentenceIndex + 1} media` },
      async () => {
        if (!existing) return; // nothing linked to that sentence; not a failure
        await mutate({ table: 'sentence_media_links', op: 'delete', id: existing.id, label: `Sentence ${sentenceIndex + 1} media` }, () =>
          supabase.from('sentence_media_links').delete().eq('topic_id', topicId).eq('sentence_index', sentenceIndex).select('id'));
      },

    );

    setLinks(prev => prev.filter(l => l.sentence_index !== sentenceIndex));
    setLoadedTopicId(topicId);
    const userId = await getSnapshotUserId();
    if (userId) await saveSnapshot(userId, `sentence-media-links:${topicId}`, links.filter((link) => link.sentence_index !== sentenceIndex));
  };

  const clearAllLinks = async () => {
    if (!topicId) return;

    await Promise.all(links.map((link) => removeLink(link.sentence_index)));
    setLinks([]);
    setLoadedTopicId(topicId);
  };

  const getMediaForSentence = (sentenceIndex: number): string | undefined => {
    return links.find(l => l.sentence_index === sentenceIndex)?.media_id;
  };

  return {
    links,
    loading,
    loadedTopicId,
    addLink,
    removeLink,
    clearAllLinks,
    getMediaForSentence,
    fetchLinks,
  };
}
