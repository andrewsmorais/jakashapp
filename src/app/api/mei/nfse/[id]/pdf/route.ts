import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAdmin } from '@/lib/adminAuth';
import { createAdminClient } from '@/lib/supabase/admin';
import { buildDanfse } from '@/lib/nfse/danfse';
import { nfsePdfSource } from '@/lib/nfse/emit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const fail = (error: string, status: number) => NextResponse.json({ error }, { status, headers: { 'Cache-Control': 'no-store' } });

// PDF da nota (DANFSe), gerado na hora a partir do XML guardado. Só a própria conta do dono, como o resto da emissão.
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;
  const id = z.string().uuid().safeParse((await params).id);
  if (!id.success) return fail('Nota inválida.', 400);
  try {
    const r = await nfsePdfSource(createAdminClient(), auth.userId, id.data);
    if (r.kind === 'erro') return fail(r.message, 404);
    const { pdf, filename } = await buildDanfse(r.xml, { cancelada: r.cancelada });
    return new NextResponse(Buffer.from(pdf), {
      headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${filename}"`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
    });
  } catch (e) {
    console.error('[mei/nfse] pdf', (e as Error).message);
    return fail('Não consegui montar o PDF agora.', 500);
  }
}
