import { getAdminDb } from '@/lib/firebase-admin'
import { facebookRevokedTokenReason, markFacebookTokenRevoked } from '@/lib/platforms/facebook/token-revoked'
import type { SocialAccount } from '@/types/database'

/**
 * Pages a new Facebook grant cut off.
 *
 * A repeat connect shows Meta's Page picker again (`facebook-repick-pages.ts`),
 * and what is ticked there replaces the earlier grant: the stored token of a
 * Page left unticked dies at once, while the connect itself succeeds.
 *
 * A Page missing from the new grant is not proof on its own. It may have been
 * connected by another Facebook profile, sit in a Business portfolio the plain
 * grant does not list, or be past the first page of `/me/accounts`, and its
 * token still works. So each missing Page's stored token is asked, and only
 * Facebook's own "revoked" answer counts. Anything else (a timeout, a rate
 * limit) leaves the account as it is for the nightly health check.
 */

const PROBE_TIMEOUT_MS = 5000

/** The `190…` reason when Facebook says this stored Page token is revoked, else null. */
async function revokedReason(account: SocialAccount): Promise<string | null> {
  try {
    const res = await fetch(
      `https://graph.facebook.com/v21.0/me?fields=id&access_token=${encodeURIComponent(account.accessToken ?? '')}`,
      { signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) }
    )
    return res.ok ? null : facebookRevokedTokenReason(await res.text())
  } catch (error) {
    // error-reporting: log-only — no answer is not a revoked token; the nightly
    // health check asks again.
    console.warn(
      `[facebook] could not check the token of account ${account.id} after a connect`,
      error instanceof Error ? error.message : error
    )
    return null
  }
}

/**
 * Marks the workspace's Pages this grant cut off as needing a reconnect, and
 * returns their `social_accounts` ids. Never throws: the connect goes on.
 *
 * `reauthAccountId`: the Page being reconnected is included even when it was
 * already marked, since a reconnect that did not bring it back left it dead.
 * Not when the grant holds a Page new to the workspace, which the callback may
 * write onto that account.
 */
export async function markFacebookPagesLostByGrant(args: {
  workspaceId: string
  ownerId: string
  /** The Page ids the new grant returned. */
  grantedPageIds: readonly string[]
  reauthAccountId?: string | null
}): Promise<string[]> {
  try {
    const snapshot = await getAdminDb()
      .collection('social_accounts')
      .where('workspaceId', '==', args.workspaceId)
      .where('ownerId', '==', args.ownerId)
      .where('platform', '==', 'facebook')
      .get()
    const accounts = snapshot.docs.map((doc) => ({ ...doc.data(), id: doc.id }) as SocialAccount)
    const granted = new Set(args.grantedPageIds)
    const known = new Set(accounts.map((a) => String(a.accountId)))
    const grantHasNewPage = args.grantedPageIds.some((id) => !known.has(id))

    const missing = accounts.filter((account) => {
      if (account.isActive === false || !account.accessToken || granted.has(String(account.accountId))) return false
      if (account.id === args.reauthAccountId) return !grantHasNewPage
      return account.tokenHealthStatus !== 'needs_reconnection'
    })
    const lost = await Promise.all(
      missing.map(async (account) => {
        const reason = await revokedReason(account)
        if (!reason) return null
        await markFacebookTokenRevoked(account, reason)
        return account.id
      })
    )
    return lost.filter((id): id is string => id !== null)
  } catch (error) {
    // error-reporting: log-only — the connect itself worked; the nightly health
    // check finds and marks the same Pages.
    console.warn('[facebook] could not check the Pages missing from a new grant', error instanceof Error ? error.message : error)
    return []
  }
}

/**
 * Whether the workspace has a connected Page, other than the one being
 * reconnected, that Meta's picker could drop. A failed read is false: the
 * connect then goes straight to Meta.
 */
export async function hasFacebookPagesToKeep(args: {
  workspaceId: string
  reauthAccountId?: string | null
}): Promise<boolean> {
  try {
    const snapshot = await getAdminDb()
      .collection('social_accounts')
      .where('workspaceId', '==', args.workspaceId)
      .where('platform', '==', 'facebook')
      .get()
    return snapshot.docs.some((doc) => doc.id !== args.reauthAccountId && doc.data().isActive !== false)
  } catch (error) {
    // error-reporting: log-only — the notice is advice; the connect works without it
    console.warn('[facebook] could not read the connected Pages before a connect', error instanceof Error ? error.message : error)
    return false
  }
}
