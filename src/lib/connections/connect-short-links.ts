import { randomInt } from 'crypto';
import { Timestamp } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';

/**
 * Short copies of the connect links, for the user to paste into a browser.
 *
 * A connect link is ~270 characters (workspace, user and the signed token).
 * In ChatGPT on a phone a tapped link sometimes does nothing, and copying a
 * link that long out of a chat bubble by hand fails (people sent report_issue
 * reports about it). `/api/c/<code>/<platform>` is the same
 * link in ~45 characters: one document per get_connection_urls answer holds
 * the query string, and the route forwards to `/connect/<platform>` with it.
 *
 * The code grants what the token in it grants, for as long: the route stops
 * forwarding once the token's `expiresAt` has passed. The document outlives
 * that by a day (Firestore TTL on `expireAt`) only so an expired code can
 * still send the user to sign in on the right workspace.
 */

export const CONNECT_SHORT_LINKS_COLLECTION = 'connect_short_links';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
/** 12 characters of a 57-letter alphabet: ~70 bits, for a 15-minute bearer. */
const CODE_LENGTH = 12;
export const SHORT_CODE = /^[A-Za-z0-9]{12}$/;

const KEEP_AFTER_EXPIRY_MS = 24 * 60 * 60 * 1000;

function newCode(): string {
  let code = '';
  for (let i = 0; i < CODE_LENGTH; i++) code += ALPHABET[randomInt(ALPHABET.length)];
  return code;
}

/** One write. Throws on a Firestore failure; the caller leaves the copies out. */
export async function mintConnectShortCode(args: {
  query: string;
  workspaceId: string;
  expiresAtMs: number;
}): Promise<string> {
  const code = newCode();
  await getAdminDb()
    .collection(CONNECT_SHORT_LINKS_COLLECTION)
    .doc(code)
    .set({
      query: args.query,
      workspaceId: args.workspaceId,
      expiresAt: Timestamp.fromMillis(args.expiresAtMs),
      expireAt: Timestamp.fromMillis(args.expiresAtMs + KEEP_AFTER_EXPIRY_MS),
    });
  return code;
}

export type ShortCodeLookup =
  | { ok: true; query: string }
  | { ok: false; reason: 'unknown' }
  | { ok: false; reason: 'expired'; workspaceId: string };

/** One read. */
export async function resolveConnectShortCode(code: string, nowMs = Date.now()): Promise<ShortCodeLookup> {
  if (!SHORT_CODE.test(code)) return { ok: false, reason: 'unknown' };
  const snap = await getAdminDb().collection(CONNECT_SHORT_LINKS_COLLECTION).doc(code).get();
  const data = snap.exists ? (snap.data() ?? {}) : null;
  if (!data || typeof data.query !== 'string') return { ok: false, reason: 'unknown' };
  const expires = (data.expiresAt as { toMillis?: () => number } | undefined)?.toMillis?.() ?? 0;
  if (expires <= nowMs) {
    return { ok: false, reason: 'expired', workspaceId: typeof data.workspaceId === 'string' ? data.workspaceId : '' };
  }
  return { ok: true, query: data.query };
}
