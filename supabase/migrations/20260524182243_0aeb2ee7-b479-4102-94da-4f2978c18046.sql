
-- =====================================================================
-- Production-readiness migration: storage RLS, audit log, rate limiting,
-- realtime, and bootstrap demo content.
-- =====================================================================

-- ---------- 1. Storage RLS on `media` bucket -------------------------
-- Path convention going forward: <tenant_slug>/<user_id>/<filename>
-- Existing legacy paths (no tenant prefix) are still readable because
-- the bucket remains public; only writes are tenant-scoped.

DROP POLICY IF EXISTS "media_insert_tenant_scoped" ON storage.objects;
DROP POLICY IF EXISTS "media_update_tenant_scoped" ON storage.objects;
DROP POLICY IF EXISTS "media_delete_tenant_scoped" ON storage.objects;
DROP POLICY IF EXISTS "media_select_authenticated" ON storage.objects;

CREATE POLICY "media_select_authenticated"
ON storage.objects FOR SELECT
TO authenticated, anon
USING (bucket_id = 'media');

CREATE POLICY "media_insert_tenant_scoped"
ON storage.objects FOR INSERT
TO authenticated
WITH CHECK (
  bucket_id = 'media'
  AND (
    public.is_super_admin(auth.uid())
    OR (
      (storage.foldername(name))[1] = public.current_tenant_slug(auth.uid())
      AND (
        public.has_role(auth.uid(), 'editor'::public.app_role)
        OR public.has_role(auth.uid(), 'media'::public.app_role)
        OR public.has_role(auth.uid(), 'uploader'::public.app_role)
      )
    )
  )
);

CREATE POLICY "media_update_tenant_scoped"
ON storage.objects FOR UPDATE
TO authenticated
USING (
  bucket_id = 'media'
  AND (
    public.is_super_admin(auth.uid())
    OR (
      (storage.foldername(name))[1] = public.current_tenant_slug(auth.uid())
      AND (public.has_role(auth.uid(),'editor'::public.app_role) OR public.has_role(auth.uid(),'media'::public.app_role))
    )
  )
);

CREATE POLICY "media_delete_tenant_scoped"
ON storage.objects FOR DELETE
TO authenticated
USING (
  bucket_id = 'media'
  AND (
    public.is_super_admin(auth.uid())
    OR (
      (storage.foldername(name))[1] = public.current_tenant_slug(auth.uid())
      AND (public.has_role(auth.uid(),'editor'::public.app_role) OR public.has_role(auth.uid(),'media'::public.app_role))
    )
  )
);

-- ---------- 2. Audit log (super-admin readable) ----------------------
CREATE TABLE IF NOT EXISTS public.audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid,
  actor_email text,
  action text NOT NULL,
  target_type text,
  target_id text,
  details jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.audit_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS audit_log_super_select ON public.audit_log;
DROP POLICY IF EXISTS audit_log_authenticated_insert ON public.audit_log;

CREATE POLICY audit_log_super_select ON public.audit_log
FOR SELECT TO authenticated USING (public.is_super_admin(auth.uid()));

-- Inserts come only from edge functions using the service role, which
-- bypasses RLS — but we also allow authenticated callers to log their
-- own actions if needed.
CREATE POLICY audit_log_authenticated_insert ON public.audit_log
FOR INSERT TO authenticated WITH CHECK (actor_id = auth.uid() OR public.is_super_admin(auth.uid()));

CREATE INDEX IF NOT EXISTS idx_audit_log_created ON public.audit_log(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_log_actor ON public.audit_log(actor_id);

-- ---------- 3. Rate-limit table (used by AI edge functions) ----------
CREATE TABLE IF NOT EXISTS public.rate_limit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  action text NOT NULL,
  window_start timestamptz NOT NULL DEFAULT now(),
  count integer NOT NULL DEFAULT 1
);

ALTER TABLE public.rate_limit ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS rate_limit_super_read ON public.rate_limit;
CREATE POLICY rate_limit_super_read ON public.rate_limit
FOR SELECT TO authenticated USING (public.is_super_admin(auth.uid()));

CREATE INDEX IF NOT EXISTS idx_rate_limit_user_action ON public.rate_limit(user_id, action, window_start DESC);

-- Sliding-window helper, callable from edge functions via service role.
CREATE OR REPLACE FUNCTION public.check_rate_limit(
  _uid uuid,
  _action text,
  _max_per_minute integer DEFAULT 30
) RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count integer;
BEGIN
  -- Clean rows older than 1 minute for this user/action.
  DELETE FROM public.rate_limit
   WHERE user_id = _uid AND action = _action AND window_start < now() - interval '1 minute';

  SELECT COALESCE(sum(count),0) INTO v_count
    FROM public.rate_limit
   WHERE user_id = _uid AND action = _action;

  IF v_count >= _max_per_minute THEN
    RETURN false;
  END IF;

  INSERT INTO public.rate_limit (user_id, action) VALUES (_uid, _action);
  RETURN true;
END;
$$;

-- ---------- 4. Realtime: enable on collaborative tables --------------
DO $$
BEGIN
  PERFORM 1 FROM pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename='topics';
  IF NOT FOUND THEN ALTER PUBLICATION supabase_realtime ADD TABLE public.topics; END IF;
  PERFORM 1 FROM pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename='courses';
  IF NOT FOUND THEN ALTER PUBLICATION supabase_realtime ADD TABLE public.courses; END IF;
  PERFORM 1 FROM pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename='media_items';
  IF NOT FOUND THEN ALTER PUBLICATION supabase_realtime ADD TABLE public.media_items; END IF;
END $$;

-- ---------- 5. Demo content for bootstrap super-admin ---------------
-- Creates a sample course with 3 topics in the `inkd` tenant so the
-- first login shows a populated UI instead of an empty editor.
DO $$
DECLARE
  v_uid uuid;
  v_course uuid;
BEGIN
  SELECT user_id INTO v_uid FROM public.profiles
    WHERE email = 'inkd@kdx.8shield.net' LIMIT 1;
  IF v_uid IS NULL THEN RETURN; END IF;

  -- Only seed if the tenant has fewer than 2 courses (avoid clobbering real data).
  IF (SELECT count(*) FROM public.courses WHERE admin_name='inkd') >= 2 THEN RETURN; END IF;

  INSERT INTO public.courses (user_id, title, description, sort_order, admin_name)
  VALUES (v_uid, 'Welcome to inKD', 'Sample course — explore the editor, presenter, and podcast modes. Delete this anytime.', 0, 'inkd')
  RETURNING id INTO v_course;

  INSERT INTO public.topics (user_id, course_id, title, content, sort_order, admin_name, status)
  VALUES
    (v_uid, v_course, 'Getting started',
     '<h2>Welcome 👋</h2><p>inKD is your course creation, presentation and podcast platform. Use the tabs above to switch between <b>Editor</b>, <b>Library</b>, <b>Gallery</b>, <b>Presenter</b> and <b>Podcast</b> modes.</p>',
     0, 'inkd', 'published'),
    (v_uid, v_course, 'Add your media',
     '<h2>Build your library</h2><p>Open the <b>Media Library</b> tab to upload images, videos and documents. Tag them, group them into folders, then drag them onto topics like this one.</p>',
     1, 'inkd', 'published'),
    (v_uid, v_course, 'Present & record',
     '<h2>Go live</h2><p>Use <b>Presenter</b> for fullscreen delivery with drawing tools, or <b>Podcast</b> mode to narrate with TTS and link media to each sentence.</p>',
     2, 'inkd', 'published');
END $$;
