import type { SupabaseClient } from '@supabase/supabase-js';
import { buildFicha, cleanDocument, normalizeCep, onlyDigits, serviceCodes, type FichaInput, type FichaIssue, type PrestadorInput } from '@/lib/meiNota';
import { sameCompany } from '@/lib/certA1';
import { loadForSigning } from '@/lib/certStore';
import { ibgeCode } from '@/lib/ibge';
import { applyCorrecao, readDps, toCorrecao, type Correcao } from '@/lib/nfse/corrigir';
import { buildCancel, buildDps, DPS_SERIE, DpsError, type Ambiente, type DpsTomador, type MotivoSubst } from '@/lib/nfse/dps';
import { signXml } from '@/lib/nfse/sign';
import { chaveForDps, fetchNfse, nfseNumber, sendDps, sendEvent, SefinUnreachable, type SefinMessage, type Transport } from '@/lib/nfse/sefin';

// Emissão da NFS-e do MEI pelo app: ficha -> DPS -> assinatura -> Sefin Nacional -> registro em mei_nfse. SOMENTE servidor.

export type NfseRow = {
  id: string; ambiente: Ambiente; serie: string; n_dps: number; status: 'enviando' | 'autorizada' | 'rejeitada' | 'sem_resposta' | 'cancelada' | 'substituida';
  chave: string | null; n_nfse: string | null; valor: number; tomador_nome: string | null; competencia: string; erros: SefinMessage[] | null; created_at: string;
  /** Nota antiga que esta veio trocar. */
  substitui: string | null;
};
export const NFSE_COLUMNS = 'id,ambiente,serie,n_dps,status,chave,n_nfse,valor,tomador_nome,competencia,erros,created_at,substitui';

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
async function reserve(admin: SupabaseClient, userId: string, amb: Ambiente, base: Omit<NfseRow, 'id' | 'n_dps' | 'status' | 'chave' | 'n_nfse' | 'erros' | 'created_at' | 'ambiente' | 'serie' | 'substitui'> & { substitui?: string; tomador_doc: string | null; descricao: string }, idFor: (n: number) => string) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const { data: last, error } = await admin.from('mei_nfse').select('n_dps').eq('user_id', userId).eq('ambiente', amb).eq('serie', DPS_SERIE)
      .order('n_dps', { ascending: false }).limit(1).maybeSingle();
    if (error) throw new Error(`mei_nfse: ${error.message}`);
    const n = Number(last?.n_dps ?? 0) + 1;
    const { data, error: insErr } = await admin.from('mei_nfse').insert({
      user_id: userId, ambiente: amb, serie: DPS_SERIE, n_dps: n, id_dps: idFor(n), status: 'enviando', ...base,
    }).select(NFSE_COLUMNS).single();
    if (!insErr) return data as NfseRow;
    // índice mei_nfse_substitui_viva: já existe uma troca em andamento para a mesma nota
    if (insErr.code === '23505' && insErr.message.includes('substitui')) throw new DpsError('Já existe uma troca em andamento para esta nota.');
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

  return transmit(admin, row, dps(row.n_dps).xml, cert, opts.transport);
}

/** A Sefin já cancelou a nota antiga ao autorizar a nova: aqui só acertamos o nosso registro. */
async function settleReplaced(admin: SupabaseClient, row: { substitui?: string | null }) {
  if (row.substitui) await update(admin, row.substitui, { status: 'substituida' });
}

/** Assina, guarda e envia a DPS já numerada. */
async function transmit(admin: SupabaseClient, row: NfseRow, xml: string, cert: NonNullable<Awaited<ReturnType<typeof loadForSigning>>>, transport?: Transport): Promise<EmitOutcome> {
  const signed = signXml(xml, 'infDPS', cert.keyPem, cert.certPem);
  await update(admin, row.id, { xml_dps: signed });
  try {
    const r = await sendDps(row.ambiente, cert, signed, transport);
    if (r.kind === 'autorizada') {
      const done = await update(admin, row.id, { status: 'autorizada', chave: r.chave, n_nfse: nfseNumber(r.xml), xml_nfse: r.xml, erros: r.alerts.length ? r.alerts : null });
      await settleReplaced(admin, row);
      return { kind: 'enviada', row: done };
    }
    return { kind: 'enviada', row: await update(admin, row.id, { status: 'rejeitada', erros: r.errors }) };
  } catch (e) {
    if (!(e instanceof SefinUnreachable)) throw e;
    return { kind: 'enviada', row: await update(admin, row.id, { status: 'sem_resposta', erros: [{ code: '', text: 'A Sefin Nacional não respondeu. A nota pode ter sido gerada: toque em Conferir antes de emitir de novo.' }] }) };
  }
}

async function ownRow(admin: SupabaseClient, userId: string, id: string) {
  const { data, error } = await admin.from('mei_nfse').select('id,ambiente,status,chave,id_dps,substitui').eq('id', id).eq('user_id', userId).maybeSingle();
  if (error) throw new Error(`mei_nfse: ${error.message}`);
  return data as { id: string; ambiente: Ambiente; status: NfseRow['status']; chave: string | null; id_dps: string; substitui: string | null } | null;
}

/** Existe nota nova (ou envio em aberto) trocando esta? Devolve o aviso; se a nova já saiu, acerta o registro da antiga. */
async function replacementBlock(admin: SupabaseClient, userId: string, id: string): Promise<string | null> {
  const { data, error } = await admin.from('mei_nfse').select('status,substitui').eq('user_id', userId).eq('substitui', id);
  if (error) throw new Error(`mei_nfse: ${error.message}`);
  const rows = (data ?? []) as { status: NfseRow['status']; substitui: string }[];
  if (rows.some((r) => ['autorizada', 'cancelada', 'substituida'].includes(r.status))) {
    await settleReplaced(admin, { substitui: id });
    return 'Esta nota já foi trocada por outra. Atualize a lista.';
  }
  return rows.some((r) => ['enviando', 'sem_resposta'].includes(r.status)) ? 'A troca desta nota ainda está sem resposta. Toque em Conferir na nota nova antes de continuar.' : null;
}

async function originalForFix(admin: SupabaseClient, userId: string, id: string) {
  const { data, error } = await admin.from('mei_nfse').select('id,status,chave,valor,tomador_nome,tomador_doc,xml_dps').eq('id', id).eq('user_id', userId).maybeSingle();
  if (error) throw new Error(`mei_nfse: ${error.message}`);
  const row = data as { id: string; status: NfseRow['status']; chave: string | null; valor: number; tomador_nome: string | null; tomador_doc: string | null; xml_dps: string | null } | null;
  return row && row.status === 'autorizada' && row.chave && row.xml_dps ? { ...row, chave: row.chave, xml_dps: row.xml_dps } : null;
}

const NOT_FIXABLE = 'Só dá para corrigir nota emitida pelo Jakash que ainda esteja valendo.';

/** Dados atuais da nota, para abrir a tela de correção preenchida. */
export async function correctionData(admin: SupabaseClient, userId: string, id: string): Promise<{ kind: 'erro'; message: string } | { kind: 'ok'; correcao: Correcao; temTomador: boolean }> {
  const old = await originalForFix(admin, userId, id);
  if (!old) return { kind: 'erro', message: NOT_FIXABLE };
  const d = readDps(old.xml_dps);
  return { kind: 'ok', correcao: toCorrecao(d), temTomador: d.tomador !== null };
}

/** Emite a nota corrigida no lugar da errada. Se a Sefin recusar, a antiga continua valendo. */
export async function replaceNfse(admin: SupabaseClient, userId: string, id: string, correcao: Correcao, motivo: MotivoSubst, texto: string, opts: { now?: Date; transport?: Transport } = {}): Promise<EmitOutcome> {
  const old = await originalForFix(admin, userId, id);
  if (!old) return { kind: 'erro', message: NOT_FIXABLE };
  const blocked = await replacementBlock(admin, userId, id);
  if (blocked) return { kind: 'erro', message: blocked };
  const { data: prof, error } = await admin.from('profiles').select('business_im').eq('id', userId).maybeSingle();
  if (error) throw new Error(`profiles: ${error.message}`);
  const cert = await loadForSigning(admin, userId);
  if (!cert) return { kind: 'erro', message: 'Guarde um certificado A1 válido antes de corrigir a nota.' };
  try {
    const before = readDps(old.xml_dps);
    if (!sameCompany(cert.cnpj, before.cnpj)) return { kind: 'erro', message: 'O CNPJ do certificado guardado é diferente do CNPJ da nota.' };
    const data = applyCorrecao(before, correcao, (prof as { business_im: string | null } | null)?.business_im ?? null);
    const now = opts.now ?? new Date();
    const dps = (numero: number) => buildDps({ ...data, serie: DPS_SERIE, numero, emitidaEm: now, subst: { chave: old.chave, motivo, texto } });
    dps(1); // confere tudo antes de gastar um número
    const row = await reserve(admin, userId, data.ambiente, {
      valor: Number(old.valor), tomador_nome: old.tomador_nome, tomador_doc: old.tomador_doc, descricao: data.descricao, competencia: data.competencia, substitui: old.id,
    }, (n) => dps(n).id);
    return await transmit(admin, row, dps(row.n_dps).xml, cert, opts.transport);
  } catch (e) {
    if (e instanceof DpsError) return { kind: 'erro', message: e.message };
    throw e;
  }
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
    const done = await update(admin, id, { status: 'autorizada', chave, xml_nfse: xml, n_nfse: xml ? nfseNumber(xml) : null, erros: null });
    await settleReplaced(admin, row);
    return { kind: 'ok', row: done };
  } catch (e) {
    if (e instanceof SefinUnreachable) return { kind: 'erro', message: 'A Sefin Nacional ainda não respondeu. Tente de novo em alguns minutos.' };
    throw e;
  }
}

export async function cancelNfse(admin: SupabaseClient, userId: string, id: string, motivo: '1' | '2' | '9', texto: string, opts: { now?: Date; transport?: Transport } = {}): Promise<{ kind: 'erro'; message: string } | { kind: 'ok'; row: NfseRow }> {
  const row = await ownRow(admin, userId, id);
  if (!row || row.status !== 'autorizada' || !row.chave) return { kind: 'erro', message: 'Só dá para cancelar nota autorizada.' };
  const blocked = await replacementBlock(admin, userId, id);
  if (blocked) return { kind: 'erro', message: blocked };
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
export async function nfsePdfSource(admin: SupabaseClient, userId: string, id: string, transport?: Transport): Promise<{ kind: 'erro'; message: string } | { kind: 'ok'; xml: string; marca: 'cancelada' | 'substituida' | null }> {
  const { data, error } = await admin.from('mei_nfse').select('ambiente,status,chave,xml_nfse').eq('id', id).eq('user_id', userId).maybeSingle();
  if (error) throw new Error(`mei_nfse: ${error.message}`);
  const row = data as { ambiente: Ambiente; status: NfseRow['status']; chave: string | null; xml_nfse: string | null } | null;
  if (!row || !row.chave || !['autorizada', 'cancelada', 'substituida'].includes(row.status)) return { kind: 'erro', message: 'Esta nota não tem PDF.' };
  let xml = row.xml_nfse;
  if (!xml) {
    const cert = await loadForSigning(admin, userId);
    xml = cert ? await fetchNfse(row.ambiente, cert, row.chave, transport).catch(() => null) : null;
    if (!xml) return { kind: 'erro', message: 'Ainda não consegui o arquivo da nota na Sefin. Tente de novo em alguns minutos.' };
    await update(admin, id, { xml_nfse: xml });
  }
  return { kind: 'ok', xml, marca: row.status === 'cancelada' || row.status === 'substituida' ? row.status : null };
}
