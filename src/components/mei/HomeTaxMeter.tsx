"use client";

import { TaxMeter } from "@/components/mei/TaxMeter";
import { useMeiTaxes } from "@/lib/useMeiTaxes";
import { useUsageType } from "@/lib/useUsageType";

function Loaded() {
  const { data } = useMeiTaxes();
  return data ? <div className="mb-4"><TaxMeter t={data} compact /></div> : null;
}

/** Impostômetro no Início, só para quem usa o app para a empresa. `hide` = "esconder valores" do Início. */
export function HomeTaxMeter({ hide }: { hide: boolean }) {
  const { isMei } = useUsageType();
  return isMei && !hide ? <Loaded /> : null;
}
