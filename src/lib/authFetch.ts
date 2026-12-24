import { getFirebaseIdToken } from '@/lib/firebase';

/**
 * Build Authorization headers using the signed-in user's Firebase ID token.
 * Required for raw `fetch()` calls (e.g. SSE streaming and multipart uploads).
 */
export async function getAuthFetchHeaders(): Promise<Record<string, string>> {
  const token = await getFirebaseIdToken();
  if (!token) {
    throw new Error('You must be signed in.');
  }
  return {
    Authorization: `Bearer ${token}`,
  };
}
