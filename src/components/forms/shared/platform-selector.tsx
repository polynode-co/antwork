'use client'

import { useEffect, useRef, useState } from 'react'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { fetchWorkspaceAccounts, onAccountsChanged, peekWorkspaceAccounts } from '@/lib/socials/workspace-accounts-client'
import type { SocialAccount } from '@/types/database'

/** Publish targets: an account needing reconnection fails at the platform. */
const usable = (accounts: SocialAccount[]) => accounts.filter((a) => a.tokenHealthStatus !== 'needs_reconnection')

// Hook to fetch available social accounts
export function useSocialAccounts() {
  const { user } = useAuth()
  const { currentWorkspace, leaveWorkspace } = useWorkspace()
  // Latest, without making the read below depend on it: its identity changes
  // with every workspace switch.
  const leaveRef = useRef(leaveWorkspace)
  useEffect(() => {
    leaveRef.current = leaveWorkspace
  }, [leaveWorkspace])
  const workspaceId = currentWorkspace?.id
  const userId = user?.uid
  // An answer already in (the workspace layout starts the read early) is the
  // first render's, so a page does not draw "no accounts" and then swap.
  const [initial] = useState(() => peekWorkspaceAccounts(userId, workspaceId)?.accounts ?? null)
  const [socialAccounts, setSocialAccounts] = useState<SocialAccount[]>(() => (initial ? usable(initial) : []))
  // Everything active, reconnect cases included. The sidebar lists these so a
  // broken account is visible where people look, rather than silently absent.
  const [allAccounts, setAllAccounts] = useState<SocialAccount[]>(() => initial ?? [])
  const [loading, setLoading] = useState(initial === null)
  // The answer on screen, so the same one arriving again (a shared read) does
  // not render the page again.
  const shown = useRef<SocialAccount[] | null>(initial)

  useEffect(() => {
    if (!workspaceId || !userId) {
      shown.current = null
      setSocialAccounts([])
      setAllAccounts([])
      setLoading(false)
      return
    }

    const show = (accounts: SocialAccount[]) => {
      if (shown.current === accounts) return
      shown.current = accounts
      // Accounts needing reconnection stay active (so they remain visible and
      // recoverable on the Socials page) but must not be selectable as publish
      // targets — publishing to one fails at the platform.
      setAllAccounts(accounts)
      setSocialAccounts(usable(accounts))
    }

    // An answer already in for this workspace shows now; the read below
    // refreshes it quietly.
    const ready = peekWorkspaceAccounts(userId, workspaceId)
    if (ready) {
      show(ready.accounts)
      setLoading(false)
    } else {
      setLoading(true)
    }

    // Through the server, which leaves the OAuth tokens out, from the answer
    // every component shares (`workspace-accounts-client.ts`). Read again when
    // the tab comes back into view (an account connected in another tab) and
    // when another component has just re-read them (a connect or disconnect
    // here), which covers what the old realtime listener was for.
    let cancelled = false
    const load = async () => {
      if (!user) return
      try {
        const { accounts } = await fetchWorkspaceAccounts(user, workspaceId)
        if (cancelled) return
        show(accounts)
      } catch (error) {
        // error-reporting: log-only — the picker keeps what it had; the next
        // focus retries. A 404 is the workspace gone under a page left open
        // (deleted in another tab, or this person removed from it): leave it
        // for one that exists rather than read it again on every focus
        // (#3584). `status`, not `instanceof`: the error class can be a
        // different copy per chunk.
        if (!cancelled && (error as { status?: unknown } | null)?.status === 404) {
          leaveRef.current(workspaceId)
          return
        }
        console.error('Error loading social accounts:', error)
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void load()
    const onVisible = () => {
      if (document.visibilityState === 'visible') void load()
    }
    document.addEventListener('visibilitychange', onVisible)
    const unsubscribe = onAccountsChanged(() => void load())

    return () => {
      cancelled = true
      document.removeEventListener('visibilitychange', onVisible)
      unsubscribe()
    }
  }, [workspaceId, userId, user])

  return { socialAccounts, allAccounts, loading }
}

