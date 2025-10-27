"use client"

import React from 'react'
import { ActionDialog, FormField } from '@/components/ui/action-dialog'
import { DatabaseService } from '@/services/database-service'
import { useAuth } from '@/components/auth/auth-context'
import { toast } from 'sonner'
import { Campaign } from '@/types/database'
import { FORM_CONSTANTS } from '@/components/forms/shared/form-constants'

interface UpdateCampaignDialogProps {
  trigger: React.ReactNode
  campaign: Campaign
  onSuccess?: () => void
  open?: boolean
  onOpenChange?: (open: boolean) => void
}

export function UpdateCampaignDialog({ trigger, campaign, onSuccess, open, onOpenChange }: UpdateCampaignDialogProps) {
  const { user } = useAuth()

  const fields: FormField[] = [
    {
      name: 'name',
      label: 'Campaign Name',
      type: 'text',
      placeholder: 'Enter campaign name',
      required: true,
      maxLength: FORM_CONSTANTS.MAX_LENGTHS.CAMPAIGN_NAME,
      defaultValue: campaign.name
    },
    {
      name: 'description',
      label: 'Description',
      type: 'textarea',
      placeholder: 'Describe your campaign goals',
      rows: 3,
      maxLength: FORM_CONSTANTS.MAX_LENGTHS.DESCRIPTION,
      defaultValue: campaign.description || ''
    },
    {
      name: 'startDate',
      label: 'Start Date',
      type: 'date',
      required: true,
      defaultValue: campaign.startDate ? new Date(campaign.startDate).toISOString().split('T')[0] : ''
    },
    {
      name: 'endDate',
      label: 'End Date',
      type: 'date',
      required: true,
      defaultValue: campaign.endDate ? new Date(campaign.endDate).toISOString().split('T')[0] : ''
    },
    {
      name: 'postFrequency',
      label: 'Post Frequency',
      type: 'select',
      placeholder: 'Select frequency',
      required: true,
      options: [...FORM_CONSTANTS.POSTING_FREQUENCIES],
      defaultValue: campaign.postFrequency || 'daily'
    },
    {
      name: 'targetAudience',
      label: 'Target Audience',
      type: 'text',
      placeholder: 'e.g., Tech professionals, Small business owners',
      maxLength: 100,
      defaultValue: campaign.settings.targetAudience || ''
    },
    {
      name: 'contentTheme',
      label: 'Content Theme',
      type: 'text',
      placeholder: 'e.g., Industry insights, Educational content',
      maxLength: 100,
      defaultValue: campaign.settings.contentTheme || ''
    }
  ]

  const handleSubmit = async (data: Record<string, string>) => {
    if (!user?.uid) {
      toast.error('You must be logged in to update a campaign')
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

      await DatabaseService.updateCampaign(campaign.id, {
        name: data.name,
        description: data.description || undefined,
        startDate,
        endDate,
        postFrequency: data.postFrequency as Campaign['postFrequency'],
        settings: settings as Campaign['settings']
      })
      
      toast.success('Campaign updated successfully!')
      onSuccess?.()
    } catch (error) {
      console.error('Error updating campaign:', error)
      toast.error('Failed to update campaign. Please try again.')
    }
  }

  return (
    <ActionDialog
      trigger={trigger}
      title="Update Campaign"
      description="Update your campaign's information and settings."
      fields={fields}
      onSubmit={handleSubmit}
      submitLabel="Update Campaign"
      className="sm:max-w-2xl"
      open={open}
      onOpenChange={onOpenChange}
    />
  )
}

