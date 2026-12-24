import { useAppContext, ViewType } from '@/contexts/AppContext';
import { useLicense } from '@/contexts/LicenseContext';
import { useAiCredits } from '@/hooks/useAiCredits';
import { BookOpen, Image, Images, Presentation, LogOut, Headphones, Sparkles, Users, Menu, Settings, Activity } from 'lucide-react';
import { SettingsSheet } from './SettingsSheet';
import { OfflineIndicator } from './offline/OfflineIndicator';
import { useOffline } from '@/contexts/OfflineContext';

import { AppManual } from './AppManual';
import { cn } from '@/lib/utils';
import { UndoRedoToolbar } from './UndoRedoToolbar';
import { DataTransferManager } from './DataTransferManager';
import { ActivityIndicator } from './ActivityIndicator';
import { useState } from 'react';
import { motion } from 'framer-motion';
import { useCompactLayout } from '@/hooks/use-mobile';
import { preloadViewModule } from '@/lib/viewPreload';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

import { BrandLogo } from '@/components/BrandLogo';

const InKDLogo = () => <BrandLogo className="h-8" />;

interface HeaderProps {
  lastSyncedAt?: Date | null;
  isSyncing?: boolean;
}

export function Header({ lastSyncedAt, isSyncing = false }: HeaderProps) {
  const { currentView, setCurrentView } = useAppContext();
  const { license, clearLicense, canEdit, canManageMedia, canPresent, canPodcast, isUploaderOnly, isSuperAdmin } = useLicense();
  const { creditsLimit, remaining } = useAiCredits();
  // Single source of truth for connectivity (probe-based), shared with the
  // offline chip so the header can never show "Offline" and "Synced" at once.
  const { online: isOnline } = useOffline();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const isMobile = useCompactLayout();



  const tabs: { id: ViewType; label: string; icon: React.ReactNode }[] = [];
  
  if (canEdit && !isUploaderOnly) {
    tabs.push({ id: 'editor', label: 'Course Editor', icon: <BookOpen className="h-4 w-4" /> });
  }
  // Media Library is for people who curate media (editor/media/uploader).
  // Presenters/podcast users get the read-only Media Gallery instead.
  if (canManageMedia) {
    tabs.push({ id: 'library', label: 'Media Library', icon: <Image className="h-4 w-4" /> });
  }
  if (canPresent && !isUploaderOnly) {
    tabs.push({ id: 'presenter', label: 'Presenter', icon: <Presentation className="h-4 w-4" /> });
  }
  // Media Gallery = read-only browsing surface. Show it for everyone EXCEPT
  // podcast-only accounts (podcast users only need Podcast + Gallery? No — the
  // gallery is content-heavy; podcast-only should stay focused on Podcast).
  if ((canPresent || canManageMedia || canEdit) && !(canPodcast && !canEdit && !canManageMedia)) {
    tabs.push({ id: 'gallery', label: 'Media Gallery', icon: <Images className="h-4 w-4" /> });
  }
  if (canPodcast && !isUploaderOnly) {
    tabs.push({ id: 'podcast', label: 'Podcast', icon: <Headphones className="h-4 w-4" /> });
  }
  if (isSuperAdmin) {
    tabs.push({ id: 'users', label: 'Users', icon: <Users className="h-4 w-4" /> });
    tabs.push({ id: 'admin', label: 'Admin', icon: <Activity className="h-4 w-4" /> });
  }

  const currentTab = tabs.find(t => t.id === currentView);

  const handleSignOut = () => {
    clearLicense();
  };

  if (isMobile) {
    return (
      <>
        <header className="glass-panel-elevated border-b border-border/50 sticky top-0 z-40">
          <div className="flex items-center justify-between px-3 py-2.5">
            <div className="flex items-center gap-2 min-w-0">
              <button
                aria-label="Open navigation"
                onClick={() => setMobileMenuOpen(true)}
                className="p-2 rounded-lg hover:bg-muted transition-colors min-h-[44px] min-w-[44px] flex items-center justify-center"
              >
                <Menu className="h-5 w-5" />
              </button>
              <InKDLogo />
              <span className="text-sm font-medium truncate max-w-[120px]">{currentTab?.label || 'Kartik Dholakia'}</span>
            </div>
            <div className="flex items-center gap-1.5">
              {canEdit && <UndoRedoToolbar />}
              <OfflineIndicator />
              <ActivityIndicator isOnline={isOnline} lastSynced={lastSyncedAt || null} isSyncing={isSyncing} />
            </div>
          </div>
        </header>

        <Sheet open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
          <SheetContent side="left" className="w-[min(340px,90vw)] p-0 flex flex-col h-[100dvh]">
            <SheetHeader className="p-4 border-b border-border/50">
              <SheetTitle className="flex items-center gap-2">
                <InKDLogo />
                <span className="text-gradient text-lg font-semibold">Kartik Dholakia</span>
              </SheetTitle>
            </SheetHeader>

            <div className="flex-1 overflow-y-auto p-2">
              <nav className="space-y-1">
                {tabs.map((tab) => (
                  <button
                    key={tab.id}
                    onMouseEnter={() => preloadViewModule(tab.id)}
                    onFocus={() => preloadViewModule(tab.id)}
                    onClick={() => {
                      setCurrentView(tab.id);
                      setMobileMenuOpen(false);
                    }}
                    className={cn(
                      'w-full flex items-center gap-3 px-4 py-3 squircle-sm tap-press text-sm font-medium min-h-[44px]',
                      currentView === tab.id
                        ? 'bg-primary text-primary-foreground shadow-lg'
                        : 'text-muted-foreground hover:text-foreground hover:bg-muted'
                    )}
                  >
                    {tab.icon}
                    {tab.label}
                  </button>
                ))}
              </nav>
            </div>

            <div className="border-t border-border/50 p-3 space-y-2">
              {creditsLimit != null && (
                <div className="flex items-center gap-1.5 px-3 py-2 squircle-sm bg-muted/50 border border-border/50">
                  <Sparkles className="h-3.5 w-3.5 text-primary" />
                  <span className="text-xs font-medium text-muted-foreground tabular-nums">
                    AI: {remaining}/{creditsLimit}
                  </span>
                </div>
              )}
              <div className="px-3 text-sm text-muted-foreground truncate">{license?.username}</div>
              <div className="flex items-center gap-1 px-3">
                <AppManual />
                {canEdit && !isUploaderOnly && <DataTransferManager />}
              </div>
              <button onClick={() => { setSettingsOpen(true); setMobileMenuOpen(false); }} className="w-full flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-muted min-h-[44px]">
                <Settings className="h-5 w-5" /> Settings
              </button>
              <button onClick={handleSignOut} className="w-full flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-muted min-h-[44px]">
                <LogOut className="h-5 w-5" /> Sign Out
              </button>
            </div>
          </SheetContent>
        </Sheet>
        <SettingsSheet open={settingsOpen} onOpenChange={setSettingsOpen} />
      </>
    );
  }

  return (
    <header className="glass-panel-elevated border-b border-border/50 sticky top-0 z-40">
      <div className="flex items-center justify-between gap-3 px-5 py-2 min-w-0">
        <div className="flex items-center gap-2.5">
          <div className="flex items-center gap-2">
            <InKDLogo />
            <h1 className="text-lg font-semibold tracking-tight">
              <span className="text-gradient">Kartik Dholakia</span>
            </h1>
          </div>
        </div>

        {/* Segmented nav — fixed anchor bar with travelling highlight & hover/focus chunk preloading */}
        <nav className="soft-strip flex min-w-0 overflow-x-auto items-center gap-1 squircle border border-border/60 bg-muted/40 p-1 backdrop-blur-sm">
          {tabs.map((tab) => {
            const isActive = currentView === tab.id;
            return (
              <button
                key={tab.id}
                onMouseEnter={() => preloadViewModule(tab.id)}
                onFocus={() => preloadViewModule(tab.id)}
                onClick={() => setCurrentView(tab.id)}
                className={cn(
                  'relative flex shrink-0 items-center gap-2 px-3.5 py-1.5 squircle-sm tap-press text-sm font-medium whitespace-nowrap transition-colors',
                  isActive
                    ? 'text-foreground'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {isActive && (
                  <motion.span
                    layoutId="inkd-active-nav-tab"
                    transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                    className="absolute inset-0 squircle-sm bg-card shadow-[var(--shadow-card)] border border-border/50"
                    aria-hidden="true"
                  />
                )}
                <span className="relative z-10 flex items-center gap-2">
                  {tab.icon}
                  {tab.label}
                </span>
              </button>
            );
          })}
        </nav>

        <div className="flex shrink-0 items-center gap-2">
          {canEdit && <UndoRedoToolbar />}
          <OfflineIndicator />
          <ActivityIndicator isOnline={isOnline} lastSynced={lastSyncedAt || null} isSyncing={isSyncing} />
          {/* Compact identity cluster: credits + username in one quiet pill */}
          {(creditsLimit != null || license?.username) && (
            <div className="hidden sm:flex items-center gap-2 px-2.5 py-1 rounded-lg bg-muted/50 border border-border/50">
              {creditsLimit != null && (
                <span className="flex items-center gap-1" title="AI credits remaining">
                  <Sparkles className="h-3.5 w-3.5 text-primary" />
                  <span className="text-xs font-medium text-muted-foreground tabular-nums">
                    {remaining}/{creditsLimit}
                  </span>
                </span>
              )}
              {creditsLimit != null && license?.username && (
                <span className="h-3 w-px bg-border" aria-hidden />
              )}
              {license?.username && (
                <span className="text-xs text-muted-foreground max-w-[120px] truncate">{license.username}</span>
              )}
            </div>
          )}
          <AppManual />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button aria-label="Account menu" className="min-h-[44px] min-w-[44px] p-2 rounded-lg hover:bg-muted transition-colors text-muted-foreground hover:text-foreground">
                <LogOut className="h-5 w-5" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              {canEdit && !isUploaderOnly && !(!canEdit && canPresent) && !(!canEdit && canPodcast) && <DataTransferManager />}
              <DropdownMenuItem onClick={() => setSettingsOpen(true)}>
                <Settings className="h-4 w-4 mr-2" />
                Settings
              </DropdownMenuItem>
              <DropdownMenuItem onClick={handleSignOut}>
                <LogOut className="h-4 w-4 mr-2" />
                Sign Out
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      <SettingsSheet open={settingsOpen} onOpenChange={setSettingsOpen} />
    </header>
  );
}
