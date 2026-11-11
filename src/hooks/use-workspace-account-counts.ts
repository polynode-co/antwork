'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

import { useAuth } from '@/components/auth/auth-context'
import { auth } from '@/lib/firebase'
import { reportClientFailure } from '@/lib/client-failure'
import { isPermissionDenied } from '@/lib/firestore-errors'
import { fetchOwnedAccounts, onAccountsChanged } from '@/lib/socials/workspace-accounts-client'

/**
 * How many accounts each of the user's workspaces can publish from.
 *
 * The third question about account counts, and deliberately its own hook,
 * because the other two answer something else:
 *
 *   `useOwnerAccountCount` is the BILLING number — owner-wide, and it counts an
 *   account needing reconnection because Stripe still bills it. Summing this
 *   hook would undercount the bill.
 *
 *   `useSocialAccounts` is the CURRENT workspace's list, live, and drops
 *   `needs_reconnection` because those cannot be publish targets. This hook
 *   uses exactly that definition, one workspace wider, so the number beside a
 *   workspace in the switcher agrees with the trigger's "N accounts" and with
 *   the Connections nav badge the moment you switch into it. Counting them
 *   differently is how the same workspace comes to show two numbers.
 *
 * One query rather than one aggregate per workspace: `getCountFromServer`
 * cannot group, so N workspaces would be N round trips, and the documents are
 * needed anyway to apply the health filter that an index cannot express. An
 * owner's accounts are bounded by what they pay for, so this is a smaller read than the live
 * subscription the sidebar already
 * runs for one workspace.
 *
 * Uses the `(ownerId, isActive)` index `socials-tab` and `useOwnerAccountCount`
 * already query on, so there is no `firestore.indexes.json` change behind this.
 */
export function useWorkspaceAccountCounts() {
  const { user } = useAuth()
  const userId = user?.uid

  /** Null until the first read lands. An absent workspace key means zero. */
  const [counts, setCounts] = useState<Record<string, number> | null>(null)
  const [revision, setRevision] = useState(0)

  const refresh = useCallback(() => setRevision((n) => n + 1), [])
  // Bumped when another component re-read the accounts: read again from the
  // shared answer, without a request of our own.
  const [changed, setChanged] = useState(0)
  const freshRevision = useRef(0)
  useEffect(() => onAccountsChanged(() => setChanged((n) => n + 1)), [])

  useEffect(() => {
    if (!userId) return

    let cancelled = false

    void (async () => {
      try {
        if (!user) return
        // An explicit `refresh` asks the server again, once; a re-read after
        // another component's fresh read reuses its answer. Without the ref, a
        // fresh read would notify this hook, re-run it still fresh, and loop.
        const fresh = revision > freshRevision.current
        freshRevision.current = revision
        const owned = await fetchOwnedAccounts(user, { fresh })

        const next: Record<string, number> = {}
        owned.forEach((data) => {
          if (data.isActive !== true) return
          // Same exclusion `useSocialAccounts` makes: an account needing
          // reconnection is still connected, but it cannot be published to.
          if (data.tokenHealthStatus === 'needs_reconnection') return
          const workspaceId = data.workspaceId
          if (typeof workspaceId !== 'string' || !workspaceId) return
          next[workspaceId] = (next[workspaceId] ?? 0) + 1
        })

        if (!cancelled) setCounts(next)
      } catch (error) {
        // Signing out is not a defect. Firebase tears the token down before
        // React re-runs this effect, so a read already in flight comes back
        // `permission-denied` — the rules working exactly as written, on a user
        // who is on their way to /login. Reporting it filed an `$exception`
        // against a routine sign-out, which is the tier rule inverted: there is
        // no line of ours anyone would change. Observed once,
        // two seconds after a user signed out mid-session.
        if (cancelled || (isPermissionDenied(error) && !auth.currentUser)) return

        // Left null, and the switcher renders no number rather than a zero it
        // cannot stand behind — "0 accounts" and "we could not read them" are
        // different answers and only one of them is safe to show.
        // Through reportClientFailure: a server answer (a 503 from
        // /api/socials/owned, say) is the route's verdict, counted as client_flow_failed,
        // and only an error of ours files an $exception.
        reportClientFailure(error, 'workspace_account_counts.load')
      }
    })()

    return () => {
      cancelled = true
    }
  }, [userId, user, revision, changed])

  // Signed out is "no answer", not the last user's answer — derived rather than
  // cleared in the effect, so signing out cannot render one person's counts to
  // the next one for a frame.
  return { counts: userId ? counts : null, refresh }
}
