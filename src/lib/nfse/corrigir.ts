import { DOMParser } from '@xmldom/xmldom';
import { normalizeCep, onlyDigits } from '@/lib/meiNota';
import { cityName, ibgeCode } from '@/lib/ibge';
import { DpsError, type Ambiente, type DpsInput } from '@/lib/nfse/dps';
import { cleanText } from '@/lib/nfse/xml';

// Substituição de NFS-e: a nota nova é montada a partir da DPS antiga, trocando só o que a regra deixa.
// Regra E0061 (perguntas frequentes oficiais v1.3, 06/11/2026): no MEI a substituta não pode mudar quem é o tomador
// (se já identificado), a data de competência nem o valor do serviço. Por isso esses campos nem entram em Correcao.

/** O que a pessoa pode corrigir. Tudo texto, como sai do formulário. */
export type Correcao = {
  descricao: string; ctribNac: string; nbs: string; municipalCode: string; city: string;
  email: string; phone: string; cep: string; address: string; address_number: string; address_complement: string; neighborhood: string;
  tomadorCity: string;
};

export type DpsData = Omit<DpsInput, 'leiaute' | 'serie' | 'numero' | 'emitidaEm' | 'infoCompl' | 'subst'>;

type El = NonNullable<ReturnType<DOMParser['parseFromString']>['documentElement']>;
const first = (n: El | null, name: string): El | null => (n ? ((n.getElementsByTagName(name)[0] as El | undefined) ?? null) : null);
const val = (n: El | null, name: string) => (first(n, name)?.textContent ?? '').trim();

/** Lê a DPS que o próprio Jakash montou (não serve para XML de outro emissor). */
export function readDps(xml: string): DpsData {
  const inf = first(new DOMParser().parseFromString(xml, 'text/xml').documentElement as El | null, 'infDPS');
  const prest = first(inf, 'prest');
  const toma = first(inf, 'toma');
  const end = first(toma, 'end');
  const serv = first(inf, 'serv');
  const data: DpsData = {
    ambiente: val(inf, 'tpAmb') as Ambiente, cnpj: val(prest, 'CNPJ'), im: val(prest, 'IM') || null, cLocEmi: val(inf, 'cLocEmi'), competencia: val(inf, 'dCompet'),
    tomador: toma ? {
      doc: val(toma, 'CPF') || val(toma, 'CNPJ'), name: val(toma, 'xNome'), email: val(toma, 'email'), phone: val(toma, 'fone'),
      address: end ? { cMun: val(end, 'cMun'), cep: val(end, 'CEP'), street: val(end, 'xLgr'), number: val(end, 'nro'), complement: val(end, 'xCpl'), district: val(end, 'xBairro') } : null,
    } : null,
    cLocPrestacao: val(serv, 'cLocPrestacao'), cTribNac: val(serv, 'cTribNac'), cTribMun: val(serv, 'cTribMun') || null, cNBS: val(serv, 'cNBS') || null,
    descricao: val(serv, 'xDescServ'), vServ: Number(val(inf, 'vServ')), vDescIncond: Number(val(inf, 'vDescIncond') || 0),
  };
  if (!inf || !['1', '2'].includes(data.ambiente) || !data.cnpj || !data.competencia || !(data.vServ > 0)) throw new DpsError('Não consegui ler os dados da nota antiga.');
  return data;
}

const cityText = (code: string) => { const c = cityName(code); return c ? `${c.name}/${c.uf}` : ''; };

/** Valores atuais, para a tela já abrir preenchida. */
export function toCorrecao(d: DpsData): Correcao {
  const t = d.tomador;
  const a = t?.address;
  return {
    descricao: d.descricao, ctribNac: d.cTribNac, nbs: d.cNBS ?? '', municipalCode: d.cTribMun ?? '', city: cityText(d.cLocPrestacao),
    email: t?.email ?? '', phone: t?.phone ?? '', cep: a?.cep ?? '', address: a?.street ?? '', address_number: a?.number ?? '',
    address_complement: a?.complement ?? '', neighborhood: a?.district ?? '', tomadorCity: a ? cityText(a.cMun) : '',
  };
}

function cityCode(text: string, what: string): string {
  const m = text.trim().match(/^(.*?)\s*[/-]\s*([A-Za-z]{2})$/);
  const code = m ? ibgeCode(m[1], m[2].toUpperCase()) : null;
  if (!code) throw new DpsError(`Não achei ${what}. Escreva como "Cidade/UF".`);
  return code;
}

/** Junta a nota antiga com as correções. Valor, desconto, data, prestador, CPF/CNPJ e nome do tomador vêm sempre da antiga. */
export function applyCorrecao(old: DpsData, c: Correcao, im: string | null): DpsData {
  const next: DpsData = {
    ...old,
    im: cleanText(im, 15) || null,
    descricao: cleanText(c.descricao, 2000, true),
    cTribNac: onlyDigits(c.ctribNac), cNBS: onlyDigits(c.nbs) || null, cTribMun: onlyDigits(c.municipalCode) || null,
    cLocPrestacao: cityCode(c.city, 'a cidade onde o serviço foi prestado'),
  };
  if (old.tomador) {
    const parts = [c.cep, c.address, c.neighborhood, c.tomadorCity].map((x) => x.trim());
    let address = null;
    if (parts.some(Boolean)) {
      const cep = normalizeCep(c.cep);
      if (!cep || parts.some((x) => !x)) throw new DpsError('Para o endereço do cliente, preencha CEP, rua, bairro e cidade juntos (ou deixe todos em branco).');
      address = {
        cMun: cityCode(c.tomadorCity, 'a cidade do cliente'), cep, street: cleanText(c.address, 255), number: cleanText(c.address_number, 60) || 'S/N',
        complement: cleanText(c.address_complement, 156), district: cleanText(c.neighborhood, 60),
      };
    }
    const phone = onlyDigits(c.phone);
    if (c.phone.trim() && !/^\d{6,20}$/.test(phone)) throw new DpsError('Telefone do cliente inválido.');
    next.tomador = { ...old.tomador, email: cleanText(c.email, 80), phone, address };
  }
  if (JSON.stringify(next) === JSON.stringify(old)) throw new DpsError('Nada mudou em relação à nota antiga. Corrija algum campo antes de trocar.');
  return next;
}
