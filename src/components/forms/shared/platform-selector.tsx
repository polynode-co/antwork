'use client'

import React, { useEffect, useState } from 'react'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Check } from 'lucide-react'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { db } from '@/lib/firebase'
import { collection, query, where, getDocs } from 'firebase/firestore'

export interface SocialAccount {
  id: string
  platform: string
  accountName: string
  accountHandle: string
  profilePicture?: string
  isActive: boolean
}

interface PlatformSelectorProps {
  selectedPlatforms: string[]
  onSelectedPlatformsChange: (platforms: string[]) => void
  mode?: 'compact' | 'detailed'
}

export function PlatformSelector({
  selectedPlatforms,
  onSelectedPlatformsChange,
  mode = 'detailed'
}: PlatformSelectorProps) {
  const { user } = useAuth()
  const { currentWorkspace } = useWorkspace()
  const [socialAccounts, setSocialAccounts] = useState<SocialAccount[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const fetchSocialAccounts = async () => {
      if (!currentWorkspace?.id || !user?.uid) {
        setLoading(false)
        return
      }

      try {
        const accountsRef = collection(db, 'social_accounts')
        const q = query(
          accountsRef,
          where('workspaceId', '==', currentWorkspace.id),
          where('ownerId', '==', user.uid),
          where('isActive', '==', true)
        )
        const snapshot = await getDocs(q)
        
        const accounts: SocialAccount[] = []
        const selectedAccountIds = currentWorkspace.settings?.selectedSocialAccounts || {}

        snapshot.docs.forEach(doc => {
          const data = doc.data()
          const platform = data.platform as 'linkedin' | 'x' | 'facebook' | 'threads'
          
          // Check if this account is in the selected accounts for this workspace
          const platformSelectedIds = selectedAccountIds[platform] || []
          const isSelected = platformSelectedIds.length === 0 || platformSelectedIds.includes(doc.id)
          
          if (isSelected) {
            accounts.push({
              id: doc.id,
              platform: data.platform,
              accountName: data.accountName || data.name || 'Unknown',
              accountHandle: data.accountHandle || data.handle || '',
              profilePicture: data.profilePicture || data.profileImageUrl,
              isActive: data.isActive
            })
          }
        })

        setSocialAccounts(accounts)
      } catch (error) {
        console.error('Error fetching social accounts:', error)
      } finally {
        setLoading(false)
      }
    }

    fetchSocialAccounts()
  }, [currentWorkspace?.id, user?.uid, currentWorkspace?.settings?.selectedSocialAccounts])

  const toggleAccount = (accountId: string) => {
    if (selectedPlatforms.includes(accountId)) {
      onSelectedPlatformsChange(selectedPlatforms.filter(id => id !== accountId))
    } else {
      onSelectedPlatformsChange([...selectedPlatforms, accountId])
    }
  }

  const getPlatformBadgeColor = (platform: string) => {
    switch (platform) {
      case 'x':
        return 'bg-black text-white'
      case 'threads':
        return 'bg-gray-900 text-white'
      case 'linkedin':
        return 'bg-blue-600 text-white'
      case 'facebook':
        return 'bg-blue-500 text-white'
      default:
        return 'bg-gray-100 text-gray-600'
    }
  }

  const getPlatformName = (platform: string) => {
    switch (platform) {
      case 'x':
        return 'X'
      case 'threads':
        return 'Threads'
      case 'linkedin':
        return 'LinkedIn'
      case 'facebook':
        return 'Facebook'
      default:
        return platform.charAt(0).toUpperCase() + platform.slice(1)
    }
  }

  if (loading) {
    return (
      <div className="text-sm text-gray-500 text-center py-4">
        Loading accounts...
      </div>
    )
  }

  if (socialAccounts.length === 0) {
    return (
      <div className="text-sm text-gray-500 text-center py-4">
        No social accounts connected.{' '}
        <a 
          href={`/workspace/${currentWorkspace?.id}/socials`} 
          className="text-palette-gold hover:underline"
        >
          Connect accounts
        </a>
      </div>
    )
  }

  if (mode === 'compact') {
    // Compact mode for inline editing in dialogs
    return (
      <div className="grid grid-cols-1 gap-2">
        {socialAccounts.map((account) => {
          const isSelected = selectedPlatforms.includes(account.id)
          return (
            <button
              key={account.id}
              onClick={() => toggleAccount(account.id)}
              className={`flex items-center gap-3 p-3 rounded-lg border-2 transition-all ${
                isSelected 
                  ? 'border-palette-gold bg-palette-cream/30' 
                  : 'border-gray-200 hover:border-gray-300 bg-white'
              }`}
            >
              <Avatar className="w-8 h-8">
                <AvatarImage src={account.profilePicture} />
                <AvatarFallback className="bg-palette-navy text-white text-xs">
                  {account.accountName.charAt(0).toUpperCase()}
                </AvatarFallback>
              </Avatar>
              <div className="flex-1 min-w-0 text-left">
                <div className="font-medium text-sm text-palette-navy truncate">
                  {account.accountName}
                </div>
                {account.accountHandle && (
                  <div className="text-xs text-gray-500 truncate">
                    @{account.accountHandle}
                  </div>
                )}
              </div>
              <div className="flex items-center gap-2">
                <Badge className={`text-xs ${getPlatformBadgeColor(account.platform)}`}>
                  {getPlatformName(account.platform)}
                </Badge>
                {isSelected && (
                  <div className="w-5 h-5 rounded-full bg-palette-navy flex items-center justify-center">
                    <Check className="w-3 h-3 text-white" />
                  </div>
                )}
              </div>
            </button>
          )
        })}
      </div>
    )
  }

  // Detailed mode for compose sidebar
  return (
    <div className="space-y-2">
      {socialAccounts.map((account) => {
        const isSelected = selectedPlatforms.includes(account.id)
        return (
          <button
            key={account.id}
            onClick={() => toggleAccount(account.id)}
            className={`w-full flex items-center gap-3 p-3 rounded-lg border transition-all ${
              isSelected 
                ? 'border-palette-navy bg-palette-navy/5' 
                : 'border-gray-300 hover:border-gray-400 bg-white'
            }`}
          >
            <Avatar className="w-10 h-10">
              <AvatarImage src={account.profilePicture} />
              <AvatarFallback className="bg-palette-navy text-white">
                {account.accountName.charAt(0).toUpperCase()}
              </AvatarFallback>
            </Avatar>
            <div className="flex-1 min-w-0 text-left">
              <div className="font-medium text-sm text-palette-navy truncate">
                {account.accountName}
              </div>
              {account.accountHandle && (
                <div className="text-xs text-gray-500 truncate">
                  @{account.accountHandle}
                </div>
              )}
            </div>
            <div className="flex items-center gap-2">
              <Badge className={`text-xs ${getPlatformBadgeColor(account.platform)}`}>
                {getPlatformName(account.platform)}
              </Badge>
              {isSelected && (
                <div className="w-5 h-5 rounded-full bg-palette-navy flex items-center justify-center">
                  <Check className="w-3 h-3 text-white" />
                </div>
              )}
            </div>
          </button>
        )
      })}
    </div>
  )
}

// Hook to fetch available social accounts
export function useSocialAccounts() {
  const { user } = useAuth()
  const { currentWorkspace } = useWorkspace()
  const [socialAccounts, setSocialAccounts] = useState<SocialAccount[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const fetchSocialAccounts = async () => {
      if (!currentWorkspace?.id || !user?.uid) {
        setLoading(false)
        return
      }

      try {
        const accountsRef = collection(db, 'social_accounts')
        const q = query(
          accountsRef,
          where('workspaceId', '==', currentWorkspace.id),
          where('ownerId', '==', user.uid),
          where('isActive', '==', true)
        )
        const snapshot = await getDocs(q)
        
        const accounts: SocialAccount[] = []
        const selectedAccountIds = currentWorkspace.settings?.selectedSocialAccounts || {}

        snapshot.docs.forEach(doc => {
          const data = doc.data()
          const platform = data.platform as 'linkedin' | 'x' | 'facebook' | 'threads'
          
          // Check if this account is in the selected accounts for this workspace
          const platformSelectedIds = selectedAccountIds[platform] || []
          const isSelected = platformSelectedIds.length === 0 || platformSelectedIds.includes(doc.id)
          
          if (isSelected) {
            accounts.push({
              id: doc.id,
              platform: data.platform,
              accountName: data.accountName || data.name || 'Unknown',
              accountHandle: data.accountHandle || data.handle || '',
              profilePicture: data.profilePicture || data.profileImageUrl,
              isActive: data.isActive
            })
          }
        })

        setSocialAccounts(accounts)
      } catch (error) {
        console.error('Error fetching social accounts:', error)
      } finally {
        setLoading(false)
      }
    }

    fetchSocialAccounts()
  }, [currentWorkspace?.id, user?.uid, currentWorkspace?.settings?.selectedSocialAccounts])

  return { socialAccounts, loading }
}

