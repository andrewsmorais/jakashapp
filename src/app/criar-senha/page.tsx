"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { AuthShell, authBtn, authInput, Notice } from "@/components/auth/AuthShell";
import { authError } from "@/lib/authUtil";

// Tela do link "Criar minha senha" (acesso cortesia liberado pelo dono). Abrir o link NÃO gasta o token
// (leitores de e-mail costumam abrir links sozinhos): ele só é usado quando a pessoa salva a senha.
function CriarSenhaForm() {
  const router = useRouter();
  const params = useSearchParams();
  const token = params.get("token") ?? "";
  const type = params.get("tipo") === "recovery" ? "recovery" : "invite";
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [expired, setExpired] = useState(false);
  const [done, setDone] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (password.length < 8) { setError("A senha precisa ter pelo menos 8 caracteres."); return; }
    if (password !== confirm) { setError("As senhas não são iguais."); return; }
    setBusy(true); setError("");
    const supabase = createClient();
    const { error: vErr } = await supabase.auth.verifyOtp({ token_hash: token, type });
    if (vErr) { setExpired(true); setBusy(false); return; }
    const { error: uErr } = await supabase.auth.updateUser({ password });
    if (uErr) { setError(authError(uErr.message)); setBusy(false); return; }
    setDone(true); setBusy(false);
  }

  if (!token || expired) {
    return (
      <AuthShell title="Link inválido">
        <p className="text-center text-gray-600">Esse link expirou ou já foi usado. Peça um novo para quem te convidou.</p>
        <p className="mt-3 text-center text-gray-600">Se você já criou a sua senha, é só entrar.</p>
        <div className="mt-8 text-center text-sm font-medium"><Link href="/login" className="text-[#00A152] hover:underline">Ir para Entrar</Link></div>
      </AuthShell>
    );
  }

  if (done) {
    return (
      <AuthShell title="Senha criada!">
        <p className="text-center text-gray-600">Pronto. No app ou no site, toque em <b>Entrar</b> e use o seu e-mail e essa senha. Não precisa se cadastrar.</p>
        <button type="button" onClick={() => { router.replace("/dashboard"); router.refresh(); }} className={authBtn + " mt-8"}>Abrir o Jakash</button>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Crie sua senha">
      <p className="text-center text-gray-600 mb-6">Seu acesso ao Jakash foi liberado. Escolha uma senha para entrar.</p>
      <form onSubmit={submit} className="space-y-5">
        <div>
          <label htmlFor="p1" className="block text-sm font-medium text-gray-600 mb-1.5">Senha (mínimo 8 caracteres)</label>
          <input id="p1" type="password" required minLength={8} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} className={authInput} />
        </div>
        <div>
          <label htmlFor="p2" className="block text-sm font-medium text-gray-600 mb-1.5">Repita a senha</label>
          <input id="p2" type="password" required minLength={8} autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} className={authInput} />
        </div>
        {error && <Notice kind="error">{error}</Notice>}
        <button type="submit" disabled={busy} className={authBtn}>{busy ? "Salvando..." : "Criar senha"}</button>
      </form>
    </AuthShell>
  );
}

export default function CriarSenhaPage() {
  return <Suspense><CriarSenhaForm /></Suspense>;
}
