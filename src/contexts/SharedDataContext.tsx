import React, { useEffect, useRef } from 'react';
import { useCourses } from '@/hooks/useCourses';
import { useMedia } from '@/hooks/useMedia';
import { useAlbums } from '@/hooks/useAlbums';
import { useLicense } from '@/contexts/LicenseContext';
// Force HMR refresh - context identity fix
import { CoursesCtx, MediaCtx, AlbumsCtx } from './sharedContexts';

/**
 * SharedDataProvider wraps the app so there is exactly ONE instance
 * of useCourses(), useMedia(), and useAlbums(). All child components
 * that call these hooks will automatically receive the shared state,
 * eliminating the "switch module and see stale data" problem.
 *
 * It also watches the license context so that when a user logs in
 * (or the admin identity changes), data is re-fetched with the
 * correct admin_name filter.
 */
export function SharedDataProvider({ children }: { children: React.ReactNode }) {
  const coursesData = useCourses();
  const mediaData = useMedia();
  const albumsData = useAlbums();
  const { adminName, isSuperAdmin, viewableAdmins, isLicenseValid } = useLicense();

  // Track the identity key so we only re-fetch when it actually changes
  const identityKey = `${adminName}|${isSuperAdmin}|${(viewableAdmins || []).join(',')}`;
  const prevIdentityRef = useRef<string | null>(null);

  useEffect(() => {
    // Skip initial render (hooks already fetch on mount)
    if (prevIdentityRef.current === null) {
      prevIdentityRef.current = identityKey;
      // If already logged in on mount (session restore), trigger a fetch
      if (isLicenseValid) {
        coursesData.fetchCourses();
        mediaData.fetchMedia();
        albumsData.fetchAlbums();
      }
      return;
    }

    // Re-fetch when identity changes (login, logout, admin switch)
    if (identityKey !== prevIdentityRef.current) {
      prevIdentityRef.current = identityKey;
      if (isLicenseValid) {
        coursesData.fetchCourses();
        mediaData.fetchMedia();
        albumsData.fetchAlbums();
      }
    }
  }, [identityKey, isLicenseValid]);

  return (
    <CoursesCtx.Provider value={coursesData}>
      <MediaCtx.Provider value={mediaData}>
        <AlbumsCtx.Provider value={albumsData}>
          {children}
        </AlbumsCtx.Provider>
      </MediaCtx.Provider>
    </CoursesCtx.Provider>
  );
}
