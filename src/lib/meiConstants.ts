// Valores do DAS do MEI (funções puras). DAS = 5% do salário mínimo (INSS) + R$ 1 de ICMS (comércio/indústria) + R$ 5 de ISS (serviços).
// Fontes (conferidas em 23/12/2026): salário mínimo de 2026 = R$ 1.621, DAS de R$ 82,05 a R$ 87,05 (Contábeis, "MEI em 2026");
// 2025 = R$ 1.518; 2024 = R$ 1.412. O aumento do teto do MEI (PLP 186/2026) não muda o DAS.
// Todo ano: acrescente o salário mínimo novo em MINIMUM_WAGE_BY_YEAR. Ano sem valor usa o último conhecido e avisa ("wageKnown: false").

export const MINIMUM_WAGE_BY_YEAR: Record<number, number> = { 2024: 1412, 2025: 1518, 2026: 1621 };
const LATEST_YEAR = Math.max(...Object.keys(MINIMUM_WAGE_BY_YEAR).map(Number));

/** Salário mínimo do ano (ou o último conhecido, se o ano ainda não foi cadastrado). */
export function minimumWage(year: number): { value: number; year: number; known: boolean } {
  if (MINIMUM_WAGE_BY_YEAR[year]) return { value: MINIMUM_WAGE_BY_YEAR[year], year, known: true };
  const y = year > LATEST_YEAR ? LATEST_YEAR : Math.min(...Object.keys(MINIMUM_WAGE_BY_YEAR).map(Number));
  return { value: MINIMUM_WAGE_BY_YEAR[y], year: y, known: false };
}

/** Salário mínimo vigente mais recente cadastrado (mantido por compatibilidade). */
export const MINIMUM_WAGE = MINIMUM_WAGE_BY_YEAR[LATEST_YEAR];

export const ICMS_MEI = 1;
export const ISS_MEI = 5;
export const INSS_MEI_RATE = 0.05;

export type DasActivity = "comercio" | "industria" | "servicos" | "comercio_servicos";
export const DAS_ACTIVITY_LABEL: Record<DasActivity, string> = {
  comercio: "Comércio",
  industria: "Indústria",
  servicos: "Prestação de serviços",
  comercio_servicos: "Comércio ou indústria e também serviços",
};

const r2 = (n: number) => Math.round(n * 100) / 100;

export type DasBreakdown = { inss: number; icms: number; iss: number; total: number; wage: number; wageYear: number; wageKnown: boolean };

/** DAS mensal do MEI separado em INSS, ICMS e ISS. */
export function dasBreakdown(activity: DasActivity, year = new Date().getFullYear()): DasBreakdown {
  const w = minimumWage(year);
  const inss = r2(w.value * INSS_MEI_RATE);
  const icms = activity === "servicos" ? 0 : ICMS_MEI;
  const iss = activity === "servicos" || activity === "comercio_servicos" ? ISS_MEI : 0;
  return { inss, icms, iss, total: r2(inss + icms + iss), wage: w.value, wageYear: w.year, wageKnown: w.known };
}

/** DAS mensal do MEI (valor total). */
export function computeDas(activity: DasActivity, year = new Date().getFullYear()): number {
  return dasBreakdown(activity, year).total;
}

/** Meses de competência do DAS no ano até `month` (1–12), contando do mês de abertura quando o MEI abriu no próprio ano. */
export function dasMonthsInYear(year: number, month: number, openedOn: string | null): number {
  let start = 1;
  if (openedOn) {
    const [y, m] = openedOn.split("-").map(Number);
    if (y > year) return 0;
    if (y === year) start = m;
  }
  return Math.max(month - start + 1, 0);
}
