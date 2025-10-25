'use client'

import React, { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Clock, Link2, Check } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { db } from '@/lib/firebase'
import { collection, query, where, getDocs } from 'firebase/firestore'

interface SocialAccount {
  id: string
  platform: string
  accountName: string
  accountHandle: string
  profilePicture?: string
  isActive: boolean
}

interface ComposeScheduleProps {
  publishMode: 'now' | 'schedule'
  scheduledDate: string
  scheduledTime: string
  onPublishModeChange: (mode: 'now' | 'schedule') => void
  onScheduledDateChange: (date: string) => void
  onScheduledTimeChange: (time: string) => void
  selectedPlatforms: string[]
  onSelectedPlatformsChange: (platforms: string[]) => void
  userName?: string
  userHandle?: string
  userAvatar?: string
}

export function ComposeSchedule({
  publishMode,
  scheduledDate,
  scheduledTime,
  onPublishModeChange,
  onScheduledDateChange,
  onScheduledTimeChange,
  selectedPlatforms,
  onSelectedPlatformsChange,
  userName = "User Name",
  userHandle = "username",
  userAvatar
}: ComposeScheduleProps) {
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
          const platform = data.platform as string
          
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
  return (
    <div className="space-y-6">
      {/* Schedule Buttons */}
      <div className="flex gap-2">
        <Button
          variant={publishMode === 'schedule' ? 'outline' : 'default'}
          size="sm"
          onClick={() => onPublishModeChange('schedule')}
          className={publishMode === 'schedule' 
            ? 'flex-1 border-gray-300 bg-white hover:bg-gray-50' 
            : 'flex-1 bg-blue-500 hover:bg-blue-600 text-white'
          }
        >
          <Clock className="w-4 h-4 mr-2" />
          Pick time
        </Button>
        <Button
          variant="default"
          size="sm"
          className="flex-1 bg-blue-500 hover:bg-blue-600 text-white"
        >
          Post now
        </Button>
      </div>

      {/* Schedule Date & Time */}
      {publishMode === 'schedule' && (
        <div className="space-y-3 pb-6 border-b border-gray-200">
          <div>
            <Label htmlFor="scheduled-date" className="text-sm text-gray-700">Date</Label>
            <Input
              id="scheduled-date"
              type="date"
              value={scheduledDate}
              onChange={(e) => onScheduledDateChange(e.target.value)}
              className="mt-1 border-gray-300 bg-white"
            />
          </div>
          <div>
            <Label htmlFor="scheduled-time" className="text-sm text-gray-700">Time</Label>
            <Input
              id="scheduled-time"
              type="time"
              value={scheduledTime}
              onChange={(e) => onScheduledTimeChange(e.target.value)}
              className="mt-1 border-gray-300 bg-white"
            />
          </div>
        </div>
      )}

      {/* Select Accounts Section */}
      <div>
        <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-3">
          Select Accounts
        </h3>
        <div className="space-y-2">
          {loading ? (
            <div className="text-sm text-gray-500 text-center py-4">
              Loading accounts...
            </div>
          ) : socialAccounts.length > 0 ? (
            socialAccounts.map((account) => {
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
            })
          ) : (
            <div className="text-sm text-gray-500 text-center py-4">
              No social accounts connected. <a href={`/workspace/${currentWorkspace?.id}/socials`} className="text-palette-gold hover:underline">Connect accounts</a>
            </div>
          )}
        </div>
      </div>

      {/* Schedule Status */}
      {selectedPlatforms.length > 0 && (
        <div>
          {!publishMode || publishMode === 'now' ? (
            <Badge variant="outline" className="bg-gray-50 text-gray-600 border-gray-300">
              Not scheduled
            </Badge>
          ) : (
            scheduledDate && scheduledTime && (
              <Badge variant="outline" className="bg-blue-50 text-blue-600 border-blue-200">
                Scheduled for {new Date(`${scheduledDate} ${scheduledTime}`).toLocaleString()}
              </Badge>
            )
          )}
        </div>
      )}

      {/* Share Draft Section */}
      <div>
        <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-3">
          Share Draft
        </h3>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Link2 className="w-4 h-4 text-gray-500" />
            <span className="text-sm text-gray-700">Create link</span>
          </div>
          <div className="w-10 h-5 bg-gray-200 rounded-full relative cursor-pointer">
            <div className="w-4 h-4 bg-white rounded-full absolute top-0.5 left-0.5 shadow-sm"></div>
          </div>
        </div>
      </div>
    </div>
  )
}

