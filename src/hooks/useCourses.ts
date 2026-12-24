import { useState, useEffect, useCallback, useContext } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from './useAuth';
import { useWorkspaceUserId } from './useWorkspaceUserId';
import { recoverLapsedSession } from '@/lib/authRecovery';

import { CoursesCtx } from '@/contexts/sharedContexts';
import { getAdminName, getLicenseFromSession } from '@/lib/license';
import { applyAdminFilter } from '@/lib/adminFilter';
import { ensureKBResource } from '@/lib/knowledgeBase';
import { offlineWrite, newId } from '@/lib/offline/mutations';
import { mutate, isWriteRejected } from '@/lib/db/write';
import { EMPTY_STAGE_HTML } from '@/lib/stageAuthoring';

import { readSnapshot, saveSnapshot } from '@/lib/offline/db';
import { getOfflineState, isOffline } from '@/lib/offline/state';
import { getSnapshotUserId } from '@/lib/offline/identity';


export interface Topic {
  id: string;
  course_id: string;
  user_id: string;
  title: string;
  content: string;
  sort_order: number;
  podcast_mode: boolean;
  podcast_script?: string | null;
  podcast_regular_enabled?: boolean;
  podcast_canvas_enabled?: boolean;
  status: string;
  background_url?: string | null;
  /** Persisted text style preset id (see src/lib/textTemplate.ts). */
  text_template?: string | null;
  created_at: string;
  updated_at: string;
}

export interface Course {
  id: string;
  user_id: string;
  title: string;
  description: string;
  sort_order: number;
  background_url?: string | null;
  /** Slide format = authoring column width preset (see src/lib/authoringLayout.ts). */
  slide_format?: string | null;
  created_at: string;
  updated_at: string;
  topics?: Topic[];
}

export function useCourses() {
  const shared = useContext(CoursesCtx);
  if (shared) return shared as ReturnType<typeof useCourses>;

  const { user, isAuthenticated } = useAuth();
  const { userId: workspaceUserId } = useWorkspaceUserId();
  const effectiveUserId = user?.id ?? workspaceUserId;
  const [courses, setCourses] = useState<Course[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchCourses = useCallback(async (retry = false) => {
    setLoading(true);
    const snapshotUserId = await getSnapshotUserId();

    // Offline: serve the cached copy straight away, don't wait for a doomed request.
    if (isOffline() && snapshotUserId) {
      const cached = await readSnapshot<Course[]>(snapshotUserId, 'courses');
      if (cached) {
        setCourses(cached);
        setLoading(false);
        return;
      }
    }

    try {
      let coursesQuery = supabase
        .from('courses')
        .select('*')
        .eq('is_deleted', false)
        .order('sort_order', { ascending: true });
      coursesQuery = applyAdminFilter(coursesQuery);
      const { data: coursesData, error: coursesError } = await coursesQuery;

      if (coursesError) throw coursesError;

      let topicsQuery = supabase
        .from('topics')
        .select('*')
        .eq('is_deleted', false)
        .order('sort_order', { ascending: true });
      topicsQuery = applyAdminFilter(topicsQuery);
      const { data: topicsData, error: topicsError } = await topicsQuery;

      if (topicsError) throw topicsError;

      const coursesWithTopics = (coursesData || []).map(course => ({
        ...course,
        topics: (topicsData || []).filter(t => t.course_id === course.id)
      }));

      setCourses(coursesWithTopics);
      if (snapshotUserId) void saveSnapshot(snapshotUserId, 'courses', coursesWithTopics);
    } catch (err) {
      console.error('Error fetching courses:', err);
      // Sign-in lapsed mid-session: renew once and retry before giving up.
      if (!retry && (await recoverLapsedSession(err))) {
        setLoading(false);
        return fetchCourses(true);
      }
      // Offline / unreachable / expired token: fall back to the last cached copy.
      if (snapshotUserId) {
        const cached = await readSnapshot<Course[]>(snapshotUserId, 'courses');
        if (cached) setCourses(cached);
      }
    } finally {
      setLoading(false);
    }
  }, []);



  useEffect(() => {
    fetchCourses();
  }, [fetchCourses]);

  const addCourse = async (title: string, description = '') => {
    const maxOrder = courses.reduce((max, c) => Math.max(max, c.sort_order), -1);
    
    const license = getLicenseFromSession();
    const currentAdminName = getAdminName(license);
    const id = newId();
    const nowIso = new Date().toISOString();
    const row = {
      user_id: effectiveUserId,
      title,
      description,
      sort_order: maxOrder + 1,
      admin_name: currentAdminName || null,
    };

    const { data } = await offlineWrite<any>(
      { entity: 'course', op: 'insert', entityId: id, patch: row, label: title },
      async () => {
        const { data, error } = await supabase.from('courses').insert({ id, ...row } as any).select().single();
        if (error) throw error;
        return data;
      },
    );

    const newCourse = { ...(data ?? { id, created_at: nowIso, updated_at: nowIso, is_deleted: false, ...row }), topics: [] } as Course;
    setCourses(prev => [...prev, newCourse]);
    return newCourse;
  };

  const updateCourse = async (id: string, updates: Partial<Pick<Course, 'title' | 'description' | 'sort_order' | 'background_url' | 'slide_format'>>, skipLocalUpdate = false) => {
    const base = courses.find(c => c.id === id);
    await offlineWrite(
      { entity: 'course', op: 'update', entityId: id, patch: updates as Record<string, unknown>, baseUpdatedAt: base?.updated_at ?? null, label: base?.title },
      async () => {
        await mutate({ table: 'courses', op: 'update', id, label: base?.title ? `Course "${base.title}"` : 'Course' }, () =>
          (supabase as any).from('courses').update(updates).eq('id', id).select('id'));
      },
    );

    if (!skipLocalUpdate) {
      setCourses(prev => prev.map(c =>
        c.id === id ? { ...c, ...updates } : c
      ));
    }
  };

  const deleteCourse = async (id: string) => {
    const license = getLicenseFromSession();
    const username = license?.username || 'unknown';
    const base = courses.find(c => c.id === id);
    await offlineWrite(
      { entity: 'course', op: 'delete', entityId: id, patch: { deleted_by: username }, baseUpdatedAt: base?.updated_at ?? null, label: base?.title },
      async () => {
        await mutate({ table: 'courses', op: 'delete', id, label: base?.title ? `Delete course "${base.title}"` : 'Delete course' }, () =>
          (supabase as any)
            .from('courses')
            .update({ is_deleted: true, deleted_at: new Date().toISOString(), deleted_by: username })
            .eq('id', id)
            .select('id'));
      },
    );
    setCourses(prev => prev.filter(c => c.id !== id));
  };


  const duplicateCourse = async (courseId: string, duplicateMediaFn?: (oldTopicId: string, newTopicId: string, topicTitle: string) => Promise<void>) => {
    const course = courses.find(c => c.id === courseId);
    if (!course) return null;

    const maxOrder = courses.reduce((max, c) => Math.max(max, c.sort_order), -1);

    const license = getLicenseFromSession();
    const currentAdminName = getAdminName(license);
    const { data: newCourse, error: courseError } = await supabase
      .from('courses')
      .insert({
        user_id: effectiveUserId,
        title: `${course.title} (Copy)`,
        description: course.description,
        sort_order: maxOrder + 1,
        admin_name: currentAdminName || null,
      } as any)
      .select()
      .single();

    if (courseError) throw courseError;

    if (course.topics && course.topics.length > 0) {
      // Create topics one by one to get their new IDs for media duplication
      for (const t of course.topics) {
        const { data: newTopic, error: topicError } = await supabase
          .from('topics')
          .insert({
            course_id: newCourse.id,
            user_id: effectiveUserId,
            title: t.title,
            content: t.content,
            sort_order: t.sort_order,
            admin_name: currentAdminName || null,
          } as any)
          .select()
          .single();

        if (!topicError && newTopic && duplicateMediaFn) {
          // Duplicate media links and tags for this topic
          await duplicateMediaFn(t.id, newTopic.id, t.title);
        }
      }
    }

    await fetchCourses();
    return newCourse;
  };

  const reorderCourses = async (reorderedCourses: Course[]) => {
    // Sequential on purpose. A reorder is N independent UPDATEs; if one is
    // refused the rows before it are already committed, so the database is
    // genuinely half-reordered. Stopping at the first refusal and refetching
    // shows the real state rather than a rolled-back lie.
    for (let index = 0; index < reorderedCourses.length; index += 1) {
      const course = reorderedCourses[index];
      if (course.sort_order === index) continue;
      try {
        await offlineWrite(
          { entity: 'course', op: 'update', entityId: course.id, patch: { sort_order: index }, baseUpdatedAt: course.updated_at ?? null, label: course.title },
          async () => {
            await mutate({ table: 'courses', op: 'update', id: course.id, label: 'Course order' }, () =>
              supabase.from('courses').update({ sort_order: index }).eq('id', course.id).select('id'));
          },
        );
      } catch (err) {
        if (isWriteRejected(err)) await fetchCourses();
        throw err;
      }
    }



    setCourses(reorderedCourses.map((c, i) => ({ ...c, sort_order: i })));
  };

  // Topic operations
  const addTopic = async (courseId: string, title: string) => {
    const course = courses.find(c => c.id === courseId);
    const maxOrder = course?.topics?.reduce((max, t) => Math.max(max, t.sort_order), -1) ?? -1;

    const license = getLicenseFromSession();
    const currentAdminName = getAdminName(license);
    const id = newId();
    const nowIso = new Date().toISOString();
    const row = {
      course_id: courseId,
      user_id: effectiveUserId,
      title,
      content: EMPTY_STAGE_HTML,
      sort_order: maxOrder + 1,
      admin_name: currentAdminName || null,
    };

    const { data: inserted, queued } = await offlineWrite<any>(
      { entity: 'topic', op: 'insert', entityId: id, patch: row, label: title },
      async () => {
        const { data, error } = await supabase.from('topics').insert({ id, ...row } as any).select().single();
        if (error) throw error;
        return data;
      },
    );

    const data: any = inserted ?? {
      id, created_at: nowIso, updated_at: nowIso, is_deleted: false,
      podcast_mode: false, status: 'draft', podcast_regular_enabled: true, podcast_canvas_enabled: false,
      ...row,
    };

    if (!queued) {
      // Auto-populate KB (online only — it is derived data, rebuilt on next edit)
      const kbLicense = getLicenseFromSession();
      const kbAdminName = getAdminName(kbLicense);
      ensureKBResource(courseId, 'topic', data.id, kbAdminName);
    }

    setCourses(prev => prev.map(c => 
      c.id === courseId 
        ? { ...c, topics: [...(c.topics || []), data] }
        : c
    ));

    return data;
  };

  const updateTopic = async (
    topicId: string,
    updates: Partial<Pick<Topic, 'title' | 'content' | 'sort_order' | 'podcast_script' | 'background_url' | 'podcast_regular_enabled' | 'podcast_canvas_enabled' | 'text_template'>>,
    skipLocalUpdate = false,
  ) => {
    const baseTopic = courses.flatMap(c => c.topics || []).find(t => t.id === topicId);
    await offlineWrite(
      { entity: 'topic', op: 'update', entityId: topicId, patch: updates as Record<string, unknown>, baseUpdatedAt: baseTopic?.updated_at ?? null, label: baseTopic?.title },
      async () => {
        await mutate({ table: 'topics', op: 'update', id: topicId, label: baseTopic?.title ? `Topic "${baseTopic.title}"` : 'Topic' }, () =>
          (supabase as any).from('topics').update(updates).eq('id', topicId).select('id'));
      },
    );

    if (!skipLocalUpdate) {
      setCourses(prev => prev.map(c => ({
        ...c,
        topics: c.topics?.map(t => 
          t.id === topicId ? { ...t, ...updates } : t
        )
      })));
    }
  };

  const deleteTopic = async (topicId: string) => {
    const license = getLicenseFromSession();
    const username = license?.username || 'unknown';
    const baseTopic = courses.flatMap(c => c.topics || []).find(t => t.id === topicId);
    await offlineWrite(
      { entity: 'topic', op: 'delete', entityId: topicId, patch: { deleted_by: username }, baseUpdatedAt: baseTopic?.updated_at ?? null, label: baseTopic?.title },
      async () => {
        await mutate({ table: 'topics', op: 'delete', id: topicId, label: baseTopic?.title ? `Delete topic "${baseTopic.title}"` : 'Delete topic' }, () =>
          (supabase as any)
            .from('topics')
            .update({ is_deleted: true, deleted_at: new Date().toISOString(), deleted_by: username })
            .eq('id', topicId)
            .select('id'));
      },
    );


    setCourses(prev => prev.map(c => ({
      ...c,
      topics: c.topics?.filter(t => t.id !== topicId)
    })));
  };

  const duplicateTopic = async (topicId: string, duplicateMediaFn?: (oldTopicId: string, newTopicId: string, topicTitle: string) => Promise<void>) => {
    let topic: Topic | undefined;
    let course: Course | undefined;
    
    for (const c of courses) {
      const found = c.topics?.find(t => t.id === topicId);
      if (found) {
        topic = found;
        course = c;
        break;
      }
    }

    if (!topic || !course) return null;

    const maxOrder = course.topics?.reduce((max, t) => Math.max(max, t.sort_order), -1) ?? -1;
    const newTitle = `${topic.title} (Copy)`;

    const license = getLicenseFromSession();
    const currentAdminName = getAdminName(license);
    const { data, error } = await supabase
      .from('topics')
      .insert({
        course_id: course.id,
        user_id: effectiveUserId,
        title: newTitle,
        content: topic.content,
        sort_order: maxOrder + 1,
        admin_name: currentAdminName || null,
      } as any)
      .select()
      .single();

    if (error) throw error;

    // Duplicate media links and tags
    if (duplicateMediaFn) {
      await duplicateMediaFn(topic.id, data.id, newTitle);
    }

    setCourses(courses.map(c => 
      c.id === course!.id 
        ? { ...c, topics: [...(c.topics || []), data] }
        : c
    ));

    return data;
  };

  // Move topic to another course
  const moveTopic = async (topicId: string, targetCourseId: string) => {
    const targetCourse = courses.find(c => c.id === targetCourseId);
    if (!targetCourse) return null;

    const maxOrder = targetCourse.topics?.reduce((max, t) => Math.max(max, t.sort_order), -1) ?? -1;

    await mutate({ table: 'topics', op: 'update', id: topicId, label: 'Move topic' }, () =>
      supabase
        .from('topics')
        .update({
          course_id: targetCourseId,
          sort_order: maxOrder + 1
        })
        .eq('id', topicId)
        .select('id'));


    // Update local state
    let movedTopic: Topic | undefined;
    
    setCourses(courses.map(c => {
      // Find and remove from source course
      const topic = c.topics?.find(t => t.id === topicId);
      if (topic) {
        movedTopic = { ...topic, course_id: targetCourseId, sort_order: maxOrder + 1 };
        return { ...c, topics: c.topics?.filter(t => t.id !== topicId) };
      }
      // Add to target course
      if (c.id === targetCourseId && movedTopic) {
        return { ...c, topics: [...(c.topics || []), movedTopic] };
      }
      return c;
    }));

    return movedTopic;
  };

  // Copy topic to another course
  const copyTopic = async (topicId: string, targetCourseId: string, duplicateMediaFn?: (oldTopicId: string, newTopicId: string, topicTitle: string) => Promise<void>) => {
    let topic: Topic | undefined;
    
    for (const c of courses) {
      const found = c.topics?.find(t => t.id === topicId);
      if (found) {
        topic = found;
        break;
      }
    }

    if (!topic) return null;

    const targetCourse = courses.find(c => c.id === targetCourseId);
    if (!targetCourse) return null;

    const maxOrder = targetCourse.topics?.reduce((max, t) => Math.max(max, t.sort_order), -1) ?? -1;

    const license = getLicenseFromSession();
    const currentAdminName = getAdminName(license);
    const { data, error } = await supabase
      .from('topics')
      .insert({
        course_id: targetCourseId,
        user_id: effectiveUserId,
        title: topic.title,
        content: topic.content,
        sort_order: maxOrder + 1,
        admin_name: currentAdminName || null,
      } as any)
      .select()
      .single();

    if (error) throw error;

    // Duplicate media links and tags
    if (duplicateMediaFn) {
      await duplicateMediaFn(topic.id, data.id, topic.title);
    }

    setCourses(courses.map(c => 
      c.id === targetCourseId 
        ? { ...c, topics: [...(c.topics || []), data] }
        : c
    ));

    return data;
  };

  const reorderTopics = async (courseId: string, reorderedTopics: Topic[]) => {
    // Sequential + refetch on refusal — see reorderCourses for why.
    for (let index = 0; index < reorderedTopics.length; index += 1) {
      const topic = reorderedTopics[index];
      if (topic.sort_order === index) continue;
      try {
        await offlineWrite(
          { entity: 'topic', op: 'update', entityId: topic.id, patch: { sort_order: index }, baseUpdatedAt: topic.updated_at ?? null, label: topic.title },
          async () => {
            await mutate({ table: 'topics', op: 'update', id: topic.id, label: 'Topic order' }, () =>
              supabase.from('topics').update({ sort_order: index }).eq('id', topic.id).select('id'));
          },
        );
      } catch (err) {
        if (isWriteRejected(err)) await fetchCourses();
        throw err;
      }
    }


    setCourses(courses.map(c => 
      c.id === courseId 
        ? { ...c, topics: reorderedTopics.map((t, i) => ({ ...t, sort_order: i })) }
        : c
    ));
  };

  return {
    courses,
    loading,
    fetchCourses,
    addCourse,
    updateCourse,
    deleteCourse,
    duplicateCourse,
    reorderCourses,
    addTopic,
    updateTopic,
    deleteTopic,
    duplicateTopic,
    moveTopic,
    copyTopic,
    reorderTopics,
    isAuthenticated,
  };
}
