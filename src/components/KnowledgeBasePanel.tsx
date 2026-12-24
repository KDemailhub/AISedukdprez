import { useState, useEffect, useCallback } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useCourses, Course, Topic } from '@/hooks/useCourses';
import { useMedia, MediaItem } from '@/hooks/useMedia';
import { useLicense } from '@/contexts/LicenseContext';
import { useToastContext } from '@/hooks/useToast.tsx';
import { BookOpen, FileText, Image, Plus, Trash2, X, Search, Brain, Globe, ExternalLink, Link2, Unlink } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';

interface KnowledgeResource {
  id: string;
  course_id: string | null;
  resource_type: 'topic' | 'media' | 'course' | 'link' | 'notes';
  resource_id: string;
  link_url?: string | null;
  notes: string | null;
  admin_name?: string | null;
  created_by?: string | null;
  created_at: string;
  // Junction link info (populated when fetching via course_kb_links)
  link_id?: string;
  linked_courses?: string[];
}

interface KnowledgeBasePanelProps {
  courseId: string;
  open: boolean;
  onClose: () => void;
}

type AddMode = 'topic' | 'media' | 'course' | 'link' | 'notes' | 'all-kb' | null;

/**
 * Knowledge base saves used to fail with a blank "Failed to add resource".
 * The workspace name is now filled in by the database, so the only remaining
 * refusal is a genuine permission one — and it says so.
 */
function kbErrorMessage(err: unknown): string {
  const code = (err as { code?: string })?.code;
  if (code === '42501' || code === 'PGRST301') {
    return "You don't have permission to add to this course's knowledge base. Ask an administrator for editing access.";
  }
  return 'Could not save this to the knowledge base. Please try again.';
}



export function KnowledgeBasePanel({ courseId, open, onClose }: KnowledgeBasePanelProps) {
  const { courses } = useCourses();
  const { mediaItems } = useMedia();
  const { addToast } = useToastContext();
  const { adminName: licenseAdminName } = useLicense();
  const [resources, setResources] = useState<KnowledgeResource[]>([]);
  const [allKBItems, setAllKBItems] = useState<KnowledgeResource[]>([]);
  const [loading, setLoading] = useState(false);
  const [addMode, setAddMode] = useState<AddMode>(null);
  const [search, setSearch] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const [linkNotes, setLinkNotes] = useState('');
  const [notesTitle, setNotesTitle] = useState('');
  const [notesContent, setNotesContent] = useState('');

  const course = courses.find(c => c.id === courseId);

  // Fetch KB entries linked to this course via course_kb_links
  const fetchResources = useCallback(async () => {
    setLoading(true);
    try {
      // Get linked KB entry IDs for this course
      const { data: links, error: linksError } = await (supabase as any)
        .from('course_kb_links')
        .select('id, kb_entry_id')
        .eq('course_id', courseId);
      if (linksError) throw linksError;

      if (!links || links.length === 0) {
        setResources([]);
        setLoading(false);
        return;
      }

      const kbIds = links.map((l: any) => l.kb_entry_id);
      const linkMap = new Map(links.map((l: any) => [l.kb_entry_id, l.id]));

      const { data, error } = await (supabase as any)
        .from('knowledge_resources')
        .select('*')
        .in('id', kbIds)
        .order('created_at', { ascending: false });
      if (error) throw error;

      const enriched = (data || []).map((r: any) => ({
        ...r,
        link_id: linkMap.get(r.id),
      }));

      setResources(enriched);
    } catch (err) {
      console.error('Error fetching knowledge resources:', err);
    } finally {
      setLoading(false);
    }
  }, [courseId]);

  useEffect(() => {
    if (open) fetchResources();
  }, [open, fetchResources]);

  // Add a new standalone KB entry + link to this course
  const addResource = async (type: 'topic' | 'media' | 'course', resourceId: string) => {
    try {
      // Check if KB entry already exists
      const { data: existing } = await (supabase as any)
        .from('knowledge_resources')
        .select('id')
        .eq('resource_type', type)
        .eq('resource_id', resourceId)
        .limit(1)
        .maybeSingle();

      let kbEntryId: string;

      if (existing) {
        kbEntryId = existing.id;
      } else {
        const { data: newEntry, error: insertError } = await (supabase as any)
          .from('knowledge_resources')
          .insert({
            resource_type: type,
            resource_id: resourceId,
          })
          .select('id')
          .single();
        if (insertError) throw insertError;
        kbEntryId = newEntry.id;
      }

      // Link to course
      const { error: linkError } = await (supabase as any)
        .from('course_kb_links')
        .insert({ kb_entry_id: kbEntryId, course_id: courseId });

      if (linkError) {
        if (linkError.code === '23505') {
          addToast('Resource already linked to this course', 'info');
          return;
        }
        throw linkError;
      }
      addToast('Resource added to knowledge base', 'success');
      fetchResources();
    } catch (err) {
      addToast(kbErrorMessage(err), 'error');
    }
  };

  const addLinkResource = async () => {
    const url = linkUrl.trim();
    if (!url) { addToast('Please enter a URL', 'error'); return; }
    try {
      const { data: newEntry, error: insertError } = await (supabase as any)
        .from('knowledge_resources')
        .insert({
          resource_type: 'link',
          resource_id: crypto.randomUUID(),
          link_url: url,
          notes: linkNotes.trim() || null,
        })
        .select('id')
        .single();
      if (insertError) throw insertError;

      await (supabase as any)
        .from('course_kb_links')
        .insert({ kb_entry_id: newEntry.id, course_id: courseId });

      addToast('Link added to knowledge base', 'success');
      setLinkUrl(''); setLinkNotes(''); setAddMode(null);
      fetchResources();
    } catch (err) {
      addToast(kbErrorMessage(err), 'error');
    }
  };

  const addNotesResource = async () => {
    const title = notesTitle.trim();
    const content = notesContent.trim();
    if (!title || !content) { addToast('Please enter both a title and content', 'error'); return; }
    try {
      const { data: newEntry, error: insertError } = await (supabase as any)
        .from('knowledge_resources')
        .insert({
          resource_type: 'notes',
          resource_id: crypto.randomUUID(),
          notes: `[${title}]\n${content}`,
        })
        .select('id')
        .single();
      if (insertError) throw insertError;

      await (supabase as any)
        .from('course_kb_links')
        .insert({ kb_entry_id: newEntry.id, course_id: courseId });

      addToast('Notes added to knowledge base', 'success');
      setNotesTitle(''); setNotesContent(''); setAddMode(null);
      fetchResources();
    } catch (err) {
      addToast(kbErrorMessage(err), 'error');
    }
  };

  // Unlink from course only — KB entry survives
  const unlinkResource = async (linkId: string) => {
    try {
      const { error } = await (supabase as any)
        .from('course_kb_links')
        .delete()
        .eq('id', linkId);
      if (error) throw error;
      setResources(resources.filter(r => r.link_id !== linkId));
      addToast('Resource unlinked from course (KB entry preserved)', 'success');
    } catch (err) {
      addToast('Failed to unlink resource', 'error');
    }
  };

  // Link an existing KB entry from "All KB" to this course
  const linkExistingKB = async (kbEntryId: string) => {
    try {
      const { error } = await (supabase as any)
        .from('course_kb_links')
        .insert({ kb_entry_id: kbEntryId, course_id: courseId });
      if (error) {
        if (error.code === '23505') { addToast('Already linked', 'info'); return; }
        throw error;
      }
      addToast('KB entry linked to this course', 'success');
      fetchResources();
      // Refresh all-KB view
      if (addMode === 'all-kb') fetchAllKB();
    } catch (err) {
      addToast('Failed to link KB entry', 'error');
    }
  };

  // Fetch all KB entries for admin namespace
  const fetchAllKB = useCallback(async () => {
    try {
      let query = (supabase as any)
        .from('knowledge_resources')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(200);

      if (licenseAdminName) {
        query = query.eq('admin_name', licenseAdminName);
      }

      const { data } = await query;

      // For each KB entry, get linked courses
      if (data && data.length > 0) {
        const kbIds = data.map((d: any) => d.id);
        const { data: allLinks } = await (supabase as any)
          .from('course_kb_links')
          .select('kb_entry_id, course_id')
          .in('kb_entry_id', kbIds);

        const linksByKB = new Map<string, string[]>();
        for (const l of (allLinks || [])) {
          if (!linksByKB.has(l.kb_entry_id)) linksByKB.set(l.kb_entry_id, []);
          linksByKB.get(l.kb_entry_id)!.push(l.course_id);
        }

        setAllKBItems(data.map((d: any) => ({
          ...d,
          linked_courses: linksByKB.get(d.id) || [],
        })));
      } else {
        setAllKBItems([]);
      }
    } catch (err) {
      console.error('Error fetching all KB:', err);
    }
  }, [licenseAdminName]);

  const getResourceName = (r: KnowledgeResource): string => {
    if (r.resource_type === 'topic') {
      for (const c of courses) {
        const t = c.topics?.find(t => t.id === r.resource_id);
        if (t) return `${t.title} (${c.title})`;
      }
      return 'Unknown Topic';
    }
    if (r.resource_type === 'media') {
      const m = mediaItems.find(m => m.id === r.resource_id);
      return m?.display_name || 'Unknown Media';
    }
    if (r.resource_type === 'course') {
      const c = courses.find(c => c.id === r.resource_id);
      return c?.title || 'Unknown Course';
    }
    if (r.resource_type === 'link') return r.notes || r.link_url || 'External Link';
    if (r.resource_type === 'notes') {
      const match = r.notes?.match(/^\[(.+?)\]/);
      return match ? match[1] : r.notes?.slice(0, 50) || 'Notes';
    }
    return 'Unknown';
  };

  const getResourceIcon = (type: string) => {
    if (type === 'topic') return <FileText className="h-4 w-4 text-primary" />;
    if (type === 'media') return <Image className="h-4 w-4 text-accent-foreground" />;
    if (type === 'link') return <Globe className="h-4 w-4 text-primary" />;
    if (type === 'notes') return <FileText className="h-4 w-4 text-accent-foreground" />;
    return <BookOpen className="h-4 w-4 text-primary" />;
  };

  // Available items to add (not already linked to this course)
  const existingResourceIds = new Set(resources.map(r => r.resource_id));
  const linkedKBIds = new Set(resources.map(r => r.id));
  const q = search.toLowerCase().trim();

  const availableTopics = courses.flatMap(c =>
    (c.topics || []).map(t => ({ ...t, courseName: c.title }))
  ).filter(t => !existingResourceIds.has(t.id) && (!q || t.title.toLowerCase().includes(q) || t.courseName.toLowerCase().includes(q)));

  const availableMedia = mediaItems.filter(m =>
    !existingResourceIds.has(m.id) && (!q || m.display_name.toLowerCase().includes(q) || m.tags?.some(t => t.includes(q)))
  );

  const availableCourses = courses.filter(c =>
    c.id !== courseId && !existingResourceIds.has(c.id) && (!q || c.title.toLowerCase().includes(q))
  );

  // All KB items not yet linked to this course
  const unlinkableKB = allKBItems.filter(kb =>
    !linkedKBIds.has(kb.id) && (!q || getResourceName(kb).toLowerCase().includes(q))
  );

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="absolute inset-0 bg-background/80 backdrop-blur-sm" onClick={onClose} />
      <div className="glass-panel-elevated w-full max-w-2xl mx-2 sm:mx-4 max-h-[92dvh] sm:max-h-[85vh] overflow-hidden animate-scale-in flex flex-col">
        <div className="flex items-center justify-between p-4 border-b border-border/50">
          <div className="flex items-center gap-2">
            <Brain className="h-5 w-5 text-primary" />
            <div>
              <h3 className="font-semibold">Knowledge Base</h3>
              {course && <p className="text-xs text-muted-foreground">Linked to: {course.title}</p>}
            </div>
          </div>
          <button onClick={onClose} className="p-2 hover:bg-muted rounded-lg transition-colors">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-4 text-sm text-muted-foreground border-b border-border/50">
          KB entries are standalone and persist independently. Unlinking from a course only removes the link — the KB entry survives for reuse.
        </div>

        {/* Current Resources */}
        <div className="flex-1 overflow-y-auto p-4 space-y-2">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-2">
            <h4 className="text-sm font-medium">Linked Resources ({resources.length})</h4>
            <div className="flex gap-1 flex-wrap">

              {(['topic', 'media', 'course', 'link', 'notes', 'all-kb'] as AddMode[]).map(mode => (
                <button
                  key={mode}
                  onClick={async () => {
                    if (addMode === mode) { setAddMode(null); return; }
                    setAddMode(mode);
                    if (mode === 'all-kb') fetchAllKB();
                  }}
                  className={cn('px-3 py-2 sm:px-2 sm:py-1 text-xs rounded-md border transition-colors min-h-[36px]', addMode === mode ? 'bg-primary text-primary-foreground' : 'bg-muted hover:bg-muted/80')}
                >
                  {mode === 'all-kb' ? '+ All KB' : `+ ${mode.charAt(0).toUpperCase() + mode.slice(1)}`}
                </button>
              ))}
            </div>
          </div>

          {/* Add Link Mode */}
          {addMode === 'link' && (
            <div className="p-3 rounded-lg bg-muted/50 border border-border/50 space-y-2 mb-4">
              <p className="text-xs text-muted-foreground">Add a website link — KD will try to fetch and read public page content automatically.</p>
              <input type="url" value={linkUrl} onChange={e => setLinkUrl(e.target.value)}
                placeholder="https://example.com/article or any public URL"
                className="w-full px-2 py-1.5 text-sm bg-background border border-border/50 rounded" autoFocus />
              <input type="text" value={linkNotes} onChange={e => setLinkNotes(e.target.value)}
                placeholder="Description (e.g. 'Study notes for Module 3')"
                className="w-full px-2 py-1.5 text-sm bg-background border border-border/50 rounded" />
              {linkUrl && /youtube\.com|youtu\.be|notebooklm|docs\.google\.com/i.test(linkUrl) && (
                <div className="p-2 rounded bg-yellow-500/10 border border-yellow-500/30 text-xs text-yellow-600 dark:text-yellow-400">
                  ⚠️ KD cannot read YouTube, Google Docs, or NotebookLM content. For best results, <strong>copy-paste the transcript or summary as a "Notes" entry</strong> instead.
                </div>
              )}
              <div className="flex gap-2 justify-end">
                <button onClick={() => { setAddMode(null); setLinkUrl(''); setLinkNotes(''); }} className="px-3 py-1 text-xs rounded bg-muted hover:bg-muted/80">Cancel</button>
                <button onClick={addLinkResource} className="px-3 py-1 text-xs rounded bg-primary text-primary-foreground hover:bg-primary/90">Add Link</button>
              </div>
            </div>
          )}

          {/* Add Notes Mode */}
          {addMode === 'notes' && (
            <div className="p-3 rounded-lg bg-muted/50 border border-border/50 space-y-2 mb-4">
              <p className="text-xs text-muted-foreground">Paste text content for AI to analyse (e.g. from NotebookLM, articles, research)</p>
              <input type="text" value={notesTitle} onChange={e => setNotesTitle(e.target.value)}
                placeholder="Title (e.g. 'Module 3 Summary Notes')"
                className="w-full px-2 py-1.5 text-sm bg-background border border-border/50 rounded" autoFocus />
              <textarea value={notesContent} onChange={e => setNotesContent(e.target.value)}
                placeholder="Paste your content here..."
                className="w-full px-2 py-1.5 text-sm bg-background border border-border/50 rounded min-h-[120px] resize-y" />
              <div className="flex gap-2 justify-end">
                <button onClick={() => { setAddMode(null); setNotesTitle(''); setNotesContent(''); }} className="px-3 py-1 text-xs rounded bg-muted hover:bg-muted/80">Cancel</button>
                <button onClick={addNotesResource} className="px-3 py-1 text-xs rounded bg-primary text-primary-foreground hover:bg-primary/90">Add Notes</button>
              </div>
            </div>
          )}

          {/* All KB Mode — show unlinked KB entries from admin namespace */}
          {addMode === 'all-kb' && (
            <div className="p-3 rounded-lg bg-muted/50 border border-border/50 space-y-2 mb-4">
              <div className="flex items-center gap-2">
                <Search className="h-4 w-4 text-muted-foreground" />
                <input type="text" value={search} onChange={e => setSearch(e.target.value)}
                  placeholder="Search all KB entries..."
                  className="flex-1 px-2 py-1 text-sm bg-background border border-border/50 rounded" autoFocus />
                <button onClick={() => { setAddMode(null); setSearch(''); }} className="p-1 hover:bg-muted rounded"><X className="h-4 w-4" /></button>
              </div>
              <div className="max-h-48 overflow-y-auto space-y-1">
                {unlinkableKB.length === 0 ? (
                  <p className="text-sm text-muted-foreground text-center py-4">No unlinked KB entries available</p>
                ) : unlinkableKB.slice(0, 50).map(kb => (
                  <button key={kb.id} onClick={() => linkExistingKB(kb.id)}
                    className="w-full text-left flex items-center gap-2 p-2 text-sm hover:bg-muted rounded transition-colors">
                    {getResourceIcon(kb.resource_type)}
                    <span className="flex-1 truncate">{getResourceName(kb)}</span>
                    {kb.linked_courses && kb.linked_courses.length > 0 && (
                      <span className="text-[10px] text-muted-foreground">
                        {kb.linked_courses.length} course{kb.linked_courses.length > 1 ? 's' : ''}
                      </span>
                    )}
                    <span className="text-[10px] px-1 py-0.5 bg-muted rounded text-muted-foreground">{kb.resource_type}</span>
                    <Link2 className="h-3 w-3" />
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Add Mode - Search and Select (topic/media/course) */}
          {addMode && addMode !== 'link' && addMode !== 'notes' && addMode !== 'all-kb' && (
            <div className="p-3 rounded-lg bg-muted/50 border border-border/50 space-y-2 mb-4">
              <div className="flex items-center gap-2">
                <Search className="h-4 w-4 text-muted-foreground" />
                <input type="text" value={search} onChange={e => setSearch(e.target.value)}
                  placeholder={`Search ${addMode}s...`}
                  className="flex-1 px-2 py-1 text-sm bg-background border border-border/50 rounded" autoFocus />
                <button onClick={() => { setAddMode(null); setSearch(''); }} className="p-1 hover:bg-muted rounded"><X className="h-4 w-4" /></button>
              </div>
              <div className="max-h-48 overflow-y-auto space-y-1">
                {addMode === 'topic' && availableTopics.map(t => (
                  <button key={t.id} onClick={() => addResource('topic', t.id)}
                    className="w-full text-left flex items-center gap-2 p-2 text-sm hover:bg-muted rounded transition-colors">
                    <FileText className="h-3 w-3" />
                    <span className="flex-1 truncate">{t.title}</span>
                    <span className="text-xs text-muted-foreground">{t.courseName}</span>
                    <Plus className="h-3 w-3" />
                  </button>
                ))}
                {addMode === 'media' && availableMedia.slice(0, 50).map(m => (
                  <button key={m.id} onClick={() => addResource('media', m.id)}
                    className="w-full text-left flex items-center gap-2 p-2 text-sm hover:bg-muted rounded transition-colors">
                    <Image className="h-3 w-3" />
                    <span className="flex-1 truncate">{m.display_name}</span>
                    <span className="text-xs text-muted-foreground">{m.type}</span>
                    {m.tags && m.tags.length > 0 && (
                      <span className="text-[10px] px-1 py-0.5 bg-muted rounded text-muted-foreground">{m.tags.slice(0, 3).join(', ')}</span>
                    )}
                    <Plus className="h-3 w-3" />
                  </button>
                ))}
                {addMode === 'course' && availableCourses.map(c => (
                  <button key={c.id} onClick={() => addResource('course', c.id)}
                    className="w-full text-left flex items-center gap-2 p-2 text-sm hover:bg-muted rounded transition-colors">
                    <BookOpen className="h-3 w-3" />
                    <span className="flex-1 truncate">{c.title}</span>
                    <span className="text-xs text-muted-foreground">{c.topics?.length || 0} topics</span>
                    <Plus className="h-3 w-3" />
                  </button>
                ))}
                {((addMode === 'topic' && availableTopics.length === 0) ||
                  (addMode === 'media' && availableMedia.length === 0) ||
                  (addMode === 'course' && availableCourses.length === 0)) && (
                  <p className="text-sm text-muted-foreground text-center py-4">No {addMode}s available to add</p>
                )}
              </div>
            </div>
          )}

          {/* Resource List */}
          {loading ? (
            <p className="text-sm text-muted-foreground text-center py-8">Loading...</p>
          ) : resources.length === 0 ? (
            <div className="text-center py-8">
              <Brain className="h-10 w-10 mx-auto mb-3 text-muted-foreground/50" />
              <p className="text-sm text-muted-foreground">No resources linked yet</p>
              <p className="text-xs text-muted-foreground mt-1">Add topics, media, courses, links, or link existing KB entries</p>
            </div>
          ) : (
            resources.map(r => (
              <div key={r.id} className="flex items-center gap-2 p-2 rounded-lg bg-muted/30 border border-border/30 group">
                {getResourceIcon(r.resource_type)}
                <div className="flex-1 min-w-0">
                  <span className="text-sm truncate block">{getResourceName(r)}</span>
                  {r.resource_type === 'link' && r.link_url && (
                    <a href={r.link_url} target="_blank" rel="noopener noreferrer"
                      className="text-[10px] text-primary hover:underline flex items-center gap-1 truncate">
                      <ExternalLink className="h-2.5 w-2.5 flex-shrink-0" />
                      <span className="truncate">{r.link_url}</span>
                    </a>
                  )}
                  {r.resource_type === 'link' && (
                    <span className={`text-[9px] ${r.notes?.includes('[EXTRACTED]') ? 'text-green-600 dark:text-green-400' : 'text-muted-foreground/60'}`}>
                      {r.notes?.includes('[EXTRACTED]') ? '✓ Content extracted — AI readable' : 'Reference only — content fetched on next query'}
                    </span>
                  )}
                  {r.resource_type === 'media' && (() => {
                    const m = mediaItems.find(m => m.id === r.resource_id);
                    const isDoc = m?.type === 'document' || m?.name?.match(/\.(pdf|docx)$/i);
                    if (!isDoc && m) return <span className="text-[9px] text-muted-foreground/60">Metadata only — AI sees name & tags</span>;
                    return null;
                  })()}
                </div>
                <span className="text-[10px] px-1.5 py-0.5 bg-muted rounded text-muted-foreground flex-shrink-0">{r.resource_type}</span>
                <button
                  onClick={() => r.link_id ? unlinkResource(r.link_id) : undefined}
                  className="p-1 opacity-0 group-hover:opacity-100 hover:bg-destructive/20 hover:text-destructive rounded transition-all flex-shrink-0"
                  title="Unlink from course (KB entry preserved)"
                >
                  <Unlink className="h-3 w-3" />
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
