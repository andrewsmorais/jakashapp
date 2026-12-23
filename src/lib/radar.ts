// Radar da cidade: busca nos diários oficiais municipais pela API pública do Querido Diário (Open Knowledge Brasil).
// Gratuita, sem chave; pede no máximo 60 pedidos por minuto. Não cobre todas as cidades.

export const RADAR_TOPICS = {
  mei: { label: "MEI", query: '"microempreendedor individual"' },
  nota: { label: "Nota e ISS", query: '"nota fiscal de serviços" | "imposto sobre serviços"' },
  alvara: { label: "Alvará", query: '"alvará de funcionamento" | "licença de funcionamento"' },
  taxas: { label: "Taxas", query: '"taxa de fiscalização" | "taxa de licença"' },
} as const;
export type RadarTopic = keyof typeof RADAR_TOPICS;
export const isTopic = (s: string | null): s is RadarTopic => Boolean(s) && Object.prototype.hasOwnProperty.call(RADAR_TOPICS, s as string);

export type RadarItem = { date: string; url: string; edition: string | null; extra: boolean; excerpts: string[] };

const clean = (s: string) => s.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();

/** Aceita só o que a tela precisa; endereço que não for https é descartado. */
export function parseGazettes(json: unknown): RadarItem[] {
  const list = (json as { gazettes?: unknown })?.gazettes;
  if (!Array.isArray(list)) throw new Error("resposta inesperada");
  return (list as Record<string, unknown>[])
    .map((g) => ({
      date: String(g.date ?? "").slice(0, 10),
      url: String(g.url ?? ""),
      edition: g.edition ? String(g.edition) : null,
      extra: g.is_extra_edition === true,
      excerpts: (Array.isArray(g.excerpts) ? g.excerpts : []).map((x) => clean(String(x))).filter(Boolean),
    }))
    .filter((g) => /^\d{4}-\d{2}-\d{2}$/.test(g.date) && g.url.startsWith("https://"));
}

export function radarParams(territory: string, topic: RadarTopic, since: string): string {
  return new URLSearchParams({
    territory_ids: territory, querystring: RADAR_TOPICS[topic].query, published_since: since,
    sort_by: "descending_date", size: "10", number_of_excerpts: "2", excerpt_size: "350",
  }).toString();
}
