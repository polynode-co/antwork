import type { User } from 'firebase/auth'
import type { SocialAccount } from '@/types/database'

/**
 * The browser's only read of a workspace's connected accounts:
 * GET /api/workspace/[id]/social-accounts, which leaves the credentials out.
 * Dates arrive as ISO strings and are turned back into `Date`s here, the shape
 * every caller already handled from Firestore's `toDate()`.
 */
function toAccount(raw: Record<string, unknown>): SocialAccount {
  const date = (v: unknown) => (typeof v === 'string' ? new Date(v) : undefined)
  return {
    ...raw,
    connectedAt: date(raw.connectedAt),
    lastSyncAt: date(raw.lastSyncAt),
    expiresAt: date(raw.expiresAt),
  } as SocialAccount
}

export async function fetchWorkspaceAccounts(
  user: User,
  workspaceId: string
): Promise<{ accounts: SocialAccount[]; pending: SocialAccount[] }> {
  const res = await fetch(`/api/workspace/${encodeURIComponent(workspaceId)}/social-accounts`, {
    headers: { Authorization: `Bearer ${await user.getIdToken()}` },
    cache: 'no-store',
  })
  if (!res.ok) throw new Error(`social-accounts ${res.status}`)
  const body = (await res.json()) as { accounts?: Record<string, unknown>[]; pending?: Record<string, unknown>[] }
  return {
    accounts: (body.accounts ?? []).map(toAccount),
    pending: (body.pending ?? []).map(toAccount),
  }
}

/**
 * Every account the signed-in user pays for, across workspaces and billing
 * states (GET /api/socials/owned): what the allowance hints count. Raw records,
 * since callers only read `platform`, `workspaceId`, `isActive`,
 * `billingState` and the like.
 */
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

export async function fetchOwnedAccounts(user: User): Promise<OwnedAccountRecord[]> {
  const res = await fetch('/api/socials/owned', {
    headers: { Authorization: `Bearer ${await user.getIdToken()}` },
    cache: 'no-store',
  })
  if (!res.ok) throw new Error(`socials/owned ${res.status}`)
  const body = (await res.json()) as { accounts?: OwnedAccountRecord[] }
  return body.accounts ?? []
}
