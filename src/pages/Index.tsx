import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useAppContext, type ViewType } from '@/contexts/AppContext';
import { Header } from '@/components/Header';
import { CourseEditorView } from '@/components/CourseEditorView';
import { ToastContainer } from '@/components/ToastContainer';
import { SectionErrorBoundary } from '@/components/SectionErrorBoundary';
import { useAutoSync } from '@/hooks/useAutoSync';
import { useLicense } from '@/contexts/LicenseContext';
import { useWorkspaceUserId } from '@/hooks/useWorkspaceUserId';
import { useToastContext } from '@/hooks/useToast';
import { trackEvent } from '@/lib/telemetry';
import { VIEW_LOADERS } from '@/lib/viewPreload';
import { getNavigationDirection } from '@/lib/uxCraft';

// Heavy views are code-split so initial load only ships the Editor shell.
// Stale-chunk resilient lazy: after a deploy the old chunk hash 404s; we
// retry once, then force a one-time hard reload so the user gets the new build.
function lazyWithRetry<T extends { default: React.ComponentType<any> }>(
  factory: () => Promise<T>,
  key: string,
) {
  return lazy(async () => {
    try {
      return await factory();
    } catch (err: any) {
      const msg = String(err?.message || err);
      const isChunkErr = /dynamically imported module|Failed to fetch|Importing a module script failed|ChunkLoadError/i.test(msg);
      if (!isChunkErr) throw err;
      try {
        // brief wait + retry in case it was a transient network blip
        await new Promise((r) => setTimeout(r, 400));
        return await factory();
      } catch {
        const flag = `__reloaded_for_chunk_${key}`;
        if (typeof window !== 'undefined' && !sessionStorage.getItem(flag)) {
          sessionStorage.setItem(flag, '1');
          window.location.reload();
        }
        throw err;
      }
    }
  });
}

const MediaLibraryView   = lazyWithRetry(() => VIEW_LOADERS.library().then(m => ({ default: m.MediaLibraryView })),   'MediaLibraryView');
const PresenterView      = lazyWithRetry(() => VIEW_LOADERS.presenter().then(m => ({ default: m.PresenterView })),         'PresenterView');
const MediaGalleryView   = lazyWithRetry(() => VIEW_LOADERS.gallery().then(m => ({ default: m.MediaGalleryView })),   'MediaGalleryView');
const PodcastView        = lazyWithRetry(() => VIEW_LOADERS.podcast().then(m => ({ default: m.PodcastView })),     'PodcastView');
const UserManagementPanel= lazyWithRetry(() => VIEW_LOADERS.users().then(m => ({ default: m.UserManagementPanel })), 'UserManagementPanel');
const AdminDashboard     = lazyWithRetry(() => VIEW_LOADERS.admin().then(m => ({ default: m.AdminDashboard })),       'AdminDashboard');

const VIEW_ORDER: ViewType[] = ['editor', 'library', 'presenter', 'gallery', 'podcast', 'users', 'admin'];

const ModuleSkeleton = ({ variant }: { variant: 'grid' | 'stage' | 'dashboard' }) => {
  if (variant === 'stage') {
    return (
      <div className="h-full w-full p-6 sm:p-10 flex flex-col gap-6 animate-pulse">
        <div className="h-9 w-2/5 max-w-md bg-muted squircle-sm" />
        <div className="h-4 w-1/4 max-w-xs bg-muted/70 rounded" />
        <div className="flex-1 bg-muted/40 squircle-lg border border-border/30" />
      </div>
    );
  }
  if (variant === 'dashboard') {
    return (
      <div className="h-full w-full max-w-6xl mx-auto p-4 sm:p-6 space-y-6 animate-pulse">
        <div className="h-8 w-56 bg-muted squircle-sm" />
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-24 bg-muted/60 squircle border border-border/30" />
          ))}
        </div>
        <div className="space-y-3">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-14 bg-muted/40 squircle-sm" />
          ))}
        </div>
      </div>
    );
  }
  return (
    <div className="h-full w-full p-4 sm:p-6 space-y-4 animate-pulse">
      <div className="flex items-center gap-3">
        <div className="h-10 flex-1 max-w-md bg-muted squircle-sm" />
        <div className="h-10 w-24 bg-muted/70 squircle-sm" />
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3 sm:gap-4">
        {Array.from({ length: 12 }).map((_, i) => (
          <div key={i} className="aspect-square bg-muted/60 squircle border border-border/30" />
        ))}
      </div>
    </div>
  );
};

const Index = () => {
  const [cinematicActive, setCinematicActive] = useState(false);
  const [ribbonOpen, setRibbonOpen] = useState(false);
  useEffect(() => {
    const update = (event: Event) => { setCinematicActive(!!(event as CustomEvent).detail); setRibbonOpen(false); };
    window.addEventListener('presenter-cinematic-active', update);
    return () => window.removeEventListener('presenter-cinematic-active', update);
  }, []);
  const { currentView, setCurrentView } = useAppContext();
  const prevViewRef = useRef<ViewType>(currentView);
  const viewDirection = getNavigationDirection(
    VIEW_ORDER.indexOf(prevViewRef.current),
    VIEW_ORDER.indexOf(currentView),
  );
  useEffect(() => {
    prevViewRef.current = currentView;
  }, [currentView]);
  const immersive = currentView === 'presenter' && cinematicActive;
  const { adminName, isLicenseValid, canPresent, canPodcast, canEdit, canManageMedia, isUploaderOnly, isSuperAdmin, isPodcastOnly, isPresenterOnly } = useLicense();
  const { addToast } = useToastContext();
  const { userId: workspaceUserId } = useWorkspaceUserId();

  // Activity: which module is in use. Tier 2 — never blocks, never fails loudly.
  useEffect(() => { trackEvent('view_change', { view: currentView }); }, [currentView]);

  // Initialize auto-sync for data persistence (Lovable Cloud → DB)
  const { lastSyncedAt, isSyncing } = useAutoSync();
  // Note: B2 bucket sync removed — all storage now lives in Lovable Cloud.

  // Reset view if non-SuperAdmin somehow lands on super-admin views
  useEffect(() => {
    if ((currentView === 'users' || currentView === 'admin') && !isSuperAdmin) {
      setCurrentView('editor');
    }
  }, [currentView, isSuperAdmin, setCurrentView]);

  // Immediately redirect restricted roles to their allowed view to prevent content flash
  useEffect(() => {
    if (isPodcastOnly && currentView !== 'podcast' && currentView !== 'gallery') {
      setCurrentView('podcast');
    }
    if (isPresenterOnly && currentView !== 'presenter' && currentView !== 'gallery') {
      setCurrentView('presenter');
    }
    if (canPodcast && !canEdit && !canManageMedia && currentView !== 'podcast' && currentView !== 'presenter') {
      setCurrentView('podcast');
    }
  }, [currentView, isPodcastOnly, isPresenterOnly, canPodcast, canEdit, canManageMedia, setCurrentView]);

  // Installed/offline launches must never restore a module the current role
  // cannot use. Installation changes display mode, never authorization.
  useEffect(() => {
    const allowed = new Set<string>();
    if (canEdit && !isUploaderOnly && !isPodcastOnly && !isPresenterOnly) allowed.add('editor');
    if (canManageMedia && !isPodcastOnly) allowed.add('library');
    if (canPresent) allowed.add('presenter');
    if ((canPresent || canManageMedia || canEdit) && !(canPodcast && !canEdit && !canManageMedia)) allowed.add('gallery');
    if (canPodcast) allowed.add('podcast');
    if (isSuperAdmin) { allowed.add('users'); allowed.add('admin'); }
    if (allowed.has(currentView)) return;
    const fallback = ['editor', 'library', 'presenter', 'podcast', 'gallery'].find((view) => allowed.has(view));
    if (fallback) setCurrentView(fallback as typeof currentView);
  }, [currentView, canEdit, canManageMedia, canPresent, canPodcast, isUploaderOnly, isPodcastOnly, isPresenterOnly, isSuperAdmin, setCurrentView]);

  return (
    <div className="flex flex-col h-[100dvh] bg-background overflow-hidden">
      <div className={immersive ? `fixed inset-x-0 top-0 z-[10020] bg-background transition-transform ${ribbonOpen ? 'translate-y-0' : '-translate-y-full pointer-events-none'}` : ''} {...(immersive && !ribbonOpen ? { inert: '' } : {})}>
        <Header lastSyncedAt={lastSyncedAt} isSyncing={isSyncing} />
      </div>
      {immersive && ribbonOpen && <style>{`[role="dialog"][data-state="open"], [data-radix-popper-content-wrapper] { z-index: 10070 !important; }`}</style>}
      {immersive && <button data-capture-ignore="1" aria-label={ribbonOpen ? 'Hide app navigation' : 'Show app navigation'} aria-expanded={ribbonOpen} onClick={() => setRibbonOpen(v => !v)} className="fixed left-1/2 -translate-x-1/2 z-[10030] rounded-b-lg bg-background/95 border border-border min-h-[44px] px-4 text-xs shadow-lg" style={{ top: ribbonOpen ? 64 : 0 }}>{ribbonOpen ? 'Hide navigation ↑' : 'Navigation ↓'}</button>}

      <main className="flex-1 overflow-hidden">
       <div
         key={currentView}
         className={
           currentView === 'presenter'
             ? 'h-full'
             : viewDirection < 0
               ? 'h-full animate-view-backward'
               : 'h-full animate-view-forward'
         }
       >
        {currentView === 'editor' && canEdit && !isPodcastOnly && !isPresenterOnly && (
          <SectionErrorBoundary name="Editor">
            <CourseEditorView />
          </SectionErrorBoundary>
        )}
        {currentView === 'library' && !isPodcastOnly && (
          <SectionErrorBoundary name="Media Library">
            <Suspense fallback={<ModuleSkeleton variant="grid" />}>
              <MediaLibraryView />
            </Suspense>
          </SectionErrorBoundary>
        )}
        {currentView === 'presenter' && (
          <SectionErrorBoundary name="Presenter">
            <Suspense fallback={<ModuleSkeleton variant="stage" />}>
              <PresenterView />
            </Suspense>
          </SectionErrorBoundary>
        )}
        {currentView === 'gallery' && !(canPodcast && !canEdit && !canManageMedia) && (
          <SectionErrorBoundary name="Gallery">
            <Suspense fallback={<ModuleSkeleton variant="grid" />}>
              <MediaGalleryView />
            </Suspense>
          </SectionErrorBoundary>
        )}
        {currentView === 'podcast' && (
          <SectionErrorBoundary name="Podcast">
            <Suspense fallback={<ModuleSkeleton variant="stage" />}>
              <PodcastView />
            </Suspense>
          </SectionErrorBoundary>
        )}
        {currentView === 'users' && isSuperAdmin && (
          <SectionErrorBoundary name="User Management">
            <Suspense fallback={<ModuleSkeleton variant="dashboard" />}>
              <UserManagementPanel />
            </Suspense>
          </SectionErrorBoundary>
        )}
        {currentView === 'admin' && isSuperAdmin && (
          <SectionErrorBoundary name="Admin Dashboard">
            <Suspense fallback={<ModuleSkeleton variant="dashboard" />}>
              <AdminDashboard />
            </Suspense>
          </SectionErrorBoundary>
        )}
       </div>
      </main>

      <ToastContainer />
    </div>
  );
};

export default Index;
