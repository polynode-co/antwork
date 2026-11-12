import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from 'node:crypto';

/**
 * Encryption for secrets Antwork stores and must read back: Slack bot tokens
 * and webhook URLs, outbound webhook signing secrets, client-link tokens,
 * Autopilot trigger tokens and MCP event secrets. AES-256-GCM, one subkey per
 * `label` so each use is domain-separated.
 *
 * Two key sources, so the link-signing secret can rotate on its own (#2866):
 *
 * - **Data keys** (`DATA_ENCRYPTION_KEYS`): `id:base64key,id:base64key`, the
 *   first one current. A value sealed with one reads `dek:<id>:<ciphertext>`,
 *   so the key that opens it is named next to it and an older key keeps
 *   opening its values while it stays listed. Rotating a data key: put the new
 *   one first, keep the old one after it, deploy, run
 *   `scripts/ops/reseal-secrets.mjs`, then drop the old one.
 * - **Legacy** (no prefix): the key derived from `MCP_CONNECT_SECRET`, which
 *   every value used before data keys existed. Still opened, and still used to
 *   seal while no data key is configured, so deploying this changes nothing
 *   until `DATA_ENCRYPTION_KEYS` is set. The re-seal script moves legacy values
 *   onto the current data key; after that `MCP_CONNECT_SECRET` can rotate
 *   without touching stored data.
 *
 * Every open returns null for a value no listed key opens (tampered, or its
 * key was dropped): each caller answers that as "not connected" or "invalid".
 */

const PREFIX = 'dek:';
const ID = /^[a-z0-9]{1,16}$/;

export interface DataKey {
  id: string;
  key: Buffer;
}

/** The configured data keys, current first. Malformed entries are skipped. */
export function dataKeys(env: string | undefined = process.env.DATA_ENCRYPTION_KEYS): DataKey[] {
  if (!env) return [];
  const out: DataKey[] = [];
  for (const entry of env.split(',')) {
    const [id, b64] = entry.trim().split(':');
    if (!id || !b64 || !ID.test(id) || out.some((k) => k.id === id)) continue;
    const key = Buffer.from(b64, 'base64');
    if (key.length === 32) out.push({ id, key });
  }
  return out;
}

function subkey(key: Buffer, label: string): Buffer {
  return createHmac('sha256', key).update(`antwork-sealed:${label}`).digest();
}

function legacyKey(label: string): Buffer | null {
  const secret = process.env.MCP_CONNECT_SECRET;
  if (!secret) return null;
  return createHash('sha256').update(`${label}:${secret}`).digest();
}

function encrypt(key: Buffer, plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url');
}

function decrypt(key: Buffer, encoded: string): string | null {
  try {
    const raw = Buffer.from(encoded, 'base64url');
    if (raw.length < 29) return null;
    const decipher = createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12));
    decipher.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8');
  } catch {
    // error-reporting: log-only — a value no key opens; each caller answers it as not connected / invalid.
    return null;
  }
}

/** Seal under the current data key, or the legacy key while none is configured. Null when neither exists. */
export function sealLabelled(label: string, plain: string): string | null {
  const current = dataKeys()[0];
  if (current) return `${PREFIX}${current.id}:${encrypt(subkey(current.key, label), plain)}`;
  const legacy = legacyKey(label);
  return legacy ? encrypt(legacy, plain) : null;
}

/** Open a value sealed under any listed data key or the legacy key. */
export function openLabelled(label: string, sealed: unknown): string | null {
  if (typeof sealed !== 'string' || !sealed) return null;
  if (sealed.startsWith(PREFIX)) {
    const rest = sealed.slice(PREFIX.length);
    const colon = rest.indexOf(':');
    if (colon < 1) return null;
    const found = dataKeys().find((k) => k.id === rest.slice(0, colon));
    return found ? decrypt(subkey(found.key, label), rest.slice(colon + 1)) : null;
  }
  const legacy = legacyKey(label);
  return legacy ? decrypt(legacy, sealed) : null;
}

/** Which key a stored value names: a data key id, `legacy`, or null for a non-value. */
export function sealedKeyId(sealed: unknown): string | null {
  if (typeof sealed !== 'string' || !sealed) return null;
  if (!sealed.startsWith(PREFIX)) return 'legacy';
  const rest = sealed.slice(PREFIX.length);
  const colon = rest.indexOf(':');
  return colon > 0 ? rest.slice(0, colon) : null;
}

/** The id new values are sealed under: the first data key, or `legacy`. */
export function currentKeyId(): string | null {
  return dataKeys()[0]?.id ?? (process.env.MCP_CONNECT_SECRET ? 'legacy' : null);
}
