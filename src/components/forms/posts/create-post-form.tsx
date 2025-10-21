"use client"

import React, { useState, useEffect } from 'react'
import { ActionDialog, FormField } from '@/components/ui/action-dialog'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { toast } from 'sonner'
import { ScheduledPost, Campaign } from '@/types/database'
import { FORM_CONSTANTS } from '@/components/forms/shared/form-constants'
import { db } from '@/lib/firebase'
import { collection, query, where, getDocs } from 'firebase/firestore'
import { StorageService } from '@/services/storage-service'
import { MediaFile } from '@/components/ui/media-upload'

interface CreatePostDialogProps {
  trigger: React.ReactNode
  campaignId?: string
  campaigns?: Campaign[]
  onSuccess?: () => void
  defaultDate?: Date
  open?: boolean
  onOpenChange?: (open: boolean) => void
}

export function CreatePostDialog({ trigger, campaignId, campaigns, onSuccess, defaultDate, open, onOpenChange }: CreatePostDialogProps) {
  const { user } = useAuth()
  const { currentWorkspace } = useWorkspace()
  const [availablePlatforms, setAvailablePlatforms] = useState<string[]>([])

  // Check available platforms by verifying actual social accounts
  useEffect(() => {
    const checkAvailablePlatforms = async () => {
      if (!currentWorkspace?.settings?.selectedSocialAccounts || !user?.uid) {
        setAvailablePlatforms([])
        return
      }

      const platforms: string[] = []
      const selectedAccounts = currentWorkspace.settings.selectedSocialAccounts

      console.log('🔍 Checking available platforms...', {
        workspaceId: currentWorkspace.id,
        userId: user.uid,
        selectedAccounts
      })

      try {
        // Fetch all active social accounts for this workspace
        const accountsRef = collection(db, 'social_accounts')
        const q = query(
          accountsRef,
          where('workspaceId', '==', currentWorkspace.id),
          where('ownerId', '==', user.uid),
          where('isActive', '==', true)
        )
        const snapshot = await getDocs(q)
        
        console.log('📊 Found social accounts:', snapshot.docs.length, snapshot.docs.map(doc => ({
          id: doc.id,
          platform: doc.data().platform,
          accountType: doc.data().accountType
        })))
        
        // Create a map of platform -> account IDs
        const activeAccountsByPlatform: Record<string, string[]> = {
          x: [],
          threads: [],
          linkedin: [],
          facebook: []
        }
        
        snapshot.docs.forEach(doc => {
          const data = doc.data()
          const platform = data.platform as string
          if (platform in activeAccountsByPlatform) {
            activeAccountsByPlatform[platform].push(doc.id)
          }
        })

        // X - verify account exists and is selected (or auto-select if single account)
        if (activeAccountsByPlatform.x.length > 0) {
          const hasActiveAccount = selectedAccounts.x && selectedAccounts.x.length > 0 && 
            selectedAccounts.x.some(id => activeAccountsByPlatform.x.includes(id))
          
          // For single-account platforms, if no valid selection exists, consider it available
          if (hasActiveAccount || activeAccountsByPlatform.x.length === 1) {
            platforms.push('x')
          }
        }

        // Threads - verify account exists and is selected (or auto-select if single account)
        if (activeAccountsByPlatform.threads.length > 0) {
          const hasActiveAccount = selectedAccounts.threads && selectedAccounts.threads.length > 0 && 
            selectedAccounts.threads.some(id => activeAccountsByPlatform.threads.includes(id))
          
          console.log('🧵 Threads check:', {
            selectedIds: selectedAccounts.threads,
            activeIds: activeAccountsByPlatform.threads,
            hasActiveAccount,
            willBeAvailable: hasActiveAccount || activeAccountsByPlatform.threads.length === 1
          })
          
          // For single-account platforms, if no valid selection exists, consider it available
          if (hasActiveAccount || activeAccountsByPlatform.threads.length === 1) {
            platforms.push('threads')
          }
        }

        // LinkedIn - verify account exists and is selected
        if (activeAccountsByPlatform.linkedin.length > 0) {
          const hasActiveAccount = selectedAccounts.linkedin && selectedAccounts.linkedin.length > 0 && 
            selectedAccounts.linkedin.some(id => activeAccountsByPlatform.linkedin.includes(id))
          
          if (hasActiveAccount) {
            platforms.push('linkedin')
          }
        }

        // Facebook - verify at least one PAGE is selected
        if (selectedAccounts.facebook && selectedAccounts.facebook.length > 0) {
          const hasPageSelected = snapshot.docs.some(doc => {
            const data = doc.data()
            const isPlatformMatch = data.platform === 'facebook'
            const isPage = (data.accountType as string) === 'page'
            const isSelected = selectedAccounts.facebook?.includes(doc.id) || false
            return isPlatformMatch && isPage && isSelected
          })

          if (hasPageSelected) {
            platforms.push('facebook')
          }
        }
      } catch (error) {
        console.error('Error checking available platforms:', error)
      }

      console.log('✅ Available platforms:', platforms)
      setAvailablePlatforms(platforms)
    }

    checkAvailablePlatforms()
  }, [currentWorkspace?.id, currentWorkspace?.settings?.selectedSocialAccounts, user?.uid])

  // Format default date to YYYY-MM-DD format
  const formatDateForInput = (date?: Date) => {
    if (!date) return undefined
    const year = date.getFullYear()
    const month = String(date.getMonth() + 1).padStart(2, '0')
    const day = String(date.getDate()).padStart(2, '0')
    return `${year}-${month}-${day}`
  }

  // Get campaign options for the select field
  const getCampaignOptions = () => {
    if (!campaigns || campaigns.length === 0) return []
    return campaigns.map(campaign => ({
      value: campaign.id,
      label: campaign.name
    }))
  }

  const fields: FormField[] = [
    {
      name: 'campaignId',
      label: 'Campaign',
      type: 'select',
      placeholder: 'Select a campaign',
      required: true,
      options: getCampaignOptions(),
      defaultValue: campaignId || ''
    },
    {
      name: 'content',
      label: 'Post Content',
      type: 'textarea',
      placeholder: 'Write your post content...',
      required: true,
      rows: 4,
      maxLength: FORM_CONSTANTS.MAX_LENGTHS.POST_CONTENT
    },
    {
      name: 'scheduledDate',
      label: 'Scheduled Date',
      type: 'date',
      placeholder: 'Select date',
      required: true,
      defaultValue: formatDateForInput(defaultDate)
    },
    {
      name: 'scheduledTime',
      label: 'Scheduled Time',
      type: 'time',
      placeholder: 'Select time',
      required: true
    },
    {
      name: 'platforms',
      label: 'Platforms',
      type: 'platform-selector',
      required: true,
      availablePlatforms: availablePlatforms
    },
    {
      name: 'media',
      label: 'Media Files',
      type: 'media-upload',
      helpText: 'Upload images and videos to include with your post (optional)'
    }
  ]

  const handleSubmit = async (data: Record<string, string>, fileData?: Record<string, File | null>, mediaData?: Record<string, MediaFile[]>) => {
    if (!user?.uid) {
      toast.error('You must be logged in to create a post')
      return
    }

    try {
      // Parse scheduled date and time
      const scheduledDate = new Date(data.scheduledDate)
      const [hours, minutes] = data.scheduledTime.split(':')
      scheduledDate.setHours(parseInt(hours), parseInt(minutes), 0, 0)

      // Parse platforms
      const platforms = data.platforms
        .split(', ')
        .map(p => p.toLowerCase())
        .filter(p => ['x', 'linkedin', 'facebook', 'threads'].includes(p)) as ('x' | 'linkedin' | 'facebook' | 'threads')[]

      // Upload media files if any
      let mediaUrls: string[] = []
      if (mediaData?.media && mediaData.media.length > 0) {
        try {
          toast.info('Uploading media files...')
          const uploadPromises = mediaData.media.map(async (mediaFile) => {
            return await StorageService.uploadPostMedia(user.uid, mediaFile.file)
          })
          mediaUrls = await Promise.all(uploadPromises)
        } catch (error) {
          console.error('Error uploading media files:', error)
          toast.error('Failed to upload media files. Please try again.')
          return
        }
      }

      // Build content object conditionally
      const content: ScheduledPost['content'] = {
        text: data.content
      }

      if (mediaUrls.length > 0) {
        content.mediaUrls = mediaUrls
      }

      // Call the API to create the post and schedule the Cloud Task
      const response = await fetch('/api/posts/create', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          userId: user.uid,
          campaignId: data.campaignId,
          content,
          scheduledFor: scheduledDate.toISOString(),
          platforms
        }),
      })

      if (!response.ok) {
        const errorData = await response.json()
        throw new Error(errorData.error || 'Failed to create post')
      }

      const result = await response.json()
      console.log('Post created:', result)
      
      toast.success('Post scheduled successfully!')
      onSuccess?.()
    } catch (error) {
      console.error('Error creating post:', error)
      toast.error(error instanceof Error ? error.message : 'Failed to schedule post. Please try again.')
    }
  }

  return (
    <ActionDialog
      trigger={trigger}
      title="Schedule New Post"
      description="Create and schedule a new social media post for this campaign."
      fields={fields}
      onSubmit={handleSubmit}
      submitLabel="Schedule Post"
      open={open}
      onOpenChange={onOpenChange}
    />
  )
}

