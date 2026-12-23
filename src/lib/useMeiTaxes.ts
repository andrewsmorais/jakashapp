"use client";

import { useCallback, useEffect, useState } from "react";
import { useSupabase } from "@/lib/useSupabase";
import { todayISO } from "@/lib/format";
import { EMPTY_SUMMARY, MEI_DEFAULT_LIMIT, limitForYear, limitStatus, monthlySeries, toSummary, type LimitStatus, type MeiActivity, type YearSummary } from "@/lib/mei";
import { dasBreakdown, dasMonthsInYear, type DasActivity, type DasBreakdown } from "@/lib/meiConstants";

// Números do impostômetro do MEI, calculados com os lançamentos marcados como "da empresa".
export type MeiTaxes = {
  year: number;
  month: number;
  activity: DasActivity;
  das: DasBreakdown;
  dasMonths: number;
  /** DAS das competências do ano até o mês atual. */
  due: number;
  /** DAS pago (despesas da empresa que começam com "DAS"). */
  paid: number;
  toPay: number;
  revenue: number;
  /** Receita por mês do ano atual e do anterior (para a calculadora do Simples). */
  months: number[];
  prevMonths: number[];
  /** De cada R$ 100 faturados no ano, quanto foi DAS. */
  per100: number;
  limit: LimitStatus;
  openedOn: string | null;
  summary: YearSummary;
};

/** Comércio/indústria E serviços no mesmo ano pagam ICMS e ISS: DAS de quem faz os dois. */
function activityFor(base: MeiActivity, s: YearSummary): DasActivity {
  const goods = s.rev_comercio + s.rev_industria > 0;
  if (goods && s.rev_servicos > 0) return "comercio_servicos";
  return base;
}

export function useMeiTaxes() {
  const { supabase, userId, ready } = useSupabase();
  const [data, setData] = useState<MeiTaxes | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const today = todayISO();
    const year = Number(today.slice(0, 4));
    const month = Number(today.slice(5, 7));
    const [p, m, prev, ys] = await Promise.all([
      supabase.from("profiles").select("mei_activity,mei_opened_on,mei_annual_limit").eq("id", userId!).maybeSingle(),
      supabase.rpc("mei_monthly", { p_year: year }),
      supabase.rpc("mei_monthly", { p_year: year - 1 }),
      supabase.rpc("mei_year_summary", { p_year: year }),
    ]);
    if (p.error || m.error || ys.error) { setError("Não foi possível carregar os números da empresa."); return; }
    const prof = (p.data ?? {}) as { mei_activity?: MeiActivity; mei_opened_on?: string | null; mei_annual_limit?: number | string };
    const summary = toSummary(((ys.data ?? []) as Partial<Record<keyof YearSummary, number | string>>[])[0] ?? EMPTY_SUMMARY);
    const rows = (r: { data: unknown }) => monthlySeries((r.data ?? []) as { month: number; revenue: number; expenses: number }[]).revenue.map(Number);
    const months = rows(m);
    const prevMonths = prev.error ? Array(12).fill(0) : rows(prev);
    const activity = activityFor(prof.mei_activity ?? "servicos", summary);
    const das = dasBreakdown(activity, year);
    const openedOn = prof.mei_opened_on ?? null;
    const dasMonths = dasMonthsInYear(year, month, openedOn);
    const due = Math.round(das.total * dasMonths * 100) / 100;
    const revenue = Math.round(months.reduce((s, v) => s + v, 0) * 100) / 100;
    const limit = limitStatus(revenue, limitForYear(year, Number(prof.mei_annual_limit ?? MEI_DEFAULT_LIMIT), openedOn));
    setError(null);
    setData({
      year, month, activity, das, dasMonths, due, paid: summary.das_paid, toPay: Math.max(Math.round((due - summary.das_paid) * 100) / 100, 0),
      revenue, months, prevMonths, per100: revenue > 0 ? Math.round((due / revenue) * 10000) / 100 : 0, limit, openedOn, summary,
    });
  }, [supabase, userId]);

  useEffect(() => { if (ready && userId) load(); }, [ready, userId, load]);
  useEffect(() => {
    const h = () => load();
    window.addEventListener("jakash:changed", h);
    return () => window.removeEventListener("jakash:changed", h);
  }, [load]);

  return { data, error, reload: load };
}
