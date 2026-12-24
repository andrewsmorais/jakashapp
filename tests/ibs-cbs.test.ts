import assert from "node:assert/strict";
import { compararIbsCbs, ibsCbsNoDas, PARTILHA_2027 } from "@/lib/ibsCbs";
import { aliquotaEfetiva, faixaPara } from "@/lib/simplesNacional";

const near = (a: number, b: number, eps = 0.005, msg = "") => assert.ok(Math.abs(a - b) <= eps, `${msg}: ${a} != ${b}`);

// CBS + IBS dentro do DAS = PIS + Cofins de 2026 em cada faixa (Anexos da LC 123 de 2026).
const PIS_COFINS_2026: Record<string, number[]> = {
  I: [15.5, 15.5, 15.5, 15.5, 15.5], II: [14, 14, 14, 14, 14], III: [15.6, 17.1, 16.6, 16.6, 15.6],
  IV: [21.5, 25, 24, 23, 22], V: [17.15, 17.15, 18.15, 19.15, 17.15],
};
for (const [anexo, somas] of Object.entries(PIS_COFINS_2026)) {
  const p = PARTILHA_2027[anexo as keyof typeof PARTILHA_2027];
  somas.forEach((s, i) => near((p.cbs[i] + p.ibs[i]) * 100, s, 1e-9, `Anexo ${anexo} faixa ${i + 1}`));
}

// 6ª faixa de 2027
near(faixaPara("III", 4_000_000, 2027).faixa.aliquota, 0.329, 1e-12);
near(faixaPara("III", 4_000_000, 2026).faixa.aliquota, 0.33, 1e-12);
near(aliquotaEfetiva("III", 480_000, 2027), 0.09825, 1e-6, "faixas 1 a 5 não mudam");

// ISS limitado a 5% no Anexo III, 5ª faixa: acima de 14,92537% usa a outra repartição.
const ef5 = aliquotaEfetiva("III", 3_500_000, 2027);
assert.ok(ef5 > 0.1492537);
near(ibsCbsNoDas("III", 5, ef5).cbs, (ef5 - 0.05) * 0.232, 1e-12);
near(ibsCbsNoDas("III", 5, 0.14).cbs, 0.14 * 0.1543, 1e-12);

// Serviço Anexo III, 1ª faixa: 10 mil no mês, sem compras, metade para empresas.
const r = compararIbsCbs({ atividade: "servicos_iii", receitaMes: 10_000, rbt12: 120_000, comprasComCredito: 0, vendasParaEmpresas: 0.5, reducao: 0 });
assert.ok(r.ok);
if (r.ok) {
  assert.equal(r.dentro.das, 600);
  assert.equal(r.dentro.ibsCbs, 93.6);          // 6% x 15,60%
  assert.equal(r.fora.das, 506.4);
  assert.equal(r.fora.debito, 1050);            // 10,5%
  assert.equal(r.fora.total, 1556.4);
  assert.equal(r.diferenca, 956.4);
  assert.equal(r.dentro.creditoCliente, 46.8);
  assert.equal(r.fora.creditoCliente, 525);
  assert.equal(r.conselho, "depende");
}
// Com muitas compras que dão crédito, por fora pode sair mais barato.
const c = compararIbsCbs({ atividade: "comercio", receitaMes: 50_000, rbt12: 600_000, comprasComCredito: 45_000, vendasParaEmpresas: 1, reducao: 0 });
assert.ok(c.ok && c.diferenca < 0 && c.conselho === "fora");
// Só pessoa física: crédito não importa.
const pf = compararIbsCbs({ atividade: "servicos_iii", receitaMes: 10_000, rbt12: 0, comprasComCredito: 0, vendasParaEmpresas: 0, reducao: 0 });
assert.ok(pf.ok && pf.conselho === "dentro" && pf.fora.creditoCliente === 0);
// Redução de 60% diminui o imposto por fora.
const red = compararIbsCbs({ atividade: "servicos_iii", receitaMes: 10_000, rbt12: 120_000, comprasComCredito: 0, vendasParaEmpresas: 1, reducao: 0.6 });
assert.ok(red.ok && red.fora.debito === 420);
assert.equal(compararIbsCbs({ atividade: "comercio", receitaMes: 400_000, rbt12: 4_000_000, comprasComCredito: 0, vendasParaEmpresas: 1, reducao: 0 }).ok, false);
assert.equal(compararIbsCbs({ atividade: "comercio", receitaMes: 0, rbt12: 0, comprasComCredito: 0, vendasParaEmpresas: 1, reducao: 0 }).ok, false);
console.log("ibs-cbs ok");
