import { Router, type Response } from 'express';
import { resolveTokenToActor } from '../middleware/auth.ts';

interface SseClient {
  id: string;
  uid: string;
  isSuperAdmin: boolean;
  tenantSlugs: Set<string>;
  res: Response;
}

const clients = new Map<string, SseClient>();
let seq = 0;

/**
 * Broadcast a lightweight invalidation event to connected devices.
 * No sensitive payloads are pushed — only table name + event type so clients
 * re-query through full server-side RBAC & visibility checks.
 */
export function broadcastTableChange(
  table: string,
  eventType: 'INSERT' | 'UPDATE' | 'DELETE' | '*',
  tenantSlug?: string | null,
): void {
  if (clients.size === 0) return;
  const frame = `data: ${JSON.stringify({
    table,
    eventType,
    ts: Date.now(),
  })}\n\n`;

  for (const [id, client] of clients.entries()) {
    try {
      // Only send to super-admins, matching tenant members, or global/shared changes
      if (
        !tenantSlug ||
        client.isSuperAdmin ||
        client.tenantSlugs.has(tenantSlug) ||
        table === 'user_resource_access' ||
        table === 'course_tenants' ||
        table === 'topic_tenants' ||
        table === 'media_tenants' ||
        table === 'album_tenants'
      ) {
        client.res.write(frame);
      }
    } catch {
      clients.delete(id);
    }
  }
}

export const realtimeRouter = Router();

realtimeRouter.get('/realtime/events', async (req, res) => {
  const authHeader = req.headers.authorization;
  const rawToken =
    (authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '') ||
    (typeof req.query['token'] === 'string' ? req.query['token'].trim() : '');

  if (!rawToken) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const resolved = await resolveTokenToActor(rawToken);
  if (!resolved.ok || !resolved.actor) {
    res.status(resolved.status || 401).json({ error: resolved.error || 'Unauthorized' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const clientId = `sse-${++seq}-${Date.now()}`;
  clients.set(clientId, {
    id: clientId,
    uid: resolved.actor.uid,
    isSuperAdmin: resolved.actor.isSuperAdmin,
    tenantSlugs: new Set(resolved.actor.tenantSlugs),
    res,
  });

  res.write(`data: ${JSON.stringify({ type: 'connected', ts: Date.now() })}\n\n`);

  const heartbeat = setInterval(() => {
    try {
      res.write(`: heartbeat ${Date.now()}\n\n`);
    } catch {
      clearInterval(heartbeat);
      clients.delete(clientId);
    }
  }, 25000);

  req.on('close', () => {
    clearInterval(heartbeat);
    clients.delete(clientId);
  });
});
