// Calculadora do Simples Nacional (funções puras, sem rede e sem banco). Conteúdo educativo: confira com o contador.
//
// Tabelas: Anexos I a V da Lei Complementar 123/2006, na redação da LC 155/2016 (as mesmas em 2026; conferidas em 23/12/2026
// com Conta Azul, Agilize e Contabilivre). Alíquota efetiva = (RBT12 × alíquota nominal − parcela a deduzir) ÷ RBT12.
// Fator R = folha de salários dos últimos 12 meses (inclui pró-labore e encargos) ÷ RBT12: ≥ 28% vai para o Anexo III, senão Anexo V.
// Não cobre: sublimite de R$ 3,6 milhões (ICMS e ISS pagos fora do DAS), receitas com ICMS-ST ou monofásico, exportação,
// nem a partilha do IBS/CBS que entra no DAS a partir de 2027 (essa fica em ibsCbs.ts). Esses casos aparecem como aviso.
// A partir de 2027 (LC 214/2025, Anexos XVIII a XXII, vigência 2027 e 2028) só muda a alíquota nominal da 6ª faixa:
// I 18,9%, II 29,9%, III e IV 32,9%, V 30,4%. Para 2029 em diante, conferir de novo.

export type Anexo = "I" | "II" | "III" | "IV" | "V";
export type Faixa = { ate: number; aliquota: number; deduzir: number };

export const SIMPLES_TETO = 4_800_000;
export const SUBLIMITE = 3_600_000;
export const FATOR_R_MIN = 0.28;

const LIMITES = [180_000, 360_000, 720_000, 1_800_000, 3_600_000, 4_800_000];
const tabela = (rows: [number, number][]): Faixa[] => rows.map(([aliquota, deduzir], i) => ({ ate: LIMITES[i], aliquota, deduzir }));

export const ANEXOS: Record<Anexo, { nome: string; exemplo: string; faixas: Faixa[] }> = {
  I: { nome: "Anexo I — Comércio", exemplo: "lojas, revenda, e-commerce", faixas: tabela([[0.04, 0], [0.073, 5_940], [0.095, 13_860], [0.107, 22_500], [0.143, 87_300], [0.19, 378_000]]) },
  II: { nome: "Anexo II — Indústria", exemplo: "fabricação própria", faixas: tabela([[0.045, 0], [0.078, 5_940], [0.10, 13_860], [0.112, 22_500], [0.147, 85_500], [0.30, 720_000]]) },
  III: { nome: "Anexo III — Serviços", exemplo: "manutenção, academias, agências de viagem, e serviços com Fator R de 28% ou mais", faixas: tabela([[0.06, 0], [0.112, 9_360], [0.135, 17_640], [0.16, 35_640], [0.21, 125_640], [0.33, 648_000]]) },
  IV: { nome: "Anexo IV — Serviços (INSS patronal à parte)", exemplo: "limpeza, vigilância, obras, advocacia", faixas: tabela([[0.045, 0], [0.09, 8_100], [0.102, 12_420], [0.14, 39_780], [0.22, 183_780], [0.33, 828_000]]) },
  V: { nome: "Anexo V — Serviços intelectuais", exemplo: "TI, engenharia, publicidade, consultoria, com Fator R abaixo de 28%", faixas: tabela([[0.155, 0], [0.18, 4_500], [0.195, 9_900], [0.205, 17_100], [0.23, 62_100], [0.305, 540_000]]) },
};

/** Atividade escolhida na calculadora. "fator_r" = serviço que fica no III ou no V conforme o Fator R. */
export type AtividadeSimples = "comercio" | "industria" | "servicos_iii" | "servicos_iv" | "fator_r";
export const ATIVIDADE_LABEL: Record<AtividadeSimples, string> = {
  comercio: "Comércio (Anexo I)",
  industria: "Indústria (Anexo II)",
  servicos_iii: "Serviços em geral (Anexo III)",
  servicos_iv: "Limpeza, vigilância, obras, advocacia (Anexo IV)",
  fator_r: "TI, engenharia, consultoria, publicidade... (Anexo III ou V, pelo Fator R)",
};

const SEXTA_2027: Record<Anexo, number> = { I: 0.189, II: 0.299, III: 0.329, IV: 0.329, V: 0.304 };
const anoAtual = () => Number(new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric" }).format(new Date()));

/** Faixas do anexo no ano (só a 6ª faixa muda a partir de 2027). */
export function faixasDoAno(anexo: Anexo, ano: number = anoAtual()): Faixa[] {
  const f = ANEXOS[anexo].faixas;
  return ano >= 2027 ? [...f.slice(0, 5), { ...f[5], aliquota: SEXTA_2027[anexo] }] : f;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const pos = (n: number) => (Number.isFinite(n) && n > 0 ? n : 0);

/** Faixa (1 a 6) e dados da tabela para a receita dos últimos 12 meses. Acima do teto, usa a 6ª faixa e marca `foraDoSimples`. */
export function faixaPara(anexo: Anexo, rbt12: number, ano?: number): { numero: number; faixa: Faixa; foraDoSimples: boolean } {
  const r = pos(rbt12);
  const faixas = faixasDoAno(anexo, ano);
  const i = faixas.findIndex((f) => r <= f.ate);
  return i === -1 ? { numero: 6, faixa: faixas[5], foraDoSimples: true } : { numero: i + 1, faixa: faixas[i], foraDoSimples: false };
}

/** Alíquota efetiva (decimal). Na 1ª faixa (ou sem receita) é a própria alíquota nominal. */
export function aliquotaEfetiva(anexo: Anexo, rbt12: number, ano?: number): number {
  const r = pos(rbt12);
  const { faixa } = faixaPara(anexo, r, ano);
  if (r === 0) return faixa.aliquota;
  return Math.max((r * faixa.aliquota - faixa.deduzir) / r, 0);
}

/** Fator R (decimal) ou null sem receita. */
export function fatorR(folha12: number, rbt12: number): number | null {
  const r = pos(rbt12);
  return r === 0 ? null : pos(folha12) / r;
}

export function anexoDaAtividade(atividade: AtividadeSimples, fator: number | null): Anexo {
  if (atividade === "comercio") return "I";
  if (atividade === "industria") return "II";
  if (atividade === "servicos_iii") return "III";
  if (atividade === "servicos_iv") return "IV";
  return fator !== null && fator >= FATOR_R_MIN ? "III" : "V";
}

/**
 * Receita dos últimos 12 meses para achar a faixa. Empresa com menos de 12 meses: no 1º mês, receita do mês × 12;
 * depois, média dos meses anteriores × 12 (LC 123, art. 18, §§ 1º e 2º).
 * `anteriores` = receitas dos meses ANTES do mês do cálculo, do mais antigo ao mais recente (só os meses de atividade).
 */
export function rbt12Para(anteriores: number[], receitaMes: number): { rbt12: number; proporcional: boolean } {
  const meses = anteriores.slice(-12);
  if (meses.length >= 12) return { rbt12: r2(meses.reduce((s, v) => s + pos(v), 0)), proporcional: false };
  if (meses.length === 0) return { rbt12: r2(pos(receitaMes) * 12), proporcional: true };
  return { rbt12: r2((meses.reduce((s, v) => s + pos(v), 0) / meses.length) * 12), proporcional: true };
}

export type ResultadoSimples = {
  anexo: Anexo;
  faixa: number;
  aliquotaNominal: number;
  deduzir: number;
  aliquotaEfetiva: number;
  impostoMes: number;
  fatorR: number | null;
  avisos: string[];
  /** Só para "fator_r" no Anexo V: folha anual que levaria ao Anexo III e quanto o DAS do mês cairia. */
  dicaFatorR: { folhaNecessaria: number; faltaFolha: number; impostoNoIII: number; economiaMes: number } | null;
};

/** Imposto do mês no Simples Nacional. */
export function calcularSimples(input: { atividade: AtividadeSimples; rbt12: number; receitaMes: number; folha12?: number; ano?: number }): ResultadoSimples {
  const rbt12 = pos(input.rbt12);
  const receitaMes = pos(input.receitaMes);
  const fator = input.atividade === "fator_r" ? fatorR(input.folha12 ?? 0, rbt12) : null;
  const anexo = anexoDaAtividade(input.atividade, fator);
  const fx = faixaPara(anexo, rbt12, input.ano);
  const ef = aliquotaEfetiva(anexo, rbt12, input.ano);
  const impostoMes = r2(receitaMes * ef);

  const avisos: string[] = [];
  if (fx.foraDoSimples) avisos.push("Receita acima de R$ 4,8 milhões em 12 meses: a empresa sai do Simples Nacional. Fale com o contador.");
  else if (rbt12 > SUBLIMITE) avisos.push("Receita acima de R$ 3,6 milhões: ICMS e ISS passam a ser pagos fora do DAS. Este cálculo não inclui isso.");
  if (input.atividade === "fator_r" && fator === null) avisos.push("Sem receita nos 12 meses não dá para calcular o Fator R: usamos o Anexo V.");

  let dicaFatorR: ResultadoSimples["dicaFatorR"] = null;
  if (input.atividade === "fator_r" && anexo === "V" && rbt12 > 0) {
    const folhaNecessaria = r2(rbt12 * FATOR_R_MIN);
    const impostoNoIII = r2(receitaMes * aliquotaEfetiva("III", rbt12, input.ano));
    dicaFatorR = { folhaNecessaria, faltaFolha: r2(Math.max(folhaNecessaria - pos(input.folha12 ?? 0), 0)), impostoNoIII, economiaMes: r2(impostoMes - impostoNoIII) };
  }

  return { anexo, faixa: fx.numero, aliquotaNominal: fx.faixa.aliquota, deduzir: fx.faixa.deduzir, aliquotaEfetiva: ef, impostoMes, fatorR: fator, avisos, dicaFatorR };
}

/** Atividade do Simples que mais se parece com a do MEI (para a comparação "e se eu saísse do MEI?"). */
export function atividadeDoMei(activity: "comercio" | "industria" | "servicos" | "comercio_servicos"): AtividadeSimples {
  if (activity === "industria") return "industria";
  if (activity === "servicos") return "servicos_iii";
  return "comercio";
}

/** Imposto estimado no Simples para um ano inteiro com a receita anual informada (mesma alíquota efetiva o ano todo). */
export function simplesAnual(atividade: AtividadeSimples, receitaAno: number, folha12 = 0): { imposto: number; aliquotaEfetiva: number; anexo: Anexo } {
  const r = calcularSimples({ atividade, rbt12: receitaAno, receitaMes: receitaAno, folha12 });
  return { imposto: r.impostoMes, aliquotaEfetiva: r.aliquotaEfetiva, anexo: r.anexo };
}
