// Moeda de exibição (preferência em Configurações › Preferências). Só muda o símbolo/formato mostrado:
// os valores continuam gravados e somados como estão, sem conversão entre moedas.
export const CURRENCIES = {
  BRL: { label: "Real brasileiro (BRL)", locale: "pt-BR" },
  USD: { label: "Dólar americano (USD)", locale: "en-US" },
  EUR: { label: "Euro (EUR)", locale: "en-US" },
  GBP: { label: "Libra esterlina (GBP)", locale: "en-US" },
  ARS: { label: "Peso argentino (ARS)", locale: "en-US" },
  CAD: { label: "Dólar canadense (CAD)", locale: "en-US" },
  AUD: { label: "Dólar australiano (AUD)", locale: "en-US" },
} as const;
export type CurrencyCode = keyof typeof CURRENCIES;

let displayCurrency: CurrencyCode = "BRL";
export function setDisplayCurrency(c: CurrencyCode): void { displayCurrency = c; }
export function getDisplayCurrency(): CurrencyCode { return displayCurrency; }

export const brl = (n: number): string =>
  n.toLocaleString(CURRENCIES[displayCurrency].locale, { style: "currency", currency: displayCurrency });

// "1.234,56" | "1234,56" | "1234.56" | "R$ 50" -> number (NaN se inválido)
export function parseMoney(input: string): number {
  const s = input.replace(/[^\d.,-]/g, "").trim();
  if (!s) return NaN;
  // Em português o ponto separa milhar: "3.000" é três mil, mesmo sem vírgula. "3.50" continua sendo três e cinquenta.
  const thousands = /^-?[1-9]\d{0,2}(\.\d{3})+$/.test(s);
  const normalized = s.includes(",") || thousands ? s.replace(/\./g, "").replace(",", ".") : s;
  const n = Number(normalized);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : NaN;
}

const pad = (n: number) => String(n).padStart(2, "0");

export function todayISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function currentMonth(): string {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

// "2026-10" -> { start: "2026-10-01", end: "2026-11-01" }
export function monthRange(month: string): { start: string; end: string } {
  const [y, m] = month.split("-").map(Number);
  const next = new Date(y, m, 1);
  return { start: `${y}-${pad(m)}-01`, end: `${next.getFullYear()}-${pad(next.getMonth() + 1)}-01` };
}

// Primeiro dia do mês, N meses atrás (ex.: 3 -> início de 3 meses atrás)
export function monthStartAgo(n: number): string {
  const d = new Date();
  const t = new Date(d.getFullYear(), d.getMonth() - n, 1);
  return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-01`;
}

export function formatDateBR(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

export function daysUntil(iso: string): number {
  const today = new Date(todayISO() + "T00:00:00").getTime();
  const target = new Date(iso + "T00:00:00").getTime();
  return Math.round((target - today) / 86_400_000);
}

const MONTHS_PT = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

export function monthLabel(month: string): string {
  const [y, m] = month.split("-").map(Number);
  const name = MONTHS_PT[m - 1] ?? "";
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} de ${y}`;
}

export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

// Fração do mês já decorrida (0..1) para o marcador "Hoje"; 0 para meses futuros, 1 para passados.
export function monthProgress(month: string): number {
  const cur = currentMonth();
  if (month < cur) return 1;
  if (month > cur) return 0;
  const d = new Date();
  const days = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  return d.getDate() / days;
}

// Soma `k` períodos a uma data "AAAA-MM-DD" (mês que não tem o dia vira o último dia: 31/01 + 1 mês = 28/02).
export function addPeriod(iso: string, freq: "weekly" | "monthly" | "yearly", k: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  if (freq === "weekly") {
    const t = new Date(Date.UTC(y, m - 1, d + 7 * k));
    return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
  }
  const months = (freq === "yearly" ? 12 : 1) * k;
  const ty = y + Math.floor((m - 1 + months) / 12);
  const tm = ((m - 1 + months) % 12 + 12) % 12;
  const last = new Date(Date.UTC(ty, tm + 1, 0)).getUTCDate();
  return `${ty}-${pad(tm + 1)}-${pad(Math.min(d, last))}`;
}
