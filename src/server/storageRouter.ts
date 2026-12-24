import { Router } from 'express';
import crypto from 'node:crypto';
import express from 'express';
import { and, eq, like } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { media_blobs } from '../db/schema.ts';
import { requireAuth, optionalAuth, type AuthRequest } from '../middleware/auth.ts';
import { canWriteTable, sanitizeStoragePath } from './rbac.ts';
import { canActorSeeStoragePath, filterVisibleStoragePaths } from './visibility.ts';
import { capSignedUrlTtl } from './accessCode.ts';

const SIGNING_SECRET = crypto
  .createHash('sha256')
  .update(
    `${process.env['SQL_PASSWORD'] || ''}:${process.env['GEMINI_API_KEY'] || ''}:inkd-media-signing-v1`,
  )
  .digest();

const ALLOWED_BUCKETS = new Set(['media', 'assets', 'exports']);

export function signObjectToken(bucket: string, objectPath: string, expiresAtSec: number): string {
  return crypto
    .createHmac('sha256', SIGNING_SECRET)
    .update(`${bucket}:${objectPath}:${expiresAtSec}`)
    .digest('base64url');
}

export function verifyObjectToken(
  bucket: string,
  objectPath: string,
  token: string,
  expStr: string,
): boolean {
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp * 1000 < Date.now()) return false;
  const expected = signObjectToken(bucket, objectPath, exp);
  const a = Buffer.from(token);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function buildSignedObjectUrl(bucket: string, objectPath: string, expiresInSec = 60 * 60 * 8): string {
  const exp = Math.floor(Date.now() / 1000) + Math.min(Math.max(60, expiresInSec), 60 * 60 * 24 * 7);
  const token = signObjectToken(bucket, objectPath, exp);
  const encodedPath = objectPath
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
  return `/api/storage/${encodeURIComponent(bucket)}/object/${encodedPath}?token=${token}&exp=${exp}`;
}

export function buildCanonicalObjectUrl(bucket: string, objectPath: string): string {
  const encodedPath = objectPath
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
  return `/api/storage/${encodeURIComponent(bucket)}/object/${encodedPath}`;
}

export const storageRouter = Router();

// Bounded 48MB in-memory LRU blob cache so media thumbnails, slide backgrounds,
// and bulk ZIP downloads skip repeated PostgreSQL base64 decoding.
interface CachedBlob {
  buffer: Buffer;
  contentType: string;
  etag: string;
}
const MAX_BLOB_CACHE_BYTES = 48 * 1024 * 1024;
const MAX_SINGLE_CACHED_BLOB = 12 * 1024 * 1024;
const blobCache = new Map<string, CachedBlob>();
let blobCacheBytes = 0;

function blobCacheKey(bucket: string, path: string): string {
  return `${bucket}:${path}`;
}

function getCachedBlob(bucket: string, path: string): CachedBlob | null {
  const key = blobCacheKey(bucket, path);
  const hit = blobCache.get(key);
  if (!hit) return null;
  // Refresh LRU recency
  blobCache.delete(key);
  blobCache.set(key, hit);
  return hit;
}

function putCachedBlob(bucket: string, path: string, buffer: Buffer, contentType: string): CachedBlob {
  const etag = `"${crypto.createHash('sha1').update(buffer).digest('base64url').slice(0, 20)}"`;
  const entry: CachedBlob = { buffer, contentType, etag };
  if (buffer.length > MAX_SINGLE_CACHED_BLOB) return entry;
  const key = blobCacheKey(bucket, path);
  const existing = blobCache.get(key);
  if (existing) {
    blobCacheBytes -= existing.buffer.length;
    blobCache.delete(key);
  }
  while (blobCacheBytes + buffer.length > MAX_BLOB_CACHE_BYTES && blobCache.size > 0) {
    const oldestKey = blobCache.keys().next().value;
    if (!oldestKey) break;
    const oldest = blobCache.get(oldestKey);
    if (oldest) blobCacheBytes -= oldest.buffer.length;
    blobCache.delete(oldestKey);
  }
  blobCache.set(key, entry);
  blobCacheBytes += buffer.length;
  return entry;
}

function evictCachedBlob(bucket: string, path: string): void {
  const key = blobCacheKey(bucket, path);
  const existing = blobCache.get(key);
  if (existing) {
    blobCacheBytes -= existing.buffer.length;
    blobCache.delete(key);
  }
}

// Upload raw binary payload (up to 64MB per file)
const rawUploadMiddleware = express.raw({
  type: () => true,
  limit: '64mb',
});

storageRouter.post(
  '/storage/:bucket/upload/*objectPath',
  requireAuth,
  rawUploadMiddleware,
  async (req: AuthRequest, res) => {
    const bucket = String(req.params['bucket'] ?? '');
    if (!ALLOWED_BUCKETS.has(bucket)) {
      res.status(400).json({ error: { message: 'Invalid storage bucket' } });
      return;
    }
    const actor = req.actor!;
    if (!canWriteTable(actor, 'media_items', 'insert')) {
      res.status(403).json({ error: { message: 'Permission denied to upload media' } });
      return;
    }

    const rawPathParam = Array.isArray(req.params['objectPath'])
      ? req.params['objectPath'].join('/')
      : String(req.params['objectPath'] ?? '');
    const objectPath = sanitizeStoragePath(rawPathParam);
    if (!objectPath) {
      res.status(400).json({ error: { message: 'Invalid storage object path' } });
      return;
    }

    const upsert = req.headers['x-upsert'] === 'true' || req.query['upsert'] === 'true';
    const contentType =
      String(req.headers['x-content-type'] || req.headers['content-type'] || 'application/octet-stream')
        .split(';')[0]
        .trim();

    try {
      const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.from(req.body ?? '');
      const dataBase64 = buf.toString('base64');
      const nowIso = new Date().toISOString();

      if (!upsert) {
        const inserted = await db
          .insert(media_blobs)
          .values({
            bucket,
            path: objectPath,
            content_type: contentType,
            size_bytes: buf.length,
            data_base64: dataBase64,
            owner_uid: actor.uid,
            updated_at: nowIso,
          })
          .onConflictDoNothing({ target: [media_blobs.bucket, media_blobs.path] })
          .returning({ path: media_blobs.path });
        if (inserted.length === 0) {
          res.status(409).json({ error: { message: 'The resource already exists', statusCode: 409 } });
          return;
        }
      } else {
        await db
          .insert(media_blobs)
          .values({
            bucket,
            path: objectPath,
            content_type: contentType,
            size_bytes: buf.length,
            data_base64: dataBase64,
            owner_uid: actor.uid,
            updated_at: nowIso,
          })
          .onConflictDoUpdate({
            target: [media_blobs.bucket, media_blobs.path],
            set: {
              content_type: contentType,
              size_bytes: buf.length,
              data_base64: dataBase64,
              owner_uid: actor.uid,
              updated_at: nowIso,
            },
          });
      }

      // Warm RAM cache immediately so the client's first thumbnail/background paint is instant
      putCachedBlob(bucket, objectPath, buf, contentType);

      const signedTtl = capSignedUrlTtl(
        60 * 60 * 8,
        actor.isSuperAdmin ? null : actor.accessExpiresAt,
      );

      res.json({
        data: {
          path: objectPath,
          fullPath: `${bucket}/${objectPath}`,
          publicUrl: buildCanonicalObjectUrl(bucket, objectPath),
          signedUrl: signedTtl > 0 ? buildSignedObjectUrl(bucket, objectPath, signedTtl) : null,
        },
        error: null,
      });
    } catch (err: any) {
      console.error('[storage] upload failed:', err);
      res.status(500).json({ error: { message: err?.message || 'Upload failed' } });
    }
  },
);

// Mint a single signed URL (enforces hierarchical can_see_media / tenant visibility)
storageRouter.post('/storage/:bucket/sign', requireAuth, async (req: AuthRequest, res) => {
  const bucket = String(req.params['bucket'] ?? '');
  if (!ALLOWED_BUCKETS.has(bucket)) {
    res.status(400).json({ data: null, error: { message: 'Invalid storage bucket' } });
    return;
  }
  const objectPath = sanitizeStoragePath(String(req.body?.path ?? ''));
  if (!objectPath) {
    res.status(400).json({ data: null, error: { message: 'Invalid storage path' } });
    return;
  }
  const allowed = await canActorSeeStoragePath(req.actor!, bucket, objectPath);
  if (!allowed) {
    res.status(403).json({ data: null, error: { message: 'Permission denied to access this media file' } });
    return;
  }
  const requestedTtl = Number(req.body?.expiresIn ?? 60 * 60 * 8);
  const expiresIn = capSignedUrlTtl(
    requestedTtl,
    req.actor!.isSuperAdmin ? null : req.actor!.accessExpiresAt,
  );
  if (expiresIn <= 0) {
    res.status(403).json({ data: null, error: { message: 'Access period has expired' } });
    return;
  }
  res.json({
    data: { signedUrl: buildSignedObjectUrl(bucket, objectPath, expiresIn) },
    error: null,
  });
});

// Mint multiple signed URLs in batch (silently omits unauthorized paths just like Supabase Storage)
storageRouter.post('/storage/:bucket/sign-batch', requireAuth, async (req: AuthRequest, res) => {
  const bucket = String(req.params['bucket'] ?? '');
  if (!ALLOWED_BUCKETS.has(bucket)) {
    res.status(400).json({ data: null, error: { message: 'Invalid storage bucket' } });
    return;
  }
  const paths = Array.isArray(req.body?.paths) ? (req.body.paths as string[]) : [];
  const requestedTtl = Number(req.body?.expiresIn ?? 60 * 60 * 8);
  const expiresIn = capSignedUrlTtl(
    requestedTtl,
    req.actor!.isSuperAdmin ? null : req.actor!.accessExpiresAt,
  );
  if (expiresIn <= 0) {
    res.status(403).json({ data: null, error: { message: 'Access period has expired' } });
    return;
  }
  const cleanedEntries: Array<{ raw: string; clean: string }> = [];
  for (const p of paths) {
    const clean = sanitizeStoragePath(String(p ?? ''));
    if (clean) cleanedEntries.push({ raw: p, clean });
  }
  const visibleSet = await filterVisibleStoragePaths(
    req.actor!,
    bucket,
    cleanedEntries.map((e) => e.clean),
  );
  const out = cleanedEntries.map((entry) =>
    visibleSet.has(entry.clean)
      ? {
          path: entry.raw,
          signedUrl: buildSignedObjectUrl(bucket, entry.clean, expiresIn),
          error: null,
        }
      : {
          path: entry.raw,
          signedUrl: null,
          error: 'Permission denied',
        },
  );
  res.json({ data: out, error: null });
});

// List objects under a prefix
storageRouter.post('/storage/:bucket/list', requireAuth, async (req: AuthRequest, res) => {
  const bucket = String(req.params['bucket'] ?? '');
  if (!ALLOWED_BUCKETS.has(bucket)) {
    res.status(400).json({ data: null, error: { message: 'Invalid storage bucket' } });
    return;
  }
  const rawPrefix = String(req.body?.prefix ?? '').replace(/^\/+|\/+$/g, '');
  const prefix = rawPrefix ? sanitizeStoragePath(rawPrefix) : '';
  if (rawPrefix && !prefix) {
    res.status(400).json({ data: null, error: { message: 'Invalid prefix' } });
    return;
  }
  const limit = Math.min(Math.max(1, Number(req.body?.limit ?? 100)), 1000);
  const offset = Math.max(0, Number(req.body?.offset ?? 0));

  try {
    const rows = prefix
      ? await db
          .select({
            path: media_blobs.path,
            size_bytes: media_blobs.size_bytes,
            content_type: media_blobs.content_type,
            created_at: media_blobs.created_at,
            updated_at: media_blobs.updated_at,
          })
          .from(media_blobs)
          .where(and(eq(media_blobs.bucket, bucket), like(media_blobs.path, `${prefix}/%`)))
      : await db
          .select({
            path: media_blobs.path,
            size_bytes: media_blobs.size_bytes,
            content_type: media_blobs.content_type,
            created_at: media_blobs.created_at,
            updated_at: media_blobs.updated_at,
          })
          .from(media_blobs)
          .where(eq(media_blobs.bucket, bucket));

    const slice = rows.slice(offset, offset + limit).map((r) => ({
      name: prefix ? r.path.slice(prefix.length + 1) : r.path,
      id: r.path,
      created_at: r.created_at,
      updated_at: r.updated_at,
      metadata: { size: r.size_bytes, mimetype: r.content_type },
    }));

    res.json({ data: slice, error: null });
  } catch (err: any) {
    res.status(500).json({ data: null, error: { message: err?.message || 'List failed' } });
  }
});

// Remove objects
storageRouter.post('/storage/:bucket/remove', requireAuth, async (req: AuthRequest, res) => {
  const bucket = String(req.params['bucket'] ?? '');
  if (!ALLOWED_BUCKETS.has(bucket)) {
    res.status(400).json({ data: null, error: { message: 'Invalid storage bucket' } });
    return;
  }
  const actor = req.actor!;
  if (!canWriteTable(actor, 'media_items', 'delete')) {
    res.status(403).json({ data: null, error: { message: 'Permission denied to delete media' } });
    return;
  }
  const paths = Array.isArray(req.body?.paths) ? (req.body.paths as string[]) : [];
  const removed: Array<{ name: string }> = [];
  for (const raw of paths) {
    const clean = sanitizeStoragePath(String(raw ?? ''));
    if (!clean) continue;
    await db
      .delete(media_blobs)
      .where(and(eq(media_blobs.bucket, bucket), eq(media_blobs.path, clean)));
    evictCachedBlob(bucket, clean);
    removed.push({ name: clean });
  }
  res.json({ data: removed, error: null });
});

// Stream / download object via signed URL OR Bearer auth (supports HTTP Range for video/audio)
storageRouter.get(
  '/storage/:bucket/object/*objectPath',
  optionalAuth,
  async (req: AuthRequest, res) => {
    const bucket = String(req.params['bucket'] ?? '');
    if (!ALLOWED_BUCKETS.has(bucket)) {
      res.status(400).json({ error: 'Invalid bucket' });
      return;
    }
    const rawPathParam = Array.isArray(req.params['objectPath'])
      ? req.params['objectPath'].join('/')
      : String(req.params['objectPath'] ?? '');
    const objectPath = sanitizeStoragePath(rawPathParam);
    if (!objectPath) {
      res.status(400).json({ error: 'Invalid path' });
      return;
    }

    const token = typeof req.query['token'] === 'string' ? req.query['token'] : '';
    const exp = typeof req.query['exp'] === 'string' ? req.query['exp'] : '';
    const hasValidSignedToken = token && exp ? verifyObjectToken(bucket, objectPath, token, exp) : false;

    if (!hasValidSignedToken) {
      if (!req.actor) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
      }
      const canSee = await canActorSeeStoragePath(req.actor, bucket, objectPath);
      if (!canSee) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
    }

    try {
      let cached = getCachedBlob(bucket, objectPath);
      if (!cached) {
        const rows = await db
          .select()
          .from(media_blobs)
          .where(and(eq(media_blobs.bucket, bucket), eq(media_blobs.path, objectPath)))
          .limit(1);

        if (rows.length === 0) {
          res.status(404).json({ error: 'Object not found' });
          return;
        }

        const blob = rows[0];
        const decoded = Buffer.from(blob.data_base64, 'base64');
        cached = putCachedBlob(bucket, objectPath, decoded, blob.content_type || 'application/octet-stream');
      }

      const { buffer, contentType, etag } = cached;
      const total = buffer.length;
      const rangeHeader = req.headers.range;

      res.setHeader('Content-Type', contentType);
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('ETag', etag);
      res.setHeader('Cache-Control', 'private, max-age=86400');
      // Prevent active XSS if someone uploads an SVG or HTML file and navigates directly
      if (contentType.includes('html') || contentType.includes('svg')) {
        res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
      }

      if (!rangeHeader && req.headers['if-none-match'] === etag) {
        res.status(304).end();
        return;
      }

      if (rangeHeader && rangeHeader.startsWith('bytes=')) {
        const [startStr, endStr] = rangeHeader.replace('bytes=', '').split('-');
        const start = startStr ? parseInt(startStr, 10) : 0;
        const end = endStr ? Math.min(parseInt(endStr, 10), total - 1) : total - 1;
        if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= total) {
          res.status(416).setHeader('Content-Range', `bytes */${total}`).end();
          return;
        }
        const chunk = buffer.subarray(start, end + 1);
        res.status(206);
        res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
        res.setHeader('Content-Length', String(chunk.length));
        res.end(chunk);
        return;
      }

      res.setHeader('Content-Length', String(total));
      res.end(buffer);
    } catch (err) {
      console.error('[storage] read failed:', err);
      res.status(500).json({ error: 'Failed to read object' });
    }
  },
);
