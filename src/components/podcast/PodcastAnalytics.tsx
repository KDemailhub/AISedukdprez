import { usePodcastAnalytics } from '@/hooks/usePodcastAnalytics';
import { useCourses } from '@/hooks/useCourses';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { BarChart3, Play, CheckCircle, Clock, TrendingUp, Loader2 } from 'lucide-react';
import { Progress } from '@/components/ui/progress';

interface PodcastAnalyticsProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

function formatDuration(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
}

export function PodcastAnalytics({ open, onOpenChange }: PodcastAnalyticsProps) {
  const { loading, getOverallStats, getMostPlayed } = usePodcastAnalytics();
  const { courses } = useCourses();

  const stats = getOverallStats();
  const mostPlayed = getMostPlayed(5);

  const getTopicName = (topicId: string): string => {
    for (const c of courses) {
      const t = c.topics?.find(t => t.id === topicId);
      if (t) return t.title;
    }
    return 'Unknown topic';
  };

  const getCourseName = (courseId: string): string => {
    return courses.find(c => c.id === courseId)?.title || 'Unknown course';
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[80vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <BarChart3 className="h-5 w-5 text-primary" />
            Podcast Analytics
          </DialogTitle>
        </DialogHeader>

        {loading ? (
          <div className="flex items-center justify-center py-8">
            <Loader2 className="h-6 w-6 animate-spin text-primary" />
          </div>
        ) : stats.totalPlays === 0 ? (
          <div className="text-center py-8 text-muted-foreground">
            <BarChart3 className="h-12 w-12 mx-auto mb-3 opacity-50" />
            <p className="text-sm">No podcast plays recorded yet</p>
            <p className="text-xs mt-1">Play some topics in Podcast mode to see analytics</p>
          </div>
        ) : (
          <div className="space-y-6">
            {/* Overview Stats */}
            <div className="grid grid-cols-2 gap-3">
              <div className="p-3 rounded-lg border border-border/50 bg-muted/30">
                <div className="flex items-center gap-2 mb-1">
                  <Play className="h-4 w-4 text-primary" />
                  <span className="text-xs text-muted-foreground">Total Plays</span>
                </div>
                <p className="text-2xl font-bold">{stats.totalPlays}</p>
              </div>
              <div className="p-3 rounded-lg border border-border/50 bg-muted/30">
                <div className="flex items-center gap-2 mb-1">
                  <CheckCircle className="h-4 w-4 text-green-500" />
                  <span className="text-xs text-muted-foreground">Completed</span>
                </div>
                <p className="text-2xl font-bold">{stats.completedPlays}</p>
              </div>
              <div className="p-3 rounded-lg border border-border/50 bg-muted/30">
                <div className="flex items-center gap-2 mb-1">
                  <Clock className="h-4 w-4 text-muted-foreground" />
                  <span className="text-xs text-muted-foreground">Avg Duration</span>
                </div>
                <p className="text-2xl font-bold">{formatDuration(stats.avgDuration)}</p>
              </div>
              <div className="p-3 rounded-lg border border-border/50 bg-muted/30">
                <div className="flex items-center gap-2 mb-1">
                  <TrendingUp className="h-4 w-4 text-primary" />
                  <span className="text-xs text-muted-foreground">Completion Rate</span>
                </div>
                <p className="text-2xl font-bold">{stats.completionRate}%</p>
              </div>
            </div>

            {/* Completion Rate Bar */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-xs font-medium text-muted-foreground">Overall Completion</span>
                <span className="text-xs text-muted-foreground">{stats.completionRate}%</span>
              </div>
              <Progress value={stats.completionRate} className="h-2" />
            </div>

            {/* Most Played */}
            {mostPlayed.length > 0 && (
              <div>
                <h4 className="text-sm font-semibold mb-3 flex items-center gap-2">
                  <TrendingUp className="h-4 w-4 text-primary" />
                  Most Played Topics
                </h4>
                <div className="space-y-2">
                  {mostPlayed.map((item, index) => (
                    <div key={item.topic_id} className="flex items-center gap-3 p-2 rounded-lg bg-muted/30">
                      <span className="text-xs font-bold text-muted-foreground w-5 text-center">{index + 1}</span>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium truncate">{getTopicName(item.topic_id)}</p>
                        <p className="text-xs text-muted-foreground truncate">{getCourseName(item.course_id)}</p>
                      </div>
                      <span className="text-sm font-semibold text-primary">{item.count} plays</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="text-center">
              <p className="text-xs text-muted-foreground">
                {stats.uniqueTopics} unique topic{stats.uniqueTopics !== 1 ? 's' : ''} played • 
                Total listen time: {formatDuration(stats.totalDuration)}
              </p>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
