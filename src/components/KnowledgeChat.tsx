import { useState, useRef, useCallback, useMemo } from 'react';
import { MessageSquare, Send, X, Loader2, Sparkles, Minimize2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useAiCredits } from '@/hooks/useAiCredits';
import { useLicense } from '@/contexts/LicenseContext';
import { useCourses } from '@/hooks/useCourses';
import { getLicenseHeaders } from '@/lib/licenseToken';
import { getAuthFetchHeaders } from '@/lib/authFetch';

interface Source { kind: string; id?: string; title: string; url?: string }
interface Message {
  role: 'user' | 'assistant';
  content: string;
  sources?: Source[];
}

interface KnowledgeChatProps {
  courseId?: string;
  topicId?: string;
  className?: string;
}

export function KnowledgeChat({ courseId, topicId, className }: KnowledgeChatProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const { checkAndRecord, canUseAi } = useAiCredits();
  const { adminName: licenseAdminName } = useLicense();
  const { courses } = useCourses();

  const CHAT_URL = '/api/functions/knowledge-query';

  // Collect all accessible course IDs for multi-course KB union
  const allCourseIds = useMemo(() => courses.map(c => c.id), [courses]);
  const courseNames = useMemo(() => {
    if (allCourseIds.length <= 1) return '';
    return courses.map(c => c.title).join(', ');
  }, [courses, allCourseIds]);

  const sendMessage = useCallback(async () => {
    if (!input.trim() || isLoading) return;
    if (!checkAndRecord()) return;

    const userMsg: Message = { role: 'user', content: input.trim() };
    setMessages(prev => [...prev, userMsg]);
    setInput('');
    setIsLoading(true);

    let assistantSoFar = '';

    try {
      const authHeaders = await getAuthFetchHeaders();
      const resp = await fetch(CHAT_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders,
          ...getLicenseHeaders(),
        },
        body: JSON.stringify({
          question: userMsg.content,
          courseId,
          topicId,
          courseIds: allCourseIds.length > 1 ? allCourseIds : undefined,
          adminName: licenseAdminName || undefined,
        }),
      });


      if (!resp.ok || !resp.body) {
        const errData = await resp.json().catch(() => ({ error: 'Unknown error' }));
        setMessages(prev => [...prev, { role: 'assistant', content: errData.error || 'Failed to get response.' }]);
        setIsLoading(false);
        return;
      }

      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let textBuffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        textBuffer += decoder.decode(value, { stream: true });

        let newlineIndex: number;
        while ((newlineIndex = textBuffer.indexOf('\n')) !== -1) {
          let line = textBuffer.slice(0, newlineIndex);
          textBuffer = textBuffer.slice(newlineIndex + 1);
          if (line.endsWith('\r')) line = line.slice(0, -1);
          if (line.startsWith(':') || line.trim() === '') continue;
          if (!line.startsWith('data: ')) continue;
          const jsonStr = line.slice(6).trim();
          if (jsonStr === '[DONE]') break;
          try {
            const parsed = JSON.parse(jsonStr);
            // Citation frame emitted by edge function before AI stream
            if (Array.isArray(parsed.sources)) {
              const srcs: Source[] = parsed.sources;
              setMessages(prev => {
                const last = prev[prev.length - 1];
                if (last?.role === 'assistant') {
                  return prev.map((m, i) => i === prev.length - 1 ? { ...m, sources: srcs } : m);
                }
                return [...prev, { role: 'assistant', content: '', sources: srcs }];
              });
              continue;
            }
            const content = parsed.choices?.[0]?.delta?.content;
            if (content) {
              assistantSoFar += content;
              setMessages(prev => {
                const last = prev[prev.length - 1];
                if (last?.role === 'assistant') {
                  return prev.map((m, i) => i === prev.length - 1 ? { ...m, content: assistantSoFar } : m);
                }
                return [...prev, { role: 'assistant', content: assistantSoFar }];
              });
            }
          } catch {
            textBuffer = line + '\n' + textBuffer;
            break;
          }
        }
      }
    } catch (err) {
      console.error('Knowledge chat error:', err);
      setMessages(prev => [...prev, { role: 'assistant', content: 'Failed to connect to AI service.' }]);
    } finally {
      setIsLoading(false);
      setTimeout(() => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 100);
    }
  }, [input, isLoading, courseId, topicId, allCourseIds, checkAndRecord, CHAT_URL, licenseAdminName]);

  if (!isOpen) {
    return (
      <button
        onClick={() => setIsOpen(true)}
        className={cn(
          'flex items-center gap-2 px-3 py-2 rounded-lg bg-primary/10 hover:bg-primary/20 text-primary text-sm font-medium transition-colors border border-primary/20',
          className
        )}
        title="Ask KD about your knowledge base"
      >
        <Sparkles className="h-4 w-4" />
        Ask KD
      </button>
    );
  }

  return (
    <div className={cn('flex flex-col w-[calc(100vw-2rem)] sm:w-80 h-96 glass-panel-elevated rounded-xl overflow-hidden border border-border/50', className)}>
      {/* Header */}
      <div className="flex items-center justify-between px-3 py-2 border-b border-border/50 bg-muted/30">
        <div className="flex items-center gap-2 min-w-0">
          <Sparkles className="h-4 w-4 text-primary flex-shrink-0" />
          <span className="text-sm font-medium truncate">Ask KD</span>
        </div>
        <button onClick={() => setIsOpen(false)} className="p-1 hover:bg-muted rounded transition-colors flex-shrink-0">
          <Minimize2 className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Multi-course indicator */}
      {allCourseIds.length > 1 && (
        <div className="px-3 py-1 text-[10px] text-muted-foreground bg-muted/20 border-b border-border/30 truncate">
          KB from: {courseNames}
        </div>
      )}

      {/* Messages */}
      <div className="flex-1 overflow-y-auto scrollbar-thin p-3 space-y-3">
        {messages.length === 0 && (
          <div className="text-center text-muted-foreground text-xs py-8">
            <MessageSquare className="h-8 w-8 mx-auto mb-2 opacity-30" />
            <p>Ask questions about your courses and content.</p>
          </div>
        )}
        {messages.map((msg, i) => (
          <div key={i} className={cn('text-sm', msg.role === 'user' ? 'text-right' : '')}>
            <div className={cn(
              'inline-block px-3 py-2 rounded-lg max-w-[90%] text-left',
              msg.role === 'user' 
                ? 'bg-primary text-primary-foreground' 
                : 'bg-muted/50 text-foreground'
            )}>
              <p className="whitespace-pre-wrap text-xs">{msg.content}</p>
            </div>
            {msg.role === 'assistant' && msg.sources && msg.sources.length > 0 && (
              <div className="mt-1.5 flex flex-wrap gap-1 max-w-[90%]">
                {msg.sources.slice(0, 8).map((s, si) => {
                  const label = `${s.kind}: ${s.title}`;
                  const chip = (
                    <span
                      key={si}
                      title={label}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-primary/10 text-primary text-[10px] border border-primary/20 max-w-[180px] truncate"
                    >
                      <span className="opacity-60 uppercase">{s.kind}</span>
                      <span className="truncate">{s.title}</span>
                    </span>
                  );
                  return s.url ? (
                    <a key={si} href={s.url} target="_blank" rel="noopener noreferrer" className="hover:opacity-80">
                      {chip}
                    </a>
                  ) : chip;
                })}
              </div>
            )}
          </div>
        ))}
        {isLoading && messages[messages.length - 1]?.role !== 'assistant' && (
          <div className="flex items-center gap-2 text-muted-foreground">
            <Loader2 className="h-3 w-3 animate-spin" />
            <span className="text-xs">Thinking...</span>
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Input */}
      <div className="p-2 border-t border-border/50">
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && sendMessage()}
            placeholder={canUseAi ? "Ask about your content..." : "AI credits exhausted"}
            disabled={!canUseAi}
            className="flex-1 text-xs px-3 py-2 rounded-lg bg-muted/50 border border-border/50 text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary/50 disabled:opacity-50"
          />
          <button
            onClick={sendMessage}
            disabled={!input.trim() || isLoading || !canUseAi}
            className="p-2 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 transition-colors disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
