DROP TABLE IF EXISTS public.user_licenses;

ALTER TABLE public.topics
  ADD CONSTRAINT topics_status_check CHECK (status IN ('draft', 'published')) NOT VALID;

ALTER TABLE public.topics VALIDATE CONSTRAINT topics_status_check;