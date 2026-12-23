// Pedaços de XML da NFS-e Nacional. Funções puras.

export const NFSE_NS = 'http://www.sped.fazenda.gov.br/nfse';

export const escapeXml = (v: string): string =>
  v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

/** Elemento simples; valor vazio = omitido (campo opcional). */
export function tag(name: string, value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') return '';
  return `<${name}>${escapeXml(String(value))}</${name}>`;
}

/** Grupo; sem filhos = omitido. */
export function group(name: string, ...children: string[]): string {
  const inner = children.join('');
  return inner ? `<${name}>${inner}</${name}>` : '';
}

const SWAP: Record<string, string> = { '\u2018': "'", '\u2019': "'", '\u201C': '"', '\u201D': '"', '\u2013': '-', '\u2014': '-', '\u2026': '...', '\u00A0': ' ', '\u20AC': 'EUR' };

/**
 * Texto aceito pelo leiaute (TSString): só caracteres de U+0021 a U+00FF, sem espaço nas pontas.
 * Acentos do português ficam; aspas curvas e travessão viram os simples; emoji some.
 * `lines` = mantém quebras de linha (descrição do serviço).
 */
export function cleanText(v: string | null | undefined, max: number, lines = false): string {
  const swapped = (v ?? '').normalize('NFC').replace(/[\u2018\u2019\u201C\u201D\u2013\u2014\u2026\u00A0\u20AC]/g, (c) => SWAP[c]);
  const kept = lines
    ? swapped.replace(/\r\n?/g, '\n').replace(/[^\n\x20-\x7E\xA1-\xFF]/g, '').split('\n').map((l) => l.replace(/ +/g, ' ').trim()).filter(Boolean).join('\n')
    : swapped.replace(/[^\x20-\x7E\xA1-\xFF]/g, ' ').replace(/ +/g, ' ').trim();
  return kept.slice(0, max).trim();
}

export const money = (n: number): string => (Math.round(n * 100) / 100).toFixed(2);

/** Data e hora no fuso de Brasília (sem horário de verão desde 2019): AAAA-MM-DDThh:mm:ss-03:00. */
export const brasiliaDateTime = (d: Date): string => new Date(d.getTime() - 3 * 3_600_000).toISOString().slice(0, 19) + '-03:00';
