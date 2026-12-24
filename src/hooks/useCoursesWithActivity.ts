import { useCourses as useCoursesBase } from './useCourses';
import { useActivity } from '@/contexts/ActivityContext';
import { useCallback } from 'react';

/**
 * Enhanced useCourses hook that wraps the base hook with activity tracking
 * for visual feedback on saves and other operations.
 */
export function useCoursesWithActivity() {
  const courses = useCoursesBase();
  const { startActivity, endActivity } = useActivity();

  const addCourse = useCallback(async (title: string, description = '') => {
    const activityId = startActivity('save', 'Creating course...');
    try {
      return await courses.addCourse(title, description);
    } finally {
      endActivity(activityId);
    }
  }, [courses.addCourse, startActivity, endActivity]);

  const updateCourse = useCallback(async (id: string, updates: Parameters<typeof courses.updateCourse>[1]) => {
    const activityId = startActivity('save', 'Saving course...');
    try {
      await courses.updateCourse(id, updates);
    } finally {
      endActivity(activityId);
    }
  }, [courses.updateCourse, startActivity, endActivity]);

  const deleteCourse = useCallback(async (id: string) => {
    const activityId = startActivity('delete', 'Deleting course...');
    try {
      await courses.deleteCourse(id);
    } finally {
      endActivity(activityId);
    }
  }, [courses.deleteCourse, startActivity, endActivity]);

  const duplicateCourse = useCallback(async (courseId: string, duplicateMediaFn?: Parameters<typeof courses.duplicateCourse>[1]) => {
    const activityId = startActivity('save', 'Duplicating course...');
    try {
      return await courses.duplicateCourse(courseId, duplicateMediaFn);
    } finally {
      endActivity(activityId);
    }
  }, [courses.duplicateCourse, startActivity, endActivity]);

  const addTopic = useCallback(async (courseId: string, title: string) => {
    const activityId = startActivity('save', 'Creating topic...');
    try {
      return await courses.addTopic(courseId, title);
    } finally {
      endActivity(activityId);
    }
  }, [courses.addTopic, startActivity, endActivity]);

  const updateTopic = useCallback(async (topicId: string, updates: Parameters<typeof courses.updateTopic>[1]) => {
    const activityId = startActivity('save', 'Saving topic...');
    try {
      await courses.updateTopic(topicId, updates);
    } finally {
      endActivity(activityId);
    }
  }, [courses.updateTopic, startActivity, endActivity]);

  const deleteTopic = useCallback(async (topicId: string) => {
    const activityId = startActivity('delete', 'Deleting topic...');
    try {
      await courses.deleteTopic(topicId);
    } finally {
      endActivity(activityId);
    }
  }, [courses.deleteTopic, startActivity, endActivity]);

  const duplicateTopic = useCallback(async (topicId: string, duplicateMediaFn?: Parameters<typeof courses.duplicateTopic>[1]) => {
    const activityId = startActivity('save', 'Duplicating topic...');
    try {
      return await courses.duplicateTopic(topicId, duplicateMediaFn);
    } finally {
      endActivity(activityId);
    }
  }, [courses.duplicateTopic, startActivity, endActivity]);

  const moveTopic = useCallback(async (topicId: string, targetCourseId: string) => {
    const activityId = startActivity('save', 'Moving topic...');
    try {
      return await courses.moveTopic(topicId, targetCourseId);
    } finally {
      endActivity(activityId);
    }
  }, [courses.moveTopic, startActivity, endActivity]);

  const copyTopic = useCallback(async (topicId: string, targetCourseId: string, duplicateMediaFn?: Parameters<typeof courses.copyTopic>[2]) => {
    const activityId = startActivity('save', 'Copying topic...');
    try {
      return await courses.copyTopic(topicId, targetCourseId, duplicateMediaFn);
    } finally {
      endActivity(activityId);
    }
  }, [courses.copyTopic, startActivity, endActivity]);

  return {
    ...courses,
    addCourse,
    updateCourse,
    deleteCourse,
    duplicateCourse,
    addTopic,
    updateTopic,
    deleteTopic,
    duplicateTopic,
    moveTopic,
    copyTopic,
  };
}
