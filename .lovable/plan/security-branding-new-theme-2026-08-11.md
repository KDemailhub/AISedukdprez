# Security, Branding & New Theme

## 1. Two-factor authentication (TOTP, optional for all)
- Add a **Security** section in the Settings sheet:
  - "Add authenticator app" → QR code + manual secret, verified with a 6-digit code to complete enrolment.
  - List of enrolled devices with the option to remove one.
- Sign-in flow: after email/password succeeds, if the account has a verified authenticator, show a 6-digit challenge step before the app loads. Google sign-in accounts follow the same challenge if enrolled.
- Admin view: the user list shows a "2FA" badge per user so super-admins can see who is protected, plus a gentle prompt on the admin dashboard for admins who have not enrolled.
- No forced enrolment — enrolment stays self-service, as chosen.

## 2. Access-control audit
A systematic pass across the app to confirm the rules already in place actually hold:
- Every table's row-level rules re-checked against the roles matrix (super-admin, editor, media, uploader, presenter, podcast), including tenant scoping and the per-user course/topic allow-lists added recently.
- Every backend function re-checked for: valid session required, role checked before privileged actions, and no cross-tenant data leakage.
- Frontend gates (auth gate, onboarding gate, role-conditional menus) cross-checked against backend rules so nothing is merely hidden in the UI.
- Storage rules verified for the media bucket paths.
- Findings fixed in place; anything intentionally public recorded in the security memory.

## 3. New theme: "Emerald Prestige"
- Add a theme switcher (Settings → Appearance) offering the current deep-blue theme plus the new one; choice saved per user in the browser.
- Palette: deep emerald backgrounds (`#052e24` / `#064e3b`), tinted surfaces from `#0d7a5f`, soft gold accent `#c9a84c`, warm highlight `#f5f0e0`, with refined emerald→gold gradients and shadows.
- Applied through the existing design tokens so presenter, podcast, canvas, admin and offline exports all inherit it — no per-component colour edits.

## 4. Branding & logo
- Use the uploaded inKD mark everywhere: header, sign-in / request-access screens, onboarding, admin dashboard, presenter and podcast idle screens, offline viewer bundle, and email templates.
- Favicon regenerated from the same mark (square, padded so the wordmark is not stretched); PWA manifest icons updated to match.
- Keep a light-on-dark and dark-on-light treatment so the mark stays legible in both themes.

## 5. Remove all Lovable references
- Rewrite `README.md` as inKD project documentation (no Lovable URLs or instructions).
- Strip Lovable domains from the page security policy in `index.html` and remove the third-party script preconnect, keeping only what the app actually calls.
- Sweep `llms.txt`, `robots.txt`, manifest, offline viewer template, email templates and user-facing fallback text for any remaining mentions.
- Hide the platform badge on the published site.
- Note: the internal backend host domain cannot be renamed, but nothing user-facing will reference it.

## Technical notes
- 2FA uses the built-in auth MFA (TOTP) API: `enroll` / `challenge` / `verify`, with `listFactors` for the badge and assurance level (`aal2`) read from the session — no new tables.
- Theme = a second CSS variable block under a `[data-theme="emerald"]` selector in `index.css`, toggled by a small provider; no Tailwind config changes beyond existing tokens.
- Logo added as a CDN asset pointer for in-app use; favicon copied as a real square PNG into `public/` and referenced from `index.html`.
- Security audit uses the database linter plus a manual policy read per table; fixes ship as migrations.