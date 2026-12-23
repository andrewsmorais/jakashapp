// Painel de juros (funções puras). Usa as dívidas cadastradas: saldo devedor e juros ao mês (%) que a pessoa informou.
// Estimativa simples: juros do mês = saldo × taxa. Não considera multa, IOF nem pagamentos feitos durante o mês.

export type DebtForInterest = { id: string; name: string; kind: string; balance: number; monthly_rate: number; status?: string | null };

export type DebtInterest = DebtForInterest & {
  perMonth: number;
  perDay: number;
  yearlyRate: number; // % ao ano equivalente
  share: number;      // parte do total de juros (0–1)
};

export type InterestSummary = {
  items: DebtInterest[];      // da que mais cobra juros para a que menos
  perMonth: number;
  perDay: number;
  perYear: number;            // se nada mudar: 12 × juros do mês
  balance: number;
  avgRate: number;            // média ponderada pelo saldo (% ao mês)
  withoutRate: number;        // dívidas com saldo e taxa 0 (sem informação de juros)
  costliest: DebtInterest | null;
};

const r2 = (n: number) => Math.round(n * 100) / 100;
const pos = (n: number) => (Number.isFinite(n) && n > 0 ? n : 0);

export const yearlyFromMonthly = (pctMonth: number) => (Math.pow(1 + pos(pctMonth) / 100, 12) - 1) * 100;

export function interestSummary(debts: DebtForInterest[]): InterestSummary {
  const open = debts.filter((d) => d.status !== "quitada" && pos(Number(d.balance)) > 0);
  const raw = open.map((d) => {
    const balance = pos(Number(d.balance));
    const rate = pos(Number(d.monthly_rate));
    const perMonth = r2(balance * (rate / 100));
    return { ...d, balance, monthly_rate: rate, perMonth, perDay: r2(perMonth / 30), yearlyRate: r2(yearlyFromMonthly(rate)), share: 0 };
  });
  const perMonth = r2(raw.reduce((s, d) => s + d.perMonth, 0));
  const balance = r2(raw.reduce((s, d) => s + d.balance, 0));
  const items = raw
    .map((d) => ({ ...d, share: perMonth > 0 ? d.perMonth / perMonth : 0 }))
    .sort((a, b) => b.perMonth - a.perMonth || b.monthly_rate - a.monthly_rate);
  const withRate = items.filter((d) => d.monthly_rate > 0);
  return {
    items,
    perMonth,
    perDay: r2(perMonth / 30),
    perYear: r2(perMonth * 12),
    balance,
    avgRate: balance > 0 ? r2((perMonth / balance) * 100) : 0,
    withoutRate: items.length - withRate.length,
    costliest: withRate[0] ?? null,
  };
}

/** Quanto de juros por mês deixa de pagar usando `amount` para abater a dívida de maior taxa primeiro (depois a seguinte). */
export function savingsIfPaying(debts: DebtInterest[], amount: number): { saved: number; used: number } {
  let left = pos(amount);
  let saved = 0;
  for (const d of [...debts].filter((x) => x.monthly_rate > 0).sort((a, b) => b.monthly_rate - a.monthly_rate)) {
    if (left <= 0) break;
    const pay = Math.min(left, d.balance);
    saved += pay * (d.monthly_rate / 100);
    left -= pay;
  }
  return { saved: r2(saved), used: r2(pos(amount) - left) };
}
