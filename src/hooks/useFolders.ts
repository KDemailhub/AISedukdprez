import { useState, useEffect, useCallback } from 'react';
import { mutate } from '@/lib/db/write';
import { supabase } from '@/integrations/supabase/client';
import { useWorkspaceUserId } from './useWorkspaceUserId';
import { useAuth } from './useAuth';
import { getAdminName, getLicenseFromSession } from '@/lib/license';
import { applyAdminFilter } from '@/lib/adminFilter';

export interface MediaFolder {
  id: string;
  user_id: string;
  name: string;
  parent_id: string | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface FolderItem {
  id: string;
  folder_id: string;
  media_id: string;
  created_at: string;
}

export function useFolders() {
  const { user } = useAuth();
  const { userId: workspaceUserId } = useWorkspaceUserId();
  const effectiveUserId = user?.id ?? workspaceUserId;
  
  const [folders, setFolders] = useState<MediaFolder[]>([]);
  const [folderItems, setFolderItems] = useState<FolderItem[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchFolders = useCallback(async () => {
    setLoading(true);
    try {
      let foldersQuery = (supabase as any).from('media_folders').select('*').order('sort_order', { ascending: true });
      foldersQuery = applyAdminFilter(foldersQuery);
      const [foldersRes, itemsRes] = await Promise.all([
        foldersQuery,
        (supabase as any).from('media_folder_items').select('*'),
      ]);
      
      if (foldersRes.error) throw foldersRes.error;
      if (itemsRes.error) throw itemsRes.error;
      
      setFolders(foldersRes.data || []);
      setFolderItems(itemsRes.data || []);
    } catch (err) {
      console.error('Error fetching folders:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchFolders();
  }, [fetchFolders]);

  const createFolder = async (name: string, parentId: string | null = null) => {
    const license = getLicenseFromSession();
    const currentAdminName = getAdminName(license);
    // Idempotent: check if folder already exists with same name + parent + admin
    let existingQuery = (supabase as any)
      .from('media_folders')
      .select('*')
      .eq('name', name);
    if (parentId) {
      existingQuery = existingQuery.eq('parent_id', parentId);
    } else {
      existingQuery = existingQuery.is('parent_id', null);
    }
    if (currentAdminName) {
      existingQuery = existingQuery.eq('admin_name', currentAdminName);
    }
    const { data: existing } = await existingQuery.limit(1);
    if (existing && existing.length > 0) {
      // Return existing folder, ensure it's in local state
      const folder = existing[0] as MediaFolder;
      setFolders(prev => prev.some(f => f.id === folder.id) ? prev : [...prev, folder]);
      return folder;
    }
    const { data, error } = await (supabase as any)
      .from('media_folders')
      .insert({ user_id: effectiveUserId, name, parent_id: parentId, admin_name: currentAdminName || null })
      .select()
      .single();
    
    if (error) throw error;
    setFolders(prev => [...prev, data]);
    return data as MediaFolder;
  };

  const renameFolder = async (id: string, name: string) => {
    await mutate({ table: 'media_folders', op: 'update', id, label: 'Rename folder' }, () =>
      (supabase as any).from('media_folders').update({ name }).eq('id', id).select('id'));
    setFolders(prev => prev.map(f => f.id === id ? { ...f, name } : f));
  };

  const deleteFolder = async (id: string) => {
    await mutate({ table: 'media_folders', op: 'delete', id, label: 'Delete folder' }, () =>
      (supabase as any).from('media_folders').delete().eq('id', id).select('id'));
    setFolders(prev => prev.filter(f => f.id !== id));
    setFolderItems(prev => prev.filter(fi => fi.folder_id !== id));
  };


  const addMediaToFolder = async (folderId: string, mediaIds: string[]) => {
    const inserts = mediaIds.map(media_id => ({ folder_id: folderId, media_id }));
    
    const { data, error } = await (supabase as any)
      .from('media_folder_items')
      .upsert(inserts, { onConflict: 'folder_id,media_id', ignoreDuplicates: true })
      .select();
    
    if (error) {
      // Still ignore duplicate errors as a safety net
      if (!error.message.includes('duplicate') && error.code !== '23505') throw error;
    }
    if (data) {
      setFolderItems(prev => {
        const existingKeys = new Set(prev.map(fi => `${fi.folder_id}-${fi.media_id}`));
        const newItems = data.filter((d: any) => !existingKeys.has(`${d.folder_id}-${d.media_id}`));
        return [...prev, ...newItems];
      });
    }
  };

  const removeMediaFromFolder = async (folderId: string, mediaIds: string[]) => {
    const refused: string[] = [];
    for (const mediaId of mediaIds) {
      try {
        await mutate({ table: 'media_folder_items', op: 'delete', id: mediaId, label: 'Remove from folder' }, () =>
          (supabase as any).from('media_folder_items').delete().eq('folder_id', folderId).eq('media_id', mediaId).select('id'));
      } catch {
        refused.push(mediaId);
      }
    }

    setFolderItems(prev => 
      prev.filter(fi => !(fi.folder_id === folderId && mediaIds.includes(fi.media_id) && !refused.includes(fi.media_id)))
    );
    if (refused.length > 0) {
      throw new Error(`${refused.length} of ${mediaIds.length} items could not be removed from the folder.`);
    }
  };


  const moveMediaToFolder = async (targetFolderId: string, mediaIds: string[]) => {
    // Remove from all current folders first
    for (const mediaId of mediaIds) {
      await (supabase as any)
        .from('media_folder_items')
        .delete()
        .eq('media_id', mediaId);
    }
    
    // Add to target folder
    if (targetFolderId !== 'root') {
      await addMediaToFolder(targetFolderId, mediaIds);
    }
    
    // Refresh
    await fetchFolders();
  };

  const copyMediaToFolder = async (targetFolderId: string, mediaIds: string[]) => {
    // Copy = add to target folder WITHOUT removing from existing folders
    if (targetFolderId !== 'root') {
      await addMediaToFolder(targetFolderId, mediaIds);
    }
    await fetchFolders();
  };

  const getMediaIdsInFolder = (folderId: string | null): string[] => {
    if (!folderId) return [];
    return folderItems
      .filter(fi => fi.folder_id === folderId)
      .map(fi => fi.media_id);
  };

  const getChildFolders = (parentId: string | null): MediaFolder[] => {
    return folders.filter(f => f.parent_id === parentId);
  };

  const getFolderPath = (folderId: string | null): MediaFolder[] => {
    const path: MediaFolder[] = [];
    let currentId = folderId;
    while (currentId) {
      const folder = folders.find(f => f.id === currentId);
      if (!folder) break;
      path.unshift(folder);
      currentId = folder.parent_id;
    }
    return path;
  };

  // Get media IDs that are NOT in any folder
  const getUnfolderedMediaIds = (): Set<string> => {
    const folderedIds = new Set(folderItems.map(fi => fi.media_id));
    return folderedIds;
  };

  return {
    folders,
    folderItems,
    loading,
    createFolder,
    renameFolder,
    deleteFolder,
    addMediaToFolder,
    removeMediaFromFolder,
    moveMediaToFolder,
    copyMediaToFolder,
    getMediaIdsInFolder,
    getChildFolders,
    getFolderPath,
    getUnfolderedMediaIds,
    fetchFolders,
  };
}
