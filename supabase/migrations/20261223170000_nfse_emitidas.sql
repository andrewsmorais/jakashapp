-- Notas de serviço (NFS-e Nacional) emitidas pelo próprio Jakash, com o certificado A1 do cofre. Decisão de 23/12/2026:
--  - Escrita só pelo servidor (service role), depois de assinar e enviar à Sefin Nacional. A pessoa só lê as próprias notas.
--  - A linha nasce "enviando" ANTES do envio, para reservar o número da DPS (único por conta, ambiente e série).
--  - "sem_resposta" = o envio caiu sem resposta: a nota pode ter sido gerada. A tela manda conferir antes de emitir de novo.
--  - "substituida" = trocada por uma nota corrigida (a nova aponta para a antiga em "substitui"). Quem cancela a antiga é a Sefin.
CREATE TABLE IF NOT EXISTS public.mei_nfse (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id       uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    ambiente      text NOT NULL CHECK (ambiente IN ('1', '2')),
    serie         text NOT NULL CHECK (serie ~ '^[0-9]{1,5}$'),
    n_dps         bigint NOT NULL CHECK (n_dps BETWEEN 1 AND 999999999999999),
    id_dps        text NOT NULL CHECK (id_dps ~ '^DPS[0-9]{42}$'),
    status        text NOT NULL CHECK (status IN ('enviando', 'autorizada', 'rejeitada', 'sem_resposta', 'cancelada', 'substituida')),
    chave         text CHECK (chave ~ '^[0-9]{50}$'),
    n_nfse        text CHECK (n_nfse ~ '^[0-9]{1,13}$'),
    valor         numeric(15,2) NOT NULL CHECK (valor > 0),
    tomador_nome  text CHECK (char_length(tomador_nome) <= 300),
    tomador_doc   text CHECK (tomador_doc ~ '^[0-9]{11}$|^[0-9]{14}$'),
    descricao     text NOT NULL CHECK (char_length(descricao) <= 2000),
    competencia   date NOT NULL,
    substitui     uuid REFERENCES public.mei_nfse(id) ON DELETE SET NULL CHECK (substitui <> id),
    erros         jsonb,
    xml_dps       text,
    xml_nfse      text,
    xml_cancel    text,
    created_at    timestamptz NOT NULL DEFAULT now(),
    updated_at    timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, ambiente, serie, n_dps),
    UNIQUE (ambiente, id_dps)
);
CREATE INDEX IF NOT EXISTS mei_nfse_user_time ON public.mei_nfse (user_id, created_at DESC);
-- Uma nota só pode ter uma troca valendo ou em andamento.
CREATE UNIQUE INDEX IF NOT EXISTS mei_nfse_substitui_viva ON public.mei_nfse (substitui) WHERE substitui IS NOT NULL AND status <> 'rejeitada';

ALTER TABLE public.mei_nfse ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mei_nfse FROM PUBLIC, anon, authenticated;
GRANT SELECT (id, ambiente, serie, n_dps, status, chave, n_nfse, valor, tomador_nome, competencia, erros, created_at, updated_at, substitui) ON public.mei_nfse TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.mei_nfse TO service_role;
DROP POLICY IF EXISTS mei_nfse_select_own ON public.mei_nfse;
CREATE POLICY mei_nfse_select_own ON public.mei_nfse FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
