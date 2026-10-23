'use client'

import { useEffect, useState } from 'react'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { fetchWorkspaceAccounts } from '@/lib/socials/workspace-accounts-client'
import type { SocialAccount } from '@/types/database'

// Hook to fetch available social accounts
export function useSocialAccounts() {
  const { user } = useAuth()
  const { currentWorkspace } = useWorkspace()
  const [socialAccounts, setSocialAccounts] = useState<SocialAccount[]>([])
  // Everything active, reconnect cases included. The sidebar lists these so a
  // broken account is visible where people look, rather than silently absent.
  const [allAccounts, setAllAccounts] = useState<SocialAccount[]>([])
  const [loading, setLoading] = useState(true)

  const workspaceId = currentWorkspace?.id
  const userId = user?.uid

  useEffect(() => {
    if (!workspaceId || !userId) {
      setSocialAccounts([])
      setAllAccounts([])
      setLoading(false)
      return
    }

    setLoading(true)

    // Through the server, which leaves the OAuth tokens out. Fetched again
    // whenever the tab comes back into view, which covers the case the old
    // realtime listener was for: an account connected in another tab or just
    // back from OAuth (a full redirect, which remounts this anyway).
    let cancelled = false
    const load = async () => {
      if (!user) return
      try {
        const { accounts } = await fetchWorkspaceAccounts(user, workspaceId)
        if (cancelled) return
        // Accounts needing reconnection stay active (so they remain visible and
        // recoverable on the Socials page) but must not be selectable as publish
        // targets — publishing to one fails at the platform.
        setAllAccounts(accounts)
        setSocialAccounts(accounts.filter((a) => a.tokenHealthStatus !== 'needs_reconnection'))
      } catch (error) {
        // error-reporting: log-only — the picker keeps what it had; the next
        // focus retries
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

    return () => {
      cancelled = true
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [workspaceId, userId, user])

  return { socialAccounts, allAccounts, loading }
}

