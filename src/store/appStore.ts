import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export interface MediaItem {
  id: string;
  name: string;
  displayName: string;
  type: 'image' | 'video';
  url: string;
  fileHandle?: FileSystemFileHandle;
}

export interface Topic {
  id: string;
  title: string;
  content: string;
  attachedMedia: string[]; // MediaItem IDs
}

export interface Course {
  id: string;
  title: string;
  description: string;
  topics: Topic[];
  createdAt: number;
  updatedAt: number;
}

export type ViewType = 'editor' | 'library' | 'presenter';

interface AppState {
  // View state
  currentView: ViewType;
  setCurrentView: (view: ViewType) => void;

  // Courses
  courses: Course[];
  selectedCourseId: string | null;
  selectedTopicId: string | null;
  
  // Media
  mediaItems: MediaItem[];
  folderHandle: FileSystemDirectoryHandle | null;
  
  // Settings
  apiKey: string;
  
  // Toast
  toasts: { id: string; message: string; type: 'success' | 'error' | 'info' }[];
  
  // Actions
  addCourse: (title: string, description?: string) => void;
  updateCourse: (id: string, updates: Partial<Omit<Course, 'id'>>) => void;
  deleteCourse: (id: string) => void;
  selectCourse: (id: string | null) => void;
  
  addTopic: (courseId: string, title: string) => void;
  updateTopic: (courseId: string, topicId: string, updates: Partial<Omit<Topic, 'id'>>) => void;
  deleteTopic: (courseId: string, topicId: string) => void;
  selectTopic: (id: string | null) => void;
  
  addMediaToTopic: (courseId: string, topicId: string, mediaId: string) => void;
  removeMediaFromTopic: (courseId: string, topicId: string, mediaId: string) => void;
  
  setMediaItems: (items: MediaItem[]) => void;
  addMediaItem: (item: MediaItem) => void;
  updateMediaDisplayName: (id: string, displayName: string) => void;
  
  setFolderHandle: (handle: FileSystemDirectoryHandle | null) => void;
  setApiKey: (key: string) => void;
  
  addToast: (message: string, type?: 'success' | 'error' | 'info') => void;
  removeToast: (id: string) => void;
}

const generateId = () => Math.random().toString(36).substring(2, 15);

export const useAppStore = create<AppState>()(
  persist(
    (set, get) => ({
      currentView: 'editor',
      courses: [],
      selectedCourseId: null,
      selectedTopicId: null,
      mediaItems: [],
      folderHandle: null,
      apiKey: '',
      toasts: [],

      setCurrentView: (view) => set({ currentView: view }),

      addCourse: (title, description = '') => {
        const newCourse: Course = {
          id: generateId(),
          title,
          description,
          topics: [],
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };
        set((state) => ({ 
          courses: [...state.courses, newCourse],
          selectedCourseId: newCourse.id,
        }));
        get().addToast(`Course "${title}" created`, 'success');
      },

      updateCourse: (id, updates) => {
        set((state) => ({
          courses: state.courses.map((c) =>
            c.id === id ? { ...c, ...updates, updatedAt: Date.now() } : c
          ),
        }));
      },

      deleteCourse: (id) => {
        const course = get().courses.find(c => c.id === id);
        set((state) => ({
          courses: state.courses.filter((c) => c.id !== id),
          selectedCourseId: state.selectedCourseId === id ? null : state.selectedCourseId,
          selectedTopicId: state.selectedCourseId === id ? null : state.selectedTopicId,
        }));
        if (course) get().addToast(`Course "${course.title}" deleted`, 'info');
      },

      selectCourse: (id) => set({ selectedCourseId: id, selectedTopicId: null }),

      addTopic: (courseId, title) => {
        const newTopic: Topic = {
          id: generateId(),
          title,
          content: '',
          attachedMedia: [],
        };
        set((state) => ({
          courses: state.courses.map((c) =>
            c.id === courseId
              ? { ...c, topics: [...c.topics, newTopic], updatedAt: Date.now() }
              : c
          ),
          selectedTopicId: newTopic.id,
        }));
        get().addToast(`Topic "${title}" added`, 'success');
      },

      updateTopic: (courseId, topicId, updates) => {
        set((state) => ({
          courses: state.courses.map((c) =>
            c.id === courseId
              ? {
                  ...c,
                  topics: c.topics.map((t) =>
                    t.id === topicId ? { ...t, ...updates } : t
                  ),
                  updatedAt: Date.now(),
                }
              : c
          ),
        }));
      },

      deleteTopic: (courseId, topicId) => {
        set((state) => ({
          courses: state.courses.map((c) =>
            c.id === courseId
              ? { ...c, topics: c.topics.filter((t) => t.id !== topicId), updatedAt: Date.now() }
              : c
          ),
          selectedTopicId: state.selectedTopicId === topicId ? null : state.selectedTopicId,
        }));
      },

      selectTopic: (id) => set({ selectedTopicId: id }),

      addMediaToTopic: (courseId, topicId, mediaId) => {
        set((state) => ({
          courses: state.courses.map((c) =>
            c.id === courseId
              ? {
                  ...c,
                  topics: c.topics.map((t) =>
                    t.id === topicId && !t.attachedMedia.includes(mediaId)
                      ? { ...t, attachedMedia: [...t.attachedMedia, mediaId] }
                      : t
                  ),
                }
              : c
          ),
        }));
        const media = get().mediaItems.find(m => m.id === mediaId);
        if (media) get().addToast(`Media linked: ${media.displayName}`, 'success');
      },

      removeMediaFromTopic: (courseId, topicId, mediaId) => {
        set((state) => ({
          courses: state.courses.map((c) =>
            c.id === courseId
              ? {
                  ...c,
                  topics: c.topics.map((t) =>
                    t.id === topicId
                      ? { ...t, attachedMedia: t.attachedMedia.filter((id) => id !== mediaId) }
                      : t
                  ),
                }
              : c
          ),
        }));
      },

      setMediaItems: (items) => set({ mediaItems: items }),
      
      addMediaItem: (item) => set((state) => ({ 
        mediaItems: [...state.mediaItems, item] 
      })),

      updateMediaDisplayName: (id, displayName) => {
        set((state) => ({
          mediaItems: state.mediaItems.map((m) =>
            m.id === id ? { ...m, displayName } : m
          ),
        }));
      },

      setFolderHandle: (handle) => set({ folderHandle: handle }),
      
      setApiKey: (key) => set({ apiKey: key }),

      addToast: (message, type = 'info') => {
        const id = generateId();
        set((state) => ({
          toasts: [...state.toasts, { id, message, type }],
        }));
        setTimeout(() => get().removeToast(id), 3000);
      },

      removeToast: (id) => {
        set((state) => ({
          toasts: state.toasts.filter((t) => t.id !== id),
        }));
      },
    }),
    {
      name: 'courseminds-storage',
      partialize: (state) => ({
        courses: state.courses,
        selectedCourseId: state.selectedCourseId,
        selectedTopicId: state.selectedTopicId,
        apiKey: state.apiKey,
        currentView: state.currentView,
      }),
    }
  )
);
