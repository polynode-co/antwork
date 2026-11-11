'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

import { useAuth } from '@/components/auth/auth-context'
import { auth } from '@/lib/firebase'
import { reportClientFailure } from '@/lib/client-failure'
import { isPermissionDenied } from '@/lib/firestore-errors'
import { isTransientFirestoreError } from '@/lib/profile-read'
import { fetchOwnedAccounts, onAccountsChanged } from '@/lib/socials/workspace-accounts-client'

/**
 * Active social accounts the signed-in user holds across ALL their workspaces.
 *
 * This is the number Stripe bills on. The free allowance is per user, so a
 * workspace-scoped count is not a smaller version of this answer, it is a
 * different question — and answering the billing one with the workspace one is
 * how the sidebar's allowance meter came to tell a user already paying for five
 * accounts that their third would add $5.
 *
 * Two things it deliberately does not do, both of which `useSocialAccounts`
 * does and neither of which billing wants:
 *
 *   It does not filter on `tokenHealthStatus`. An account needing reconnection
 *   is still connected and still billed; dropping it undercounts the bill.
 *
 *   It does not read the documents. Every caller wants the integer, so this
 *   counts server-side. The sidebar mounts on every page of the app, and a
 *   subscription that pulls every account document just to call `.length` on it
 *   is a read multiplier for a number that fits in a byte.
 *
 * The count is therefore a snapshot rather than a live subscription. `refresh`
 * exists because the only two things that change it, connecting and
 * disconnecting, both happen somewhere the caller knows it happened.
 *
 * Uses the `(ownerId, isActive)` index that `socials-tab` already queries on,
 * so there is no `firestore.indexes.json` change behind this.
 */
export function useOwnerAccountCount() {
  const { user } = useAuth()
  const userId = user?.uid

  /** Null until the first count lands. Zero is a real answer and must not be guessed. */
  const [count, setCount] = useState<number | null>(null)
  const [revision, setRevision] = useState(0)

  const refresh = useCallback(() => setRevision((n) => n + 1), [])
  // Bumped when another component re-read the accounts: read again from the
  // shared answer, without a request of our own.
  const [changed, setChanged] = useState(0)
  const freshRevision = useRef(0)
  useEffect(() => onAccountsChanged(() => setChanged((n) => n + 1)), [])

  useEffect(() => {
    if (!userId) {
      setCount(null)
      return
    }

    let cancelled = false

    void (async () => {
      try {
        // Through the server, which leaves the credentials out: the browser no
        // longer reads `social_accounts` at all.
        if (!user) return
        // An explicit `refresh` asks the server again, once; a re-read after
        // another component's fresh read reuses its answer. Without the ref, a
        // fresh read would notify this hook, re-run it still fresh, and loop.
        const fresh = revision > freshRevision.current
        freshRevision.current = revision
        const owned = await fetchOwnedAccounts(user, { fresh })
        if (!cancelled) setCount(owned.filter((a) => a.isActive === true).length)
      } catch (error) {
        // Signing out is not a defect. Firebase tears the token down before
        // React re-runs this effect, so a read already in flight comes back
        // `permission-denied` — the rules working exactly as written, on a user
        // who is on their way to /login. Reporting it filed an `$exception`
        // against a routine sign-out, which is the tier rule inverted: there is
        // no line of ours anyone would change. Observed once,
        // two seconds after a user signed out mid-session.
        if (cancelled || (isPermissionDenied(error) && !auth.currentUser)) return

        // The network, not a line of ours. Log tier (prd, 2026-10-13: one
        // Android tab on Connections, five minutes idle, "Connection failed.").
        // The next mount or `refresh` reads again.
        if (error instanceof TypeError || isTransientFirestoreError(error)) {
          console.warn('[owner_account_count] Firestore unreachable; count left unset', error)
          return
        }

        // Left at whatever it was, which is null on the first attempt. Callers
        // render nothing on null rather than falling back to a number from a
        // smaller set — that fallback is the bug this hook exists to remove.
        // Through reportClientFailure: a server answer (a 503 from
        // /api/socials/owned, say) is the route's verdict, counted as client_flow_failed,
        // and only an error of ours files an $exception.
        reportClientFailure(error, 'owner_account_count.load')
      }
    })()

    return () => {
      cancelled = true
    }
  }, [userId, user, revision, changed])

  return { count, refresh }
}
