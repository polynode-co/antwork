import { createHash, randomBytes } from 'crypto';
import { isBillingOff } from './billing-off';

/**
 * AppSumo codes (#2878), the parts that need no database: what a code looks
 * like, how a typed one is read, the hash it is stored under, and the switch.
 *
 * A code is `AW-` and 16 characters of Crockford's base32 (no I, L, O or U),
 * in groups of four: 80 random bits, so a code cannot be guessed and two
 * never collide in practice. Only its SHA-256 is stored
 * (`appsumo_codes/<id>`): a copy of the database holds nothing anyone could
 * redeem. The codes themselves exist only in the file the admin script
 * writes (`scripts/appsumo-codes.mjs`), which goes to AppSumo.
 */

/** Firestore collection of codes, keyed by `appsumoCodeId`. */
export const APPSUMO_CODES = 'appsumo_codes';

/** Most codes one request makes. */
export const MAX_CODES_PER_REQUEST = 10_000;

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const PREFIX = 'AW';
const BODY_LENGTH = 16;

/** A new code, from 80 random bits (a byte's low 5 bits each: 256 is a multiple of 32, so no bias). */
export function generateAppsumoCode(): string {
  const bytes = randomBytes(BODY_LENGTH);
  const body = Array.from(bytes, (b) => ALPHABET[b & 31]).join('');
  return `${PREFIX}-${body.match(/.{4}/g)!.join('-')}`;
}

/**
 * A code as it was typed or pasted, in its one written form
 * (`AW-XXXX-XXXX-XXXX-XXXX`), or null when it cannot be one. Case, spaces and
 * dashes do not matter, nor does the `AW` prefix; O reads as zero and I or L
 * as one, the characters people mistake them for.
 */
export function normalizeAppsumoCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  let chars = raw
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1');
  if (chars.length === PREFIX.length + BODY_LENGTH && chars.startsWith(PREFIX)) chars = chars.slice(PREFIX.length);
  if (chars.length !== BODY_LENGTH) return null;
  for (const c of chars) if (!ALPHABET.includes(c)) return null;
  return `${PREFIX}-${chars.match(/.{4}/g)!.join('-')}`;
}

/**
 * The id a code is stored under: the SHA-256 of its written form, so it is
 * the same however the code was typed. A plain hash is enough: with 80
 * random bits, there is nothing to try a dictionary against. `null` for
 * anything that cannot be a code.
 */
export function appsumoCodeId(raw: unknown): string | null {
  const code = normalizeAppsumoCode(raw);
  return code ? createHash('sha256').update(code).digest('hex') : null;
}

type Env = Record<string, string | undefined>;

/**
 * Whether codes can be redeemed here: `APPSUMO_REDEMPTION=on|off` when set,
 * else on in dev (`NEXT_PUBLIC_ENV=dev|stg`, or `next dev`) and off anywhere
 * else, prd and self-hosted copies included. Off whenever billing is off, as
 * there is no plan to raise. Read at request time: switching it on in prd for
 * the launch is an environment change, not a deploy.
 *
 * Making codes and applying refunds do not ask: codes are made and handed to
 * AppSumo before the launch, and a refund must apply whatever the switch says.
 */
export function appsumoRedemptionEnabled(env: Env = process.env): boolean {
  if (isBillingOff(env)) return false;
  const set = (env.APPSUMO_REDEMPTION ?? '').trim().toLowerCase();
  if (/^(on|1|true|yes)$/.test(set)) return true;
  if (/^(off|0|false|no)$/.test(set)) return false;
  return env.NEXT_PUBLIC_ENV === 'dev' || env.NEXT_PUBLIC_ENV === 'stg' || env.NODE_ENV === 'development';
}
