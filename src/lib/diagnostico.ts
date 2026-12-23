// Diagnóstico do negócio: regras fixas (sem IA, sem rede). Responde "sou MEI ou Simples?", "preciso emitir nota?" e
// "o que falta para estar certinho?". É orientação geral, não substitui contador.
// Fontes (conferidas em 23/12/2026):
//  - Requisitos, obrigações e excesso de receita: Perguntas e Respostas MEI e Simei (Receita Federal).
//  - Teto e empregados a partir de 2027: Lei Complementar 238/2026 (Planalto).
//  - Nota para pessoa física a partir de 2027 (DASN-Simei pode valer como documento): Decreto 13.140/2026 e Resolução CGSN 195/2026.
//  - Nanoempreendedor: Secom, "Reforma Tributária: entenda as regras que passam a valer a partir de 2027".
import { meiCeiling } from "@/lib/mei";
import { computeDas, type DasActivity } from "@/lib/meiConstants";

export type Ocupacao = { id: string; nome: string; mei: boolean };
// Só ocupações muito comuns, em que não há dúvida. O resto cai em "outra": a lista oficial (Anexo XI) tem centenas.
export const OCUPACOES: Ocupacao[] = [
  { id: "beleza", nome: "Manicure, cabeleireiro(a), barbeiro ou maquiador(a)", mei: true },
  { id: "loja", nome: "Venda de roupas, cosméticos ou outros produtos", mei: true },
  { id: "comida", nome: "Doces, bolos, salgados ou marmitas", mei: true },
  { id: "obra", nome: "Pedreiro, pintor, eletricista ou encanador", mei: true },
  { id: "costura", nome: "Costureira ou alfaiate", mei: true },
  { id: "motorista", nome: "Motorista de aplicativo ou motoboy", mei: true },
  { id: "casa", nome: "Diarista ou jardineiro(a)", mei: true },
  { id: "foto", nome: "Fotógrafo(a) ou professor(a) particular", mei: true },
  { id: "regulamentada", nome: "Médico, dentista, advogado, engenheiro, psicólogo, contador ou arquiteto", mei: false },
  { id: "programador", nome: "Programador(a) / desenvolvimento de software", mei: false },
  { id: "outra", nome: "Outra atividade", mei: true },
];

export type Vende = "servico" | "produto" | "ambos";
export type Clientes = "pf" | "pj" | "ambos";
export type Respostas = {
  temCnpj: boolean;
  ocupacao: string;
  vende: Vende;
  faturamentoMes: number;
  empregados: number;
  outraEmpresa: boolean; // sócio, titular ou administrador de outra empresa, ou vai ter sócio
  filial: boolean;
  clientes: Clientes;
};

export type Regime = "mei" | "me" | "epp" | "fora_simples";
export type Passo = { titulo: string; texto: string };
export type Diagnostico = {
  regime: Regime;
  titulo: string;
  resumo: string;
  motivos: string[];   // por que não pode ser MEI (vazio quando pode)
  anual: number;
  teto: number;
  das: number | null;  // só MEI
  nota: Passo[];
  passos: Passo[];
  avisos: string[];
};

const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: n % 1 ? 2 : 0 });
const dasActivity = (v: Vende): DasActivity => (v === "servico" ? "servicos" : v === "produto" ? "comercio" : "comercio_servicos");

export function diagnosticar(r: Respostas, today: string): Diagnostico {
  const year = Number(today.slice(0, 4));
  const anual = Math.round(Math.max(r.faturamentoMes, 0) * 12 * 100) / 100;
  const teto = meiCeiling(year);
  const proximoTeto = meiCeiling(year + 1);
  const maxEmpregados = year >= 2027 ? 2 : 1;
  const ocupacao = OCUPACOES.find((o) => o.id === r.ocupacao) ?? OCUPACOES[OCUPACOES.length - 1];

  const motivos: string[] = [];
  if (!ocupacao.mei) motivos.push("Sua atividade não está na lista de ocupações permitidas para MEI.");
  if (anual > teto) motivos.push(`No ritmo informado você fatura ${brl(anual)} por ano, acima do teto de ${brl(teto)} de ${year}.`);
  if (r.empregados > maxEmpregados) motivos.push(`Em ${year} o MEI pode ter no máximo ${maxEmpregados} empregado${maxEmpregados > 1 ? "s" : ""}.`);
  if (r.outraEmpresa) motivos.push("O MEI não pode ter sócio nem ser sócio, dono ou administrador de outra empresa.");
  if (r.filial) motivos.push("O MEI só pode ter um endereço de funcionamento (sem filial).");

  const regime: Regime = motivos.length === 0 ? "mei" : anual > 4_800_000 ? "fora_simples" : anual > 360_000 ? "epp" : "me";
  const das = regime === "mei" ? computeDas(dasActivity(r.vende), year) : null;

  const titulo = { mei: "Pelas respostas, você pode ser MEI", me: "Seu caso é de Microempresa (ME)", epp: "Seu caso é de Empresa de Pequeno Porte (EPP)", fora_simples: "Seu faturamento passa do Simples Nacional" }[regime];
  const resumo = {
    mei: `Você paga um boleto fixo por mês (DAS), hoje cerca de ${brl(das ?? 0)}.`,
    me: "O caminho comum é uma Microempresa no Simples Nacional. O imposto é uma porcentagem do que você vende, e você precisa de contador.",
    epp: "Acima de R$ 360 mil por ano a empresa é de pequeno porte. Pode ficar no Simples Nacional até R$ 4,8 milhões, com contador.",
    fora_simples: "Acima de R$ 4,8 milhões por ano não dá para ficar no Simples Nacional. Procure um contador.",
  }[regime];

  const nota: Passo[] = [];
  if (regime === "mei") {
    if (r.clientes !== "pf") nota.push({ titulo: "Vendeu para empresa (CNPJ)", texto: "Precisa emitir nota fiscal (a não ser que a própria empresa emita a nota de entrada)." });
    if (r.clientes !== "pj") {
      nota.push({ titulo: "Vendeu para pessoa (CPF), até 31/12/2026", texto: "Não é obrigado a emitir nota." });
      nota.push({ titulo: "Vendeu para pessoa (CPF), a partir de 2027", texto: "A venda precisa ficar documentada. A regra permite que a declaração anual do MEI (DASN-Simei) valha como documento, então a nota uma por uma não é a única saída." });
    }
    if (r.vende !== "produto") nota.push({ titulo: "Nota de serviço", texto: "É a NFS-e, no padrão nacional." });
    if (r.vende !== "servico") nota.push({ titulo: "Nota de produto", texto: "É a NF-e, com regras do seu estado. O Jakash ainda não emite esse tipo." });
  } else {
    nota.push({ titulo: "Toda venda", texto: "Empresa no Simples Nacional emite nota em todas as vendas e serviços, para empresa ou pessoa." });
  }

  const passos: Passo[] = [];
  if (!r.temCnpj) {
    passos.push(regime === "mei"
      ? { titulo: "Abrir o MEI", texto: "É de graça e feito no Portal do Empreendedor (gov.br), com a sua conta gov.br. Desconfie de quem cobra para abrir." }
      : { titulo: "Abrir a empresa", texto: "Peça a um contador: ele registra a empresa e faz a opção pelo Simples Nacional." });
  } else {
    passos.push({ titulo: "Cadastrar o CNPJ no Jakash", texto: "Em Pacote MEI > Dados do MEI, para o app preencher recibos e a nota." });
  }
  if (regime === "mei") {
    passos.push({ titulo: "Pagar o DAS todo dia 20", texto: "Mesmo sem vender nada no mês. Agende o lembrete em Pacote MEI." });
    passos.push({ titulo: "Guardar o relatório mensal de receitas", texto: "Anote o que vendeu no mês, com as notas. No Jakash, marque as receitas como \"da empresa\"." });
    passos.push({ titulo: "Entregar a declaração anual até 31 de maio", texto: "A DASN-Simei informa quanto você faturou no ano anterior. É obrigatória mesmo sem faturamento." });
    if (r.empregados > 0) passos.push({ titulo: "Manter o empregado registrado", texto: "Ele recebe o salário mínimo ou o piso da categoria, com os encargos em dia." });
  } else {
    passos.push({ titulo: "Separar o dinheiro do imposto", texto: "Use Impostos > Calculadora do Simples para estimar quanto sai de cada venda." });
    passos.push({ titulo: "Ver o IBS e a CBS com o contador", texto: "Na reforma tributária, a empresa do Simples pode recolher esses dois impostos dentro ou fora do boleto único. A escolha é por semestre." });
  }

  const avisos: string[] = [];
  if (regime === "mei") {
    if (anual > teto * 0.8) avisos.push(`Você está perto do teto. Passando até 20%, sai do MEI no ano seguinte; passando mais de 20%, a saída vale desde janeiro do mesmo ano, com imposto retroativo.`);
    if (proximoTeto > teto) avisos.push(`Em ${year + 1} o teto do MEI sobe para ${brl(proximoTeto)}.`);
    if (r.ocupacao === "outra") avisos.push("Confirme se a sua atividade está na lista de ocupações do MEI (Anexo XI da Resolução CGSN 140) antes de abrir.");
    if (r.ocupacao === "motorista" && r.vende !== "produto") avisos.push("Transporte de cargas (caminhoneiro) tem teto e DAS próprios.");
  } else if (anual <= proximoTeto && ocupacao.mei && !r.outraEmpresa && !r.filial && r.empregados <= 2) {
    avisos.push(`A partir de ${year + 1} os limites do MEI mudam (${brl(proximoTeto)} e até 2 empregados). Vale refazer o diagnóstico na virada do ano.`);
  }
  if (!r.temCnpj && ocupacao.mei && anual <= meiCeiling(2027) / 2) {
    avisos.push("A partir de 2027 existe o \"nanoempreendedor\": quem fatura até R$ 55 mil por ano como pessoa física fica sem IBS e CBS e sem obrigação de CNPJ. Mas ele não dá os benefícios do INSS que o MEI dá.");
  }
  avisos.push("Servidor público, pensionista e quem recebe benefício do INSS podem ter restrições: confira antes de abrir.");

  return { regime, titulo, resumo, motivos, anual, teto, das, nota, passos, avisos };
}
