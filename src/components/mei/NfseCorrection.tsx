"use client";

import { useEffect, useState } from "react";
import { Label, btnCls, btnGhostCls, inputCls } from "@/components/ui/page";
import type { Correcao } from "@/lib/nfse/corrigir";

type Reply = { correcao?: Correcao; temTomador?: boolean; nota?: { status: string; erros: { code: string; text: string }[] | null }; error?: string };

async function call(payload: Record<string, unknown>): Promise<Reply> {
  try {
    const res = await fetch("/api/mei/nfse", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
    const j = (await res.json().catch(() => ({}))) as Reply;
    return res.ok ? j : { error: j.error ?? "Não deu certo agora." };
  } catch { return { error: "Sem conexão. Volte e confira a lista antes de tentar de novo." }; }
}

/** Corrigir uma nota emitida: o app separa o que dá para trocar do que exige cancelar e emitir outra. */
export function NfseCorrection({ id, prod, onClose, onChanged, onCancelInstead }: {
  id: string; prod: boolean; onClose: () => void; onChanged: () => Promise<void>; onCancelInstead: () => void;
}) {
  const [step, setStep] = useState<"escolha" | "cancelar" | "form">("escolha");
  const [form, setForm] = useState<Correcao | null>(null);
  const [temTomador, setTemTomador] = useState(false);
  const [motivo, setMotivo] = useState("99");
  const [texto, setTexto] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (step !== "form" || form) return;
    let alive = true;
    call({ action: "dados", id }).then((r) => {
      if (!alive) return;
      if (r.correcao) { setForm(r.correcao); setTemTomador(!!r.temTomador); } else setError(r.error ?? "Não consegui abrir a nota.");
    });
    return () => { alive = false; };
  }, [step, form, id]);

  const set = (patch: Partial<Correcao>) => { setForm((f) => (f ? { ...f, ...patch } : f)); setConfirm(false); };

  async function send() {
    setBusy(true); setError(null);
    const r = await call({ action: "corrigir", id, correcao: form, motivo, texto: texto.trim() });
    await onChanged();
    setBusy(false); setConfirm(false);
    if (r.error) { setError(r.error); return; }
    if (r.nota?.status === "rejeitada") {
      setError(`A troca foi recusada e a nota antiga continua valendo. ${(r.nota.erros ?? []).map((e) => [e.code, e.text].filter(Boolean).join(": ")).join(" ")}`);
      return;
    }
    onClose();
  }

  const input = (label: string, key: keyof Correcao, max: number, placeholder?: string) => (
    <label className="block"><Label>{label}</Label>
      <input className={inputCls} maxLength={max} value={form?.[key] ?? ""} placeholder={placeholder} onChange={(e) => set({ [key]: e.target.value })} /></label>
  );

  return (
    <div className="mt-3 rounded-2xl border border-gray-200 dark:border-[#262626] p-4 grid gap-3">
      {step === "escolha" && (
        <>
          <p className="font-bold">O que está errado na nota?</p>
          <button type="button" className={`${btnGhostCls} text-left`} onClick={() => setStep("form")}>Descrição, código do serviço, cidade ou contato do cliente</button>
          <button type="button" className={`${btnGhostCls} text-left`} onClick={() => setStep("cancelar")}>Valor, data ou o cliente (nome, CPF ou CNPJ)</button>
          <button type="button" className="text-sm font-bold text-gray-500 justify-self-start" onClick={onClose}>Voltar</button>
        </>
      )}

      {step === "cancelar" && (
        <>
          <p>No MEI, o governo não deixa trocar valor, data nem cliente de uma nota. O caminho é <b>cancelar esta nota</b> e depois <b>emitir outra</b> com os dados certos.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={btnCls} onClick={onCancelInstead}>Cancelar esta nota</button>
            <button type="button" className={btnGhostCls} onClick={() => setStep("escolha")}>Voltar</button>
          </div>
        </>
      )}

      {step === "form" && (
        <>
          <p className="text-sm text-gray-500">O app emite uma nota nova com as correções e o governo cancela a antiga sozinho. Valor, data e cliente continuam iguais.</p>
          {!form && !error && <p className="text-sm text-gray-500">Abrindo a nota...</p>}
          {form && (
            <>
              <label className="block"><Label>Descrição do serviço</Label>
                <textarea className={`${inputCls} min-h-24`} rows={4} maxLength={2000} value={form.descricao} onChange={(e) => set({ descricao: e.target.value })} /></label>
              {input("Cidade onde o serviço foi prestado", "city", 85, "Cidade/UF")}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {input("Código do serviço", "ctribNac", 12, "01.01.01")}
                {input("NBS (se tiver)", "nbs", 16)}
                {input("Código da prefeitura (se tiver)", "municipalCode", 20)}
              </div>
              {temTomador && (
                <details>
                  <summary className="cursor-pointer font-bold text-sm py-1">Contato e endereço do cliente</summary>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-2">
                    {input("E-mail", "email", 80)}
                    {input("Telefone", "phone", 20)}
                    {input("CEP", "cep", 9)}
                    {input("Cidade", "tomadorCity", 85, "Cidade/UF")}
                    {input("Rua", "address", 255)}
                    {input("Número", "address_number", 60)}
                    {input("Complemento", "address_complement", 156)}
                    {input("Bairro", "neighborhood", 60)}
                  </div>
                </details>
              )}
              <label className="block"><Label>Motivo</Label>
                <select className={inputCls} value={motivo} onChange={(e) => { setMotivo(e.target.value); setConfirm(false); }}>
                  <option value="99">Erro na nota</option>
                  <option value="05">O cliente recusou a nota</option>
                </select></label>
              <label className="block"><Label>Explique (pelo menos 15 letras)</Label>
                <input className={inputCls} maxLength={255} value={texto} placeholder="Ex.: descrição do serviço incompleta" onChange={(e) => { setTexto(e.target.value); setConfirm(false); }} /></label>
            </>
          )}
          {error && <p role="alert" className="text-sm font-bold text-red-600 dark:text-red-300">{error}</p>}
          <div className="flex flex-wrap gap-2">
            {form && (
              <button type="button" className={btnCls} disabled={busy || texto.trim().length < 15 || !form.descricao.trim()} onClick={() => (prod && !confirm ? setConfirm(true) : send())}>
                {busy ? "Trocando..." : prod && confirm ? "Sim, trocar a nota de verdade" : "Trocar pela nota corrigida"}
              </button>
            )}
            <button type="button" className={btnGhostCls} disabled={busy} onClick={onClose}>Voltar</button>
          </div>
        </>
      )}
    </div>
  );
}
