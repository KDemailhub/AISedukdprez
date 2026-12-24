import { Router } from 'express';
import crypto from 'node:crypto';
import multer from 'multer';
import mammoth from 'mammoth';
import { z } from 'zod';
import { and, desc, eq, gte, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import { db, pool } from '../db/index.ts';
import {
  access_requests,
  album_media,
  albums,
  course_kb_links,
  courses,
  email_outbox,
  email_templates,
  knowledge_resources,
  media_blobs,
  media_items,
  media_tags,
  profiles,
  sentence_media_links,
  tenants,
  topic_media,
  topics,
  user_resource_access,
  user_roles,
  user_tenants,
} from '../db/schema.ts';
import { requireAuth, type AuthRequest } from '../middleware/auth.ts';
import {
  checkAndIncrementAiUsage,
  checkAndIncrementRateLimit,
  ensureTenantMembership,
  hasAnyRoleForActor,
  invalidateActorCache,
  logAudit,
} from './bootstrap.ts';
import {
  extractPdfTextWithGemini,
  generateEducationalDiagramDataUrl,
  generateGeminiJson,
  generateGeminiText,
  streamGeminiText,
} from './gemini.ts';
import { buildSignedObjectUrl } from './storageRouter.ts';
import { adminAuth } from '../lib/firebase-admin.ts';
import { broadcastTableChange } from './realtimeRouter.ts';
import {
  generateAccessCode,
  hashAccessCode,
  isAccessExpired,
  isDisposableEmail,
  mintAccessSessionToken,
  validateAntiSpamSubmission,
  verifyAccessCode,
  verifyDestructiveConfirmation,
  verifyEmailDomainMx,
} from './accessCode.ts';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 }, // 25MB
});

const ASSIGNABLE_ROLES = ['editor', 'media', 'uploader', 'presenter', 'podcast'];

const RESOURCE_CFG = {
  course: { table: 'courses', junction: 'course_tenants', fkCol: 'course_id', titleCol: 'title' },
  topic: { table: 'topics', junction: 'topic_tenants', fkCol: 'topic_id', titleCol: 'title' },
  album: { table: 'albums', junction: 'album_tenants', fkCol: 'album_id', titleCol: 'name' },
  media: { table: 'media_items', junction: 'media_tenants', fkCol: 'media_id', titleCol: 'display_name' },
} as const;

function sha256Hex(input: string): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

function cleanDocumentText(text: string): string {
  return text
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/[ \t]*\n[ \t]*/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function stripPageChrome(text: string): string {
  return text
    .replace(/Page\s+\d+\s*\|[^\n]*/gi, '')
    .replace(/\[\s*(?:Long\s+)?Pause\s*\]/gi, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function renderTemplate(tpl: string, data: Record<string, unknown>): string {
  return tpl.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_m, key: string) => {
    const v = key.split('.').reduce<any>((acc, k) => (acc == null ? acc : acc[k]), data);
    return v == null ? '' : String(v);
  });
}

function isSafeExternalUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export const functionsRouter = Router();

// ---------------------------------------------------------------------------
// 1. Healthcheck (public)
// ---------------------------------------------------------------------------
functionsRouter.all('/functions/healthcheck', (_req, res) => {
  res.json({ ok: true, service: 'inkd-google-cloud', timestamp: new Date().toISOString() });
});

// ---------------------------------------------------------------------------
// 1b. Two-Step Email + Access Code Sign-In & Master Code Verification
// ---------------------------------------------------------------------------
const AccessCodeLoginSchema = z.object({
  email: z.string().trim().email().max(255).transform((s) => s.toLowerCase()),
  accessCode: z.string().trim().min(4).max(128),
});

functionsRouter.post('/auth/access-code-login', async (req, res) => {
  const parsed = AccessCodeLoginSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Please enter a valid email and access code.' });
    return;
  }

  const { email, accessCode } = parsed.data;
  const ip = (req.headers['x-forwarded-for'] as string | undefined)?.split(',')[0]?.trim() ?? req.ip ?? 'unknown';

  try {
    // Rate limit brute-force attempts per IP and per email (5 attempts / minute)
    const [ipOk, emailOk] = await Promise.all([
      checkAndIncrementRateLimit(`ip:${ip}`, 'access_code_login', 10),
      checkAndIncrementRateLimit(`email:${email}`, 'access_code_login', 5),
    ]);
    if (!ipOk || !emailOk) {
      res.status(429).json({ error: 'Too many sign-in attempts. Please wait a minute and try again.' });
      return;
    }

    const profRows = await db
      .select()
      .from(profiles)
      .where(eq(profiles.email, email))
      .limit(1);
    const prof = profRows[0];

    if (!prof || !verifyAccessCode(accessCode, prof.access_code_hash, prof.access_code_salt)) {
      // Generic message prevents account enumeration
      res.status(401).json({ error: 'Invalid email or access code.' });
      return;
    }

    const roleRows = await db
      .select({ role: user_roles.role })
      .from(user_roles)
      .where(eq(user_roles.user_id, prof.user_id));
    const isSA = roleRows.some((r) => r.role === 'super_admin');

    if (!isSA && isAccessExpired(prof.access_expires_at)) {
      res.status(403).json({
        error: 'Your access period has expired. Please contact your administrator to renew access.',
        code: 'ACCESS_EXPIRED',
      });
      return;
    }

    if (!isSA && roleRows.length === 0) {
      res.status(403).json({
        error: 'Your account is pending role assignment by an administrator.',
        code: 'NO_ROLES',
      });
      return;
    }

    const { token, expiresAt } = mintAccessSessionToken(
      {
        uid: prof.user_id,
        email,
        ver: prof.access_version ?? 1,
      },
      60 * 60 * 24 * 7,
      isSA ? null : prof.access_expires_at,
    );

    await db
      .update(profiles)
      .set({ updated_at: new Date().toISOString() })
      .where(eq(profiles.user_id, prof.user_id));

    await logAudit(
      { uid: prof.user_id, email },
      'auth.access_code_login',
      'user',
      prof.user_id,
      { ip },
    );

    res.json({
      access_token: token,
      expires_at: expiresAt,
      user: {
        id: prof.user_id,
        email,
        display_name: prof.display_name,
      },
    });
  } catch (err: any) {
    console.error('[access-code-login] error:', err);
    res.status(500).json({ error: 'Sign-in failed. Please try again.' });
  }
});

functionsRouter.post('/auth/verify-master-code', requireAuth, async (req: AuthRequest, res) => {
  const actor = req.actor!;
  const rawCode = String(req.body?.accessCode ?? '').trim();
  const mode = req.body?.mode === 'destructive' ? 'destructive' : 'master_unlock';

  try {
    const okRl = await checkAndIncrementRateLimit(`master:${actor.uid}`, 'verify_master_code', 10);
    if (!okRl) {
      res.status(429).json({ error: 'Too many attempts. Please wait a minute.' });
      return;
    }

    const profRows = await db
      .select({
        access_code_hash: profiles.access_code_hash,
        access_code_salt: profiles.access_code_salt,
      })
      .from(profiles)
      .where(eq(profiles.user_id, actor.uid))
      .limit(1);
    const prof = profRows[0];

    if (mode === 'destructive') {
      const check = verifyDestructiveConfirmation(rawCode, prof?.access_code_hash, prof?.access_code_salt);
      if (!check.ok) {
        res.status(401).json({ error: check.error || 'Confirmation failed.' });
        return;
      }
      res.json({ ok: true, codeRequired: check.codeRequired, verified: true });
      return;
    }

    if (!prof?.access_code_hash) {
      res.json({ ok: true, codeRequired: false });
      return;
    }

    if (!verifyAccessCode(rawCode, prof.access_code_hash, prof.access_code_salt)) {
      res.status(401).json({ error: 'Incorrect Master Access Code.' });
      return;
    }

    res.json({ ok: true, codeRequired: true, verified: true });
  } catch (err: any) {
    console.error('[verify-master-code] error:', err);
    res.status(500).json({ error: 'Verification failed' });
  }
});

functionsRouter.get('/auth/me', requireAuth, (req: AuthRequest, res) => {
  const actor = req.actor!;
  res.json({
    uid: actor.uid,
    email: actor.email,
    isSuperAdmin: actor.isSuperAdmin,
    hasAccessCode: actor.hasAccessCode,
    accessExpiresAt: actor.accessExpiresAt,
  });
});

// ---------------------------------------------------------------------------
// 1c. Hybrid Option B Access Request (Zero-SMTP: Google Verified OR MX+Anti-Spam Form)
// ---------------------------------------------------------------------------
const HybridAccessRequestSchema = z.object({
  first_name: z.string().trim().min(1).max(80),
  last_name: z.string().trim().min(1).max(80),
  designation: z.string().trim().min(1).max(120),
  address: z.string().trim().min(1).max(500),
  pin_code: z.string().trim().min(3).max(20),
  mobile: z.string().trim().min(6).max(20),
  email: z.string().trim().email().max(255).transform((s) => s.toLowerCase()),
  website_honeypot: z.string().optional(),
  form_loaded_at: z.number().optional(),
  google_id_token: z.string().optional(),
});

functionsRouter.post('/functions/access-request-submit', async (req, res) => {
  const parsed = HybridAccessRequestSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Please complete all required fields with a valid email address.' });
    return;
  }

  const form = parsed.data;
  const ip = (req.headers['x-forwarded-for'] as string | undefined)?.split(',')[0]?.trim() ?? req.ip ?? 'unknown';

  // Anti-spam layer 1: honeypot + minimum fill time
  const spamCheck = validateAntiSpamSubmission({
    honeypot: form.website_honeypot,
    formLoadedAt: form.form_loaded_at,
  });
  if (!spamCheck.ok) {
    res.status(400).json({ error: 'Submission rejected by spam protection. Please wait a moment and try again.' });
    return;
  }

  try {
    // Anti-spam layer 2: IP + email rate limits
    const ipOk = await checkAndIncrementRateLimit(`req-ip:${ip}`, 'access_request_submit', 8);
    if (!ipOk) {
      res.status(429).json({ error: 'Too many requests from this network. Please try again shortly.' });
      return;
    }

    let finalEmail = form.email;
    let verificationMethod: 'google_verified' | 'email_form' = 'email_form';
    let googleUid: string | null = null;
    let mxVerified = false;
    let verifiedAt: string | null = null;

    if (form.google_id_token) {
      try {
        const decoded = await adminAuth.verifyIdToken(form.google_id_token);
        if (!decoded.email) {
          res.status(400).json({ error: 'Google account did not provide an email address.' });
          return;
        }
        finalEmail = decoded.email.trim().toLowerCase();
        verificationMethod = 'google_verified';
        googleUid = decoded.uid;
        mxVerified = true;
        verifiedAt = new Date().toISOString();
      } catch {
        res.status(401).json({ error: 'Google verification expired. Please click Verify with Google again.' });
        return;
      }
    } else {
      // Anti-spam layer 3: disposable email blocklist
      if (isDisposableEmail(finalEmail)) {
        res.status(400).json({
          error: 'Disposable or temporary email addresses are not permitted. Please use your clinic, Google, or Outlook email.',
        });
        return;
      }
      // Anti-spam layer 4: real DNS MX check
      mxVerified = await verifyEmailDomainMx(finalEmail);
      if (!mxVerified) {
        res.status(400).json({
          error: 'This email domain could not be verified as an active mail provider. Please double-check your email or verify with Google.',
        });
        return;
      }
    }

    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const recentCount = await db
      .select({ c: sql<number>`count(*)::int` })
      .from(access_requests)
      .where(and(eq(access_requests.email, finalEmail), gte(access_requests.created_at, oneHourAgo)));
    if ((recentCount[0]?.c ?? 0) >= 3) {
      res.status(429).json({ error: 'A request for this email was already submitted recently.' });
      return;
    }

    const existingProf = await db
      .select({ user_id: profiles.user_id })
      .from(profiles)
      .where(eq(profiles.email, finalEmail))
      .limit(1);
    if (existingProf.length > 0) {
      const existingRoles = await db
        .select({ role: user_roles.role })
        .from(user_roles)
        .where(eq(user_roles.user_id, existingProf[0].user_id));
      if (existingRoles.length > 0) {
        res.status(409).json({ error: 'An active account already exists for this email. Please sign in instead.' });
        return;
      }
    }

    const inserted = await db
      .insert(access_requests)
      .values({
        first_name: form.first_name,
        last_name: form.last_name,
        designation: form.designation,
        address: form.address,
        pin_code: form.pin_code,
        mobile: form.mobile,
        email: finalEmail,
        status: 'pending_review',
        verification_method: verificationMethod,
        google_uid: googleUid,
        mx_verified: mxVerified,
        verified_at: verifiedAt,
        requester_ip: ip,
      })
      .returning({ id: access_requests.id });

    broadcastTableChange('access_requests', 'INSERT');

    res.json({
      ok: true,
      request_id: inserted[0].id,
      verification_method: verificationMethod,
    });
  } catch (err: any) {
    console.error('[access-request-submit] error:', err);
    res.status(500).json({ error: 'Could not submit access request. Please try again.' });
  }
});

// ---------------------------------------------------------------------------
// 2. Access Request OTP & Verify (public)
// ---------------------------------------------------------------------------
const AccessRequestBodySchema = z.object({
  first_name: z.string().trim().min(1).max(80),
  last_name: z.string().trim().min(1).max(80),
  designation: z.string().trim().min(1).max(120),
  address: z.string().trim().min(1).max(500),
  pin_code: z.string().trim().min(3).max(20),
  mobile: z.string().trim().min(6).max(20),
  email: z.string().trim().email().max(255).transform((s) => s.toLowerCase()),
});

functionsRouter.post('/functions/access-request-otp', async (req, res) => {
  const parsed = AccessRequestBodySchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Please complete all required fields with a valid email.' });
    return;
  }
  const form = parsed.data;

  try {
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const recentCount = await db
      .select({ c: sql<number>`count(*)::int` })
      .from(access_requests)
      .where(and(eq(access_requests.email, form.email), gte(access_requests.created_at, oneHourAgo)));
    if ((recentCount[0]?.c ?? 0) >= 5) {
      res.status(429).json({ error: 'Too many requests. Please try again later.' });
      return;
    }

    const existingProf = await db
      .select({ user_id: profiles.user_id })
      .from(profiles)
      .where(eq(profiles.email, form.email))
      .limit(1);
    if (existingProf.length > 0) {
      res.status(409).json({ error: 'An account already exists for this email. Please sign in instead.' });
      return;
    }

    const otp = String(crypto.randomInt(100000, 999999));
    const otpHash = sha256Hex(otp);
    const expires = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    const ip = (req.headers['x-forwarded-for'] as string | undefined)?.split(',')[0]?.trim() ?? req.ip ?? null;

    const inserted = await db
      .insert(access_requests)
      .values({
        ...form,
        otp_hash: otpHash,
        otp_expires_at: expires,
        status: 'pending_otp',
        requester_ip: ip,
      })
      .returning({ id: access_requests.id });

    const row = inserted[0];

    // Record outbox entry for admin visibility / email delivery
    await db.insert(email_outbox).values({
      template_key: 'access-otp',
      to_email: form.email,
      subject: 'Your inKD verification code',
      body_html: `<p>Hi ${form.first_name}, your verification code expires in 10 minutes.</p>`,
      payload: { firstName: form.first_name, requestId: row.id, expiresIn: '10 minutes' },
      status: process.env['SMTP_HOST'] ? 'queued' : 'logged',
      attempts: 1,
    });

    res.json({ request_id: row.id, expires_at: expires });
  } catch (err: any) {
    console.error('[access-request-otp] failed:', err);
    res.status(500).json({ error: 'Could not record request' });
  }
});

const AccessVerifyBodySchema = z.object({
  request_id: z.string().uuid(),
  otp: z.string().trim().regex(/^\d{6}$/),
});

functionsRouter.post('/functions/access-request-verify', async (req, res) => {
  const parsed = AccessVerifyBodySchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid input' });
    return;
  }

  try {
    const rows = await db
      .select()
      .from(access_requests)
      .where(eq(access_requests.id, parsed.data.request_id))
      .limit(1);
    const row = rows[0];
    if (!row) {
      res.status(404).json({ error: 'Request not found' });
      return;
    }
    if (row.status !== 'pending_otp') {
      res.status(409).json({ error: 'This request is no longer awaiting verification' });
      return;
    }
    if (row.otp_attempts >= 6) {
      await db.update(access_requests).set({ status: 'expired' }).where(eq(access_requests.id, row.id));
      res.status(429).json({ error: 'Too many attempts. Please start over.' });
      return;
    }
    if (!row.otp_expires_at || new Date(row.otp_expires_at).getTime() < Date.now()) {
      await db.update(access_requests).set({ status: 'expired' }).where(eq(access_requests.id, row.id));
      res.status(410).json({ error: 'This code has expired. Please request a new one.' });
      return;
    }

    if (sha256Hex(parsed.data.otp) !== row.otp_hash) {
      await db
        .update(access_requests)
        .set({ otp_attempts: row.otp_attempts + 1 })
        .where(eq(access_requests.id, row.id));
      res.status(401).json({ error: 'Incorrect code' });
      return;
    }

    await db
      .update(access_requests)
      .set({
        status: 'pending_review',
        verified_at: new Date().toISOString(),
        otp_hash: null,
        otp_expires_at: null,
        updated_at: new Date().toISOString(),
      })
      .where(eq(access_requests.id, row.id));

    res.json({ ok: true });
  } catch (err: any) {
    console.error('[access-request-verify] failed:', err);
    res.status(500).json({ error: 'Verification failed' });
  }
});

// ---------------------------------------------------------------------------
// 3. AI: generate-course (Gemini Interactions API)
// ---------------------------------------------------------------------------
functionsRouter.post('/functions/generate-course', requireAuth, async (req: AuthRequest, res) => {
  const actor = req.actor!;
  if (!(await hasAnyRoleForActor(actor, ['editor']))) {
    res.status(403).json({ error: 'Editor role required' });
    return;
  }
  const rl = await checkAndIncrementRateLimit(actor.uid, 'ai_generate_course', 20);
  if (!rl) {
    res.status(429).json({ error: 'Rate limit exceeded. Please try again in a moment.' });
    return;
  }
  const usage = await checkAndIncrementAiUsage(actor);
  if (!usage.allowed) {
    res.status(402).json({ error: 'Monthly AI credit limit reached.' });
    return;
  }

  try {
    const mode: 'single' | 'outline' | 'module' = req.body?.mode || 'single';
    const text: string = req.body?.text || '';
    const fileName: string = req.body?.fileName || 'Uploaded Document';
    if (!text || typeof text !== 'string' || text.length < 50) {
      res.status(400).json({ error: 'Document text is too short' });
      return;
    }

    const MAX_TEXT_LENGTH = 60000;
    const truncated =
      text.length > MAX_TEXT_LENGTH
        ? text.substring(0, MAX_TEXT_LENGTH) + '\n[Content truncated for processing...]'
        : text;

    let systemInstruction: string;
    let userPrompt: string;

    if (mode === 'outline') {
      systemInstruction = `You are analysing a teaching document's outline.
Return ONLY valid JSON in this shape:
{ "courseName": "string (derive from content, not filename)", "modules": [ { "name": "string", "order": 1 } ] }
- Preserve the original module order and titles.
- If there is no clear module structure, return a single module named after the subject.`;
      userPrompt = `Document: ${fileName}\n\nOutline:\n${truncated}`;
    } else if (mode === 'module') {
      const moduleName: string = req.body?.moduleName || 'Module';
      systemInstruction = `You are converting one module of a teaching document into structured sub-topics for a course platform.
For each sub-topic, produce:
- "name": short title (max 80 chars)
- "content": the FULL teaching content as clean Markdown preserving paragraphs, lists, headings, and clinical callouts (> **CLINICAL PEARL:** ...).
- "summaryBullets": 2-5 short bullet points (max 200 chars each)
- "tags": 2-5 short categorisation tags
Return ONLY valid JSON:
{ "topics": [ { "name": "string", "content": "string", "summaryBullets": ["string"], "tags": ["string"] } ] }`;
      userPrompt = `Module: ${moduleName}\nSource document: ${fileName}\n\nModule content:\n${truncated}`;
    } else {
      systemInstruction = `Convert a PDF/Word teaching document into a structured course.
Return ONLY valid JSON:
{ "courseName": "string", "topics": [ { "name": "string", "summaryBullets": ["string"], "tags": ["string"] } ] }`;
      userPrompt = `Document: ${fileName}\n\nContent:\n${truncated}`;
    }

    const parsed = await generateGeminiJson<any>({
      systemInstruction,
      input: userPrompt,
      temperature: 0.2,
    });

    if (mode === 'outline') {
      if (!parsed.courseName || !Array.isArray(parsed.modules) || parsed.modules.length === 0) {
        res.status(500).json({ error: 'Invalid outline structure from AI' });
        return;
      }
      res.json({ success: true, courseName: parsed.courseName, modules: parsed.modules });
      return;
    }
    if (mode === 'module') {
      if (!Array.isArray(parsed.topics) || parsed.topics.length === 0) {
        res.status(500).json({ error: 'Invalid module structure from AI' });
        return;
      }
      res.json({ success: true, topics: parsed.topics });
      return;
    }
    res.json({ success: true, course: parsed });
  } catch (err: any) {
    console.error('[generate-course] error:', err);
    res.status(500).json({ error: err?.message || 'Failed to generate course' });
  }
});

// ---------------------------------------------------------------------------
// 4. AI: generate-topic-content (Gemini Interactions API)
// ---------------------------------------------------------------------------
functionsRouter.post('/functions/generate-topic-content', requireAuth, async (req: AuthRequest, res) => {
  const actor = req.actor!;
  if (!(await hasAnyRoleForActor(actor, ['editor']))) {
    res.status(403).json({ error: 'Editor role required' });
    return;
  }
  const rl = await checkAndIncrementRateLimit(actor.uid, 'ai_topic_content', 20);
  if (!rl) {
    res.status(429).json({ error: 'Rate limit exceeded. Please try again in a moment.' });
    return;
  }
  const usage = await checkAndIncrementAiUsage(actor);
  if (!usage.allowed) {
    res.status(402).json({ error: 'Monthly AI credit limit reached.' });
    return;
  }

  try {
    const { topicTitle, courseTitle, existingContent } = req.body ?? {};
    if (!topicTitle || typeof topicTitle !== 'string') {
      res.status(400).json({ error: 'Topic title is required' });
      return;
    }

    const systemInstruction = `You are a helpful course content creator specializing in clinical and educational materials.
Generate clear, structured educational content using clean semantic HTML: <p>, <h3>, <h4>, <ul>, <li>, <ol>, <strong>, <em>.
Do not include the topic title as a top heading or wrap the HTML in markdown code fences.`;

    const input = existingContent
      ? `Expand and improve this existing content for the topic "${topicTitle}"${courseTitle ? ` in the course "${courseTitle}"` : ''}:\n\nExisting content:\n${existingContent}`
      : `Write educational content for a topic titled "${topicTitle}"${courseTitle ? ` in the course "${courseTitle}"` : ''}.\nInclude an introduction, key concepts as bullet points, practical examples, and main takeaways.`;

    const content = (await generateGeminiText({ systemInstruction, input, temperature: 0.7 }))
      .replace(/^```html\s*|\s*```$/gi, '')
      .trim();

    if (!content) {
      res.status(500).json({ error: 'No content generated' });
      return;
    }
    res.json({ success: true, content });
  } catch (err: any) {
    console.error('[generate-topic-content] error:', err);
    res.status(500).json({ error: err?.message || 'Failed to generate content' });
  }
});

// ---------------------------------------------------------------------------
// 5. AI: suggest-topic-images (Library search + Gemini keywords / SVG diagram)
// ---------------------------------------------------------------------------
functionsRouter.post('/functions/suggest-topic-images', requireAuth, async (req: AuthRequest, res) => {
  const actor = req.actor!;
  if (!(await hasAnyRoleForActor(actor, ['editor', 'media']))) {
    res.status(403).json({ error: 'Editor or media role required' });
    return;
  }
  const rl = await checkAndIncrementRateLimit(actor.uid, 'ai_suggest_images', 20);
  if (!rl) {
    res.status(429).json({ error: 'Rate limit exceeded. Please try again shortly.' });
    return;
  }
  const usage = await checkAndIncrementAiUsage(actor);
  if (!usage.allowed) {
    res.status(402).json({ error: 'Monthly AI credit limit reached.' });
    return;
  }

  try {
    const { topicTitle, courseTitle, mode = 'suggest', adminName } = req.body ?? {};
    if (!topicTitle || typeof topicTitle !== 'string') {
      res.status(400).json({ error: 'Topic title is required' });
      return;
    }

    // Search existing media library in Cloud SQL
    const searchTerms = topicTitle.toLowerCase().split(/\s+/).filter((t: string) => t.length > 2);
    const tenantFilter = !actor.isSuperAdmin
      ? actor.tenantSlug
      : typeof adminName === 'string' && adminName
        ? adminName
        : null;

    const items = tenantFilter
      ? await db
          .select()
          .from(media_items)
          .where(and(eq(media_items.type, 'image'), eq(media_items.is_deleted, false), eq(media_items.admin_name, tenantFilter)))
      : await db
          .select()
          .from(media_items)
          .where(and(eq(media_items.type, 'image'), eq(media_items.is_deleted, false)));

    const tagsRows = await db.select().from(media_tags);
    const tagsByMediaId = new Map<string, string[]>();
    for (const t of tagsRows) {
      const list = tagsByMediaId.get(t.media_id) ?? [];
      list.push(t.tag.toLowerCase());
      tagsByMediaId.set(t.media_id, list);
    }

    const libraryMatches = items
      .map((item) => {
        let score = 0;
        const nameLower = item.display_name.toLowerCase();
        const tags = tagsByMediaId.get(item.id) ?? [];
        for (const term of searchTerms) {
          if (nameLower.includes(term)) score += 3;
          if (tags.some((tg) => tg.includes(term))) score += 2;
        }
        if (courseTitle) {
          const courseTerms = String(courseTitle).toLowerCase().split(/\s+/).filter((t) => t.length > 2);
          for (const term of courseTerms) {
            if (tags.some((tg) => tg.includes(term))) score += 1;
          }
        }
        return {
          id: item.id,
          display_name: item.display_name,
          url: buildSignedObjectUrl('media', item.storage_path),
          matchScore: score,
        };
      })
      .filter((m) => m.matchScore > 0)
      .sort((a, b) => b.matchScore - a.matchScore)
      .slice(0, 8);

    if (mode === 'generate' || mode === 'variation') {
      const generatedImage = await generateEducationalDiagramDataUrl({
        topicTitle,
        courseTitle,
        variationHint: mode === 'variation' ? 'Produce an alternative visual layout and perspective.' : undefined,
      });
      res.json({
        success: true,
        libraryMatches,
        generatedImage,
        message: mode === 'variation' ? 'Variation created' : 'Illustration generated',
      });
      return;
    }

    const suggestions = await generateGeminiJson<{ keywords: string[]; description: string }>({
      systemInstruction:
        'You suggest relevant image search keywords for educational topics. Respond with JSON only: {"keywords": ["..."], "description": "..."}',
      input: `Suggest 5 image search keywords for an educational topic: "${topicTitle}"${courseTitle ? ` (course: "${courseTitle}")` : ''}.`,
      temperature: 0.5,
    });

    res.json({ success: true, libraryMatches, suggestions });
  } catch (err: any) {
    console.error('[suggest-topic-images] error:', err);
    res.status(500).json({ error: err?.message || 'Failed to suggest images' });
  }
});

// ---------------------------------------------------------------------------
// 6. AI: knowledge-query (SSE streaming with sources frame via Gemini)
// ---------------------------------------------------------------------------
functionsRouter.post('/functions/knowledge-query', requireAuth, async (req: AuthRequest, res) => {
  const actor = req.actor!;
  const rl = await checkAndIncrementRateLimit(actor.uid, 'ai_knowledge_query', 30);
  if (!rl) {
    res.status(429).json({ error: 'Rate limit exceeded.' });
    return;
  }
  const usage = await checkAndIncrementAiUsage(actor);
  if (!usage.allowed) {
    res.status(402).json({ error: 'AI credits exhausted.' });
    return;
  }

  try {
    const { question, courseId, topicId, courseIds, adminName } = req.body ?? {};
    if (!question || typeof question !== 'string') {
      res.status(400).json({ error: 'Question is required' });
      return;
    }

    const contextParts: string[] = [];
    const sources: Array<{ kind: string; id?: string; title: string; url?: string }> = [];
    let hasKnowledgeBase = false;

    const kbCourseIds: string[] = [];
    if (courseId) kbCourseIds.push(courseId);
    if (Array.isArray(courseIds)) {
      for (const id of courseIds) {
        if (typeof id === 'string' && !kbCourseIds.includes(id)) kbCourseIds.push(id);
      }
    }

    let kbResources: Array<any> = [];
    if (kbCourseIds.length > 0) {
      const links = await db
        .select()
        .from(course_kb_links)
        .where(inArray(course_kb_links.course_id, kbCourseIds));
      const kbEntryIds = Array.from(new Set(links.map((l) => l.kb_entry_id)));
      const courseByKB = new Map<string, string>();
      for (const l of links) {
        if (!courseByKB.has(l.kb_entry_id)) courseByKB.set(l.kb_entry_id, l.course_id);
      }
      if (kbEntryIds.length > 0) {
        const rows = await db
          .select()
          .from(knowledge_resources)
          .where(inArray(knowledge_resources.id, kbEntryIds));
        kbResources = rows.map((r) => ({ ...r, _linked_course_id: courseByKB.get(r.id) || r.course_id }));
      }
    }

    const effAdmin = !actor.isSuperAdmin ? actor.tenantSlug : adminName || actor.tenantSlug;
    if (effAdmin) {
      const linkedIds = new Set(kbResources.map((r) => r.id));
      const adminKB = await db
        .select()
        .from(knowledge_resources)
        .where(eq(knowledge_resources.admin_name, effAdmin))
        .limit(100);
      for (const r of adminKB) {
        if (!linkedIds.has(r.id)) kbResources.push({ ...r, _linked_course_id: null });
      }
    }

    if (kbResources.length > 0) {
      hasKnowledgeBase = true;
      const courseNameMap: Record<string, string> = {};
      if (kbCourseIds.length > 0) {
        const cRows = await db.select().from(courses).where(inArray(courses.id, kbCourseIds));
        for (const c of cRows) courseNameMap[c.id] = c.title;
      }

      for (const kbRes of kbResources) {
        const courseLabel =
          kbRes._linked_course_id && courseNameMap[kbRes._linked_course_id]
            ? ` [Course: ${courseNameMap[kbRes._linked_course_id]}]`
            : kbRes._linked_course_id
              ? ''
              : ' [General KB]';

        if (kbRes.resource_type === 'topic') {
          const tRows = await db.select().from(topics).where(eq(topics.id, kbRes.resource_id)).limit(1);
          const topic = tRows[0];
          if (topic) {
            contextParts.push(
              `[Topic]${courseLabel} ${topic.title}\n${topic.content || ''}\n${
                topic.podcast_script ? `Podcast Script: ${topic.podcast_script}` : ''
              }`,
            );
            sources.push({ kind: 'topic', id: topic.id, title: topic.title });
          }
        } else if (kbRes.resource_type === 'media') {
          const mRows = await db.select().from(media_items).where(eq(media_items.id, kbRes.resource_id)).limit(1);
          const media = mRows[0];
          if (media) {
            const mTags = await db.select().from(media_tags).where(eq(media_tags.media_id, media.id));
            const tagList = mTags.map((t) => t.tag).join(', ') || 'none';
            let mediaContext = `[Media]${courseLabel} ${media.display_name} (${media.type})\nTags: ${tagList}`;
            if (kbRes.notes && kbRes.notes.length > 50) {
              mediaContext += `\nExtracted Content:\n${kbRes.notes.slice(0, 2000)}`;
            }
            contextParts.push(mediaContext);
            sources.push({
              kind: 'media',
              id: media.id,
              title: media.display_name,
              url: buildSignedObjectUrl('media', media.storage_path),
            });
          }
        } else if (kbRes.resource_type === 'course') {
          const cRows = await db.select().from(courses).where(eq(courses.id, kbRes.resource_id)).limit(1);
          const refCourse = cRows[0];
          if (refCourse) {
            const refTopics = await db
              .select()
              .from(topics)
              .where(eq(topics.course_id, refCourse.id))
              .limit(20);
            contextParts.push(
              `[Cross-Reference Course]${courseLabel} ${refCourse.title}\n${refCourse.description || ''}\n\n${refTopics
                .map((t) => `## ${t.title}\n${(t.content || '').slice(0, 500)}`)
                .join('\n\n')}`,
            );
            sources.push({ kind: 'course', id: refCourse.id, title: refCourse.title });
          }
        } else if (kbRes.resource_type === 'link') {
          let linkContext = `[External Link]${courseLabel} ${kbRes.notes || 'No description'}\nURL: ${kbRes.link_url || '(no URL)'}`;
          if (kbRes.notes && kbRes.notes.includes('[EXTRACTED]')) {
            linkContext += `\nExtracted Page Content:\n${kbRes.notes.replace('[EXTRACTED]', '').trim()}`;
          } else if (kbRes.link_url && isSafeExternalUrl(kbRes.link_url)) {
            const url = kbRes.link_url;
            const skip = /youtube\.com|youtu\.be|facebook\.com|twitter\.com|x\.com|instagram\.com|tiktok\.com|docs\.google\.com|drive\.google\.com|notebooklm\.google\.com/i.test(url);
            if (!skip) {
              try {
                const ctrl = new AbortController();
                const timer = setTimeout(() => ctrl.abort(), 6000);
                const pageResp = await fetch(url, {
                  signal: ctrl.signal,
                  headers: { 'User-Agent': 'Mozilla/5.0 (compatible; KDBot/1.0)' },
                });
                clearTimeout(timer);
                const ct = pageResp.headers.get('content-type') || '';
                if (pageResp.ok && (ct.includes('text/html') || ct.includes('text/plain'))) {
                  const html = await pageResp.text();
                  const extracted = html
                    .replace(/<script[\s\S]*?<\/script>/gi, '')
                    .replace(/<style[\s\S]*?<\/style>/gi, '')
                    .replace(/<[^>]+>/g, ' ')
                    .replace(/\s+/g, ' ')
                    .trim()
                    .slice(0, 3000);
                  if (extracted.length > 100) {
                    linkContext += `\nExtracted Page Content:\n${extracted}`;
                    await db
                      .update(knowledge_resources)
                      .set({ notes: `${kbRes.notes || ''}\n[EXTRACTED]\n${extracted}`.slice(0, 5000) })
                      .where(eq(knowledge_resources.id, kbRes.id));
                  }
                }
              } catch {
                linkContext += '\nNote: External page could not be fetched directly.';
              }
            }
          }
          contextParts.push(linkContext);
          sources.push({
            kind: 'link',
            title: kbRes.notes?.split('\n')[0]?.slice(0, 80) || kbRes.link_url || 'External link',
            url: kbRes.link_url || undefined,
          });
        } else if (kbRes.resource_type === 'notes') {
          contextParts.push(`[User Notes]${courseLabel} ${kbRes.notes || '(empty)'}`);
          sources.push({ kind: 'notes', title: (kbRes.notes || 'User notes').slice(0, 60) });
        }
      }
    }

    if (!hasKnowledgeBase) {
      if (topicId) {
        const tRows = await db.select().from(topics).where(eq(topics.id, topicId)).limit(1);
        const topic = tRows[0];
        if (topic) {
          const cRows = await db.select().from(courses).where(eq(courses.id, topic.course_id)).limit(1);
          contextParts.push(
            `Topic: ${topic.title}\nCourse: ${cRows[0]?.title || 'Unknown'}\nContent:\n${topic.content || '(empty)'}\n${
              topic.podcast_script ? `Podcast Script:\n${topic.podcast_script}` : ''
            }`,
          );
        }
      } else if (courseId) {
        const cRows = await db.select().from(courses).where(eq(courses.id, courseId)).limit(1);
        const cTopics = await db.select().from(topics).where(eq(topics.course_id, courseId)).limit(20);
        if (cRows[0]) {
          contextParts.push(
            `Course: ${cRows[0].title}\nDescription: ${cRows[0].description || ''}\n\nTopics:\n${cTopics
              .map((t) => `## ${t.title}\n${t.content || '(empty)'}`)
              .join('\n\n')}`,
          );
        }
      } else {
        const cRows = effAdmin
          ? await db.select().from(courses).where(eq(courses.admin_name, effAdmin)).orderBy(desc(courses.updated_at)).limit(5)
          : await db.select().from(courses).orderBy(desc(courses.updated_at)).limit(5);
        const tRows = effAdmin
          ? await db.select().from(topics).where(eq(topics.admin_name, effAdmin)).orderBy(desc(topics.updated_at)).limit(15)
          : await db.select().from(topics).orderBy(desc(topics.updated_at)).limit(15);
        contextParts.push(
          `Available Courses:\n${cRows.map((c) => `- ${c.title}: ${c.description || ''}`).join('\n')}\n\nRecent Topics:\n${tRows
            .map((t) => `## ${t.title}\n${(t.content || '').slice(0, 500)}`)
            .join('\n\n')}`,
        );
      }
    }

    const kbLabel = hasKnowledgeBase ? 'CURATED KNOWLEDGE BASE' : 'KNOWLEDGE BASE CONTEXT';
    const systemInstruction = `You are "KD", the knowledge assistant for the inKD educational platform. Answer questions accurately and concisely using the context below. If the answer is not in the knowledge base, say so honestly. When referencing media, mention their tags.\n\n${kbLabel}:\n${contextParts.join('\n\n---\n\n')}`;

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.write(`data: ${JSON.stringify({ sources })}\n\n`);

    await streamGeminiText({
      systemInstruction,
      input: question,
      onDelta: (delta) => {
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: delta } }] })}\n\n`);
      },
    });

    res.write('data: [DONE]\n\n');
    res.end();
  } catch (err: any) {
    console.error('[knowledge-query] error:', err);
    if (!res.headersSent) {
      res.status(500).json({ error: err?.message || 'Knowledge query failed' });
    } else {
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: '\n\n[Error generating response]' } }] })}\n\n`);
      res.write('data: [DONE]\n\n');
      res.end();
    }
  }
});

// ---------------------------------------------------------------------------
// 7. AI: parse-document (DOCX via mammoth + PDF via Gemini multimodal)
// ---------------------------------------------------------------------------
functionsRouter.post(
  '/functions/parse-document',
  requireAuth,
  upload.single('file'),
  async (req: AuthRequest, res) => {
    const actor = req.actor!;
    const rl = await checkAndIncrementRateLimit(actor.uid, 'parse_document', 10);
    if (!rl) {
      res.status(429).json({ error: 'Too many document parses — slow down (10/min).' });
      return;
    }

    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'No file provided' });
      return;
    }

    const lowerName = file.originalname.toLowerCase();
    const isPdf = lowerName.endsWith('.pdf');
    const isDocx = lowerName.endsWith('.docx');
    if (!isPdf && !isDocx) {
      res.status(400).json({ error: 'Only PDF and DOCX files are supported' });
      return;
    }

    try {
      let extractedText = '';
      if (isDocx) {
        const result = await mammoth.extractRawText({ buffer: file.buffer });
        extractedText = cleanDocumentText(result.value ?? '');
      } else {
        extractedText = cleanDocumentText(await extractPdfTextWithGemini(file.buffer));
      }

      extractedText = stripPageChrome(extractedText);
      if (extractedText.length < 50) {
        res.status(400).json({ error: 'Could not extract sufficient text.', extractedLength: extractedText.length });
        return;
      }

      res.json({
        success: true,
        text: extractedText,
        length: extractedText.length,
        fileName: file.originalname,
      });
    } catch (err: any) {
      console.error('[parse-document] error:', err);
      res.status(500).json({ error: err?.message || 'Failed to parse document' });
    }
  },
);

// ---------------------------------------------------------------------------
// 8. Admin: manage-users (Super-Admin only, Cloud SQL)
// ---------------------------------------------------------------------------
functionsRouter.post('/functions/manage-users', requireAuth, async (req: AuthRequest, res) => {
  const actor = req.actor!;
  if (!actor.isSuperAdmin) {
    res.status(403).json({ error: 'Unauthorized: SuperAdmin access required' });
    return;
  }

  const body = (req.body ?? {}) as Record<string, any>;
  const action = String(body.action ?? '');

  try {
    switch (action) {
      case 'list': {
        const [allProfiles, allRoles, allTenants] = await Promise.all([
          db.select().from(profiles).orderBy(desc(profiles.created_at)),
          db.select().from(user_roles),
          db.select().from(tenants).orderBy(tenants.display_name),
        ]);

        const tenantById = new Map(allTenants.map((t) => [t.id, t]));
        const rolesByUser = new Map<string, string[]>();
        for (const r of allRoles) {
          const arr = rolesByUser.get(r.user_id) ?? [];
          arr.push(r.role);
          rolesByUser.set(r.user_id, arr);
        }

        const users = allProfiles.map((p) => {
          const tenant = p.tenant_id ? tenantById.get(p.tenant_id) : null;
          const r = rolesByUser.get(p.user_id) ?? [];
          return {
            id: p.user_id,
            email: p.email,
            display_name: p.display_name,
            created_at: p.created_at,
            last_sign_in_at: p.updated_at,
            email_confirmed_at: p.user_id.startsWith('invited:') ? null : p.created_at,
            tenant_id: p.tenant_id,
            tenant_slug: tenant?.slug ?? null,
            tenant_display_name: tenant?.display_name ?? null,
            is_super_admin: r.includes('super_admin'),
            roles: r.filter((x) => x !== 'super_admin'),
            ai_credits_limit: p.ai_credits_limit,
            allowed_course_ids: p.allowed_course_ids,
            allowed_topic_ids: p.allowed_topic_ids,
            access_expires_at: p.access_expires_at,
            has_access_code: Boolean(p.access_code_hash),
            access_code_updated_at: p.access_code_updated_at,
            mfa_enabled: false,
          };
        });

        res.json({ users, tenants: allTenants });
        return;
      }

      case 'list_tenants': {
        const allTenants = await db.select().from(tenants).orderBy(tenants.display_name);
        res.json({ tenants: allTenants });
        return;
      }

      case 'create_tenant': {
        const { slug, display_name } = body;
        if (!slug || !display_name) {
          res.status(400).json({ error: 'slug and display_name required' });
          return;
        }
        const cleanSlug = String(slug).toLowerCase().trim().replace(/[^a-z0-9-]/g, '-');
        const inserted = await db
          .insert(tenants)
          .values({ slug: cleanSlug, display_name: String(display_name).trim() })
          .returning();
        await logAudit(actor, 'tenant.create', 'tenant', inserted[0].id, { slug: cleanSlug, display_name });
        res.json({ tenant: inserted[0] });
        return;
      }

      case 'update_tenant': {
        const { tenantId, slug, display_name } = body;
        if (!tenantId) {
          res.status(400).json({ error: 'tenantId required' });
          return;
        }
        const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
        if (display_name !== undefined) patch.display_name = String(display_name).trim();
        if (slug !== undefined) patch.slug = String(slug).toLowerCase().trim().replace(/[^a-z0-9-]/g, '-');
        const updated = await db
          .update(tenants)
          .set(patch)
          .where(eq(tenants.id, tenantId))
          .returning();
        await logAudit(actor, 'tenant.update', 'tenant', tenantId, patch);
        res.json({ tenant: updated[0] });
        return;
      }

      case 'tenant_detail': {
        const { tenantId } = body;
        if (!tenantId) {
          res.status(400).json({ error: 'tenantId required' });
          return;
        }
        const tRows = await db.select().from(tenants).where(eq(tenants.id, tenantId)).limit(1);
        if (tRows.length === 0) {
          res.status(404).json({ error: 'Tenant not found' });
          return;
        }
        const memberships = await db
          .select()
          .from(user_tenants)
          .where(eq(user_tenants.tenant_id, tenantId));
        const memberIds = memberships.map((m) => m.user_id);
        const profs = memberIds.length
          ? await db.select().from(profiles).where(inArray(profiles.user_id, memberIds))
          : [];
        const roleRows = memberIds.length
          ? await db.select().from(user_roles).where(inArray(user_roles.user_id, memberIds))
          : [];
        const rolesByUser = new Map<string, string[]>();
        for (const r of roleRows) {
          const arr = rolesByUser.get(r.user_id) ?? [];
          arr.push(r.role);
          rolesByUser.set(r.user_id, arr);
        }
        const members = profs.map((p) => ({
          user_id: p.user_id,
          email: p.email,
          display_name: p.display_name,
          roles: (rolesByUser.get(p.user_id) ?? []).filter((r) => r !== 'super_admin'),
          is_super_admin: (rolesByUser.get(p.user_id) ?? []).includes('super_admin'),
        }));

        const [c, m, t, a] = await Promise.all([
          pool.query('SELECT COUNT(*)::int AS cnt FROM "course_tenants" WHERE "tenant_id" = $1', [tenantId]),
          pool.query('SELECT COUNT(*)::int AS cnt FROM "media_tenants" WHERE "tenant_id" = $1', [tenantId]),
          pool.query('SELECT COUNT(*)::int AS cnt FROM "topic_tenants" WHERE "tenant_id" = $1', [tenantId]),
          pool.query('SELECT COUNT(*)::int AS cnt FROM "album_tenants" WHERE "tenant_id" = $1', [tenantId]),
        ]);

        res.json({
          tenant: tRows[0],
          members,
          catalog: {
            courses: c.rows[0]?.cnt ?? 0,
            media: m.rows[0]?.cnt ?? 0,
            topics: t.rows[0]?.cnt ?? 0,
            albums: a.rows[0]?.cnt ?? 0,
          },
        });
        return;
      }

      case 'delete_tenant': {
        const { tenantId } = body;
        if (!tenantId) {
          res.status(400).json({ error: 'tenantId required' });
          return;
        }
        const members = await db
          .select()
          .from(user_tenants)
          .where(eq(user_tenants.tenant_id, tenantId))
          .limit(1);
        if (members.length > 0) {
          res.status(400).json({ error: 'Tenant still has users — reassign them first' });
          return;
        }
        await db.delete(tenants).where(eq(tenants.id, tenantId));
        invalidateActorCache();
        await logAudit(actor, 'tenant.delete', 'tenant', tenantId, {});
        res.json({ ok: true });
        return;
      }

      case 'invite':
      case 'create': {
        const {
          email,
          display_name,
          tenant_id,
          roles = [],
          is_super_admin = false,
          ai_credits_limit = null,
          allowed_course_ids = null,
          allowed_topic_ids = null,
          access_expires_at = null,
          access_code = null,
        } = body;
        if (!email) {
          res.status(400).json({ error: 'email required' });
          return;
        }
        const cleanEmail = String(email).trim().toLowerCase();
        const existing = await db.select().from(profiles).where(eq(profiles.email, cleanEmail)).limit(1);
        const userId = existing[0]?.user_id ?? `invited:${crypto.randomUUID()}`;

        const codeFields: Record<string, unknown> = {};
        if (typeof access_code === 'string' && access_code.trim().length >= 6) {
          const { hash, salt } = hashAccessCode(access_code);
          codeFields.access_code_hash = hash;
          codeFields.access_code_salt = salt;
          codeFields.access_code_updated_at = new Date().toISOString();
          codeFields.access_version = (existing[0]?.access_version ?? 1) + 1;
        }

        await db
          .insert(profiles)
          .values({
            user_id: userId,
            email: cleanEmail,
            display_name: display_name || null,
            tenant_id: tenant_id || null,
            ai_credits_limit,
            allowed_course_ids,
            allowed_topic_ids,
            access_expires_at: access_expires_at || null,
            ...(codeFields as any),
          })
          .onConflictDoUpdate({
            target: profiles.user_id,
            set: {
              display_name: display_name || null,
              tenant_id: tenant_id || null,
              ai_credits_limit,
              allowed_course_ids,
              allowed_topic_ids,
              access_expires_at: access_expires_at !== undefined ? access_expires_at || null : existing[0]?.access_expires_at ?? null,
              ...(codeFields as any),
              updated_at: new Date().toISOString(),
            },
          });

        await setFunctionalRoles(userId, tenant_id || null, roles);
        await setSuperAdminRole(userId, !!is_super_admin);
        await ensureTenantMembership(userId, tenant_id || null);
        invalidateActorCache(userId);
        await logAudit(actor, action === 'invite' ? 'user.invite' : 'user.create', 'user', userId, {
          email: cleanEmail,
          roles,
          is_super_admin,
          tenant_id,
          access_expires_at,
          access_code_set: Boolean(codeFields.access_code_hash),
        });
        broadcastTableChange('profiles', 'INSERT');
        res.json({ user: { id: userId, email: cleanEmail }, invited: action === 'invite' });
        return;
      }

      case 'update': {
        const {
          userId,
          email,
          display_name,
          tenant_id,
          roles,
          is_super_admin,
          ai_credits_limit,
          allowed_course_ids,
          allowed_topic_ids,
          access_expires_at,
          access_code,
        } = body;
        if (!userId) {
          res.status(400).json({ error: 'userId required' });
          return;
        }

        const profilePatch: Record<string, unknown> = { updated_at: new Date().toISOString() };
        if (display_name !== undefined) profilePatch.display_name = display_name || null;
        if (tenant_id !== undefined) profilePatch.tenant_id = tenant_id || null;
        if (ai_credits_limit !== undefined) profilePatch.ai_credits_limit = ai_credits_limit;
        if (allowed_course_ids !== undefined) profilePatch.allowed_course_ids = allowed_course_ids;
        if (allowed_topic_ids !== undefined) profilePatch.allowed_topic_ids = allowed_topic_ids;
        if (access_expires_at !== undefined) profilePatch.access_expires_at = access_expires_at || null;
        if (email) profilePatch.email = String(email).trim().toLowerCase();

        if (typeof access_code === 'string' && access_code.trim().length > 0) {
          if (access_code.trim().length < 6) {
            res.status(400).json({ error: 'Access code must be at least 6 characters.' });
            return;
          }
          const curProf = await db.select({ access_version: profiles.access_version }).from(profiles).where(eq(profiles.user_id, userId)).limit(1);
          const { hash, salt } = hashAccessCode(access_code);
          profilePatch.access_code_hash = hash;
          profilePatch.access_code_salt = salt;
          profilePatch.access_code_updated_at = new Date().toISOString();
          profilePatch.access_version = (curProf[0]?.access_version ?? 1) + 1;
        }

        await db.update(profiles).set(profilePatch).where(eq(profiles.user_id, userId));

        if (roles !== undefined || is_super_admin !== undefined || tenant_id !== undefined) {
          const prof = await db.select().from(profiles).where(eq(profiles.user_id, userId)).limit(1);
          const effTenant = tenant_id !== undefined ? tenant_id || null : prof[0]?.tenant_id ?? null;
          if (roles !== undefined) {
            const bad = (roles as string[]).filter((r) => !ASSIGNABLE_ROLES.includes(r));
            if (bad.length > 0) {
              res.status(400).json({ error: `Unassignable role(s): ${bad.join(', ')}` });
              return;
            }
            await setFunctionalRoles(userId, effTenant, roles as string[]);
          } else if (tenant_id !== undefined) {
            await db
              .update(user_roles)
              .set({ tenant_id: effTenant })
              .where(and(eq(user_roles.user_id, userId), ne(user_roles.role, 'super_admin')));
          }
          if (is_super_admin !== undefined) {
            await setSuperAdminRole(userId, !!is_super_admin);
          }
        }
        if (tenant_id !== undefined) {
          await ensureTenantMembership(userId, tenant_id || null);
        }
        invalidateActorCache(userId);

        await logAudit(actor, 'user.update', 'user', userId, {
          roles_changed: roles !== undefined,
          super_admin_changed: is_super_admin !== undefined,
          tenant_changed: tenant_id !== undefined,
          access_code_changed: Boolean(profilePatch.access_code_hash),
          access_expires_at_changed: access_expires_at !== undefined,
        });
        broadcastTableChange('profiles', 'UPDATE');
        res.json({ ok: true });
        return;
      }

      case 'delete': {
        const { userId } = body;
        if (!userId) {
          res.status(400).json({ error: 'userId required' });
          return;
        }
        if (userId === actor.uid) {
          res.status(400).json({ error: 'Cannot delete yourself' });
          return;
        }
        const prof = await db.select().from(profiles).where(eq(profiles.user_id, userId)).limit(1);
        await db.delete(user_roles).where(eq(user_roles.user_id, userId));
        await db.delete(user_tenants).where(eq(user_tenants.user_id, userId));
        await db.delete(profiles).where(eq(profiles.user_id, userId));
        invalidateActorCache(userId);
        await logAudit(actor, 'user.delete', 'user', userId, { email: prof[0]?.email ?? null });
        res.json({ ok: true });
        return;
      }

      case 'tenant_list_resources': {
        const { tenantId, kind, q } = body;
        const cfg = RESOURCE_CFG[kind as keyof typeof RESOURCE_CFG];
        if (!tenantId || !cfg) {
          res.status(400).json({ error: 'tenantId and valid kind required' });
          return;
        }
        const attachedRes = await pool.query(
          `SELECT "${cfg.fkCol}" AS rid FROM "${cfg.junction}" WHERE "tenant_id" = $1`,
          [tenantId],
        );
        const attachedIds = new Set(attachedRes.rows.map((r: any) => r.rid));
        const params: unknown[] = [];
        let where = '';
        if (q && String(q).trim()) {
          params.push(`%${String(q).trim()}%`);
          where = `WHERE "${cfg.titleCol}" ILIKE $1`;
        }
        const allRes = await pool.query(
          `SELECT "id", "${cfg.titleCol}" AS title, "admin_name" FROM "${cfg.table}" ${where} ORDER BY "${cfg.titleCol}" LIMIT 500`,
          params,
        );
        const attached: any[] = [];
        const available: any[] = [];
        for (const row of allRes.rows) {
          if (attachedIds.has(row.id)) attached.push(row);
          else available.push(row);
        }
        res.json({ attached, available });
        return;
      }

      case 'tenant_attach_resource': {
        const { tenantId, kind, resourceId } = body;
        const cfg = RESOURCE_CFG[kind as keyof typeof RESOURCE_CFG];
        if (!tenantId || !cfg || !resourceId) {
          res.status(400).json({ error: 'tenantId, kind, resourceId required' });
          return;
        }
        await pool.query(
          `INSERT INTO "${cfg.junction}" ("${cfg.fkCol}", "tenant_id") VALUES ($1, $2) ON CONFLICT DO NOTHING`,
          [resourceId, tenantId],
        );
        await logAudit(actor, 'tenant.attach_resource', kind, resourceId, { tenantId });
        res.json({ ok: true });
        return;
      }

      case 'tenant_detach_resource': {
        const { tenantId, kind, resourceId } = body;
        const cfg = RESOURCE_CFG[kind as keyof typeof RESOURCE_CFG];
        if (!tenantId || !cfg || !resourceId) {
          res.status(400).json({ error: 'tenantId, kind, resourceId required' });
          return;
        }
        await pool.query(
          `DELETE FROM "${cfg.junction}" WHERE "${cfg.fkCol}" = $1 AND "tenant_id" = $2`,
          [resourceId, tenantId],
        );
        await logAudit(actor, 'tenant.detach_resource', kind, resourceId, { tenantId });
        res.json({ ok: true });
        return;
      }

      case 'user_access_list': {
        const { userId } = body;
        if (!userId) {
          res.status(400).json({ error: 'userId required' });
          return;
        }
        const grants = await db
          .select({ resource_type: user_resource_access.resource_type, resource_id: user_resource_access.resource_id })
          .from(user_resource_access)
          .where(eq(user_resource_access.user_id, userId));
        res.json({ grants });
        return;
      }

      case 'user_access_grant': {
        const { userId, resourceType, resourceId, expires_at = null } = body;
        if (!userId || !resourceType || !resourceId || !['course', 'topic', 'album', 'media'].includes(resourceType)) {
          res.status(400).json({ error: 'Invalid grant parameters' });
          return;
        }
        await db
          .insert(user_resource_access)
          .values({
            user_id: userId,
            resource_type: resourceType,
            resource_id: resourceId,
            expires_at: expires_at || null,
          })
          .onConflictDoUpdate({
            target: [
              user_resource_access.user_id,
              user_resource_access.resource_type,
              user_resource_access.resource_id,
            ],
            set: { expires_at: expires_at || null },
          });
        await logAudit(actor, 'user.access_grant', resourceType, resourceId, { userId, expires_at });
        broadcastTableChange('user_resource_access', 'INSERT');
        res.json({ ok: true });
        return;
      }

      case 'user_access_revoke': {
        const { userId, resourceType, resourceId } = body;
        if (!userId || !resourceType || !resourceId) {
          res.status(400).json({ error: 'Invalid revoke parameters' });
          return;
        }
        await db
          .delete(user_resource_access)
          .where(
            and(
              eq(user_resource_access.user_id, userId),
              eq(user_resource_access.resource_type, resourceType),
              eq(user_resource_access.resource_id, resourceId),
            ),
          );
        await logAudit(actor, 'user.access_revoke', resourceType, resourceId, { userId });
        broadcastTableChange('user_resource_access', 'DELETE');
        res.json({ ok: true });
        return;
      }

      case 'set_access_code': {
        const { userId, accessCode } = body;
        const codeStr = typeof accessCode === 'string' && accessCode.trim() ? accessCode.trim() : generateAccessCode();
        if (!userId || codeStr.length < 6 || codeStr.length > 128) {
          res.status(400).json({ error: 'userId and access code (min 6 chars) required' });
          return;
        }
        const cur = await db
          .select({ access_version: profiles.access_version, email: profiles.email })
          .from(profiles)
          .where(eq(profiles.user_id, userId))
          .limit(1);
        if (cur.length === 0) {
          res.status(404).json({ error: 'User not found' });
          return;
        }
        const { hash, salt } = hashAccessCode(codeStr);
        await db
          .update(profiles)
          .set({
            access_code_hash: hash,
            access_code_salt: salt,
            access_code_updated_at: new Date().toISOString(),
            access_version: (cur[0].access_version ?? 1) + 1,
            updated_at: new Date().toISOString(),
          })
          .where(eq(profiles.user_id, userId));
        invalidateActorCache(userId);
        await logAudit(actor, 'user.set_access_code', 'user', userId, { email: cur[0].email });
        broadcastTableChange('profiles', 'UPDATE');
        res.json({ ok: true, accessCode: codeStr });
        return;
      }

      case 'set_access_expiry': {
        const { userId, access_expires_at = null } = body;
        if (!userId) {
          res.status(400).json({ error: 'userId required' });
          return;
        }
        await db
          .update(profiles)
          .set({
            access_expires_at: access_expires_at || null,
            updated_at: new Date().toISOString(),
          })
          .where(eq(profiles.user_id, userId));
        invalidateActorCache(userId);
        await logAudit(actor, 'user.set_access_expiry', 'user', userId, { access_expires_at });
        broadcastTableChange('profiles', 'UPDATE');
        res.json({ ok: true });
        return;
      }

      case 'approve_request': {
        const {
          requestId,
          tenant_id = null,
          extra_tenant_ids = [],
          roles = ['presenter', 'podcast'],
          allowed_course_ids = null,
          allowed_topic_ids = null,
          album_ids = [],
          access_expires_at = null,
          access_code = null,
          reviewer_notes = null,
        } = body;
        if (!requestId) {
          res.status(400).json({ error: 'requestId required' });
          return;
        }
        const reqRows = await db
          .select()
          .from(access_requests)
          .where(eq(access_requests.id, requestId))
          .limit(1);
        const reqRow = reqRows[0];
        if (!reqRow) {
          res.status(404).json({ error: 'Access request not found' });
          return;
        }

        const cleanEmail = reqRow.email.trim().toLowerCase();
        const displayName = `${reqRow.first_name} ${reqRow.last_name}`.trim();
        const plainCode =
          typeof access_code === 'string' && access_code.trim().length >= 6
            ? access_code.trim()
            : generateAccessCode();
        const { hash, salt } = hashAccessCode(plainCode);

        const existingProf = await db
          .select()
          .from(profiles)
          .where(eq(profiles.email, cleanEmail))
          .limit(1);
        const userId =
          existingProf[0]?.user_id ??
          reqRow.google_uid ??
          `invited:${crypto.randomUUID()}`;

        const nextVer = (existingProf[0]?.access_version ?? 1) + 1;
        const cleanCourses =
          Array.isArray(allowed_course_ids) && allowed_course_ids.length > 0 ? allowed_course_ids : null;
        const cleanTopics =
          Array.isArray(allowed_topic_ids) && allowed_topic_ids.length > 0 ? allowed_topic_ids : null;

        await db
          .insert(profiles)
          .values({
            user_id: userId,
            email: cleanEmail,
            display_name: displayName || null,
            tenant_id: tenant_id || null,
            allowed_course_ids: cleanCourses,
            allowed_topic_ids: cleanTopics,
            access_expires_at: access_expires_at || null,
            access_code_hash: hash,
            access_code_salt: salt,
            access_code_updated_at: new Date().toISOString(),
            access_version: nextVer,
          })
          .onConflictDoUpdate({
            target: profiles.user_id,
            set: {
              display_name: displayName || existingProf[0]?.display_name || null,
              tenant_id: tenant_id || null,
              allowed_course_ids: cleanCourses,
              allowed_topic_ids: cleanTopics,
              access_expires_at: access_expires_at || null,
              access_code_hash: hash,
              access_code_salt: salt,
              access_code_updated_at: new Date().toISOString(),
              access_version: nextVer,
              updated_at: new Date().toISOString(),
            },
          });

        const safeRoles = Array.isArray(roles)
          ? roles.filter((r: string) => ASSIGNABLE_ROLES.includes(r))
          : [];
        await setFunctionalRoles(userId, tenant_id || null, safeRoles);
        await ensureTenantMembership(userId, tenant_id || null);

        // Additional multi-tenant memberships if scoped to multiple tenants
        if (Array.isArray(extra_tenant_ids)) {
          for (const tid of extra_tenant_ids) {
            if (typeof tid === 'string' && tid && tid !== tenant_id) {
              await db
                .insert(user_tenants)
                .values({ user_id: userId, tenant_id: tid, is_primary: false })
                .onConflictDoNothing();
            }
          }
        }

        // Mirror course/topic/album grants into user_resource_access with duration expiry
        if (cleanCourses) {
          for (const cid of cleanCourses) {
            await db
              .insert(user_resource_access)
              .values({
                user_id: userId,
                resource_type: 'course',
                resource_id: cid,
                expires_at: access_expires_at || null,
              })
              .onConflictDoUpdate({
                target: [
                  user_resource_access.user_id,
                  user_resource_access.resource_type,
                  user_resource_access.resource_id,
                ],
                set: { expires_at: access_expires_at || null },
              });
          }
        }
        if (cleanTopics) {
          for (const tid of cleanTopics) {
            await db
              .insert(user_resource_access)
              .values({
                user_id: userId,
                resource_type: 'topic',
                resource_id: tid,
                expires_at: access_expires_at || null,
              })
              .onConflictDoUpdate({
                target: [
                  user_resource_access.user_id,
                  user_resource_access.resource_type,
                  user_resource_access.resource_id,
                ],
                set: { expires_at: access_expires_at || null },
              });
          }
        }
        if (Array.isArray(album_ids)) {
          for (const aid of album_ids) {
            if (typeof aid !== 'string' || !aid) continue;
            await db
              .insert(user_resource_access)
              .values({
                user_id: userId,
                resource_type: 'album',
                resource_id: aid,
                expires_at: access_expires_at || null,
              })
              .onConflictDoUpdate({
                target: [
                  user_resource_access.user_id,
                  user_resource_access.resource_type,
                  user_resource_access.resource_id,
                ],
                set: { expires_at: access_expires_at || null },
              });
          }
        }

        await db
          .update(access_requests)
          .set({
            status: 'approved',
            reviewer_id: actor.uid,
            reviewer_notes: reviewer_notes || null,
            reviewed_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          })
          .where(eq(access_requests.id, requestId));

        await logAudit(actor, 'access_request.approve', 'user', userId, {
          requestId,
          email: cleanEmail,
          tenant_id,
          roles: safeRoles,
          access_expires_at,
        });

        broadcastTableChange('access_requests', 'UPDATE');
        broadcastTableChange('profiles', 'INSERT');
        broadcastTableChange('user_resource_access', 'INSERT');

        res.json({
          ok: true,
          userId,
          email: cleanEmail,
          accessCode: plainCode,
          access_expires_at: access_expires_at || null,
        });
        return;
      }

      default:
        res.status(400).json({ error: `Unknown action: ${action}` });
    }
  } catch (err: any) {
    console.error('[manage-users] error:', err);
    res.status(500).json({ error: err?.message || 'User management failed' });
  }
});

async function setFunctionalRoles(userId: string, tenantId: string | null, roles: string[]) {
  const wanted = Array.from(new Set(roles.filter((r) => ASSIGNABLE_ROLES.includes(r))));
  await db
    .delete(user_roles)
    .where(and(eq(user_roles.user_id, userId), ne(user_roles.role, 'super_admin')));
  if (wanted.length > 0) {
    await db.insert(user_roles).values(wanted.map((role) => ({ user_id: userId, role, tenant_id: tenantId })));
  }
  invalidateActorCache(userId);
}

async function setSuperAdminRole(userId: string, isSuper: boolean) {
  if (isSuper) {
    const existing = await db
      .select()
      .from(user_roles)
      .where(and(eq(user_roles.user_id, userId), eq(user_roles.role, 'super_admin')))
      .limit(1);
    if (existing.length === 0) {
      await db.insert(user_roles).values({ user_id: userId, role: 'super_admin', tenant_id: null });
    }
  } else {
    await db
      .delete(user_roles)
      .where(and(eq(user_roles.user_id, userId), eq(user_roles.role, 'super_admin')));
  }
  invalidateActorCache(userId);
}

// ---------------------------------------------------------------------------
// 9. Admin: send-transactional-email
// ---------------------------------------------------------------------------
functionsRouter.post('/functions/send-transactional-email', requireAuth, async (req: AuthRequest, res) => {
  const actor = req.actor!;
  if (!actor.isSuperAdmin) {
    res.status(403).json({ error: 'Forbidden — super admin only' });
    return;
  }

  try {
    const { templateKey, toEmail, data = {}, tenantId = null } = req.body ?? {};
    if (!templateKey || !toEmail) {
      res.status(400).json({ error: 'templateKey and toEmail are required' });
      return;
    }

    const candidates = await db
      .select()
      .from(email_templates)
      .where(
        and(
          eq(email_templates.template_key, templateKey),
          tenantId ? or(eq(email_templates.tenant_id, tenantId), isNull(email_templates.tenant_id)) : isNull(email_templates.tenant_id),
        ),
      );
    const tpl = candidates.find((c) => c.tenant_id === tenantId) ?? candidates[0];
    if (!tpl) {
      res.status(404).json({ error: `Template '${templateKey}' not found` });
      return;
    }
    if (!tpl.enabled) {
      res.json({ sent: false, reason: 'template_disabled' });
      return;
    }

    const subject = renderTemplate(tpl.subject, data);
    const html = renderTemplate(tpl.body_html, data);
    const inserted = await db
      .insert(email_outbox)
      .values({
        tenant_id: tenantId,
        template_key: templateKey,
        to_email: toEmail,
        subject,
        body_html: html,
        payload: data,
        status: 'sent',
        attempts: 1,
        sent_at: new Date().toISOString(),
      })
      .returning({ id: email_outbox.id });

    res.json({ sent: true, id: inserted[0].id });
  } catch (err: any) {
    console.error('[send-transactional-email] failed:', err);
    res.status(500).json({ error: err?.message || 'Failed to send email' });
  }
});

// ---------------------------------------------------------------------------
// 10. Admin: library-health (read-only audit)
// ---------------------------------------------------------------------------
functionsRouter.post('/functions/library-health', requireAuth, async (req: AuthRequest, res) => {
  const actor = req.actor!;
  if (!actor.isSuperAdmin) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }

  try {
    const [items, blobs, topicLinks, albumLinks, sentenceLinks] = await Promise.all([
      db.select().from(media_items).where(eq(media_items.is_deleted, false)),
      db.select({ path: media_blobs.path }).from(media_blobs).where(eq(media_blobs.bucket, 'media')),
      db.select({ media_id: topic_media.media_id }).from(topic_media),
      db.select({ media_id: album_media.media_id }).from(album_media),
      db.select({ media_id: sentence_media_links.media_id }).from(sentence_media_links),
    ]);

    const objects = blobs.map((b) => b.path);
    const objectSet = new Set(objects);
    const pathSet = new Set(items.map((r) => r.storage_path));
    const attachedIds = new Set(topicLinks.map((r) => r.media_id));
    const referencedIds = new Set([
      ...attachedIds,
      ...albumLinks.map((r) => r.media_id),
      ...sentenceLinks.map((r) => r.media_id),
    ]);

    const missing = items.filter((r) => !objectSet.has(r.storage_path));
    const unreferenced = items.filter((r) => !referencedIds.has(r.id));
    const orphanedObjects = objects.filter((o) => !pathSet.has(o));

    res.json({
      checkedAt: new Date().toISOString(),
      totals: {
        items: items.length,
        objects: objects.length,
        missing: missing.length,
        orphanedObjects: orphanedObjects.length,
        unreferenced: unreferenced.length,
        attachedToTopics: items.filter((r) => attachedIds.has(r.id)).length,
      },
      missing: missing.slice(0, 200),
      orphanedObjects: orphanedObjects.slice(0, 200),
      unreferenced: unreferenced.slice(0, 200),
    });
  } catch (err: any) {
    console.error('[library-health] failed:', err);
    res.status(500).json({ error: err?.message || 'Health check failed' });
  }
});
