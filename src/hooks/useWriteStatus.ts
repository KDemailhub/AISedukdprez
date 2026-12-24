import { useSyncExternalStore } from 'react';
import { getWriteStatus, subscribeWriteStatus } from '@/lib/db/write';

/** Live view of confirmed writes and unacknowledged rejections. */
export function useWriteStatus() {
  return useSyncExternalStore(subscribeWriteStatus, getWriteStatus, getWriteStatus);
}
