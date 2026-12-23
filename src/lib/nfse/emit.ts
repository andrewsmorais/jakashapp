import type { SupabaseClient } from '@supabase/supabase-js';
import { buildFicha, cleanDocument, normalizeCep, onlyDigits, serviceCodes, type FichaInput, type FichaIssue, type PrestadorInput } from '@/lib/meiNota';
import { sameCompany } from '@/lib/certA1';
import { loadForSigning } from '@/lib/certStore';
import { ibgeCode } from '@/lib/ibge';
import { buildCancel, buildDps, DPS_SERIE, DpsError, type Ambiente, type DpsTomador } from '@/lib/nfse/dps';
import { signXml } from '@/lib/nfse/sign';
import { chaveForDps, fetchNfse, nfseNumber, sendDps, sendEvent, SefinUnreachable, type SefinMessage, type Transport } from '@/lib/nfse/sefin';

// Emissão da NFS-e do MEI pelo app: ficha -> DPS -> assinatura -> Sefin Nacional -> registro em mei_nfse. SOMENTE servidor.

export type NfseRow = {
  id: string; ambiente: Ambiente; serie: string; n_dps: number; status: 'enviando' | 'autorizada' | 'rejeitada' | 'sem_resposta' | 'cancelada';
  chave: string | null; n_nfse: string | null; valor: number; tomador_nome: string | null; competencia: string; erros: SefinMessage[] | null; created_at: string;
};
export const NFSE_COLUMNS = 'id,ambiente,serie,n_dps,status,chave,n_nfse,valor,tomador_nome,competencia,erros,created_at';

export type EmitOutcome =
  | { kind: 'pendencias'; issues: FichaIssue[] }
  | { kind: 'erro'; message: string }
  | { kind: 'enviada'; row: NfseRow };

/** Ambiente da emissão: produção só com NFSE_AMBIENTE=1 escrito na Vercel. O resto é teste (produção restrita, sem valor fiscal). */
export const nfseAmbiente = (): Ambiente => (process.env.NFSE_AMBIENTE === '1' ? '1' : '2');


const PROFILE_COLUMNS = 'business_name,business_cnpj,business_municipio,business_uf,business_im,business_cep,business_address';

/** "Campinas/SP" ou "Campinas - SP" -> cidade e UF; sem UF, usa a do MEI. */
function splitCity(text: string, defaultUf: string | null): { city: string; uf: string } {
  const m = text.match(/^(.*?)\s*[/-]\s*([A-Za-z]{2})$/);
  return m ? { city: m[1], uf: m[2].toUpperCase() } : { city: text, uf: (defaultUf ?? '').toUpperCase() };
}

function tomadorFor(t: FichaInput['tomador']): DpsTomador | null {
  if (!t) return null;
  const cMun = ibgeCode(t.city, t.uf);
  const cep = normalizeCep(t.cep);
  // Endereço só vai completo (o leiaute exige município, CEP, logradouro e bairro juntos); incompleto fica de fora.
  const full = cMun && cep && t.address.trim() && t.neighborhood.trim();
  return {
    doc: cleanDocument(t.document), name: t.name, email: t.email, phone: t.phone,
    address: full ? { cMun: cMun!, cep: cep!, street: t.address, number: t.address_number, complement: t.address_complement, district: t.neighborhood } : null,
  };
}

/** Reserva o próximo número da DPS gravando a linha "enviando" (o banco não deixa repetir). */
async function reserve(admin: SupabaseClient, userId: string, amb: Ambiente, base: Omit<NfseRow, 'id' | 'n_dps' | 'status' | 'chave' | 'n_nfse' | 'erros' | 'created_at' | 'ambiente' | 'serie'> & { tomador_doc: string | null; descricao: string }, idFor: (n: number) => string) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const { data: last, error } = await admin.from('mei_nfse').select('n_dps').eq('user_id', userId).eq('ambiente', amb).eq('serie', DPS_SERIE)
      .order('n_dps', { ascending: false }).limit(1).maybeSingle();
    if (error) throw new Error(`mei_nfse: ${error.message}`);
    const n = Number(last?.n_dps ?? 0) + 1;
    const { data, error: insErr } = await admin.from('mei_nfse').insert({
      user_id: userId, ambiente: amb, serie: DPS_SERIE, n_dps: n, id_dps: idFor(n), status: 'enviando', ...base,
    }).select(NFSE_COLUMNS).single();
    if (!insErr) return data as NfseRow;
    if (insErr.code !== '23505') throw new Error(`mei_nfse: ${insErr.message}`);
  }
  throw new Error('mei_nfse: não consegui reservar o número da DPS');
}

async function update(admin: SupabaseClient, id: string, patch: Record<string, unknown>): Promise<NfseRow> {
  const { data, error } = await admin.from('mei_nfse').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', id).select(NFSE_COLUMNS).single();
  if (error) throw new Error(`mei_nfse: ${error.message}`);
  return data as NfseRow;
}

export async function emitNfse(admin: SupabaseClient, userId: string, input: Omit<FichaInput, 'prestador' | 'kind'>, opts: { now?: Date; transport?: Transport } = {}): Promise<EmitOutcome> {
  const amb = nfseAmbiente();
  const { data: prof, error } = await admin.from('profiles').select(PROFILE_COLUMNS).eq('id', userId).maybeSingle();
  if (error) throw new Error(`profiles: ${error.message}`);
  const prestador = (prof ?? {}) as PrestadorInput;
  const ficha = { ...input, kind: 'servico' as const, prestador };
  const built = buildFicha(ficha);
  const issues = built.issues.filter((x) => x.level === 'obrigatorio');
  if (issues.length) return { kind: 'pendencias', issues };

  const codes = serviceCodes(ficha);
  const cnpj = cleanDocument(prestador.business_cnpj);
  const cLocEmi = ibgeCode(prestador.business_municipio, prestador.business_uf);
  if (!cLocEmi) return { kind: 'erro', message: 'Não achei o código IBGE do município do seu MEI. Confira o nome do município e a UF em Dados do MEI.' };
  const where = splitCity(codes.city, prestador.business_uf);
  const cLocPrestacao = ibgeCode(where.city, where.uf);
  if (!cLocPrestacao) return { kind: 'erro', message: 'Não achei o município da prestação. Escreva só o nome (ou "Cidade/UF") nos ajustes do serviço.' };
  const cTribMun = onlyDigits(codes.municipalCode);
  if (codes.municipalCode && cTribMun.length !== 3) return { kind: 'erro', message: 'Na emissão pelo app, o código complementar do município precisa ter 3 números. Deixe em branco se não tiver.' };

  const cert = await loadForSigning(admin, userId);
  if (!cert) return { kind: 'erro', message: 'Guarde um certificado A1 válido em Pacote MEI > Certificado digital antes de emitir.' };
  if (!sameCompany(cert.cnpj, cnpj)) return { kind: 'erro', message: 'O CNPJ do certificado guardado é diferente do CNPJ do seu MEI.' };

  const now = opts.now ?? new Date();
  const tomador = tomadorFor(input.tomador);
  const vServ = built.subtotal;
  const dps = (numero: number) => buildDps({
    ambiente: amb, cnpj, im: prestador.business_im, cLocEmi, serie: DPS_SERIE, numero, competencia: input.date, emitidaEm: now, tomador,
    cLocPrestacao, cTribNac: onlyDigits(codes.ctribNac), cTribMun: cTribMun || null, cNBS: onlyDigits(codes.nbs) || null,
    descricao: codes.description, vServ, vDescIncond: built.discount,
  });
  try { dps(1); } catch (e) { if (e instanceof DpsError) return { kind: 'erro', message: e.message }; throw e; }

  const row = await reserve(admin, userId, amb, {
    valor: built.total, tomador_nome: tomador?.name.slice(0, 300) || null, tomador_doc: tomador?.doc || null,
    descricao: codes.description.slice(0, 2000), competencia: input.date,
  }, (n) => dps(n).id);

  const { xml } = dps(row.n_dps);
  const signed = signXml(xml, 'infDPS', cert.keyPem, cert.certPem);
  await update(admin, row.id, { xml_dps: signed });
  try {
    const r = await sendDps(amb, cert, signed, opts.transport);
    if (r.kind === 'autorizada') {
      return { kind: 'enviada', row: await update(admin, row.id, { status: 'autorizada', chave: r.chave, n_nfse: nfseNumber(r.xml), xml_nfse: r.xml, erros: r.alerts.length ? r.alerts : null }) };
    }
    return { kind: 'enviada', row: await update(admin, row.id, { status: 'rejeitada', erros: r.errors }) };
  } catch (e) {
    if (!(e instanceof SefinUnreachable)) throw e;
    return { kind: 'enviada', row: await update(admin, row.id, { status: 'sem_resposta', erros: [{ code: '', text: 'A Sefin Nacional não respondeu. A nota pode ter sido gerada: toque em Conferir antes de emitir de novo.' }] }) };
  }
}

async function ownRow(admin: SupabaseClient, userId: string, id: string) {
  const { data, error } = await admin.from('mei_nfse').select('id,ambiente,status,chave,id_dps').eq('id', id).eq('user_id', userId).maybeSingle();
  if (error) throw new Error(`mei_nfse: ${error.message}`);
  return data as { id: string; ambiente: Ambiente; status: NfseRow['status']; chave: string | null; id_dps: string } | null;
}

/** Para nota "sem_resposta": pergunta à Sefin se a DPS virou nota. */
export async function checkNfse(admin: SupabaseClient, userId: string, id: string, transport?: Transport): Promise<{ kind: 'erro'; message: string } | { kind: 'ok'; row: NfseRow }> {
  const row = await ownRow(admin, userId, id);
  if (!row || !['sem_resposta', 'enviando'].includes(row.status)) return { kind: 'erro', message: 'Esta nota não está esperando conferência.' };
  const cert = await loadForSigning(admin, userId);
  if (!cert) return { kind: 'erro', message: 'Guarde um certificado A1 válido antes de conferir.' };
  try {
    const chave = await chaveForDps(row.ambiente, cert, row.id_dps, transport);
    if (!chave) return { kind: 'ok', row: await update(admin, id, { status: 'rejeitada', erros: [{ code: '', text: 'A Sefin Nacional não gerou nota para este envio. Pode emitir de novo.' }] }) };
    const xml = await fetchNfse(row.ambiente, cert, chave, transport).catch(() => null);
    return { kind: 'ok', row: await update(admin, id, { status: 'autorizada', chave, xml_nfse: xml, n_nfse: xml ? nfseNumber(xml) : null, erros: null }) };
  } catch (e) {
    if (e instanceof SefinUnreachable) return { kind: 'erro', message: 'A Sefin Nacional ainda não respondeu. Tente de novo em alguns minutos.' };
    throw e;
  }
}

export async function cancelNfse(admin: SupabaseClient, userId: string, id: string, motivo: '1' | '2' | '9', texto: string, opts: { now?: Date; transport?: Transport } = {}): Promise<{ kind: 'erro'; message: string } | { kind: 'ok'; row: NfseRow }> {
  const row = await ownRow(admin, userId, id);
  if (!row || row.status !== 'autorizada' || !row.chave) return { kind: 'erro', message: 'Só dá para cancelar nota autorizada.' };
  const cert = await loadForSigning(admin, userId);
  if (!cert) return { kind: 'erro', message: 'Guarde um certificado A1 válido antes de cancelar.' };
  let built;
  try { built = buildCancel({ ambiente: row.ambiente, cnpj: cleanDocument(cert.cnpj), chave: row.chave, motivo, texto, at: opts.now ?? new Date() }); }
  catch (e) { if (e instanceof DpsError) return { kind: 'erro', message: e.message }; throw e; }
  const signed = signXml(built.xml, 'infPedReg', cert.keyPem, cert.certPem);
  try {
    const r = await sendEvent(row.ambiente, cert, row.chave, signed, opts.transport);
    if (r.kind === 'registrado') return { kind: 'ok', row: await update(admin, id, { status: 'cancelada', xml_cancel: r.xml }) };
    return { kind: 'erro', message: r.errors.map((x) => `${x.code} ${x.text}`.trim()).join(' · ') };
  } catch (e) {
    if (e instanceof SefinUnreachable) return { kind: 'erro', message: 'A Sefin Nacional não respondeu. Confira na lista em alguns minutos e tente de novo.' };
    throw e;
  }
}

/** XML para o PDF. Se a nota foi autorizada mas o XML não veio na hora, busca de novo na Sefin e guarda. */
export async function nfsePdfSource(admin: SupabaseClient, userId: string, id: string, transport?: Transport): Promise<{ kind: 'erro'; message: string } | { kind: 'ok'; xml: string; cancelada: boolean }> {
  const { data, error } = await admin.from('mei_nfse').select('ambiente,status,chave,xml_nfse').eq('id', id).eq('user_id', userId).maybeSingle();
  if (error) throw new Error(`mei_nfse: ${error.message}`);
  const row = data as { ambiente: Ambiente; status: NfseRow['status']; chave: string | null; xml_nfse: string | null } | null;
  if (!row || !row.chave || !['autorizada', 'cancelada'].includes(row.status)) return { kind: 'erro', message: 'Esta nota não tem PDF.' };
  let xml = row.xml_nfse;
  if (!xml) {
    const cert = await loadForSigning(admin, userId);
    xml = cert ? await fetchNfse(row.ambiente, cert, row.chave, transport).catch(() => null) : null;
    if (!xml) return { kind: 'erro', message: 'Ainda não consegui o arquivo da nota na Sefin. Tente de novo em alguns minutos.' };
    await update(admin, id, { xml_nfse: xml });
  }
  return { kind: 'ok', xml, cancelada: row.status === 'cancelada' };
}
