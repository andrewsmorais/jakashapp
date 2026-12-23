import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { getEntitlement, isEntitled } from '@/lib/entitlements';
import { ibgeCode } from '@/lib/ibge';
import { addDays } from '@/lib/cards';
import { todayInSaoPaulo } from '@/lib/reminders';
import { isTopic, parseGazettes, radarParams, type RadarItem } from '@/lib/radar';

export const dynamic = 'force-dynamic';

// Dois endereços publicados pelo Querido Diário; tenta o primeiro e, se falhar, o segundo.
const BASES = ['https://api.queridodiario.ok.org.br', 'https://queridodiario.ok.org.br/api'];
const TTL = 6 * 60 * 60 * 1000;
// Guardado por cidade e assunto (por instância do servidor): o resultado é o mesmo para todos e a API pede pouco uso.
const cache = new Map<string, { at: number; items: RadarItem[] }>();
const hits = new Map<string, number[]>();
function tooMany(userId: string): boolean {
  const now = Date.now();
  const recent = (hits.get(userId) ?? []).filter((t) => now - t < 60_000);
  recent.push(now);
  hits.set(userId, recent);
  return recent.length > 12;
}

export async function GET(request: Request) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Faça login.' }, { status: 401 });
  const topic = new URL(request.url).searchParams.get('tema');
  if (!isTopic(topic)) return NextResponse.json({ error: 'Assunto inválido.' }, { status: 400 });
  try {
    if (!isEntitled(await getEntitlement(createAdminClient(), user.id))) return NextResponse.json({ error: 'É preciso ter um plano ativo.' }, { status: 403 });
    if (tooMany(user.id)) return NextResponse.json({ error: 'Muitas buscas seguidas. Espere um minuto.' }, { status: 429 });
    const { data: prof } = await supabase.from('profiles').select('business_municipio,business_uf').eq('id', user.id).maybeSingle();
    const code = ibgeCode(prof?.business_municipio as string | null, prof?.business_uf as string | null);
    if (!code) return NextResponse.json({ city: null });
    const city = `${prof!.business_municipio} - ${prof!.business_uf}`;

    const key = `${code}:${topic}`;
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < TTL) return NextResponse.json({ city, items: hit.items });

    const query = radarParams(code, topic, addDays(todayInSaoPaulo(), -365));
    for (const base of BASES) {
      try {
        const res = await fetch(`${base}/gazettes?${query}`, { headers: { 'User-Agent': 'Jakash/1.0' }, cache: 'no-store', signal: AbortSignal.timeout(8_000) });
        if (!res.ok) throw new Error(`status ${res.status}`);
        const items = parseGazettes(await res.json());
        cache.set(key, { at: Date.now(), items });
        return NextResponse.json({ city, items });
      } catch (e) {
        console.error('[radar]', base, (e as Error).message);
      }
    }
    return NextResponse.json({ error: 'A busca nos diários não respondeu agora. Tente mais tarde.' }, { status: 502 });
  } catch (e) {
    console.error('[radar]', (e as Error).message);
    return NextResponse.json({ error: 'Não deu certo agora. Tente de novo.' }, { status: 500 });
  }
}
