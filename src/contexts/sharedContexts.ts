import { createContext } from 'react';

// These contexts hold the shared instances of useCourses, useMedia, and useAlbums.
// When SharedDataProvider is mounted, all hooks that check these contexts
// will return the shared instance instead of creating their own state.
export const CoursesCtx = createContext<any>(null);
export const MediaCtx = createContext<any>(null);
export const AlbumsCtx = createContext<any>(null);
