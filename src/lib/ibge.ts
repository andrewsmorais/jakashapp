import MUNICIPIOS from '@/data/municipiosIbge.json';

// Código IBGE do município (7 dígitos), exigido pela nota fiscal de serviço.
// Tabela: Anexo A do Sistema Nacional NFS-e (TAB.MUN_IBGE), 5.570 municípios.

const TABLE = MUNICIPIOS as Record<string, Record<string, string>>;

/** "São João d'Aliança" e "SAO JOAO D ALIANCA" viram a mesma chave. */
export const normalizeCity = (s: string): string =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

const INDEX: Record<string, Map<string, string>> = Object.fromEntries(
  Object.entries(TABLE).map(([uf, cities]) => [uf, new Map(Object.entries(cities).map(([name, code]) => [normalizeCity(name), code]))]),
);

/** Código do município pelo nome e UF, ou null se não achar. */
export function ibgeCode(city: string | null | undefined, uf: string | null | undefined): string | null {
  const u = (uf ?? '').trim().toUpperCase();
  const c = normalizeCity(city ?? '');
  if (!c || !INDEX[u]) return null;
  return INDEX[u].get(c) ?? null;
}

/** Nome oficial do município pelo código, ou null. */
export function cityName(code: string): { name: string; uf: string } | null {
  for (const [uf, cities] of Object.entries(TABLE)) {
    for (const [name, c] of Object.entries(cities)) if (c === code) return { name, uf };
  }
  return null;
}
