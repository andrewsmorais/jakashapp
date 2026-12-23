// Tributos aproximados no recibo (Lei 12.741/2012), pela tabela IBPTax (public/ibpt/<UF>.json, gerada por scripts/gerar-ibpt.py).
// São médias de mercado para informar o consumidor: NÃO é o imposto que a empresa paga (o MEI paga o DAS fixo).
import { brl } from "@/lib/format";

/** [federal (produto nacional), estadual, municipal, códigos separados por espaço] */
export type TaxGroup = [number, number, number, string];
export type TaxTable = { v: string; de: string; ate: string; ncm: TaxGroup[]; nbs: TaxGroup[]; lc: TaxGroup[] };
export type TaxRate = { federal: number; estadual: number; municipal: number };
export type TaxCodes = { ncm?: string | null; nbs?: string | null; ctrib_nac?: string | null };

const digits = (s: string | null | undefined) => (s ?? "").replace(/\D/g, "");
const find = (groups: TaxGroup[], code: string): TaxRate | null => {
  const g = code ? groups.find((x) => ` ${x[3]} `.includes(` ${code} `)) : undefined;
  return g ? { federal: g[0], estadual: g[1], municipal: g[2] } : null;
};

/** Procura pelo NCM (produto), depois NBS, depois o código de tributação nacional (item da LC 116 = 4 primeiros dígitos). */
export function findRate(t: TaxTable, c: TaxCodes): TaxRate | null {
  return find(t.ncm, digits(c.ncm)) ?? find(t.nbs, digits(c.nbs)) ?? find(t.lc, digits(c.ctrib_nac).slice(0, 4));
}

export const taxExpired = (t: TaxTable, today: string): boolean => today > t.ate;

/** Frase pronta para o recibo. */
export function taxLine(value: number, r: TaxRate, version: string): string {
  const part = (pct: number) => Math.round(value * pct) / 100;
  const f = part(r.federal), e = part(r.estadual), m = part(r.municipal);
  const list = [["federal", f], ["estadual", e], ["municipal", m]].filter(([, v]) => (v as number) > 0).map(([n, v]) => `${n} ${brl(v as number)}`);
  return `Tributos aproximados: ${brl(Math.round((f + e + m) * 100) / 100)} (${list.join(", ")}). Fonte: IBPT ${version}, Lei 12.741/2012.`;
}

export async function loadTaxTable(uf: string): Promise<TaxTable | null> {
  if (!/^[A-Z]{2}$/.test(uf)) return null;
  const res = await fetch(`/ibpt/${uf}.json`).catch(() => null);
  return res?.ok ? ((await res.json()) as TaxTable) : null;
}
