import { create } from 'zustand';

// Standalone tags that exist independently of media
interface MediaStoreState {
  standaloneTags: Set<string>;
  addStandaloneTag: (tag: string) => void;
  addBulkStandaloneTags: (input: string) => string[];
  removeStandaloneTag: (tag: string) => void;
  clearStandaloneTags: () => void;
}

export const useMediaStore = create<MediaStoreState>((set, get) => ({
  standaloneTags: new Set<string>(),
  
  addStandaloneTag: (tag: string) => {
    const normalized = tag.toLowerCase().trim();
    if (!normalized) return;
    set((state) => ({
      standaloneTags: new Set([...state.standaloneTags, normalized])
    }));
  },
  
  // Split input by spaces/commas and create individual tags
  addBulkStandaloneTags: (input: string) => {
    const tags = input
      .split(/[\s,]+/)
      .map(t => t.toLowerCase().trim())
      .filter(t => t.length > 0);
    
    if (tags.length === 0) return [];
    
    set((state) => ({
      standaloneTags: new Set([...state.standaloneTags, ...tags])
    }));
    
    return tags;
  },
  
  removeStandaloneTag: (tag: string) => {
    set((state) => {
      const newTags = new Set(state.standaloneTags);
      newTags.delete(tag);
      return { standaloneTags: newTags };
    });
  },
  
  clearStandaloneTags: () => {
    set({ standaloneTags: new Set() });
  },
}));
