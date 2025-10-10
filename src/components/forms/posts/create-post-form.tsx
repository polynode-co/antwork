"use client"

import React from 'react'
import { ActionDialog, FormField } from '@/components/ui/action-dialog'
import { useAuth } from '@/components/auth/auth-context'
import { useProject } from '@/contexts/project-context'
import { toast } from 'sonner'
import { ScheduledPost, Campaign } from '@/types/database'
import { FORM_CONSTANTS } from '@/components/forms/shared/form-constants'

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
  const { currentProject } = useProject()

  // Get available platforms from project settings
  const getAvailablePlatforms = () => {
    if (!currentProject?.settings?.selectedSocialAccounts) {
      return []
    }
    
    const availablePlatforms: string[] = []
    const selectedAccounts = currentProject.settings.selectedSocialAccounts
    
    if (selectedAccounts.x && selectedAccounts.x.length > 0) {
      availablePlatforms.push('x')
    }
    if (selectedAccounts.linkedin && selectedAccounts.linkedin.length > 0) {
      availablePlatforms.push('linkedin')
    }
    if (selectedAccounts.facebook && selectedAccounts.facebook.length > 0) {
      availablePlatforms.push('facebook')
    }
    if (selectedAccounts.threads && selectedAccounts.threads.length > 0) {
      availablePlatforms.push('threads')
    }
    
    return availablePlatforms
  }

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
      availablePlatforms: getAvailablePlatforms()
    },
    {
      name: 'hashtags',
      label: 'Hashtags',
      type: 'text',
      placeholder: 'e.g., #ai #startup #tech (comma-separated)',
      maxLength: FORM_CONSTANTS.MAX_LENGTHS.HASHTAGS
    }
  ]

  const handleSubmit = async (data: Record<string, string>) => {
    if (!user?.uid) {
      toast.error('You must be logged in to create a post')
      return
    }

    try {
      // Parse scheduled date and time
      const scheduledDate = new Date(data.scheduledDate)
      const [hours, minutes] = data.scheduledTime.split(':')
      scheduledDate.setHours(parseInt(hours), parseInt(minutes))

      // Parse platforms
      const platforms = data.platforms
        .split(', ')
        .map(p => p.toLowerCase())
        .filter(p => ['x', 'linkedin', 'facebook', 'threads'].includes(p)) as ('x' | 'linkedin' | 'facebook' | 'threads')[]

      // Parse hashtags
      const hashtags = data.hashtags
        ? data.hashtags.split(',').map(h => h.trim()).filter(h => h.length > 0)
        : []

      // Build content object conditionally
      const content: ScheduledPost['content'] = {
        text: data.content
      }
      
      if (hashtags.length > 0) {
        content.hashtags = hashtags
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

