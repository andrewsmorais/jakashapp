import type { SupabaseClient } from '@supabase/supabase-js';
import { open, seal } from '@/lib/certVault';
import type { CertA1 } from '@/lib/certA1';

// Gravação e uso do certificado no banco. SOMENTE servidor (cliente service role).

/** O que a tela pode ver: nada daqui serve para assinar. */
export type CertInfo = { cnpj: string; holder: string; issuer: string; not_after: string; created_at: string };
const INFO = 'cnpj,holder,issuer,not_after,created_at';
/** Copia só os campos públicos, mesmo que a consulta mude e traga outros. */
export const publicInfo = (r: CertInfo): CertInfo => ({ cnpj: r.cnpj, holder: r.holder, issuer: r.issuer, not_after: r.not_after, created_at: r.created_at });

export type SigningMaterial = { cnpj: string; keyPem: string; certPem: string; chainPem: string[] };

const MAX_TRIES_PER_HOUR = 10;

async function logEvent(admin: SupabaseClient, userId: string, action: 'tentativa' | 'guardado' | 'apagado' | 'usado', fingerprint?: string) {
  const { error } = await admin.from('certificate_events').insert({ user_id: userId, action, fingerprint: fingerprint ?? null });
  if (error) throw new Error(`certificate_events: ${error.message}`);
}

/** Registra a tentativa e diz se ainda pode tentar (contra adivinhação de senha). Falha no banco = não deixa. */
export async function allowTry(admin: SupabaseClient, userId: string): Promise<boolean> {
  await logEvent(admin, userId, 'tentativa');
  const { count, error } = await admin.from('certificate_events').select('id', { count: 'exact', head: true })
    .eq('user_id', userId).eq('action', 'tentativa').gte('created_at', new Date(Date.now() - 3_600_000).toISOString());
  if (error || count === null) throw new Error(`certificate_events: ${error?.message ?? 'sem contagem'}`);
  return count <= MAX_TRIES_PER_HOUR;
}

export async function getCertInfo(admin: SupabaseClient, userId: string): Promise<CertInfo | null> {
  const { data, error } = await admin.from('company_certificates').select(INFO).eq('user_id', userId).maybeSingle();
  if (error) throw new Error(`company_certificates: ${error.message}`);
  return data ? publicInfo(data as CertInfo) : null;
}

export async function saveCert(admin: SupabaseClient, userId: string, c: CertA1): Promise<CertInfo> {
  const secret = JSON.stringify({ keyPem: c.keyPem, certPem: c.certPem, chainPem: c.chainPem });
  const { data, error } = await admin.from('company_certificates').upsert({
    user_id: userId, cnpj: c.cnpj, holder: c.holder, issuer: c.issuer, fingerprint: c.fingerprint,
    not_before: c.notBefore.toISOString(), not_after: c.notAfter.toISOString(), created_at: new Date().toISOString(),
    ...seal(secret, { userId, cnpj: c.cnpj }),
  }, { onConflict: 'user_id' }).select(INFO).single();
  if (error) throw new Error(`company_certificates: ${error.message}`);
  await logEvent(admin, userId, 'guardado', c.fingerprint);
  return publicInfo(data as CertInfo);
}

export async function deleteCert(admin: SupabaseClient, userId: string): Promise<void> {
  const { data, error } = await admin.from('company_certificates').delete().eq('user_id', userId).select('fingerprint');
  if (error) throw new Error(`company_certificates: ${error.message}`);
  if (data?.length) await logEvent(admin, userId, 'apagado', data[0].fingerprint as string);
}

/** Abre o certificado para assinar uma nota. Registra o uso ANTES de devolver a chave. Nunca mande o retorno para o navegador nem para o log. */
export async function loadForSigning(admin: SupabaseClient, userId: string): Promise<SigningMaterial | null> {
  const { data, error } = await admin.from('company_certificates').select('cnpj,fingerprint,not_after,key_id,wrapped_key,sealed').eq('user_id', userId).maybeSingle();
  if (error) throw new Error(`company_certificates: ${error.message}`);
  if (!data || new Date(data.not_after as string).getTime() <= Date.now()) return null;
  await logEvent(admin, userId, 'usado', data.fingerprint as string);
  const plain = open({ key_id: data.key_id, wrapped_key: data.wrapped_key, sealed: data.sealed }, { userId, cnpj: data.cnpj });
  return { cnpj: data.cnpj, ...(JSON.parse(plain) as Omit<SigningMaterial, 'cnpj'>) };
}
