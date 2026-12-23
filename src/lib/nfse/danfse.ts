import { DOMParser } from '@xmldom/xmldom';
import { PDFDocument, StandardFonts, degrees, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import QRCode from 'qrcode';
import { cityName } from '@/lib/ibge';

// DANFSe (o PDF da nota de serviço), montado pelo próprio app a partir do XML autorizado. SOMENTE servidor.
// A API oficial que gerava o PDF foi suspensa (NT 008): quem emite é que gera o documento.
// Blocos e rótulos seguem o modelo da NT SE/CGNFS-e 008. A CONFERIR com o Anexo I oficial antes de ir para produção.
// Regra da nota técnica: só se imprime o que está no XML; campo vazio sai como "-".

const A4: [number, number] = [595.28, 841.89];
const M = 14;                       // margem (~0,5 cm)
const W = A4[0] - M * 2;
const COL = W / 4;
const QR = 56;                      // ~19,8 mm (mínimo exigido: 15,2 mm)

type Node = ReturnType<DOMParser['parseFromString']>['documentElement'];
const first = (n: Node | null, name: string): Node | null => (n ? ((n.getElementsByTagName(name)[0] as Node | undefined) ?? null) : null);
const val = (n: Node | null, ...path: string[]): string => {
  let cur = n;
  for (const p of path) cur = first(cur, p);
  return (cur?.textContent ?? '').trim();
};

const money = (v: string) => (v === '' ? '' : Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }).replace(/\u00a0/g, ' '));
const date = (v: string) => (/^\d{4}-\d{2}-\d{2}/.test(v) ? `${v.slice(8, 10)}/${v.slice(5, 7)}/${v.slice(0, 4)}` : v);
const dateTime = (v: string) => (v.length >= 19 ? `${date(v)} ${v.slice(11, 19)}` : date(v));
const doc = (v: string) =>
  v.length === 14 ? v.replace(/^(.{2})(.{3})(.{3})(.{4})(.{2})$/, '$1.$2.$3/$4-$5') : v.length === 11 ? v.replace(/^(.{3})(.{3})(.{3})(.{2})$/, '$1.$2.$3-$4') : v;
const cep = (v: string) => (v.length === 8 ? `${v.slice(0, 5)}-${v.slice(5)}` : v);
const ctrib = (v: string) => (v.length === 6 ? `${v.slice(0, 2)}.${v.slice(2, 4)}.${v.slice(4)}` : v);
const city = (code: string) => { const c = code ? cityName(code) : null; return c ? `${c.name} / ${c.uf}` : code; };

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

class Sheet {
  y = A4[1] - M;
  constructor(readonly page: PDFPage, readonly regular: PDFFont, readonly bold: PDFFont) {}
  text(t: string, x: number, y: number, size = 7.5, font = this.regular, color = rgb(0, 0, 0)) {
    this.page.drawText(latin(t), { x, y, size, font, color });
  }
  rule() { this.page.drawLine({ start: { x: M, y: this.y }, end: { x: M + W, y: this.y }, thickness: 0.6, color: rgb(0.2, 0.2, 0.2) }); }
  title(t: string) {
    this.rule();
    this.page.drawRectangle({ x: M, y: this.y - 11, width: W, height: 11, color: rgb(0.92, 0.92, 0.92) });
    this.text(t, M + 3, this.y - 8.2, 7.5, this.bold);
    this.y -= 11;
  }
  /** Uma linha de campos: [rótulo, valor, colunas ocupadas]. */
  row(cells: [string, string, number?][], maxLines = 2) {
    let x = M;
    let h = 0;
    for (const [label, value, span = 1] of cells) {
      const width = COL * span;
      this.text(label, x + 3, this.y - 8, 6, this.bold);
      const lines = wrap(value || '-', this.regular, 7.5, width - 6, maxLines);
      lines.forEach((l, i) => this.text(l, x + 3, this.y - 17 - i * 8.5));
      h = Math.max(h, 11 + Math.max(lines.length, 1) * 8.5);
      x += width;
    }
    this.y -= h + 1;
  }
  paragraph(t: string, maxLines: number) {
    const lines = wrap(t || '-', this.regular, 7.5, W - 6, maxLines);
    lines.forEach((l, i) => this.text(l, M + 3, this.y - 9 - i * 9));
    this.y -= Math.max(lines.length, 1) * 9 + 4;
  }
  note(t: string) { this.rule(); this.text(t, M + 3, this.y - 9, 7, this.regular); this.y -= 13; }
}

export type Danfse = { pdf: Uint8Array; filename: string };

export async function buildDanfse(xml: string, opts: { cancelada?: boolean } = {}): Promise<Danfse> {
  const root = new DOMParser().parseFromString(xml, 'text/xml').documentElement as Node | null;
  const inf = first(root, 'infNFSe');
  const chave = (inf?.getAttribute('Id') ?? '').replace(/^NFS/, '');
  if (!inf || !/^\d{50}$/.test(chave)) throw new Error('danfse: XML sem a nota');
  const emit = first(inf, 'emit');
  const emitEnd = first(emit, 'enderNac');
  const values = first(inf, 'valores');           // filho direto da NFS-e vem antes da DPS
  const dps = first(inf, 'infDPS');
  const prest = first(dps, 'prest');
  const toma = first(dps, 'toma');
  const tomaEnd = first(toma, 'end');
  const serv = first(dps, 'serv');
  const dpsValues = first(dps, 'valores');
  const test = val(dps, 'tpAmb') === '2';

  const pdf = await PDFDocument.create();
  pdf.setTitle(`DANFSe ${val(inf, 'nNFSe')}`);
  pdf.setCreator('Jakash');
  const page = pdf.addPage(A4);
  const s = new Sheet(page, await pdf.embedFont(StandardFonts.Helvetica), await pdf.embedFont(StandardFonts.HelveticaBold));

  // Cabeçalho
  s.rule();
  s.text('NFS-e Nacional', M + 3, s.y - 16, 13, s.bold);
  s.text('DANFSe - Documento Auxiliar da NFS-e', A4[0] / 2 - 90, s.y - 14, 9, s.bold);
  if (test) s.text('NFS-e SEM VALIDADE JURÍDICA', A4[0] / 2 - 78, s.y - 26, 10, s.bold, rgb(0.8, 0, 0));
  const mun = city(val(dps, 'cLocEmi'));
  wrap(`Município: ${mun}`, s.regular, 7, COL - 6, 2).forEach((l, i) => s.text(l, M + COL * 3 + 3, s.y - 12 - i * 8, 7));
  s.y -= 32;
  s.rule();

  // Identificação + QR Code (a última coluna é do QR)
  const top = s.y;
  s.text('CHAVE DE ACESSO DA NFS-e', M + 3, s.y - 8, 6, s.bold);
  s.text(chave, M + 3, s.y - 17, 8);
  s.y -= 22;
  s.row([['NÚMERO DA NFS-e', val(inf, 'nNFSe')], ['COMPETÊNCIA DA NFS-e', date(val(dps, 'dCompet'))], ['DATA E HORA DA EMISSÃO DA NFS-e', dateTime(val(inf, 'dhProc'))]]);
  s.row([['NÚMERO DA DPS', val(dps, 'nDPS')], ['SÉRIE DA DPS', val(dps, 'serie')], ['DATA E HORA DA EMISSÃO DA DPS', dateTime(val(dps, 'dhEmi'))]]);
  s.row([['EMITENTE DA NFS-e', 'Prestador'], ['SITUAÇÃO DA NFS-e', opts.cancelada ? 'Cancelada' : 'Autorizada']]);
  const png = await QRCode.toBuffer(`https://www.nfse.gov.br/ConsultaPublica/?tpc=1&chave=${chave}`, { margin: 0, width: 300, errorCorrectionLevel: 'M' });
  page.drawImage(await pdf.embedPng(png), { x: M + COL * 3 + (COL - QR) / 2, y: top - QR - 4, width: QR, height: QR });
  wrap('A autenticidade desta NFS-e pode ser verificada pela leitura deste código QR ou pela consulta da chave de acesso no portal nacional da NFS-e', s.regular, 5.5, COL - 6, 5)
    .forEach((l, i) => s.text(l, M + COL * 3 + 3, top - QR - 11 - i * 6, 5.5));
  s.y = Math.min(s.y, top - QR - 42);

  const address = (end: Node | null) => [val(end, 'xLgr'), val(end, 'nro'), val(end, 'xCpl'), val(end, 'xBairro')].filter(Boolean).join(', ');

  s.title('PRESTADOR / FORNECEDOR');
  s.row([['CNPJ / CPF', doc(val(emit, 'CNPJ') || val(prest, 'CNPJ'))], ['Indicador Municipal (Inscrição)', val(emit, 'IM') || val(prest, 'IM')], ['Telefone', val(emit, 'fone')], ['E-mail', val(emit, 'email')]]);
  s.row([['Nome / Nome Empresarial', val(emit, 'xNome'), 2], ['Município / UF', city(val(emitEnd, 'cMun')), 1], ['CEP', cep(val(emitEnd, 'CEP'))]]);
  s.row([['Endereço', address(emitEnd), 4]]);
  s.row([['Simples Nacional na Data de Competência', val(prest, 'opSimpNac') === '2' ? 'Optante - Microempreendedor Individual (MEI)' : val(prest, 'opSimpNac'), 4]]);

  if (toma) {
    s.title('TOMADOR / ADQUIRENTE');
    s.row([['CNPJ / CPF', doc(val(toma, 'CNPJ') || val(toma, 'CPF'))], ['Telefone', val(toma, 'fone')], ['E-mail', val(toma, 'email'), 2]]);
    s.row([['Nome / Nome Empresarial', val(toma, 'xNome'), 2], ['Município / UF', city(val(tomaEnd, 'cMun'))], ['CEP', cep(val(tomaEnd, 'CEP'))]]);
    if (tomaEnd) s.row([['Endereço', address(tomaEnd), 4]]);
  } else s.note('TOMADOR / ADQUIRENTE DA OPERAÇÃO NÃO IDENTIFICADO NA NFS-e');
  s.note('INTERMEDIÁRIO DA OPERAÇÃO NÃO IDENTIFICADO NA NFS-e');

  s.title('SERVIÇO PRESTADO');
  s.row([
    ['Código de Tributação Nacional / Municipal', [ctrib(val(serv, 'cTribNac')), val(serv, 'cTribMun')].filter(Boolean).join(' / ')],
    ['Código da NBS', val(serv, 'cNBS')], ['Local da Prestação', city(val(serv, 'cLocPrestacao')), 2],
  ]);
  s.row([['Descrição do código', val(inf, 'xTribNac'), 4]]);
  s.text('Descrição do Serviço', M + 3, s.y - 8, 6, s.bold); s.y -= 10;
  s.paragraph(val(serv, 'xDescServ'), 16);

  s.title('TRIBUTAÇÃO MUNICIPAL (ISSQN)');
  s.row([['Tipo de Tributação do ISSQN', val(dps, 'tribISSQN') === '1' ? 'Operação tributável' : val(dps, 'tribISSQN')], ['Município de Incidência', city(val(inf, 'cLocIncid'))], ['Retenção do ISSQN', val(dps, 'tpRetISSQN') === '1' ? 'Não retido' : 'Retido'], ['Desconto Incondicionado', money(val(dpsValues, 'vDescIncond'))]]);
  s.row([['BC ISSQN', money(val(values, 'vBC'))], ['Alíquota Aplicada', val(values, 'pAliqAplic') ? `${val(values, 'pAliqAplic').replace('.', ',')}%` : ''], ['ISSQN Apurado', money(val(values, 'vISSQN'))]]);

  s.title('VALOR TOTAL DA NFS-E');
  s.row([['Valor da Operação / Serviço', money(val(dpsValues, 'vServ'))], ['Desconto Incondicionado', money(val(dpsValues, 'vDescIncond'))], ['Total das Retenções', money(val(values, 'vTotalRet'))], ['Valor Líquido da NFS-e', money(val(values, 'vLiq') || val(dpsValues, 'vServ'))]]);

  s.title('INFORMAÇÕES COMPLEMENTARES');
  s.paragraph(val(serv, 'xInfComp'), 8);
  s.rule();

  const mark = opts.cancelada ? 'CANCELADA' : '';
  if (mark) page.drawText(mark, { x: 110, y: 260, size: 80, font: s.bold, color: rgb(0.85, 0.1, 0.1), rotate: degrees(45), opacity: 0.3 });

  return { pdf: await pdf.save(), filename: `NFSe_${val(inf, 'nNFSe') || 'nota'}_${chave.slice(-8)}.pdf` };
}
