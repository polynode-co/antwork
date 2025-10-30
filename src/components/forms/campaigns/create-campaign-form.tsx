"use client"

import React from 'react'
import { ActionDialog, FormField } from '@/components/ui/action-dialog'
import { DatabaseService } from '@/services/database-service'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { toast } from 'sonner'
import { Campaign } from '@/types/database'
import { FORM_CONSTANTS } from '@/components/forms/shared/form-constants'

interface CreateCampaignDialogProps {
  trigger: React.ReactNode
  workspaceId: string
  onSuccess?: () => void
}

export function CreateCampaignDialog({ trigger, workspaceId, onSuccess }: CreateCampaignDialogProps) {
  const { user } = useAuth()
  const { refreshPosts, setCurrentCampaign } = useWorkspace()

  const fields: FormField[] = [
    {
      name: 'name',
      label: 'Campaign Name',
      type: 'text',
      placeholder: 'Enter campaign name',
      required: true,
      maxLength: FORM_CONSTANTS.MAX_LENGTHS.CAMPAIGN_NAME
    },
    {
      name: 'description',
      label: 'Description',
      type: 'textarea',
      placeholder: 'Describe your campaign goals',
      rows: 3,
      maxLength: FORM_CONSTANTS.MAX_LENGTHS.DESCRIPTION
    },
    {
      name: 'startDate',
      label: 'Start Date',
      type: 'date',
      required: true
    },
    {
      name: 'endDate',
      label: 'End Date',
      type: 'date',
      required: true
    },
    {
      name: 'postFrequency',
      label: 'Post Frequency',
      type: 'select',
      placeholder: 'Select frequency',
      required: true,
      options: [...FORM_CONSTANTS.POSTING_FREQUENCIES]
    },
    {
      name: 'targetAudience',
      label: 'Target Audience',
      type: 'text',
      placeholder: 'e.g., Tech professionals, Small business owners',
      maxLength: 100
    },
    {
      name: 'contentTheme',
      label: 'Content Theme',
      type: 'text',
      placeholder: 'e.g., Industry insights, Educational content',
      maxLength: 100
    }
  ]

  const handleSubmit = async (data: Record<string, string>) => {
    if (!user?.uid) {
      toast.error('You must be logged in to create a campaign')
      return
    }

    try {
      // Validate dates
      const startDate = new Date(data.startDate)
      const endDate = new Date(data.endDate)
      
      if (startDate >= endDate) {
        toast.error('End date must be after start date')
        return
      }

      // Build settings object with only defined values
      const settings: Record<string, unknown> = {}
      
      if (data.targetAudience && data.targetAudience.trim()) {
        settings.targetAudience = data.targetAudience.trim()
      }
      
      if (data.contentTheme && data.contentTheme.trim()) {
        settings.contentTheme = data.contentTheme.trim()
      }

      // Parse preferred time if provided
      if (data.preferredTime) {
        const [hours, minutes] = data.preferredTime.split(':')
        settings.preferredHour = parseInt(hours, 10)
        settings.preferredMinute = parseInt(minutes, 10)
      }

      const campaignId = await DatabaseService.createCampaign(user.uid, {
        name: data.name,
        description: data.description || undefined,
        workspaceId,
        startDate,
        endDate,
        postFrequency: data.postFrequency as Campaign['postFrequency'],
        settings: settings as Campaign['settings']
      })
      
      // Refresh campaigns to include the new campaign
      await refreshPosts()
      
      // Find and set the newly created campaign as current
      const newCampaign = await DatabaseService.getCampaign(campaignId)
      if (newCampaign) {
        setCurrentCampaign(newCampaign)
      }
      
      toast.success('Campaign created successfully!')
      onSuccess?.()
    } catch (error) {
      console.error('Error creating campaign:', error)
      toast.error('Failed to create campaign. Please try again.')
    }
  }

  return (
    <ActionDialog
      trigger={trigger}
      title="Create New Campaign"
      description="Create a new campaign to organize your social media posts."
      fields={fields}
      onSubmit={handleSubmit}
      submitLabel="Create Campaign"
    />
  )
}

