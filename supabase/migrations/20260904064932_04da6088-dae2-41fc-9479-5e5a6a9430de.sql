
ALTER TABLE public.presentation_steps_backup_20260904 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.presentation_steps_backup_20260904 FROM anon, authenticated;
GRANT ALL ON public.presentation_steps_backup_20260904 TO service_role;

REVOKE ALL ON FUNCTION public.validate_presentation_step_ref() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cleanup_presentation_steps_for_frame() FROM PUBLIC, anon, authenticated;
