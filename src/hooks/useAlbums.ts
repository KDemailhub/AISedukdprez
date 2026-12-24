import { useState, useEffect, useCallback, useContext } from 'react';
import { mutate, commitReorder } from '@/lib/db/write';
import { supabase } from '@/integrations/supabase/client';
import { useWorkspaceUserId } from './useWorkspaceUserId';
import { useAuth } from './useAuth';
import { MediaItem } from './useMedia';
import { getAdminName, getLicenseFromSession } from '@/lib/license';
import { applyAdminFilter } from '@/lib/adminFilter';
import { AlbumsCtx } from '@/contexts/sharedContexts';
import { recoverLapsedSession } from '@/lib/authRecovery';
import { signMediaUrl } from '@/lib/mediaUrl';


/**
 * Resolve a media address. The bucket is private, so this is a short-lived
 * signed link; the stored address is only a fallback for odd legacy rows.
 */
async function resolveMediaUrl(publicUrl: string | null, storagePath: string): Promise<string> {
  return (await signMediaUrl(storagePath)) || publicUrl || '';
}

export interface Album {
  id: string;
  user_id: string;
  name: string;
  description: string;
  cover_media_id: string | null;
  created_at: string;
  updated_at: string;
  media_count?: number;
  cover_url?: string;
}

export interface AlbumMedia {
  id: string;
  album_id: string;
  media_id: string;
  sort_order: number;
  created_at: string;
}

export function useAlbums() {
  // Return shared instance if available (provided by SharedDataProvider)
  const shared = useContext(AlbumsCtx);
  if (shared) return shared as ReturnType<typeof useAlbums>;

  const { user } = useAuth();
  const { userId: workspaceUserId } = useWorkspaceUserId();
  const effectiveUserId = user?.id ?? workspaceUserId;
  
  const [albums, setAlbums] = useState<Album[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchAlbums = useCallback(async (retry = false) => {
    setLoading(true);
    try {
      // Fetch albums
      let albumsQuery = supabase
        .from('albums')
        .select('*')
        .order('created_at', { ascending: false });
      albumsQuery = applyAdminFilter(albumsQuery);
      const { data: albumsData, error: albumsError } = await albumsQuery;
      
      if (albumsError) {
        console.error('Error fetching albums:', albumsError);
        throw albumsError;
      }

      if (albumsError) throw albumsError;

      // Fetch album media counts
      const { data: albumMediaData } = await supabase
        .from('album_media')
        .select('album_id, media_id');

      // Get cover URLs
      const enrichedAlbums = await Promise.all((albumsData || []).map(async (album) => {
        const mediaCount = (albumMediaData || []).filter(am => am.album_id === album.id).length;
        
        let coverUrl: string | undefined;
        if (album.cover_media_id) {
          const { data: coverMedia } = await supabase
            .from('media_items')
            .select('storage_path, public_url')
            .eq('id', album.cover_media_id)
            .single();
          
        if (coverMedia) {
            coverUrl = await resolveMediaUrl(coverMedia.public_url, coverMedia.storage_path);
          }
        } else {
          // Get first media item as cover
          const firstMedia = (albumMediaData || []).find(am => am.album_id === album.id);
          if (firstMedia) {
            const { data: mediaItem } = await supabase
              .from('media_items')
              .select('storage_path, public_url')
              .eq('id', firstMedia.media_id)
              .single();
            
            if (mediaItem) {
              coverUrl = await resolveMediaUrl(mediaItem.public_url, mediaItem.storage_path);
            }
          }
        }

        return {
          ...album,
          media_count: mediaCount,
          cover_url: coverUrl,
        };
      }));

      setAlbums(enrichedAlbums);
    } catch (err) {
      console.error('Error fetching albums:', err);
      if (!retry && (await recoverLapsedSession(err))) {
        setLoading(false);
        return fetchAlbums(true);
      }
    } finally {
      setLoading(false);
    }
  }, []);


  useEffect(() => {
    fetchAlbums();
  }, [fetchAlbums]);

  const createAlbum = async (name: string, description = '') => {
    const license = getLicenseFromSession();
    const currentAdminName = getAdminName(license);
    
    if (!currentAdminName) {
      console.error('createAlbum: No admin_name found in license session');
      throw new Error('No admin context – please log in again');
    }
    
    if (!effectiveUserId) {
      console.error('createAlbum: No user ID available');
      throw new Error('No user identity available');
    }
    
    const { data, error } = await supabase
      .from('albums')
      .insert({
        user_id: effectiveUserId,
        name,
        admin_name: currentAdminName,
        description,
      })
      .select()
      .single();

    if (error) {
      console.error('createAlbum insert error:', error);
      throw error;
    }

    const newAlbum = { ...data, media_count: 0 };
    setAlbums(prev => [newAlbum, ...prev]);
    return newAlbum;
  };

  const updateAlbum = async (id: string, updates: Partial<Pick<Album, 'name' | 'description' | 'cover_media_id'>>) => {
    await mutate({ table: 'albums', op: 'update', id, label: 'Album' }, () =>
      supabase.from('albums').update(updates).eq('id', id).select('id'));

    setAlbums(prev => prev.map(a => 
      a.id === id ? { ...a, ...updates } : a
    ));
  };

  const deleteAlbum = async (id: string) => {
    await mutate({ table: 'albums', op: 'delete', id, label: 'Delete album' }, () =>
      supabase.from('albums').delete().eq('id', id).select('id'));
    setAlbums(prev => prev.filter(a => a.id !== id));
  };

  const bulkDeleteAlbums = async (ids: string[]) => {
    const removed: string[] = [];
    const refused: string[] = [];
    for (const id of ids) {
      try {
        // Album contents first; an empty album_media set is normal, so that
        // write is not row-verified — only the album row itself is.
        await supabase.from('album_media').delete().eq('album_id', id);
        await mutate({ table: 'albums', op: 'delete', id, label: 'Delete album' }, () =>
          supabase.from('albums').delete().eq('id', id).select('id'));
        removed.push(id);
      } catch {
        refused.push(id);
      }
    }
    setAlbums(prev => prev.filter(a => !removed.includes(a.id)));
    if (refused.length > 0) {
      throw new Error(`${removed.length} of ${ids.length} albums deleted. ${refused.length} could not be deleted and are still there.`);
    }
  };


  const duplicateAlbum = async (albumId: string) => {
    const album = albums.find(a => a.id === albumId);
    if (!album) return null;

    // Create new album with admin_name
    const license = getLicenseFromSession();
    const currentAdminName = getAdminName(license);
    
    const { data: newAlbum, error: albumError } = await supabase
      .from('albums')
      .insert({
        user_id: effectiveUserId,
        name: `${album.name} (Copy)`,
        description: album.description,
        admin_name: currentAdminName,
      })
      .select()
      .single();

    if (albumError) throw albumError;

    // Copy all album media
    const { data: albumMedia } = await supabase
      .from('album_media')
      .select('*')
      .eq('album_id', albumId)
      .order('sort_order', { ascending: true });

    if (albumMedia && albumMedia.length > 0) {
      const newMediaLinks = albumMedia.map(am => ({
        album_id: newAlbum.id,
        media_id: am.media_id,
        sort_order: am.sort_order,
      }));

      await supabase.from('album_media').insert(newMediaLinks);
    }

    await fetchAlbums();
    return newAlbum;
  };

  // Get album media items with full details
  const getAlbumMedia = async (albumId: string): Promise<MediaItem[]> => {
    const { data: albumMedia, error: amError } = await supabase
      .from('album_media')
      .select('media_id, sort_order')
      .eq('album_id', albumId)
      .order('sort_order', { ascending: true });

    if (amError || !albumMedia) return [];

    const mediaIds = albumMedia.map(am => am.media_id);
    if (mediaIds.length === 0) return [];

    const { data: mediaItems, error: mediaError } = await supabase
      .from('media_items')
      .select('*')
      .in('id', mediaIds);

    if (mediaError || !mediaItems) return [];

    // Sort by album order and enrich with signed addresses
    const resolved = await Promise.all(
      albumMedia.map(async am => {
        const media = mediaItems.find(m => m.id === am.media_id);
        if (!media) return null;

        const url = await resolveMediaUrl(media.public_url, media.storage_path);

        return {
          ...media,
          type: media.type as 'image' | 'video',
          url,
        } as MediaItem;
      }),
    );
    const orderedMedia = resolved.filter(Boolean) as MediaItem[];

    return orderedMedia;
  };

  const addMediaToAlbum = async (albumId: string, mediaIds: string[]) => {
    // Get current max sort order
    const { data: existing } = await supabase
      .from('album_media')
      .select('sort_order')
      .eq('album_id', albumId)
      .order('sort_order', { ascending: false })
      .limit(1);

    let sortOrder = existing && existing.length > 0 ? existing[0].sort_order + 1 : 0;

    const inserts = mediaIds.map(mediaId => ({
      album_id: albumId,
      media_id: mediaId,
      sort_order: sortOrder++,
    }));

    const { error } = await supabase
      .from('album_media')
      .insert(inserts);

    if (error) {
      // Ignore duplicate key errors
      if (!error.message.includes('duplicate')) throw error;
    }

    await fetchAlbums();
  };

  const removeMediaFromAlbum = async (albumId: string, mediaIds: string[]) => {
    const refused: string[] = [];
    for (const mediaId of mediaIds) {
      try {
        await mutate({ table: 'album_media', op: 'delete', id: mediaId, label: 'Remove from album' }, () =>
          supabase.from('album_media').delete().eq('album_id', albumId).eq('media_id', mediaId).select('id'));
      } catch {
        refused.push(mediaId);
      }
    }

    await fetchAlbums();
    if (refused.length > 0) {
      throw new Error(`${refused.length} of ${mediaIds.length} items could not be removed from the album.`);
    }
  };

  const reorderAlbumMedia = async (albumId: string, orderedMediaIds: string[]) => {
    // Independent row updates; on refusal we refetch so the album shows the
    // order the database actually holds, not the one we hoped for.
    await commitReorder({
      ctx: { table: 'album_media', label: 'Album order' },
      table: 'album_media',
      ids: orderedMediaIds,
      scopeId: albumId,
      fallbackBuilds: orderedMediaIds.map((mediaId, index) => () =>
        supabase.from('album_media').update({ sort_order: index }).eq('album_id', albumId).eq('media_id', mediaId).select('id')),
      refetch: fetchAlbums,
    });
  };


  return {
    albums,
    loading,
    fetchAlbums,
    createAlbum,
    updateAlbum,
    deleteAlbum,
    bulkDeleteAlbums,
    duplicateAlbum,
    getAlbumMedia,
    addMediaToAlbum,
    removeMediaFromAlbum,
    reorderAlbumMedia,
  };
}
