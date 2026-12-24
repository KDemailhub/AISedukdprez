
-- Fix PDF uploads: allow 'document' type
ALTER TABLE media_items DROP CONSTRAINT IF EXISTS media_items_type_check;
ALTER TABLE media_items ADD CONSTRAINT media_items_type_check 
  CHECK (type = ANY (ARRAY['image', 'video', 'document']));

-- Support B2 public URLs
ALTER TABLE media_items ADD COLUMN IF NOT EXISTS public_url text DEFAULT NULL;

-- Support link resources in knowledge base
ALTER TABLE knowledge_resources ADD COLUMN IF NOT EXISTS link_url text DEFAULT NULL;
