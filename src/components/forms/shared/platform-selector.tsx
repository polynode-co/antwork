'use client'

import React, { useEffect, useState } from 'react'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { db } from '@/lib/firebase'
import { collection, query, where, getDocs } from 'firebase/firestore'
import { ConnectedSocialAccount } from '@/components/socials/connected-social-account'
import type { SocialAccount } from '@/types/database'
import type { MediaFile } from '@/components/ui/media-upload'
import { getRequiredMediaTypes, getPlatformSpecs } from '@/lib/platforms/client'

interface PlatformSelectorProps {
  selectedPlatforms: string[]
  onSelectedPlatformsChange: (platforms: string[]) => void
  mode?: 'compact' | 'detailed'
  size?: 'sm' | 'md' | 'lg'
  mediaFiles?: MediaFile[]
  isContentEmpty?: boolean
  contentFormats?: string[] // Content formats like ['Text-only', 'Text+Image']
  allowWrap?: boolean // Allow wrapping into multiple rows instead of horizontal scroll
  excludePlatforms?: string[] // Platforms to exclude from the list (e.g., ['tiktok', 'youtube'])
  alwaysSelectable?: boolean // If true, all platforms are always selectable regardless of media requirements
}

export function PlatformSelector({
  selectedPlatforms,
  onSelectedPlatformsChange,
  mode = 'detailed',
  size = 'md',
  mediaFiles = [],
  isContentEmpty = false,
  contentFormats = [],
  allowWrap = false,
  excludePlatforms = [],
  alwaysSelectable = false,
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
          const platform = data.platform as 'linkedin' | 'x' | 'facebook' | 'threads' | 'youtube' | 'instagram' | 'tiktok' | 'pinterest'
          
          // Check if this account is in the selected accounts for this workspace
          const platformSelectedIds = selectedAccountIds[platform] || []
          const isSelected = platformSelectedIds.length === 0 || platformSelectedIds.includes(doc.id)
          
          if (isSelected) {
            accounts.push({
              id: doc.id,
              workspaceId: currentWorkspace.id,
              ownerId: user.uid,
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
              voiceProfileStatus: data.voiceProfileStatus,
              voicePostCount: data.voicePostCount,
            } as SocialAccount)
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

  // Check which platforms should be disabled based on media requirements using platform specs
  const hasVideoFiles = mediaFiles.some(file => file.type === 'video')
  const hasImageFiles = mediaFiles.some(file => file.type === 'image')
  const hasImageOrVideoFiles = hasImageFiles || hasVideoFiles

  // Check if Text+Image format is selected (images will be generated)
  const hasTextImageFormat = contentFormats.includes('Text+Image') || contentFormats.some(f => f.toLowerCase().includes('image'))

  const isPlatformDisabled = (platform: string): { disabled: boolean; reason?: string } => {
    // If alwaysSelectable is true, all platforms are always selectable
    if (alwaysSelectable) {
      return { disabled: false }
    }

    // If content is empty, disable all platforms
    if (isContentEmpty) {
      return {
        disabled: true,
        reason: 'Please write some content first'
      }
    }

    // Check platform-specific media requirements using specs
    const platformLower = platform.toLowerCase()
    const requiredTypes = getRequiredMediaTypes(platformLower)
    
    if (requiredTypes.length > 0) {
      // For platforms that require media, check if we have media files OR if Text+Image format is selected
      const hasRequiredMedia = requiredTypes.some(type => {
        if (type === 'video') return hasVideoFiles
        if (type === 'image') {
          // If Text+Image format is selected, images will be generated, so enable the platform
          return hasImageOrVideoFiles || hasTextImageFormat
        }
        return false
      })
      
      if (!hasRequiredMedia) {
        const specs = getPlatformSpecs(platformLower)
        const platformName = specs?.displayName || platform
        const mediaTypeNames = requiredTypes.map(t => t === 'video' ? 'video' : 'image or video').join(' or ')
        return {
          disabled: true,
          reason: `${platformName} requires at least one ${mediaTypeNames}`
        }
      }
    }
    
    return { disabled: false }
  }

  const handleSelect = (accountId: string) => {
    if (selectedPlatforms.includes(accountId)) {
      onSelectedPlatformsChange(selectedPlatforms.filter(id => id !== accountId))
    } else {
      onSelectedPlatformsChange([...selectedPlatforms, accountId])
    }
  }

  if (loading) {
    return (
      <div className="text-sm text-gray-500 text-center py-4">
        Loading accounts...
      </div>
    )
  }

  // Filter out excluded platforms
  const filteredAccounts = socialAccounts.filter(account => {
    if (excludePlatforms.length === 0) return true
    const platformLower = account.platform.toLowerCase()
    return !excludePlatforms.some(excluded => excluded.toLowerCase() === platformLower)
  })

  if (filteredAccounts.length === 0) {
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

  const accountSize = mode === 'compact' ? 'sm' : size

  // Use flex with nowrap for small size in detailed mode to fit all accounts in a single row
  // Unless allowWrap is true, then use grid layout that wraps into 2 rows
  const useFlexRow = size === 'sm' && mode === 'detailed' && !allowWrap
  
  const containerClass = useFlexRow
    ? 'flex flex-nowrap gap-2 overflow-x-auto pb-1'
    : mode === 'compact'
    ? 'grid grid-cols-2 sm:grid-cols-3 gap-4 sm:gap-6'
    : size === 'sm' && allowWrap
    ? 'grid grid-cols-10 sm:grid-cols-12 lg:grid-cols-15 gap-2 sm:gap-3' // Display 10-15 platforms per row
    : size === 'sm'
    ? 'grid grid-cols-6 sm:grid-cols-7 lg:grid-cols-8 gap-2'
    : 'grid grid-cols-5 gap-4 sm:gap-6'

  return (
    <div className={containerClass}>
      {filteredAccounts.map((account) => {
        const isSelected = selectedPlatforms.includes(account.id)
        const { disabled, reason } = isPlatformDisabled(account.platform)
        
        // If account is already selected but now disabled, allow it to stay selected
        // but prevent new selections
        const isDisabled = disabled && !isSelected
        
        return (
          <ConnectedSocialAccount
            key={account.id}
            account={account}
            selectable={true}
            selected={isSelected}
            onSelect={handleSelect}
            size={accountSize}
            disabled={isDisabled}
            disabledReason={reason}
          />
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
          const platform = data.platform as 'linkedin' | 'x' | 'facebook' | 'threads' | 'youtube' | 'instagram' | 'tiktok' | 'pinterest'
          
          // Check if this account is in the selected accounts for this workspace
          const platformSelectedIds = selectedAccountIds[platform] || []
          const isSelected = platformSelectedIds.length === 0 || platformSelectedIds.includes(doc.id)
          
          if (isSelected) {
            accounts.push({
              id: doc.id,
              workspaceId: currentWorkspace.id,
              ownerId: user.uid,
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
              voiceProfileStatus: data.voiceProfileStatus,
              voicePostCount: data.voicePostCount,
            } as SocialAccount)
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

