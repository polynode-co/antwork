import type { User } from 'firebase/auth'
import type { SocialAccount } from '@/types/database'
import { apiResponseError } from '@/lib/client-failure'

/**
 * The browser's only reads of connected accounts, without credentials:
 * GET /api/workspace/[id]/social-accounts and GET /api/socials/owned.
 *
 * Shared by every component that asks. A page load used to send each request
 * four to six times (the composer picker, the sidebar counts, the billing
 * line, the connections tab each asked on their own), and every one costs two
 * Firestore queries. Now one request is in flight per key, and its answer is
 * reused for `REUSE_MS`. A caller that just changed something (a connect, a
 * disconnect, a refresh button) passes `{ fresh: true }`, and the new answer
 * reaches everyone subscribed through `onAccountsChanged`.
 */
const REUSE_MS = 10_000

type Entry<T> = { at: number; promise: Promise<T> }

// On `globalThis`, not module scope. Next.js can put a copy of this module in
// several client chunks, and module-scoped state is then one cache per copy:
// prd showed four simultaneous identical requests after the first version of
// this shipped (#2100), from components in different chunks. Same hazard as
// `instanceof` across chunks.
const STORE_KEY = '__antworkAccountReads'
type Store = { entries: Map<string, Entry<unknown>>; listeners: Set<() => void> }
const store: Store = ((globalThis as Record<string, unknown>)[STORE_KEY] ??= {
  entries: new Map(),
  listeners: new Set(),
}) as Store
const { entries, listeners } = store

function shared<T>(key: string, fresh: boolean, load: () => Promise<T>): Promise<T> {
  const hit = entries.get(key) as Entry<T> | undefined
  if (hit && !fresh && Date.now() - hit.at < REUSE_MS) return hit.promise
  const promise = load()
  entries.set(key, { at: Date.now(), promise })
  // A failure is not reused: the next caller asks again.
  promise.catch(() => {
    // error-reporting: log-only — the caller that awaited it reports; this only drops the cache entry
    if (entries.get(key)?.promise === promise) entries.delete(key)
  })
  if (fresh) {
    void promise.then(
      () => listeners.forEach((fn) => fn()),
      () => {
        // error-reporting: log-only — a failed read changed nothing, so nobody is told
      }
    )
  }
  return promise
}

/**
 * Called after a `{ fresh: true }` read lands, so components showing the same
 * accounts re-read (from the shared answer, not the network). Returns the
 * unsubscribe.
 */
export function onAccountsChanged(fn: () => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

/** Dates arrive as ISO strings; every caller handled `Date`s from Firestore's `toDate()`. */
function toAccount(raw: Record<string, unknown>): SocialAccount {
  const date = (v: unknown) => (typeof v === 'string' ? new Date(v) : undefined)
  return {
    ...raw,
    connectedAt: date(raw.connectedAt),
    lastSyncAt: date(raw.lastSyncAt),
    expiresAt: date(raw.expiresAt),
  } as SocialAccount
}

async function getJson<T>(user: User, path: string): Promise<T> {
  const res = await fetch(path, {
    headers: { Authorization: `Bearer ${await user.getIdToken()}` },
    cache: 'no-store',
  })
  // A server verdict, so callers can tell a 404 (the workspace was just
  // deleted under an open page) from a failure of ours.
  if (!res.ok) throw await apiResponseError(res, `${path} ${res.status}`)
  return (await res.json()) as T
}

export async function fetchWorkspaceAccounts(
  user: User,
  workspaceId: string,
  opts: { fresh?: boolean } = {}
): Promise<{ accounts: SocialAccount[]; pending: SocialAccount[]; creatorReadsReconnectAccountId: string | null }> {
  return shared(`ws:${user.uid}:${workspaceId}`, !!opts.fresh, async () => {
    const body = await getJson<{
      accounts?: Record<string, unknown>[]
      pending?: Record<string, unknown>[]
      creatorReadsReconnectAccountId?: string
    }>(
      user,
      `/api/workspace/${encodeURIComponent(workspaceId)}/social-accounts`
    )
    return {
      accounts: (body.accounts ?? []).map(toAccount),
      pending: (body.pending ?? []).map(toAccount),
      creatorReadsReconnectAccountId: body.creatorReadsReconnectAccountId ?? null,
    }
  })
}

export type OwnedAccountRecord = {
  id: string
  platform?: unknown
  accountId?: unknown
  workspaceId?: unknown
  isActive?: unknown
  billingState?: unknown
  tokenHealthStatus?: unknown
  [key: string]: unknown
}

/**
 * Every account the signed-in user pays for, across workspaces and billing
 * states: what the allowance hints count. Raw records, since callers only read
 * `platform`, `workspaceId`, `isActive`, `billingState` and the like.
 */
export async function fetchOwnedAccounts(
  user: User,
  opts: { fresh?: boolean } = {}
): Promise<OwnedAccountRecord[]> {
  return shared(`owned:${user.uid}`, !!opts.fresh, async () => {
    const body = await getJson<{ accounts?: OwnedAccountRecord[] }>(user, '/api/socials/owned')
    return body.accounts ?? []
  })
}
