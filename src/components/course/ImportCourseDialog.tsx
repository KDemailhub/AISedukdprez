import { useState, useRef } from 'react';
import { getLicenseHeaders } from '@/lib/licenseToken';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
  Upload, FileText, Loader2, AlertCircle,
  ChevronDown, ChevronUp, Edit2, Trash2, GripVertical
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { getAuthFetchHeaders } from '@/lib/authFetch';
import { marked } from 'marked';
import { sanitizeHtml } from '@/lib/sanitizeHtml';

const MAX_FILE_BYTES = 20 * 1024 * 1024; // 20 MB
// Server now caps per-module chunks at 60K — anything bigger than this we split
// further on the client so a single module never blows the AI context.
const MAX_MODULE_CHARS = 55000;
// Concurrency for per-module AI calls. Kept low so we don't trip the per-minute
// rate limit (20/min default) on big multi-module documents.
const MODULE_CONCURRENCY = 2;

interface TopicPreview {
  name: string;
  module?: string;
  content: string;            // HTML body for the topic editor
  summaryBullets: string[];
  tags: string[];
}

interface CoursePreview {
  courseName: string;
  topics: TopicPreview[];
}

interface ImportCourseDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onImport: (courseName: string, topics: { title: string; content: string; tags: string[] }[]) => Promise<void>;
}

type ImportStep = 'upload' | 'confirm' | 'processing' | 'preview' | 'error';

interface ModuleChunk {
  name: string;
  text: string;
}

/**
 * Split a plain-text document into modules. Recognises:
 *   - "MODULE 3 — Architecture..."  (all-caps marker, common in scripts)
 *   - "Module 3: Architecture..."   (sentence-case heading)
 *   - "Chapter 3..." / "Section 3..." / "Part 3..." as a softer fallback
 * If no markers are found, returns a single chunk covering the whole document.
 */
function splitIntoModules(text: string): ModuleChunk[] {
  const lines = text.split('\n');
  const headingRe =
    /^\s*(?:\*+\s*)?(?:MODULE|Module|CHAPTER|Chapter|SECTION|Section|PART|Part)\s+(?:\d+|[IVX]+)[\s:.\u2014\u2013\-]+(.+?)\s*\*?\s*$/;

  const indices: { idx: number; title: string }[] = [];
  lines.forEach((line, idx) => {
    const m = line.match(headingRe);
    if (m) {
      const title = m[1].replace(/\*+/g, '').trim();
      indices.push({ idx, title });
    }
  });

  if (indices.length === 0) {
    return [{ name: 'Document', text: text.trim() }];
  }

  const chunks: ModuleChunk[] = [];
  for (let i = 0; i < indices.length; i++) {
    const start = indices[i].idx;
    const end = i + 1 < indices.length ? indices[i + 1].idx : lines.length;
    const slice = lines.slice(start, end).join('\n').trim();
    chunks.push({ name: indices[i].title, text: slice });
  }

  // Prepend any content that appears before the first heading as an "Introduction".
  if (indices[0].idx > 0) {
    const intro = lines.slice(0, indices[0].idx).join('\n').trim();
    if (intro.length > 200) {
      chunks.unshift({ name: 'Introduction', text: intro });
    }
  }
  return chunks;
}

/**
 * Hard-split a single oversized module by paragraph so no AI call exceeds
 * MAX_MODULE_CHARS. Sub-chunks keep the parent module name.
 */
function softWrapChunk(chunk: ModuleChunk): ModuleChunk[] {
  if (chunk.text.length <= MAX_MODULE_CHARS) return [chunk];
  const paragraphs = chunk.text.split(/\n{2,}/);
  const out: ModuleChunk[] = [];
  let buf = '';
  let part = 1;
  for (const p of paragraphs) {
    if ((buf + '\n\n' + p).length > MAX_MODULE_CHARS && buf) {
      out.push({ name: `${chunk.name} (Part ${part})`, text: buf.trim() });
      buf = p;
      part++;
    } else {
      buf = buf ? buf + '\n\n' + p : p;
    }
  }
  if (buf.trim()) out.push({ name: `${chunk.name} (Part ${part})`, text: buf.trim() });
  return out;
}

function mdToHtml(md: string): string {
  try {
    const raw = marked.parse(md, { async: false }) as string;
    return sanitizeHtml(raw);
  } catch {
    // Fallback: wrap paragraphs.
    return md.split(/\n{2,}/).map(p => `<p>${p.replace(/</g, '&lt;')}</p>`).join('');
  }
}

export function ImportCourseDialog({ open, onOpenChange, onImport }: ImportCourseDialogProps) {
  const [step, setStep] = useState<ImportStep>('upload');
  const [error, setError] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [coursePreview, setCoursePreview] = useState<CoursePreview | null>(null);
  const [editingTopicIndex, setEditingTopicIndex] = useState<number | null>(null);
  const [importing, setImporting] = useState(false);
  const [chunks, setChunks] = useState<ModuleChunk[]>([]);
  const [parsedFullText, setParsedFullText] = useState('');
  const [progress, setProgress] = useState({ done: 0, total: 0, label: '' });
  const fileInputRef = useRef<HTMLInputElement>(null);

  const resetState = () => {
    setStep('upload');
    setError('');
    setFile(null);
    setCoursePreview(null);
    setEditingTopicIndex(null);
    setImporting(false);
    setChunks([]);
    setParsedFullText('');
    setProgress({ done: 0, total: 0, label: '' });
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFile = e.target.files?.[0];
    if (!selectedFile) return;

    const fileName = selectedFile.name.toLowerCase();
    if (!fileName.endsWith('.pdf') && !fileName.endsWith('.docx')) {
      setError('Only PDF and Word (DOCX) files are supported');
      return;
    }
    if (selectedFile.size > MAX_FILE_BYTES) {
      const mb = (selectedFile.size / (1024 * 1024)).toFixed(1);
      setError(`File is too large (${mb} MB). Maximum supported size is 20 MB.`);
      return;
    }
    if (selectedFile.size === 0) {
      setError('This file appears to be empty.');
      return;
    }
    setFile(selectedFile);
    setError('');
  };

  /** Parse the document, detect modules, show a confirm screen with the cost. */
  const handleParse = async () => {
    if (!file) return;
    setStep('processing');
    setProgress({ done: 0, total: 1, label: 'Extracting document text…' });
    setError('');

    try {
      const authHeaders = await getAuthFetchHeaders();
      const licenseHeaders = getLicenseHeaders();

      const formData = new FormData();
      formData.append('file', file);

      const parseResp = await fetch(
        '/api/functions/parse-document',
        { method: 'POST', headers: { ...authHeaders, ...licenseHeaders }, body: formData },
      );

      if (!parseResp.ok) {
        const errData = await parseResp.json().catch(() => ({}));
        if (parseResp.status === 429) throw new Error('Too many document parses — please wait a minute and try again.');
        throw new Error(errData.error || `Document parsing failed (${parseResp.status})`);
      }

      const parseData = await parseResp.json();
      if (!parseData?.success || typeof parseData.text !== 'string') {
        throw new Error(parseData?.error || 'Failed to extract text from document');
      }

      const raw: string = parseData.text;
      const detected = splitIntoModules(raw).flatMap(softWrapChunk);

      setParsedFullText(raw);
      setChunks(detected);
      setStep('confirm');
    } catch (err) {
      console.error('Parse error:', err);
      setError(err instanceof Error ? err.message : 'An error occurred while parsing the document');
      setStep('error');
    }
  };

  /** Per-module AI calls with bounded concurrency, then build the preview. */
  const handleGenerate = async () => {
    if (!file || chunks.length === 0) return;
    setStep('processing');
    setError('');
    setProgress({ done: 0, total: chunks.length, label: `Generating module 1 of ${chunks.length}…` });

    try {
      const authHeaders = await getAuthFetchHeaders();
      const licenseHeaders = getLicenseHeaders();

      // Course name = filename without extension (user can edit before import).
      const courseName = file.name.replace(/\.(pdf|docx)$/i, '').trim() || 'Imported Course';

      const generated: TopicPreview[] = [];
      let completed = 0;
      let firstFatalError: string | null = null;

      const runChunk = async (chunk: ModuleChunk): Promise<TopicPreview[]> => {
        const resp = await fetch(
          '/api/functions/generate-course',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...authHeaders, ...licenseHeaders },
            body: JSON.stringify({
              mode: 'module',
              moduleName: chunk.name,
              fileName: file.name,
              text: chunk.text,
            }),
          },
        ).catch((err) => {
          throw new Error(err instanceof Error ? err.message : 'Network error');
        });

        if (!resp.ok) {
          const errData = await resp.json().catch(() => ({}));
          if (resp.status === 402) throw new Error(errData.error || 'AI credits exhausted.');
          if (resp.status === 429) throw new Error(errData.error || 'Rate limit — slow down.');
          if (resp.status === 403) throw new Error(errData.error || 'Editor role required.');
          throw new Error(errData.error || `Module generation failed (${resp.status})`);
        }
        const data = await resp.json();
        if (!data?.success || !Array.isArray(data.topics)) {
          throw new Error(data?.error || 'Invalid module response');
        }
        return data.topics.map((t: any) => ({
          name: String(t.name || chunk.name).slice(0, 200),
          module: chunk.name,
          content: mdToHtml(String(t.content || '')),
          summaryBullets: Array.isArray(t.summaryBullets) ? t.summaryBullets.map(String) : [],
          tags: Array.isArray(t.tags) ? t.tags.map(String) : [],
        }));
      };

      // Sequential pools — process MODULE_CONCURRENCY at a time.
      const queue = [...chunks];
      const workers: Promise<void>[] = [];
      for (let w = 0; w < MODULE_CONCURRENCY; w++) {
        workers.push((async () => {
          while (queue.length > 0) {
            const chunk = queue.shift()!;
            try {
              const topics = await runChunk(chunk);
              generated.push(...topics);
            } catch (e) {
              const msg = e instanceof Error ? e.message : String(e);
              // For credit/rate/role errors, bail out — they affect every chunk.
              if (/credit|rate|editor/i.test(msg)) {
                if (!firstFatalError) firstFatalError = msg;
                queue.length = 0;
                return;
              }
              // Otherwise record a placeholder so the user sees what failed.
              generated.push({
                name: `${chunk.name} (failed to generate)`,
                module: chunk.name,
                content: `<p><em>Could not generate this module: ${msg}</em></p><pre>${chunk.text.slice(0, 500).replace(/</g, '&lt;')}…</pre>`,
                summaryBullets: [],
                tags: [],
              });
            } finally {
              completed++;
              setProgress({
                done: completed,
                total: chunks.length,
                label: completed < chunks.length
                  ? `Generating module ${completed + 1} of ${chunks.length}…`
                  : 'Finalizing…',
              });
            }
          }
        })());
      }
      await Promise.all(workers);

      if (firstFatalError && generated.length === 0) {
        throw new Error(firstFatalError);
      }

      // Sort generated topics back into source order using the chunk index.
      const order = new Map(chunks.map((c, i) => [c.name, i]));
      generated.sort((a, b) => (order.get(a.module || '') ?? 0) - (order.get(b.module || '') ?? 0));

      setCoursePreview({ courseName, topics: generated });
      setStep('preview');
    } catch (err) {
      console.error('Generation error:', err);
      setError(err instanceof Error ? err.message : 'An error occurred during generation');
      setStep('error');
    }
  };

  const updateCourseName = (name: string) => {
    if (!coursePreview) return;
    setCoursePreview({ ...coursePreview, courseName: name });
  };

  const updateTopic = (index: number, updates: Partial<TopicPreview>) => {
    if (!coursePreview) return;
    const newTopics = [...coursePreview.topics];
    newTopics[index] = { ...newTopics[index], ...updates };
    setCoursePreview({ ...coursePreview, topics: newTopics });
  };

  const deleteTopic = (index: number) => {
    if (!coursePreview) return;
    const newTopics = coursePreview.topics.filter((_, i) => i !== index);
    setCoursePreview({ ...coursePreview, topics: newTopics });
    if (editingTopicIndex === index) setEditingTopicIndex(null);
  };

  const moveTopic = (index: number, direction: 'up' | 'down') => {
    if (!coursePreview) return;
    const newIndex = direction === 'up' ? index - 1 : index + 1;
    if (newIndex < 0 || newIndex >= coursePreview.topics.length) return;
    const newTopics = [...coursePreview.topics];
    [newTopics[index], newTopics[newIndex]] = [newTopics[newIndex], newTopics[index]];
    setCoursePreview({ ...coursePreview, topics: newTopics });
  };

  const handleConfirmImport = async () => {
    if (!coursePreview) return;
    setImporting(true);
    try {
      const topics = coursePreview.topics.map(t => {
        const title = t.module && !t.name.toLowerCase().includes(t.module.toLowerCase())
          ? `${t.module} — ${t.name}`
          : t.name;
        const bulletsHtml = t.summaryBullets.length
          ? `<ul>${t.summaryBullets.map(b => `<li>${b}</li>`).join('')}</ul>`
          : '';
        // Prefer the rich body content; fall back to bullets if the AI didn't return any.
        const content = t.content && t.content.trim().length > 0
          ? (bulletsHtml ? `${t.content}<hr/><p><strong>Summary</strong></p>${bulletsHtml}` : t.content)
          : bulletsHtml;
        return { title, content, tags: t.tags };
      });
      await onImport(coursePreview.courseName, topics);
      resetState();
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create course');
    } finally {
      setImporting(false);
    }
  };

  const totalSourceChars = chunks.reduce((n, c) => n + c.text.length, 0);

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) resetState(); onOpenChange(o); }}>
      <DialogContent className="sm:max-w-2xl max-h-[92dvh] sm:max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {step === 'upload' && 'Import Course from Document'}
            {step === 'confirm' && 'Confirm Import'}
            {step === 'processing' && 'Processing Document…'}
            {step === 'preview' && 'Review Course Structure'}
            {step === 'error' && 'Import Error'}
          </DialogTitle>
          <DialogDescription>
            Upload a PDF or DOCX file. Long documents are split by module so nothing is summarised away.
          </DialogDescription>
        </DialogHeader>

        {step === 'upload' && (
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">
              Upload a PDF or Word document. The importer detects modules and generates the course one module at a time, preserving the full teaching content.
            </p>

            {error && (
              <div className="p-3 rounded-lg bg-destructive/10 border border-destructive/20 text-destructive text-sm flex items-center gap-2">
                <AlertCircle className="h-4 w-4 flex-shrink-0" />
                {error}
              </div>
            )}

            <div
              onClick={() => fileInputRef.current?.click()}
              className="w-full px-4 py-8 rounded-lg border-2 border-dashed border-border hover:border-primary/50 transition-colors cursor-pointer flex flex-col items-center gap-3"
            >
              {file ? (
                <>
                  <FileText className="h-12 w-12 text-primary" />
                  <span className="font-medium">{file.name}</span>
                  <span className="text-sm text-muted-foreground">Click to change</span>
                </>
              ) : (
                <>
                  <Upload className="h-12 w-12 text-muted-foreground" />
                  <span className="text-muted-foreground">Click to upload PDF or Word document</span>
                  <span className="text-xs text-muted-foreground">Supported: .pdf, .docx · max 20 MB</span>
                </>
              )}
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.docx"
              onChange={handleFileSelect}
              className="hidden"
            />

            <DialogFooter>
              <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
              <Button onClick={handleParse} disabled={!file}>Analyse Document</Button>
            </DialogFooter>
          </div>
        )}

        {step === 'confirm' && (
          <div className="space-y-4">
            <div className="rounded-lg border p-4 space-y-2">
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">Document</span>
                <span className="font-medium truncate ml-4">{file?.name}</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">Extracted text</span>
                <span className="font-medium">{parsedFullText.length.toLocaleString()} chars</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">Detected modules</span>
                <span className="font-medium">{chunks.length}</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">Estimated AI credits</span>
                <span className="font-medium">~{chunks.length}</span>
              </div>
            </div>

            <ScrollArea className="h-48 border rounded-lg">
              <ul className="p-3 space-y-1 text-sm">
                {chunks.map((c, i) => (
                  <li key={i} className="flex justify-between gap-3">
                    <span className="truncate">{i + 1}. {c.name}</span>
                    <span className="text-muted-foreground tabular-nums">{c.text.length.toLocaleString()} chars</span>
                  </li>
                ))}
              </ul>
            </ScrollArea>

            <p className="text-xs text-muted-foreground">
              Each module is sent to the AI separately so the full content is preserved. This consumes roughly one AI credit per module from your monthly allowance.
            </p>

            <DialogFooter>
              <Button variant="outline" onClick={() => setStep('upload')}>Back</Button>
              <Button onClick={handleGenerate}>Generate {chunks.length} module{chunks.length === 1 ? '' : 's'}</Button>
            </DialogFooter>
          </div>
        )}

        {step === 'processing' && (
          <div className="flex flex-col items-center justify-center py-12 space-y-4">
            <Loader2 className="h-12 w-12 animate-spin text-primary" />
            <p className="text-lg font-medium">{progress.label || 'Working…'}</p>
            {progress.total > 0 && (
              <>
                <div className="w-64 h-2 bg-muted rounded-full overflow-hidden">
                  <div
                    className="h-full bg-primary transition-all"
                    style={{ width: `${Math.round((progress.done / Math.max(progress.total, 1)) * 100)}%` }}
                  />
                </div>
                <p className="text-sm text-muted-foreground">
                  {progress.done} of {progress.total}
                </p>
              </>
            )}
          </div>
        )}

        {step === 'error' && (
          <div className="space-y-4">
            <div className="p-4 rounded-lg bg-destructive/10 border border-destructive/20 text-destructive flex items-start gap-3">
              <AlertCircle className="h-5 w-5 flex-shrink-0 mt-0.5" />
              <div>
                <p className="font-medium">Import Failed</p>
                <p className="text-sm mt-1">{error}</p>
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
              <Button onClick={() => setStep('upload')}>Try Again</Button>
            </DialogFooter>
          </div>
        )}

        {step === 'preview' && coursePreview && (
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Course Name</Label>
              <Input
                value={coursePreview.courseName}
                onChange={(e) => updateCourseName(e.target.value)}
              />
            </div>

            <div className="space-y-2">
              <Label>Topics ({coursePreview.topics.length})</Label>
              <ScrollArea className="h-[350px] border rounded-lg">
                <div className="p-2 space-y-2">
                  {coursePreview.topics.map((topic, index) => (
                    <div
                      key={index}
                      className={cn(
                        "border rounded-lg p-3 transition-colors",
                        editingTopicIndex === index ? "border-primary bg-primary/5" : "border-border"
                      )}
                    >
                      <div className="flex items-center gap-2">
                        <GripVertical className="h-4 w-4 text-muted-foreground" />
                        <div className="flex-1 min-w-0">
                          {editingTopicIndex === index ? (
                            <Input
                              value={topic.name}
                              onChange={(e) => updateTopic(index, { name: e.target.value })}
                              className="h-8"
                            />
                          ) : (
                            <div className="min-w-0">
                              <span className="font-medium truncate block">{topic.name}</span>
                              {topic.module && (
                                <span className="text-xs text-muted-foreground truncate block">{topic.module}</span>
                              )}
                            </div>
                          )}
                        </div>
                        <div className="flex items-center gap-1">
                          <button onClick={() => moveTopic(index, 'up')} disabled={index === 0} className="p-1 hover:bg-muted rounded disabled:opacity-30">
                            <ChevronUp className="h-4 w-4" />
                          </button>
                          <button onClick={() => moveTopic(index, 'down')} disabled={index === coursePreview.topics.length - 1} className="p-1 hover:bg-muted rounded disabled:opacity-30">
                            <ChevronDown className="h-4 w-4" />
                          </button>
                          <button onClick={() => setEditingTopicIndex(editingTopicIndex === index ? null : index)} className="p-1 hover:bg-muted rounded">
                            <Edit2 className="h-4 w-4" />
                          </button>
                          <button onClick={() => deleteTopic(index)} className="p-1 hover:bg-muted rounded text-destructive">
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>

                      {editingTopicIndex === index && (
                        <div className="mt-3 space-y-3">
                          <div>
                            <Label className="text-xs">Summary Bullets</Label>
                            <Textarea
                              value={topic.summaryBullets.join('\n')}
                              onChange={(e) => updateTopic(index, { summaryBullets: e.target.value.split('\n').filter(Boolean) })}
                              rows={3}
                              className="mt-1 text-sm"
                              placeholder="One bullet point per line"
                            />
                          </div>
                          <div>
                            <Label className="text-xs">Tags (comma-separated)</Label>
                            <Input
                              value={topic.tags.join(', ')}
                              onChange={(e) => updateTopic(index, { tags: e.target.value.split(',').map(t => t.trim()).filter(Boolean) })}
                              className="mt-1"
                            />
                          </div>
                          <div className="text-xs text-muted-foreground">
                            Body content ({topic.content.length.toLocaleString()} chars) is preserved and editable after import.
                          </div>
                        </div>
                      )}

                      {editingTopicIndex !== index && (
                        <div className="mt-2 flex flex-wrap gap-1">
                          {topic.tags.slice(0, 3).map((tag, i) => (
                            <span key={i} className="px-2 py-0.5 bg-muted rounded-full text-xs">{tag}</span>
                          ))}
                          {topic.tags.length > 3 && (
                            <span className="text-xs text-muted-foreground">+{topic.tags.length - 3} more</span>
                          )}
                          <span className="ml-auto text-xs text-muted-foreground">{topic.content.length.toLocaleString()} chars</span>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </ScrollArea>
            </div>

            <DialogFooter>
              <Button variant="outline" onClick={() => setStep('upload')}>Back</Button>
              <Button
                onClick={handleConfirmImport}
                disabled={importing || coursePreview.topics.length === 0}
              >
                {importing ? <><Loader2 className="h-4 w-4 mr-2 animate-spin" />Importing…</> : `Import ${coursePreview.topics.length} topic${coursePreview.topics.length === 1 ? '' : 's'}`}
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
