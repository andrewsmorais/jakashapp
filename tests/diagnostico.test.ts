import assert from "node:assert/strict";
import { diagnosticar, type Respostas } from "@/lib/diagnostico";
import { parseMoney } from "@/lib/format";
import { isBusinessDay, meiObligations, nextBusinessDay } from "@/lib/mei";

const base: Respostas = { temCnpj: false, ocupacao: "beleza", vende: "servico", faturamentoMes: 3000, empregados: 0, outraEmpresa: false, filial: false, clientes: "pf" };
const d = (over: Partial<Respostas> = {}, today = "2026-12-23") => diagnosticar({ ...base, ...over }, today);

// Manicure: MEI, DAS de serviço, sem obrigação de nota para CPF em 2026
const manicure = d();
assert.equal(manicure.regime, "mei");
assert.equal(manicure.das, 86.05);
assert.ok(manicure.nota.some((n) => n.titulo.includes("até 31/12/2026") && n.texto.includes("Não é obrigado")));
assert.ok(!manicure.nota.some((n) => n.titulo.includes("empresa")));
assert.ok(manicure.avisos.some((a) => a.includes("nanoempreendedor")));
assert.equal(d({ vende: "produto" }).das, 82.05);
assert.equal(d({ vende: "ambos" }).das, 87.05);

// Teto e empregados mudam na virada do ano
assert.equal(d({ faturamentoMes: 6750 }).regime, "mei");
assert.equal(d({ faturamentoMes: 8000 }).regime, "me");
assert.equal(d({ faturamentoMes: 8000 }, "2027-01-02").regime, "mei");
assert.equal(d({ empregados: 2 }).regime, "me");
assert.equal(d({ empregados: 2 }, "2027-01-02").regime, "mei");

// Impedimentos e portes
assert.equal(d({ ocupacao: "regulamentada" }).regime, "me");
assert.equal(d({ outraEmpresa: true }).regime, "me");
assert.equal(d({ filial: true }).regime, "me");
assert.equal(d({ faturamentoMes: 40000 }).regime, "epp");
assert.equal(d({ faturamentoMes: 500000 }).regime, "fora_simples");
assert.equal(d({ faturamentoMes: 40000 }).das, null);

// Cliente empresa exige nota; quem já tem CNPJ não é mandado abrir
assert.ok(d({ clientes: "pj" }).nota.some((n) => n.titulo.includes("empresa")));
assert.ok(d({ temCnpj: true }).passos.every((p) => !p.titulo.startsWith("Abrir")));

// Valores digitados como se escreve no Brasil
for (const [typed, value] of [["3.000", 3000], ["81.000", 81000], ["1.234.567", 1234567], ["1.234,56", 1234.56], ["3000", 3000], ["3.5", 3.5], ["3.50", 3.5], ["0.125", 0.13], ["R$ 2.500", 2500]] as const) {
  assert.equal(parseMoney(typed), value, typed);
}

// DAS em dia útil: 20/12/2026 é domingo; 20/11 é feriado (sexta); sem ajuste em dia comum
assert.equal(nextBusinessDay("2026-12-20"), "2026-12-21");
assert.equal(nextBusinessDay("2026-11-20"), "2026-11-23");
assert.equal(nextBusinessDay("2026-10-20"), "2026-10-20");
assert.equal(isBusinessDay("2027-02-09"), false); // terça de Carnaval
assert.equal(isBusinessDay("2027-03-26"), false); // Sexta-feira Santa
assert.equal(meiObligations("2026-12-21").find((o) => o.key === "das")!.due, "2026-12-21");
assert.equal(meiObligations("2026-12-22").find((o) => o.key === "das")!.due, "2027-01-20");

console.log("diagnostico: ok");
