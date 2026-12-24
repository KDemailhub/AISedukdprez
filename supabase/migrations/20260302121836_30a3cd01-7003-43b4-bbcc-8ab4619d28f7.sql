
-- Soft-delete columns for media_items
ALTER TABLE media_items ADD COLUMN is_deleted boolean NOT NULL DEFAULT false;
ALTER TABLE media_items ADD COLUMN deleted_at timestamptz;
ALTER TABLE media_items ADD COLUMN deleted_by text;

-- Soft-delete columns for courses
ALTER TABLE courses ADD COLUMN is_deleted boolean NOT NULL DEFAULT false;
ALTER TABLE courses ADD COLUMN deleted_at timestamptz;
ALTER TABLE courses ADD COLUMN deleted_by text;

-- Soft-delete columns for topics
ALTER TABLE topics ADD COLUMN is_deleted boolean NOT NULL DEFAULT false;
ALTER TABLE topics ADD COLUMN deleted_at timestamptz;
ALTER TABLE topics ADD COLUMN deleted_by text;
