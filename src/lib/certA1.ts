import forge from 'node-forge';
import { createHash, createPrivateKey, createPublicKey, X509Certificate } from 'node:crypto';
import { cleanDocument, isValidCnpj } from '@/lib/meiNota';

// Leitura do certificado digital A1 (.pfx/.p12). SOMENTE servidor.
// node-forge e não o crypto do Node: muitos A1 brasileiros usam cifras antigas (RC2/3DES) que o OpenSSL 3 recusa.
// Não confere a cadeia até a AC Raiz nem revogação: isso quem faz é a Sefin/SEFAZ ao receber a nota.

export const MAX_PFX_BYTES = 100_000;

export type CertA1 = {
  cnpj: string; holder: string; issuer: string; fingerprint: string;
  notBefore: Date; notAfter: Date;
  keyPem: string; certPem: string; chainPem: string[];
};

/** Mensagem pronta para mostrar à pessoa. */
export class CertError extends Error {}

const OID_CNPJ = '2.16.76.1.3.3'; // ICP-Brasil: CNPJ da empresa no "nome alternativo" do certificado

function textOf(node: unknown): string {
  const v = (node as { value?: unknown } | undefined)?.value;
  if (typeof v === 'string') return v;
  return Array.isArray(v) ? v.map(textOf).join('') : '';
}

function cnpjFrom(cert: forge.pki.Certificate): string | null {
  const san = cert.getExtension('subjectAltName') as { altNames?: { type: number; value: unknown }[] } | null;
  for (const n of san?.altNames ?? []) {
    if (n.type !== 0 || !Array.isArray(n.value)) continue;
    const [oid, ...rest] = n.value as { value: unknown }[];
    if (typeof oid?.value !== 'string' || forge.asn1.derToOid(oid.value) !== OID_CNPJ) continue;
    const doc = cleanDocument(rest.map(textOf).join(''));
    if (isValidCnpj(doc)) return doc;
  }
  // Alternativa: nome no padrão "EMPRESA LTDA:12345678000195".
  const tail = cleanDocument(String(cert.subject.getField('CN')?.value ?? '').split(':').pop());
  return isValidCnpj(tail) ? tail : null;
}

export function readA1(pfx: Buffer, password: string, now = new Date()): CertA1 {
  if (!pfx.length || pfx.length > MAX_PFX_BYTES) throw new CertError('O arquivo não parece um certificado A1 (.pfx ou .p12).');
  let asn1: forge.asn1.Asn1;
  try { asn1 = forge.asn1.fromDer(pfx.toString('binary')); } catch { throw new CertError('O arquivo não parece um certificado A1 (.pfx ou .p12).'); }

  let p12: forge.pkcs12.Pkcs12Pfx;
  try { p12 = forge.pkcs12.pkcs12FromAsn1(asn1, false, password); } catch (e) {
    throw new CertError(/password|MAC|decrypt/i.test((e as Error).message) ? 'Senha do certificado incorreta.' : 'Não consegui ler este certificado. Confira o arquivo e a senha.');
  }

  const { pkcs8ShroudedKeyBag, keyBag, certBag } = forge.pki.oids;
  const key = [...(p12.getBags({ bagType: pkcs8ShroudedKeyBag })[pkcs8ShroudedKeyBag] ?? []), ...(p12.getBags({ bagType: keyBag })[keyBag] ?? [])].find((b) => b.key)?.key;
  const certs = (p12.getBags({ bagType: certBag })[certBag] ?? []).flatMap((b) => (b.cert ? [b.cert] : []));
  if (!key) throw new CertError('Este arquivo não tem a chave privada. Exporte o certificado A1 com a chave.');

  const keyPem = forge.pki.privateKeyToPem(key);
  const spki = (k: ReturnType<typeof createPublicKey>) => k.export({ type: 'spki', format: 'der' }).toString('base64');
  const mine = spki(createPublicKey(createPrivateKey(keyPem)));
  const pems = certs.map((c) => ({ cert: c, pem: forge.pki.certificateToPem(c) }));
  const leaf = pems.find((p) => spki(new X509Certificate(p.pem).publicKey) === mine);
  if (!leaf) throw new CertError('A chave privada não combina com o certificado do arquivo.');

  const { cert, pem } = leaf;
  if (String(cert.issuer.getField('O')?.value ?? '') !== 'ICP-Brasil') throw new CertError('Este certificado não é da ICP-Brasil. A nota fiscal exige um e-CNPJ A1.');
  if (cert.validity.notAfter <= now) throw new CertError('Este certificado está vencido. É preciso renovar com a certificadora.');
  if (cert.validity.notBefore > now) throw new CertError('Este certificado ainda não começou a valer.');
  const cnpj = cnpjFrom(cert);
  if (!cnpj) throw new CertError('Não achei um CNPJ neste certificado. Use um e-CNPJ (e não um e-CPF).');

  const name = (v: unknown) => String(v ?? '').slice(0, 160);
  return {
    cnpj, holder: name(cert.subject.getField('CN')?.value).split(':')[0] || cnpj, issuer: name(cert.issuer.getField('CN')?.value) || 'ICP-Brasil',
    fingerprint: createHash('sha256').update(new X509Certificate(pem).raw).digest('hex'),
    notBefore: cert.validity.notBefore, notAfter: cert.validity.notAfter,
    keyPem, certPem: pem, chainPem: pems.filter((p) => p !== leaf).map((p) => p.pem),
  };
}

/** Mesma empresa: os 8 primeiros caracteres do CNPJ (a matriz pode assinar pela filial). */
export const sameCompany = (a: string | null | undefined, b: string | null | undefined): boolean => {
  const x = cleanDocument(a); const y = cleanDocument(b);
  return x.length === 14 && y.length === 14 && x.slice(0, 8) === y.slice(0, 8);
};
