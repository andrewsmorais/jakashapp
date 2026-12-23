"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ChevronRight, Receipt } from "lucide-react";
import { brl } from "@/lib/format";
import { Card, Progress } from "@/components/ui/page";
import type { MeiTaxes } from "@/lib/useMeiTaxes";

/** Número que sobe até o valor (o "impostômetro"). Sem animação para quem pediu menos movimento. */
export function CountUp({ value, className = "" }: { value: number; className?: string }) {
  const [shown, setShown] = useState(value);
  const from = useRef(0);
  useEffect(() => {
    const reduce = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduce) { setShown(value); from.current = value; return; }
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const tick = (t: number) => {
      const k = Math.min((t - start) / 900, 1);
      const eased = 1 - Math.pow(1 - k, 3);
      setShown(a + (value - a) * eased);
      if (k < 1) raf = requestAnimationFrame(tick); else from.current = value;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <span className={`tabular-nums ${className}`}>{brl(shown)}</span>;
}

const tone = (level: MeiTaxes["limit"]["level"]) => (level === "ok" ? "ok" : level === "atencao" ? "warn" : "bad");

/** Impostômetro do MEI: imposto do ano até agora, o que falta pagar e o limite de faturamento. `compact` = card do Início. */
export function TaxMeter({ t, compact = false }: { t: MeiTaxes; compact?: boolean }) {
  return (
    <Card>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-bold text-gray-500 flex items-center gap-1.5"><Receipt size={14} /> Imposto do MEI em {t.year} até agora</p>
          <p className="text-3xl font-extrabold mt-1"><CountUp value={t.due} /></p>
          <p className="text-xs text-gray-500 mt-0.5">{t.dasMonths} {t.dasMonths === 1 ? "mês" : "meses"} de DAS × {brl(t.das.total)}</p>
        </div>
        {compact && <Link href="/mei/impostos" className="shrink-0 text-xs font-bold text-brand-dark dark:text-brand-soft flex items-center">Ver tudo <ChevronRight size={14} /></Link>}
      </div>

      <div className="grid grid-cols-3 gap-2 mt-4 text-center">
        <div className="rounded-2xl bg-brand-dark/5 dark:bg-[#1E1E1E] p-2.5"><p className="text-[11px] text-gray-500">Já pago</p><p className="font-extrabold text-sm">{brl(t.paid)}</p></div>
        <div className="rounded-2xl bg-brand-dark/5 dark:bg-[#1E1E1E] p-2.5"><p className="text-[11px] text-gray-500">Falta pagar</p><p className={`font-extrabold text-sm ${t.toPay > 0 ? "text-amber-600 dark:text-amber-400" : ""}`}>{brl(t.toPay)}</p></div>
        <div className="rounded-2xl bg-brand-dark/5 dark:bg-[#1E1E1E] p-2.5"><p className="text-[11px] text-gray-500">A cada R$ 100</p><p className="font-extrabold text-sm">{t.revenue > 0 ? brl(t.per100) : "—"}</p></div>
      </div>

      <div className="mt-4">
        <div className="flex items-baseline justify-between gap-2 text-xs">
          <span className="font-bold">Faturado no ano: {brl(t.revenue)}</span>
          <span className="text-gray-500">limite {brl(t.limit.limit)}</span>
        </div>
        <div className="mt-1.5"><Progress value={t.limit.pct} tone={tone(t.limit.level)} /></div>
        <p className="text-xs text-gray-500 mt-1.5">
          {t.limit.level === "excedido" ? `Passou do limite em ${brl(t.limit.excess)}. Fale com seu contador.` : `Ainda pode faturar ${brl(t.limit.remaining)} neste ano como MEI.`}
        </p>
      </div>
      {!t.das.wageKnown && <p className="text-xs text-amber-700 dark:text-amber-300 mt-3">O salário mínimo de {t.year} ainda não foi atualizado no app: o DAS usa o valor de {t.das.wageYear}. Confira o seu boleto.</p>}
      {!compact && t.revenue === 0 && <p className="text-xs text-gray-500 mt-3">Marque as receitas do negócio como &quot;Da empresa (MEI)&quot; no lançamento e elas entram aqui.</p>}
    </Card>
  );
}
