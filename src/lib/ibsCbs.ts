// IBS e CBS no Simples Nacional em 2027 e 2028: "dentro do DAS" (Simples puro) ou "por fora" (regime regular, o "híbrido").
// Funções puras, sem rede. Estimativa educativa: a decisão é com o contador.
//
// Fontes (conferidas em 24/12/2026):
// - Partilha da CBS e do IBS dentro do DAS: LC 214/2025, Anexos XVIII a XXII (Anexos I a V da LC 123, vigência 1º/1/2027 a
//   31/12/2028), inclusive a regra do ISS limitado a 5% nos Anexos III (acima de 14,92537%) e IV (acima de 12,5%).
//   Em cada faixa, CBS + IBS = PIS + Cofins de 2026 (testado em tests/ibs-cbs.test.ts).
// - Regime regular em 2027: CBS de referência 10,5% (Resolução do Senado 61/2026) menos 0,1 ponto = 10,4%; IBS 0,1%.
// - A empresa que compra do Simples puro só aproveita como crédito a CBS e o IBS que estão dentro do DAS; no "por fora", o crédito é cheio.
// Não cobre: receita acima de R$ 3,6 milhões (6ª faixa: ICMS, ISS e IBS fora do DAS), comércio com ICMS-ST, exportação,
// produtos com alíquota zero ou reduzida específica, crédito de compras de empresas do Simples. Vale só para 2027 e 2028.

import { anexoDaAtividade, aliquotaEfetiva, faixaPara, fatorR, SUBLIMITE, type Anexo, type AtividadeSimples } from "@/lib/simplesNacional";

export const CBS_REGULAR_2027 = 0.104;
export const IBS_REGULAR_2027 = 0.001;
export const IBS_CBS_REGULAR_2027 = CBS_REGULAR_2027 + IBS_REGULAR_2027;

/** % do valor do DAS que é CBS e IBS, faixas 1 a 5 (decimal). */
const PARTILHA: Record<Anexo, { cbs: number[]; ibs: number[] }> = {
  I: { cbs: [0.1533, 0.1533, 0.1533, 0.1533, 0.1533], ibs: [0.0017, 0.0017, 0.0017, 0.0017, 0.0017] },
  II: { cbs: [0.1385, 0.1385, 0.1385, 0.1385, 0.1385], ibs: [0.0015, 0.0015, 0.0015, 0.0015, 0.0015] },
  III: { cbs: [0.1543, 0.1691, 0.1641, 0.1641, 0.1543], ibs: [0.0017, 0.0019, 0.0019, 0.0019, 0.0017] },
  IV: { cbs: [0.2126, 0.2473, 0.2374, 0.2275, 0.2176], ibs: [0.0024, 0.0027, 0.0026, 0.0025, 0.0024] },
  V: { cbs: [0.1696, 0.1696, 0.1795, 0.1894, 0.1696], ibs: [0.0019, 0.0019, 0.0020, 0.0021, 0.0019] },
};
export const PARTILHA_2027 = PARTILHA;

/** ISS limitado a 5%: acima do limite, a parte que passa de 5% é repartida assim (CBS e IBS). */
const TETO_ISS: Partial<Record<Anexo, { acima: number; cbs: number; ibs: number }>> = {
  III: { acima: 0.1492537, cbs: 0.2320, ibs: 0.0026 },
  IV: { acima: 0.125, cbs: 0.3627, ibs: 0.0040 },
};

const r2 = (n: number) => Math.round(n * 100) / 100;
const pos = (n: number) => (Number.isFinite(n) && n > 0 ? n : 0);

/** CBS e IBS como % da receita (decimal), dentro do DAS. `ef` = alíquota efetiva do Simples. */
export function ibsCbsNoDas(anexo: Anexo, faixa: number, ef: number): { cbs: number; ibs: number } {
  const teto = faixa === 5 ? TETO_ISS[anexo] : undefined;
  if (teto && ef > teto.acima) return { cbs: (ef - 0.05) * teto.cbs, ibs: (ef - 0.05) * teto.ibs };
  const p = PARTILHA[anexo];
  return { cbs: ef * p.cbs[faixa - 1], ibs: ef * p.ibs[faixa - 1] };
}

export type Reducao = 0 | 0.3 | 0.6;
export const REDUCAO_LABEL: Record<string, string> = {
  "0": "Não tem redução (a maioria)",
  "0.3": "30% menos: profissão regulamentada com conselho (advogado, engenheiro, contador...)",
  "0.6": "60% menos: saúde, educação e outras da lista da lei",
};

export type EntradaIbsCbs = {
  atividade: AtividadeSimples;
  receitaMes: number;
  rbt12: number;
  folha12?: number;
  /** Compras e despesas do mês com nota de empresas do regime normal (não Simples, não MEI). */
  comprasComCredito: number;
  /** Parte das vendas para empresas que aproveitam o crédito (0 a 1). */
  vendasParaEmpresas: number;
  reducao: Reducao;
};

export type Modelo = { das: number; ibsCbs: number; total: number; creditoCliente: number };
export type ResultadoIbsCbs =
  | { ok: false; motivo: string }
  | {
      ok: true; anexo: Anexo; faixa: number; aliquotaEfetiva: number;
      dentro: Modelo; fora: Modelo & { debito: number; creditoCompras: number; sobraCredito: number };
      diferenca: number;       // fora - dentro (positivo: por fora você paga mais)
      ganhoCliente: number;    // crédito a mais para os clientes no "por fora"
      conselho: "dentro" | "fora" | "depende";
    };

export function compararIbsCbs(e: EntradaIbsCbs): ResultadoIbsCbs {
  const receita = pos(e.receitaMes);
  const rbt12 = pos(e.rbt12) || receita * 12;
  if (receita === 0) return { ok: false, motivo: "Informe quanto vende no mês." };
  if (rbt12 > SUBLIMITE) return { ok: false, motivo: "Acima de R$ 3,6 milhões em 12 meses o IBS, o ICMS e o ISS já são pagos fora do DAS. Essa conta é com o contador." };

  const anexo = anexoDaAtividade(e.atividade, e.atividade === "fator_r" ? fatorR(e.folha12 ?? 0, rbt12) : null);
  const { numero: faixa } = faixaPara(anexo, rbt12, 2027);
  const ef = aliquotaEfetiva(anexo, rbt12, 2027);
  const parte = ibsCbsNoDas(anexo, faixa, ef);
  const vendasPj = Math.min(Math.max(e.vendasParaEmpresas, 0), 1);

  const das = r2(receita * ef);
  const ibsCbsDentro = r2(receita * (parte.cbs + parte.ibs));
  const dentro: Modelo = { das, ibsCbs: ibsCbsDentro, total: das, creditoCliente: r2(ibsCbsDentro * vendasPj) };

  const dasFora = r2(das - ibsCbsDentro);
  const taxa = IBS_CBS_REGULAR_2027 * (1 - e.reducao);
  const debito = r2(receita * taxa);
  const creditoCompras = r2(pos(e.comprasComCredito) * IBS_CBS_REGULAR_2027);
  const apagar = r2(Math.max(debito - creditoCompras, 0));
  const fora = {
    das: dasFora, ibsCbs: apagar, total: r2(dasFora + apagar), creditoCliente: r2(debito * vendasPj),
    debito, creditoCompras, sobraCredito: r2(Math.max(creditoCompras - debito, 0)),
  };

  const diferenca = r2(fora.total - dentro.total);
  const ganhoCliente = r2(fora.creditoCliente - dentro.creditoCliente);
  const conselho = diferenca <= 0 ? "fora" : vendasPj < 0.3 ? "dentro" : "depende";
  return { ok: true, anexo, faixa, aliquotaEfetiva: ef, dentro, fora, diferenca, ganhoCliente, conselho };
}
