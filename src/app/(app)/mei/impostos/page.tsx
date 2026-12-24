"use client";

import Link from "next/link";
import { useState } from "react";
import { BackTitle, Card, ErrorNote, Label, inputCls } from "@/components/ui/page";
import { TaxMeter } from "@/components/mei/TaxMeter";
import { useMeiTaxes, type MeiTaxes } from "@/lib/useMeiTaxes";
import { brl, parseMoney, todayISO } from "@/lib/format";
import { projectYearRevenue } from "@/lib/mei";
import { DAS_ACTIVITY_LABEL } from "@/lib/meiConstants";
import { ANEXOS, ATIVIDADE_LABEL, atividadeDoMei, calcularSimples, simplesAnual, type AtividadeSimples } from "@/lib/simplesNacional";

const pct = (v: number) => `${(v * 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`;
const box = "rounded-2xl bg-brand-dark/5 dark:bg-[#1E1E1E] p-3";

export default function ImpostosPage() {
  const { data, error } = useMeiTaxes();
  return (
    <div className="space-y-4">
      <BackTitle title="Impostos" subtitle="Quanto sua empresa já acumulou de imposto e quanto pagaria no Simples." href="/mei" />
      <ErrorNote message={error} />
      {!data && !error && <Card><p className="text-sm text-gray-500">Carregando...</p></Card>}
      {data && (
        <>
          <TaxMeter t={data} />
          <DasBox t={data} />
          <Compare t={data} />
          <Calculator t={data} />
          <Link href="/mei/ibs-cbs" className="block">
            <Card className="hover:shadow-lg transition-shadow">
              <p className="font-extrabold">Simples em 2027: IBS e CBS dentro ou fora do DAS?</p>
              <p className="text-sm text-gray-500 mt-1">Compare o imposto e o crédito dos seus clientes nas duas opções. Para ME e EPP (o MEI não escolhe).</p>
            </Card>
          </Link>
        </>
      )}
      <p className="text-xs text-gray-400">
        Valores estimados para organização. Não substituem o boleto do DAS (PGMEI), o PGDAS-D nem o seu contador.
        A partir de 2027 entram os impostos novos (IBS e CBS), e as regras podem mudar.
      </p>
    </div>
  );
}

function DasBox({ t }: { t: MeiTaxes }) {
  const rows: [string, number][] = [["INSS (sua aposentadoria)", t.das.inss], ["ICMS (comércio e indústria)", t.das.icms], ["ISS (serviços)", t.das.iss]];
  return (
    <Card>
      <h2 className="font-extrabold text-lg">O que tem dentro do DAS</h2>
      <p className="text-sm text-gray-500 mt-0.5">{DAS_ACTIVITY_LABEL[t.activity]}. O valor é fixo: não aumenta quando você vende mais.</p>
      <ul className="divide-y divide-gray-100 dark:divide-[#262626] mt-2 text-sm">
        {rows.filter(([, v]) => v > 0).map(([l, v]) => <li key={l} className="flex justify-between py-2"><span>{l}</span><span className="font-bold tabular-nums">{brl(v)}</span></li>)}
        <li className="flex justify-between py-2 font-extrabold"><span>Total por mês</span><span className="tabular-nums">{brl(t.das.total)}</span></li>
      </ul>
      <p className="text-xs text-gray-500 mt-2">&quot;Falta pagar&quot; inclui o mês atual, que só vence no dia 20 do mês que vem. O app conta como pago a despesa da empresa que começa com &quot;DAS&quot;.</p>
    </Card>
  );
}

/** "E se eu saísse do MEI?": DAS fixo × Simples Nacional na receita projetada do ano. */
function Compare({ t }: { t: MeiTaxes }) {
  const projected = projectYearRevenue(t.revenue, todayISO(), t.openedOn);
  if (projected <= 0) return null;
  const simples = simplesAnual(atividadeDoMei(t.activity), projected);
  const mei = t.das.total * 12;
  return (
    <Card>
      <h2 className="font-extrabold text-lg">E se você saísse do MEI?</h2>
      <p className="text-sm text-gray-500 mt-0.5">No ritmo atual, você fecha o ano com cerca de {brl(projected)}.</p>
      <div className="grid grid-cols-2 gap-3 mt-3 text-center">
        <div className={box}><p className="text-[11px] text-gray-500">Como MEI (12 meses)</p><p className="font-extrabold">{brl(mei)}</p></div>
        <div className={box}><p className="text-[11px] text-gray-500">No Simples ({ANEXOS[simples.anexo].nome.split(" — ")[0]})</p><p className="font-extrabold">{brl(simples.imposto)}</p></div>
      </div>
      {projected > t.limit.limit && <p className="text-sm font-bold text-amber-700 dark:text-amber-300 mt-3">Essa receita passa do limite do MEI. Converse com seu contador antes do fim do ano.</p>}
      <p className="text-xs text-gray-500 mt-3">Fora do MEI há outros custos (contador, INSS do pró-labore) que não entram nesta conta. Quem mistura comércio e serviços é comparado aqui pelo comércio.</p>
    </Card>
  );
}

function Calculator({ t }: { t: MeiTaxes }) {
  const [atividade, setAtividade] = useState<AtividadeSimples>(atividadeDoMei(t.activity));
  const [receitaMes, setReceitaMes] = useState("");
  const [rbt, setRbt] = useState("");
  const [folha, setFolha] = useState("");

  const mes = parseMoney(receitaMes) || 0;
  const rbt12 = parseMoney(rbt) || mes * 12;
  const r = mes > 0 ? calcularSimples({ atividade, rbt12, receitaMes: mes, folha12: parseMoney(folha) || 0 }) : null;

  return (
    <Card>
      <h2 className="font-extrabold text-lg">Calculadora do Simples Nacional</h2>
      <p className="text-sm text-gray-500 mt-0.5 mb-3">Simule quanto de imposto sai em um mês.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2"><Label>Atividade</Label>
          <select className={inputCls} value={atividade} onChange={(e) => setAtividade(e.target.value as AtividadeSimples)}>
            {(Object.keys(ATIVIDADE_LABEL) as AtividadeSimples[]).map((k) => <option key={k} value={k}>{ATIVIDADE_LABEL[k]}</option>)}
          </select></div>
        <div><Label>Quanto vai vender no mês (R$)</Label><input className={inputCls} inputMode="decimal" value={receitaMes} onChange={(e) => setReceitaMes(e.target.value)} placeholder="Ex.: 20.000,00" /></div>
        <div><Label>Vendas dos últimos 12 meses (R$)</Label><input className={inputCls} inputMode="decimal" value={rbt} onChange={(e) => setRbt(e.target.value)} placeholder="Em branco: mês × 12" /></div>
        {atividade === "fator_r" && (
          <div className="sm:col-span-2"><Label>Folha dos últimos 12 meses, com pró-labore (R$)</Label><input className={inputCls} inputMode="decimal" value={folha} onChange={(e) => setFolha(e.target.value)} placeholder="Ex.: 40.000,00" /></div>
        )}
      </div>

      {r && (
        <div className="mt-4">
          <p className="text-xs text-gray-500">Imposto do mês</p>
          <p className="text-3xl font-extrabold tabular-nums">{brl(r.impostoMes)}</p>
          <p className="text-sm text-gray-600 dark:text-gray-300 mt-1">{ANEXOS[r.anexo].nome}, {r.faixa}ª faixa. Alíquota real de {pct(r.aliquotaEfetiva)} (a da tabela é {pct(r.aliquotaNominal)}).{r.fatorR !== null && ` Fator R de ${pct(r.fatorR)}.`}</p>
          {r.dicaFatorR && r.dicaFatorR.economiaMes > 0 && (
            <p className="text-sm font-bold text-brand-dark dark:text-brand-soft mt-2">Com folha de {brl(r.dicaFatorR.folhaNecessaria)} em 12 meses você iria para o Anexo III e o imposto do mês cairia para {brl(r.dicaFatorR.impostoNoIII)}. Folha maior também custa: confira com o contador.</p>
          )}
          {r.avisos.map((a) => <p key={a} className="text-sm text-amber-700 dark:text-amber-300 mt-2">{a}</p>)}
        </div>
      )}
    </Card>
  );
}
