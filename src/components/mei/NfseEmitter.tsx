"use client";

import { useCallback, useEffect, useState } from "react";
import { Download, FileCheck2 } from "lucide-react";
import { Card, ErrorNote, Label, btnCls, btnGhostCls, inputCls } from "@/components/ui/page";
import { NfseCorrection } from "@/components/mei/NfseCorrection";
import { brl, formatDateBR } from "@/lib/format";
import type { FichaInput } from "@/lib/meiNota";
import { saveOrShareFile } from "@/lib/nativeShare";

type Nota = {
  id: string; ambiente: "1" | "2"; n_dps: number; status: "enviando" | "autorizada" | "rejeitada" | "sem_resposta" | "cancelada" | "substituida";
  chave: string | null; n_nfse: string | null; valor: number; tomador_nome: string | null; competencia: string;
  erros: { code: string; text: string }[] | null; created_at: string; substitui: string | null;
};

const STATUS: Record<Nota["status"], { label: string; cls: string }> = {
  autorizada: { label: "Emitida", cls: "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300" },
  rejeitada: { label: "Recusada", cls: "bg-red-100 text-red-600 dark:bg-red-500/15 dark:text-red-300" },
  sem_resposta: { label: "Sem resposta", cls: "bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300" },
  enviando: { label: "Enviando", cls: "bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300" },
  cancelada: { label: "Cancelada", cls: "bg-gray-200 text-gray-600 dark:bg-[#262626] dark:text-gray-300" },
  substituida: { label: "Trocada", cls: "bg-gray-200 text-gray-600 dark:bg-[#262626] dark:text-gray-300" },
};
const name = (n: Pick<Nota, "n_nfse" | "n_dps">) => (n.n_nfse ? `nota nº ${n.n_nfse}` : `DPS nº ${n.n_dps}`);

const MOTIVOS: [string, string][] = [["1", "Erro na emissão"], ["2", "Serviço não prestado"], ["9", "Outro motivo"]];

/** Emissão da NFS-e pelo próprio app (só a conta do dono, enquanto em construção). */
export function NfseEmitter({ input, ready }: { input: Omit<FichaInput, "prestador" | "kind">; ready: boolean }) {
  const [ambiente, setAmbiente] = useState<"1" | "2" | null>(null);
  const [notas, setNotas] = useState<Nota[]>([]);
  const [hidden, setHidden] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmProd, setConfirmProd] = useState(false);
  const [cancel, setCancel] = useState<{ id: string; motivo: string; texto: string } | null>(null);
  const [fixId, setFixId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/mei/nfse", { cache: "no-store" });
      if (res.status === 404 || res.status === 401) { setHidden(true); return; }
      const j = (await res.json()) as { ambiente?: "1" | "2"; notas?: Nota[]; error?: string };
      if (!res.ok) { setError(j.error ?? "Não foi possível carregar as notas."); return; }
      setAmbiente(j.ambiente ?? "2");
      setNotas(j.notas ?? []);
    } catch { setError("Sem conexão."); }
  }, []);
  useEffect(() => { load(); }, [load]);

  async function download(id: string) {
    setBusy(true); setError(null);
    try {
      const res = await fetch(`/api/mei/nfse/${id}/pdf`, { cache: "no-store" });
      if (!res.ok) { const j = (await res.json().catch(() => ({}))) as { error?: string }; setError(j.error ?? "Não consegui montar o PDF."); return; }
      const name = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? "nota.pdf";
      await saveOrShareFile(name, new Uint8Array(await res.arrayBuffer()), "application/pdf");
    } catch { setError("Sem conexão."); }
    finally { setBusy(false); }
  }

  async function post(payload: Record<string, unknown>) {
    setBusy(true); setError(null);
    try {
      const res = await fetch("/api/mei/nfse", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      const j = (await res.json().catch(() => ({}))) as { nota?: Nota; error?: string; issues?: { message: string }[] };
      if (!res.ok) { setError([j.error ?? "Não deu certo agora.", ...(j.issues ?? []).map((x) => x.message)].join(" ")); return; }
      setCancel(null); setConfirmProd(false);
      await load();
    } catch { setError("Sem conexão. Se a nota foi enviada, ela aparece na lista como \"Sem resposta\": toque em Conferir."); }
    finally { setBusy(false); }
  }

  if (hidden) return null;
  const prod = ambiente === "1";
  const pending = notas.some((n) => n.status === "sem_resposta" || n.status === "enviando");

  return (
    <Card>
      <h2 className="font-extrabold text-lg flex items-center gap-2"><FileCheck2 size={18} /> Emitir pelo Jakash</h2>
      {ambiente && (
        <p className={`text-sm font-bold mt-1 ${prod ? "text-red-600 dark:text-red-300" : "text-amber-700 dark:text-amber-300"}`}>
          {prod ? "Produção: a nota vale de verdade e o cliente pode consultá-la." : "Ambiente de teste: a nota não tem valor fiscal."}
        </p>
      )}
      <p className="text-xs text-gray-500 mt-1">Em construção: só o dono do app vê esta parte. Usa o certificado guardado em Certificado digital.</p>

      {pending && <p className="text-sm text-amber-700 dark:text-amber-300 mt-3">Tem nota sem resposta na lista. Toque em Conferir antes de emitir de novo, para não sair nota em dobro.</p>}
      <div className="flex flex-wrap gap-2 mt-3">
        {prod && !confirmProd ? (
          <button type="button" className={btnCls} disabled={busy || !ready || pending} onClick={() => setConfirmProd(true)}>Emitir nota</button>
        ) : (
          <button type="button" className={btnCls} disabled={busy || !ready || pending || !ambiente} onClick={() => post({ action: "emitir", ...input })}>
            {busy ? "Enviando..." : prod ? "Sim, emitir nota de verdade" : "Emitir nota de teste"}
          </button>
        )}
        {confirmProd && <button type="button" className={btnGhostCls} disabled={busy} onClick={() => setConfirmProd(false)}>Cancelar</button>}
      </div>
      {!ready && <p className="text-xs text-gray-500 mt-2">Resolva as pendências obrigatórias da ficha para liberar.</p>}
      <ErrorNote message={error} />

      {notas.length > 0 && (
        <ul className="divide-y divide-gray-100 dark:divide-[#262626] mt-4">
          {notas.map((n) => {
            const old = n.substitui ? notas.find((x) => x.id === n.substitui) : undefined;
            const next = n.status === "substituida" ? notas.find((x) => x.substitui === n.id && x.status !== "rejeitada") : undefined;
            return (
            <li key={n.id} className="py-3 text-sm">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-bold truncate">{n.n_nfse ? `Nota nº ${n.n_nfse}` : `DPS nº ${n.n_dps}`} · {brl(Number(n.valor))}</p>
                  <p className="text-xs text-gray-500">{n.tomador_nome || "Tomador não informado"} · competência {formatDateBR(n.competencia)}{n.ambiente === "2" ? " · teste" : ""}</p>
                  {old && <p className="text-xs text-gray-500">{n.status === "autorizada" ? "Trocou a" : "Troca da"} {name(old)}</p>}
                  {next && <p className="text-xs text-gray-500">Trocada pela {name(next)}</p>}
                </div>
                <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-bold ${STATUS[n.status].cls}`}>{STATUS[n.status].label}</span>
              </div>
              {n.erros?.length ? <ul className="mt-1 text-xs text-gray-600 dark:text-gray-300 list-disc pl-5">{n.erros.map((e, i) => <li key={i}>{[e.code, e.text].filter(Boolean).join(": ")}</li>)}</ul> : null}
              <div className="flex flex-wrap gap-2 mt-2">
                {n.chave && ["autorizada", "cancelada", "substituida"].includes(n.status) && <button type="button" className={btnGhostCls} disabled={busy} onClick={() => download(n.id)}><Download size={14} /> Baixar PDF</button>}
                {(n.status === "sem_resposta" || n.status === "enviando") && <button type="button" className={btnGhostCls} disabled={busy} onClick={() => post({ action: "conferir", id: n.id })}>Conferir</button>}
                {n.status === "autorizada" && fixId !== n.id && cancel?.id !== n.id && <button type="button" className={btnGhostCls} disabled={busy} onClick={() => { setCancel(null); setFixId(n.id); }}>Corrigir nota</button>}
                {n.status === "autorizada" && fixId !== n.id && cancel?.id !== n.id && <button type="button" className={btnGhostCls} onClick={() => { setFixId(null); setCancel({ id: n.id, motivo: "1", texto: "" }); }}>Cancelar nota</button>}
              </div>
              {fixId === n.id && (
                <NfseCorrection key={n.id} id={n.id} prod={n.ambiente === "1"} onClose={() => setFixId(null)} onChanged={load}
                  onCancelInstead={() => { setFixId(null); setCancel({ id: n.id, motivo: "1", texto: "Valor, data ou cliente informado errado" }); }} />
              )}
              {cancel?.id === n.id && (
                <div className="mt-3 grid gap-2">
                  <div><Label>Motivo</Label>
                    <select className={inputCls} value={cancel.motivo} onChange={(e) => setCancel({ ...cancel, motivo: e.target.value })}>
                      {MOTIVOS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                    </select></div>
                  <div><Label>Explique (pelo menos 15 letras)</Label><input className={inputCls} maxLength={255} value={cancel.texto} onChange={(e) => setCancel({ ...cancel, texto: e.target.value })} /></div>
                  <div className="flex gap-2">
                    <button type="button" className={btnCls} disabled={busy || cancel.texto.trim().length < 15} onClick={() => post({ action: "cancelar", ...cancel, texto: cancel.texto.trim() })}>{busy ? "Cancelando..." : "Confirmar cancelamento"}</button>
                    <button type="button" className={btnGhostCls} disabled={busy} onClick={() => setCancel(null)}>Voltar</button>
                  </div>
                </div>
              )}
            </li>
            );
          })}
        </ul>
      )}
      <p className="text-xs text-gray-400 mt-3">Para MEI o app manda: ISS no DAS (sem alíquota), sem retenção e sem valor estimado de tributos. Confira as primeiras notas com seu contador.</p>
    </Card>
  );
}
