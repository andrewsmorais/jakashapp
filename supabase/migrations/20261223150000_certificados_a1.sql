-- Cofre do certificado digital A1 (para assinar notas fiscais). Decisão de 23/12/2026:
--  - A chave privada é cifrada no servidor ANTES de chegar aqui (AES-256-GCM, uma chave por certificado, embrulhada
--    pela chave-mestra CERT_MASTER_KEY, que só existe na Vercel). Quem copiar o banco não consegue usar o certificado.
--  - A senha do arquivo .pfx nunca é guardada.
--  - Nenhum usuário lê estas tabelas, nem a própria linha: só o servidor (service role). A tela recebe só os dados públicos.
CREATE TABLE IF NOT EXISTS public.company_certificates (
    user_id     uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    cnpj        text NOT NULL CHECK (cnpj ~ '^[0-9A-Z]{12}[0-9]{2}$'),
    holder      text NOT NULL,
    issuer      text NOT NULL,
    fingerprint text NOT NULL,
    not_before  timestamptz NOT NULL,
    not_after   timestamptz NOT NULL,
    key_id      text NOT NULL,
    wrapped_key text NOT NULL,
    sealed      text NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now()
);

-- Registro de uso do cofre (sem segredo nenhum). Serve também para limitar tentativas de senha.
CREATE TABLE IF NOT EXISTS public.certificate_events (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id     uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    action      text NOT NULL CHECK (action IN ('tentativa', 'guardado', 'apagado', 'usado')),
    fingerprint text,
    created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS certificate_events_user_time ON public.certificate_events (user_id, created_at DESC);

ALTER TABLE public.company_certificates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.certificate_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.company_certificates FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.certificate_events FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.company_certificates TO service_role;
GRANT SELECT, INSERT ON public.certificate_events TO service_role;
