import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { randomBytes, randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import type { SupabaseClient } from '@supabase/supabase-js';
import { readA1 } from '@/lib/certA1';
import { saveCert } from '@/lib/certStore';
import { cancelNfse, checkNfse, correctionData, emitNfse, nfsePdfSource, replaceNfse } from '@/lib/nfse/emit';
import { buildDanfse } from '@/lib/nfse/danfse';
import { gz64, type Transport } from '@/lib/nfse/sefin';
import { EMPTY_TOMADOR } from '@/lib/meiNota';

// Fluxo da emissão com um banco de mentira (em memória) e uma Sefin de mentira. Precisa de openssl. Sem rede, sem banco.

type Row = Record<string, unknown>;
/** Imita o pedaço do cliente do Supabase que o código usa. */
function fakeDb(tables: Record<string, Row[]>) {
  const unique: Record<string, string[][]> = { mei_nfse: [['user_id', 'ambiente', 'serie', 'n_dps'], ['ambiente', 'id_dps']], company_certificates: [['user_id']] };
  function q(table: string) {
    const rows = (tables[table] ??= []);
    let filters: [string, string, unknown][] = [];
    let op: 'select' | 'insert' | 'update' | 'upsert' | 'delete' = 'select';
    let payload: Row | null = null;
    let order: [string, boolean] | null = null;
    let lim = Infinity;
    const match = (r: Row) => filters.every(([k, f, v]) => (f === 'eq' ? r[k] === v : f === 'gte' ? String(r[k]) >= String(v) : true));
    const run = (): { data: unknown; error: { code?: string; message: string } | null; count?: number } => {
      if (op === 'insert' || op === 'upsert') {
        const row: Row = { id: randomUUID(), created_at: new Date().toISOString(), ...payload! };
        for (const cols of unique[table] ?? []) {
          const clash = rows.findIndex((r) => cols.every((c) => r[c] === row[c]));
          if (clash >= 0) { if (op === 'upsert') { rows[clash] = { ...rows[clash], ...row }; return { data: [rows[clash]], error: null }; } return { data: null, error: { code: '23505', message: 'duplicate' } }; }
        }
        rows.push(row); return { data: [row], error: null };
      }
      let found = rows.filter(match);
      if (op === 'update') { found.forEach((r) => Object.assign(r, payload)); return { data: found, error: null }; }
      if (op === 'delete') { found.forEach((r) => rows.splice(rows.indexOf(r), 1)); return { data: found, error: null }; }
      if (order) { const [k, asc] = order; found = [...found].sort((a, b) => (Number(a[k]) - Number(b[k])) * (asc ? 1 : -1)); }
      found = found.slice(0, lim);
      return { data: found, error: null, count: found.length };
    };
    const b = {
      select: () => b, insert: (p: Row) => { op = 'insert'; payload = p; return b; }, upsert: (p: Row) => { op = 'upsert'; payload = p; return b; },
      update: (p: Row) => { op = 'update'; payload = p; return b; }, delete: () => { op = 'delete'; return b; },
      eq: (k: string, v: unknown) => { filters.push([k, 'eq', v]); return b; }, gte: (k: string, v: unknown) => { filters.push([k, 'gte', v]); return b; },
      order: (k: string, o?: { ascending?: boolean }) => { order = [k, o?.ascending !== false]; return b; }, limit: (n: number) => { lim = n; return b; },
      maybeSingle: async () => { const r = run(); return { data: (r.data as Row[] | null)?.[0] ?? null, error: r.error }; },
      single: async () => { const r = run(); const d = (r.data as Row[] | null)?.[0]; return d ? { data: d, error: null } : { data: null, error: r.error ?? { message: 'no rows' } }; },
      then: (res: (v: unknown) => unknown) => { const r = run(); filters = []; return Promise.resolve(r).then(res); },
    };
    return b;
  }
  return { from: q } as unknown as SupabaseClient;
}

const dir = mkdtempSync(join(tmpdir(), 'emit-'));
const sh = (...a: string[]) => execFileSync('openssl', a, { cwd: dir, stdio: 'pipe' });
const CNPJ = '12345678000195';
const USER = randomUUID();

async function main() {
  process.env.CERT_MASTER_KEY = randomBytes(32).toString('base64');
  delete process.env.NFSE_AMBIENTE;
  writeFileSync(join(dir, 'a1.cnf'), `[req]\ndistinguished_name=dn\nprompt=no\n[dn]\nCN=MEI TESTE:${CNPJ}\n[ext]\nsubjectAltName=otherName:2.16.76.1.3.3;UTF8:${CNPJ}\n`);
  sh('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'ca.key', '-out', 'ca.pem', '-days', '30', '-subj', '/O=ICP-Brasil/CN=AC Teste');
  sh('req', '-new', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'a1.key', '-out', 'a1.csr', '-config', 'a1.cnf');
  sh('x509', '-req', '-in', 'a1.csr', '-CA', 'ca.pem', '-CAkey', 'ca.key', '-CAcreateserial', '-out', 'a1.pem', '-days', '30', '-extfile', 'a1.cnf', '-extensions', 'ext');
  sh('pkcs12', '-export', '-inkey', 'a1.key', '-in', 'a1.pem', '-out', 'a1.pfx', '-passout', 'pass:x');

  const tables: Record<string, Row[]> = {
    profiles: [{ id: USER, business_name: 'MEI TESTE', business_cnpj: '12.345.678/0001-95', business_municipio: 'Taubaté', business_uf: 'SP', business_im: null, business_cep: null, business_address: null }],
  };
  const db = fakeDb(tables);
  const input = {
    date: '2026-12-20', discount: 0, service: { city: '', ctribNac: '', nbs: '', municipalCode: '' },
    tomador: { ...EMPTY_TOMADOR, name: 'Cliente Ltda', document: '11.222.333/0001-81', city: 'São Paulo', uf: 'SP', cep: '01001-000', address: 'Praça da Sé', address_number: '1', neighborhood: 'Sé' },
    lines: [{ itemId: null, name: 'Suporte técnico', quantity: 2, unitPrice: 250, ctribNac: '01.07.01', nbs: '1.1501.30.00' }],
  };

  // Sem certificado: recusa antes de numerar.
  const noCert = await emitNfse(db, USER, input);
  assert.deepEqual(noCert, { kind: 'erro', message: 'Guarde um certificado A1 válido em Pacote MEI > Certificado digital antes de emitir.' });
  assert.equal((tables.mei_nfse ?? []).length, 0);

  await saveCert(db, USER, readA1(readFileSync(join(dir, 'a1.pfx')), 'x'));

  // Pendência da ficha (sem código de tributação).
  const pend = await emitNfse(db, USER, { ...input, lines: [{ ...input.lines[0], ctribNac: '' }] });
  assert.equal(pend.kind, 'pendencias');

  // Município do MEI que não existe na tabela do IBGE.
  tables.profiles[0].business_municipio = 'Cidade Inventada';
  assert.equal((await emitNfse(db, USER, input)).kind, 'erro');
  tables.profiles[0].business_municipio = 'Taubaté';

  // Autorizada.
  const chave = '35541022123456780001950000000000000126121234567891';
  let sent = '';
  const sefinOk: Transport = async (url, _c, _m, body) => {
    assert.equal(url.host, 'sefin.producaorestrita.nfse.gov.br'); // sem NFSE_AMBIENTE=1, sempre teste
    sent = gunzipSync(Buffer.from((body as { dpsXmlGZipB64: string }).dpsXmlGZipB64, 'base64')).toString();
    return { status: 201, body: { chaveAcesso: chave, nfseXmlGZipB64: gz64('<NFSe><nNFSe>5</nNFSe></NFSe>') }, text: '' };
  };
  const ok = await emitNfse(db, USER, input, { transport: sefinOk, now: new Date('2026-12-23T15:00:00Z') });
  assert.equal(ok.kind, 'enviada');
  if (ok.kind === 'enviada') { assert.equal(ok.row.status, 'autorizada'); assert.equal(ok.row.n_dps, 1); assert.equal(ok.row.chave, chave); assert.equal(ok.row.n_nfse, '5'); assert.equal(ok.row.valor, 500); }
  assert.ok(sent.includes('<tpAmb>2</tpAmb>') && sent.includes('<cLocEmi>3554102</cLocEmi>') && sent.includes('<cMun>3550308</cMun>') && sent.includes('<cTribNac>010701</cTribNac>') && sent.includes('<cNBS>115013000</cNBS>') && sent.includes('<Signature'));
  assert.ok(sent.includes('<vServ>500.00</vServ>') && sent.includes(`<DPS xmlns=`) && sent.includes(`Id="DPS35541022${CNPJ}00900000000000000001"`));

  // Recusada: guarda os erros e o próximo número sobe.
  const rej = await emitNfse(db, USER, input, { transport: async () => ({ status: 400, body: { erros: [{ Codigo: 'E0116', Descricao: 'IM' }] }, text: '' }) });
  assert.ok(rej.kind === 'enviada' && rej.row.status === 'rejeitada' && rej.row.n_dps === 2 && rej.row.erros?.[0].code === 'E0116');

  // Sem resposta, depois conferir.
  const lost = await emitNfse(db, USER, input, { transport: async () => { throw new (await import('@/lib/nfse/sefin')).SefinUnreachable('caiu'); } });
  assert.ok(lost.kind === 'enviada' && lost.row.status === 'sem_resposta' && lost.row.n_dps === 3);
  if (lost.kind === 'enviada') {
    const conf = await checkNfse(db, USER, lost.row.id, async (url) => url.pathname.includes('/dps/')
      ? { status: 200, body: { chaveAcesso: chave.replace(/1$/, '2') }, text: '' }
      : { status: 200, body: { nfseXmlGZipB64: gz64('<nNFSe>6</nNFSe>') }, text: '' });
    assert.ok(conf.kind === 'ok' && conf.row.status === 'autorizada' && conf.row.n_nfse === '6');
    assert.equal((await checkNfse(db, USER, lost.row.id)).kind, 'erro'); // já conferida
  }

  // Cancelamento.
  if (ok.kind === 'enviada') {
    assert.equal((await cancelNfse(db, USER, ok.row.id, '1', 'curto')).kind, 'erro');
    assert.equal((await cancelNfse(db, randomUUID(), ok.row.id, '1', 'Valor digitado errado na nota')).kind, 'erro'); // nota de outra pessoa
    let evPath = '';
    const canc = await cancelNfse(db, USER, ok.row.id, '1', 'Valor digitado errado na nota', { transport: async (url, _c, _m, body) => {
      evPath = url.pathname;
      assert.ok(gunzipSync(Buffer.from((body as { pedidoRegistroEventoXmlGZipB64: string }).pedidoRegistroEventoXmlGZipB64, 'base64')).toString().includes(`<chNFSe>${chave}</chNFSe>`));
      return { status: 201, body: { eventoXmlGZipB64: gz64('<evento/>') }, text: '' };
    } });
    assert.ok(canc.kind === 'ok' && canc.row.status === 'cancelada');
    assert.equal(evPath, `/SefinNacional/nfse/${chave}/eventos`);
  }

  // Corrigir nota (substituição).
  {
    const reply = (key: string, n: number): Transport => async (_u, _c, _m, body) => {
      sent = gunzipSync(Buffer.from((body as { dpsXmlGZipB64: string }).dpsXmlGZipB64, 'base64')).toString();
      return { status: 201, body: { chaveAcesso: key, nfseXmlGZipB64: gz64(`<nNFSe>${n}</nNFSe>`) }, text: '' };
    };
    const down: Transport = async () => { throw new (await import('@/lib/nfse/sefin')).SefinUnreachable('caiu'); };
    const get = (id: string) => tables.mei_nfse.find((r) => r.id === id)!;
    const k1 = '4'.repeat(50), k2 = '5'.repeat(50), k3 = '6'.repeat(50);
    const first = await emitNfse(db, USER, { ...input, discount: 50 }, { transport: reply(k1, 10) });
    assert.ok(first.kind === 'enviada');
    const oldId = first.row.id;
    const d = await correctionData(db, USER, oldId);
    assert.ok(d.kind === 'ok' && d.temTomador && d.correcao.city === 'Taubaté/SP' && d.correcao.ctribNac === '010701' && d.correcao.tomadorCity === 'São Paulo/SP');
    const c = d.correcao;
    const why = 'Descrição do serviço incompleta';
    const msg = async (p: ReturnType<typeof replaceNfse>) => { const r = await p; return r.kind === 'erro' ? r.message : r.kind; };
    const count = tables.mei_nfse.length;

    assert.match(await msg(replaceNfse(db, USER, oldId, c, '99', why)), /Nada mudou/);
    assert.match(await msg(replaceNfse(db, randomUUID(), oldId, { ...c, descricao: 'x' }, '99', why)), /Só dá para corrigir/); // nota de outra pessoa
    assert.match(await msg(replaceNfse(db, USER, oldId, { ...c, descricao: 'x' }, '99', 'curto')), /15 letras/);
    assert.match(await msg(replaceNfse(db, USER, oldId, { ...c, city: 'Lugar Nenhum/SP' }, '99', why)), /Não achei/);
    assert.match(await msg(replaceNfse(db, USER, oldId, { ...c, neighborhood: '' }, '99', why)), /endereço do cliente/);
    assert.equal(tables.mei_nfse.length, count); // nenhum erro gastou número

    // Recusada pela Sefin: a antiga continua valendo e dá para tentar de novo.
    const fix = { ...c, descricao: 'Suporte técnico em dezembro\nvisita e troca de peça', phone: '(12) 3333-4444' };
    const no = await replaceNfse(db, USER, oldId, fix, '99', why, { transport: async () => ({ status: 400, body: { erros: [{ Codigo: 'E0050', Descricao: 'prazo' }] }, text: '' }) });
    assert.ok(no.kind === 'enviada' && no.row.status === 'rejeitada' && no.row.substitui === oldId && get(oldId).status === 'autorizada');

    // Sem resposta: trava outra troca e o cancelamento até conferir; conferindo, a antiga vira "substituida".
    const wait = await replaceNfse(db, USER, oldId, fix, '99', why, { transport: down });
    assert.ok(wait.kind === 'enviada' && wait.row.status === 'sem_resposta');
    assert.match(await msg(replaceNfse(db, USER, oldId, fix, '99', why)), /sem resposta/);
    assert.equal((await cancelNfse(db, USER, oldId, '1', 'Valor digitado errado na nota')).kind, 'erro');
    const done = await checkNfse(db, USER, wait.row.id, async (url) => url.pathname.includes('/dps/')
      ? { status: 200, body: { chaveAcesso: k2 }, text: '' } : { status: 200, body: { nfseXmlGZipB64: gz64('<nNFSe>11</nNFSe>') }, text: '' });
    assert.ok(done.kind === 'ok' && done.row.status === 'autorizada' && get(oldId).status === 'substituida');
    const src = await nfsePdfSource(db, USER, oldId);
    assert.ok(src.kind === 'ok' && src.marca === 'substituida');
    assert.match(await msg(replaceNfse(db, USER, oldId, fix, '99', why)), /Só dá para corrigir/);

    // Autorizada direto, corrigindo a nota já corrigida. Valor, desconto, data e tomador saem iguais aos da primeira.
    const again = await replaceNfse(db, USER, wait.row.id, { ...fix, city: 'Campinas/SP' }, '05', why, { transport: reply(k3, 12) });
    assert.ok(again.kind === 'enviada' && again.row.status === 'autorizada' && get(wait.row.id).status === 'substituida');
    assert.ok(sent.includes(`<subst><chSubstda>${k2}</chSubstda><cMotivo>05</cMotivo><xMotivo>${why}</xMotivo></subst><prest>`));
    for (const same of ['<dCompet>2026-12-20</dCompet>', '<CNPJ>11222333000181</CNPJ>', '<xNome>Cliente Ltda</xNome>', '<vServ>500.00</vServ>', '<vDescIncond>50.00</vDescIncond>']) assert.ok(sent.includes(same), same);
    assert.ok(sent.includes('<cLocPrestacao>3509502</cLocPrestacao>') && sent.includes('<fone>1233334444</fone>') && sent.includes('visita e troca de peça'));
    assert.equal(Number(get(again.row.id).valor), Number(get(oldId).valor));

    // Se o registro da antiga não foi acertado na hora, a próxima tentativa acerta em vez de mandar outra nota.
    get(wait.row.id).status = 'autorizada';
    assert.match(await msg(replaceNfse(db, USER, wait.row.id, fix, '99', why)), /já foi trocada/);
    assert.equal(get(wait.row.id).status, 'substituida');
  }

  // Certificado de outra empresa.
  tables.profiles[0].business_cnpj = '11.222.333/0001-81';
  assert.deepEqual(await emitNfse(db, USER, { ...input, tomador: null }), { kind: 'erro', message: 'O CNPJ do certificado guardado é diferente do CNPJ do seu MEI.' });

  // Produção só com NFSE_AMBIENTE=1.
  tables.profiles[0].business_cnpj = CNPJ;
  process.env.NFSE_AMBIENTE = '1';
  let host = '';
  await emitNfse(db, USER, { ...input, tomador: null }, { transport: async (url) => { host = url.host; return { status: 400, body: { erros: [] }, text: '' }; } });
  assert.equal(host, 'sefin.nfse.gov.br');
  delete process.env.NFSE_AMBIENTE;

  // Nenhum XML com chave privada foi guardado.
  assert.ok(!JSON.stringify(tables).includes('PRIVATE KEY'));
  // PDF da nota: monta a partir de um XML como o da Sefin, só para o dono
  const key = '3'.repeat(50);
  const nfse = `<NFSe xmlns="http://www.sped.fazenda.gov.br/nfse"><infNFSe Id="NFS${key}"><nNFSe>7</nNFSe><dhProc>2026-12-20T10:00:00-03:00</dhProc><emit><CNPJ>${CNPJ}</CNPJ><xNome>MEI TESTE çãé \u{1F600}</xNome></emit><valores><vLiq>500.00</vLiq></valores>${sent.slice(sent.indexOf('<DPS'))}</infNFSe></NFSe>`;
  const out = await buildDanfse(nfse, { marca: 'cancelada' });
  assert.equal(Buffer.from(out.pdf.slice(0, 5)).toString(), '%PDF-');
  assert.equal(out.filename, 'NFSe_7_33333333.pdf');
  if (process.env.SAVE_PDF) writeFileSync(process.env.SAVE_PDF, out.pdf);
  await assert.rejects(buildDanfse('<x/>'));
  tables.mei_nfse.push({ id: 'pdf-1', user_id: USER, ambiente: '2', status: 'autorizada', chave: key, xml_nfse: nfse });
  assert.equal((await nfsePdfSource(db, USER, 'pdf-1')).kind, 'ok');
  assert.equal((await nfsePdfSource(db, randomUUID(), 'pdf-1')).kind, 'erro');
  console.log('nfse-emit: ok');
}

main().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => rmSync(dir, { recursive: true, force: true }));
