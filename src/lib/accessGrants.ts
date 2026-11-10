import type { SupabaseClient } from '@supabase/supabase-js';

// Acesso cortesia (Painel do dono › Acesso cortesia). Tabela public.access_grants, escrita só pelo servidor.
// MESMA regra da função do banco has_app_access (migração acesso_cortesia).

export type GrantKind = 'vitalicio' | 'mensal';
export type GrantRow = { kind: GrantKind; expires_at: string | null; revoked_at: string | null };

export const GRANT_LABEL: Record<GrantKind, string> = { vitalicio: 'Vitalício', mensal: 'Mensal' };

/** Cortesia valendo agora: não encerrada e (vitalícia ou ainda dentro da data). */
export function grantIsLive(g: GrantRow | null | undefined, now = Date.now()): boolean {
  if (!g || g.revoked_at) return false;
  if (g.kind === 'vitalicio') return true;
  return Boolean(g.expires_at && new Date(g.expires_at).getTime() > now);
}

/** Cortesia valendo do usuário (ou null). Só servidor (service role). */
export async function liveGrant(admin: SupabaseClient, userId: string): Promise<GrantRow | null> {
  const { data, error } = await admin.from('access_grants').select('kind,expires_at,revoked_at').eq('user_id', userId).maybeSingle();
  if (error) return null; // tabela ainda não criada: sem cortesia, nunca derruba o fluxo
  const g = data as GrantRow | null;
  return grantIsLive(g) ? g : null;
}

/** Ids com cortesia valendo (para os envios automáticos: lembretes e resumo do mês). */
export async function liveGrantUserIds(admin: SupabaseClient): Promise<string[]> {
  const { data, error } = await admin.from('access_grants').select('user_id,kind,expires_at,revoked_at').is('revoked_at', null).limit(5000);
  if (error || !data) return [];
  const now = Date.now();
  return (data as (GrantRow & { user_id: string })[]).filter((g) => grantIsLive(g, now)).map((g) => g.user_id);
}

/** Data AAAA-MM-DD escolhida pelo dono -> fim desse dia no horário de Brasília (ISO). */
export const endOfDayBR = (date: string) => new Date(`${date}T23:59:59-03:00`).toISOString();

/** Data (AAAA-MM-DD) no horário de Brasília de um instante ISO. O fim do dia 10/12 em Brasília é 11/12 em UTC. */
export const dateBR = (iso: string) => new Date(new Date(iso).getTime() - 3 * 3_600_000).toISOString().slice(0, 10);

/** Hoje + n meses, em AAAA-MM-DD (horário de Brasília). Ex.: padrão do convite mensal = daqui a 1 mês. */
export function datePlusMonthsBR(n: number, now = new Date()): string {
  const br = new Date(now.getTime() - 3 * 3_600_000);
  const y = br.getUTCFullYear(), m = br.getUTCMonth(), d = br.getUTCDate();
  const last = new Date(Date.UTC(y, m + n + 1, 0)).getUTCDate(); // 31/01 + 1 mês = 28 ou 29/02
  const t = new Date(Date.UTC(y, m + n, Math.min(d, last)));
  return t.toISOString().slice(0, 10);
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const MAX_YEARS = 5;

export type GrantInput = { email: string; name: string; kind: GrantKind; expiresAt: string | null };

/** Valida o que veio do Painel do dono. Mensal: data futura, no máximo 5 anos à frente. */
export function parseGrantInput(body: unknown, now = Date.now()): { ok: true; value: GrantInput } | { ok: false; error: string } {
  const b = (body ?? {}) as Record<string, unknown>;
  const email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : '';
  if (!EMAIL_RE.test(email) || email.length > 254) return { ok: false, error: 'E-mail inválido.' };
  const name = typeof b.name === 'string' ? b.name.trim().replace(/\s+/g, ' ').slice(0, 80) : '';
  const kind = b.kind === 'vitalicio' || b.kind === 'mensal' ? b.kind : null;
  if (!kind) return { ok: false, error: 'Escolha vitalício ou mensal.' };
  if (kind === 'vitalicio') return { ok: true, value: { email, name, kind, expiresAt: null } };
  const date = typeof b.until === 'string' ? b.until : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(new Date(`${date}T12:00:00Z`).getTime())) return { ok: false, error: 'Escolha até quando o acesso vale.' };
  const expiresAt = endOfDayBR(date);
  const t = new Date(expiresAt).getTime();
  if (t <= now) return { ok: false, error: 'A data precisa ser de hoje em diante.' };
  if (t > now + MAX_YEARS * 366 * 86_400_000) return { ok: false, error: `No máximo ${MAX_YEARS} anos. Para sempre, use o vitalício.` };
  return { ok: true, value: { email, name, kind, expiresAt } };
}
