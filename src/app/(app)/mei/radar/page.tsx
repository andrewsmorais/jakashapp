"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { formatDateBR } from "@/lib/format";
import { RADAR_TOPICS, type RadarItem, type RadarTopic } from "@/lib/radar";
import { BackTitle, Card, Empty, ErrorNote, btnCls, btnGhostCls } from "@/components/ui/page";

type Result = { city: string | null; items?: RadarItem[] };

export default function RadarPage() {
  const [topic, setTopic] = useState<RadarTopic>("mei");
  const [data, setData] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let off = false;
    setData(null);
    setError(null);
    fetch(`/api/mei/radar?tema=${topic}`)
      .then(async (r) => {
        const json = (await r.json()) as Result & { error?: string };
        if (off) return;
        if (!r.ok) setError(json.error ?? "Não deu certo agora."); else setData(json);
      })
      .catch(() => { if (!off) setError("Sem conexão."); });
    return () => { off = true; };
  }, [topic]);

  return (
    <div className="max-w-3xl mx-auto pb-20 space-y-4">
      <BackTitle title="Radar da cidade" subtitle="O que saiu no diário oficial da sua cidade no último ano." />
      <div className="flex flex-wrap gap-2" role="group" aria-label="Assunto">
        {(Object.keys(RADAR_TOPICS) as RadarTopic[]).map((t) => (
          <button key={t} type="button" aria-pressed={t === topic} onClick={() => setTopic(t)} className={(t === topic ? btnCls : btnGhostCls) + " !py-2 !px-4"}>{RADAR_TOPICS[t].label}</button>
        ))}
      </div>
      <ErrorNote message={error} />
      {!error && !data && <Empty>Procurando…</Empty>}
      {data && !data.city && (
        <Card>
          <p className="font-bold">Falta saber sua cidade.</p>
          <p className="text-sm text-gray-500 mt-1">No Pacote MEI, em “Dados do MEI”, toque em “Buscar dados pelo CNPJ” e salve.</p>
          <Link href="/mei" className={btnCls + " inline-block mt-3"}>Ir para os dados</Link>
        </Card>
      )}
      {data?.city && (
        <>
          <p className="text-sm font-bold">{data.city}</p>
          {(data.items ?? []).length === 0 && (
            <Card><p className="text-sm">Não achamos nada sobre esse assunto. Pode ser que o diário da sua cidade ainda não esteja na base: isso não quer dizer que não houve mudança.</p></Card>
          )}
          {(data.items ?? []).map((g) => (
            <Card key={g.url}>
              <p className="font-extrabold">{formatDateBR(g.date)}{g.edition ? ` · edição ${g.edition}` : ""}{g.extra ? " (extra)" : ""}</p>
              {g.excerpts.map((x, i) => <p key={i} className="text-sm text-gray-600 dark:text-gray-300 mt-2 break-words">…{x}…</p>)}
              <a href={g.url} target="_blank" rel="noopener noreferrer" className="inline-block mt-3 text-sm font-bold underline underline-offset-2">Ver o diário completo</a>
            </Card>
          ))}
        </>
      )}
      <p className="text-xs text-gray-400">Fonte: Querido Diário (Open Knowledge Brasil). É uma busca por palavras: confira o texto completo e fale com o contador antes de agir.</p>
    </div>
  );
}
