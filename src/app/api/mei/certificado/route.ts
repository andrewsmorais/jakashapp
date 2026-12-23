import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/adminAuth';
import { createAdminClient } from '@/lib/supabase/admin';
import { CertError, MAX_PFX_BYTES, readA1, sameCompany } from '@/lib/certA1';
import { allowTry, deleteCert, getCertInfo, saveCert } from '@/lib/certStore';
import { vaultReady } from '@/lib/certVault';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

// Certificado A1. Enquanto a emissão de nota não existe, só a conta do dono usa (requireAdmin):
// não se guarda chave de cliente sem ter para quê. Ao liberar a emissão, trocar por "assinante ativo".
// Nunca registre no log o corpo do pedido, a senha ou o conteúdo do certificado.

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const fail = (where: string, e: unknown) => {
  console.error(`[mei/certificado] ${where}`, (e as Error).message);
  return json({ error: 'Não deu certo agora. Tente de novo em instantes.' }, 500);
};
/** Pedido vindo de outro site: recusa. */
const crossSite = (r: Request) => { const s = r.headers.get('sec-fetch-site'); return s !== null && s !== 'same-origin'; };

export async function GET() {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;
  try {
    return json({ ready: vaultReady(), cert: await getCertInfo(createAdminClient(), auth.userId) });
  } catch (e) { return fail('ler', e); }
}

export async function POST(request: Request) {
  if (crossSite(request)) return json({ error: 'Pedido recusado.' }, 403);
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;
  if (!vaultReady()) return json({ error: 'O cofre ainda não está ligado: falta a chave CERT_MASTER_KEY na Vercel.' }, 503);
  if (Number(request.headers.get('content-length') ?? 0) > MAX_PFX_BYTES + 10_000) return json({ error: 'Arquivo grande demais para um certificado A1.' }, 413);
  try {
    const form = await request.formData().catch(() => null);
    const file = form?.get('file');
    const password = form?.get('password');
    if (!(file instanceof File) || typeof password !== 'string' || !password || password.length > 200) return json({ error: 'Escolha o arquivo e digite a senha.' }, 400);
    if (file.size > MAX_PFX_BYTES) return json({ error: 'Arquivo grande demais para um certificado A1.' }, 413);

    const admin = createAdminClient();
    if (!(await allowTry(admin, auth.userId))) return json({ error: 'Muitas tentativas. Espere uma hora e tente de novo.' }, 429);

    const { data: prof, error } = await admin.from('profiles').select('business_cnpj').eq('id', auth.userId).maybeSingle();
    if (error) throw new Error(error.message);
    if (!prof?.business_cnpj) return json({ error: 'Antes, salve o CNPJ da empresa em Pacote MEI > Dados do MEI.' }, 400);

    const cert = readA1(Buffer.from(await file.arrayBuffer()), password);
    if (!sameCompany(cert.cnpj, prof.business_cnpj)) return json({ error: 'O CNPJ do certificado é diferente do CNPJ salvo em Dados do MEI.' }, 400);
    return json({ cert: await saveCert(admin, auth.userId, cert) });
  } catch (e) {
    if (e instanceof CertError) return json({ error: e.message }, 400);
    return fail('guardar', e);
  }
}

export async function DELETE(request: Request) {
  if (crossSite(request)) return json({ error: 'Pedido recusado.' }, 403);
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;
  try {
    await deleteCert(createAdminClient(), auth.userId);
    return json({ ok: true });
  } catch (e) { return fail('apagar', e); }
}
