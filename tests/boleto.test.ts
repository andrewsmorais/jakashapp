import assert from "node:assert/strict";
import { parseBoleto } from "@/lib/boleto";

const today = "2026-12-23";
const m10 = (b: string) => (10 - ([...b].reverse().reduce((s, c, i) => { const n = Number(c) * (i % 2 === 0 ? 2 : 1); return s + (n > 9 ? n - 9 : n); }, 0) % 10)) % 10;
const w = (b: string) => [...b].reverse().reduce((s, c, i) => s + Number(c) * ((i % 8) + 2), 0);

// boleto bancário montado: R$ 150,75, fator 1700 (22/02/2025 + 700 dias)
const free = "1234567890123456789012345";
const head = "3419", tail = "1700" + "0000015075";
const r = 11 - (w(head + tail + free) % 11);
const dv = r > 9 ? 1 : r;
const barcode = head + dv + tail + free;
const f1 = head + free.slice(0, 5), f2 = free.slice(5, 15), f3 = free.slice(15);
const line = f1 + m10(f1) + f2 + m10(f2) + f3 + m10(f3) + dv + tail;
const expected = { kind: "banco", amount: 150.75, dueDate: "2027-01-23" };
assert.deepEqual(parseBoleto(line, today), expected);
assert.deepEqual(parseBoleto(barcode, today), expected);
assert.deepEqual(parseBoleto(`${line.slice(0, 5)}.${line.slice(5, 10)} ${line.slice(10)}`, today), expected);

// um número errado ou faltando é recusado
const wrong = line.slice(0, 40) + ((Number(line[40]) + 1) % 10) + line.slice(41);
assert.equal(parseBoleto(wrong, today), null);
assert.equal(parseBoleto(line.slice(0, -1), today), null);
assert.equal(parseBoleto("abc", today), null);
assert.equal(parseBoleto("", today), null);

// conta de consumo (arrecadação), valor em reais: R$ 89,90
const rest = "00000008990" + "12345678901234567890123456789";
const g = m10("826" + rest);
const bar = "826" + g + rest;
const blocks = [0, 11, 22, 33].map((a) => bar.slice(a, a + 11));
const util = blocks.map((b) => b + m10(b)).join("");
const exp2 = { kind: "arrecadacao", amount: 89.9, dueDate: null };
assert.deepEqual(parseBoleto(util, today), exp2);
assert.deepEqual(parseBoleto(bar, today), exp2);

console.log("boleto: ok");
