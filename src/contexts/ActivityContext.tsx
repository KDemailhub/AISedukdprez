import { createContext, useContext, useState, useCallback, ReactNode } from 'react';

export type ActivityType = 
  | 'upload'
  | 'save' 
  | 'sync'
  | 'backup'
  | 'delete'
  | 'tag';

interface Activity {
  id: string;
  type: ActivityType;
  message: string;
  startedAt: number;
}

interface ActivityContextType {
  activities: Activity[];
  isActive: boolean;
  currentActivity: Activity | null;
  startActivity: (type: ActivityType, message: string) => string;
  endActivity: (id: string) => void;
  updateActivity: (id: string, message: string) => void;
}

const ActivityContext = createContext<ActivityContextType | undefined>(undefined);

let activityIdCounter = 0;

export function ActivityProvider({ children }: { children: ReactNode }) {
  const [activities, setActivities] = useState<Activity[]>([]);

  const startActivity = useCallback((type: ActivityType, message: string): string => {
    const id = `activity-${++activityIdCounter}-${Date.now()}`;
    const activity: Activity = {
      id,
      type,
      message,
      startedAt: Date.now(),
    };
    
    setActivities(prev => [...prev, activity]);
    console.log(`[Activity] Started: ${type} - ${message}`);
    return id;
  }, []);

  const endActivity = useCallback((id: string) => {
    setActivities(prev => {
      const activity = prev.find(a => a.id === id);
      if (activity) {
        console.log(`[Activity] Ended: ${activity.type} - ${activity.message}`);
      }
      return prev.filter(a => a.id !== id);
    });
  }, []);

  const updateActivity = useCallback((id: string, message: string) => {
    setActivities(prev => prev.map(a => 
      a.id === id ? { ...a, message } : a
    ));
  }, []);

  const isActive = activities.length > 0;
  const currentActivity = activities.length > 0 ? activities[activities.length - 1] : null;

  return (
    <ActivityContext.Provider value={{
      activities,
      isActive,
      currentActivity,
      startActivity,
      endActivity,
      updateActivity,
    }}>
      {children}
    </ActivityContext.Provider>
  );
}

export function useActivity() {
  const context = useContext(ActivityContext);
  if (!context) {
    throw new Error('useActivity must be used within an ActivityProvider');
  }
  return context;
}
