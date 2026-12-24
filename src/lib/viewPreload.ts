import type { ViewType } from '@/contexts/AppContext';

export const VIEW_LOADERS: Record<Exclude<ViewType, 'editor'>, () => Promise<any>> = {
  library: () => import('@/components/MediaLibraryView'),
  presenter: () => import('@/components/PresenterView'),
  gallery: () => import('@/components/MediaGalleryView'),
  podcast: () => import('@/components/podcast/PodcastView'),
  users: () => import('@/components/UserManagementPanel'),
  admin: () => import('@/components/AdminDashboard'),
};

const prefetched = new Set<string>();

/**
 * Warms the lazy chunk for a target module on hover/focus so clicking a tab
 * feels instantaneous instead of waiting for network fetch + parse.
 */
export function preloadViewModule(view: ViewType): void {
  if (view === 'editor' || prefetched.has(view)) return;
  const loader = VIEW_LOADERS[view];
  if (!loader) return;
  prefetched.add(view);
  void loader().catch(() => {
    prefetched.delete(view);
  });
}
