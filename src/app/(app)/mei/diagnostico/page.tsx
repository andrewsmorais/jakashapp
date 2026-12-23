"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Check, Search } from "lucide-react";
import { BackTitle, Card, ErrorNote, Label, btnCls, btnGhostCls, inputCls } from "@/components/ui/page";
import { OCUPACOES, diagnosticar, type Clientes, type Respostas, type Vende } from "@/lib/diagnostico";
import { brl, parseMoney, todayISO } from "@/lib/format";
import type { CnpjData } from "@/lib/cnpj";

const STORE = "jakash:diagnostico";
type Form = Omit<Respostas, "faturamentoMes"> & { faturamento: string; cnpj: string };
const EMPTY: Form = { temCnpj: false, ocupacao: "", vende: "servico", faturamento: "", empregados: 0, outraEmpresa: false, filial: false, clientes: "pf", cnpj: "" };

function Choice<T extends string | number | boolean>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <fieldset>
      <legend className="block text-sm font-bold mb-2">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map(([v, text]) => (
          <button key={String(v)} type="button" aria-pressed={value === v} onClick={() => onChange(v)}
            className={`rounded-full px-4 py-2 text-sm font-bold transition-colors ${value === v ? "bg-brand-dark text-white dark:bg-brand-vivid" : "bg-white/70 dark:bg-[#1E1E1E] text-gray-600 dark:text-gray-300"}`}>
            {text}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

export default function DiagnosticoPage() {
  const [form, setForm] = useState<Form>(EMPTY);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [found, setFound] = useState<CnpjData | null>(null);
  const [searching, setSearching] = useState(false);
  const [cnpjError, setCnpjError] = useState<string | null>(null);
  const set = (p: Partial<Form>) => { setForm((f) => ({ ...f, ...p })); setError(null); };

  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORE);
      if (saved) { setForm({ ...EMPTY, ...(JSON.parse(saved) as Partial<Form>) }); setDone(true); }
    } catch { /* sem armazenamento: só começa do zero */ }
  }, []);

  async function searchCnpj() {
    setCnpjError(null); setFound(null); setSearching(true);
    try {
      const res = await fetch(`/api/cnpj?cnpj=${encodeURIComponent(form.cnpj)}`);
      const json = (await res.json()) as { data?: CnpjData; error?: string };
      if (!res.ok || !json.data) setCnpjError(json.error ?? "Não foi possível consultar o CNPJ.");
      else setFound(json.data);
    } catch { setCnpjError("Sem conexão para consultar o CNPJ."); }
    finally { setSearching(false); }
  }

  const faturamentoMes = parseMoney(form.faturamento);
  const ready = form.ocupacao !== "" && faturamentoMes >= 0 && form.faturamento.trim() !== "";

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!ready) { setError("Escolha a atividade e informe quanto você fatura por mês."); return; }
    setDone(true);
    try { localStorage.setItem(STORE, JSON.stringify(form)); } catch { /* segue sem salvar */ }
    window.scrollTo({ top: 0 });
  }

  const result = done && ready ? diagnosticar({ ...form, faturamentoMes }, todayISO()) : null;

  return (
    <div className="max-w-3xl mx-auto space-y-4 pb-20">
      <BackTitle title="Diagnóstico do negócio" subtitle="Algumas perguntas para saber se é MEI ou Simples e o que falta fazer." href="/mei" />

      {result ? (
        <>
          <Card>
            <h2 className="font-extrabold text-xl">{result.titulo}</h2>
            <p className="text-sm text-gray-600 dark:text-gray-300 mt-1">{result.resumo}</p>
            <p className="text-xs text-gray-500 mt-2">Faturamento estimado: {brl(result.anual)} por ano.</p>
            {result.motivos.length > 0 && (
              <>
                <p className="font-bold text-sm mt-4">Por que não é MEI</p>
                <ul className="list-disc pl-5 mt-1 text-sm text-gray-600 dark:text-gray-300 space-y-1">{result.motivos.map((m) => <li key={m}>{m}</li>)}</ul>
              </>
            )}
          </Card>
          <Card>
            <h2 className="font-extrabold text-lg">Preciso emitir nota?</h2>
            <ul className="divide-y divide-gray-100 dark:divide-[#262626] mt-1">
              {result.nota.map((n) => (
                <li key={n.titulo} className="py-3"><p className="font-bold text-sm">{n.titulo}</p><p className="text-sm text-gray-600 dark:text-gray-300 mt-0.5">{n.texto}</p></li>
              ))}
            </ul>
          </Card>
          <Card>
            <h2 className="font-extrabold text-lg">Para ficar tudo certinho</h2>
            <ul className="mt-2 space-y-3">
              {result.passos.map((p) => (
                <li key={p.titulo} className="flex gap-3"><Check size={18} className="shrink-0 mt-0.5 text-brand-dark dark:text-brand-soft" />
                  <span><span className="block font-bold text-sm">{p.titulo}</span><span className="block text-sm text-gray-600 dark:text-gray-300">{p.texto}</span></span></li>
              ))}
            </ul>
          </Card>
          <Card>
            <h2 className="font-extrabold text-lg">Fique de olho</h2>
            <ul className="list-disc pl-5 mt-2 text-sm text-gray-600 dark:text-gray-300 space-y-1">{result.avisos.map((a) => <li key={a}>{a}</li>)}</ul>
          </Card>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={btnGhostCls + " !py-2.5 !px-4"} onClick={() => setDone(false)}>Refazer</button>
            <Link href="/mei/aprenda" className={btnCls}>Entender os termos</Link>
          </div>
          <p className="text-xs text-gray-400">Orientação geral a partir das suas respostas, conferida em 23/12/2026. Não substitui o contador.</p>
        </>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <Card>
            <div className="space-y-5">
              <Choice label="Você já tem CNPJ?" value={form.temCnpj} options={[[false, "Ainda não"], [true, "Já tenho"]]} onChange={(temCnpj) => set({ temCnpj })} />
              {form.temCnpj && (
                <div>
                  <Label>Seu CNPJ (opcional)</Label>
                  <div className="flex gap-2">
                    <input className={inputCls} inputMode="numeric" maxLength={18} value={form.cnpj} onChange={(e) => set({ cnpj: e.target.value })} placeholder="00.000.000/0001-00" />
                    <button type="button" className={btnGhostCls} disabled={searching || !form.cnpj.trim()} onClick={searchCnpj}><Search size={14} /> {searching ? "Buscando" : "Consultar"}</button>
                  </div>
                  <ErrorNote message={cnpjError} />
                  {found && (
                    <p className="text-sm mt-2 text-gray-600 dark:text-gray-300">
                      <b>{found.business_name}</b>{found.situacao ? ` · situação ${found.situacao}` : ""}.{" "}
                      {found.isMei === true ? "A Receita mostra que hoje você é MEI." : found.isMei === false ? "A Receita mostra que hoje não é MEI." : "A consulta não informou se é MEI."}
                      {found.cnae ? ` Atividade: ${found.cnae}.` : ""}
                    </p>
                  )}
                </div>
              )}
              <div><Label>O que você faz?</Label>
                <select className={inputCls} value={form.ocupacao} onChange={(e) => set({ ocupacao: e.target.value })}>
                  <option value="">Escolha...</option>
                  {OCUPACOES.map((o) => <option key={o.id} value={o.id}>{o.nome}</option>)}
                </select></div>
              <Choice<Vende> label="Você vende..." value={form.vende} options={[["servico", "Serviço"], ["produto", "Produto"], ["ambos", "Os dois"]]} onChange={(vende) => set({ vende })} />
              <div><Label>Quanto você fatura por mês, em média? (R$)</Label>
                <input className={inputCls} inputMode="decimal" value={form.faturamento} onChange={(e) => set({ faturamento: e.target.value })} placeholder="Ex.: 3.000" /></div>
              <Choice<Clientes> label="Seus clientes são..." value={form.clientes} options={[["pf", "Pessoas"], ["pj", "Empresas"], ["ambos", "Os dois"]]} onChange={(clientes) => set({ clientes })} />
              <Choice<number> label="Quantos empregados?" value={form.empregados} options={[[0, "Nenhum"], [1, "1"], [2, "2"], [3, "3 ou mais"]]} onChange={(empregados) => set({ empregados })} />
              <Choice label="Tem (ou vai ter) sócio, ou participa de outra empresa?" value={form.outraEmpresa} options={[[false, "Não"], [true, "Sim"]]} onChange={(outraEmpresa) => set({ outraEmpresa })} />
              <Choice label="Tem mais de um endereço de funcionamento?" value={form.filial} options={[[false, "Não"], [true, "Sim"]]} onChange={(filial) => set({ filial })} />
            </div>
          </Card>
          <ErrorNote message={error} />
          <button type="submit" className={btnCls + " w-full"}>Ver meu diagnóstico</button>
        </form>
      )}
    </div>
  );
}
