import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { createServer } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { SignedXml } from 'xml-crypto';
import { DOMParser } from '@xmldom/xmldom';
import { readA1 } from '@/lib/certA1';
import { readDps } from '@/lib/nfse/corrigir';
import { buildCancel, buildDps, dpsId, DpsError, type DpsInput, type Leiaute } from '@/lib/nfse/dps';
import { signXml } from '@/lib/nfse/sign';
import { chaveForDps, gz64, httpsTransport, nfseNumber, sendDps, sendEvent, SefinUnreachable, type Transport } from '@/lib/nfse/sefin';
import { cleanText } from '@/lib/nfse/xml';
import { ibgeCode } from '@/lib/ibge';

// DPS do MEI: leiaute conferido no XSD oficial de cada ambiente, assinatura conferida, cliente da Sefin com servidor falso.
// Precisa de openssl e xmllint. Não usa rede de fora nem banco.
const dir = mkdtempSync(join(tmpdir(), 'nfse-'));
const sh = (cmd: string, ...a: string[]) => execFileSync(cmd, a, { cwd: dir, stdio: 'pipe' });
const CNPJ = '12345678000195';

async function main() {
  // --- Certificados de mentira: AC, e-CNPJ do MEI e servidor "Sefin".
  writeFileSync(join(dir, 'a1.cnf'), `[req]\ndistinguished_name=dn\nprompt=no\n[dn]\nCN=MEI TESTE:${CNPJ}\n[ext]\nsubjectAltName=otherName:2.16.76.1.3.3;UTF8:${CNPJ}\n`);
  writeFileSync(join(dir, 'srv.cnf'), `[req]\ndistinguished_name=dn\nprompt=no\n[dn]\nCN=localhost\n[ext]\nsubjectAltName=DNS:localhost\n`);
  sh('openssl', 'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'ca.key', '-out', 'ca.pem', '-days', '30', '-subj', '/O=ICP-Brasil/CN=AC Teste');
  for (const n of ['a1', 'srv']) {
    sh('openssl', 'req', '-new', '-newkey', 'rsa:2048', '-nodes', '-keyout', `${n}.key`, '-out', `${n}.csr`, '-config', `${n}.cnf`);
    sh('openssl', 'x509', '-req', '-in', `${n}.csr`, '-CA', 'ca.pem', '-CAkey', 'ca.key', '-CAcreateserial', '-out', `${n}.pem`, '-days', '30', '-extfile', `${n}.cnf`, '-extensions', 'ext');
  }
  sh('openssl', 'pkcs12', '-export', '-inkey', 'a1.key', '-in', 'a1.pem', '-certfile', 'ca.pem', '-out', 'a1.pfx', '-passout', 'pass:x');
  const a1 = readA1(readFileSync(join(dir, 'a1.pfx')), 'x');
  const creds = { keyPem: a1.keyPem, certPem: a1.certPem, chainPem: a1.chainPem };

  // --- XSD sem as âncoras ^ e $ (no XML Schema elas são letras, não âncoras).
  const xsd: Record<Leiaute, string> = { producao: '', restrita: '' };
  for (const lay of ['producao', 'restrita'] as Leiaute[]) {
    const src = join(process.cwd(), 'tests/fixtures/nfse-xsd', lay);
    const out = join(dir, `xsd-${lay}`);
    mkdirSync(out);
    for (const f of readdirSync(src).filter((x) => x.endsWith('.xsd'))) {
      writeFileSync(join(out, f), readFileSync(join(src, f), 'utf8').replace(/pattern value="\^([^"]*)\$"/g, 'pattern value="$1"'));
    }
    xsd[lay] = out;
  }
  const valid = (xml: string, lay: Leiaute, root = 'DPS') => {
    const f = join(dir, `doc-${Math.random()}.xml`);
    writeFileSync(f, xml);
    try { sh('xmllint', '--noout', '--schema', join(xsd[lay], `${root}_v1.01.xsd`), f); return true; } catch { return false; }
  };

  // --- Montagem.
  const base: DpsInput = {
    ambiente: '2', cnpj: CNPJ, im: null, cLocEmi: '3554102', serie: '900', numero: 1, competencia: '2026-12-20', emitidaEm: new Date('2026-12-23T15:00:00Z'),
    tomador: { doc: '11222333000181', name: 'Cliente “Ótimo” Ltda – filial', email: 'a@b.com', phone: '(12) 98166-7389',
      address: { cMun: '3550308', cep: '01001000', street: 'Praça da Sé', number: '', district: 'Sé' } },
    cLocPrestacao: '3554102', cTribNac: '010701', cTribMun: null, cNBS: '115013000', descricao: 'Suporte técnico 😀\n\nmês de dezembro',
    vServ: 1500, vDescIncond: 100,
  };
  assert.equal(dpsId('3554102', CNPJ, '900', 1), `DPS35541022${CNPJ}00900000000000000001`);
  assert.equal(dpsId('3554102', CNPJ, '900', 1).length, 45);

  for (const lay of ['producao', 'restrita'] as Leiaute[]) {
    const other: Leiaute = lay === 'producao' ? 'restrita' : 'producao';
    for (const tomador of [base.tomador, { doc: '52998224725', name: 'Fulano' }, null]) {
      const { id, xml } = buildDps({ ...base, leiaute: lay, tomador });
      assert.ok(valid(xml, lay), `DPS ${lay} reprovou no XSD do próprio ambiente`);
      if (tomador) assert.ok(!valid(xml, other), `DPS ${lay} deveria reprovar no XSD de ${other}`);
      const signed = signXml(xml, 'infDPS', a1.keyPem, a1.certPem);
      assert.ok(valid(signed, lay), `DPS ${lay} assinada reprovou no XSD`);
      assert.ok(signed.includes(`URI="#${id}"`));
      const doc = new DOMParser().parseFromString(signed, 'text/xml');
      const node = doc.getElementsByTagNameNS('http://www.w3.org/2000/09/xmldsig#', 'Signature')[0];
      const v = new SignedXml({ publicCert: a1.certPem });
      v.loadSignature(node as unknown as Node);
      assert.ok(v.checkSignature(signed), 'assinatura não confere');
      const tampered = () => { const w = new SignedXml({ publicCert: a1.certPem }); w.loadSignature(node as unknown as Node); return w.checkSignature(signed.replace('1500.00', '9500.00')); };
      let accepted = false;
      try { accepted = tampered(); } catch { accepted = false; }
      assert.equal(accepted, false, 'nota alterada passou na assinatura');
    }
  }
  // --- Substituição: passa no XSD dos dois ambientes; motivo curto ou chave errada nem monta.
  const subst = { chave: '3'.repeat(50), motivo: '99' as const, texto: 'Descrição do serviço incompleta' };
  for (const lay of ['producao', 'restrita'] as Leiaute[]) {
    const r = buildDps({ ...base, leiaute: lay, subst });
    assert.ok(valid(signXml(r.xml, 'infDPS', a1.keyPem, a1.certPem), lay), `substituição reprovou no XSD de ${lay}`);
    // ler de volta e montar de novo dá o mesmo conteúdo (é daí que sai a nota corrigida)
    const again = buildDps({ ...readDps(r.xml), leiaute: lay, serie: base.serie, numero: base.numero, emitidaEm: base.emitidaEm, subst });
    assert.equal(again.xml, r.xml);
  }
  assert.throws(() => buildDps({ ...base, subst: { ...subst, texto: 'curto' } }), DpsError);
  assert.throws(() => buildDps({ ...base, subst: { ...subst, chave: '123' } }), DpsError);

  const { xml } = buildDps({ ...base, leiaute: 'producao' });
  assert.ok(xml.includes('<xNome>Cliente &quot;Ótimo&quot; Ltda - filial</xNome>'));
  assert.ok(xml.includes('<nro>S/N</nro>'));
  assert.ok(xml.includes('<xDescServ>Suporte técnico\nmês de dezembro</xDescServ>'));
  assert.ok(xml.includes('<opSimpNac>2</opSimpNac>') && !xml.includes('pAliq') && !xml.includes('IBSCBS') && xml.includes('<indTotTrib>0</indTotTrib>'));
  assert.ok(xml.includes('<dhEmi>2026-12-23T11:59:30-03:00</dhEmi>'));
  assert.ok(xml.includes('<vDescIncond>100.00</vDescIncond>') && xml.includes('<fone>12981667389</fone>') && xml.includes('<serie>900</serie>'));

  for (const bad of [{ cnpj: 'AB345678000195' }, { cTribNac: '1.07.01' }, { vServ: 0 }, { vDescIncond: 2000 }, { descricao: '😀' }, { tomador: { doc: '123', name: 'x' } }, { numero: 0 }]) {
    assert.throws(() => buildDps({ ...base, ...bad } as DpsInput), DpsError, JSON.stringify(bad));
  }

  // --- Cancelamento.
  const chave = '35541022123456780001950000000000000126121234567891';
  const c = buildCancel({ ambiente: '2', cnpj: CNPJ, chave, motivo: '1', texto: 'Valor digitado errado na nota', at: new Date() });
  assert.equal(c.id.length, 59);
  const cs = signXml(c.xml, 'infPedReg', a1.keyPem, a1.certPem);
  for (const lay of ['producao', 'restrita'] as Leiaute[]) assert.ok(valid(cs, lay, 'pedRegEvento'), `cancelamento reprovou em ${lay}`);
  assert.throws(() => buildCancel({ ambiente: '2', cnpj: CNPJ, chave, motivo: '9', texto: 'curto', at: new Date() }), DpsError);

  // --- Texto e municípios.
  assert.equal(cleanText('  a\u00A0 b  ', 10), 'a b');
  assert.equal(cleanText('x'.repeat(30), 5), 'xxxxx');
  assert.equal(ibgeCode('Taubaté', 'sp'), '3554102');
  assert.equal(ibgeCode('SAO JOAO D ALIANCA', 'GO'), '5220009');
  assert.equal(ibgeCode('Taubaté', 'RJ'), null);
  assert.equal(ibgeCode('', 'SP'), null);

  // --- Respostas da Sefin (transporte falso).
  const nfseXml = '<NFSe><infNFSe><nNFSe>17</nNFSe></infNFSe></NFSe>';
  const reply = (status: number, body: unknown): Transport => async () => ({ status, body: body as Record<string, unknown>, text: JSON.stringify(body) });
  const ok = await sendDps('2', creds, '<DPS/>', reply(201, { chaveAcesso: chave, nfseXmlGZipB64: gz64(nfseXml), alertas: [{ Codigo: 'A1', Descricao: 'aviso' }] }));
  assert.equal(ok.kind, 'autorizada');
  if (ok.kind === 'autorizada') { assert.equal(ok.chave, chave); assert.equal(nfseNumber(ok.xml), '17'); assert.equal(ok.alerts[0].code, 'A1'); }
  const rej = await sendDps('2', creds, '<DPS/>', reply(400, { erros: [{ Codigo: 'E0116', Descricao: 'A IM deve ser informada' }] }));
  assert.deepEqual(rej, { kind: 'rejeitada', errors: [{ code: 'E0116', text: 'A IM deve ser informada' }] });
  const rej2 = await sendEvent('2', creds, chave, '<x/>', reply(400, { erro: { codigo: 'E1831', descricao: 'não existe' } }));
  assert.equal(rej2.kind === 'rejeitado' && rej2.errors[0].code, 'E1831');
  await assert.rejects(sendDps('2', creds, '<DPS/>', reply(503, null)), SefinUnreachable);
  assert.equal(await chaveForDps('2', creds, 'DPS1', reply(404, { erro: [] })), null);
  assert.equal(await chaveForDps('2', creds, 'DPS1', reply(200, { chaveAcesso: chave })), chave);

  // --- TLS mútuo de verdade, contra um servidor local que exige o certificado do MEI.
  let seen: { cn?: string; body?: string; path?: string } = {};
  const server = createServer({ key: readFileSync(join(dir, 'srv.key')), cert: readFileSync(join(dir, 'srv.pem')), ca: readFileSync(join(dir, 'ca.pem')), requestCert: true, rejectUnauthorized: true }, (req, res) => {
    const parts: Buffer[] = [];
    req.on('data', (p) => parts.push(p));
    req.on('end', () => {
      const peer = (req.socket as import('node:tls').TLSSocket).getPeerCertificate();
      const body = JSON.parse(Buffer.concat(parts).toString());
      seen = { cn: String(peer.subject?.CN), body: gunzipSync(Buffer.from(body.dpsXmlGZipB64, 'base64')).toString(), path: req.url };
      res.writeHead(201, { 'Content-Type': 'application/json' }).end(JSON.stringify({ chaveAcesso: chave, nfseXmlGZipB64: gz64(nfseXml) }));
    });
  });
  await new Promise<void>((r) => server.listen(0, r));
  const port = (server.address() as import('node:net').AddressInfo).port;
  process.env.NFSE_URL_SEFIN = `https://localhost:${port}/SefinNacional`;
  process.env.NFSE_CA_PEM = readFileSync(join(dir, 'ca.pem'), 'utf8');
  try {
    const r = await sendDps('2', creds, '<DPS>ok</DPS>', httpsTransport);
    assert.equal(r.kind, 'autorizada');
    assert.equal(seen.cn, `MEI TESTE:${CNPJ}`);
    assert.equal(seen.body, '<DPS>ok</DPS>');
    assert.equal(seen.path, '/SefinNacional/nfse');
    // Sem a autoridade extra, o servidor desconhecido é recusado (a conferência do TLS nunca é desligada).
    delete process.env.NFSE_CA_PEM;
    await assert.rejects(sendDps('2', creds, '<DPS/>', httpsTransport), SefinUnreachable);
  } finally {
    server.close();
    delete process.env.NFSE_URL_SEFIN;
  }
  console.log('nfse: ok');
}

main().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => rmSync(dir, { recursive: true, force: true }));
