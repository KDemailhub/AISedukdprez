import crypto from 'node:crypto';
import {
  pgTable,
  text,
  integer,
  doublePrecision,
  boolean,
  jsonb,
  timestamp,
  primaryKey,
  uniqueIndex,
  index,
} from 'drizzle-orm/pg-core';

const uuidId = () => text('id').primaryKey().$defaultFn(() => crypto.randomUUID());
const createdAtCol = () => timestamp('created_at', { withTimezone: true, mode: 'string' }).defaultNow().notNull();
const updatedAtCol = () => timestamp('updated_at', { withTimezone: true, mode: 'string' }).defaultNow().notNull();

// 1. Multi-tenant & Identity
export const tenants = pgTable('tenants', {
  id: uuidId(),
  slug: text('slug').notNull().unique(),
  display_name: text('display_name').notNull(),
  created_at: createdAtCol(),
  updated_at: updatedAtCol(),
});

export const profiles = pgTable('profiles', {
  id: uuidId(),
  user_id: text('user_id').notNull().unique(), // Firebase Auth UID
  email: text('email'),
  display_name: text('display_name'),
  tenant_id: text('tenant_id').references(() => tenants.id, { onDelete: 'set null' }),
  ai_credits_limit: integer('ai_credits_limit'),
  allowed_course_ids: text('allowed_course_ids').array(),
  allowed_topic_ids: text('allowed_topic_ids').array(),
  voice_prefs: jsonb('voice_prefs'),
  access_code_hash: text('access_code_hash'),
  access_code_salt: text('access_code_salt'),
  access_code_updated_at: timestamp('access_code_updated_at', { withTimezone: true, mode: 'string' }),
  access_expires_at: timestamp('access_expires_at', { withTimezone: true, mode: 'string' }),
  access_version: integer('access_version').notNull().default(1),
  created_at: createdAtCol(),
  updated_at: updatedAtCol(),
});

export const user_roles = pgTable(
  'user_roles',
  {
    id: uuidId(),
    user_id: text('user_id').notNull(),
    role: text('role').notNull(), // super_admin | admin | editor | media | uploader | presenter | podcast
    tenant_id: text('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }),
    created_at: createdAtCol(),
  },
  (t) => [index('user_roles_user_id_idx').on(t.user_id)],
);

export const user_tenants = pgTable(
  'user_tenants',
  {
    user_id: text('user_id').notNull(),
    tenant_id: text('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    is_primary: boolean('is_primary').notNull().default(false),
    created_at: createdAtCol(),
  },
  (t) => [primaryKey({ columns: [t.user_id, t.tenant_id] })],
);

export const super_admin_scopes = pgTable(
  'super_admin_scopes',
  {
    user_id: text('user_id').notNull(),
    tenant_id: text('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.user_id, t.tenant_id] })],
);

export const user_resource_access = pgTable(
  'user_resource_access',
  {
    user_id: text('user_id').notNull(),
    resource_type: text('resource_type').notNull(), // course | topic | album | media
    resource_id: text('resource_id').notNull(),
    expires_at: timestamp('expires_at', { withTimezone: true, mode: 'string' }),
    created_at: createdAtCol(),
  },
  (t) => [primaryKey({ columns: [t.user_id, t.resource_type, t.resource_id] })],
);

// 2. Courses & Topics
export const courses = pgTable(
  'courses',
  {
    id: uuidId(),
    user_id: text('user_id').notNull(),
    admin_name: text('admin_name'),
    title: text('title').notNull(),
    description: text('description'),
    background_url: text('background_url'),
    slide_format: text('slide_format').notNull().default('16:9'),
    stage_theme: text('stage_theme').notNull().default('auto'),
    effects_intensity: text('effects_intensity').notNull().default('normal'),
    sort_order: integer('sort_order').notNull().default(0),
    is_deleted: boolean('is_deleted').notNull().default(false),
    deleted_at: timestamp('deleted_at', { withTimezone: true, mode: 'string' }),
    deleted_by: text('deleted_by'),
    created_at: createdAtCol(),
    updated_at: updatedAtCol(),
  },
  (t) => [index('courses_admin_name_idx').on(t.admin_name)],
);

export const course_tenants = pgTable(
  'course_tenants',
  {
    course_id: text('course_id')
      .notNull()
      .references(() => courses.id, { onDelete: 'cascade' }),
    tenant_id: text('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    created_at: createdAtCol(),
  },
  (t) => [primaryKey({ columns: [t.course_id, t.tenant_id] })],
);

export const topics = pgTable(
  'topics',
  {
    id: uuidId(),
    course_id: text('course_id')
      .notNull()
      .references(() => courses.id, { onDelete: 'cascade' }),
    user_id: text('user_id').notNull(),
    admin_name: text('admin_name'),
    title: text('title').notNull(),
    content: text('content'),
    background_url: text('background_url'),
    presenter_notes: text('presenter_notes'),
    podcast_script: text('podcast_script'),
    podcast_mode: boolean('podcast_mode').notNull().default(false),
    podcast_canvas_enabled: boolean('podcast_canvas_enabled').notNull().default(false),
    podcast_regular_enabled: boolean('podcast_regular_enabled').notNull().default(false),
    status: text('status').notNull().default('draft'),
    text_template: text('text_template'),
    sort_order: integer('sort_order').notNull().default(0),
    is_deleted: boolean('is_deleted').notNull().default(false),
    deleted_at: timestamp('deleted_at', { withTimezone: true, mode: 'string' }),
    deleted_by: text('deleted_by'),
    created_at: createdAtCol(),
    updated_at: updatedAtCol(),
  },
  (t) => [index('topics_course_id_idx').on(t.course_id)],
);

export const topic_tenants = pgTable(
  'topic_tenants',
  {
    topic_id: text('topic_id')
      .notNull()
      .references(() => topics.id, { onDelete: 'cascade' }),
    tenant_id: text('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    created_at: createdAtCol(),
  },
  (t) => [primaryKey({ columns: [t.topic_id, t.tenant_id] })],
);

export const topic_revisions = pgTable(
  'topic_revisions',
  {
    id: uuidId(),
    topic_id: text('topic_id').notNull(),
    title: text('title'),
    content: text('content'),
    podcast_script: text('podcast_script'),
    saved_by: text('saved_by'),
    admin_name: text('admin_name'),
    created_at: createdAtCol(),
  },
  (t) => [index('topic_revisions_topic_id_idx').on(t.topic_id)],
);

export const topic_script_translations = pgTable(
  'topic_script_translations',
  {
    id: uuidId(),
    topic_id: text('topic_id')
      .notNull()
      .references(() => topics.id, { onDelete: 'cascade' }),
    language: text('language').notNull(),
    sentences: jsonb('sentences').notNull().default([]),
    human_edited: jsonb('human_edited').notNull().default([]),
    source_fingerprint: text('source_fingerprint').notNull().default(''),
    source_sentence_count: integer('source_sentence_count').notNull().default(0),
    status: text('status').notNull().default('draft'),
    provider: text('provider'),
    updated_by: text('updated_by'),
    admin_name: text('admin_name'),
    created_at: createdAtCol(),
    updated_at: updatedAtCol(),
  },
  (t) => [uniqueIndex('topic_script_translations_topic_lang_idx').on(t.topic_id, t.language)],
);

// 3. Canvas & Presentation
export const course_canvases = pgTable('course_canvases', {
  id: uuidId(),
  course_id: text('course_id')
    .notNull()
    .unique()
    .references(() => courses.id, { onDelete: 'cascade' }),
  admin_name: text('admin_name'),
  background_color: text('background_color'),
  background_fit: text('background_fit').notNull().default('cover'),
  background_url: text('background_url'),
  default_frame_bg: text('default_frame_bg'),
  default_frame_opacity: doublePrecision('default_frame_opacity').notNull().default(0.92),
  default_transition_ms: integer('default_transition_ms').notNull().default(900),
  editor_pan_x: doublePrecision('editor_pan_x').notNull().default(0),
  editor_pan_y: doublePrecision('editor_pan_y').notNull().default(0),
  editor_rotation: doublePrecision('editor_rotation').notNull().default(0),
  editor_zoom: doublePrecision('editor_zoom').notNull().default(1),
  width: doublePrecision('width').notNull().default(4000),
  height: doublePrecision('height').notNull().default(2250),
  parallax_intensity: text('parallax_intensity').notNull().default('subtle'),
  created_at: createdAtCol(),
  updated_at: updatedAtCol(),
});

export const topic_frames = pgTable(
  'topic_frames',
  {
    id: uuidId(),
    course_id: text('course_id')
      .notNull()
      .references(() => courses.id, { onDelete: 'cascade' }),
    topic_id: text('topic_id')
      .notNull()
      .unique()
      .references(() => topics.id, { onDelete: 'cascade' }),
    parent_frame_id: text('parent_frame_id'),
    admin_name: text('admin_name'),
    background_color: text('background_color'),
    background_url: text('background_url'),
    depth: doublePrecision('depth').notNull().default(0),
    enter_transition: text('enter_transition').notNull().default('zoom'),
    width: doublePrecision('width').notNull().default(1280),
    height: doublePrecision('height').notNull().default(720),
    hidden: boolean('hidden').notNull().default(false),
    hold_ms: integer('hold_ms').notNull().default(0),
    opacity: doublePrecision('opacity').notNull().default(1),
    order_index: integer('order_index').notNull().default(0),
    rotation: doublePrecision('rotation').notNull().default(0),
    transparent_card: boolean('transparent_card').notNull().default(false),
    x: doublePrecision('x').notNull().default(0),
    y: doublePrecision('y').notNull().default(0),
    zoom: doublePrecision('zoom').notNull().default(1),
    created_at: createdAtCol(),
    updated_at: updatedAtCol(),
  },
  (t) => [index('topic_frames_course_id_idx').on(t.course_id)],
);

export const topic_subframes = pgTable(
  'topic_subframes',
  {
    id: uuidId(),
    course_id: text('course_id')
      .notNull()
      .references(() => courses.id, { onDelete: 'cascade' }),
    topic_id: text('topic_id')
      .notNull()
      .references(() => topics.id, { onDelete: 'cascade' }),
    parent_subframe_id: text('parent_subframe_id'),
    admin_name: text('admin_name'),
    enter_transition: text('enter_transition').notNull().default('zoom'),
    width: doublePrecision('width').notNull().default(640),
    height: doublePrecision('height').notNull().default(360),
    hold_ms: integer('hold_ms').notNull().default(0),
    label: text('label'),
    order_index: integer('order_index').notNull().default(0),
    rotation: doublePrecision('rotation').notNull().default(0),
    x: doublePrecision('x').notNull().default(0),
    y: doublePrecision('y').notNull().default(0),
    zoom: doublePrecision('zoom').notNull().default(1),
    created_at: createdAtCol(),
    updated_at: updatedAtCol(),
  },
  (t) => [index('topic_subframes_topic_id_idx').on(t.topic_id)],
);

export const free_frames = pgTable(
  'free_frames',
  {
    id: uuidId(),
    course_id: text('course_id')
      .notNull()
      .references(() => courses.id, { onDelete: 'cascade' }),
    admin_name: text('admin_name'),
    background_color: text('background_color'),
    background_url: text('background_url'),
    depth: doublePrecision('depth').notNull().default(0),
    width: doublePrecision('width').notNull().default(1280),
    height: doublePrecision('height').notNull().default(720),
    label: text('label'),
    metadata: jsonb('metadata').notNull().default({}),
    opacity: doublePrecision('opacity').notNull().default(1),
    rotation: doublePrecision('rotation').notNull().default(0),
    x: doublePrecision('x').notNull().default(0),
    y: doublePrecision('y').notNull().default(0),
    zoom: doublePrecision('zoom').notNull().default(1),
    created_at: createdAtCol(),
    updated_at: updatedAtCol(),
  },
  (t) => [index('free_frames_course_id_idx').on(t.course_id)],
);

export const canvas_elements = pgTable(
  'canvas_elements',
  {
    id: uuidId(),
    course_id: text('course_id')
      .notNull()
      .references(() => courses.id, { onDelete: 'cascade' }),
    admin_name: text('admin_name'),
    depth: doublePrecision('depth').notNull().default(0),
    width: doublePrecision('width').notNull().default(300),
    height: doublePrecision('height').notNull().default(180),
    kind: text('kind').notNull().default('rect'),
    label: text('label'),
    order_index: integer('order_index').notNull().default(0),
    rotation: doublePrecision('rotation').notNull().default(0),
    style: jsonb('style').notNull().default({}),
    x: doublePrecision('x').notNull().default(0),
    y: doublePrecision('y').notNull().default(0),
    z: doublePrecision('z').notNull().default(0),
    created_at: createdAtCol(),
    updated_at: updatedAtCol(),
  },
  (t) => [index('canvas_elements_course_id_idx').on(t.course_id)],
);

export const presentation_steps = pgTable(
  'presentation_steps',
  {
    id: uuidId(),
    course_id: text('course_id')
      .notNull()
      .references(() => courses.id, { onDelete: 'cascade' }),
    admin_name: text('admin_name'),
    enter_transition: text('enter_transition').notNull().default('zoom'),
    hidden: boolean('hidden').notNull().default(false),
    hold_ms: integer('hold_ms').notNull().default(0),
    kind: text('kind').notNull(),
    label: text('label'),
    ref_id: text('ref_id').notNull(),
    step_index: integer('step_index').notNull().default(0),
    created_at: createdAtCol(),
    updated_at: updatedAtCol(),
  },
  (t) => [index('presentation_steps_course_id_idx').on(t.course_id)],
);

export const course_templates = pgTable('course_templates', {
  id: uuidId(),
  admin_name: text('admin_name'),
  created_by: text('created_by'),
  name: text('name').notNull(),
  description: text('description'),
  template_data: jsonb('template_data').notNull(),
  created_at: timestamp('created_at', { withTimezone: true, mode: 'string' }).defaultNow(),
});

// 4. Media Library, Folders, Tags & Albums
export const media_items = pgTable(
  'media_items',
  {
    id: uuidId(),
    user_id: text('user_id').notNull(),
    admin_name: text('admin_name'),
    name: text('name').notNull(),
    display_name: text('display_name').notNull(),
    type: text('type').notNull(),
    storage_path: text('storage_path').notNull(),
    public_url: text('public_url'),
    poster_url: text('poster_url'),
    file_size: integer('file_size'),
    width: integer('width'),
    height: integer('height'),
    duration_seconds: doublePrecision('duration_seconds'),
    checksum: text('checksum'),
    file_missing: boolean('file_missing').notNull().default(false),
    file_missing_checked_at: timestamp('file_missing_checked_at', { withTimezone: true, mode: 'string' }),
    metadata: jsonb('metadata'),
    is_deleted: boolean('is_deleted').notNull().default(false),
    deleted_at: timestamp('deleted_at', { withTimezone: true, mode: 'string' }),
    deleted_by: text('deleted_by'),
    created_at: createdAtCol(),
    updated_at: updatedAtCol(),
  },
  (t) => [index('media_items_admin_name_idx').on(t.admin_name)],
);

export const media_tenants = pgTable(
  'media_tenants',
  {
    media_id: text('media_id')
      .notNull()
      .references(() => media_items.id, { onDelete: 'cascade' }),
    tenant_id: text('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    created_at: createdAtCol(),
  },
  (t) => [primaryKey({ columns: [t.media_id, t.tenant_id] })],
);

export const topic_media = pgTable(
  'topic_media',
  {
    id: uuidId(),
    topic_id: text('topic_id')
      .notNull()
      .references(() => topics.id, { onDelete: 'cascade' }),
    media_id: text('media_id')
      .notNull()
      .references(() => media_items.id, { onDelete: 'cascade' }),
    sort_order: integer('sort_order').notNull().default(0),
    created_at: createdAtCol(),
  },
  (t) => [index('topic_media_topic_id_idx').on(t.topic_id)],
);

export const media_folders = pgTable('media_folders', {
  id: uuidId(),
  user_id: text('user_id').notNull(),
  admin_name: text('admin_name'),
  name: text('name').notNull(),
  parent_id: text('parent_id'),
  sort_order: integer('sort_order').notNull().default(0),
  created_at: createdAtCol(),
  updated_at: updatedAtCol(),
});

export const media_folder_items = pgTable('media_folder_items', {
  id: uuidId(),
  folder_id: text('folder_id')
    .notNull()
    .references(() => media_folders.id, { onDelete: 'cascade' }),
  media_id: text('media_id')
    .notNull()
    .references(() => media_items.id, { onDelete: 'cascade' }),
  created_at: createdAtCol(),
});

export const media_tags = pgTable(
  'media_tags',
  {
    id: uuidId(),
    media_id: text('media_id')
      .notNull()
      .references(() => media_items.id, { onDelete: 'cascade' }),
    tag: text('tag').notNull(),
    created_at: createdAtCol(),
  },
  (t) => [index('media_tags_media_id_idx').on(t.media_id)],
);

export const albums = pgTable('albums', {
  id: uuidId(),
  user_id: text('user_id').notNull(),
  admin_name: text('admin_name'),
  name: text('name').notNull(),
  description: text('description'),
  cover_media_id: text('cover_media_id').references(() => media_items.id, { onDelete: 'set null' }),
  created_at: createdAtCol(),
  updated_at: updatedAtCol(),
});

export const album_media = pgTable('album_media', {
  id: uuidId(),
  album_id: text('album_id')
    .notNull()
    .references(() => albums.id, { onDelete: 'cascade' }),
  media_id: text('media_id')
    .notNull()
    .references(() => media_items.id, { onDelete: 'cascade' }),
  sort_order: integer('sort_order').notNull().default(0),
  created_at: createdAtCol(),
});

export const album_tenants = pgTable(
  'album_tenants',
  {
    album_id: text('album_id')
      .notNull()
      .references(() => albums.id, { onDelete: 'cascade' }),
    tenant_id: text('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    created_at: createdAtCol(),
  },
  (t) => [primaryKey({ columns: [t.album_id, t.tenant_id] })],
);

// 5. Podcast & Knowledge Base
export const sentence_media_links = pgTable(
  'sentence_media_links',
  {
    id: uuidId(),
    topic_id: text('topic_id')
      .notNull()
      .references(() => topics.id, { onDelete: 'cascade' }),
    media_id: text('media_id')
      .notNull()
      .references(() => media_items.id, { onDelete: 'cascade' }),
    sentence_index: integer('sentence_index').notNull(),
    sentence_text: text('sentence_text').notNull(),
    created_at: createdAtCol(),
  },
  (t) => [index('sentence_media_links_topic_id_idx').on(t.topic_id)],
);

export const podcast_plays = pgTable('podcast_plays', {
  id: uuidId(),
  course_id: text('course_id').notNull(),
  topic_id: text('topic_id').notNull(),
  played_by: text('played_by'),
  admin_name: text('admin_name'),
  duration_seconds: doublePrecision('duration_seconds'),
  completed: boolean('completed'),
  created_at: timestamp('created_at', { withTimezone: true, mode: 'string' }).defaultNow(),
});

export const knowledge_resources = pgTable('knowledge_resources', {
  id: uuidId(),
  course_id: text('course_id'),
  resource_id: text('resource_id').notNull(),
  resource_type: text('resource_type').notNull(),
  link_url: text('link_url'),
  notes: text('notes'),
  created_by: text('created_by'),
  admin_name: text('admin_name'),
  created_at: createdAtCol(),
});

export const course_kb_links = pgTable('course_kb_links', {
  id: uuidId(),
  course_id: text('course_id').notNull(),
  kb_entry_id: text('kb_entry_id')
    .notNull()
    .references(() => knowledge_resources.id, { onDelete: 'cascade' }),
  linked_by: text('linked_by'),
  linked_at: timestamp('linked_at', { withTimezone: true, mode: 'string' }).defaultNow(),
});

// 6. AI Presets, Usage, Telemetry, Governance & Admin
export const ai_prompt_presets = pgTable('ai_prompt_presets', {
  id: uuidId(),
  name: text('name').notNull(),
  prompt: text('prompt').notNull(),
  scope: text('scope').notNull().default('topic'),
  created_by: text('created_by'),
  admin_name: text('admin_name'),
  created_at: createdAtCol(),
  updated_at: updatedAtCol(),
});

export const ai_usage = pgTable(
  'ai_usage',
  {
    id: uuidId(),
    user_id: text('user_id').notNull(),
    month: text('month').notNull(),
    count: integer('count').notNull().default(0),
    updated_at: updatedAtCol(),
  },
  (t) => [uniqueIndex('ai_usage_user_month_idx').on(t.user_id, t.month)],
);

export const rate_limit = pgTable(
  'rate_limit',
  {
    id: uuidId(),
    user_id: text('user_id').notNull(),
    action: text('action').notNull(),
    count: integer('count').notNull().default(1),
    window_start: timestamp('window_start', { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
  },
  (t) => [index('rate_limit_user_action_idx').on(t.user_id, t.action)],
);

export const app_events = pgTable('app_events', {
  id: uuidId(),
  user_id: text('user_id'),
  admin_name: text('admin_name'),
  event_type: text('event_type').notNull(),
  payload: jsonb('payload'),
  created_at: createdAtCol(),
});

export const client_errors = pgTable('client_errors', {
  id: uuidId(),
  user_id: text('user_id'),
  user_email: text('user_email'),
  tenant_slug: text('tenant_slug'),
  message: text('message').notNull(),
  stack: text('stack'),
  url: text('url'),
  user_agent: text('user_agent'),
  created_at: createdAtCol(),
});

export const audit_log = pgTable('audit_log', {
  id: uuidId(),
  actor_id: text('actor_id'),
  actor_email: text('actor_email'),
  action: text('action').notNull(),
  target_type: text('target_type'),
  target_id: text('target_id'),
  details: jsonb('details'),
  created_at: createdAtCol(),
});

export const access_requests = pgTable('access_requests', {
  id: uuidId(),
  first_name: text('first_name').notNull(),
  last_name: text('last_name').notNull(),
  designation: text('designation'),
  address: text('address'),
  pin_code: text('pin_code'),
  mobile: text('mobile'),
  email: text('email').notNull(),
  status: text('status').notNull().default('pending_otp'),
  otp_hash: text('otp_hash'),
  otp_expires_at: timestamp('otp_expires_at', { withTimezone: true, mode: 'string' }),
  otp_attempts: integer('otp_attempts').notNull().default(0),
  verified_at: timestamp('verified_at', { withTimezone: true, mode: 'string' }),
  reviewer_id: text('reviewer_id'),
  reviewer_notes: text('reviewer_notes'),
  reviewed_at: timestamp('reviewed_at', { withTimezone: true, mode: 'string' }),
  requester_ip: text('requester_ip'),
  verification_method: text('verification_method').notNull().default('email_form'),
  google_uid: text('google_uid'),
  mx_verified: boolean('mx_verified').notNull().default(false),
  created_at: createdAtCol(),
  updated_at: updatedAtCol(),
});

export const email_templates = pgTable('email_templates', {
  id: uuidId(),
  tenant_id: text('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }),
  template_key: text('template_key').notNull(),
  trigger_event: text('trigger_event').notNull(),
  subject: text('subject').notNull(),
  body_html: text('body_html').notNull(),
  body_text: text('body_text'),
  placeholders: jsonb('placeholders').notNull().default([]),
  enabled: boolean('enabled').notNull().default(true),
  updated_by: text('updated_by'),
  created_at: createdAtCol(),
  updated_at: updatedAtCol(),
});

export const email_outbox = pgTable('email_outbox', {
  id: uuidId(),
  tenant_id: text('tenant_id').references(() => tenants.id, { onDelete: 'set null' }),
  template_key: text('template_key').notNull(),
  to_email: text('to_email').notNull(),
  subject: text('subject'),
  body_html: text('body_html'),
  payload: jsonb('payload').notNull().default({}),
  status: text('status').notNull().default('queued'),
  attempts: integer('attempts').notNull().default(0),
  last_error: text('last_error'),
  sent_at: timestamp('sent_at', { withTimezone: true, mode: 'string' }),
  created_at: createdAtCol(),
  updated_at: updatedAtCol(),
});

export const watermark_settings = pgTable('watermark_settings', {
  id: uuidId(),
  tenant_id: text('tenant_id')
    .notNull()
    .unique()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  enabled_existing: boolean('enabled_existing').notNull().default(false),
  enabled_new: boolean('enabled_new').notNull().default(true),
  applied_from: timestamp('applied_from', { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
  caption_text: text('caption_text').notNull().default('inKD'),
  logo_url: text('logo_url'),
  mark_count: integer('mark_count').notNull().default(1),
  opacity: doublePrecision('opacity').notNull().default(0.18),
  pattern: text('pattern').notNull().default('roaming'),
  size_pct: integer('size_pct').notNull().default(14),
  speed_pct: integer('speed_pct').notNull().default(35),
  spotlight_dim_opacity: doublePrecision('spotlight_dim_opacity').notNull().default(0.75),
  spotlight_radius_px: integer('spotlight_radius_px').notNull().default(160),
  updated_by: text('updated_by'),
  created_at: createdAtCol(),
  updated_at: updatedAtCol(),
});

// 7. Persistent Cloud SQL Binary Storage (replaces Supabase Storage bucket)
export const media_blobs = pgTable(
  'media_blobs',
  {
    bucket: text('bucket').notNull(),
    path: text('path').notNull(),
    content_type: text('content_type').notNull().default('application/octet-stream'),
    size_bytes: integer('size_bytes').notNull().default(0),
    data_base64: text('data_base64').notNull(),
    owner_uid: text('owner_uid'),
    created_at: createdAtCol(),
    updated_at: updatedAtCol(),
  },
  (t) => [primaryKey({ columns: [t.bucket, t.path] })],
);
