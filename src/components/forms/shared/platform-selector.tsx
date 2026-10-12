'use client'

import { useEffect, useState } from 'react'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { db } from '@/lib/firebase'
import { collection, query, where, onSnapshot } from 'firebase/firestore'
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

    const accountsRef = collection(db, 'social_accounts')
    const q = query(
      accountsRef,
      where('workspaceId', '==', workspaceId),
      where('ownerId', '==', userId),
      where('isActive', '==', true)
    )

    // Realtime subscription so newly-connected accounts (e.g. just after OAuth)
    // appear immediately without requiring a manual refetch / page reload.
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const accounts: SocialAccount[] = snapshot.docs.map(doc => {
          const data = doc.data()
          return {
            id: doc.id,
            workspaceId,
            ownerId: userId,
            platform: data.platform,
            accountId: data.accountId || doc.id,
            accountName: data.accountName || data.name || 'Unknown',
            accountHandle: data.accountHandle || data.handle || '',
            accountType: data.accountType,
            profileImageUrl: data.profileImageUrl || data.profilePicture,
            isActive: data.isActive,
            connectedAt: data.connectedAt?.toDate() || new Date(),
            lastSyncAt: data.lastSyncAt?.toDate(),
            accessToken: data.accessToken,
            refreshToken: data.refreshToken,
            expiresAt: data.expiresAt?.toDate(),
            tokenHealthStatus: data.tokenHealthStatus,
            postDefaults: data.postDefaults,
          } as SocialAccount
        })

        // Accounts needing reconnection stay active (so they remain visible and
        // recoverable on the Socials page) but must not be selectable as publish
        // targets — publishing to one fails at the platform.
        setAllAccounts(accounts)
        setSocialAccounts(
          accounts.filter((a) => a.tokenHealthStatus !== 'needs_reconnection')
        )
        setLoading(false)
      },
      (error) => {
        console.error('Error subscribing to social accounts:', error)
        setLoading(false)
      }
    )

    return unsubscribe
  }, [workspaceId, userId])

  return { socialAccounts, allAccounts, loading }
}

