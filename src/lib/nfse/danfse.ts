import { DOMParser } from '@xmldom/xmldom';
import { PDFDocument, StandardFonts, degrees, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import QRCode from 'qrcode';
import { cityName } from '@/lib/ibge';
import { NFSE_LOGO_PNG } from './nfseLogo';

// DANFSe (o PDF da nota de serviço), montado pelo próprio app a partir do XML autorizado. SOMENTE servidor.
// A API oficial que gerava o PDF foi suspensa (NT 008): quem emite é que gera o documento.
// Modelo do Anexo I da NT SE/CGNFS-e 008 v1.02, com as posições em cm da norma e do gerador oficial
// (ReceitaFederal/calculadora-rtc-gerador-danfse, MIT). Há versão mais nova da nota (1.03): conferir o que mudou antes da produção.
// A norma pede Arial e Microsoft Sans Serif; o PDF usa Helvetica, que tem as mesmas medidas da Arial.
// Regra da nota técnica: só se imprime o que está no XML; campo vazio sai como "-". O canhoto é opcional e não é usado.

const A4: [number, number] = [595.28, 841.89];
const PT = 72 / 2.54;                       // pontos por centímetro
const COLS = [0.3, 5.41, 10.51, 15.62, 20.7];
const LEFT = COLS[0];
const RIGHT = COLS[4];
const BOTTOM = 29.4;
const PARTY_ROW = 0.64;
const TAX_ROW = 0.65;
const TOTAL_ROW = 0.69;
const LINE = (7 * 1.2) / PT;
const INFO_LINE = (6.5 * 1.2) / PT;
const SHADE = rgb(0.95, 0.95, 0.95);
const BLACK = rgb(0, 0, 0);

type Node = ReturnType<DOMParser['parseFromString']>['documentElement'];
const first = (n: Node | null, name: string): Node | null => (n ? ((n.getElementsByTagName(name)[0] as Node | undefined) ?? null) : null);
const val = (n: Node | null, ...path: string[]): string => {
  let cur = n;
  for (const p of path) cur = first(cur, p);
  return (cur?.textContent ?? '').trim();
};

const money = (v: string) => (v === '' ? '' : `R$ ${Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const percent = (v: string) => (v === '' ? '' : `${Number(v).toFixed(2).replace('.', ',')}%`);
const date = (v: string) => (/^\d{4}-\d{2}-\d{2}/.test(v) ? `${v.slice(8, 10)}/${v.slice(5, 7)}/${v.slice(0, 4)}` : v);
const dateTime = (v: string) => (v.length >= 19 ? `${date(v)} ${v.slice(11, 19)}` : date(v));
const doc = (v: string) =>
  v.length === 14 ? v.replace(/^(.{2})(.{3})(.{3})(.{4})(.{2})$/, '$1.$2.$3/$4-$5') : v.length === 11 ? v.replace(/^(.{3})(.{3})(.{3})(.{2})$/, '$1.$2.$3-$4') : v;
const phone = (v: string) => (/^\d{10,11}$/.test(v) ? v.replace(/^(\d{2})(\d+)(\d{4})$/, '($1) $2-$3') : v);
const cep = (v: string) => (v.length === 8 ? v.replace(/^(\d{2})(\d{3})(\d{3})$/, '$1.$2-$3') : v);
const ctrib = (v: string) => (v.length === 6 ? `${v.slice(0, 2)}.${v.slice(2, 4)}.${v.slice(4)}` : v);
const nbs = (v: string) => (v.length === 9 ? `${v[0]}.${v.slice(1, 5)}.${v.slice(5, 7)}.${v.slice(7)}` : v);
const city = (code: string) => { const c = code ? cityName(code) : null; return c ? `${c.name} / ${c.uf}` : code; };
const pick = (map: Record<string, string>, v: string) => (v === '' ? '' : (map[v] ?? v));
const sum = (...vs: string[]) => (vs.every((v) => v === '') ? '' : vs.reduce((t, v) => t + Number(v || 0), 0).toFixed(2));

// Descrições dos códigos, conferidas com os esquemas XSD oficiais (tiposSimples v1.01).
const SIMPLES = { '1': '1 - Não Optante', '2': '2 - Optante - MEI', '3': '3 - Optante - ME/EPP' };
const APURACAO = { '1': '1 - Regime de apuração dos tributos federais e municipal pelo SN', '2': '2 - Regime de apuração dos tributos federais pelo SN e ISSQN por fora do SN', '3': '3 - Regime de apuração dos tributos federais e municipal por fora do SN' };
const ISSQN = { '1': 'Operação Tributável', '2': 'Imunidade', '3': 'Exportação de Serviço', '4': 'Não Incidência' };
const RETENCAO = { '1': 'Não Retido', '2': 'Retido pelo Tomador', '3': 'Retido pelo Intermediário' };
const REGIME_ESPECIAL = { '0': 'Nenhum', '1': 'Ato Cooperado (Cooperativa)', '2': 'Estimativa', '3': 'Microempresa Municipal', '4': 'Notário ou Registrador', '5': 'Profissional Autônomo', '6': 'Sociedade de Profissionais', '9': 'Outros' };
const SUSPENSAO = { '1': 'Exigibilidade Suspensa por Decisão Judicial', '2': 'Exigibilidade Suspensa por Processo Administrativo' };
const EMITENTE = { '1': 'Prestador', '2': 'Tomador', '3': 'Intermediário' };
// O gerador da Receita usa outros nomes aqui, que não existem no esquema (TStat): vale o esquema.
const SITUACAO = { '100': 'NFS-e Gerada', '102': 'NFS-e de Decisão Judicial', '103': 'NFS-e Avulsa', '107': 'NFS-e MEI' };
const FINALIDADE = { '0': 'NFS-e regular' };
const GERADOR = { '1': 'Prefeitura', '2': 'Sistema Nacional NFS-e' };
const PIS_COFINS = { '0': 'PIS/COFINS/CSLL Não Retidos', '1': 'PIS/COFINS Retidos', '2': 'PIS/COFINS Não Retidos', '3': 'PIS/COFINS/CSLL Retidos', '4': 'PIS/COFINS Retidos, CSLL Não Retido', '5': 'PIS Retido, COFINS/CSLL Não Retido', '6': 'COFINS Retido, PIS/CSLL Não Retido', '7': 'PIS Não Retido, COFINS/CSLL Retidos', '8': 'PIS/COFINS Não Retidos, CSLL Retido', '9': 'COFINS Não Retido, PIS/CSLL Retidos' };

/** As fontes padrão do PDF só têm o alfabeto latino: o resto vira "?" em vez de derrubar a geração. */
const latin = (s: string) => s.replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2013\u2014]/g, '-').replace(/[^\x20-\x7e\xa0-\xff\n]/g, '?');

function wrap(text: string, font: PDFFont, size: number, width: number, maxLines: number): string[] {
  const out: string[] = [];
  for (const para of latin(text).split('\n')) {
    let line = '';
    for (const word of para.split(/\s+/).filter(Boolean)) {
      let w = word;
      while (font.widthOfTextAtSize(w, size) > width) { // palavra maior que a linha (chave, e-mail)
        let n = w.length - 1;
        while (n > 1 && font.widthOfTextAtSize(w.slice(0, n), size) > width) n--;
        if (line) { out.push(line); line = ''; }
        out.push(w.slice(0, n)); w = w.slice(n);
      }
      const next = line ? `${line} ${w}` : w;
      if (font.widthOfTextAtSize(next, size) > width) { out.push(line); line = w; } else line = next;
    }
    if (line) out.push(line);
  }
  if (out.length <= maxLines) return out;
  const cut = out.slice(0, maxLines);
  cut[maxLines - 1] = `${cut[maxLines - 1].slice(0, -3)}...`;
  return cut;
}

type Cell = { col: number; span?: number; label: string; value: string; shaded?: boolean };

/** Desenha na página usando centímetros a partir do canto de cima, como a norma descreve. */
class Sheet {
  constructor(readonly page: PDFPage, readonly regular: PDFFont, readonly bold: PDFFont) {}
  text(t: string, x: number, top: number, size = 7, font = this.regular, color = BLACK) {
    this.page.drawText(latin(t), { x: x * PT, y: A4[1] - top * PT - size * 0.8, size, font, color });
  }
  center(t: string, x: number, width: number, top: number, size: number, font = this.regular, color = BLACK) {
    const w = font.widthOfTextAtSize(latin(t), size) / PT;
    this.text(t, x + (width - w) / 2, top, size, font, color);
  }
  shade(x: number, top: number, width: number, height: number) {
    this.page.drawRectangle({ x: x * PT, y: A4[1] - (top + height) * PT, width: width * PT, height: height * PT, color: SHADE });
  }
  rule(top: number) {
    this.page.drawLine({ start: { x: LEFT * PT, y: A4[1] - top * PT }, end: { x: RIGHT * PT, y: A4[1] - top * PT }, thickness: 0.5, color: BLACK });
  }
  lines(t: string, width: number, maxLines: number, size = 7) {
    return wrap(t, this.regular, size, width * PT - 6, maxLines);
  }
  /** Campo: título em negrito e o conteúdo embaixo, em uma linha (com reticências se não couber). */
  cell(top: number, { col, span = 1, label, value, shaded }: Cell, labelSize = 6, valueOffset = 0.3) {
    const x = COLS[col];
    const width = COLS[col + span] - x;
    if (shaded) this.shade(x, top + 0.02, width, valueOffset + 0.3);
    this.text(label, x + 0.08, top + 0.05, labelSize, this.bold);
    this.text(this.lines(value || '-', width, 1)[0] ?? '-', x + 0.08, top + valueOffset);
  }
  cells(top: number, cells: Cell[]) { cells.forEach((c) => this.cell(top, c)); }
  /** Começo de um bloco: linha em cima e o nome do bloco na primeira coluna. */
  block(top: number, title: string) {
    this.rule(top);
    this.shade(LEFT, top + 0.02, COLS[1] - LEFT, 0.6);
    this.text(title, LEFT + 0.08, top + 0.1, 7, this.bold);
  }
  /** Bloco sem dados: só o aviso, como manda a norma. */
  missing(top: number, message: string): number {
    this.rule(top);
    this.center(message, LEFT, RIGHT - LEFT, top + 0.1, 7, this.bold);
    return top + 0.4;
  }
}

function address(end: Node | null): string {
  return [val(end, 'xLgr'), val(end, 'nro'), val(end, 'xCpl'), val(end, 'xBairro')].filter(Boolean).join(', ');
}

/** Linhas comuns a prestador, tomador, destinatário e intermediário. Devolve onde o bloco termina. */
function party(s: Sheet, top: number, title: string, p: Node | null, withIm: boolean): number {
  const end = first(p, 'enderNac') ?? first(p, 'end');
  const code = val(end, 'cMun');
  const zip = val(end, 'CEP') || val(end, 'cEndPost');
  s.block(top, title);
  s.cells(top, [
    { col: 1, label: 'CNPJ / CPF / NIF', value: doc(val(p, 'CNPJ') || val(p, 'CPF') || val(p, 'NIF')) },
    ...(withIm ? [{ col: 2, label: 'Indicador Municipal (Inscrição)', value: val(p, 'IM') }] : []),
    { col: 3, label: 'Telefone', value: phone(val(p, 'fone')) },
  ]);
  s.cells(top + PARTY_ROW, [
    { col: 0, span: 2, label: 'Nome / Nome Empresarial', value: val(p, 'xNome') },
    { col: 2, label: 'Município / Sigla UF', value: code ? city(code) : val(end, 'xCidade') },
    { col: 3, label: 'Código IBGE / CEP', value: [code, cep(zip)].filter(Boolean).join(' / ') },
  ]);
  s.cells(top + PARTY_ROW * 2, [
    { col: 0, span: 2, label: 'Endereço', value: address(first(p, 'end') ?? end) },
    { col: 2, span: 2, label: 'E-mail', value: val(p, 'email') },
  ]);
  return top + PARTY_ROW * 3;
}

export type Danfse = { pdf: Uint8Array; filename: string };

export async function buildDanfse(xml: string, opts: { marca?: 'cancelada' | 'substituida' | null } = {}): Promise<Danfse> {
  const root = new DOMParser().parseFromString(xml, 'text/xml').documentElement as Node | null;
  const inf = first(root, 'infNFSe');
  const chave = (inf?.getAttribute('Id') ?? '').replace(/^NFS/, '');
  if (!inf || !/^\d{50}$/.test(chave)) throw new Error('danfse: XML sem a nota');
  const emit = first(inf, 'emit');
  const values = first(inf, 'valores');           // filho direto da NFS-e vem antes da DPS
  const dps = first(inf, 'infDPS');
  const prest = first(dps, 'prest');
  const toma = first(dps, 'toma');
  const serv = first(dps, 'serv');
  const dpsValues = first(dps, 'valores');
  const fed = first(dpsValues, 'tribFed');
  const mun = first(dpsValues, 'tribMun');
  const dpsIbs = first(dps, 'IBSCBS');
  // o grupo calculado pela Sefin fica direto na NFS-e, antes da DPS
  const ibsAll = first(inf, 'IBSCBS');
  const ibs = ibsAll && first(ibsAll, 'valores') && !first(ibsAll, 'finNFSe') ? ibsAll : null;
  const test = val(dps, 'tpAmb') === '2';

  const pdf = await PDFDocument.create();
  pdf.setTitle(`DANFSe ${val(inf, 'nNFSe')}`);
  pdf.setCreator('Jakash');
  const page = pdf.addPage(A4);
  const s = new Sheet(page, await pdf.embedFont(StandardFonts.Helvetica), await pdf.embedFont(StandardFonts.HelveticaBold));
  page.drawRectangle({ x: 0.15 * PT, y: A4[1] - 29.55 * PT, width: 20.7 * PT, height: 29.4 * PT, borderColor: BLACK, borderWidth: 1 });

  // Cabeçalho
  s.shade(LEFT, 0.3, RIGHT - LEFT, 1.16);
  page.drawImage(await pdf.embedPng(Buffer.from(NFSE_LOGO_PNG, 'base64')), { x: 0.49 * PT, y: A4[1] - 1.29 * PT, width: 4 * PT, height: 0.85 * PT });
  s.center('DANFSe v2.0', COLS[1], 10.19, 0.35, 9, s.bold);
  s.center('Documento Auxiliar da NFS-e', COLS[1], 10.19, 0.68, 9, s.bold);
  if (test) s.center('NFS-e SEM VALIDADE JURÍDICA', COLS[1], 10.19, 1.03, 9, s.bold, rgb(1, 0, 0));
  if (!val(serv, 'cTribNac').startsWith('99')) {
    const emission = city(val(dps, 'cLocEmi') || val(first(emit, 'enderNac'), 'cMun'));
    s.lines(`Município: ${emission || '-'}`, 5.08, 2, 8).forEach((l, i) => s.text(l, COLS[3], 0.34 + i * 0.3, 8));
  }
  s.text(`Ambiente Gerador: ${pick(GERADOR, val(inf, 'ambGer')) || '-'}`, COLS[3], 0.97, 6);
  s.text(`Tipo de Ambiente: ${pick({ '1': 'Produção', '2': 'Homologação' }, val(dps, 'tpAmb')) || '-'}`, COLS[3], 1.22, 6);
  s.rule(1.48);

  // Dados da NFS-e e QR Code
  s.cell(1.5, { col: 0, span: 3, label: 'CHAVE DE ACESSO DA NFS-E', value: chave }, 7, 0.36);
  const id = (top: number, col: number, label: string, value: string, shaded = false) => s.cell(top, { col, label, value, shaded }, 7, 0.36);
  id(2.27, 0, 'NÚMERO DA NFS-E', val(inf, 'nNFSe'));
  id(2.27, 1, 'COMPETÊNCIA DA NFS-E', date(val(dps, 'dCompet')));
  id(2.27, 2, 'DATA E HORA DA EMISSÃO DA NFS-E', dateTime(val(inf, 'dhProc')));
  id(2.96, 0, 'NÚMERO DA DPS', val(dps, 'nDPS'));
  id(2.96, 1, 'SÉRIE DA DPS', val(dps, 'serie'));
  id(2.96, 2, 'DATA E HORA DA EMISSÃO DA DPS', dateTime(val(dps, 'dhEmi')));
  id(3.65, 0, 'EMITENTE DA NFS-e', pick(EMITENTE, val(dps, 'tpEmit')), true);
  id(3.65, 1, 'SITUAÇÃO DA NFS-e', pick(SITUACAO, val(inf, 'cStat')));
  id(3.65, 2, 'FINALIDADE', pick(FINALIDADE, val(dpsIbs, 'finNFSe')));
  const png = await QRCode.toBuffer(`https://www.nfse.gov.br/ConsultaPublica/?tpc=1&chave=${chave}`, { margin: 0, width: 300, errorCorrectionLevel: 'M' });
  page.drawImage(await pdf.embedPng(png), { x: 17.39 * PT, y: A4[1] - 3.48 * PT, width: 1.9 * PT, height: 1.9 * PT });
  ['A autenticidade desta NFS-e pode ser verificada', 'pela leitura deste código QR ou pela consulta da', 'chave de acesso no portal nacional da NFS-e']
    .forEach((l, i) => s.center(l, 15.98, 4.72, 3.55 + i * 0.22, 6));

  // Pessoas
  let y = party(s, 4.34, 'PRESTADOR / FORNECEDOR', emit, true);
  if (!val(emit, 'IM') && val(prest, 'IM')) s.text(val(prest, 'IM'), COLS[2] + 0.08, 4.64);
  s.cells(y, [
    { col: 0, label: 'Simples Nacional na Data de Competência', value: pick(SIMPLES, val(prest, 'opSimpNac')) },
    { col: 1, span: 3, label: 'Regime de Apuração Tributária pelo SN', value: pick(APURACAO, val(prest, 'regApTribSN')) },
  ]);
  y += PARTY_ROW;
  y = toma ? party(s, y, 'TOMADOR / ADQUIRENTE', toma, true) : s.missing(y, 'TOMADOR/ADQUIRENTE DA OPERAÇÃO NÃO IDENTIFICADO NA NFS-e');
  const dest = first(dpsIbs, 'dest');
  y = dest ? party(s, y, 'DESTINATÁRIO DA OPERAÇÃO', dest, false) : s.missing(y, 'DESTINATÁRIO DA OPERAÇÃO NÃO IDENTIFICADO NA NFS-e');
  const interm = first(dps, 'interm');
  y = interm ? party(s, y, 'INTERMEDIÁRIO DA OPERAÇÃO', interm, true) : s.missing(y, 'INTERMEDIÁRIO DA OPERAÇÃO NÃO IDENTIFICADO NA NFS-e');

  // Informações complementares são medidas antes: a descrição do serviço usa o espaço que sobrar.
  const approx = (kind: 'Fed' | 'Est' | 'Mun') => money(val(dpsValues, `vTotTrib${kind}`)) || percent(val(dpsValues, `pTotTrib${kind}`)) || '-';
  const totals = `Totais Aproximados dos Tributos cfe. Lei nº 12.741/2012: Federais: ${approx('Fed')} ; Estaduais: ${approx('Est')} ; Municipais: ${approx('Mun')}`;
  const extra = [
    val(dps, 'chSubstda') && `NFS-e Subst.: ${val(dps, 'chSubstda')}`,
    val(serv, 'cObra') && `Cod. Obra: ${val(serv, 'cObra')}`,
    val(serv, 'inscImobFisc') && `Insc. Imob.: ${val(serv, 'inscImobFisc')}`,
    val(serv, 'idAtvEvt') && `Cod. Evt.: ${val(serv, 'idAtvEvt')}`,
    val(serv, 'xInfComp'),
    val(inf, 'xOutInf'),
  ].filter(Boolean).join('\n');
  const extraLines = extra ? s.lines(extra, RIGHT - LEFT, 14, 6.5) : [];
  const notIssqn = val(mun, 'tribISSQN') === '4';
  const showPis = val(dps, 'dCompet') < '2027';
  const taxHeight = (notIssqn ? 0.4 : TAX_ROW * 4) + TAX_ROW * (showPis ? 2 : 1) + TAX_ROW * 4 + TOTAL_ROW * 2;
  const infoHeight = 0.45 + (extraLines.length + 1) * INFO_LINE + 0.2;
  const descTop = y + 1.35;
  const room = Math.max(1, Math.floor((BOTTOM - descTop - taxHeight - infoHeight) / LINE));
  const descLines = s.lines(val(serv, 'xDescServ') || '-', RIGHT - LEFT, room);

  // Serviço
  s.block(y, 'SERVIÇO PRESTADO');
  s.cells(y, [
    { col: 1, label: 'Código de Tributação Nacional / Municipal', value: [ctrib(val(serv, 'cTribNac')), val(serv, 'cTribMun')].filter(Boolean).join(' / ') },
    { col: 2, label: 'Código da NBS', value: nbs(val(serv, 'cNBS')) },
    { col: 3, label: 'Local da Prestação / Sigla UF / País', value: [city(val(serv, 'cLocPrestacao')), val(serv, 'cPaisPrestacao') || (val(serv, 'cLocPrestacao') ? 'BR' : '')].filter(Boolean).join(' / ') },
  ]);
  s.text(s.lines(val(inf, 'xTribMun') || val(inf, 'xTribNac') || '-', RIGHT - LEFT, 1)[0] ?? '-', LEFT + 0.08, y + 0.65);
  s.text('Descrição do Serviço', LEFT + 0.08, y + 1.05, 6, s.bold);
  descLines.forEach((l, i) => s.text(l, LEFT + 0.08, descTop + i * LINE));
  // um respiro mínimo para a descrição, como no modelo, quando há espaço
  y = descTop + Math.max(descLines.length, Math.min(room, 6)) * LINE + 0.05;

  // ISSQN
  if (notIssqn) y = s.missing(y, 'TRIBUTAÇÃO MUNICIPAL (ISSQN) - OPERAÇÃO NÃO SUJEITA AO ISSQN');
  else {
    s.block(y, 'TRIBUTAÇÃO MUNICIPAL (ISSQN)');
    s.cells(y, [
      { col: 1, label: 'Tipo de Tributação do ISSQN', value: pick(ISSQN, val(mun, 'tribISSQN')) },
      { col: 2, span: 2, label: 'Município / Sigla UF / País de Incidência do ISSQN', value: city(val(inf, 'cLocIncid')) },
    ]);
    s.cells(y + TAX_ROW, [
      { col: 0, label: 'Regime Especial de Tributação do ISSQN', value: pick(REGIME_ESPECIAL, val(prest, 'regEspTrib')) },
      { col: 1, label: 'Tipo de Imunidade do ISSQN', value: val(mun, 'tpImunidade') },
      { col: 2, label: 'Suspensão da Exigibilidade do ISSQN', value: pick(SUSPENSAO, val(mun, 'tpSusp')) },
      { col: 3, label: 'Número Processo Suspensão', value: val(mun, 'nProcesso') },
    ]);
    s.cells(y + TAX_ROW * 2, [
      { col: 0, label: 'Benefício Municipal', value: val(values, 'tpBM') },
      { col: 1, label: 'Cálculo do BM', value: money(val(values, 'vCalcBM')) },
      { col: 2, label: 'Total Deduções/Reduções', value: money(val(values, 'vCalcDR')) },
      { col: 3, label: 'Desconto Incondicionado', value: money(val(dpsValues, 'vDescIncond')) },
    ]);
    s.cells(y + TAX_ROW * 3, [
      { col: 0, label: 'BC ISSQN', value: money(val(values, 'vBC')) },
      { col: 1, label: 'Alíquota Aplicada', value: percent(val(values, 'pAliqAplic')) },
      { col: 2, label: 'Retenção do ISSQN', value: pick(RETENCAO, val(mun, 'tpRetISSQN')) },
      { col: 3, label: 'ISSQN Apurado', value: money(val(values, 'vISSQN')) },
    ]);
    y += TAX_ROW * 4;
  }

  // Tributos federais (sem a CBS)
  const withheld = val(fed, 'tpRetPisCofins') === '1';
  s.block(y, 'TRIBUTAÇÃO FEDERAL (EXCETO CBS)');
  s.cells(y, [
    { col: 1, label: 'IRRF', value: money(val(fed, 'vRetIRRF')) },
    { col: 2, label: 'Contribuição Previdenciária - Retida', value: money(val(fed, 'vRetCP')) },
    { col: 3, label: 'Contribuições Sociais - Retidas', value: money(withheld ? sum(val(fed, 'vRetCSLL'), val(fed, 'vPis'), val(fed, 'vCofins')) : val(fed, 'vRetCSLL')) },
  ]);
  y += TAX_ROW;
  if (showPis) {
    s.cells(y, [
      { col: 0, label: 'PIS - Débito Apuração Própria', value: money(withheld ? '0' : val(fed, 'vPis')) },
      { col: 1, label: 'COFINS - Débito Apuração Própria', value: money(withheld ? '0' : val(fed, 'vCofins')) },
      { col: 2, span: 2, label: 'Descrição Contrib. Sociais - Retidas', value: pick(PIS_COFINS, val(fed, 'tpRetPisCofins')) },
    ]);
    y += TAX_ROW;
  }

  // IBS e CBS: só o que vier no XML
  const cst = val(first(dpsIbs, 'gIBSCBS'), 'CST');
  const rates = first(ibs, 'valores');
  const uf = first(rates, 'uf');
  const city2 = first(rates, 'mun');
  const cbs = first(rates, 'fed');
  const tot = first(ibs, 'totCIBS');
  const slash = (...vs: string[]) => (vs.every((v) => v === '') ? '' : vs.map((v) => percent(v) || '-').join(' / '));
  s.block(y, 'TRIBUTAÇÃO IBS / CBS');
  s.cells(y, [
    { col: 1, label: 'CST / cClassTrib', value: [cst, val(first(dpsIbs, 'gIBSCBS'), 'cClassTrib')].filter(Boolean).join(' / ') },
    { col: 2, span: 2, label: 'Indicador de Operação / Código IBGE Incidência / Município / Sigla UF', value: [val(dpsIbs, 'cIndOp'), val(ibs, 'cLocalidadeIncid'), city(val(ibs, 'cLocalidadeIncid'))].filter(Boolean).join(' / ') },
  ]);
  const ibsRows: [string, string][][] = [
    [['Exclusões e Reduções da Base de Cálculo', ''], ['Base de Cálculo Após Exclusões e Reduções', money(val(rates, 'vBC'))], ['Red. Alíquota IBS / Red. Alíquota CBS', slash(val(uf, 'pRedAliqUF'), val(city2, 'pRedAliqMun'), val(cbs, 'pRedAliqCBS'))], ['Alíquota - IBS UF / IBS Mun', slash(val(uf, 'pIBSUF'), val(city2, 'pIBSMun'))]],
    [['Alíq. Efetiva Municipal - IBS', percent(val(city2, 'pAliqEfetMun'))], ['Valor Apurado Municipal - IBS', money(val(tot, 'vIBSMun'))], ['Alíq. Efetiva Estadual - IBS', percent(val(uf, 'pAliqEfetUF'))], ['Valor Apurado Estadual - IBS', money(val(tot, 'vIBSUF'))]],
    [['Valor Total Apurado - IBS', money(val(tot, 'vIBSTot'))], ['Alíquota - CBS', percent(val(cbs, 'pCBS'))], ['Alíquota Efetiva - CBS', percent(val(cbs, 'pAliqEfetCBS'))], ['Valor Total Apurado - CBS', money(val(tot, 'vCBS'))]],
  ];
  ibsRows.forEach((row, r) => s.cells(y + TAX_ROW * (r + 1), row.map(([label, value], col) => ({ col, label, value }))));
  y += TAX_ROW * 4;

  // Totais
  const totalIbsCbs = sum(val(tot, 'vIBSTot'), val(tot, 'vCBS'));
  s.block(y, 'VALOR TOTAL DA NFS-E');
  s.cells(y, [
    { col: 1, label: 'Valor da Operação / Serviço', value: money(val(dpsValues, 'vServ')) },
    { col: 2, label: 'Desconto Incondicionado', value: money(val(dpsValues, 'vDescIncond')) },
    { col: 3, label: 'Desconto Condicionado', value: money(val(dpsValues, 'vDescCond')) },
  ]);
  s.cells(y + TOTAL_ROW, [
    { col: 0, label: 'Total das Retenções (ISSQN / Federais)', value: money(val(values, 'vTotalRet')) },
    { col: 1, label: 'Valor Líquido da NFS-e', value: money(val(values, 'vLiq')) },
    { col: 2, label: 'Total do IBS/CBS', value: money(totalIbsCbs) },
    { col: 3, label: 'Valor Líquido da NFS-e + IBS/CBS', value: money(val(tot, 'vTotNF')), shaded: true },
  ]);
  y += TOTAL_ROW * 2;

  // Informações complementares
  s.rule(y);
  s.text('INFORMAÇÕES COMPLEMENTARES', LEFT + 0.08, y + 0.1, 7, s.bold);
  [...extraLines, ...s.lines(totals, RIGHT - LEFT, 2, 6.5)].forEach((l, i) => s.text(l, LEFT + 0.08, y + 0.45 + i * INFO_LINE, 6.5));

  // Marca d'água em cinza (K35), na diagonal
  if (opts.marca) page.drawText(opts.marca === 'cancelada' ? 'CANCELADA' : 'SUBSTITUÍDA', { x: 100, y: 230, size: opts.marca === 'cancelada' ? 80 : 72, font: s.regular, color: rgb(0.65, 0.65, 0.65), rotate: degrees(52), opacity: 0.55 });

  return { pdf: await pdf.save(), filename: `NFSe_${val(inf, 'nNFSe') || 'nota'}_${chave.slice(-8)}.pdf` };
}
