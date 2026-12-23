import { NFSE_NS, brasiliaDateTime, cleanText, group, money, tag } from '@/lib/nfse/xml';

// DPS (Declaração de Prestação de Serviço) do MEI, leiaute nacional 1.01. Função pura: não assina nem envia.
// Fonte: esquemas XSD oficiais do Sistema Nacional NFS-e (produção 09/02/2026; produção restrita 20/10/2026),
// conferidos em 23/12/2026. Os dois ambientes rodam versões diferentes do leiaute:
//  - produção: xDescServ antes de cNBS; sem finNFSe no infDPS;
//  - produção restrita (testes): finNFSe obrigatório logo depois de tpEmit; xDescServ por último no cServ.
// Fixos do MEI: opSimpNac 2 (MEI), regEspTrib 0, ISSQN tributável e não retido, sem alíquota (o ISS vai no DAS),
// indTotTrib 0 (não informa valor estimado de tributos) e sem o grupo IBSCBS (o MEI não destaca IBS/CBS).
// A confirmar no primeiro envio real: se a Sefin aceita exatamente esses fixos para MEI.

export type Ambiente = '1' | '2';
export type Leiaute = 'producao' | 'restrita';

export const DPS_VERSION = '1.01';
export const APP_VERSION = 'Jakash 1.0'; // TSVerAplic: até 20 caracteres
export const DPS_SERIE = '900';          // série só do Jakash, para não colidir com a numeração do Emissor Nacional (web)

/** NFSE_LEIAUTE força um leiaute (quando a produção adotar o de testes, basta definir "restrita"). */
export function leiauteFor(amb: Ambiente): Leiaute {
  const forced = process.env.NFSE_LEIAUTE;
  if (forced === 'producao' || forced === 'restrita') return forced;
  return amb === '1' ? 'producao' : 'restrita';
}

export type DpsAddress = { cMun: string; cep: string; street: string; number: string; complement?: string; district: string };
export type DpsTomador = { doc: string; name: string; email?: string; phone?: string; address?: DpsAddress | null };

/** 05 = o tomador rejeitou a nota; 99 = outros (texto obrigatório, regra E0078). Os códigos 01 a 04 não servem para quem segue MEI. */
export type MotivoSubst = '05' | '99';

export type DpsInput = {
  ambiente: Ambiente;
  leiaute?: Leiaute;
  /** Prestador (o MEI). */
  cnpj: string;
  im?: string | null;
  cLocEmi: string;
  serie: string;
  numero: number;
  competencia: string; // AAAA-MM-DD
  emitidaEm: Date;
  tomador: DpsTomador | null;
  cLocPrestacao: string;
  cTribNac: string;
  cTribMun?: string | null;
  cNBS?: string | null;
  descricao: string;
  infoCompl?: string | null;
  vServ: number;
  vDescIncond?: number;
  /** Esta DPS substitui uma nota já emitida: a Sefin cancela a antiga sozinha (evento 105102). */
  subst?: { chave: string; motivo: MotivoSubst; texto: string } | null;
};

export class DpsError extends Error {}

const ONLY = { cnpj: /^\d{14}$/, cpf: /^\d{11}$/, ibge: /^\d{7}$/, cep: /^\d{8}$/, ctrib: /^\d{6}$/, ctribMun: /^\d{3}$/, nbs: /^\d{9}$/, date: /^\d{4}-\d{2}-\d{2}$/ };
const digits = (v: string | null | undefined) => (v ?? '').replace(/\D/g, '');

/** Id de 45 posições: "DPS" + município (7) + tipo (2 = CNPJ) + CNPJ (14) + série (5) + número (15). */
export function dpsId(cLocEmi: string, cnpj: string, serie: string, numero: number): string {
  return `DPS${cLocEmi}2${cnpj}${serie.padStart(5, '0')}${String(numero).padStart(15, '0')}`;
}

function check(i: DpsInput) {
  const fail = (m: string) => { throw new DpsError(m); };
  if (!ONLY.cnpj.test(i.cnpj)) fail('O CNPJ do prestador precisa ter 14 números. CNPJ com letras ainda não é aceito pela nota de serviço.');
  if (!ONLY.ibge.test(i.cLocEmi) || !ONLY.ibge.test(i.cLocPrestacao)) fail('Município sem código IBGE.');
  if (!/^\d{1,5}$/.test(i.serie)) fail('Série inválida.');
  if (!Number.isInteger(i.numero) || i.numero < 1 || i.numero > 999_999_999_999_999) fail('Número da DPS inválido.');
  if (!ONLY.date.test(i.competencia)) fail('Data de competência inválida.');
  if (!ONLY.ctrib.test(i.cTribNac)) fail('O código de tributação nacional precisa ter 6 números.');
  if (i.cTribMun && !ONLY.ctribMun.test(i.cTribMun)) fail('O código complementar do município precisa ter 3 números.');
  if (i.cNBS && !ONLY.nbs.test(i.cNBS)) fail('O item da NBS precisa ter 9 números.');
  if (!(i.vServ > 0) || i.vServ >= 1e15) fail('Valor do serviço inválido.');
  if ((i.vDescIncond ?? 0) < 0 || (i.vDescIncond ?? 0) > i.vServ) fail('Desconto inválido.');
  if (i.subst && !/^\d{50}$/.test(i.subst.chave)) fail('Chave da nota antiga inválida.');
  if (i.subst && cleanText(i.subst.texto, 255).length < 15) fail('Explique o motivo da troca com pelo menos 15 letras.');
  const t = i.tomador;
  if (t) {
    if (!ONLY.cpf.test(t.doc) && !ONLY.cnpj.test(t.doc)) fail('CPF ou CNPJ do tomador inválido. CNPJ com letras ainda não é aceito pela nota de serviço.');
    if (t.address && (!ONLY.ibge.test(t.address.cMun) || !ONLY.cep.test(t.address.cep))) fail('Endereço do tomador sem município ou CEP válido.');
  }
}

function address(a: DpsAddress): string {
  return group('end',
    group('endNac', tag('cMun', a.cMun), tag('CEP', a.cep)),
    tag('xLgr', cleanText(a.street, 255)),
    tag('nro', cleanText(a.number, 60) || 'S/N'),
    tag('xCpl', cleanText(a.complement, 156)),
    tag('xBairro', cleanText(a.district, 60)),
  );
}

/** XML da DPS sem assinatura. */
export function buildDps(i: DpsInput): { id: string; xml: string } {
  check(i);
  const lay = i.leiaute ?? leiauteFor(i.ambiente);
  const id = dpsId(i.cLocEmi, i.cnpj, i.serie, i.numero);
  const desc = cleanText(i.descricao, 2000, true);
  if (!desc) throw new DpsError('Descreva o serviço.');

  const t = i.tomador;
  const toma = t
    ? group('toma',
        tag(t.doc.length === 11 ? 'CPF' : 'CNPJ', t.doc),
        tag('xNome', cleanText(t.name, 300) || (() => { throw new DpsError('Informe o nome do tomador.'); })()),
        t.address ? address(t.address) : '',
        tag('fone', /^\d{6,20}$/.test(digits(t.phone)) ? digits(t.phone) : ''),
        tag('email', cleanText(t.email, 80)),
      )
    : '';

  const cServ = lay === 'producao'
    ? group('cServ', tag('cTribNac', i.cTribNac), tag('cTribMun', i.cTribMun), tag('xDescServ', desc), tag('cNBS', i.cNBS))
    : group('cServ', tag('cTribNac', i.cTribNac), tag('cTribMun', i.cTribMun), tag('cNBS', i.cNBS), tag('xDescServ', desc));

  const info = cleanText(i.infoCompl, 2000);
  const desconto = (i.vDescIncond ?? 0) > 0 ? group('vDescCondIncond', tag('vDescIncond', money(i.vDescIncond!))) : '';

  const inf =
    `<infDPS Id="${id}">` +
    tag('tpAmb', i.ambiente) +
    // Alguns segundos de folga: a Sefin recusa dhEmi depois do horário dela (E0008).
    tag('dhEmi', brasiliaDateTime(new Date(i.emitidaEm.getTime() - 30_000))) +
    tag('verAplic', APP_VERSION) +
    tag('serie', String(Number(i.serie))) +
    tag('nDPS', i.numero) +
    tag('dCompet', i.competencia) +
    tag('tpEmit', '1') +
    (lay === 'restrita' ? tag('finNFSe', '0') : '') +
    tag('cLocEmi', i.cLocEmi) +
    (i.subst ? group('subst', tag('chSubstda', i.subst.chave), tag('cMotivo', i.subst.motivo), tag('xMotivo', cleanText(i.subst.texto, 255))) : '') +
    group('prest', tag('CNPJ', i.cnpj), tag('IM', cleanText(i.im, 15)), group('regTrib', tag('opSimpNac', '2'), tag('regEspTrib', '0'))) +
    toma +
    group('serv', group('locPrest', tag('cLocPrestacao', i.cLocPrestacao)), cServ, info ? group('infoCompl', tag('xInfComp', info)) : '') +
    group('valores',
      group('vServPrest', tag('vServ', money(i.vServ))),
      desconto,
      group('trib',
        group('tribMun', tag('tribISSQN', '1'), tag('tpRetISSQN', '1')),
        group('totTrib', tag('indTotTrib', '0')),
      ),
    ) +
    `</infDPS>`;
  return { id, xml: `<?xml version="1.0" encoding="UTF-8"?><DPS xmlns="${NFSE_NS}" versao="${DPS_VERSION}">${inf}</DPS>` };
}

/** Pedido de cancelamento (evento e101101). Id = "PRE" + chave (50) + "101101". */
export function buildCancel(i: { ambiente: Ambiente; cnpj: string; chave: string; motivo: '1' | '2' | '9'; texto: string; at: Date }): { id: string; xml: string } {
  if (!/^\d{50}$/.test(i.chave)) throw new DpsError('Chave de acesso inválida.');
  if (!ONLY.cnpj.test(i.cnpj)) throw new DpsError('CNPJ inválido.');
  const texto = cleanText(i.texto, 255);
  if (texto.length < 15) throw new DpsError('Explique o motivo do cancelamento com pelo menos 15 letras.');
  const id = `PRE${i.chave}101101`;
  const inf =
    `<infPedReg Id="${id}">` +
    tag('tpAmb', i.ambiente) + tag('verAplic', APP_VERSION) + tag('dhEvento', brasiliaDateTime(new Date(i.at.getTime() - 30_000))) +
    tag('CNPJAutor', i.cnpj) + tag('chNFSe', i.chave) +
    group('e101101', tag('xDesc', 'Cancelamento de NFS-e'), tag('cMotivo', i.motivo), tag('xMotivo', texto)) +
    `</infPedReg>`;
  return { id, xml: `<?xml version="1.0" encoding="UTF-8"?><pedRegEvento xmlns="${NFSE_NS}" versao="${DPS_VERSION}">${inf}</pedRegEvento>` };
}
