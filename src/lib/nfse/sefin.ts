import { request } from 'node:https';
import { gunzipSync, gzipSync } from 'node:zlib';
import type { Ambiente } from '@/lib/nfse/dps';

// Cliente da Sefin Nacional (API da NFS-e). SOMENTE servidor. Autenticação: TLS mútuo com o certificado A1 do MEI.
// Rotas: POST /nfse {dpsXmlGZipB64}, GET /dps/{id}, POST /nfse/{chave}/eventos {pedidoRegistroEventoXmlGZipB64}.

const BASE: Record<Ambiente, string> = {
  '1': 'https://sefin.nfse.gov.br/SefinNacional',
  '2': 'https://sefin.producaorestrita.nfse.gov.br/SefinNacional',
};

export type Credentials = { keyPem: string; certPem: string; chainPem: string[] };
export type HttpReply = { status: number; body: Record<string, unknown> | null; text: string };
/** Transporte trocável nos testes. */
export type Transport = (url: URL, creds: Credentials, method: 'GET' | 'POST', body?: unknown) => Promise<HttpReply>;
export type SefinMessage = { code: string; text: string };

/** Falha de rede, tempo esgotado ou erro 5xx: não dá para saber se a Sefin gerou a nota. */
export class SefinUnreachable extends Error {}

export const gz64 = (xml: string) => gzipSync(Buffer.from(xml, 'utf8')).toString('base64');
export const ungz64 = (b64: string) => gunzipSync(Buffer.from(b64, 'base64')).toString('utf8');

/** Só fora de produção dá para apontar para outro servidor (testes). Em produção o endereço é fixo. */
function baseUrl(amb: Ambiente): string {
  const override = process.env.NODE_ENV !== 'production' ? process.env.NFSE_URL_SEFIN : undefined;
  return (override || BASE[amb]).replace(/\/$/, '');
}

export const httpsTransport: Transport = (url, creds, method, body) => {
  const data = body === undefined ? undefined : Buffer.from(JSON.stringify(body));
  return new Promise((resolve, reject) => {
    const req = request(url, {
      method,
      key: creds.keyPem,
      cert: [creds.certPem, ...creds.chainPem].join('\n'),
      // Servidor da Sefin conferido pela lista padrão de autoridades; NFSE_CA_PEM acrescenta uma (nunca desliga a conferência).
      ...(process.env.NFSE_CA_PEM ? { ca: [process.env.NFSE_CA_PEM] } : {}),
      headers: { Accept: 'application/json', ...(data ? { 'Content-Type': 'application/json', 'Content-Length': data.length } : {}) },
      timeout: 25_000,
    }, (res) => {
      const parts: Buffer[] = [];
      let size = 0;
      res.on('data', (p: Buffer) => { size += p.length; if (size > 5_000_000) req.destroy(new Error('resposta grande demais')); else parts.push(p); });
      res.on('end', () => {
        const text = Buffer.concat(parts).toString('utf8');
        let json: Record<string, unknown> | null = null;
        try { const v = text ? JSON.parse(text) : null; json = v && typeof v === 'object' ? v : null; } catch { /* página de erro sem JSON */ }
        resolve({ status: res.statusCode ?? 0, body: json, text });
      });
    });
    req.on('timeout', () => req.destroy(new Error('tempo esgotado')));
    req.on('error', (e) => reject(new SefinUnreachable(`Sem resposta da Sefin Nacional: ${e.message}`)));
    if (data) req.write(data);
    req.end();
  });
};

/** A API mistura "Codigo" e "codigo", "erros" e "erro". */
function field(o: Record<string, unknown>, name: string): unknown {
  const k = Object.keys(o).find((x) => x.toLowerCase() === name.toLowerCase());
  return k ? o[k] : undefined;
}

function messages(v: unknown): SefinMessage[] {
  const list = Array.isArray(v) ? v : v ? [v] : [];
  return list.filter((m): m is Record<string, unknown> => !!m && typeof m === 'object').map((m) => ({
    code: String(field(m, 'codigo') ?? ''),
    text: String(field(m, 'descricao') ?? field(m, 'mensagem') ?? '').slice(0, 500) + (field(m, 'complemento') ? ` (${String(field(m, 'complemento')).slice(0, 300)})` : ''),
  }));
}

export function errorsOf(r: HttpReply): SefinMessage[] {
  const list = r.body ? messages(field(r.body, 'erros') ?? field(r.body, 'erro')) : [];
  return list.length ? list : [{ code: `HTTP ${r.status}`, text: r.text.slice(0, 300) || 'Resposta vazia da Sefin Nacional.' }];
}

export type SendResult =
  | { kind: 'autorizada'; chave: string; xml: string; alerts: SefinMessage[] }
  | { kind: 'rejeitada'; errors: SefinMessage[] };

export async function sendDps(amb: Ambiente, creds: Credentials, signedXml: string, transport: Transport = httpsTransport): Promise<SendResult> {
  const r = await transport(new URL(`${baseUrl(amb)}/nfse`), creds, 'POST', { dpsXmlGZipB64: gz64(signedXml) });
  if (r.status >= 500 || r.status === 0) throw new SefinUnreachable(`Sefin Nacional respondeu HTTP ${r.status}.`);
  if (r.status >= 200 && r.status < 300 && r.body) {
    const chave = field(r.body, 'chaveAcesso');
    const b64 = field(r.body, 'nfseXmlGZipB64');
    if (typeof chave === 'string' && /^\d{50}$/.test(chave) && typeof b64 === 'string') {
      return { kind: 'autorizada', chave, xml: ungz64(b64), alerts: messages(field(r.body, 'alertas')) };
    }
  }
  return { kind: 'rejeitada', errors: errorsOf(r) };
}

/** Chave da nota gerada para a DPS, ou null se a Sefin não gerou (usado quando o envio ficou sem resposta). */
export async function chaveForDps(amb: Ambiente, creds: Credentials, idDps: string, transport: Transport = httpsTransport): Promise<string | null> {
  const r = await transport(new URL(`${baseUrl(amb)}/dps/${idDps}`), creds, 'GET');
  if (r.status === 404) return null;
  if (r.status >= 500 || r.status === 0) throw new SefinUnreachable(`Sefin Nacional respondeu HTTP ${r.status}.`);
  const chave = r.body ? field(r.body, 'chaveAcesso') : undefined;
  return typeof chave === 'string' && /^\d{50}$/.test(chave) ? chave : null;
}

/** XML da nota pela chave. */
export async function fetchNfse(amb: Ambiente, creds: Credentials, chave: string, transport: Transport = httpsTransport): Promise<string> {
  const r = await transport(new URL(`${baseUrl(amb)}/nfse/${chave}`), creds, 'GET');
  if (r.status >= 500 || r.status === 0) throw new SefinUnreachable(`Sefin Nacional respondeu HTTP ${r.status}.`);
  const b64 = r.body ? field(r.body, 'nfseXmlGZipB64') : undefined;
  if (r.status !== 200 || typeof b64 !== 'string') throw new Error(`Sefin: nota não encontrada (HTTP ${r.status}).`);
  return ungz64(b64);
}

export type EventResult = { kind: 'registrado'; xml: string } | { kind: 'rejeitado'; errors: SefinMessage[] };

export async function sendEvent(amb: Ambiente, creds: Credentials, chave: string, signedXml: string, transport: Transport = httpsTransport): Promise<EventResult> {
  const r = await transport(new URL(`${baseUrl(amb)}/nfse/${chave}/eventos`), creds, 'POST', { pedidoRegistroEventoXmlGZipB64: gz64(signedXml) });
  if (r.status >= 500 || r.status === 0) throw new SefinUnreachable(`Sefin Nacional respondeu HTTP ${r.status}.`);
  const b64 = r.body ? field(r.body, 'eventoXmlGZipB64') : undefined;
  if (r.status >= 200 && r.status < 300 && typeof b64 === 'string') return { kind: 'registrado', xml: ungz64(b64) };
  return { kind: 'rejeitado', errors: errorsOf(r) };
}

/** Número da nota dentro do XML autorizado (para mostrar na tela). */
export const nfseNumber = (xml: string): string | null => xml.match(/<nNFSe>(\d{1,13})<\/nNFSe>/)?.[1] ?? null;
