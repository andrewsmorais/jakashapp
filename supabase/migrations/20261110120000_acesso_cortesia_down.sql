-- Desfaz o acesso cortesia: has_app_access volta à regra da migração assinatura_obrigatoria.
CREATE OR REPLACE FUNCTION public.has_app_access()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles p
     WHERE p.id = auth.uid()
       AND (p.is_admin IS TRUE OR public.subscription_is_live(p.subscription_status::text, p.subscription_expires_at))
  ) OR EXISTS (
    SELECT 1 FROM public.partnerships s JOIN public.profiles o ON o.id = s.owner_id
     WHERE s.partner_id = auth.uid() AND s.status = 'accepted'
       AND public.subscription_is_live(o.subscription_status::text, o.subscription_expires_at)
  );
$$;
REVOKE ALL ON FUNCTION public.has_app_access() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_app_access() TO authenticated;

DROP FUNCTION IF EXISTS public.admin_list_access_grants();
DROP FUNCTION IF EXISTS public.admin_find_user_by_email(text);
DROP TABLE IF EXISTS public.access_grants;
