"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { BackTitle, Card, Empty, ErrorNote, Label, Progress, btnCls, inputCls } from "@/components/ui/page";
import { CountUp } from "@/components/mei/TaxMeter";
import { useSupabase } from "@/lib/useSupabase";
import { brl, parseMoney } from "@/lib/format";
import { interestSummary, savingsIfPaying, type DebtForInterest } from "@/lib/interest";

const num = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 2 });

export default function JurosPage() {
  const { supabase, userId, ready } = useSupabase();
  const [debts, setDebts] = useState<DebtForInterest[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [extra, setExtra] = useState("");

  const load = useCallback(async () => {
    const { data, error: e } = await supabase.from("debts").select("id,name,kind,balance,monthly_rate,status").eq("user_id", userId!).eq("archived", false);
    if (e) { setError("Não foi possível carregar as dívidas."); return; }
    setError(null);
    setDebts((data ?? []) as DebtForInterest[]);
  }, [supabase, userId]);

  useEffect(() => { if (ready && userId) load(); }, [ready, userId, load]);
  useEffect(() => {
    window.addEventListener("jakash:changed", load);
    return () => window.removeEventListener("jakash:changed", load);
  }, [load]);

  const s = debts ? interestSummary(debts) : null;
  const sim = s ? savingsIfPaying(s.items, parseMoney(extra) || 0) : null;

  return (
    <div className="space-y-4">
      <BackTitle title="Juros" subtitle="Quanto suas dívidas custam por dia, por mês e por ano." />
      <ErrorNote message={error} />
      {!s && !error && <Card><p className="text-sm text-gray-500">Carregando...</p></Card>}
      {s && s.items.length === 0 && (
        <Card>
          <Empty>Nenhuma dívida em aberto. Cadastre o saldo e os juros ao mês em Dívidas.</Empty>
          <div className="text-center"><Link href="/dividas" className={btnCls}>Abrir Dívidas</Link></div>
        </Card>
      )}
      {s && s.items.length > 0 && (
        <>
          <Card>
            <p className="text-xs font-bold text-gray-500">Juros por mês</p>
            <p className="text-3xl font-extrabold mt-1"><CountUp value={s.perMonth} /></p>
            <div className="grid grid-cols-3 gap-2 mt-4 text-center">
              {([["Por dia", brl(s.perDay)], ["Em 12 meses", brl(s.perYear)], ["Taxa média", `${num(s.avgRate)}% a.m.`]] as const).map(([l, v]) => (
                <div key={l} className="rounded-2xl bg-brand-dark/5 dark:bg-[#1E1E1E] p-2.5"><p className="text-[11px] text-gray-500">{l}</p><p className="font-extrabold text-sm">{v}</p></div>
              ))}
            </div>
            <p className="text-xs text-gray-500 mt-3">Saldo devedor: {brl(s.balance)}. Estimativa com o saldo e a taxa que você informou, sem multa nem IOF.</p>
            {s.withoutRate > 0 && <p className="text-xs text-amber-700 dark:text-amber-300 mt-1">{s.withoutRate === 1 ? "1 dívida está sem taxa de juros" : `${s.withoutRate} dívidas estão sem taxa de juros`}: o total real pode ser maior.</p>}
          </Card>

          <Card>
            <h2 className="font-extrabold text-lg">Da mais cara para a mais barata</h2>
            <ul className="divide-y divide-gray-100 dark:divide-[#262626] mt-2">
              {s.items.map((d) => (
                <li key={d.id} className="py-3">
                  <div className="flex justify-between gap-3 text-sm">
                    <span className="font-bold min-w-0 truncate">{d.name}</span>
                    <span className="font-extrabold tabular-nums shrink-0">{brl(d.perMonth)}/mês</span>
                  </div>
                  <p className="text-xs text-gray-500 mt-0.5 mb-1.5">{brl(d.balance)} a {d.monthly_rate > 0 ? `${num(d.monthly_rate)}% ao mês (${num(d.yearlyRate)}% ao ano)` : "taxa não informada"}</p>
                  <Progress value={d.share * 100} tone={d.id === s.costliest?.id ? "bad" : "brand"} />
                </li>
              ))}
            </ul>
          </Card>

          {s.costliest && (
            <Card>
              <h2 className="font-extrabold text-lg">Se sobrar um dinheiro</h2>
              <p className="text-sm text-gray-500 mt-0.5 mb-3">Comece por <b>{s.costliest.name}</b>, a de maior taxa.</p>
              <Label>Quanto você pode usar para abater (R$)</Label>
              <input className={inputCls} inputMode="decimal" value={extra} onChange={(e) => setExtra(e.target.value)} placeholder="Ex.: 1.000,00" />
              {sim && sim.used > 0 && <p className="text-sm font-bold mt-3">Abatendo {brl(sim.used)} você deixa de pagar cerca de {brl(sim.saved)} de juros por mês.</p>}
              <p className="text-xs text-gray-400 mt-2">O Jakash não faz pagamentos. Pergunte ao banco o valor atualizado para quitar antes.</p>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
