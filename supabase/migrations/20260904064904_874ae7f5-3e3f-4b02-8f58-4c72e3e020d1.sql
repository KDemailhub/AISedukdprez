
ALTER TABLE public.presentation_steps
  ADD CONSTRAINT presentation_steps_course_kind_ref_key UNIQUE (course_id, kind, ref_id);

CREATE OR REPLACE FUNCTION public.validate_presentation_step_ref()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE ok boolean;
BEGIN
  IF NEW.kind = 'topic' THEN
    SELECT EXISTS(SELECT 1 FROM public.topic_frames f WHERE f.id = NEW.ref_id AND f.course_id = NEW.course_id) INTO ok;
  ELSIF NEW.kind = 'subframe' THEN
    SELECT EXISTS(SELECT 1 FROM public.topic_subframes f WHERE f.id = NEW.ref_id AND f.course_id = NEW.course_id) INTO ok;
  ELSIF NEW.kind = 'free' THEN
    SELECT EXISTS(SELECT 1 FROM public.free_frames f WHERE f.id = NEW.ref_id AND f.course_id = NEW.course_id) INTO ok;
  ELSE
    RAISE EXCEPTION 'presentation_steps.kind must be topic, subframe or free (got %)', NEW.kind;
  END IF;

  IF NOT ok THEN
    RAISE EXCEPTION 'presentation_steps.ref_id % does not exist in this course for kind %', NEW.ref_id, NEW.kind;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_validate_presentation_step_ref
BEFORE INSERT OR UPDATE OF ref_id, kind, course_id ON public.presentation_steps
FOR EACH ROW EXECUTE FUNCTION public.validate_presentation_step_ref();

CREATE OR REPLACE FUNCTION public.cleanup_presentation_steps_for_frame()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE k text;
BEGIN
  k := CASE TG_TABLE_NAME
         WHEN 'topic_frames' THEN 'topic'
         WHEN 'topic_subframes' THEN 'subframe'
         WHEN 'free_frames' THEN 'free'
       END;
  DELETE FROM public.presentation_steps WHERE kind = k AND ref_id = OLD.id;
  RETURN OLD;
END;
$$;

CREATE TRIGGER trg_cleanup_steps_topic_frames
AFTER DELETE ON public.topic_frames
FOR EACH ROW EXECUTE FUNCTION public.cleanup_presentation_steps_for_frame();

CREATE TRIGGER trg_cleanup_steps_topic_subframes
AFTER DELETE ON public.topic_subframes
FOR EACH ROW EXECUTE FUNCTION public.cleanup_presentation_steps_for_frame();

CREATE TRIGGER trg_cleanup_steps_free_frames
AFTER DELETE ON public.free_frames
FOR EACH ROW EXECUTE FUNCTION public.cleanup_presentation_steps_for_frame();
