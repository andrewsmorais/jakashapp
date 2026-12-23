import { SignedXml } from 'xml-crypto';

// Assinatura XMLDSig da DPS e do pedido de evento. SOMENTE servidor.
// Padrão dos documentos fiscais: RSA-SHA1, C14N 1.0 inclusiva, envelopada, <Signature> logo depois do elemento assinado.
// Aceito pela Sefin Nacional em testes reais de terceiros (out/2026); NFSE_ASSINATURA=sha256 troca para SHA-256.

const C14N = 'http://www.w3.org/TR/2001/REC-xml-c14n-20010315';
const ENVELOPED = 'http://www.w3.org/2000/09/xmldsig#enveloped-signature';
const ALG = {
  sha1: { sig: 'http://www.w3.org/2000/09/xmldsig#rsa-sha1', digest: 'http://www.w3.org/2000/09/xmldsig#sha1' },
  sha256: { sig: 'http://www.w3.org/2001/04/xmldsig-more#rsa-sha256', digest: 'http://www.w3.org/2001/04/xmlenc#sha256' },
} as const;

export function signXml(xml: string, element: 'infDPS' | 'infPedReg', keyPem: string, certPem: string): string {
  const alg = ALG[process.env.NFSE_ASSINATURA === 'sha256' ? 'sha256' : 'sha1'];
  const xpath = `//*[local-name(.)='${element}']`;
  const sig = new SignedXml({ privateKey: keyPem, publicCert: certPem, signatureAlgorithm: alg.sig, canonicalizationAlgorithm: C14N });
  sig.addReference({ xpath, transforms: [ENVELOPED, C14N], digestAlgorithm: alg.digest });
  sig.computeSignature(xml, { location: { reference: xpath, action: 'after' } });
  return sig.getSignedXml();
}
