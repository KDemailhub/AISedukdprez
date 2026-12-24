# inKD

inKD is a multi-tenant course creation, presentation, podcast and knowledge platform.
It combines a Prezi-style cinematic canvas, a media library with tagging and albums,
podcast narration, an AI knowledge assistant, and role-based administration.

## Modules

- **Course editor** — courses, topics, rich text content, templates, revisions and undo/redo.
- **Media library** — uploads, folders, tags, albums, deduplication, EXIF metadata, soft delete.
- **Presenter** — regular and cinematic (canvas) modes, drawing, spotlight, laser, offline export.
- **Podcast** — narrated topic playback with linked media and watermarking.
- **Gallery** — album slideshows and media browsing.
- **Administration** — tenants, users, roles, access scopes, watermarks, email templates, telemetry.

## Access model

Authentication is email/password or Google sign-in, with optional TOTP two-factor
authentication. Authorisation is role-based (`super_admin`, `editor`, `media`,
`uploader`, `presenter`, `podcast`) and every record is tenant-scoped and enforced
by database row-level security.

## Tech stack

Vite, React, TypeScript, Tailwind CSS, shadcn/ui, and a managed Postgres backend with
authentication, storage and serverless functions.

## Local development

```sh
npm install
npm run dev
```

Other scripts:

```sh
npm run build        # production build
npm run test         # unit tests
npx playwright test  # end-to-end smoke tests
```

## Deployment

The application is built as a static bundle plus serverless backend functions and is
published from the project workspace.
