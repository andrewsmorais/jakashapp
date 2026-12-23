import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { getEntitlement, isEntitled } from '@/lib/entitlements';
import { cleanDocument, isValidCnpj } from '@/lib/meiNota';
import { parseCnpj } from '@/lib/cnpj';

export const dynamic = 'force-dynamic';

// Limite simples por pessoa (por instância do servidor): evita usar o app como robô de consulta.
const hits = new Map<string, number[]>();
function tooMany(userId: string): boolean {
  const now = Date.now();
  const recent = (hits.get(userId) ?? []).filter((t) => now - t < 60_000);
  recent.push(now);
  hits.set(userId, recent);
  return recent.length > 5;
}

export async function GET(request: Request) {
  const { data: { user } } = await createClient().auth.getUser();
  if (!user) return NextResponse.json({ error: 'Faça login.' }, { status: 401 });
  const cnpj = cleanDocument(new URL(request.url).searchParams.get('cnpj'));
  if (!cnpj || !isValidCnpj(cnpj)) return NextResponse.json({ error: 'CNPJ inválido. Confira os números.' }, { status: 400 });
  try {
    if (!isEntitled(await getEntitlement(createAdminClient(), user.id))) return NextResponse.json({ error: 'É preciso ter um plano ativo.' }, { status: 403 });
    if (tooMany(user.id)) return NextResponse.json({ error: 'Muitas buscas seguidas. Espere um minuto.' }, { status: 429 });
    const res = await fetch(`https://brasilapi.com.br/api/cnpj/v1/${encodeURIComponent(cnpj)}`, {
      headers: { 'User-Agent': 'Jakash/1.0' }, cache: 'no-store', signal: AbortSignal.timeout(10_000),
    });
    if (res.status === 404) return NextResponse.json({ error: 'CNPJ não encontrado. Empresa recém-aberta pode demorar a aparecer: preencha à mão.' }, { status: 404 });
    const data = res.ok ? parseCnpj(await res.json()) : null;
    if (!data) return NextResponse.json({ error: 'A consulta não respondeu agora. Tente depois ou preencha à mão.' }, { status: 502 });
    return NextResponse.json({ data });
  } catch (e) {
    console.error('[cnpj]', (e as Error).message);
    return NextResponse.json({ error: 'A consulta não respondeu agora. Tente depois ou preencha à mão.' }, { status: 502 });
  }
}
