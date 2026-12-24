import { useState, useEffect, useCallback, useMemo, useContext, useRef } from 'react';
import { mutate, commitReorder } from '@/lib/db/write';
import { trackEvent } from '@/lib/telemetry';
import { toStorageKeyStem } from '@/lib/storageKey';

import { supabase } from '@/integrations/supabase/client';
import { offlineWrite, newId } from '@/lib/offline/mutations';
import { readSnapshot, saveSnapshot } from '@/lib/offline/db';
import { getOfflineState, isOffline } from '@/lib/offline/state';
import { getSnapshotUserId } from '@/lib/offline/identity';

import { useAuth } from './useAuth';
import { useWorkspaceUserId } from './useWorkspaceUserId';
import { MediaCtx } from '@/contexts/sharedContexts';
import { getAdminName, getLicenseFromSession } from '@/lib/license';
import { applyAdminFilter } from '@/lib/adminFilter';
import { chunkedUpload, CHUNK_THRESHOLD_BYTES, MAX_UPLOAD_BYTES } from '@/lib/chunkedUpload';
import { probeVideo } from '@/lib/videoMetadata';
import { looksLikeModelName, sniffModelFile } from '@/lib/media/modelSniff';
import { recoverLapsedSession } from '@/lib/authRecovery';
import { signMediaUrl, signMediaUrls, storagePathFromUrl } from '@/lib/mediaUrl';



// Legacy compatibility hook.
// Metadata sync to an external B2 manifest has been retired now that media lives
// in native Lovable Cloud storage. Keep the helper as a no-op so older callsites
// don't need invasive rewrites while the rest of the media layer stays stable.
let manifestPushTimer: ReturnType<typeof setTimeout> | null = null;
function schedulManifestPush(_workspaceUserId: string, _adminName: string | null) {
  if (manifestPushTimer) clearTimeout(manifestPushTimer);
  manifestPushTimer = setTimeout(() => {}, 0);
}

type UploadErrorInfo = {
  message: string;
  status?: number | string;
};

export type UploadOutcome<T> =
  | { ok: true; data: T }
  | { ok: false; error: UploadErrorInfo };

function toUploadErrorInfo(err: unknown): UploadErrorInfo {
  if (!err) return { message: 'Unknown error' };

  // Supabase errors often look like { message, statusCode, error }
  const anyErr = err as any;
  const status = anyErr?.statusCode ?? anyErr?.status;
  const message =
    typeof anyErr?.message === 'string'
      ? anyErr.message
      : typeof anyErr?.error === 'string'
        ? anyErr.error
        : 'Upload failed';

  return { message, status };
}

function safeRandomSuffix(): string {
  try {
    const c = (globalThis as any)?.crypto;
    if (c && typeof c.randomUUID === 'function') return c.randomUUID().split('-')[0];
  } catch {
    // ignore
  }
  return Math.random().toString(36).slice(2, 10);
}

function guessContentType(file: File, fileExt: string | undefined): string | undefined {
  if (file.type) return file.type;
  const ext = (fileExt ?? '').toLowerCase();
  if (ext === 'mp4') return 'video/mp4';
  if (ext === 'webm') return 'video/webm';
  if (ext === 'mov') return 'video/quicktime';
  if (ext === 'png') return 'image/png';
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (ext === 'gif') return 'image/gif';
  if (ext === 'webp') return 'image/webp';
  if (ext === 'pdf') return 'application/pdf';
  if (ext === 'doc' || ext === 'docx') return 'application/msword';
  return undefined;
}

export interface MediaItem {
  id: string;
  user_id: string;
  name: string;
  display_name: string;
  type: 'image' | 'video' | 'document' | 'model';
  storage_path: string;
  file_size: number | null;
  created_at: string;
  updated_at: string;
  url?: string;
  tags?: string[];
  /** Still thumbnail: video frame, or the framed first view of a 3D model. */
  poster_url?: string | null;
  topic_ids?: string[];
  /** The stored file could not be found. The record is kept, never deleted. */
  file_missing?: boolean;
  file_missing_checked_at?: string | null;
}

export interface MediaTag {
  id: string;
  media_id: string;
  tag: string;
  created_at: string;
}

export interface TopicMedia {
  id: string;
  topic_id: string;
  media_id: string;
  sort_order: number;
  created_at: string;
}

// Store topic_media data for sort ordering
let topicMediaCache: TopicMedia[] = [];

export function useMedia() {
  const shared = useContext(MediaCtx);
  if (shared) return shared as ReturnType<typeof useMedia>;

  const { user, isAuthenticated } = useAuth();
  const { userId: workspaceUserId } = useWorkspaceUserId();
  const effectiveUserId = user?.id ?? workspaceUserId;
  const [mediaItems, setMediaItems] = useState<MediaItem[]>([]);
  const mediaItemsRef = useRef<MediaItem[]>([]);
  // Keep ref in sync with state
  useEffect(() => { mediaItemsRef.current = mediaItems; }, [mediaItems]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);

  // Supabase has a default max of 1000 rows per request.
  // Tags and media libraries can exceed that, which makes tags “disappear” and search feel broken.
  const fetchAll = useCallback(async <T,>(
    table: string,
    select: string,
    opts?: { order?: { column: string; ascending: boolean } },
  ): Promise<T[]> => {
    const pageSize = 1000;
    let from = 0;
    const out: T[] = [];

    // eslint-disable-next-line no-constant-condition
    while (true) {
      // supabase-js types require table/column names as string literals.
      // Here we intentionally support dynamic table names for pagination,
      // so we use an untyped query builder.
      let q = (supabase as any)
        .from(table)
        .select(select)
        .range(from, from + pageSize - 1);
      if (table === 'media_items') {
        q = applyAdminFilter(q);
        q = q.eq('is_deleted', false);
      }
      if (opts?.order) {
        q = q.order(opts.order.column as any, { ascending: opts.order.ascending });
      }

      const { data, error } = await q;
      if (error) throw error;

      const chunk = (data ?? []) as T[];
      out.push(...chunk);
      if (chunk.length < pageSize) break;
      from += pageSize;
    }

    return out;
  }, []);

  const fetchMedia = useCallback(async (retry = false) => {
    setLoading(true);
    const snapshotUserId = await getSnapshotUserId();

    if (isOffline() && snapshotUserId) {
      const cachedMedia = await readSnapshot<any[]>(snapshotUserId, 'media');
      const cachedLinks = await readSnapshot<any[]>(snapshotUserId, 'topic_media');
      if (cachedMedia) {
        if (cachedLinks) topicMediaCache = cachedLinks as TopicMedia[];
        setMediaItems(cachedMedia as any);
        setLoading(false);
        return;
      }
    }

    try {

      const [mediaData, tagsData, topicMediaData] = await Promise.all([
        fetchAll<any>('media_items', '*', { order: { column: 'created_at', ascending: false } }),
        fetchAll<any>('media_tags', '*'),
        fetchAll<any>('topic_media', '*', { order: { column: 'sort_order', ascending: true } }),
      ]);
      
      // Cache topic_media for sort ordering
      topicMediaCache = topicMediaData || [];

      // The bucket is private: every address is a short-lived signed link,
      // minted in one batch for the whole library.
      const signed = await signMediaUrls([
        ...(mediaData || []).map((m: any) => m.storage_path),
        ...(mediaData || []).map((m: any) => storagePathFromUrl(m.poster_url)),
      ]);

      const enrichedMedia = (mediaData || []).map(media => {
        const resolvedUrl = signed.get(media.storage_path) || media.public_url || '';
        const posterPath = storagePathFromUrl(media.poster_url);
        const resolvedPoster = posterPath ? signed.get(posterPath) || media.poster_url : media.poster_url;

        const mediaTags = (tagsData || [])
          .filter(t => t.media_id === media.id)
          .map(t => (typeof t.tag === 'string' ? t.tag.toLowerCase().trim() : ''))
          .filter(Boolean);

        const topicIds = (topicMediaData || [])
          .filter(tm => tm.media_id === media.id)
          .map(tm => tm.topic_id);

        return {
          ...media,
          type: media.type as 'image' | 'video' | 'document' | 'model',
          url: resolvedUrl,
          poster_url: resolvedPoster,
          tags: mediaTags,
          topic_ids: topicIds,
        };
      });


      setMediaItems(enrichedMedia);
      if (snapshotUserId) {
        void saveSnapshot(snapshotUserId, 'media', enrichedMedia);
        void saveSnapshot(snapshotUserId, 'topic_media', topicMediaCache);
      }
    } catch (err) {
      console.error('Error fetching media:', err);
      if (!retry && (await recoverLapsedSession(err))) {
        setLoading(false);
        return fetchMedia(true);
      }
      // Offline / expired token: reuse the last cached library so linking and

      // presenting keep working.
      if (snapshotUserId) {
        const cachedMedia = await readSnapshot<any[]>(snapshotUserId, 'media');
        const cachedLinks = await readSnapshot<any[]>(snapshotUserId, 'topic_media');
        if (cachedLinks) topicMediaCache = cachedLinks;
        if (cachedMedia) setMediaItems(cachedMedia as any);
      }

    } finally {
      setLoading(false);
    }
  }, [fetchAll]);

  useEffect(() => {
    fetchMedia();
  }, [fetchMedia]);

  // Get all unique tags across all media
  const allTags = useMemo(() => {
    const tagSet = new Set<string>();
    mediaItems.forEach(m => m.tags?.forEach(t => tagSet.add(t)));
    return Array.from(tagSet).sort();
  }, [mediaItems]);

  const uploadMedia = async (file: File): Promise<UploadOutcome<MediaItem>> => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      // Uploads are intentionally online-only: queuing file bytes on-device is out of scope.
      throw new Error('Uploading files needs an internet connection. Your text edits are saved offline and will sync automatically.');
    }
    setUploading(true);
    try {
      const fileExt = file.name.split('.').pop();
      const contentType = guessContentType(file, fileExt);

      // Prefix with admin name if present in license
      const license = getLicenseFromSession();
      const adminPrefix = getAdminName(license);
      const basePath = adminPrefix ? `${adminPrefix}/${effectiveUserId}` : `${effectiveUserId}`;
      // Use original filename (sanitized) so B2 filenames match the app
      const sanitizedName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');

      // --- DEDUPLICATION CHECK ---
      // If a non-deleted media item with the same original filename already exists,
      // skip the upload and return the existing item (tags can be added separately).
      const existingDuplicate = mediaItems.find(
        m => m.name === file.name && !!(m as any).id
      );
      if (existingDuplicate) {
        console.log(`[useMedia] Duplicate detected: "${file.name}" already exists as ${existingDuplicate.id}. Skipping upload.`);
        return { ok: true, data: existingDuplicate };
      }
      const fileName = `${basePath}/${sanitizedName}`;
      
      // Attempt upload (retry once on "already exists" / 409)
      const fileExtLower = (fileExt ?? '').toLowerCase();
      const isDocument = file.type === 'application/pdf' 
        || file.type === 'application/msword'
        || file.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        || ['pdf', 'doc', 'docx'].includes(fileExtLower);
      // 3D models are decided from the first bytes: browsers report their MIME
      // inconsistently, and OBJ (which needs companion files) is refused here,
      // before a single byte is sent.
      let isModel = false;
      if (fileExtLower === 'obj' || looksLikeModelName(file.name)) {
        const sniff = await sniffModelFile(file);
        if (!sniff.ok) throw new Error(sniff.error);
        isModel = true;
      }
      const type = isModel ? 'model'
        : file.type.startsWith('video/') ? 'video'
        : (isDocument ? 'document' : 'image');


      let uploadPath = fileName;
      let publicUrl = '';
      let uploadSignedUrl: string | null = null;

      // Hard cap
      if (file.size > MAX_UPLOAD_BYTES) {
        throw new Error(`File exceeds ${(MAX_UPLOAD_BYTES / 1024 / 1024 / 1024).toFixed(0)}GB upload limit`);
      }

      // Client-side optimization for large raster images (>600KB PNG/JPG/BMP):
      // preserves crisp up-to-2400px clinical clarity while slashing upload time by 5-10x.
      let fileToUpload: File = file;
      let uploadContentType = contentType;
      if (type === 'image') {
        const { optimizeUploadFile } = await import('@/lib/mediaOptimize');
        const opt = await optimizeUploadFile(file, { maxDimension: 2400, quality: 0.86, minBytesToOptimize: 600_000 });
        if (opt.optimized) {
          fileToUpload = opt.file;
          uploadContentType = opt.file.type || contentType;
          const optExt = opt.file.name.split('.').pop();
          if (optExt) {
            uploadPath = `${basePath}/${sanitizedName.replace(/\.[^/.]+$/, '')}.${optExt}`;
          }
        }
      }

      // Probe videos client-side for duration/dimensions/poster (best effort).
      let probe: Awaited<ReturnType<typeof probeVideo>> | null = null;
      if (type === 'video') {
        try { probe = await probeVideo(fileToUpload); } catch { probe = null; }
      }

      // Route large files through the chunked/resumable uploader.
      if (fileToUpload.size > CHUNK_THRESHOLD_BYTES) {
        const result = await chunkedUpload({
          bucket: 'media',
          path: uploadPath,
          file: fileToUpload,
          contentType: uploadContentType,
        });
        uploadPath = result.path;
        publicUrl = result.publicUrl;
      } else {
        const doUpload = async (path: string) =>
          supabase.storage.from('media').upload(path, fileToUpload, {
            contentType: uploadContentType,
            upsert: false,
          });

        let { data: upData, error: uploadError } = await doUpload(uploadPath);
        if (uploadError && (uploadError as any)?.statusCode === 409) {
          const nameWithoutExt = sanitizedName.replace(/\.[^/.]+$/, '');
          const ext = fileToUpload.name.split('.').pop() ? `.${fileToUpload.name.split('.').pop()}` : (fileExt ? `.${fileExt}` : '');
          uploadPath = `${basePath}/${nameWithoutExt}-${safeRandomSuffix()}${ext}`;
          ({ data: upData, error: uploadError } = await doUpload(uploadPath));
        }
        if (uploadError) throw uploadError;
        if (upData?.signedUrl) {
          uploadSignedUrl = upData.signedUrl;
          const { primeSignedMediaUrl } = await import('@/lib/mediaUrl');
          primeSignedMediaUrl(uploadPath, uploadSignedUrl);
        }

        const { data: { publicUrl: defaultUrl } } = supabase.storage
          .from('media')
          .getPublicUrl(uploadPath);
        publicUrl = defaultUrl;
      }

      // Upload video poster (if we got one) — best effort, non-blocking failure
      let posterUrl: string | null = null;
      if (probe?.posterBlob) {
        try {
          const posterPath = `${uploadPath}.poster.jpg`;
          const { error: pErr } = await supabase.storage
            .from('media')
            .upload(posterPath, probe.posterBlob, { contentType: 'image/jpeg', upsert: true });
          if (!pErr) {
            posterUrl = supabase.storage.from('media').getPublicUrl(posterPath).data.publicUrl;
          }
        } catch { /* ignore */ }
      }


      const currentAdminName = adminPrefix;
      const insertData: any = {
        user_id: effectiveUserId,
        name: file.name,
        display_name: file.name.replace(/\.[^/.]+$/, ''),
        type,
        storage_path: uploadPath,
        file_size: fileToUpload.size,
        admin_name: currentAdminName || null,
        public_url: publicUrl,
        duration_seconds: probe?.duration_seconds ?? null,
        width: probe?.width ?? null,
        height: probe?.height ?? null,
        poster_url: posterUrl,
      };

      // Tier 1: this is the user's authored work. Going through `mutate()`
      // means a refused save shows up in the "Not saved" indicator instead of
      // only throwing into a catch block somewhere.
      const [data] = await mutate<any>(
        { table: 'media_items', op: 'insert', label: 'Saved picture' },
        () => (supabase as any).from('media_items').insert(insertData).select(),
      );

      // Auto-tag with the license username for discoverability
      const autoTags: string[] = [];
      if (license?.username) {
        autoTags.push(license.username.toLowerCase().trim());
      }

      const newMedia = { 
        ...data, 
        type: data.type as 'image' | 'video' | 'document' | 'model',
        url: uploadSignedUrl || (await signMediaUrl(uploadPath)) || publicUrl,
        tags: [...autoTags], 
        topic_ids: [] 
      };

      // Update local state immediately so the user sees the new file right away
      setMediaItems(prev => [newMedia, ...prev]);

      // Persist auto-tags in the background without blocking upload completion
      if (autoTags.length > 0) {
        const tagInserts = autoTags.map(tag => ({ media_id: data.id, tag }));
        void supabase.from('media_tags')
          .upsert(tagInserts, { onConflict: 'media_id,tag', ignoreDuplicates: true })
          .then(({ error: tagErr }) => {
            if (tagErr && tagErr.code !== '23505') console.warn('[useMedia] Auto-tag insert warning:', tagErr);
          });
      }

      schedulManifestPush(effectiveUserId, currentAdminName || null);

      trackEvent('media_upload', { media_id: newMedia.id, kind: newMedia.type, bytes: fileToUpload.size });
      return { ok: true, data: newMedia };
    } catch (err) {
      console.error('Error uploading media:', err);
      return { ok: false, error: toUploadErrorInfo(err) };
    } finally {
      setUploading(false);
    }
  };

  // Upload a blob (for drawing screenshots)
  /**
   * `options` is purely additive — the existing save path is untouched, so
   * bulk upload, drag-and-drop, the library uploader and the presenter's
   * drawing save keep behaving exactly as before.
   */
  const uploadMediaBlob = async (
    blob: Blob,
    filename: string,
    topicId?: string,
    options?: { metadata?: Record<string, unknown> },
  ): Promise<UploadOutcome<MediaItem>> => {

    setUploading(true);
    try {
      // Drawings can be saved as PNG or (animated) GIF — honour the blob type.
      const contentType = blob.type || 'image/png';
      const ext = contentType === 'image/gif' ? 'gif' : 'png';
      // The caller may already have given us a name with an extension
      // (a pasted screenshot keeps its own). Never end up with "shot.png.png".
      const stem = filename.replace(/\.(png|gif|jpe?g|webp)$/i, '').trim() || 'drawing';
      // The object key is NOT the display name. Storage rejects keys with
      // spaces, em dashes and other non-ASCII characters ("Invalid key"), so
      // the key gets a sanitised stem while the library keeps the pretty one.
      const keyStem = toStorageKeyStem(stem, 'drawing');
      const license = getLicenseFromSession();
      const adminPrefix = getAdminName(license);
      const basePath = adminPrefix ? `${adminPrefix}/${effectiveUserId}` : `${effectiveUserId}`;
      const fileName = `${basePath}/${Date.now()}-${safeRandomSuffix()}-${keyStem}.${ext}`;




      const uploadPath = fileName;
      const { data: blobUpData, error: uploadError } = await supabase.storage
        .from('media')
        .upload(fileName, blob, { contentType });
      if (uploadError) throw uploadError;
      const blobSignedUrl: string | null = blobUpData?.signedUrl ?? null;
      if (blobSignedUrl) {
        const { primeSignedMediaUrl } = await import('@/lib/mediaUrl');
        primeSignedMediaUrl(uploadPath, blobSignedUrl);
      }

      const { data: { publicUrl } } = supabase.storage
        .from('media')
        .getPublicUrl(fileName);

      const currentAdminName2 = getAdminName(license);
      const insertData: any = {
        user_id: effectiveUserId,
        name: `${stem}.${ext}`,
        display_name: stem,

        type: 'image',
        storage_path: uploadPath,
        file_size: blob.size,
        admin_name: currentAdminName2 || null,
        public_url: publicUrl,
        ...(options?.metadata ? { metadata: options.metadata } : {}),
      };


      // Tier 1: this is the user's authored work. Going through `mutate()`
      // means a refused save shows up in the "Not saved" indicator instead of
      // only throwing into a catch block somewhere.
      const [data] = await mutate<any>(
        { table: 'media_items', op: 'insert', label: 'Saved picture' },
        () => (supabase as any).from('media_items').insert(insertData).select(),
      );

      const newMedia: MediaItem = { 
        ...data, 
        type: 'image',
        url: blobSignedUrl || (await signMediaUrl(uploadPath)) || publicUrl,
        tags: [], 
        topic_ids: topicId ? [topicId] : [] 
      };

      // Link to topic if provided
      if (topicId) {
        await supabase
          .from('topic_media')
          .insert({ media_id: data.id, topic_id: topicId });
      }

      setMediaItems((prev) => [newMedia, ...prev]);

      schedulManifestPush(effectiveUserId, currentAdminName2 || null);

      // Schedule background re-fetch for data consistency
      setTimeout(() => { fetchMedia().catch(() => {}); }, 2000);

      trackEvent(options?.metadata ? 'media_annotate' : 'drawing_save', {
        media_id: newMedia.id, bytes: blob.size, format: ext,
      });
      return { ok: true, data: newMedia };
    } catch (err) {
      console.error('Error uploading media blob:', err);
      return { ok: false, error: toUploadErrorInfo(err) };
    } finally {
      setUploading(false);
    }
  };

  const updateMediaDisplayName = async (id: string, displayName: string) => {
    await mutate({ table: 'media_items', op: 'update', id, label: 'Rename media' }, () =>
      supabase.from('media_items').update({ display_name: displayName }).eq('id', id).select('id'));

    setMediaItems(prev => prev.map(m => 
      m.id === id ? { ...m, display_name: displayName } : m
    ));

    // Push name change to B2 manifest
    const license = getLicenseFromSession();
    schedulManifestPush(effectiveUserId, getAdminName(license));
  };

  const deleteMedia = async (id: string, opts?: { callerUserId?: string; isSuperAdmin?: boolean; canEdit?: boolean }) => {
    const media = mediaItems.find(m => m.id === id);
    if (!media) return;

    // Ownership check: uploaders can only delete their own media
    if (opts && !opts.isSuperAdmin && !opts.canEdit) {
      if (media.user_id !== opts.callerUserId) {
        throw new Error('You can only delete your own media');
      }
    }

    // Soft-delete: mark as deleted instead of actually removing
    const license = getLicenseFromSession();
    const username = license?.username || 'unknown';

    await mutate({ table: 'media_items', op: 'delete', id, label: `Delete "${media.display_name || media.name}"` }, () =>
      (supabase as any)
        .from('media_items')
        .update({ is_deleted: true, deleted_at: new Date().toISOString(), deleted_by: username })
        .eq('id', id)
        .select('id'));

    trackEvent('media_delete', { media_id: id });
    setMediaItems(prev => prev.filter(m => m.id !== id));
  };

  const bulkDeleteMedia = async (ids: string[], opts?: { callerUserId?: string; isSuperAdmin?: boolean; canEdit?: boolean }) => {
    const license = getLicenseFromSession();
    const username = license?.username || 'unknown';

    // Ownership check: uploaders can only delete their own media
    if (opts && !opts.isSuperAdmin && !opts.canEdit) {
      const notOwned = ids.filter(id => {
        const m = mediaItems.find(mi => mi.id === id);
        return m && m.user_id !== opts.callerUserId;
      });
      if (notOwned.length > 0) {
        throw new Error('You can only delete your own media');
      }
    }

    // Each id is its own row: some can be refused while others succeed, so we
    // report exactly which ones landed instead of assuming the whole batch did.
    const deleted: string[] = [];
    const refused: string[] = [];
    for (const id of ids) {
      try {
        await mutate({ table: 'media_items', op: 'delete', id, label: 'Delete media' }, () =>
          (supabase as any)
            .from('media_items')
            .update({ is_deleted: true, deleted_at: new Date().toISOString(), deleted_by: username })
            .eq('id', id)
            .select('id'));
        deleted.push(id);
      } catch {
        refused.push(id);
      }
    }

    setMediaItems(prev => prev.filter(m => !deleted.includes(m.id)));
    if (refused.length > 0) {
      throw new Error(`${deleted.length} of ${ids.length} deleted. ${refused.length} could not be deleted and are still there.`);
    }
  };


  /**
   * Tag writes are tier 1 — they are authored work and must be verified.
   *
   * Deliberately upserts with DO UPDATE rather than `ignoreDuplicates`: an
   * ignored duplicate returns zero rows, which is indistinguishable from an
   * RLS-refused write. DO UPDATE returns one row per input row, so a zero-row
   * answer really does mean "nothing was written".
   */
  const writeTags = async (rows: { media_id: string; tag: string }[], label: string) => {
    // DO UPDATE raises 21000 if one statement proposes the same key twice, so
    // the batch must be unique before it goes out.
    const seen = new Set<string>();
    const unique = rows.filter(r => {
      const k = `${r.media_id}::${r.tag}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    if (unique.length === 0) return;
    await mutate({ table: 'media_tags', op: 'upsert', label }, () =>
      supabase.from('media_tags').upsert(unique, { onConflict: 'media_id,tag' }).select('id'));
  };

  const addTag = async (mediaId: string, tag: string) => {
    const normalizedTag = tag.toLowerCase().trim();
    if (!normalizedTag) return;

    // Optimistically update local state first
    setMediaItems(prev => prev.map(m =>
      m.id === mediaId
        ? { ...m, tags: [...new Set([...(m.tags || []), normalizedTag])] }
        : m
    ));

    try {
      await writeTags([{ media_id: mediaId, tag: normalizedTag }], `Tag "${normalizedTag}"`);
      const license = getLicenseFromSession();
      schedulManifestPush(effectiveUserId, getAdminName(license));
    } catch (err) {
      // Revert optimistic update — the tag is not in the database.
      setMediaItems(prev => prev.map(m =>
        m.id === mediaId
          ? { ...m, tags: (m.tags || []).filter(t => t !== normalizedTag) }
          : m
      ));
      throw err;
    }
  };

  const removeTag = async (mediaId: string, tag: string) => {
    const had = mediaItemsRef.current.find(m => m.id === mediaId)?.tags?.includes(tag) ?? false;

    setMediaItems(prev => prev.map(m =>
      m.id === mediaId
        ? { ...m, tags: m.tags?.filter(t => t !== tag) }
        : m
    ));

    try {
      if (had) {
        // The row exists as far as this client knows, so zero rows removed
        // means the database refused it.
        await mutate({ table: 'media_tags', op: 'delete', id: mediaId, label: `Tag "${tag}"` }, () =>
          supabase.from('media_tags').delete().eq('media_id', mediaId).eq('tag', tag).select('id'));
      } else {
        const { error } = await supabase.from('media_tags').delete().eq('media_id', mediaId).eq('tag', tag);
        if (error) throw error;
      }
    } catch (err) {
      setMediaItems(prev => prev.map(m =>
        m.id === mediaId
          ? { ...m, tags: [...new Set([...(m.tags || []), tag])] }
          : m
      ));
      throw err;
    }

    const license = getLicenseFromSession();
    schedulManifestPush(effectiveUserId, getAdminName(license));
  };

  // Bulk add tags to multiple media - with robust persistence
  const bulkAddTags = async (mediaIds: string[], tags: string[]) => {
    const normalizedTags = tags.map(t => t.toLowerCase().trim()).filter(Boolean);
    if (normalizedTags.length === 0 || mediaIds.length === 0) return;

    // Optimistically update local state immediately for all media
    setMediaItems(prev => prev.map(m => {
      if (mediaIds.includes(m.id)) {
        return { ...m, tags: [...new Set([...(m.tags || []), ...normalizedTags])] };
      }
      return m;
    }));

    const inserts: { media_id: string; tag: string }[] = [];
    for (const mediaId of mediaIds) {
      for (const tag of normalizedTags) inserts.push({ media_id: mediaId, tag });
    }

    const batchSize = 100;
    let failed = 0;
    let firstError: unknown = null;
    for (let i = 0; i < inserts.length; i += batchSize) {
      const batch = inserts.slice(i, i + batchSize);
      try {
        await writeTags(batch, `${batch.length} tag${batch.length === 1 ? '' : 's'}`);
      } catch (err) {
        failed += batch.length;
        firstError ??= err;
      }
    }

    if (failed > 0) {
      // Local state is now a lie; show what the database actually has.
      await fetchMedia();
      throw new Error(
        `${inserts.length - failed} of ${inserts.length} tag changes saved. ` +
        `${failed} were refused: ${(firstError as { message?: string })?.message ?? 'unknown error'}`,
      );
    }

    const license = getLicenseFromSession();
    schedulManifestPush(effectiveUserId, getAdminName(license));
  };

  // Bulk remove tags from multiple media - optimized with immediate state update
  const bulkRemoveTags = async (mediaIds: string[], tags: string[]) => {
    const normalizedTags = tags.map(t => t.toLowerCase().trim()).filter(Boolean);
    if (normalizedTags.length === 0 || mediaIds.length === 0) return;

    // Optimistically update local state immediately
    setMediaItems(prev => prev.map(m => {
      if (mediaIds.includes(m.id)) {
        return { ...m, tags: (m.tags || []).filter(t => !normalizedTags.includes(t)) };
      }
      return m;
    }));

    // A bulk delete legitimately matches zero rows (not every item carries every
    // tag), so rows-affected proves nothing here — but a real error must be loud.
    const errors: string[] = [];
    for (const tag of normalizedTags) {
      const { error } = await supabase
        .from('media_tags')
        .delete()
        .in('media_id', mediaIds)
        .eq('tag', tag);
      if (error) errors.push(`${tag}: ${error.message}`);
    }

    if (errors.length > 0) {
      await fetchMedia();
      throw new Error(`Some tags could not be removed — ${errors.join('; ')}`);
    }

    const license = getLicenseFromSession();
    schedulManifestPush(effectiveUserId, getAdminName(license));
  };

  // Rename a tag globally (across all media)
  const renameTagGlobally = async (oldTag: string, newTag: string) => {
    const normalizedNew = newTag.toLowerCase().trim();
    if (!normalizedNew) return;

    const affectedMedia = mediaItems.filter(m => m.tags?.includes(oldTag));
    const renamed: string[] = [];
    const failures: string[] = [];

    for (const media of affectedMedia) {
      try {
        await mutate({ table: 'media_tags', op: 'delete', id: media.id, label: `Tag "${oldTag}"` }, () =>
          supabase.from('media_tags').delete().eq('media_id', media.id).eq('tag', oldTag).select('id'));
        await writeTags([{ media_id: media.id, tag: normalizedNew }], `Tag "${normalizedNew}"`);
        renamed.push(media.id);
      } catch (err) {
        failures.push(`${media.display_name || media.name}: ${(err as { message?: string })?.message ?? 'refused'}`);
      }
    }

    setMediaItems(prev => prev.map(m => {
      if (!renamed.includes(m.id)) return m;
      const newTags = (m.tags || []).filter(t => t !== oldTag);
      if (!newTags.includes(normalizedNew)) newTags.push(normalizedNew);
      return { ...m, tags: newTags };
    }));

    if (failures.length > 0) {
      await fetchMedia();
      throw new Error(
        `Tag renamed on ${renamed.length} of ${affectedMedia.length} items. Not renamed on ${failures.length}: ${failures.slice(0, 3).join('; ')}`,
      );
    }

    const license = getLicenseFromSession();
    schedulManifestPush(effectiveUserId, getAdminName(license));
  };

  // Delete a tag globally (from current admin's media only)
  const deleteTagGlobally = async (tag: string) => {
    // Scope to current admin's media IDs to avoid cross-namespace deletion
    const scopedIds = mediaItems.map(m => m.id);
    if (scopedIds.length === 0) return;

    // Batched delete across all owned media: zero rows in a batch is normal,
    // an error is not.
    const errors: string[] = [];
    for (let i = 0; i < scopedIds.length; i += 100) {
      const batch = scopedIds.slice(i, i + 100);
      const { error } = await supabase
        .from('media_tags')
        .delete()
        .eq('tag', tag)
        .in('media_id', batch);
      if (error) errors.push(error.message);
    }

    if (errors.length > 0) {
      await fetchMedia();
      throw new Error(`Tag "${tag}" was not fully deleted — ${errors[0]}`);
    }

    setMediaItems(prev => prev.map(m => ({
      ...m,
      tags: m.tags?.filter(t => t !== tag)
    })));

    const license = getLicenseFromSession();
    schedulManifestPush(effectiveUserId, getAdminName(license));
  };

  // Topic linking - auto-tag with course name AND topic name
  const linkMediaToTopic = async (mediaId: string, topicId: string, topicTitle?: string, courseTitle?: string) => {
    // Get current max sort_order for this topic
    const existingEntries = topicMediaCache.filter(tm => tm.topic_id === topicId);
    const maxOrder = existingEntries.reduce((max, tm) => Math.max(max, tm.sort_order), -1);

    const alreadyLinked = existingEntries.some(tm => tm.media_id === mediaId);
    if (alreadyLinked) return; // idempotent: never create a second link row

    const linkId = newId();
    const linkRow = { media_id: mediaId, topic_id: topicId, sort_order: maxOrder + 1 };

    const { data: insertedTM } = await offlineWrite<any>(
      { entity: 'topic_media', op: 'insert', entityId: linkId, patch: linkRow, label: topicTitle },
      async () => {
        const { data, error } = await supabase
          .from('topic_media')
          .insert({ id: linkId, ...linkRow })
          .select()
          .single();
        if (error && !error.message.includes('duplicate')) throw error;
        return data;
      },
    );

    // Update topicMediaCache immediately so getMediaForTopic returns fresh data
    topicMediaCache = [...topicMediaCache, insertedTM ?? { id: linkId, ...linkRow }];

    // Auto-add both course title and topic title as tags
    const tagsToAdd: string[] = [];
    if (courseTitle) {
      tagsToAdd.push(courseTitle.toLowerCase().trim());
    }
    if (topicTitle) {
      tagsToAdd.push(topicTitle.toLowerCase().trim());
    }
    
    // Add tags in batch
    if (tagsToAdd.length > 0) {
      try {
        await bulkAddTags([mediaId], tagsToAdd);
      } catch {
        // Tags might already exist, ignore
      }
    }

    setMediaItems(prev => prev.map(m => 
      m.id === mediaId 
        ? { ...m, topic_ids: [...new Set([...(m.topic_ids || []), topicId])] }
        : m
    ));
  };

  const unlinkMediaFromTopic = async (mediaId: string, topicId: string) => {
    const link = topicMediaCache.find(tm => tm.media_id === mediaId && tm.topic_id === topicId);
    await offlineWrite(
      { entity: 'topic_media', op: 'delete', entityId: link?.id ?? newId(), patch: { media_id: mediaId, topic_id: topicId } },
      async () => {
        // The link exists in the cache, so a zero-row delete is a refusal.
        await mutate({ table: 'topic_media', op: 'delete', id: link?.id, label: 'Media unlink' }, () =>
          supabase
            .from('topic_media')
            .delete()
            .eq('media_id', mediaId)
            .eq('topic_id', topicId)
            .select('id'));
      },
    );

    // Update topicMediaCache immediately
    topicMediaCache = topicMediaCache.filter(tm => !(tm.media_id === mediaId && tm.topic_id === topicId));

    setMediaItems(prev => prev.map(m => 
      m.id === mediaId 
        ? { ...m, topic_ids: m.topic_ids?.filter(id => id !== topicId) }
        : m
    ));
  };

  // Duplicate all media links from one topic to another (for topic/course duplication)
  const duplicateTopicMedia = async (oldTopicId: string, newTopicId: string, newTopicTitle: string) => {
    const mediaForTopic = mediaItems.filter(m => m.topic_ids?.includes(oldTopicId));
    const tagName = newTopicTitle.toLowerCase().trim();
    const failures: string[] = [];

    for (const media of mediaForTopic) {
      try {
        await mutate({ table: 'topic_media', op: 'insert', id: media.id, label: 'Media link' }, () =>
          supabase
            .from('topic_media')
            .insert({ media_id: media.id, topic_id: newTopicId })
            .select('id'));

        if (tagName && !media.tags?.includes(tagName)) {
          await writeTags([{ media_id: media.id, tag: tagName }], `Tag "${tagName}"`);
        }
      } catch (err) {
        const e = err as { code?: string; message?: string };
        // An existing link is the desired end state, not a failure.
        if (e.code === '23505' || e.message?.includes('duplicate')) continue;
        failures.push(`${media.display_name || media.name}: ${e.message ?? 'refused'}`);
      }
    }

    // Refresh media to get updated state
    await fetchMedia();

    if (failures.length > 0) {
      throw new Error(
        `${mediaForTopic.length - failures.length} of ${mediaForTopic.length} media links copied. ` +
        `${failures.length} failed: ${failures.slice(0, 3).join('; ')}`,
      );
    }
  };

  const getMediaForTopic = (topicId: string) => {
    // Get topic_media entries for this topic, sorted by sort_order
    const topicMediaEntries = topicMediaCache
      .filter(tm => tm.topic_id === topicId)
      .sort((a, b) => a.sort_order - b.sort_order);
    
    // Map to media items in sort order
    return topicMediaEntries
      .map(tm => mediaItems.find(m => m.id === tm.media_id))
      .filter((m): m is MediaItem => m !== undefined);
  };

  // Reorder media within a topic
  const reorderTopicMedia = async (topicId: string, mediaIds: string[]) => {
    // Optimistic local order; a refusal refetches and overwrites this.
    topicMediaCache = topicMediaCache.map(tm => {
      if (tm.topic_id === topicId) {
        const newOrder = mediaIds.indexOf(tm.media_id);
        return { ...tm, sort_order: newOrder >= 0 ? newOrder : tm.sort_order };
      }
      return tm;
    });

    await commitReorder({
      ctx: { table: 'topic_media', label: 'Media order' },
      table: 'topic_media',
      ids: mediaIds,
      scopeId: topicId,
      fallbackBuilds: mediaIds.map((mediaId, i) => () =>
        supabase
          .from('topic_media')
          .update({ sort_order: i })
          .eq('topic_id', topicId)
          .eq('media_id', mediaId)
          .select('id')),
      refetch: fetchMedia,
    });
  };

  const searchMedia = (query: string) => {
    const q = query.toLowerCase().trim();
    if (!q) return mediaItems;

    return mediaItems.filter(m => 
      m.display_name.toLowerCase().includes(q) ||
      m.name.toLowerCase().includes(q) ||
      m.tags?.some(t => t.includes(q))
    );
  };

  // Filter media by selected tags (intersection - must have all selected tags)
  const filterByTags = (selectedTags: string[]) => {
    if (selectedTags.length === 0) return mediaItems;
    return mediaItems.filter(m => 
      selectedTags.every(tag => m.tags?.includes(tag))
    );
  };

  // Deduplicate media: intra-user merge + cross-user storage-only dedup
  //
  // Every re-link below used to sit inside a bare `catch {}`, so a refused
  // merge was invisible and the duplicate was soft-deleted anyway — losing the
  // link. Now a duplicate is only retired once every one of its links has been
  // proved to have moved to the keeper.
  const deduplicateMedia = async (): Promise<number> => {
    const license = getLicenseFromSession();
    const username = license?.username || 'unknown';

    // Group by filename + file_size to find duplicates
    const byKey = new Map<string, MediaItem[]>();
    for (const m of mediaItems) {
      const key = `${m.name}::${m.file_size ?? 'unknown'}`;
      const existing = byKey.get(key) || [];
      existing.push(m);
      byKey.set(key, existing);
    }

    let totalActions = 0;
    const problems: string[] = [];
    const note = (what: string, err: unknown) =>
      problems.push(`${what}: ${(err as { message?: string })?.message ?? 'refused'}`);

    for (const [, items] of byKey) {
      if (items.length <= 1) continue;

      // Sub-group by user_id
      const byUser = new Map<string, MediaItem[]>();
      for (const m of items) {
        const userItems = byUser.get(m.user_id) || [];
        userItems.push(m);
        byUser.set(m.user_id, userItems);
      }

      // ── INTRA-USER DEDUP: same user has multiple copies → merge into oldest ──
      const intraUserDupIds: string[] = [];
      const perUserKeepers: MediaItem[] = [];

      for (const [, userItems] of byUser) {
        if (userItems.length <= 1) {
          perUserKeepers.push(userItems[0]);
          continue;
        }
        const sorted = [...userItems].sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
        const keeper = sorted[0];
        perUserKeepers.push(keeper);

        for (let i = 1; i < sorted.length; i++) {
          const dup = sorted[i];
          const name = dup.display_name || dup.name;
          let dupFailed = false;

          // Merge tags
          const newTags = (dup.tags || []).filter(t => !(keeper.tags || []).includes(t));
          if (newTags.length > 0) {
            try {
              await bulkAddTags([keeper.id], newTags);
            } catch (err) { dupFailed = true; note(`Tags for "${name}"`, err); }
          }

          // Merge folder memberships
          try {
            const { data: dupFolderItems, error } = await (supabase as any)
              .from('media_folder_items').select('folder_id').eq('media_id', dup.id);
            if (error) throw error;
            for (const fi of dupFolderItems ?? []) {
              const { data: ex } = await (supabase as any)
                .from('media_folder_items').select('id').eq('folder_id', fi.folder_id).eq('media_id', keeper.id).maybeSingle();
              if (!ex) {
                await mutate({ table: 'media_folder_items', op: 'insert', label: `Folder link for "${name}"` }, () =>
                  (supabase as any).from('media_folder_items')
                    .insert({ folder_id: fi.folder_id, media_id: keeper.id })
                    .select('id'));
              }
            }
          } catch (err) { dupFailed = true; note(`Folders for "${name}"`, err); }

          // Merge album memberships
          try {
            const { data: dupAlbumItems, error } = await supabase
              .from('album_media').select('album_id, sort_order').eq('media_id', dup.id);
            if (error) throw error;
            for (const ai of dupAlbumItems ?? []) {
              const { data: ex } = await supabase.from('album_media').select('id').eq('album_id', ai.album_id).eq('media_id', keeper.id).maybeSingle();
              if (!ex) {
                await mutate({ table: 'album_media', op: 'insert', label: `Album link for "${name}"` }, () =>
                  supabase.from('album_media')
                    .insert({ album_id: ai.album_id, media_id: keeper.id, sort_order: ai.sort_order })
                    .select('id'));
              }
            }
          } catch (err) { dupFailed = true; note(`Albums for "${name}"`, err); }

          // Merge topic_media links
          try {
            const { data: dupTopicItems, error } = await supabase
              .from('topic_media').select('topic_id, sort_order').eq('media_id', dup.id);
            if (error) throw error;
            for (const ti of dupTopicItems ?? []) {
              const { data: ex } = await supabase.from('topic_media').select('id').eq('topic_id', ti.topic_id).eq('media_id', keeper.id).maybeSingle();
              if (!ex) {
                await mutate({ table: 'topic_media', op: 'insert', label: `Topic link for "${name}"` }, () =>
                  supabase.from('topic_media')
                    .insert({ topic_id: ti.topic_id, media_id: keeper.id, sort_order: ti.sort_order })
                    .select('id'));
              }
            }
          } catch (err) { dupFailed = true; note(`Topic links for "${name}"`, err); }

          // Merge sentence_media_links. Zero rows here is normal (the duplicate
          // may not be referenced by any narration), so only a real error counts.
          try {
            const { error } = await supabase.from('sentence_media_links').update({ media_id: keeper.id }).eq('media_id', dup.id);
            if (error) throw error;
          } catch (err) { dupFailed = true; note(`Narration links for "${name}"`, err); }

          if (dupFailed) {
            problems.push(`"${name}" was kept as-is because some of its links could not be moved.`);
          } else {
            intraUserDupIds.push(dup.id);
          }
        }
      }

      // Soft-delete intra-user duplicates whose links all moved
      for (const id of intraUserDupIds) {
        try {
          await mutate({ table: 'media_items', op: 'delete', id, label: 'Retire duplicate' }, () =>
            (supabase as any).from('media_items')
              .update({ is_deleted: true, deleted_at: new Date().toISOString(), deleted_by: `dedup-${username}` })
              .eq('id', id)
              .select('id'));
          totalActions += 1;
        } catch (err) { note('Retiring a duplicate', err); }
      }

      // ── CROSS-USER DEDUP: different users, same file → share storage path (no delete) ──
      if (perUserKeepers.length > 1) {
        // Pick the oldest record's storage path as canonical
        const sortedKeepers = [...perUserKeepers].sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
        const canonical = sortedKeepers[0];
        const canonicalPath = (canonical as any).storage_path;
        const canonicalPublicUrl = (canonical as any).public_url || null;

        for (let i = 1; i < sortedKeepers.length; i++) {
          const other = sortedKeepers[i];
          const otherPath = (other as any).storage_path;
          if (otherPath !== canonicalPath) {
            try {
              await mutate({ table: 'media_items', op: 'update', id: other.id, label: 'Share storage' }, () =>
                (supabase as any).from('media_items')
                  .update({ storage_path: canonicalPath, public_url: canonicalPublicUrl })
                  .eq('id', other.id)
                  .select('id'));
              totalActions++;
            } catch (err) { note(`Sharing storage for "${other.display_name || other.name}"`, err); }
          }
        }
      }
    }

    if (totalActions > 0 || problems.length > 0) {
      // Refresh to reflect storage path updates
      await fetchMedia();
    }

    if (problems.length > 0) {
      throw new Error(
        `Cleanup finished with ${problems.length} problem(s); ${totalActions} change(s) did save. ` +
        problems.slice(0, 3).join(' | '),
      );
    }
    return totalActions;
  };

  // Fetch specific media by IDs without admin_name filter.
  // Used when cross-namespace media is referenced via topic_media / sentence_media_links.
  const fetchReferencedMedia = useCallback(async (mediaIds: string[]) => {
    if (!mediaIds || mediaIds.length === 0) return;

    // Only fetch IDs not already in local state (use ref to avoid dependency churn)
    const currentItems = mediaItemsRef.current;
    const missingIds = mediaIds.filter(id => !currentItems.find(m => m.id === id));
    if (missingIds.length === 0) return;

    console.log(`[useMedia] Fetching ${missingIds.length} cross-namespace referenced media`);

    try {
      // Fetch in batches of 100 (Supabase .in() limit)
      const allData: any[] = [];
      for (let i = 0; i < missingIds.length; i += 100) {
        const batch = missingIds.slice(i, i + 100);
        // No is_deleted filter — referenced media must load even if soft-deleted
        // Access is granted via topic/sentence link, not deletion status
        const { data, error } = await supabase
          .from('media_items')
          .select('*')
          .in('id', batch);
        if (error) { console.error('[useMedia] fetchReferencedMedia error:', error); continue; }
        if (data) allData.push(...data);
      }

      if (allData.length === 0) return;

      // Fetch tags for these media
      const refIds = allData.map(m => m.id);
      const tagBatches: any[] = [];
      for (let i = 0; i < refIds.length; i += 100) {
        const batch = refIds.slice(i, i + 100);
        const { data: tagsData } = await supabase
          .from('media_tags')
          .select('*')
          .in('media_id', batch);
        if (tagsData) tagBatches.push(...tagsData);
      }

      const signedRef = await signMediaUrls([
        ...allData.map((m: any) => m.storage_path),
        ...allData.map((m: any) => storagePathFromUrl(m.poster_url)),
      ]);

      const enriched: MediaItem[] = allData.map(media => {
        const resolvedUrl = signedRef.get(media.storage_path) || media.public_url || '';
        const posterPath = storagePathFromUrl(media.poster_url);
        const resolvedPoster = posterPath ? signedRef.get(posterPath) || media.poster_url : media.poster_url;

        const mediaTags = tagBatches
          .filter(t => t.media_id === media.id)
          .map(t => (typeof t.tag === 'string' ? t.tag.toLowerCase().trim() : ''))
          .filter(Boolean);

        return {
          ...media,
          type: media.type as 'image' | 'video' | 'document' | 'model',
          url: resolvedUrl,
          poster_url: resolvedPoster,
          tags: mediaTags,
          topic_ids: [],
        };
      });


      // Merge into state (dedup by ID)
      setMediaItems(prev => {
        const existingIds = new Set(prev.map(m => m.id));
        const newItems = enriched.filter(m => !existingIds.has(m.id));
        if (newItems.length === 0) return prev;
        console.log(`[useMedia] Merged ${newItems.length} cross-namespace media into state`);
        return [...prev, ...newItems];
      });
    } catch (err) {
      console.error('[useMedia] fetchReferencedMedia failed:', err);
    }
  }, []);
  /**
   * Thumbnail for a 3D model, written after the first successful view.
   *
   * Tier 2 — background bookkeeping, exactly like `podcast_plays` and
   * `app_events`: no `mutate()`, no `.select()`, never a "Not saved" message.
   * Someone opening a model shared from another workspace has no right to
   * write here, and must not be told off for simply looking at it.
   */
  const saveModelPoster = useCallback(async (mediaId: string, storagePath: string, blob: Blob) => {
    try {
      const posterPath = `${storagePath}.poster.png`;
      const { error } = await supabase.storage
        .from('media')
        .upload(posterPath, blob, { contentType: 'image/png', upsert: true });
      if (error) return;
      // Stored in the old public shape purely as a record of WHERE the file
      // lives; every read signs it. The screen gets a signed link right away.
      const url = supabase.storage.from('media').getPublicUrl(posterPath).data.publicUrl;
      await supabase.from('media_items').update({ poster_url: url }).eq('id', mediaId);
      const viewable = (await signMediaUrl(posterPath)) || url;
      setMediaItems((prev) => prev.map((m) => (m.id === mediaId ? { ...m, poster_url: viewable } as MediaItem : m)));
    } catch {
      // silent by design
    }
  }, []);

  return {
    saveModelPoster,
    mediaItems,
    allTags,
    loading,
    uploading,
    fetchMedia,
    fetchReferencedMedia,
    uploadMedia,
    uploadMediaBlob,
    updateMediaDisplayName,
    deleteMedia,
    bulkDeleteMedia,
    addTag,
    removeTag,
    bulkAddTags,
    bulkRemoveTags,
    renameTagGlobally,
    deleteTagGlobally,
    linkMediaToTopic,
    unlinkMediaFromTopic,
    duplicateTopicMedia,
    getMediaForTopic,
    reorderTopicMedia,
    searchMedia,
    filterByTags,
    deduplicateMedia,
    isAuthenticated,
  };
}
