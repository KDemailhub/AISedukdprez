
-- AI usage tracking for server-side credit gating
CREATE TABLE IF NOT EXISTS public.ai_usage (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  month text NOT NULL,
  count integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, month)
);

ALTER TABLE public.ai_usage ENABLE ROW LEVEL SECURITY;

CREATE POLICY ai_usage_self_select ON public.ai_usage
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_super_admin(auth.uid()));

CREATE POLICY ai_usage_admin_write ON public.ai_usage
  FOR ALL TO authenticated
  USING (public.is_super_admin(auth.uid()))
  WITH CHECK (public.is_super_admin(auth.uid()));

CREATE INDEX IF NOT EXISTS idx_ai_usage_user_month ON public.ai_usage(user_id, month);

-- Server-side credit gate: increments counter and returns false if over limit
CREATE OR REPLACE FUNCTION public.check_and_increment_ai_usage(_uid uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_month text := to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM');
  v_limit int;
  v_count int;
BEGIN
  SELECT ai_credits_limit INTO v_limit FROM public.profiles WHERE user_id = _uid;

  INSERT INTO public.ai_usage (user_id, month, count)
  VALUES (_uid, v_month, 0)
  ON CONFLICT (user_id, month) DO NOTHING;

  SELECT count INTO v_count FROM public.ai_usage WHERE user_id = _uid AND month = v_month;

  IF v_limit IS NOT NULL AND v_count >= v_limit THEN
    RETURN jsonb_build_object('allowed', false, 'used', v_count, 'limit', v_limit);
  END IF;

  UPDATE public.ai_usage SET count = count + 1, updated_at = now()
    WHERE user_id = _uid AND month = v_month;

  RETURN jsonb_build_object('allowed', true, 'used', v_count + 1, 'limit', v_limit);
END;
$$;

-- Useful indexes for hot query paths
CREATE INDEX IF NOT EXISTS idx_topics_course_sort ON public.topics(course_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_media_items_admin_deleted ON public.media_items(admin_name, is_deleted);
CREATE INDEX IF NOT EXISTS idx_podcast_plays_topic_created ON public.podcast_plays(topic_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_user_roles_user ON public.user_roles(user_id);
