import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

// Cofre do certificado A1. SOMENTE servidor. Cifra em envelope: cada certificado tem a própria chave (AES-256-GCM),
// embrulhada pela chave-mestra CERT_MASTER_KEY (32 bytes em base64), que só existe nas variáveis da Vercel.
// O dono e o CNPJ entram como dado autenticado: um registro copiado para outra conta não abre.

export type Sealed = { key_id: string; wrapped_key: string; sealed: string };
export type VaultOwner = { userId: string; cnpj: string };

export class VaultError extends Error {}

const PREFIX = 'v1';
const b64 = (b: Buffer) => b.toString('base64');

function parseMasterKey(raw: string | undefined): Buffer | null {
  const v = (raw ?? '').trim();
  if (!/^[A-Za-z0-9+/]{43}=$/.test(v)) return null;
  const key = Buffer.from(v, 'base64');
  return key.length === 32 ? key : null;
}

/** Identifica a chave-mestra sem revelá-la. */
const keyId = (key: Buffer) => createHash('sha256').update('jakash-cert-key-id').update(key).digest('hex').slice(0, 16);

const currentKey = () => parseMasterKey(process.env.CERT_MASTER_KEY);
export const vaultReady = (): boolean => currentKey() !== null;

function encrypt(key: Buffer, plain: Buffer, aad: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key, iv);
  c.setAAD(Buffer.from(aad, 'utf8'));
  const data = Buffer.concat([c.update(plain), c.final()]);
  return [PREFIX, b64(iv), b64(c.getAuthTag()), b64(data)].join('.');
}

function decrypt(key: Buffer, text: string, aad: string): Buffer {
  const [v, iv, tag, data] = text.split('.');
  if (v !== PREFIX || !iv || !tag || !data) throw new VaultError('Registro do cofre em formato desconhecido.');
  const tagBytes = Buffer.from(tag, 'base64');
  if (tagBytes.length !== 16) throw new VaultError('Registro do cofre em formato desconhecido.');
  try {
    const d = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64'), { authTagLength: 16 });
    d.setAAD(Buffer.from(aad, 'utf8'));
    d.setAuthTag(tagBytes);
    return Buffer.concat([d.update(Buffer.from(data, 'base64')), d.final()]);
  } catch {
    throw new VaultError('O cofre não abriu: registro alterado ou de outra conta.');
  }
}

const aadFor = (o: VaultOwner, part: 'chave' | 'dados') => JSON.stringify([PREFIX, part, o.userId, o.cnpj]);

export function seal(plain: string, owner: VaultOwner): Sealed {
  const master = currentKey();
  if (!master) throw new VaultError('CERT_MASTER_KEY ausente ou inválida.');
  const dataKey = randomBytes(32);
  try {
    return { key_id: keyId(master), wrapped_key: encrypt(master, dataKey, aadFor(owner, 'chave')), sealed: encrypt(dataKey, Buffer.from(plain, 'utf8'), aadFor(owner, 'dados')) };
  } finally {
    dataKey.fill(0);
  }
}

/** Abre um registro. CERT_MASTER_KEY_PREVIOUS (opcional) mantém os antigos abrindo durante a troca da chave-mestra. */
export function open(s: Sealed, owner: VaultOwner): string {
  const master = [currentKey(), parseMasterKey(process.env.CERT_MASTER_KEY_PREVIOUS)].find((k) => k && keyId(k) === s.key_id);
  if (!master) throw new VaultError('A chave-mestra deste certificado não está configurada.');
  const dataKey = decrypt(master, s.wrapped_key, aadFor(owner, 'chave'));
  try {
    return decrypt(dataKey, s.sealed, aadFor(owner, 'dados')).toString('utf8');
  } finally {
    dataKey.fill(0);
  }
}
