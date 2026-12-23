"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ShieldCheck } from "lucide-react";
import { BackTitle, Card, ErrorNote, Label, btnCls, btnGhostCls, inputCls } from "@/components/ui/page";
import { formatCnpj } from "@/lib/meiNota";
import type { CertInfo } from "@/lib/certStore";

type State = { ready: boolean; cert: CertInfo | null };
const dateBR = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });

/** Sorteia a chave-mestra no próprio aparelho. Ela não é enviada a lugar nenhum. */
function newMasterKey(): string {
  return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))));
}

export default function CertificadoPage() {
  const [state, setState] = useState<State | null>(null);
  const [denied, setDenied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [password, setPassword] = useState("");
  const [confirming, setConfirming] = useState(false);
  const file = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/mei/certificado", { cache: "no-store" });
      if (res.status === 404 || res.status === 401) { setDenied(true); return; }
      if (!res.ok) throw new Error();
      setState((await res.json()) as State);
    } catch { setError("Não foi possível carregar. Tente de novo em instantes."); }
  }, []);
  useEffect(() => { load(); }, [load]);

  async function send(init: RequestInit) {
    setBusy(true); setError(null);
    try {
      const res = await fetch("/api/mei/certificado", init);
      const j = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) { setError(j.error ?? "Não deu certo agora."); return; }
      if (file.current) file.current.value = "";
      setConfirming(false);
      await load();
    } catch { setError("Sem conexão."); } finally { setPassword(""); setBusy(false); }
  }

  function upload(e: React.FormEvent) {
    e.preventDefault();
    const f = file.current?.files?.[0];
    if (!f) { setError("Escolha o arquivo do certificado."); return; }
    const body = new FormData();
    body.set("file", f); body.set("password", password);
    send({ method: "POST", body });
  }

  const days = state?.cert ? Math.ceil((new Date(state.cert.not_after).getTime() - Date.now()) / 86_400_000) : 0;

  return (
    <div className="max-w-3xl mx-auto space-y-4 pb-20">
      <BackTitle title="Certificado digital" subtitle="O e-CNPJ A1 que vai assinar as notas fiscais." href="/mei" />
      {denied && <Card><p className="text-sm text-gray-500">A emissão de nota pelo app ainda não está disponível. Use a Ficha da nota fiscal, no Pacote MEI.</p></Card>}
      {!state && !denied && !error && <Card><p className="text-sm text-gray-500">Carregando...</p></Card>}
      {!state && <ErrorNote message={error} />}

      {state && !state.ready && <SetupKey />}

      {state?.cert && (
        <Card>
          <h2 className="font-extrabold text-lg flex items-center gap-2"><ShieldCheck size={18} /> Certificado guardado</h2>
          <p className="font-bold mt-2">{state.cert.holder}</p>
          <p className="text-sm text-gray-500">CNPJ {formatCnpj(state.cert.cnpj)}</p>
          <p className="text-sm text-gray-500">Emitido por {state.cert.issuer}</p>
          <p className={`text-sm font-bold mt-2 ${days <= 30 ? "text-amber-700 dark:text-amber-300" : ""}`}>
            {days <= 0 ? `Venceu em ${dateBR(state.cert.not_after)}. Renove com a certificadora.` : `Vale até ${dateBR(state.cert.not_after)} (${days} ${days === 1 ? "dia" : "dias"}).`}
          </p>
          <div className="flex flex-wrap gap-2 mt-3">
            {confirming ? (
              <>
                <button type="button" className={btnCls} disabled={busy} onClick={() => send({ method: "DELETE" })}>{busy ? "Apagando..." : "Sim, apagar do cofre"}</button>
                <button type="button" className={btnGhostCls} disabled={busy} onClick={() => setConfirming(false)}>Cancelar</button>
              </>
            ) : <button type="button" className={btnGhostCls} onClick={() => setConfirming(true)}>Apagar do cofre</button>}
          </div>
        </Card>
      )}

      {state?.ready && (
        <Card>
          <h2 className="font-extrabold text-lg">{state.cert ? "Trocar o certificado" : "Guardar o certificado"}</h2>
          <form onSubmit={upload} className="grid gap-3 mt-3" autoComplete="off">
            <div><Label>Arquivo (.pfx ou .p12)</Label><input ref={file} type="file" accept=".pfx,.p12,application/x-pkcs12" aria-label="Arquivo do certificado" className={inputCls} /></div>
            <div><Label>Senha do certificado</Label><input type="password" autoComplete="off" maxLength={200} aria-label="Senha do certificado" className={inputCls} value={password} onChange={(e) => setPassword(e.target.value)} /></div>
            <div><button type="submit" className={btnCls} disabled={busy || !password}>{busy ? "Guardando..." : "Guardar no cofre"}</button></div>
          </form>
          <p className="text-xs text-gray-500 mt-3">O certificado é guardado criptografado e não dá para baixar de volta. A senha é usada só para abrir o arquivo e não é guardada. Fique com a sua cópia do arquivo.</p>
        </Card>
      )}
      {state && <ErrorNote message={error} />}
    </div>
  );
}

function SetupKey() {
  const [key, setKey] = useState("");
  const [copied, setCopied] = useState(false);
  async function copy() {
    try { await navigator.clipboard.writeText(key); setCopied(true); } catch { setCopied(false); }
  }
  return (
    <Card>
      <h2 className="font-extrabold text-lg">Ligar o cofre</h2>
      <p className="text-sm text-gray-500 mt-1">Falta criar a chave-mestra. Só o dono do app vê esta parte.</p>
      <ol className="list-decimal pl-5 text-sm space-y-1.5 mt-3">
        <li>Toque em &quot;Criar chave&quot; e depois em &quot;Copiar&quot;.</li>
        <li>Na Vercel, abra o projeto do Jakash, em Settings, Environment Variables.</li>
        <li>Crie a variável <b>CERT_MASTER_KEY</b>, cole a chave e marque como Sensitive.</li>
        <li>Salve e faça um novo deploy (Redeploy).</li>
      </ol>
      {!key && <button type="button" className={btnCls + " mt-4"} onClick={() => setKey(newMasterKey())}>Criar chave</button>}
      {key && (
        <div className="mt-4">
          <input readOnly className={inputCls + " font-mono"} value={key} aria-label="Chave-mestra" onFocus={(e) => e.target.select()} />
          <button type="button" className={btnGhostCls + " mt-2"} onClick={copy}>{copied ? "Copiada" : "Copiar"}</button>
        </div>
      )}
      <p className="text-xs text-amber-700 dark:text-amber-300 mt-3">Não mande essa chave por mensagem nem cole em chat ou no GitHub. Guarde uma cópia no seu gerenciador de senhas: sem ela, os certificados guardados não abrem mais.</p>
    </Card>
  );
}
