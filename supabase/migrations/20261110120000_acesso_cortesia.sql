-- Acesso cortesia (Painel do dono). Decisão de 10/11/2026:
--  - O dono libera o app para uma pessoa sem assinatura: VITALÍCIO (só acaba quando o dono encerrar, mesmo se a
--    assinatura do dono acabar) ou MENSAL (vale até a data que o dono escolher).
--  - Não é gestão compartilhada: cada pessoa vê só os próprios dados.
--  - A conta nova é criada pelo servidor; a pessoa recebe um link para criar a PRÓPRIA senha (o dono não sabe a senha).
--  - Escrita só pelo servidor (service role, rota do dono). A pessoa só lê a própria linha (para ver na tela de Planos).

CREATE TABLE IF NOT EXISTS public.access_grants (
    user_id         uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    kind            text NOT NULL CHECK (kind IN ('vitalicio', 'mensal')),
    expires_at      timestamptz,
    -- true = a conta foi criada por este convite (só nesse caso o dono pode gerar link de criar senha, e só enquanto não houver senha).
    created_account boolean NOT NULL DEFAULT false,
    granted_by      uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now(),
    revoked_at      timestamptz,
    CONSTRAINT access_grants_kind_expiry CHECK (
        (kind = 'vitalicio' AND expires_at IS NULL) OR (kind = 'mensal' AND expires_at IS NOT NULL)
    )
);

ALTER TABLE public.access_grants ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.access_grants FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.access_grants TO authenticated;
DROP POLICY IF EXISTS access_grants_select_own ON public.access_grants;
CREATE POLICY access_grants_select_own ON public.access_grants
    FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));

-- Quem entra no app: dono, assinatura valendo, acesso cortesia valendo, ou membro aceito de uma casa cujo dono tem assinatura.
CREATE OR REPLACE FUNCTION public.has_app_access()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles p
     WHERE p.id = auth.uid()
       AND (p.is_admin IS TRUE OR public.subscription_is_live(p.subscription_status::text, p.subscription_expires_at))
  ) OR EXISTS (
    SELECT 1 FROM public.access_grants g
     WHERE g.user_id = auth.uid() AND g.revoked_at IS NULL
       AND (g.expires_at IS NULL OR g.expires_at > now())
  ) OR EXISTS (
    SELECT 1 FROM public.partnerships s JOIN public.profiles o ON o.id = s.owner_id
     WHERE s.partner_id = auth.uid() AND s.status = 'accepted'
       AND public.subscription_is_live(o.subscription_status::text, o.subscription_expires_at)
  );
$$;
REVOKE ALL ON FUNCTION public.has_app_access() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_app_access() TO authenticated;

-- Só para o servidor (service role): achar a conta pelo e-mail, sem gerar link nenhum.
-- has_password = a conta já tem senha (aí o dono NUNCA recebe link para ela: não dá para tomar a conta de ninguém).
CREATE OR REPLACE FUNCTION public.admin_find_user_by_email(p_email text)
RETURNS TABLE (id uuid, has_password boolean, last_sign_in_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, auth, pg_temp AS $$
  SELECT u.id,
         (u.encrypted_password IS NOT NULL AND u.encrypted_password <> ''),
         u.last_sign_in_at
    FROM auth.users u
   WHERE lower(u.email) = lower(btrim(p_email))
   LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.admin_find_user_by_email(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_find_user_by_email(text) TO service_role;

-- Só para o servidor: lista dos acessos cortesia para o Painel do dono.
CREATE OR REPLACE FUNCTION public.admin_list_access_grants()
RETURNS TABLE (user_id uuid, email text, full_name text, kind text, expires_at timestamptz, created_account boolean,
               created_at timestamptz, revoked_at timestamptz, has_password boolean, last_sign_in_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, auth, pg_temp AS $$
  SELECT g.user_id, u.email::text, p.full_name, g.kind, g.expires_at, g.created_account, g.created_at, g.revoked_at,
         (u.encrypted_password IS NOT NULL AND u.encrypted_password <> ''), u.last_sign_in_at
    FROM public.access_grants g
    JOIN auth.users u ON u.id = g.user_id
    LEFT JOIN public.profiles p ON p.id = g.user_id
   ORDER BY (g.revoked_at IS NOT NULL), g.created_at DESC;
$$;
REVOKE ALL ON FUNCTION public.admin_list_access_grants() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_list_access_grants() TO service_role;
