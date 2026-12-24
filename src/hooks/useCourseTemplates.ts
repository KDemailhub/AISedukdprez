import { useState, useEffect, useCallback } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useCourses } from './useCourses';
import { useWorkspaceUserId } from './useWorkspaceUserId';
import { useAuth } from './useAuth';
import { getAdminName, getLicenseFromSession } from '@/lib/license';
import { applyAdminFilter } from '@/lib/adminFilter';

export interface CourseTemplate {
  id: string;
  name: string;
  description: string;
  template_data: {
    title: string;
    description: string;
    topics: { title: string; content: string; sort_order: number; podcast_mode: boolean }[];
  };
  admin_name: string | null;
  created_by: string | null;
  created_at: string;
}

export function useCourseTemplates(options?: { enabled?: boolean }) {
  const enabled = options?.enabled ?? true;
  const { courses, addCourse, addTopic, updateTopic } = useCourses();
  const { user } = useAuth();
  const { userId: workspaceUserId } = useWorkspaceUserId();
  const effectiveUserId = user?.id ?? workspaceUserId;
  const [templates, setTemplates] = useState<CourseTemplate[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchTemplates = useCallback(async () => {
    if (!effectiveUserId) {
      setTemplates([]);
      setError(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      let query = supabase.from('course_templates').select('*').order('created_at', { ascending: false });
      query = applyAdminFilter(query);
      const { data, error: queryError } = await query;
      if (queryError) throw queryError;
      setTemplates((data || []) as unknown as CourseTemplate[]);
    } catch (err: any) {
      const msg = typeof err?.message === 'string' ? err.message : 'Unable to load templates';
      setError(msg);
      if (err?.name !== 'AbortError') {
        console.warn('[useCourseTemplates] Failed to load templates:', msg);
      }
    } finally {
      setLoading(false);
    }
  }, [effectiveUserId]);

  useEffect(() => {
    if (!enabled) return;
    fetchTemplates();
  }, [enabled, fetchTemplates]);

  const saveAsTemplate = async (courseId: string, templateName: string) => {
    const course = courses.find(c => c.id === courseId);
    if (!course) throw new Error('Course not found');

    const license = getLicenseFromSession();
    const adminName = getAdminName(license);

    const templateData = {
      title: course.title,
      description: course.description || '',
      topics: (course.topics || []).map(t => ({
        title: t.title,
        content: t.content || '',
        sort_order: t.sort_order,
        podcast_mode: t.podcast_mode || false,
      })),
    };

    const { data, error } = await (supabase as any)
      .from('course_templates')
      .insert({
        name: templateName,
        description: `Template from "${course.title}" with ${templateData.topics.length} topics`,
        template_data: templateData,
        admin_name: adminName || null,
        created_by: license?.username || null,
      })
      .select()
      .single();

    if (error) throw error;
    setTemplates(prev => [data as unknown as CourseTemplate, ...prev]);
    return data;
  };

  const createFromTemplate = async (templateId: string) => {
    const template = templates.find(t => t.id === templateId);
    if (!template) throw new Error('Template not found');

    const td = template.template_data;
    const newCourse = await addCourse(td.title, td.description);
    if (!newCourse) throw new Error('Failed to create course');

    for (const topicData of td.topics) {
      const topic = await addTopic(newCourse.id, topicData.title);
      if (topic) {
        await updateTopic(topic.id, {
          content: topicData.content,
          podcast_mode: topicData.podcast_mode,
        } as any);
      }
    }

    return newCourse;
  };

  const deleteTemplate = async (templateId: string) => {
    const { error } = await (supabase as any)
      .from('course_templates')
      .delete()
      .eq('id', templateId);
    if (error) throw error;
    setTemplates(prev => prev.filter(t => t.id !== templateId));
  };

  return { templates, loading, error, fetchTemplates, saveAsTemplate, createFromTemplate, deleteTemplate };
}
