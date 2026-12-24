import { useState, useCallback, useRef } from 'react';

export interface HistoryAction {
  id: string;
  type: 'course' | 'topic' | 'media';
  action: 'create' | 'update' | 'delete' | 'move' | 'copy' | 'tag' | 'untag' | 'link' | 'unlink';
  timestamp: number;
  data: {
    before?: any;
    after?: any;
    entityId?: string;
    entityTitle?: string;
    parentId?: string;
    /** For media tag / link actions */
    tagValue?: string;
    topicId?: string;
  };
}

const MAX_HISTORY_SIZE = 20;

export function useHistory() {
  // Keep history + currentIndex in ONE state object so updates are atomic.
  // This prevents stale-closure bugs where currentIndex used to truncate history
  // could be from a previous render.
  const [state, setState] = useState<{ history: HistoryAction[]; currentIndex: number }>({
    history: [],
    currentIndex: -1,
  });
  const isUndoingOrRedoing = useRef(false);

  const addAction = useCallback((action: Omit<HistoryAction, 'id' | 'timestamp'>) => {
    // Don't record actions triggered by undo/redo
    if (isUndoingOrRedoing.current) return;

    const newAction: HistoryAction = {
      ...action,
      id: Math.random().toString(36).substring(2),
      timestamp: Date.now(),
    };

    setState(prev => {
      // Remove any actions after current index (when undoing then making new changes)
      const truncated = prev.history.slice(0, prev.currentIndex + 1);
      let nextHistory = [...truncated, newAction];
      let nextIndex = prev.currentIndex + 1;

      // Keep only last MAX_HISTORY_SIZE actions and shift index accordingly
      if (nextHistory.length > MAX_HISTORY_SIZE) {
        const overflow = nextHistory.length - MAX_HISTORY_SIZE;
        nextHistory = nextHistory.slice(overflow);
        nextIndex = Math.max(-1, nextIndex - overflow);
      }

      return { history: nextHistory, currentIndex: nextIndex };
    });
  }, []);

  const canUndo = state.currentIndex >= 0;
  const canRedo = state.currentIndex < state.history.length - 1;

  // Use state directly inside callbacks to avoid stale closures
  const getUndoAction = useCallback((): HistoryAction | null => {
    if (state.currentIndex < 0) return null;
    return state.history[state.currentIndex];
  }, [state.history, state.currentIndex]);

  const getRedo = useCallback((): HistoryAction | null => {
    if (state.currentIndex >= state.history.length - 1) return null;
    return state.history[state.currentIndex + 1];
  }, [state.history, state.currentIndex]);

  const moveBack = useCallback(() => {
    setState(prev => {
      if (prev.currentIndex < 0) return prev;
      return {
        ...prev,
        currentIndex: Math.max(-1, prev.currentIndex - 1),
      };
    });
  }, []);

  const moveForward = useCallback(() => {
    setState(prev => {
      if (prev.currentIndex >= prev.history.length - 1) return prev;
      return {
        ...prev,
        currentIndex: Math.min(prev.history.length - 1, prev.currentIndex + 1),
      };
    });
  }, []);

  const setUndoingState = useCallback((state: boolean) => {
    isUndoingOrRedoing.current = state;
  }, []);

  const clear = useCallback(() => {
    setState({ history: [], currentIndex: -1 });
  }, []);

  const getRecentActions = useCallback((count = 5): HistoryAction[] => {
    const start = Math.max(0, state.currentIndex - count + 1);
    return state.history.slice(start, state.currentIndex + 1).reverse();
  }, [state.history, state.currentIndex]);

  return {
    history: state.history,
    currentIndex: state.currentIndex,
    canUndo,
    canRedo,
    addAction,
    getUndoAction,
    getRedo,
    moveBack,
    moveForward,
    setUndoingState,
    clear,
    getRecentActions,
  };
}
