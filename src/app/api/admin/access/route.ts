import { NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createAdminClient } from '@/lib/supabase/admin';
import { requireAdmin } from '@/lib/adminAuth';
import { parseGrantInput } from '@/lib/accessGrants';
import { accessGrantedEmail, createPasswordEmail, createPasswordLink } from '@/lib/accessEmail';
import { sendEmailResult } from '@/lib/email';

export const dynamic = 'force-dynamic';

// Acesso cortesia (Painel do dono). Só o dono (is_admin) chama; as respostas para os outros são 404.
//  GET   -> lista
//  POST  -> libera (vitalício ou mensal) para um e-mail; cria a conta se não existir e manda o link de criar senha
//  PATCH -> { action: 'resend' | 'revoke', userId }
//
// Segurança: link de criar senha SÓ para conta criada por este convite e que ainda NÃO tem senha.
// Conta que já existe com senha (cliente comum, outra pessoa) nunca recebe link gerado aqui: só o aviso de acesso liberado.

type Found = { id: string; has_password: boolean; last_sign_in_at: string | null };

async function findUser(admin: SupabaseClient, email: string): Promise<Found | null | 'error'> {
  const { data, error } = await admin.rpc('admin_find_user_by_email', { p_email: email });
  if (error) { console.error('[admin/access] busca', error.message); return 'error'; }
  return ((data ?? []) as Found[])[0] ?? null;
}

async function recoveryToken(admin: SupabaseClient, email: string): Promise<string | null> {
  const { data, error } = await admin.auth.admin.generateLink({ type: 'recovery', email });
  if (error || !data?.properties?.hashed_token) { console.error('[admin/access] link', error?.message); return null; }
  return data.properties.hashed_token;
}

export async function GET() {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;
  const { data, error } = await createAdminClient().rpc('admin_list_access_grants');
  if (error) {
    console.error('[admin/access] lista', error.message);
    return NextResponse.json({ error: 'Não foi possível carregar os acessos.' }, { status: 500 });
  }
  return NextResponse.json({ grants: data ?? [] });
}

export async function POST(request: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;
  const parsed = parseGrantInput(await request.json().catch(() => null));
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const { email, name, kind, expiresAt } = parsed.value;
  const admin = createAdminClient();

  const found = await findUser(admin, email);
  if (found === 'error') return NextResponse.json({ error: 'Não foi possível verificar o e-mail.' }, { status: 500 });
  if (found?.id === auth.userId) return NextResponse.json({ error: 'Esse é o seu próprio e-mail.' }, { status: 400 });

  let userId: string;
  let createdAccount = false;
  let createdNow = false;
  let token: { hash: string; type: 'invite' | 'recovery' } | null = null;
  let personName = name;

  if (!found) {
    // Conta nova, sem senha: quem cria a senha é a própria pessoa, pelo link.
    const { data, error } = await admin.auth.admin.generateLink({ type: 'invite', email, options: { data: name ? { full_name: name } : {} } });
    if (error || !data?.user?.id || !data.properties?.hashed_token) {
      console.error('[admin/access] convite', error?.message);
      return NextResponse.json({ error: 'Não foi possível criar a conta desse e-mail.' }, { status: 500 });
    }
    userId = data.user.id;
    createdAccount = true;
    createdNow = true;
    token = { hash: data.properties.hashed_token, type: 'invite' };
  } else {
    userId = found.id;
    const { data: prev } = await admin.from('access_grants').select('created_account').eq('user_id', userId).maybeSingle();
    createdAccount = prev?.created_account === true;
    // Criada por convite anterior e a pessoa ainda não criou a senha: novo link.
    if (createdAccount && !found.has_password) {
      const hash = await recoveryToken(admin, email);
      if (hash) token = { hash, type: 'recovery' };
    }
    const { data: prof } = await admin.from('profiles').select('full_name').eq('id', userId).maybeSingle();
    personName = (prof?.full_name as string | undefined) || name;
  }

  const { error: upErr } = await admin.from('access_grants').upsert({
    user_id: userId, kind, expires_at: expiresAt, created_account: createdAccount,
    granted_by: auth.userId, revoked_at: null, updated_at: new Date().toISOString(),
  }, { onConflict: 'user_id' });
  if (upErr) {
    console.error('[admin/access] salvar', upErr.message);
    if (createdNow) await admin.auth.admin.deleteUser(userId); // não deixa conta solta sem acesso
    return NextResponse.json({ error: 'Não foi possível liberar o acesso.' }, { status: 500 });
  }

  const link = token ? createPasswordLink(token.hash, token.type) : null;
  const mail = link ? createPasswordEmail({ name: personName, email, link, expiresAt }) : accessGrantedEmail({ name: personName, expiresAt });
  const sent = await sendEmailResult(email, mail.subject, mail.text, mail.html);

  return NextResponse.json({ ok: true, userId, newAccount: createdNow, emailSent: sent.ok, link, hasPassword: found?.has_password ?? false });
}

export async function PATCH(request: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;
  const body = (await request.json().catch(() => null)) as { action?: unknown; userId?: unknown } | null;
  const userId = typeof body?.userId === 'string' && /^[0-9a-f-]{36}$/i.test(body.userId) ? body.userId : null;
  if (!userId) return NextResponse.json({ error: 'Pedido inválido.' }, { status: 400 });
  const admin = createAdminClient();

  const { data: grant } = await admin.from('access_grants').select('kind,expires_at,created_account,revoked_at').eq('user_id', userId).maybeSingle();
  if (!grant) return NextResponse.json({ error: 'Acesso não encontrado.' }, { status: 404 });

  if (body?.action === 'revoke') {
    const { error } = await admin.from('access_grants').update({ revoked_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq('user_id', userId);
    if (error) return NextResponse.json({ error: 'Não foi possível encerrar o acesso.' }, { status: 500 });
    return NextResponse.json({ ok: true });
  }

  if (body?.action === 'resend') {
    if (grant.revoked_at) return NextResponse.json({ error: 'Esse acesso foi encerrado.' }, { status: 409 });
    if (!grant.created_account) return NextResponse.json({ error: 'Essa conta já existia antes do convite: a pessoa entra com a senha dela.' }, { status: 409 });
    const { data: u } = await admin.auth.admin.getUserById(userId);
    const email = u?.user?.email;
    if (!email) return NextResponse.json({ error: 'Conta não encontrada.' }, { status: 404 });
    const found = await findUser(admin, email);
    if (found === 'error' || !found) return NextResponse.json({ error: 'Não foi possível verificar a conta.' }, { status: 500 });
    if (found.has_password) return NextResponse.json({ error: 'A pessoa já criou a senha. Se esqueceu, ela usa "Esqueci a senha" na tela de entrada.' }, { status: 409 });
    const hash = await recoveryToken(admin, email);
    if (!hash) return NextResponse.json({ error: 'Não foi possível gerar o link.' }, { status: 500 });
    const link = createPasswordLink(hash, 'recovery');
    const { data: prof } = await admin.from('profiles').select('full_name').eq('id', userId).maybeSingle();
    const mail = createPasswordEmail({ name: (prof?.full_name as string | undefined) ?? '', email, link, expiresAt: grant.expires_at as string | null });
    const sent = await sendEmailResult(email, mail.subject, mail.text, mail.html);
    return NextResponse.json({ ok: true, emailSent: sent.ok, link });
  }

  return NextResponse.json({ error: 'Ação inválida.' }, { status: 400 });
}
