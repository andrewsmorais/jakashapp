import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAdmin } from '@/lib/adminAuth';
import { createAdminClient } from '@/lib/supabase/admin';
import { cancelNfse, checkNfse, correctionData, emitNfse, replaceNfse, NFSE_COLUMNS, nfseAmbiente, type NfseRow } from '@/lib/nfse/emit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// Emissão da NFS-e pelo app. Por enquanto só a conta do dono (requireAdmin) e, sem NFSE_AMBIENTE=1, só em teste
// (produção restrita, sem valor fiscal). Nunca registre no log o corpo do pedido nem XML.

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const crossSite = (r: Request) => { const s = r.headers.get('sec-fetch-site'); return s !== null && s !== 'same-origin'; };

const text = (max: number) => z.string().max(max).default('');
const tomador = z.object({
  clientId: z.string().uuid().nullish(), name: text(300), document: text(20), email: text(120), phone: text(30),
  cep: text(10), address: text(255), address_number: text(60), address_complement: text(156), neighborhood: text(60), city: text(80), uf: text(2),
});
const line = z.object({
  itemId: z.string().uuid().nullish(), name: z.string().max(300), description: z.string().max(1000).nullish(),
  quantity: z.number().positive().max(1_000_000), unitPrice: z.number().positive().max(100_000_000), unit: z.string().max(20).nullish(),
  ctribNac: z.string().max(12).nullish(), nbs: z.string().max(16).nullish(), municipalCode: z.string().max(20).nullish(),
});
const emitir = z.object({
  action: z.literal('emitir'),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  tomador: tomador.nullable(),
  lines: z.array(line).min(1).max(30),
  discount: z.number().min(0).max(100_000_000),
  service: z.object({ city: text(80), ctribNac: text(12), nbs: text(16), municipalCode: text(20) }).partial().optional(),
});
const conferir = z.object({ action: z.literal('conferir'), id: z.string().uuid() });
const cancelar = z.object({ action: z.literal('cancelar'), id: z.string().uuid(), motivo: z.enum(['1', '2', '9']), texto: z.string().min(15).max(255) });
// Corrigir: valor, data e quem é o cliente não entram aqui de propósito (a regra do MEI não deixa trocar).
const dados = z.object({ action: z.literal('dados'), id: z.string().uuid() });
const corrigir = z.object({
  action: z.literal('corrigir'), id: z.string().uuid(), motivo: z.enum(['05', '99']), texto: z.string().min(15).max(255),
  correcao: z.object({
    descricao: z.string().min(1).max(2000), ctribNac: text(12), nbs: text(16), municipalCode: text(20), city: text(85),
    email: text(120), phone: text(30), cep: text(10), address: text(255), address_number: text(60), address_complement: text(156), neighborhood: text(60), tomadorCity: text(85),
  }),
});
const body = z.discriminatedUnion('action', [emitir, conferir, cancelar, dados, corrigir]);

export async function GET() {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;
  try {
    const { data, error } = await createAdminClient().from('mei_nfse').select(NFSE_COLUMNS).eq('user_id', auth.userId).order('created_at', { ascending: false }).limit(30);
    if (error) throw new Error(error.message);
    return json({ ambiente: nfseAmbiente(), notas: ((data ?? []) as NfseRow[]) });
  } catch (e) {
    console.error('[mei/nfse] listar', (e as Error).message);
    return json({ error: 'Não foi possível carregar as notas.' }, 500);
  }
}

export async function POST(request: Request) {
  if (crossSite(request)) return json({ error: 'Pedido recusado.' }, 403);
  // Só JSON: um formulário de outro site não consegue mandar esse tipo sem o navegador barrar.
  if (!(request.headers.get('content-type') ?? '').toLowerCase().startsWith('application/json')) return json({ error: 'Pedido recusado.' }, 415);
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return json({ error: 'Dados da nota inválidos.' }, 400);
  const admin = createAdminClient();
  const p = parsed.data;
  try {
    if (p.action === 'emitir') {
      const { date, tomador: t, lines, discount, service } = p;
      const r = await emitNfse(admin, auth.userId, { date, tomador: t, lines, discount, service });
      if (r.kind === 'pendencias') return json({ error: 'A ficha ainda tem pendências.', issues: r.issues }, 400);
      if (r.kind === 'erro') return json({ error: r.message }, 400);
      return json({ nota: r.row });
    }
    if (p.action === 'dados') {
      const r = await correctionData(admin, auth.userId, p.id);
      return r.kind === 'erro' ? json({ error: r.message }, 400) : json({ correcao: r.correcao, temTomador: r.temTomador });
    }
    if (p.action === 'corrigir') {
      const r = await replaceNfse(admin, auth.userId, p.id, p.correcao, p.motivo, p.texto);
      return r.kind === 'enviada' ? json({ nota: r.row }) : json({ error: r.kind === 'erro' ? r.message : 'Dados da nota inválidos.' }, 400);
    }
    const r = p.action === 'conferir' ? await checkNfse(admin, auth.userId, p.id) : await cancelNfse(admin, auth.userId, p.id, p.motivo, p.texto);
    if (r.kind === 'erro') return json({ error: r.message }, 400);
    return json({ nota: r.row });
  } catch (e) {
    console.error(`[mei/nfse] ${p.action}`, (e as Error).message);
    return json({ error: 'Não deu certo agora. Tente de novo em instantes.' }, 500);
  }
}
