CREATE OR REPLACE FUNCTION public.reorder_sequence(_table text, _ids uuid[], _scope_id uuid DEFAULT NULL)
RETURNS integer
LANGUAGE plpgsql
VOLATILE
SET search_path = public
AS $$
DECLARE
  n integer := 0;
  total integer := COALESCE(array_length(_ids, 1), 0);
BEGIN
  IF total = 0 THEN RETURN 0; END IF;

  IF _table = 'topic_frames' THEN
    UPDATE public.topic_frames f SET order_index = x.i - 1
      FROM unnest(_ids) WITH ORDINALITY AS x(id, i) WHERE f.id = x.id;
    GET DIAGNOSTICS n = ROW_COUNT;

  ELSIF _table = 'topic_subframes' THEN
    UPDATE public.topic_subframes f SET order_index = x.i - 1
      FROM unnest(_ids) WITH ORDINALITY AS x(id, i) WHERE f.id = x.id;
    GET DIAGNOSTICS n = ROW_COUNT;

  ELSIF _table = 'presentation_steps' THEN
    UPDATE public.presentation_steps s SET step_index = x.i - 1
      FROM unnest(_ids) WITH ORDINALITY AS x(id, i) WHERE s.id = x.id;
    GET DIAGNOSTICS n = ROW_COUNT;

  ELSIF _table = 'topic_media' THEN
    IF _scope_id IS NULL THEN RAISE EXCEPTION 'reorder_sequence: topic_media needs a topic'; END IF;
    UPDATE public.topic_media tm SET sort_order = x.i - 1
      FROM unnest(_ids) WITH ORDINALITY AS x(id, i)
     WHERE tm.topic_id = _scope_id AND tm.media_id = x.id;
    GET DIAGNOSTICS n = ROW_COUNT;

  ELSIF _table = 'album_media' THEN
    IF _scope_id IS NULL THEN RAISE EXCEPTION 'reorder_sequence: album_media needs an album'; END IF;
    UPDATE public.album_media am SET sort_order = x.i - 1
      FROM unnest(_ids) WITH ORDINALITY AS x(id, i)
     WHERE am.album_id = _scope_id AND am.media_id = x.id;
    GET DIAGNOSTICS n = ROW_COUNT;

  ELSE
    RAISE EXCEPTION 'reorder_sequence: unsupported table %', _table;
  END IF;

  IF n <> total THEN
    RAISE EXCEPTION 'reorder_sequence: only % of % rows could be reordered in % - refusing the whole change', n, total, _table
      USING ERRCODE = '42501';
  END IF;

  RETURN n;
END;
$$;

REVOKE ALL ON FUNCTION public.reorder_sequence(text, uuid[], uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.reorder_sequence(text, uuid[], uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.reorder_sequence(text, uuid[], uuid) TO authenticated, service_role;

COMMENT ON FUNCTION public.reorder_sequence(text, uuid[], uuid) IS
  'Atomic reorder. NOT security definer on purpose: row-level rules apply to the caller. If any row is refused the whole call raises and nothing is written.';