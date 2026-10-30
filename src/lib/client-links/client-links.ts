import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto';
import { Timestamp } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { hasFeature } from '@/lib/billing/agency-features';
import { canInWorkspace } from '@/lib/workspace-access';
import { roleIn } from '@/lib/workspace-roles';
import { normalizeEmail } from '@/lib/workspaces/invites';

/**
 * Client links (Agency): one private link per client, which lets them review
 * the workspace's posts held for approval and connect their own accounts, with
 * no Antwork login.
 *
 * A link is a document in `client_links` holding the sha256 of a random token,
 * like an invite (`lib/workspaces/invites.ts`): a lookup is by hash, so a
 * database read alone never finds a link by its URL. Unlike an invite, a link
 * is reused for 90 days and its admins copy it again from settings, and the
 * "waiting for your approval" email needs it too, so the token is also kept
 * encrypted (`tokenCipher`, AES-256-GCM under a key derived from
 * `MCP_CONNECT_SECRET`). Decrypting needs the server's secret, so a database
 * read still does not hand out a working link.
 *
 * Owners and admins manage links (`manage_client_links`), and only while the
 * owner's plan has `clientLinks`. A link whose owner drops off Agency stops
 * resolving at once, and comes back if they return before it expires.
 */

export const CLIENT_LINKS = 'client_links';
export const CLIENT_LINK_TTL_DAYS = 90;
/** Live links per workspace: one per client, with room for a few. */
export const MAX_CLIENT_LINKS = 25;
export const CLIENT_NAME_MAX = 80;

export const CLIENT_LINK_SCOPES = ['review', 'connect', 'report'] as const;
export type ClientLinkScope = (typeof CLIENT_LINK_SCOPES)[number];
/** What a link can do when its creator does not say: review posts and connect accounts. */
export const DEFAULT_SCOPES: ClientLinkScope[] = ['review', 'connect'];

export interface ClientLinkRecord {
  workspaceId: string;
  clientName: string;
  clientEmail?: string | null;
  tokenHash: string;
  tokenCipher: string;
  scopes: ClientLinkScope[];
  createdBy: string;
  createdAt: Timestamp;
  expiresAt: Timestamp;
  locale: 'en' | 'es';
  revokedAt?: Timestamp | null;
  lastOpenedAt?: Timestamp | null;
  /** Last "posts waiting for your approval" email (`notify.ts`). */
  lastNotifiedAt?: Timestamp | null;
  /** `YYYY-MM` of the last monthly report emailed (`report-email.ts`), claimed before the send. */
  lastReportSentMonth?: string | null;
}

export function hashClientLinkToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function cipherKey(): Buffer | null {
  const secret = process.env.MCP_CONNECT_SECRET;
  if (!secret) return null;
  // Domain-separated from the OAuth state and connect tokens that share the secret.
  return createHash('sha256').update(`client-link-token:${secret}`).digest();
}

/** Null when no secret is configured, so creation fails closed. */
export function sealClientLinkToken(token: string): string | null {
  const key = cipherKey();
  if (!key) return null;
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url');
}

/** The token a sealed value holds, or null for anything we did not seal with this secret. */
export function openClientLinkToken(sealed: unknown): string | null {
  const key = cipherKey();
  if (!key || typeof sealed !== 'string' || !sealed) return null;
  try {
    const raw = Buffer.from(sealed, 'base64url');
    if (raw.length < 29) return null;
    const decipher = createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12));
    decipher.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8');
  } catch {
    // error-reporting: log-only — a value that will not open is a link that
    // cannot be copied; the caller answers that, nothing here to fix.
    return null;
  }
}

/** The public URL of a link, in the language it was made in. */
export function clientLinkUrl(token: string, locale: 'en' | 'es' = 'en'): string {
  const base = process.env.APP_URL ?? 'https://antwork.io';
  return `${base}${locale === 'es' ? '/es' : ''}/client/${token}`;
}

export function isClientLinkScope(value: unknown): value is ClientLinkScope {
  return typeof value === 'string' && (CLIENT_LINK_SCOPES as readonly string[]).includes(value);
}

/** A link that has not been revoked and has not run out. */
export function isLiveLink(link: Pick<ClientLinkRecord, 'revokedAt' | 'expiresAt'>, now = Date.now()): boolean {
  return !link.revokedAt && link.expiresAt.toMillis() > now;
}

type ManageRefusal = 'not_found' | 'forbidden' | 'client_links_require_agency';

/**
 * Whether `actorId` may manage this workspace's links: a member whose role
 * allows it, while the owner's plan has client links. The workspace is
 * returned for its name and owner.
 */
async function manageable(
  workspaceId: string,
  actorId: string
): Promise<{ ok: true; ownerId: string; data: Record<string, unknown> } | { ok: false; code: ManageRefusal }> {
  const snap = await getAdminDb().collection('workspaces').doc(workspaceId).get();
  const data = snap.data();
  if (!snap.exists || !data || !roleIn(data, actorId)) return { ok: false, code: 'not_found' };
  if (!(await canInWorkspace(actorId, workspaceId, 'manage_client_links'))) return { ok: false, code: 'forbidden' };
  const ownerId = String(data.ownerId ?? '');
  if (!(await hasFeature(ownerId, 'clientLinks'))) return { ok: false, code: 'client_links_require_agency' };
  return { ok: true, ownerId, data };
}

export interface ClientLinkView {
  id: string;
  clientName: string;
  clientEmail: string | null;
  scopes: ClientLinkScope[];
  createdAt: string;
  expiresAt: string;
  lastOpenedAt: string | null;
  expired: boolean;
}

function view(id: string, link: ClientLinkRecord, now = Date.now()): ClientLinkView {
  return {
    id,
    clientName: link.clientName,
    clientEmail: link.clientEmail ?? null,
    scopes: link.scopes,
    createdAt: link.createdAt.toDate().toISOString(),
    expiresAt: link.expiresAt.toDate().toISOString(),
    lastOpenedAt: link.lastOpenedAt ? link.lastOpenedAt.toDate().toISOString() : null,
    expired: link.expiresAt.toMillis() <= now,
  };
}

export type CreateClientLinkResult =
  | { ok: true; link: ClientLinkView; url: string }
  | {
      ok: false;
      code: ManageRefusal | 'invalid_name' | 'invalid_email' | 'invalid_scopes' | 'too_many' | 'unconfigured';
    };

/** Make a link for one client. The URL is returned for the creator to copy or send. */
export async function createClientLink(input: {
  workspaceId: string;
  actorId: string;
  clientName: unknown;
  clientEmail?: unknown;
  scopes?: unknown;
  locale?: 'en' | 'es';
}): Promise<CreateClientLinkResult> {
  const clientName = typeof input.clientName === 'string' ? input.clientName.trim() : '';
  if (!clientName || clientName.length > CLIENT_NAME_MAX) return { ok: false, code: 'invalid_name' };
  const hasEmail = typeof input.clientEmail === 'string' && input.clientEmail.trim() !== '';
  const clientEmail = hasEmail ? normalizeEmail(input.clientEmail) : null;
  if (hasEmail && !clientEmail) return { ok: false, code: 'invalid_email' };
  let scopes = DEFAULT_SCOPES;
  if (input.scopes !== undefined && input.scopes !== null) {
    if (!Array.isArray(input.scopes) || input.scopes.length === 0 || !input.scopes.every(isClientLinkScope)) {
      return { ok: false, code: 'invalid_scopes' };
    }
    scopes = CLIENT_LINK_SCOPES.filter((s) => (input.scopes as string[]).includes(s));
  }

  const access = await manageable(input.workspaceId, input.actorId);
  if (!access.ok) return access;

  const db = getAdminDb();
  const now = Date.now();
  const existing = await db.collection(CLIENT_LINKS).where('workspaceId', '==', input.workspaceId).get();
  const live = existing.docs.filter((d) => isLiveLink(d.data() as ClientLinkRecord, now));
  if (live.length >= MAX_CLIENT_LINKS) return { ok: false, code: 'too_many' };

  const token = randomBytes(32).toString('base64url');
  const tokenCipher = sealClientLinkToken(token);
  if (!tokenCipher) return { ok: false, code: 'unconfigured' };
  const locale = input.locale === 'es' ? 'es' : 'en';
  const record: ClientLinkRecord = {
    workspaceId: input.workspaceId,
    clientName,
    clientEmail,
    tokenHash: hashClientLinkToken(token),
    tokenCipher,
    scopes,
    createdBy: input.actorId,
    createdAt: Timestamp.fromMillis(now),
    expiresAt: Timestamp.fromMillis(now + CLIENT_LINK_TTL_DAYS * 86_400_000),
    locale,
    revokedAt: null,
    lastOpenedAt: null,
    lastNotifiedAt: null,
  };
  const ref = await db.collection(CLIENT_LINKS).add(record);
  return { ok: true, link: view(ref.id, record, now), url: clientLinkUrl(token, locale) };
}

/** The workspace's links that have not been revoked, newest first. Expired ones stay listed, marked. */
export async function listClientLinks(
  workspaceId: string,
  actorId: string
): Promise<{ ok: true; links: ClientLinkView[] } | { ok: false; code: ManageRefusal }> {
  const access = await manageable(workspaceId, actorId);
  if (!access.ok) return access;
  const snap = await getAdminDb().collection(CLIENT_LINKS).where('workspaceId', '==', workspaceId).get();
  const now = Date.now();
  const links = snap.docs
    .map((d) => ({ id: d.id, link: d.data() as ClientLinkRecord }))
    .filter(({ link }) => !link.revokedAt)
    .sort((a, b) => b.link.createdAt.toMillis() - a.link.createdAt.toMillis())
    .map(({ id, link }) => view(id, link, now));
  return { ok: true, links };
}

/** One of this workspace's links, by id, for an admin acting on it. */
async function readManagedLink(workspaceId: string, actorId: string, linkId: string) {
  const access = await manageable(workspaceId, actorId);
  if (!access.ok) return access;
  const ref = getAdminDb().collection(CLIENT_LINKS).doc(linkId);
  const link = (await ref.get()).data() as ClientLinkRecord | undefined;
  if (!link || link.workspaceId !== workspaceId || link.revokedAt) return { ok: false as const, code: 'not_found' as const };
  return { ok: true as const, ref, link };
}

/** Revoke a link: it stops working at once and leaves the list. */
export async function revokeClientLink(
  workspaceId: string,
  actorId: string,
  linkId: string
): Promise<{ ok: true } | { ok: false; code: ManageRefusal }> {
  const found = await readManagedLink(workspaceId, actorId, linkId);
  if (!found.ok) return found;
  await found.ref.update({ revokedAt: Timestamp.now(), revokedBy: actorId });
  return { ok: true };
}

/** The link's URL again, for "Copy link". The link itself is unchanged. */
export async function clientLinkUrlFor(
  workspaceId: string,
  actorId: string,
  linkId: string
): Promise<{ ok: true; url: string } | { ok: false; code: ManageRefusal | 'expired' | 'unconfigured' }> {
  const found = await readManagedLink(workspaceId, actorId, linkId);
  if (!found.ok) return found;
  if (!isLiveLink(found.link)) return { ok: false, code: 'expired' };
  const token = openClientLinkToken(found.link.tokenCipher);
  if (!token) return { ok: false, code: 'unconfigured' };
  return { ok: true, url: clientLinkUrl(token, found.link.locale) };
}

export interface ResolvedClientLink {
  id: string;
  workspaceId: string;
  ownerId: string;
  clientName: string;
  clientEmail: string | null;
  scopes: ClientLinkScope[];
  createdBy: string;
  expiresAt: Date;
  locale: 'en' | 'es';
  lastOpenedAt: Date | null;
}

/**
 * The link a token opens, or null: an unknown token, a revoked or expired
 * link, a workspace that is gone, an owner no longer on a plan with client
 * links, or (with `scope`) a link that cannot do that. Every refusal looks
 * the same to the caller, so the page can only answer 404.
 */
export async function resolveClientLinkToken(
  token: unknown,
  scope?: ClientLinkScope
): Promise<ResolvedClientLink | null> {
  if (typeof token !== 'string' || token.length < 20 || token.length > 100) return null;
  const db = getAdminDb();
  const found = await db.collection(CLIENT_LINKS).where('tokenHash', '==', hashClientLinkToken(token)).limit(1).get();
  if (found.empty) return null;
  const doc = found.docs[0];
  const link = doc.data() as ClientLinkRecord;
  if (!isLiveLink(link)) return null;
  if (scope && !link.scopes?.includes(scope)) return null;

  const workspace = (await db.collection('workspaces').doc(link.workspaceId).get()).data();
  if (!workspace || workspace.isActive === false || workspace.deletedAt) return null;
  const ownerId = typeof workspace.ownerId === 'string' ? workspace.ownerId : '';
  if (!(await hasFeature(ownerId, 'clientLinks'))) return null;

  return {
    id: doc.id,
    workspaceId: link.workspaceId,
    ownerId,
    clientName: link.clientName,
    clientEmail: link.clientEmail ?? null,
    scopes: link.scopes,
    createdBy: link.createdBy,
    expiresAt: link.expiresAt.toDate(),
    locale: link.locale === 'es' ? 'es' : 'en',
    lastOpenedAt: link.lastOpenedAt ? link.lastOpenedAt.toDate() : null,
  };
}

/** A page view counts as an open once per this window, so a reload is not a write. */
export const OPEN_WINDOW_MS = 10 * 60_000;

/**
 * Stamp `lastOpenedAt` when the last open is older than {@link OPEN_WINDOW_MS}.
 * True when it wrote, which is when the caller records the open.
 */
export async function recordClientLinkOpen(link: ResolvedClientLink, now = Date.now()): Promise<boolean> {
  if (link.lastOpenedAt && now - link.lastOpenedAt.getTime() < OPEN_WINDOW_MS) return false;
  await getAdminDb().collection(CLIENT_LINKS).doc(link.id).update({ lastOpenedAt: Timestamp.fromMillis(now) });
  return true;
}
