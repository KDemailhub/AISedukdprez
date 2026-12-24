import { useMedia as useMediaBase } from './useMedia';
import { useActivity } from '@/contexts/ActivityContext';
import { useCallback } from 'react';

/**
 * Enhanced useMedia hook that wraps the base hook with activity tracking
 * for visual feedback on uploads, tags, and other operations.
 */
export function useMediaWithActivity() {
  const media = useMediaBase();
  const { startActivity, endActivity } = useActivity();

  const uploadMedia = useCallback(async (file: File) => {
    const activityId = startActivity('upload', `Uploading ${file.name}...`);
    try {
      const result = await media.uploadMedia(file);
      return result;
    } finally {
      endActivity(activityId);
    }
  }, [media.uploadMedia, startActivity, endActivity]);

  const uploadMediaBlob = useCallback(async (
    blob: Blob,
    filename: string,
    topicId?: string,
    options?: { metadata?: Record<string, unknown> },
  ) => {
    const activityId = startActivity('upload', `Saving ${filename}...`);
    try {
      const result = await media.uploadMediaBlob(blob, filename, topicId, options);
      return result;

    } finally {
      endActivity(activityId);
    }
  }, [media.uploadMediaBlob, startActivity, endActivity]);

  const deleteMedia = useCallback(async (id: string) => {
    const activityId = startActivity('delete', 'Deleting media...');
    try {
      await media.deleteMedia(id);
    } finally {
      endActivity(activityId);
    }
  }, [media.deleteMedia, startActivity, endActivity]);

  const bulkDeleteMedia = useCallback(async (ids: string[]) => {
    const activityId = startActivity('delete', `Deleting ${ids.length} items...`);
    try {
      await media.bulkDeleteMedia(ids);
    } finally {
      endActivity(activityId);
    }
  }, [media.bulkDeleteMedia, startActivity, endActivity]);

  const addTag = useCallback(async (mediaId: string, tag: string) => {
    const activityId = startActivity('tag', `Adding tag "${tag}"...`);
    try {
      await media.addTag(mediaId, tag);
    } finally {
      endActivity(activityId);
    }
  }, [media.addTag, startActivity, endActivity]);

  const bulkAddTags = useCallback(async (mediaIds: string[], tags: string[]) => {
    const activityId = startActivity('tag', `Adding ${tags.length} tags to ${mediaIds.length} items...`);
    try {
      await media.bulkAddTags(mediaIds, tags);
    } finally {
      endActivity(activityId);
    }
  }, [media.bulkAddTags, startActivity, endActivity]);

  const bulkRemoveTags = useCallback(async (mediaIds: string[], tags: string[]) => {
    const activityId = startActivity('tag', `Removing ${tags.length} tags from ${mediaIds.length} items...`);
    try {
      await media.bulkRemoveTags(mediaIds, tags);
    } finally {
      endActivity(activityId);
    }
  }, [media.bulkRemoveTags, startActivity, endActivity]);

  const renameTagGlobally = useCallback(async (oldTag: string, newTag: string) => {
    const activityId = startActivity('tag', `Renaming tag "${oldTag}" to "${newTag}"...`);
    try {
      await media.renameTagGlobally(oldTag, newTag);
    } finally {
      endActivity(activityId);
    }
  }, [media.renameTagGlobally, startActivity, endActivity]);

  const deleteTagGlobally = useCallback(async (tag: string) => {
    const activityId = startActivity('delete', `Deleting tag "${tag}"...`);
    try {
      await media.deleteTagGlobally(tag);
    } finally {
      endActivity(activityId);
    }
  }, [media.deleteTagGlobally, startActivity, endActivity]);

  const updateMediaDisplayName = useCallback(async (id: string, displayName: string) => {
    const activityId = startActivity('save', 'Saving changes...');
    try {
      await media.updateMediaDisplayName(id, displayName);
    } finally {
      endActivity(activityId);
    }
  }, [media.updateMediaDisplayName, startActivity, endActivity]);

  const linkMediaToTopic = useCallback(async (mediaId: string, topicId: string, topicTitle?: string, courseTitle?: string) => {
    const activityId = startActivity('save', 'Linking media to topic...');
    try {
      await media.linkMediaToTopic(mediaId, topicId, topicTitle, courseTitle);
    } finally {
      endActivity(activityId);
    }
  }, [media.linkMediaToTopic, startActivity, endActivity]);

  const unlinkMediaFromTopic = useCallback(async (mediaId: string, topicId: string) => {
    const activityId = startActivity('save', 'Unlinking media from topic...');
    try {
      await media.unlinkMediaFromTopic(mediaId, topicId);
    } finally {
      endActivity(activityId);
    }
  }, [media.unlinkMediaFromTopic, startActivity, endActivity]);

  const reorderTopicMedia = useCallback(async (topicId: string, mediaIds: string[]) => {
    const activityId = startActivity('save', 'Reordering media...');
    try {
      await media.reorderTopicMedia(topicId, mediaIds);
    } finally {
      endActivity(activityId);
    }
  }, [media.reorderTopicMedia, startActivity, endActivity]);

  const deduplicateMedia = useCallback(async () => {
    const activityId = startActivity('save', 'Finding and removing duplicates...');
    try {
      return await media.deduplicateMedia();
    } finally {
      endActivity(activityId);
    }
  }, [media.deduplicateMedia, startActivity, endActivity]);

  return {
    ...media,
    uploadMedia,
    uploadMediaBlob,
    deleteMedia,
    bulkDeleteMedia,
    addTag,
    bulkAddTags,
    bulkRemoveTags,
    renameTagGlobally,
    deleteTagGlobally,
    updateMediaDisplayName,
    linkMediaToTopic,
    unlinkMediaFromTopic,
    reorderTopicMedia,
    deduplicateMedia,
  };
}
