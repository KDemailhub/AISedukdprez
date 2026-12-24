DROP POLICY IF EXISTS media_select_tenant_scoped ON storage.objects;

CREATE POLICY media_select_tenant_scoped
ON storage.objects
FOR SELECT
TO authenticated
USING (
  bucket_id = 'media'
  AND (
    public.is_super_admin(auth.uid())
    OR (storage.foldername(name))[1] = public.current_tenant_slug(auth.uid())
    OR EXISTS (
      SELECT 1
      FROM public.tenants t
      JOIN public.user_tenants ut ON ut.tenant_id = t.id
      WHERE ut.user_id = auth.uid()
        AND t.slug = (storage.foldername(name))[1]
    )
    OR EXISTS (
      SELECT 1
      FROM public.media_items m
      WHERE (m.storage_path = storage.objects.name
             OR storage.objects.name LIKE m.storage_path || '.poster.%')
        AND public.can_see_media(auth.uid(), m.id)
    )
  )
);