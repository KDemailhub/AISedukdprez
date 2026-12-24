# Make admin email templates actually deliver

## Confirmed status

- `info.edu.inkd.snaponbraces.com` is verified and is this project's sender domain.
- The snaponbraces project uses `info.inkd.snaponbraces.com` — a separate verified domain with its own delegation. Nothing here touches it.
- OTP and access-granted emails already send for real.
- The admin Email Templates panel and the older send function only write rows into an outbox table — nothing is ever delivered.

## What changes

The admin-managed templates (stored in the database, edited in the admin panel) will be sent through the verified sender instead of being queued and forgotten.

1. Rewrite the send function so that, after resolving and rendering the database template, it sends the message through the managed email service and records the outcome.
2. The outbox row becomes a delivery log rather than a pending queue: status is `sent` on success, `failed` with the error on failure, and `suppressed` when the recipient is blocked (bounced/complained/unsubscribed) — a normal outcome, not an error.
3. Admin panel: the "Send test" button reports the real result ("Sent", "Recipient suppressed", or the failure reason) instead of always saying "Queued". The recent-list heading changes from "Recent outbox" to "Recent sends", and statuses render accordingly.
4. Keep template rendering exactly as-is (`{{name}}` placeholders, tenant-specific template preferred over global, disabled templates skipped) — a disabled template now returns a clear "template disabled" result rather than silently queuing a placeholder subject.

## Not changing

- No new tables, queues, or cron jobs.
- No unsubscribe page or link — that is handled by the email service.
- The OTP and access-granted flows stay as they are.
- No DNS changes anywhere, so the snaponbraces sender is untouched.

## Technical notes

- `supabase/functions/send-transactional-email/index.ts` will import `sendLovableEmail` from the shared email helper path used by the existing templates, reusing the same `SITE_NAME` / sender-domain constants rather than re-declaring them; the constants move into a small shared config module so both call sites agree.
- Because these templates are raw HTML from the database rather than React Email components, this function sends HTML directly instead of going through `sendTemplateEmail`; a plain-text fallback is derived by stripping tags.
- Idempotency key derives from the outbox row id, so retries do not duplicate.
- Caller authorisation is tightened: only a super-admin may invoke it, checked server-side via the roles table (today any authenticated user can).
- `EmailAPIError` codes are branched: `recipient_suppressed` → suppressed, HTTP 429 → surfaced as rate-limited with the retry delay, everything else → failed with the message stored on the row.
