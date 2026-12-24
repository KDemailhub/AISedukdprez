import { useMemo } from 'react';
import { textTemplateCss } from '@/lib/textTemplate';

/**
 * Renders the persisted text style preset for the topic currently on screen.
 * Wrap the content container in `className="inkd-text-template"` and drop this
 * next to it — Presenter, Cinematic and Podcast then match the editor exactly.
 */
export function TextTemplateStyle({ templateId }: { templateId?: string | null }) {
  const css = useMemo(() => textTemplateCss(templateId), [templateId]);
  if (!css) return null;
  return <style dangerouslySetInnerHTML={{ __html: css }} />;
}
