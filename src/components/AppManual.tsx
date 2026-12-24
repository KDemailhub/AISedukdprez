import { useState } from 'react';
import { 
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger 
} from '@/components/ui/dialog';
import { ScrollArea } from '@/components/ui/scroll-area';
import { HelpCircle, BookOpen, Image, Presentation, Images, Headphones, Users, Shield, Keyboard, CloudDownload, Sparkles, Search } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useLicense } from '@/contexts/LicenseContext';

const allSections = [
  { id: 'overview', label: 'Overview', icon: <BookOpen className="h-4 w-4" />, adminOnly: false, roles: [] },
  { id: 'media', label: 'Media Library', icon: <Image className="h-4 w-4" />, adminOnly: false, roles: ['editor', 'uploader'] },
  { id: 'courses', label: 'Course Editor', icon: <BookOpen className="h-4 w-4" />, adminOnly: false, roles: ['editor'] },
  { id: 'presenter', label: 'Presenter', icon: <Presentation className="h-4 w-4" />, adminOnly: false, roles: ['editor', 'presenter'] },
  { id: 'gallery', label: 'Media Gallery', icon: <Images className="h-4 w-4" />, adminOnly: false, roles: ['editor', 'uploader', 'presenter'] },
  { id: 'podcast', label: 'Podcast', icon: <Headphones className="h-4 w-4" />, adminOnly: false, roles: ['editor', 'podcast'] },
  { id: 'knowledge', label: 'Knowledge Base', icon: <Search className="h-4 w-4" />, adminOnly: false, roles: [] },
  { id: 'users', label: 'User Management', icon: <Users className="h-4 w-4" />, adminOnly: true, roles: [] },
  { id: 'roles', label: 'Roles & Permissions', icon: <Shield className="h-4 w-4" />, adminOnly: true, roles: [] },
  { id: 'ai-credits', label: 'AI Credits & Limits', icon: <Sparkles className="h-4 w-4" />, adminOnly: true, roles: [] },
  { id: 'architecture', label: 'System Architecture', icon: <CloudDownload className="h-4 w-4" />, adminOnly: true, roles: [] },
  { id: 'shortcuts', label: 'Keyboard Shortcuts', icon: <Keyboard className="h-4 w-4" />, adminOnly: false, roles: [] },
];

export function AppManual() {
  const [activeSection, setActiveSection] = useState('overview');
  const { isSuperAdmin, canEdit, canUpload, canPresent, canPodcast } = useLicense();

  const sections = allSections.filter(s => {
    if (s.adminOnly) return isSuperAdmin;
    if (s.roles.length === 0) return true;
    if (isSuperAdmin) return true;
    return s.roles.some(r => {
      if (r === 'editor') return canEdit;
      if (r === 'uploader') return canUpload;
      if (r === 'presenter') return canPresent;
      if (r === 'podcast') return canPodcast;
      return false;
    });
  });

  return (
    <Dialog>
      <DialogTrigger asChild>
        <button
          className="p-2 rounded-lg hover:bg-muted transition-colors text-muted-foreground hover:text-foreground"
          title="Application Manual"
        >
          <HelpCircle className="h-5 w-5" />
        </button>
      </DialogTrigger>
      <DialogContent className="max-w-4xl h-[80vh] p-0 gap-0">
        <DialogHeader className="p-4 pb-0">
          <DialogTitle className="flex items-center gap-2">
            <BookOpen className="h-5 w-5 text-primary" />
            Kartik Dholakia Application Manual
          </DialogTitle>
        </DialogHeader>
        <div className="flex flex-1 min-h-0 border-t border-border/50 mt-3">
          <nav className="w-48 border-r border-border/50 p-2 space-y-0.5">
            {sections.map(s => (
              <button
                key={s.id}
                onClick={() => setActiveSection(s.id)}
                className={cn(
                  'w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm transition-colors text-left',
                  activeSection === s.id
                    ? 'bg-primary/15 text-primary font-medium'
                    : 'text-muted-foreground hover:text-foreground hover:bg-muted/50'
                )}
              >
                {s.icon}
                {s.label}
              </button>
            ))}
          </nav>
          <ScrollArea className="flex-1 p-6">
            {activeSection === 'overview' && <OverviewSection sections={sections} />}
            {activeSection === 'media' && <MediaSection />}
            {activeSection === 'courses' && <CoursesSection />}
            {activeSection === 'presenter' && <PresenterSection />}
            {activeSection === 'gallery' && <GallerySection />}
            {activeSection === 'podcast' && <PodcastSection />}
            {activeSection === 'knowledge' && <KnowledgeSection />}
            {activeSection === 'users' && isSuperAdmin && <UsersSection />}
            {activeSection === 'roles' && isSuperAdmin && <RolesSection />}
            {activeSection === 'ai-credits' && isSuperAdmin && <AiCreditsSection />}
            {activeSection === 'architecture' && isSuperAdmin && <ArchitectureSection />}
            {activeSection === 'shortcuts' && <ShortcutsSection />}
          </ScrollArea>
        </div>
      </DialogContent>
    </Dialog>
  );
}

const H = ({ children }: { children: React.ReactNode }) => <h2 className="text-lg font-semibold mb-3 text-foreground">{children}</h2>;
const P = ({ children }: { children: React.ReactNode }) => <p className="text-sm text-muted-foreground mb-3 leading-relaxed">{children}</p>;
const Li = ({ children }: { children: React.ReactNode }) => <li className="text-sm text-muted-foreground mb-1.5 leading-relaxed">{children}</li>;
const Tip = ({ children }: { children: React.ReactNode }) => (
  <div className="mt-3 p-3 rounded-lg bg-primary/5 border border-primary/10">
    <p className="text-sm text-muted-foreground"><span className="font-medium text-foreground">Tip: </span>{children}</p>
  </div>
);
const Note = ({ children }: { children: React.ReactNode }) => (
  <div className="mt-3 p-3 rounded-lg bg-muted/50 border border-border/50">
    <p className="text-sm text-muted-foreground"><span className="font-medium text-foreground">Note: </span>{children}</p>
  </div>
);

interface SectionDef { id: string; label: string; icon: React.ReactNode }

function OverviewSection({ sections }: { sections: SectionDef[] }) {
  const visibleModules = sections.filter(s => s.id !== 'overview' && s.id !== 'shortcuts' && s.id !== 'users' && s.id !== 'roles' && s.id !== 'architecture');
  const descriptions: Record<string, string> = {
    media: 'Upload, organize, tag, and manage all media assets (images, videos, PDFs).',
    courses: 'Create and manage courses with topics, rich text content, and linked media.',
    presenter: 'Present topics with their linked media in a full-screen slideshow mode.',
    gallery: 'Browse media in a gallery view with album slideshows.',
    podcast: 'Listen to and follow along with course topic audio.',
  };

  return (
    <div>
      <H>Welcome to Kartik Dholakia</H>
      <P>Kartik Dholakia is a comprehensive media and course management platform. Navigate between modules using the tabs in the header bar.</P>
      <h3 className="text-sm font-semibold mt-4 mb-2 text-foreground">Your Modules</h3>
      <ul className="space-y-2 mb-4">
        {visibleModules.map(s => (
          <li key={s.id} className="flex items-start gap-3 pl-2">
            <span className="mt-0.5 text-primary">{s.icon}</span>
            <div><span className="text-sm font-medium text-foreground">{s.label}</span> — <span className="text-sm text-muted-foreground">{descriptions[s.id] || ''}</span></div>
          </li>
        ))}
      </ul>
      <P>Use the Undo/Redo toolbar to revert recent changes. The Activity Indicator shows sync status and online/offline state.</P>
    </div>
  );
}

function MediaSection() {
  return (
    <div>
      <H>Media Library & Gallery</H>
      <P>Upload, organize, tag, and share images, videos, audio, PDFs, and documents. Files live in tenant-scoped storage and are de-duplicated by checksum on upload.</P>
      <h3 className="text-sm font-semibold mt-4 mb-2 text-foreground">You can:</h3>
      <ul className="list-disc pl-6 mb-3">
        <Li>Drag-and-drop or click upload — duplicates are detected automatically and skipped.</Li>
        <Li>Create nested folders and albums; reorder via drag-and-drop.</Li>
        <Li>Add tags (multiple), then filter by tag with flexible / partial / exact match modes.</Li>
        <Li>Bulk select to move, tag, download (as ZIP), or soft-delete.</Li>
        <Li>Restore from Archive or permanently delete (editor/super-admin only).</Li>
        <Li>Open any item in a side-by-side preview with EXIF data.</Li>
        <Li>Share a filtered Gallery view by copying the URL — search, tags, and tab are encoded in it.</Li>
      </ul>
      <Tip>Soft-delete keeps items recoverable from the Archive. Permanent delete also clears storage and cascades to album/topic links.</Tip>
    </div>
  );
}

function CoursesSection() {
  return (
    <div>
      <H>Course Editor</H>
      <P>Courses contain ordered topics. Topics carry rich text, presenter notes, podcast script, and linked media.</P>
      <h3 className="text-sm font-semibold mt-4 mb-2 text-foreground">You can:</h3>
      <ul className="list-disc pl-6 mb-3">
        <Li>Create courses and topics; mark topics as draft or published.</Li>
        <Li>Use the AI assistant to generate a full course outline or topic content (counts against the user's monthly AI credits).</Li>
        <Li>Apply a Course Template to clone an existing structure.</Li>
        <Li>Link media sentence-by-sentence so the right asset shows up during presentation and podcast playback.</Li>
        <Li>Attach Knowledge Base entries (topics, media, links) for AI-grounded answers.</Li>
        <Li>Open <strong>History</strong> in the editor to restore any of the last 20 auto-snapshots, or save a manual snapshot.</Li>
      </ul>
      <Note>Editing requires the <strong>editor</strong> role. Snapshots are also saved before any AI generation and before a restore.</Note>
    </div>
  );
}

function PresenterSection() {
  return (
    <div>
      <H>Presenter</H>
      <P>Cinematic full-screen presentation of a topic and its linked media.</P>
      <ul className="list-disc pl-6 mb-3">
        <Li>Arrow keys, space, and PageUp/Down to navigate; <kbd>F</kbd> fullscreen; <kbd>B</kbd> blackout; <kbd>Esc</kbd> exits.</Li>
        <Li>Toggle Presenter Notes overlay for talk-track without exposing it to the audience.</Li>
        <Li>Drawing canvas overlay — annotate any slide, save the result back to the media library.</Li>
        <Li>Reads topic status: only <strong>published</strong> topics show in audience mode.</Li>
      </ul>
      <Tip>Drawings are saved into your tenant's media bucket and tagged so you can find them later.</Tip>
    </div>
  );
}

function GallerySection() {
  return (
    <div>
      <H>Media Gallery</H>
      <P>Read-friendly browsing surface for everyone who needs to see media but not manage it.</P>
      <ul className="list-disc pl-6 mb-3">
        <Li>Grid view with tag and search filters; open an album to play its slideshow.</Li>
        <Li>All filter state is reflected in the URL — bookmarkable and shareable.</Li>
        <Li>Lightbox supports keyboard navigation and side-by-side compare.</Li>
      </ul>
    </div>
  );
}

function PodcastSection() {
  return (
    <div>
      <H>Podcast</H>
      <P>Plays a topic as an audio lesson, with media changing in sync with each sentence.</P>
      <ul className="list-disc pl-6 mb-3">
        <Li>Play / pause / seek; audio track, pitch, and speed are user-configurable in Settings.</Li>
        <Li>Scrubber chips above the controls — click any chip to jump to that sentence.</Li>
        <Li>Auto-advance to the next topic at the end of the script (toggle-able).</Li>
        <Li>When no media is linked to a sentence, a lyric card fallback is shown.</Li>
        <Li>Play analytics (completed / duration) are logged for super-admin reporting.</Li>
      </ul>
    </div>
  );
}

function KnowledgeSection() {
  return (
    <div>
      <H>Knowledge Base (Ask KD)</H>
      <P>Ask natural-language questions grounded in your tenant's content. The AI model is queried with your linked topics, media captions, and reference links as context.</P>
      <ul className="list-disc pl-6 mb-3">
        <Li>Attach KB entries from inside a course or topic. Editors decide what is grounded.</Li>
        <Li>Responses stream live. Citation chips below each answer link back to the source topic / media / URL.</Li>
        <Li>Every Ask KD call counts as one AI request against the user's monthly credit pool.</Li>
        <Li>Cross-tenant data is invisible — RLS scopes context to your tenant only.</Li>
      </ul>
      <Note>If the answer says it can't find something, it usually means the relevant source isn't in the KB yet. Add it from the topic editor.</Note>
    </div>
  );
}

function UsersSection() {
  return (
    <div>
      <H>User Management (Super-Admin)</H>
      <P>Open the <strong>Users</strong> tab in the header. Each user belongs to one tenant and carries one or more roles.</P>
      <h3 className="text-sm font-semibold mt-4 mb-2 text-foreground">Create / invite:</h3>
      <ul className="list-disc pl-6 mb-3">
        <Li><strong>Invite by email</strong> (default) sends a magic-link; the user picks their own password.</Li>
        <Li><strong>Bulk invite</strong> accepts comma- or newline-separated email addresses in one shot.</Li>
        <Li>Or set a password manually for service / shared accounts.</Li>
      </ul>
      <h3 className="text-sm font-semibold mt-4 mb-2 text-foreground">Edit existing:</h3>
      <ul className="list-disc pl-6 mb-3">
        <Li>Change display name, tenant assignment, role set, AI credit limit, and super-admin flag.</Li>
        <Li>Select multiple rows for bulk role / tenant / delete actions.</Li>
        <Li>All changes are written to <code>audit_log</code> — viewable from the Admin Dashboard.</Li>
      </ul>
      <Note>The bootstrap super-admin (<code>inkd@kdx.8shield.net</code>) is created automatically on first sign-in and cannot be downgraded from the UI.</Note>
    </div>
  );
}

function RolesSection() {
  const cell = "py-2 px-3 align-top";
  const yes = <span className="text-emerald-400">✓</span>;
  const no = <span className="text-muted-foreground/50">—</span>;
  return (
    <div>
      <H>Roles & Permissions</H>
      <P>Roles are additive. A user with both <strong>editor</strong> and <strong>media</strong> gets the union of their capabilities. <strong>super_admin</strong> overrides everything.</P>
      <div className="overflow-x-auto">
        <table className="w-full text-xs border-collapse mb-4">
          <thead>
            <tr className="border-b border-border">
              <th className={cn(cell, "text-left text-foreground")}>Capability</th>
              <th className={cn(cell, "text-center text-foreground")}>super_admin</th>
              <th className={cn(cell, "text-center text-foreground")}>editor</th>
              <th className={cn(cell, "text-center text-foreground")}>media</th>
              <th className={cn(cell, "text-center text-foreground")}>uploader</th>
              <th className={cn(cell, "text-center text-foreground")}>presenter</th>
              <th className={cn(cell, "text-center text-foreground")}>podcast</th>
            </tr>
          </thead>
          <tbody className="text-muted-foreground">
            {[
              ['Create / edit courses & topics', yes, yes, no, no, no, no],
              ['Generate AI content (topics, courses, images)', yes, yes, no, no, no, no],
              ['Upload media', yes, yes, yes, yes, no, no],
              ['Manage media (tag, move, delete)', yes, yes, yes, no, no, no],
              ['Create / edit albums', yes, yes, yes, no, no, no],
              ['Present in Presenter mode', yes, yes, no, no, yes, no],
              ['Use Podcast playback', yes, yes, no, no, no, yes],
              ['Ask KD (Knowledge Base)', yes, yes, yes, yes, yes, yes],
              ['User Management & tenants', yes, no, no, no, no, no],
              ['View Admin Dashboard / audit log', yes, no, no, no, no, no],
              ['Cross-tenant visibility', yes, no, no, no, no, no],
            ].map((row, i) => (
              <tr key={i} className="border-b border-border/40">
                {row.map((c, j) => (
                  <td key={j} className={cn(cell, j === 0 ? 'text-left text-foreground' : 'text-center')}>{c}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <P>All read/write checks are enforced server-side via Postgres RLS (<code>can_see_tenant</code> / <code>can_write_tenant</code> / <code>has_role</code>). The UI hides what the user can't do, but the database is the source of truth.</P>
    </div>
  );
}

function AiCreditsSection() {
  return (
    <div>
      <H>AI Credits & Limits</H>
      <P>The platform charges <strong>one credit per successful AI request</strong> — not by token count or dollar value. This keeps allocation predictable for admins and users.</P>

      <h3 className="text-sm font-semibold mt-4 mb-2 text-foreground">What counts as one credit</h3>
      <ul className="list-disc pl-6 mb-3">
        <Li>Generating topic content or a course outline.</Li>
        <Li>Suggesting topic images.</Li>
        <Li>Each Ask KD (Knowledge Base) question.</Li>
      </ul>
      <P>Document parsing (PDF / DOCX) does <strong>not</strong> consume credits but has its own 10/min burst limit.</P>

      <h3 className="text-sm font-semibold mt-4 mb-2 text-foreground">How limits work</h3>
      <ul className="list-disc pl-6 mb-3">
        <Li><strong>Monthly cap (per user):</strong> set in User Management → <em>AI Credits Limit</em>. Leave the field blank or tick <em>Unlimited</em> to remove the cap.</Li>
        <Li>The counter is per calendar month (UTC, <code>YYYY-MM</code>) and resets automatically on the 1st.</Li>
        <Li><strong>Burst cap:</strong> 20 AI calls per minute per user — protects the gateway from runaway loops.</Li>
        <Li>Both caps are enforced server-side in <code>gateAiCredit</code> <em>before</em> the model is called, so users can't bypass them from the client.</Li>
      </ul>

      <h3 className="text-sm font-semibold mt-4 mb-2 text-foreground">How users see it</h3>
      <ul className="list-disc pl-6 mb-3">
        <Li>The AI meter in <strong>Settings</strong> shows used / limit and refreshes whenever a call completes (or is denied).</Li>
        <Li>Hitting the monthly cap surfaces a clear toast: <em>"Monthly AI credit limit reached. Contact your administrator."</em></Li>
        <Li>Hitting the burst cap surfaces: <em>"Slow down — too many AI requests this minute."</em></Li>
      </ul>

      <h3 className="text-sm font-semibold mt-4 mb-2 text-foreground">How to allocate</h3>
      <ul className="list-disc pl-6 mb-3">
        <Li><strong>Typical editor:</strong> 200–500/month.</Li>
        <Li><strong>Power user / instructional designer:</strong> 1000–2000/month.</Li>
        <Li><strong>Read-only / podcast / presenter:</strong> 50–100/month (they mostly only use Ask KD).</Li>
        <Li><strong>Service accounts:</strong> Unlimited, but watch the audit log.</Li>
      </ul>

      <Tip>Inspect per-user usage in the <strong>Admin Dashboard → AI usage</strong> panel. Raise a limit by editing the user; the change takes effect on the next request.</Tip>
      <Note>If you ever need to deny AI entirely for a user, set the limit to <strong>0</strong>. They keep all other access but every AI call returns 402.</Note>
    </div>
  );
}

function ArchitectureSection() {
  return (
    <div>
      <H>System Architecture (Super-Admin)</H>
      <P>inKD runs entirely on managed cloud infrastructure: Postgres + RLS, auth, a private storage bucket, and edge functions.</P>
      <ul className="list-disc pl-6 mb-3">
        <Li><strong>Tenant isolation</strong> is RLS-enforced via <code>can_see_tenant</code> / <code>can_write_tenant</code> against the <code>admin_name</code> column.</Li>
        <Li><strong>Storage paths</strong>: <code>media/&lt;tenant_slug&gt;/&lt;user_id&gt;/&lt;filename&gt;</code>. Public reads; tenant-scoped writes.</Li>
        <Li><strong>AI gateway</strong>: managed server-side key → <code>google/gemini-2.5-flash</code> (text) and <code>gemini-2.5-flash-image</code> (vision). No per-tenant key required.</Li>
        <Li><strong>Edge functions</strong>: <code>generate-course</code>, <code>generate-topic-content</code>, <code>suggest-topic-images</code>, <code>knowledge-query</code> (SSE stream + citations), <code>parse-document</code> (PDF/DOCX + Gemini OCR fallback), <code>manage-users</code>, <code>healthcheck</code>.</Li>
        <Li><strong>Observability</strong>: <code>app_events</code> (telemetry), <code>client_errors</code> (uncaught render errors), <code>audit_log</code> (admin actions), <code>ai_usage</code> (per-user month counter), <code>rate_limit</code> (rolling 1-min windows). All surfaced in the Admin Dashboard.</Li>
        <Li><strong>Backups & undo</strong>: 20-step in-memory undo/redo for editors; up to 20 topic revisions per topic auto-snapshotted at most once a minute.</Li>
      </ul>
    </div>
  );
}

function ShortcutsSection() {
  return (
    <div>
      <H>Keyboard Shortcuts</H>
      <table className="w-full text-sm border-collapse">
        <thead>
          <tr className="border-b border-border">
            <th className="text-left py-2 px-3 text-foreground">Action</th>
            <th className="text-left py-2 px-3 text-foreground">Shortcut</th>
          </tr>
        </thead>
        <tbody className="text-muted-foreground">
          <tr className="border-b border-border/50"><td className="py-2 px-3">Undo last action</td><td className="py-2 px-3 font-mono text-foreground">Ctrl + Z</td></tr>
          <tr className="border-b border-border/50"><td className="py-2 px-3">Redo</td><td className="py-2 px-3 font-mono text-foreground">Ctrl + Shift + Z</td></tr>
          <tr className="border-b border-border/50"><td className="py-2 px-3">Multi-select</td><td className="py-2 px-3 font-mono text-foreground">Ctrl + Click</td></tr>
          <tr className="border-b border-border/50"><td className="py-2 px-3">Range select</td><td className="py-2 px-3 font-mono text-foreground">Shift + Click</td></tr>
          <tr className="border-b border-border/50"><td className="py-2 px-3">Navigate slides</td><td className="py-2 px-3 font-mono text-foreground">← →</td></tr>
          <tr className="border-b border-border/50"><td className="py-2 px-3">Exit fullscreen</td><td className="py-2 px-3 font-mono text-foreground">Esc</td></tr>
          <tr className="border-b border-border/50"><td className="py-2 px-3">Confirm or Save</td><td className="py-2 px-3 font-mono text-foreground">Enter</td></tr>
          <tr className="border-b border-border/50"><td className="py-2 px-3">Reorder / link items</td><td className="py-2 px-3 font-mono text-foreground">Drag & Drop</td></tr>
        </tbody>
      </table>
    </div>
  );
}
