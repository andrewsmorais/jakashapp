import assert from 'node:assert/strict';
import { dateBR, datePlusMonthsBR, endOfDayBR, grantIsLive, parseGrantInput } from '@/lib/accessGrants';
import { isEntitled, isLiveStatus } from '@/lib/entitlements';
import { createPasswordEmail } from '@/lib/accessEmail';

const NOW = new Date('2026-11-10T21:00:00Z').getTime(); // 10/11/2026 18h em Brasília

// grantIsLive
assert.equal(grantIsLive({ kind: 'vitalicio', expires_at: null, revoked_at: null }, NOW), true);
assert.equal(grantIsLive({ kind: 'vitalicio', expires_at: null, revoked_at: '2026-11-01T00:00:00Z' }, NOW), false, 'encerrado não vale');
assert.equal(grantIsLive({ kind: 'mensal', expires_at: '2026-12-11T02:59:59Z', revoked_at: null }, NOW), true);
assert.equal(grantIsLive({ kind: 'mensal', expires_at: '2026-11-10T20:00:00Z', revoked_at: null }, NOW), false, 'vencido não vale');
assert.equal(grantIsLive({ kind: 'mensal', expires_at: null, revoked_at: null }, NOW), false, 'mensal sem data não vale');
assert.equal(grantIsLive(null, NOW), false);

// datas em Brasília
assert.equal(endOfDayBR('2026-12-10'), '2026-12-11T02:59:59.000Z');
assert.equal(dateBR(endOfDayBR('2026-12-10')), '2026-12-10', 'fim do dia mostra o mesmo dia');
assert.equal(datePlusMonthsBR(1, new Date(NOW)), '2026-12-10');
assert.equal(datePlusMonthsBR(0, new Date('2026-11-11T01:00:00Z')), '2026-11-10', '22h de Brasília ainda é dia 10');
assert.equal(datePlusMonthsBR(1, new Date('2027-01-31T15:00:00Z')), '2027-02-28', '31/01 + 1 mês = 28/02');

// parseGrantInput
const ok = parseGrantInput({ email: '  Amigo@Email.com ', name: ' João  da Silva ', kind: 'vitalicio' }, NOW);
assert.ok(ok.ok && ok.value.email === 'amigo@email.com' && ok.value.name === 'João da Silva' && ok.value.expiresAt === null);
assert.equal(parseGrantInput({ email: 'x', kind: 'vitalicio' }, NOW).ok, false, 'e-mail inválido');
assert.equal(parseGrantInput({ email: 'a@b.com', kind: 'anual' }, NOW).ok, false, 'tipo inválido');
assert.equal(parseGrantInput({ email: 'a@b.com', kind: 'mensal' }, NOW).ok, false, 'mensal sem data');
assert.equal(parseGrantInput({ email: 'a@b.com', kind: 'mensal', until: '2026-11-09' }, NOW).ok, false, 'data passada');
assert.equal(parseGrantInput({ email: 'a@b.com', kind: 'mensal', until: '2026-11-10' }, NOW).ok, true, 'hoje vale até o fim do dia');
assert.equal(parseGrantInput({ email: 'a@b.com', kind: 'mensal', until: '2040-01-01' }, NOW).ok, false, 'mais de 5 anos');
const m = parseGrantInput({ email: 'a@b.com', kind: 'mensal', until: '2026-12-10' }, NOW);
assert.ok(m.ok && m.value.expiresAt === '2026-12-11T02:59:59.000Z');
assert.equal(parseGrantInput(null, NOW).ok, false);

// Como getEntitlement representa a cortesia: vitalício = active sem data; mensal = trial com a data exata (sem folga de 3 dias).
assert.equal(isLiveStatus('active', null, NOW), true);
assert.equal(isLiveStatus('trial', '2026-11-10T20:59:00Z', NOW), false, 'mensal acaba na hora certa');
assert.equal(isEntitled({ plan: 'mensal', status: 'trial', expiresAt: '2026-12-11T02:59:59Z', viaOwner: false, courtesy: 'mensal' }, NOW), true);

// E-mail: conteúdo escapado, link presente, data em Brasília.
const mail = createPasswordEmail({ name: '<b>Zé</b>', email: 'ze@x.com', link: 'https://app.jakash.app/criar-senha?token=abc&tipo=invite', expiresAt: '2026-12-11T02:59:59.000Z' });
assert.ok(!mail.html.includes('<b>Zé'), 'nome escapado');
assert.ok(mail.html.includes('token=abc&amp;tipo=invite'));
assert.ok(mail.text.includes('até 10/12/2026'));

console.log('access-grants: ok');
