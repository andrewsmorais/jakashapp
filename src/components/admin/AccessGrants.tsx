"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Copy, Infinity as InfinityIcon, CalendarDays, MessageCircle, Send, UserCheck } from "lucide-react";
import { Card, Empty, ErrorNote, Label, btnCls, btnGhostCls, inputCls } from "@/components/ui/page";
import { formatDateBR } from "@/lib/format";
import { dateBR, datePlusMonthsBR, type GrantKind } from "@/lib/accessGrants";

type Grant = {
  user_id: string; email: string; full_name: string | null; kind: GrantKind; expires_at: string | null;
  created_account: boolean; created_at: string; revoked_at: string | null; has_password: boolean; last_sign_in_at: string | null;
};
type Result = { email: string; emailSent: boolean; link: string | null; newAccount: boolean; hasPassword: boolean };

const KIND_INFO: Record<GrantKind, { title: string; hint: string }> = {
  vitalicio: { title: "Convite vitalício", hint: "Só acaba quando você encerrar." },
  mensal: { title: "Convite mensal", hint: "Vale até a data que você escolher." },
};

const day = (iso: string) => formatDateBR(dateBR(iso));
const isLive = (g: Grant) => !g.revoked_at && (g.kind === "vitalicio" || (g.expires_at !== null && new Date(g.expires_at).getTime() > Date.now()));
const whatsapp = (link: string) =>
  `https://wa.me/?text=${encodeURIComponent(`Oi! Liberei seu acesso ao Jakash. Crie sua senha neste link: ${link}\nDepois é só tocar em "Entrar" no app com seu e-mail e a senha.`)}`;

/** Painel do dono › Acesso cortesia: libera o app (vitalício ou mensal) para alguém sem assinatura. */
export function AccessGrants() {
  const [grants, setGrants] = useState<Grant[] | null>(null);
  const [menu, setMenu] = useState(false);
  const [kind, setKind] = useState<GrantKind | null>(null);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [until, setUntil] = useState(() => datePlusMonthsBR(1));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [copied, setCopied] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/admin/access", { cache: "no-store" });
    if (!res.ok) { setError("Não foi possível carregar os acessos."); setGrants([]); return; }
    setGrants(((await res.json()).grants ?? []) as Grant[]);
  }, []);
  useEffect(() => { load(); }, [load]);

  // Fecha o menu da setinha ao tocar fora.
  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => { if (!menuRef.current?.contains(e.target as Node)) setMenu(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [menu]);

  function pick(k: GrantKind) {
    setKind(k); setMenu(false); setError(null); setResult(null);
    if (k === "mensal") setUntil(datePlusMonthsBR(1));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!kind) return;
    setBusy(true); setError(null); setResult(null); setCopied(false);
    const res = await fetch("/api/admin/access", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, name, kind, until: kind === "mensal" ? until : undefined }),
    });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { setError(d.error ?? "Não foi possível liberar o acesso."); return; }
    setResult({ email: email.trim().toLowerCase(), emailSent: Boolean(d.emailSent), link: d.link ?? null, newAccount: Boolean(d.newAccount), hasPassword: Boolean(d.hasPassword) });
    setKind(null); setEmail(""); setName("");
    load();
  }

  async function act(g: Grant, action: "resend" | "revoke") {
    if (action === "revoke" && !window.confirm(`Encerrar o acesso de ${g.full_name || g.email}? A pessoa deixa de entrar no app na hora. Os dados dela continuam guardados.`)) return;
    setBusy(true); setError(null); setResult(null); setCopied(false);
    const res = await fetch("/api/admin/access", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, userId: g.user_id }) });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { setError(d.error ?? "Não foi possível concluir."); return; }
    if (action === "resend") setResult({ email: g.email, emailSent: Boolean(d.emailSent), link: d.link ?? null, newAccount: false, hasPassword: false });
    load();
  }

  async function copy(link: string) {
    try { await navigator.clipboard.writeText(link); setCopied(true); } catch { setCopied(false); }
  }

  return (
    <Card>
      <div className="flex items-start justify-between gap-3 mb-1">
        <h2 className="font-extrabold text-lg flex items-center gap-2 whitespace-nowrap"><UserCheck size={18} /> Acesso cortesia</h2>
        <div className="relative shrink-0" ref={menuRef}>
          <button type="button" onClick={() => setMenu((m) => !m)} aria-haspopup="menu" aria-expanded={menu} className={btnCls + " !py-2.5 !px-4 text-sm whitespace-nowrap"}>
            Gerar convite <ChevronDown size={16} className={`transition-transform ${menu ? "rotate-180" : ""}`} />
          </button>
          {menu && (
            <div role="menu" className="absolute right-0 mt-2 w-64 z-20 rounded-2xl border border-gray-200 dark:border-white/10 bg-white dark:bg-[#1A1A1A] shadow-xl p-1.5">
              {(["vitalicio", "mensal"] as GrantKind[]).map((k) => (
                <button key={k} type="button" role="menuitem" onClick={() => pick(k)} className="w-full text-left rounded-xl px-3 py-2.5 hover:bg-gray-100 dark:hover:bg-white/5 flex items-start gap-2.5">
                  {k === "vitalicio" ? <InfinityIcon size={18} className="mt-0.5 shrink-0 text-brand-dark dark:text-brand-soft" /> : <CalendarDays size={18} className="mt-0.5 shrink-0 text-brand-dark dark:text-brand-soft" />}
                  <span><span className="block text-sm font-bold">{KIND_INFO[k].title}</span><span className="block text-xs text-gray-500">{KIND_INFO[k].hint}</span></span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
      <p className="text-sm text-gray-500 mb-4">Libere o app para alguém sem assinatura. A pessoa recebe um e-mail para criar a própria senha e depois só toca em &ldquo;Entrar&rdquo;. Cada um vê só os próprios dados.</p>

      {kind && (
        <form onSubmit={submit} className="space-y-3 rounded-2xl border border-gray-200 dark:border-white/10 p-4 mb-4">
          <p className="font-bold">{KIND_INFO[kind].title} <span className="font-normal text-sm text-gray-500">· {KIND_INFO[kind].hint}</span></p>
          <div><Label>E-mail da pessoa *</Label><input type="email" required className={inputCls} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="amigo@email.com" autoComplete="off" /></div>
          <div><Label>Nome (opcional)</Label><input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: João" maxLength={80} /></div>
          {kind === "mensal" && (
            <div><Label>Vale até *</Label><input type="date" required className={inputCls} value={until} min={datePlusMonthsBR(0)} onChange={(e) => setUntil(e.target.value)} /></div>
          )}
          <div className="flex gap-2">
            <button type="button" className={btnGhostCls + " flex-1 !py-3"} onClick={() => { setKind(null); setError(null); }}>Cancelar</button>
            <button className={btnCls + " flex-1"} disabled={busy}>{busy ? "Liberando..." : <><Send size={14} /> Liberar e enviar</>}</button>
          </div>
        </form>
      )}

      <ErrorNote message={error} />

      {result && (
        <div className="rounded-2xl bg-emerald-500/10 p-4 mb-4 space-y-2 text-sm">
          <p className="font-bold text-emerald-700 dark:text-emerald-400">Acesso liberado para {result.email}.</p>
          {result.link ? (
            <>
              <p>{result.emailSent ? "Enviamos o e-mail com o link para criar a senha." : "O e-mail não saiu (envio de e-mail não configurado ou recusado). Mande o link abaixo para a pessoa."}</p>
              <p className="text-xs text-gray-500">O link vale por pouco tempo e é de uso único. Se vencer, toque em &ldquo;Reenviar link&rdquo; na lista.</p>
              <div className="flex gap-2">
                <button type="button" onClick={() => copy(result.link!)} className={btnGhostCls + " flex-1 !py-2.5"}>{copied ? <><Check size={14} /> Copiado</> : <><Copy size={14} /> Copiar link</>}</button>
                <a href={whatsapp(result.link)} target="_blank" rel="noopener noreferrer" className={btnCls + " flex-1 !py-2.5"}><MessageCircle size={14} /> WhatsApp</a>
              </div>
            </>
          ) : (
            <p>Essa conta já existia{result.hasPassword ? " e já tem senha" : ""}: a pessoa entra com o login dela. {result.emailSent ? "Avisamos por e-mail." : "Avise a pessoa (o e-mail não saiu)."}</p>
          )}
        </div>
      )}

      {grants === null ? <Empty>Carregando…</Empty> : grants.length === 0 ? (
        <p className="text-sm text-gray-500">Nenhum acesso cortesia ainda.</p>
      ) : (
        <ul className="divide-y divide-gray-100 dark:divide-white/5">
          {grants.map((g) => {
            const live = isLive(g);
            const badge = g.revoked_at ? "Encerrado" : !live ? "Venceu" : g.kind === "vitalicio" ? "Vitalício" : `Mensal · até ${day(g.expires_at!)}`;
            return (
              <li key={g.user_id} className="py-3 flex flex-wrap items-center gap-x-3 gap-y-2">
                <div className="flex-1 min-w-[12rem]">
                  <p className="font-bold truncate">{g.full_name && g.full_name !== "Usuário Jakash" ? g.full_name : g.email}</p>
                  {g.full_name && g.full_name !== "Usuário Jakash" && <p className="text-xs text-gray-500 truncate">{g.email}</p>}
                  <p className="text-xs text-gray-500">
                    <span className={`inline-block rounded-full px-2 py-0.5 mr-1.5 font-bold ${live ? "bg-emerald-500/15 text-emerald-600" : "bg-gray-500/15 text-gray-500"}`}>{badge}</span>
                    {g.has_password || !g.created_account ? (g.last_sign_in_at ? `Último acesso ${day(g.last_sign_in_at)}` : "Ainda não entrou") : "Ainda não criou a senha"}
                  </p>
                </div>
                {live && g.created_account && !g.has_password && (
                  <button type="button" disabled={busy} onClick={() => act(g, "resend")} className="text-xs font-bold text-brand-dark dark:text-brand-soft">Reenviar link</button>
                )}
                {!g.revoked_at && (
                  <button type="button" disabled={busy} onClick={() => act(g, "revoke")} className="text-xs font-bold text-red-500">Encerrar acesso</button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <p className="text-xs text-gray-400 mt-3">Para mudar o prazo ou reativar, gere um novo convite para o mesmo e-mail.</p>
    </Card>
  );
}
