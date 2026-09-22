import crypto from 'crypto';
import { getAdminDb, admin } from '@/lib/firebase-admin';
import {
  API_KEYS_COLLECTION,
  type ApiKeyEnvironment,
  type ApiKeyRecord,
  type ApiKeyScope,
} from './types';

/**
 * Issue, list and revoke API keys.
 *
 * The plaintext key exists for exactly one function call and is never stored:
 * only `sha256(secret)` reaches Firestore, so a database dump does not hand
 * anyone a working credential. That is the whole reason the secret half is
 * shown once and cannot be recovered.
 */

/** 8 bytes of hex. Doubles as the Firestore document ID. */
function newKeyId(): string {
  return crypto.randomBytes(8).toString('hex');
}

/** 32 bytes, base64url, 43 characters. */
function newSecret(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export function hashApiKeySecret(secret: string): string {
  return crypto.createHash('sha256').update(secret).digest('hex');
}

export interface MintApiKeyInput {
  ownerId: string;
  name: string;
  scopes: ApiKeyScope[];
  environment?: ApiKeyEnvironment;
}

export interface MintedApiKey {
  keyId: string;
  /**
   * The full `ak_…` token. Returned once, never readable again, because only
   * its hash was stored.
   */
  token: string;
  record: ApiKeyRecord;
}

export async function mintApiKey(input: MintApiKeyInput): Promise<MintedApiKey> {
  const environment: ApiKeyEnvironment = input.environment ?? 'live';
  const adminDb = getAdminDb();

  // `.create()` rather than `.set()`: a colliding ID must fail loudly rather
  // than silently overwrite somebody else's live credential. At 64 bits a
  // collision is not expected, which is exactly why a silent overwrite would
  // never be noticed.
  for (let attempt = 0; attempt < 3; attempt++) {
    const keyId = newKeyId();
    const secret = newSecret();
    const createdAt = new Date();

    const doc = {
      ownerId: input.ownerId,
      name: input.name,
      hash: hashApiKeySecret(secret),
      scopes: input.scopes,
      environment,
      createdAt: admin.firestore.Timestamp.fromDate(createdAt),
    };

    try {
      await adminDb.collection(API_KEYS_COLLECTION).doc(keyId).create(doc);
    } catch (error) {
      const code = (error as { code?: number | string })?.code;
      // ALREADY_EXISTS. Retry with a fresh ID; anything else is a real failure.
      if (code === 6 || code === 'already-exists') continue;
      throw error;
    }

    return {
      keyId,
      token: `ak_${environment}_${keyId}_${secret}`,
      record: {
        keyId,
        ownerId: input.ownerId,
        name: input.name,
        hash: doc.hash,
        scopes: input.scopes,
        environment,
        createdAt,
      },
    };
  }

  throw new Error('Could not allocate an API key ID');
}

function toRecord(id: string, data: Record<string, unknown>): ApiKeyRecord {
  const toDate = (v: unknown): Date | undefined =>
    v && typeof v === 'object' && 'toDate' in v ? (v as { toDate: () => Date }).toDate() : undefined;

  return {
    keyId: id,
    ownerId: String(data.ownerId ?? ''),
    name: String(data.name ?? ''),
    hash: String(data.hash ?? ''),
    scopes: Array.isArray(data.scopes) ? (data.scopes as ApiKeyScope[]) : [],
    environment: (data.environment as ApiKeyEnvironment) ?? 'live',
    createdAt: toDate(data.createdAt) ?? new Date(0),
    lastUsedAt: toDate(data.lastUsedAt),
    revokedAt: toDate(data.revokedAt),
  };
}

/**
 * Every key this owner holds, revoked ones included.
 *
 * Sorted in memory rather than with `orderBy`, which would need a composite
 * index for a collection nobody will hold more than a handful of rows in.
 */
export async function listApiKeys(ownerId: string): Promise<ApiKeyRecord[]> {
  const snap = await getAdminDb()
    .collection(API_KEYS_COLLECTION)
    .where('ownerId', '==', ownerId)
    .get();

  return snap.docs
    .map(d => toRecord(d.id, d.data() as Record<string, unknown>))
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
}

/**
 * Revoke a key, scoped to its owner.
 *
 * Soft, not a delete: the row is what answers "which key was that?" after the
 * fact, and a hard delete would make a leaked-key incident unauditable.
 * Returns false when the key does not exist or belongs to someone else — the
 * caller cannot tell those apart, which is the point.
 */
export async function revokeApiKey(ownerId: string, keyId: string): Promise<boolean> {
  const ref = getAdminDb().collection(API_KEYS_COLLECTION).doc(keyId);
  const snap = await ref.get();
  if (!snap.exists) return false;

  const data = snap.data() as Record<string, unknown>;
  if (data.ownerId !== ownerId) return false;
  if (data.revokedAt) return true;

  await ref.update({ revokedAt: admin.firestore.Timestamp.now() });
  return true;
}
