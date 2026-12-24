import React, { useState } from 'react';
import {
  ChevronFirst, ChevronLast, ChevronLeft, ChevronRight,
  SkipBack, SkipForward
} from 'lucide-react';
import { Course, Topic } from '@/hooks/useCourses';
import { cn } from '@/lib/utils';

interface PresenterNavigationProps {
  courses: Course[];
  currentCourseId: string | null;
  currentTopicId: string | null;
  onNavigate: (courseId: string, topicId: string) => void;
}

export const PresenterNavigation = React.forwardRef<HTMLDivElement, PresenterNavigationProps>(
  function PresenterNavigation({
    courses,
    currentCourseId,
    currentTopicId,
    onNavigate,
  }, ref) {
    const [scrubIndex, setScrubIndex] = useState<number | null>(null);
    const currentCourseIndex = courses.findIndex(c => c.id === currentCourseId);
    const currentCourse = courses[currentCourseIndex];
    const courseTopics = currentCourse?.topics ?? [];
    const currentTopicIndex = courseTopics.findIndex(t => t.id === currentTopicId);

    // Get all topics flattened for navigation
    const allTopics: { courseId: string; topic: Topic; courseTitle: string }[] = [];
    courses.forEach(course => {
      course.topics?.forEach(topic => {
        allTopics.push({ courseId: course.id, topic, courseTitle: course.title });
      });
    });

    const currentGlobalIndex = allTopics.findIndex(
      t => t.courseId === currentCourseId && t.topic.id === currentTopicId
    );

    // Navigation functions
    const goToFirstTopic = () => {
      if (courseTopics.length) {
        onNavigate(currentCourse.id, courseTopics[0].id);
      }
    };

    const goToPreviousTopic = () => {
      if (currentGlobalIndex > 0) {
        const prev = allTopics[currentGlobalIndex - 1];
        onNavigate(prev.courseId, prev.topic.id);
      }
    };

    const goToNextTopic = () => {
      if (currentGlobalIndex < allTopics.length - 1) {
        const next = allTopics[currentGlobalIndex + 1];
        onNavigate(next.courseId, next.topic.id);
      }
    };

    const goToLastTopic = () => {
      if (courseTopics.length) {
        onNavigate(currentCourse.id, courseTopics[courseTopics.length - 1].id);
      }
    };

    const goToPreviousCourse = () => {
      if (currentCourseIndex > 0) {
        const prevCourse = courses[currentCourseIndex - 1];
        if (prevCourse.topics?.length) {
          onNavigate(prevCourse.id, prevCourse.topics[0].id);
        }
      }
    };

    const goToNextCourse = () => {
      if (currentCourseIndex < courses.length - 1) {
        const nextCourse = courses[currentCourseIndex + 1];
        if (nextCourse.topics?.length) {
          onNavigate(nextCourse.id, nextCourse.topics[0].id);
        }
      }
    };

    if (!currentCourse || !currentTopicId) return null;

    const displayedIndex = scrubIndex !== null ? scrubIndex : Math.max(0, currentTopicIndex);
    const displayedTopic = courseTopics[displayedIndex];
    const progressPct =
      courseTopics.length > 1
        ? (displayedIndex / (courseTopics.length - 1)) * 100
        : 100;

    return (
      <div
        ref={ref}
        className="glass-panel-elevated rounded-none border-t border-border/50 px-2 sm:px-4 py-1.5 flex flex-col gap-1.5"
      >
        {/* Drag-through-time slide scrubber — scrub smoothly across topics instead of clicking Next repeatedly */}
        {courseTopics.length > 1 && (
          <div className="max-w-2xl w-full mx-auto px-2 flex items-center gap-2.5">
            <span className="text-[10px] font-medium text-muted-foreground tabular-nums shrink-0 w-9 text-right">
              {displayedIndex + 1}/{courseTopics.length}
            </span>
            <div className="relative flex-1 flex items-center h-5 group">
              <div className="w-full h-1.5 rounded-full bg-muted/80 overflow-hidden pointer-events-none">
                <div
                  className="h-full rounded-full bg-primary transition-[width] duration-100 ease-out"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <input
                type="range"
                min={0}
                max={courseTopics.length - 1}
                step={1}
                value={displayedIndex}
                aria-label="Scrub through slides"
                onChange={(e) => {
                  const idx = Number(e.target.value);
                  setScrubIndex(idx);
                  const target = courseTopics[idx];
                  if (target && target.id !== currentTopicId) {
                    onNavigate(currentCourse.id, target.id);
                  }
                }}
                onPointerUp={() => setScrubIndex(null)}
                onBlur={() => setScrubIndex(null)}
                onKeyUp={() => setScrubIndex(null)}
                className={cn(
                  'absolute inset-0 w-full h-full opacity-0 cursor-ew-resize touch-none',
                )}
              />
              {/* Visible thumb synced to progressPct */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full bg-primary border-2 border-card shadow-sm transition-transform group-hover:scale-125"
                style={{ left: `${progressPct}%` }}
              />
            </div>
            <span
              className="hidden sm:inline text-[11px] text-muted-foreground truncate max-w-[180px]"
              title={displayedTopic?.title || ''}
            >
              {displayedTopic?.title || ''}
            </span>
          </div>
        )}

        <div className="flex items-center justify-center gap-1 sm:gap-2 flex-wrap">
          {/* First topic in course */}
          <button
            onClick={goToFirstTopic}
            disabled={currentTopicIndex === 0}
            className="tap-cushion p-2 squircle-sm tap-press hover:bg-muted disabled:opacity-30 disabled:cursor-not-allowed min-h-[40px] min-w-[40px] flex items-center justify-center"
            title="First topic in course"
            aria-label="First topic in course"
          >
            <ChevronFirst className="h-5 w-5" />
          </button>

          {/* Previous course */}
          <button
            onClick={goToPreviousCourse}
            disabled={currentCourseIndex === 0}
            className="tap-cushion p-2 squircle-sm tap-press hover:bg-muted disabled:opacity-30 disabled:cursor-not-allowed min-h-[40px] min-w-[40px] flex items-center justify-center"
            title="Previous course"
            aria-label="Previous course"
          >
            <SkipBack className="h-4 w-4" />
          </button>

          {/* Previous topic */}
          <button
            onClick={goToPreviousTopic}
            disabled={currentGlobalIndex === 0}
            className="tap-cushion p-2 squircle-sm tap-press hover:bg-muted disabled:opacity-30 disabled:cursor-not-allowed min-h-[40px] min-w-[40px] flex items-center justify-center"
            title="Previous topic"
            aria-label="Previous topic"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>

          {/* Progress indicator — locked tabular-nums digits so numbers never wobble */}
          <div className="px-2 sm:px-4 text-center min-w-[120px] sm:min-w-[200px] max-w-[45vw]">
            <p className="text-xs sm:text-sm font-medium truncate">{currentCourse.title}</p>
            <p className="text-[10px] sm:text-xs text-muted-foreground truncate tabular-nums">
              Topic {currentTopicIndex + 1} of {courseTopics.length}
              {' · '}
              Course {currentCourseIndex + 1} of {courses.length}
            </p>
          </div>

          {/* Next topic */}
          <button
            onClick={goToNextTopic}
            disabled={currentGlobalIndex === allTopics.length - 1}
            className="tap-cushion p-2 squircle-sm tap-press hover:bg-muted disabled:opacity-30 disabled:cursor-not-allowed min-h-[40px] min-w-[40px] flex items-center justify-center"
            title="Next topic"
            aria-label="Next topic"
          >
            <ChevronRight className="h-5 w-5" />
          </button>

          {/* Next course */}
          <button
            onClick={goToNextCourse}
            disabled={currentCourseIndex === courses.length - 1}
            className="tap-cushion p-2 squircle-sm tap-press hover:bg-muted disabled:opacity-30 disabled:cursor-not-allowed min-h-[40px] min-w-[40px] flex items-center justify-center"
            title="Next course"
            aria-label="Next course"
          >
            <SkipForward className="h-4 w-4" />
          </button>

          {/* Last topic in course */}
          <button
            onClick={goToLastTopic}
            disabled={currentTopicIndex === courseTopics.length - 1}
            className="tap-cushion p-2 squircle-sm tap-press hover:bg-muted disabled:opacity-30 disabled:cursor-not-allowed min-h-[40px] min-w-[40px] flex items-center justify-center"
            title="Last topic in course"
            aria-label="Last topic in course"
          >
            <ChevronLast className="h-5 w-5" />
          </button>
        </div>
      </div>
    );
  }
);
