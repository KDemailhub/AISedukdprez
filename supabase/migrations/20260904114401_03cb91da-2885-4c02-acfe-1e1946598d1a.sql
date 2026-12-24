CREATE OR REPLACE FUNCTION public.legacy_media_to_migrate(_limit integer DEFAULT 40)
RETURNS TABLE (id uuid, user_id uuid, admin_name text, storage_path text, public_url text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT m.id, m.user_id, m.admin_name, m.storage_path, m.public_url
    FROM public.media_items m
   WHERE m.is_deleted = false
     AND NOT EXISTS (
       SELECT 1 FROM storage.objects o
        WHERE o.bucket_id = 'media' AND o.name = m.storage_path
     )
   ORDER BY m.created_at
   LIMIT _limit
$$;

REVOKE ALL ON FUNCTION public.legacy_media_to_migrate(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.legacy_media_to_migrate(integer) TO service_role;

CREATE OR REPLACE FUNCTION public.refresh_media_file_missing()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_flagged integer;
BEGIN
  UPDATE public.media_items m
     SET file_missing = NOT EXISTS (
           SELECT 1 FROM storage.objects o
            WHERE o.bucket_id = 'media' AND o.name = m.storage_path
         ),
         file_missing_checked_at = now();

  SELECT count(*) INTO v_flagged FROM public.media_items WHERE file_missing;
  RETURN v_flagged;
END;
$$;

REVOKE ALL ON FUNCTION public.refresh_media_file_missing() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refresh_media_file_missing() TO service_role;