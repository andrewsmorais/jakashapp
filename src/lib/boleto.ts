// Lê o código de um boleto (linha digitável ou código de barras) e devolve valor e vencimento.
// Só leitura para anotar a conta: o app não paga nada.
// Regras conferidas com https://github.com/mcrvaz/boleto-brasileiro-validator (MIT).

export type Boleto = { kind: "banco" | "arrecadacao"; amount: number | null; dueDate: string | null };

const digitSum = (n: number) => (n > 9 ? n - 9 : n);

function mod10(block: string): number {
  const sum = [...block].reverse().reduce((s, c, i) => s + digitSum(Number(c) * (i % 2 === 0 ? 2 : 1)), 0);
  return (10 - (sum % 10)) % 10;
}

function weighted(block: string): number {
  return [...block].reverse().reduce((s, c, i) => s + Number(c) * ((i % 8) + 2), 0);
}

function bankDv(block: string): number {
  const dv = 11 - (weighted(block) % 11);
  return dv === 10 || dv === 11 ? 1 : dv;
}

function utilityDv(block: string, id: string): number {
  if (id === "6" || id === "7") return mod10(block);
  const r = weighted(block) % 11;
  return r === 0 || r === 1 ? 0 : r === 10 ? 1 : 11 - r;
}

/** O fator de vencimento voltou a 1000 em 22/02/2025; escolhe o ciclo mais perto de hoje. */
function dueFromFactor(factor: number, today: string): string | null {
  if (factor < 1000) return null;
  const [y, m, d] = today.split("-").map(Number);
  const now = Date.UTC(y, m - 1, d);
  const day = 86400000;
  const first = Date.UTC(1997, 9, 7) + factor * day;
  const options = [first, first + 9000 * day, first + 18000 * day];
  const best = options.reduce((a, b) => (Math.abs(b - now) < Math.abs(a - now) ? b : a));
  return new Date(best).toISOString().slice(0, 10);
}

/** Devolve null se o código estiver incompleto ou com algum número errado. */
export function parseBoleto(input: string, today: string): Boleto | null {
  if (/[^\d\s.\-]/.test(input)) return null;
  let code = input.replace(/\D/g, "");
  if (!code || /^0+$/.test(code)) return null;

  const utility = code[0] === "8" && (code.length === 44 || code.length === 48);
  if (utility) {
    const id = code[2];
    if (!"6789".includes(id)) return null;
    if (code.length === 48) {
      const parts = [0, 12, 24, 36].map((at) => code.slice(at, at + 12));
      if (parts.some((p) => utilityDv(p.slice(0, 11), id) !== Number(p[11]))) return null;
      code = parts.map((p) => p.slice(0, 11)).join("");
    }
    if (utilityDv(code.slice(0, 3) + code.slice(4), id) !== Number(code[3])) return null;
    // identificador 6 ou 8: o campo é o valor em reais; 7 ou 9: é uma quantidade de referência
    const cents = id === "6" || id === "8" ? Number(code.slice(4, 15)) : 0;
    return { kind: "arrecadacao", amount: cents ? cents / 100 : null, dueDate: null };
  }

  if (code.length === 47) {
    const fields = [[0, 9], [10, 20], [21, 31]];
    if (fields.some(([a, b]) => mod10(code.slice(a, b)) !== Number(code[b]))) return null;
    code = code.slice(0, 4) + code[32] + code.slice(33) + code.slice(4, 9) + code.slice(10, 20) + code.slice(21, 31);
  }
  if (code.length !== 44 || bankDv(code.slice(0, 4) + code.slice(5)) !== Number(code[4])) return null;
  const cents = Number(code.slice(9, 19));
  return { kind: "banco", amount: cents ? cents / 100 : null, dueDate: dueFromFactor(Number(code.slice(5, 9)), today) };
}
