"use client";

import Link from "next/link";
import { useState } from "react";
import { BackTitle, Card, Label, inputCls } from "@/components/ui/page";
import { brl, parseMoney } from "@/lib/format";
import { ANEXOS, ATIVIDADE_LABEL, type AtividadeSimples } from "@/lib/simplesNacional";
import { REDUCAO_LABEL, compararIbsCbs, type Reducao } from "@/lib/ibsCbs";

const box = "rounded-2xl bg-brand-dark/5 dark:bg-[#1E1E1E] p-4";
const VENDAS_PJ = [
  ["0", "Nenhuma: só vendo para pessoa física"],
  ["0.25", "Poucas (cerca de 1 em cada 4)"],
  ["0.5", "Metade"],
  ["0.75", "A maioria"],
  ["1", "Todas"],
] as const;

export default function IbsCbsPage() {
  const [atividade, setAtividade] = useState<AtividadeSimples>("servicos_iii");
  const [receita, setReceita] = useState("");
  const [rbt, setRbt] = useState("");
  const [folha, setFolha] = useState("");
  const [compras, setCompras] = useState("");
  const [pj, setPj] = useState("0.5");
  const [reducao, setReducao] = useState("0");

  const r = compararIbsCbs({
    atividade, receitaMes: parseMoney(receita) || 0, rbt12: parseMoney(rbt) || 0, folha12: parseMoney(folha) || 0,
    comprasComCredito: parseMoney(compras) || 0, vendasParaEmpresas: Number(pj), reducao: Number(reducao) as Reducao,
  });
  const started = (parseMoney(receita) || 0) > 0;

  return (
    <div className="max-w-3xl mx-auto pb-20 space-y-4">
      <BackTitle title="IBS e CBS: dentro ou fora do DAS" subtitle="Para empresa do Simples Nacional (ME ou EPP), em 2027 e 2028." href="/mei/impostos" />

      <Card>
        <h2 className="font-extrabold text-lg">O que é essa escolha</h2>
        <div className="text-sm text-gray-600 dark:text-gray-300 mt-2 space-y-2">
          <p>Em 2027 o PIS e a Cofins acabam e entram dois impostos novos: a <b>CBS</b> e o <b>IBS</b>. Quem é do Simples pode escolher:</p>
          <p><b>Dentro do DAS:</b> continua tudo numa guia só, como hoje. Mas a empresa que compra de você aproveita pouco desconto (crédito) desses impostos.</p>
          <p><b>Por fora:</b> você paga a CBS e o IBS à parte, com a alíquota cheia, e desconta o que pagou nas suas compras. A empresa que compra de você aproveita o crédito inteiro.</p>
          <p className="text-xs text-gray-500">MEI não escolhe nada: continua no DAS de valor fixo. A próxima chance de escolher é em março de 2027 e vale de julho a dezembro.</p>
        </div>
      </Card>

      <Card>
        <h2 className="font-extrabold text-lg">Faça a conta</h2>
        <div className="grid gap-3 sm:grid-cols-2 mt-3">
          <div className="sm:col-span-2"><Label>Atividade</Label>
            <select className={inputCls} value={atividade} onChange={(e) => setAtividade(e.target.value as AtividadeSimples)}>
              {(Object.keys(ATIVIDADE_LABEL) as AtividadeSimples[]).map((k) => <option key={k} value={k}>{ATIVIDADE_LABEL[k]}</option>)}
            </select></div>
          <div><Label>Quanto vende por mês (R$)</Label><input className={inputCls} inputMode="decimal" value={receita} onChange={(e) => setReceita(e.target.value)} placeholder="Ex.: 20.000,00" /></div>
          <div><Label>Vendas dos últimos 12 meses (R$)</Label><input className={inputCls} inputMode="decimal" value={rbt} onChange={(e) => setRbt(e.target.value)} placeholder="Em branco: mês × 12" /></div>
          {atividade === "fator_r" && (
            <div className="sm:col-span-2"><Label>Folha dos últimos 12 meses, com pró-labore (R$)</Label><input className={inputCls} inputMode="decimal" value={folha} onChange={(e) => setFolha(e.target.value)} placeholder="Ex.: 40.000,00" /></div>
          )}
          <div className="sm:col-span-2"><Label>Compras e despesas do mês com nota de empresas grandes (R$)</Label>
            <input className={inputCls} inputMode="decimal" value={compras} onChange={(e) => setCompras(e.target.value)} placeholder="Ex.: mercadoria, aluguel de empresa, energia" />
            <p className="text-xs text-gray-500 mt-1">Só de quem não é MEI nem Simples. Essas compras viram desconto no modelo &quot;por fora&quot;.</p></div>
          <div className="sm:col-span-2"><Label>Quantas das suas vendas são para empresas?</Label>
            <select className={inputCls} value={pj} onChange={(e) => setPj(e.target.value)}>
              {VENDAS_PJ.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select></div>
          <div className="sm:col-span-2"><Label>Seu serviço tem desconto no imposto novo?</Label>
            <select className={inputCls} value={reducao} onChange={(e) => setReducao(e.target.value)}>
              {Object.entries(REDUCAO_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
            <p className="text-xs text-gray-500 mt-1">Na dúvida, deixe &quot;não tem&quot; e pergunte ao contador.</p></div>
        </div>
      </Card>

      {started && !r.ok && <Card><p className="text-sm font-bold text-amber-700 dark:text-amber-300">{r.motivo}</p></Card>}
      {r.ok && (
        <Card>
          <h2 className="font-extrabold text-lg">Resultado do mês</h2>
          <p className="text-xs text-gray-500 mt-0.5">{ANEXOS[r.anexo].nome}, {r.faixa}ª faixa.</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3">
            <div className={box}>
              <p className="font-extrabold">Dentro do DAS</p>
              <p className="text-2xl font-extrabold tabular-nums mt-1">{brl(r.dentro.total)}</p>
              <p className="text-xs text-gray-500 mt-1">Uma guia só. Dentro dela, {brl(r.dentro.ibsCbs)} são CBS e IBS.</p>
              <p className="text-sm mt-2">Crédito para seus clientes empresa: <b className="tabular-nums">{brl(r.dentro.creditoCliente)}</b></p>
            </div>
            <div className={box}>
              <p className="font-extrabold">Por fora</p>
              <p className="text-2xl font-extrabold tabular-nums mt-1">{brl(r.fora.total)}</p>
              <p className="text-xs text-gray-500 mt-1">DAS menor de {brl(r.fora.das)} + CBS e IBS de {brl(r.fora.ibsCbs)} ({brl(r.fora.debito)} menos {brl(r.fora.creditoCompras)} de desconto das compras).</p>
              <p className="text-sm mt-2">Crédito para seus clientes empresa: <b className="tabular-nums">{brl(r.fora.creditoCliente)}</b></p>
            </div>
          </div>

          <div className="mt-4 text-sm space-y-2">
            {r.conselho === "fora" && <p className="font-bold text-emerald-700 dark:text-emerald-300">Por fora sai {brl(-r.diferenca)} mais barato por mês e ainda dá mais crédito aos seus clientes. Vale conversar com o contador sobre mudar.</p>}
            {r.conselho === "dentro" && <p className="font-bold">Dentro do DAS sai {brl(r.diferenca)} mais barato por mês. Como quase todos os seus clientes são pessoas físicas, o crédito não faz diferença para eles: ficar dentro do DAS costuma ser o melhor.</p>}
            {r.conselho === "depende" && (
              <>
                <p className="font-bold">Por fora você paga {brl(r.diferenca)} a mais por mês, mas seus clientes empresa ganham {brl(r.ganhoCliente)} a mais de crédito.</p>
                <p>Compensa se você conseguir cobrar esse imposto no preço: a empresa que compra de você recupera o valor e não sai perdendo. Também ajuda se você está perdendo clientes grandes por dar pouco crédito.</p>
              </>
            )}
            {r.fora.sobraCredito > 0 && <p className="text-xs text-gray-500">Sobrou {brl(r.fora.sobraCredito)} de crédito das compras: ele fica guardado para os próximos meses.</p>}
            <p className="text-xs text-gray-500">Por fora dá mais trabalho: a apuração da CBS e do IBS é mensal, à parte. Pergunte ao contador quanto ele cobra por isso.</p>
          </div>
        </Card>
      )}

      <p className="text-xs text-gray-400">
        Estimativa para 2027 e 2028 com a CBS de 10,4% e o IBS de 0,1% (Resolução do Senado 61/2026) e a divisão do DAS da Lei Complementar 214/2025.
        Não inclui compras de empresas do Simples, substituição tributária, exportação nem produtos com alíquota especial.
        Decida com o seu contador. <Link href="/mei/aprenda" className="underline underline-offset-2">Aprenda mais sobre a reforma</Link>.
      </p>
    </div>
  );
}
