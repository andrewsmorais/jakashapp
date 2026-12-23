import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createSign, createVerify, randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { open, seal, vaultReady, VaultError } from '@/lib/certVault';
import { publicInfo } from '@/lib/certStore';
import { CertError, readA1, sameCompany } from '@/lib/certA1';

// Certificados de mentira, criados na hora com o openssl. Não usa rede nem banco.
const dir = mkdtempSync(join(tmpdir(), 'a1-'));
const ssl = (...a: string[]) => execFileSync('openssl', a, { cwd: dir, stdio: 'pipe' });
const CNPJ = '12345678000195';

function make(name: string, o: { org?: string; san?: string; cn?: string; days?: string; legacy?: boolean; pass?: string }) {
  writeFileSync(join(dir, `${name}.cnf`), `[req]\ndistinguished_name=dn\nprompt=no\n[dn]\nCN=${o.cn ?? 'EMPRESA TESTE'}\n[ext]\nbasicConstraints=CA:FALSE\n${o.san === '' ? '' : `subjectAltName=otherName:2.16.76.1.3.3;${o.san ?? `UTF8:${CNPJ}`}`}\n`);
  ssl('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', `${name}ca.key`, '-out', `${name}ca.pem`, '-days', '3650', '-subj', `/O=${o.org ?? 'ICP-Brasil'}/CN=AC Teste`);
  ssl('req', '-new', '-newkey', 'rsa:2048', '-nodes', '-keyout', `${name}.key`, '-out', `${name}.csr`, '-config', `${name}.cnf`);
  ssl('x509', '-req', '-in', `${name}.csr`, '-CA', `${name}ca.pem`, '-CAkey', `${name}ca.key`, '-CAcreateserial', '-out', `${name}.pem`, '-days', o.days ?? '365', '-extfile', `${name}.cnf`, '-extensions', 'ext');
  ssl('pkcs12', '-export', '-inkey', `${name}.key`, '-in', `${name}.pem`, '-certfile', `${name}ca.pem`, '-out', `${name}.pfx`, '-passout', `pass:${o.pass ?? 'senha123'}`, ...(o.legacy ? ['-legacy'] : []));
  return readFileSync(join(dir, `${name}.pfx`));
}
const rejects = (fn: () => unknown, re: RegExp) => assert.throws(fn, (e) => e instanceof CertError && re.test(e.message));

try {
  // Leitura: formato novo (AES) e antigo (RC2/3DES), comum nos A1 brasileiros.
  const modern = make('novo', {});
  for (const pfx of [modern, make('antigo', { legacy: true })]) {
    const c = readA1(pfx, 'senha123');
    assert.equal(c.cnpj, CNPJ);
    assert.equal(c.holder, 'EMPRESA TESTE');
    assert.equal(c.issuer, 'AC Teste');
    assert.equal(c.chainPem.length, 1);
    const s = createSign('RSA-SHA256').update('nota').sign(c.keyPem);
    assert.ok(createVerify('RSA-SHA256').update('nota').verify(c.certPem, s));
  }
  assert.equal(readA1(make('octet', { san: `OCT:${CNPJ}` }), 'senha123').cnpj, CNPJ);
  assert.equal(readA1(make('nome', { san: '', cn: `EMPRESA:${CNPJ}` }), 'senha123').cnpj, CNPJ);

  // Recusas.
  rejects(() => readA1(modern, 'errada'), /Senha/);
  rejects(() => readA1(Buffer.from('nao sou um pfx'), 'x'), /não parece/);
  rejects(() => readA1(Buffer.alloc(200_000), 'x'), /não parece/);
  rejects(() => readA1(make('outra', { org: 'Qualquer' }), 'senha123'), /ICP-Brasil/);
  rejects(() => readA1(make('cpf', { san: '' }), 'senha123'), /CNPJ/);
  rejects(() => readA1(modern, 'senha123', new Date(Date.now() + 400 * 86_400_000)), /vencido/);
  rejects(() => readA1(modern, 'senha123', new Date(Date.now() - 86_400_000)), /ainda não/);

  assert.ok(sameCompany('12.345.678/0001-95', '12345678000276'));
  assert.ok(!sameCompany('12345678000195', '99345678000195'));
  assert.ok(!sameCompany('', ''));

  // Cofre.
  delete process.env.CERT_MASTER_KEY; delete process.env.CERT_MASTER_KEY_PREVIOUS;
  const owner = { userId: 'u1', cnpj: CNPJ };
  assert.equal(vaultReady(), false);
  assert.throws(() => seal('x', owner), VaultError);
  process.env.CERT_MASTER_KEY = 'curta'; assert.equal(vaultReady(), false);

  const k1 = randomBytes(32).toString('base64');
  process.env.CERT_MASTER_KEY = k1;
  assert.equal(vaultReady(), true);
  const s = seal('segredo-çã', owner);
  assert.equal(open(s, owner), 'segredo-çã');
  assert.ok(!JSON.stringify(s).includes('segredo'));
  assert.notEqual(seal('segredo-çã', owner).sealed, s.sealed);
  assert.throws(() => open(s, { ...owner, userId: 'u2' }), VaultError);
  assert.throws(() => open(s, { ...owner, cnpj: '99345678000195' }), VaultError);
  const flip = (t: string) => { const p = t.split('.'); const b = Buffer.from(p[3], 'base64'); b[0] ^= 1; p[3] = b.toString('base64'); return p.join('.'); };
  assert.throws(() => open({ ...s, sealed: flip(s.sealed) }, owner), VaultError);
  assert.throws(() => open({ ...s, wrapped_key: flip(s.wrapped_key) }, owner), VaultError);

  // A tela nunca recebe os campos cifrados.
  const row = { cnpj: CNPJ, holder: 'X', issuer: 'Y', not_after: 'z', created_at: 'w', ...s };
  assert.deepEqual(Object.keys(publicInfo(row)).sort(), ['cnpj', 'created_at', 'holder', 'issuer', 'not_after']);

  // Troca da chave-mestra.
  process.env.CERT_MASTER_KEY = randomBytes(32).toString('base64');
  assert.throws(() => open(s, owner), VaultError);
  process.env.CERT_MASTER_KEY_PREVIOUS = k1;
  assert.equal(open(s, owner), 'segredo-çã');
  console.log('cert-vault: ok');
} finally {
  rmSync(dir, { recursive: true, force: true });
}
