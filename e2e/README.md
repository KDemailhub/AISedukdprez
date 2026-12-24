# Playwright E2E suite

Smoke tests covering the auth gate and basic production-readiness signals
(manifest, robots.txt, llms.txt). These run against a deployed URL or a local
dev server — they do **not** mutate data and do **not** require a logged-in
user.

## Run locally

```bash
bun add -d @playwright/test
bunx playwright install --with-deps chromium

# against local dev
E2E_BASE_URL=http://localhost:8080 bunx playwright test

# against the preview / published URL
E2E_BASE_URL=https://inkd-management.lovable.app bunx playwright test
```

The Lovable sandbox does not run Playwright automatically; this suite is a
deliverable for the production-readiness milestone and can be wired into CI.

## What is covered

- `auth.spec.ts` — the sign-in screen renders and an empty submit is rejected.
- `production-readiness.spec.ts` — manifest, robots.txt, llms.txt are served.

## Extending

Add specs alongside these files. Keep them **read-only** unless you provision a
dedicated test tenant — never run write/delete suites against production data.
