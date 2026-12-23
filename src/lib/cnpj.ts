// Consulta de CNPJ (dados públicos da Receita Federal, via BrasilAPI). Funções puras: a busca fica em /api/cnpj.
import type { MeiActivity } from "@/lib/mei";

export type CnpjData = {
  business_name: string;
  mei_activity: MeiActivity;
  mei_opened_on: string;   // AAAA-MM-DD ou ""
  business_municipio: string;
  business_uf: string;
  business_cep: string;
  business_address: string;
  cnae: string;            // descrição da atividade principal
  situacao: string;        // ex.: ATIVA, BAIXADA
  isMei: boolean | null;   // null = a base não informou
};

const s = (v: unknown, max = 120) => (typeof v === "string" || typeof v === "number" ? String(v).trim().slice(0, max) : "");

/** Atividade do DAS pela divisão do CNAE: 05–33 indústria, 45–47 comércio, o resto serviços. A pessoa confere. */
export function activityFromCnae(cnae: unknown): MeiActivity {
  const code = s(cnae).replace(/\D/g, "");
  if (code.length < 6) return "servicos";
  const div = Number(code.padStart(7, "0").slice(0, 2));
  if (div >= 5 && div <= 33) return "industria";
  if (div >= 45 && div <= 47) return "comercio";
  return "servicos";
}

/** Só os campos que o app usa: sócios, telefone e e-mail da resposta são descartados. */
export function parseCnpj(raw: unknown): CnpjData | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const name = s(r.nome_fantasia) || s(r.razao_social);
  if (!name) return null;
  const opened = s(r.data_inicio_atividade, 10);
  const address = [[s(r.descricao_tipo_de_logradouro), s(r.logradouro)].filter(Boolean).join(" "), s(r.numero), s(r.complemento), s(r.bairro)]
    .filter(Boolean).join(", ").slice(0, 160);
  return {
    business_name: name,
    mei_activity: activityFromCnae(r.cnae_fiscal),
    mei_opened_on: /^\d{4}-\d{2}-\d{2}$/.test(opened) ? opened : "",
    business_municipio: s(r.municipio, 80),
    business_uf: s(r.uf, 2).toUpperCase(),
    business_cep: s(r.cep, 9).replace(/\D/g, ""),
    business_address: address,
    cnae: s(r.cnae_fiscal_descricao, 160),
    situacao: s(r.descricao_situacao_cadastral, 40),
    isMei: typeof r.opcao_pelo_mei === "boolean" ? r.opcao_pelo_mei : null,
  };
}
