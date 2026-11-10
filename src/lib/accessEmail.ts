// E-mails do acesso cortesia (Painel do dono). Conteúdo escapado; o link é o único dado dinâmico clicável.
import { formatDateBR } from '@/lib/format';
import { dateBR } from '@/lib/accessGrants';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const siteUrl = () => (process.env.NEXT_PUBLIC_SITE_URL || 'https://app.jakash.app').replace(/\/$/, '');

/** Link da tela "Criar senha". O token só é usado quando a pessoa salva a senha (abrir o link não gasta o token). */
export const createPasswordLink = (hashedToken: string, type: 'invite' | 'recovery') =>
  `${siteUrl()}/criar-senha?token=${encodeURIComponent(hashedToken)}&tipo=${type}`;

const validity = (expiresAt: string | null) => (expiresAt ? `até ${formatDateBR(dateBR(expiresAt))}` : 'sem prazo para acabar');

function shell(name: string, paragraphs: string[], button?: { href: string; label: string }) {
  const hello = name ? `Oi, ${name.split(' ')[0]}!` : 'Oi!';
  const text = [hello, '', ...paragraphs.flatMap((p) => [p, '']), ...(button ? [`${button.label}: ${button.href}`] : [])].join('\n');
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;max-width:480px;margin:0 auto;color:#111;line-height:1.5">
<p>${esc(hello)}</p>
${paragraphs.map((p) => `<p>${esc(p)}</p>`).join('\n')}
${button ? `<p><a href="${esc(button.href)}" style="display:inline-block;background:#5B5BF0;color:#fff;text-decoration:none;padding:12px 20px;border-radius:999px;font-weight:bold">${esc(button.label)}</a></p>` : ''}
<p style="color:#777;font-size:12px">Se você não esperava este e-mail, pode ignorar.</p>
</div>`;
  return { text, html };
}

/** Conta nova (ou que ainda não tem senha): link para criar a senha. */
export function createPasswordEmail(opts: { name: string; email: string; link: string; expiresAt: string | null }) {
  return {
    subject: 'Seu acesso ao Jakash foi liberado',
    ...shell(opts.name, [
      `Você ganhou acesso ao Jakash (${validity(opts.expiresAt)}).`,
      'Toque no botão abaixo e crie a sua senha. Depois, no app ou no site, toque em "Entrar" (não precisa se cadastrar) e use este e-mail e a senha que você criou.',
      `Seu e-mail de acesso: ${opts.email}`,
      'Se o link não funcionar mais, peça um novo para quem te convidou.',
    ], { href: opts.link, label: 'Criar minha senha' }),
  };
}

/** Conta que já existe e já tem senha: só avisa que o acesso foi liberado. */
export function accessGrantedEmail(opts: { name: string; expiresAt: string | null }) {
  return {
    subject: 'Seu acesso ao Jakash foi liberado',
    ...shell(opts.name, [
      `Seu acesso ao Jakash foi liberado (${validity(opts.expiresAt)}).`,
      'É só entrar com a sua conta de sempre. Se não lembrar a senha, use "Esqueci a senha" na tela de entrada.',
    ], { href: `${siteUrl()}/login`, label: 'Entrar no Jakash' }),
  };
}
