import '@/types/fileSystem.d.ts';
import { MediaItem } from '@/store/appStore';

const DB_NAME = 'courseminds-db';
const STORE_NAME = 'folder-handles';

export async function saveDirectoryHandle(handle: FileSystemDirectoryHandle): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(handle, 'main-folder');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    };
    
    request.onerror = () => reject(request.error);
  });
}

export async function loadDirectoryHandle(): Promise<FileSystemDirectoryHandle | null> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const getRequest = store.get('main-folder');
      
      getRequest.onsuccess = () => resolve(getRequest.result || null);
      getRequest.onerror = () => reject(getRequest.error);
    };
    
    request.onerror = () => reject(request.error);
  });
}

export async function verifyPermission(handle: FileSystemDirectoryHandle): Promise<boolean> {
  const options = { mode: 'readwrite' as const };
  
  if ((await handle.queryPermission(options)) === 'granted') {
    return true;
  }
  
  if ((await handle.requestPermission(options)) === 'granted') {
    return true;
  }
  
  return false;
}

const IMAGE_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.svg', '.bmp'];
const VIDEO_EXTENSIONS = ['.mp4', '.webm', '.mov', '.avi', '.mkv'];

function getMediaType(filename: string): 'image' | 'video' | null {
  const ext = filename.toLowerCase().substring(filename.lastIndexOf('.'));
  if (IMAGE_EXTENSIONS.includes(ext)) return 'image';
  if (VIDEO_EXTENSIONS.includes(ext)) return 'video';
  return null;
}

export async function scanDirectory(handle: FileSystemDirectoryHandle): Promise<MediaItem[]> {
  const items: MediaItem[] = [];
  
  async function scanRecursive(dirHandle: FileSystemDirectoryHandle, path: string = '') {
    for await (const entry of dirHandle.values()) {
      if (entry.kind === 'file') {
        const mediaType = getMediaType(entry.name);
        if (mediaType) {
          const fileHandle = entry as FileSystemFileHandle;
          const file = await fileHandle.getFile();
          const url = URL.createObjectURL(file);
          
          items.push({
            id: `${path}${entry.name}`.replace(/[^a-zA-Z0-9]/g, '_'),
            name: entry.name,
            displayName: entry.name.substring(0, entry.name.lastIndexOf('.')),
            type: mediaType,
            url,
            fileHandle,
          });
        }
      } else if (entry.kind === 'directory') {
        await scanRecursive(entry as FileSystemDirectoryHandle, `${path}${entry.name}/`);
      }
    }
  }
  
  await scanRecursive(handle);
  return items;
}

export async function selectDirectory(): Promise<FileSystemDirectoryHandle | null> {
  try {
    const handle = await window.showDirectoryPicker({ mode: 'readwrite' });
    await saveDirectoryHandle(handle);
    return handle;
  } catch (err) {
    if ((err as Error).name !== 'AbortError') {
      console.error('Failed to select directory:', err);
    }
    return null;
  }
}

export function isFileSystemAccessSupported(): boolean {
  return 'showDirectoryPicker' in window;
}
