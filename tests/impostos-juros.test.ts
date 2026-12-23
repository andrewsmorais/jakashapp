import { limitForYear } from "@/lib/mei";
import assert from 'node:assert/strict';
import { computeDas, dasBreakdown, dasMonthsInYear, minimumWage } from '@/lib/meiConstants';
import { aliquotaEfetiva, calcularSimples, faixaPara, fatorR, rbt12Para, simplesAnual, ANEXOS } from '@/lib/simplesNacional';
import { interestSummary, savingsIfPaying, yearlyFromMonthly } from '@/lib/interest';

const near = (a: number, b: number, eps = 0.0001, msg?: string) => assert.ok(Math.abs(a - b) < eps, `${msg ?? ''} esperado ${b}, veio ${a}`);

// DAS 2026 (salário mínimo R$ 1.621): R$ 82,05 comércio/indústria, R$ 86,05 serviços, R$ 87,05 os dois.
assert.equal(computeDas('comercio', 2026), 82.05);
assert.equal(computeDas('industria', 2026), 82.05);
assert.equal(computeDas('servicos', 2026), 86.05);
assert.equal(computeDas('comercio_servicos', 2026), 87.05);
assert.deepEqual(dasBreakdown('servicos', 2026), { inss: 81.05, icms: 0, iss: 5, total: 86.05, wage: 1621, wageYear: 2026, wageKnown: true });
assert.equal(computeDas('servicos', 2025), 80.9, '2025: 5% de 1.518 + 5');
const y2027 = minimumWage(2027);
assert.equal(y2027.known, false, '2027 ainda não cadastrado: usa o último e avisa');
assert.equal(y2027.value, 1621);
assert.equal(dasMonthsInYear(2026, 12, null), 12);
assert.equal(dasMonthsInYear(2026, 12, '2026-04-10'), 9, 'abriu em abril: abr–dez');
assert.equal(dasMonthsInYear(2026, 3, '2026-04-10'), 0);
assert.equal(dasMonthsInYear(2026, 6, '2020-01-01'), 6);

// Tabelas: 6 faixas cada, limites crescentes até 4,8 mi.
for (const a of Object.values(ANEXOS)) { assert.equal(a.faixas.length, 6); assert.equal(a.faixas[5].ate, 4_800_000); }

// Alíquota efetiva: exemplos conferidos em fontes.
near(aliquotaEfetiva('III', 480_000), 0.09825, 1e-6, 'Anexo III, RBT12 480 mil = 9,825%');
near(aliquotaEfetiva('I', 500_000), 0.06728, 1e-6, 'Anexo I, RBT12 500 mil (3ª faixa: 9,5% e 13.860) = 6,728%');
near(aliquotaEfetiva('I', 1_000_000), 0.0845, 1e-6, 'Anexo I, RBT12 1 mi (4ª faixa: 10,7% e 22.500) = 8,45%');
near(aliquotaEfetiva('III', 100_000), 0.06, 1e-9, '1ª faixa = nominal');
near(aliquotaEfetiva('V', 0), 0.155, 1e-9, 'sem receita = nominal da 1ª faixa');
assert.equal(faixaPara('III', 180_000).numero, 1);
assert.equal(faixaPara('III', 180_000.01).numero, 2);
assert.equal(faixaPara('I', 5_000_000).foraDoSimples, true);
// Continuidade na troca de faixa (a parcela a deduzir evita salto): 180 mil no Anexo III = 6% nos dois lados.
near(aliquotaEfetiva('III', 180_000.01), 0.06, 1e-6);

// Fator R
near(fatorR(84_000, 300_000)!, 0.28);
assert.equal(fatorR(10, 0), null);
const v = calcularSimples({ atividade: 'fator_r', rbt12: 300_000, receitaMes: 25_000, folha12: 30_000 });
assert.equal(v.anexo, 'V');
assert.ok(v.dicaFatorR && v.dicaFatorR.folhaNecessaria === 84_000 && v.dicaFatorR.faltaFolha === 54_000);
assert.ok(v.dicaFatorR!.economiaMes > 0, 'Anexo III sai mais barato');
const iii = calcularSimples({ atividade: 'fator_r', rbt12: 300_000, receitaMes: 25_000, folha12: 84_000 });
assert.equal(iii.anexo, 'III');
assert.equal(iii.dicaFatorR, null);
near(iii.impostoMes, 25_000 * ((300_000 * 0.112 - 9_360) / 300_000), 0.01);
assert.ok(calcularSimples({ atividade: 'comercio', rbt12: 4_000_000, receitaMes: 1 }).avisos.some((a) => a.includes('3,6 milhões')));

// RBT12 proporcional
assert.deepEqual(rbt12Para([], 10_000), { rbt12: 120_000, proporcional: true });
assert.deepEqual(rbt12Para([10_000, 20_000], 99), { rbt12: 180_000, proporcional: true });
assert.deepEqual(rbt12Para(Array(14).fill(1_000), 5), { rbt12: 12_000, proporcional: false });

// MEI x Simples: R$ 81 mil de serviços no Anexo III = 6% = R$ 4.860 no ano.
assert.equal(simplesAnual('servicos_iii', 81_000).imposto, 4_860);

// Juros
near(yearlyFromMonthly(10), 213.8428, 0.001, '10% ao mês ≈ 213,84% ao ano');
const s = interestSummary([
  { id: 'a', name: 'Cartão', kind: 'cartao', balance: 2_000, monthly_rate: 12 },
  { id: 'b', name: 'Empréstimo', kind: 'emprestimo', balance: 10_000, monthly_rate: 2 },
  { id: 'c', name: 'Amigo', kind: 'outro', balance: 500, monthly_rate: 0 },
  { id: 'd', name: 'Quitada', kind: 'outro', balance: 900, monthly_rate: 5, status: 'quitada' },
]);
assert.equal(s.perMonth, 440);
assert.equal(s.perYear, 5_280);
assert.equal(s.balance, 12_500);
assert.equal(s.items[0].id, 'a', 'maior juros primeiro');
assert.equal(s.withoutRate, 1);
assert.equal(s.costliest?.id, 'a');
near(s.items[0].share, 240 / 440);
assert.deepEqual(savingsIfPaying(s.items, 3_000), { saved: 260, used: 3_000 }, '2.000 do cartão (240) + 1.000 do empréstimo (20)');
assert.deepEqual(interestSummary([]).perMonth, 0);

// Teto do MEI por ano (LC 238/2026).
assert.equal(limitForYear(2026, 81000, null), 81000);
assert.equal(limitForYear(2027, 81000, null), 110000);
assert.equal(limitForYear(2029, 81000, null), 140000);
assert.equal(limitForYear(2027, 90000, null), 90000);
assert.equal(limitForYear(2027, 81000, "2027-07-10"), 55000);
console.log('impostos-juros: ok');
