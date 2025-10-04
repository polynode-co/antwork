"use client"

import React from 'react'
import { ActionDialog, FormField } from '@/components/ui/action-dialog'
import { DatabaseService } from '@/services/database-service'
import { useAuth } from '@/components/auth/auth-context'
import { toast } from 'sonner'

interface CreateTeamDialogProps {
  trigger: React.ReactNode
  onSuccess?: () => void
}

export function CreateTeamDialog({ trigger, onSuccess }: CreateTeamDialogProps) {
  const { user } = useAuth()

  const fields: FormField[] = [
    {
      name: 'name',
      label: 'Team Name',
      type: 'text',
      placeholder: 'Enter team name',
      required: true,
      maxLength: 50
    },
    {
      name: 'description',
      label: 'Description',
      type: 'textarea',
      placeholder: 'Describe your team or business',
      rows: 3,
      maxLength: 200
    }
  ]

  const handleSubmit = async (data: Record<string, string>) => {
    if (!user?.uid) {
      toast.error('You must be logged in to create a team')
      return
    }

    try {
      await DatabaseService.createTeam(user.uid, {
        name: data.name,
        description: data.description || undefined
      })
      
      toast.success('Team created successfully!')
      onSuccess?.()
    } catch (error) {
      console.error('Error creating team:', error)
      toast.error('Failed to create team. Please try again.')
    }
  }

  return (
    <ActionDialog
      trigger={trigger}
      title="Create New Team"
      description="Create a new team to organize your projects and campaigns."
      fields={fields}
      onSubmit={handleSubmit}
      submitLabel="Create Team"
    />
  )
}

interface CreateProjectDialogProps {
  trigger: React.ReactNode
  teamId: string
  onSuccess?: () => void
}

export function CreateProjectDialog({ trigger, teamId, onSuccess }: CreateProjectDialogProps) {
  const { user } = useAuth()

  const fields: FormField[] = [
    {
      name: 'name',
      label: 'Project Name',
      type: 'text',
      placeholder: 'Enter project name',
      required: true,
      maxLength: 50
    },
    {
      name: 'description',
      label: 'Description',
      type: 'textarea',
      placeholder: 'Describe your project',
      rows: 3,
      maxLength: 200
    },
    {
      name: 'socialMediaConnections',
      label: 'Social Media Platforms',
      type: 'multi-select',
      placeholder: 'Select platforms',
      multiSelectOptions: ['Twitter', 'LinkedIn', 'Instagram', 'Facebook', 'TikTok']
    }
  ]

  const handleSubmit = async (data: Record<string, string>) => {
    if (!user?.uid) {
      toast.error('You must be logged in to create a project')
      return
    }

    try {
      // Parse social media connections
      const socialConnections = data.socialMediaConnections 
        ? data.socialMediaConnections.split(', ').reduce((acc, platform) => {
            const normalizedPlatform = platform.toLowerCase()
            if (['twitter', 'linkedin', 'instagram', 'facebook', 'tiktok'].includes(normalizedPlatform)) {
              acc[normalizedPlatform] = true
            }
            return acc
          }, {} as Record<string, boolean>)
        : {}

      await DatabaseService.createProject(user.uid, {
        name: data.name,
        description: data.description || undefined,
        teamId,
        settings: {
          socialMediaConnections: {
            twitter: socialConnections.twitter || false,
            linkedin: socialConnections.linkedin || false,
            instagram: socialConnections.instagram || false,
            facebook: socialConnections.facebook || false,
            tiktok: socialConnections.tiktok || false
          }
        }
      })
      
      toast.success('Project created successfully!')
      onSuccess?.()
    } catch (error) {
      console.error('Error creating project:', error)
      toast.error('Failed to create project. Please try again.')
    }
  }

  return (
    <ActionDialog
      trigger={trigger}
      title="Create New Project"
      description="Create a new project to organize your social media campaigns."
      fields={fields}
      onSubmit={handleSubmit}
      submitLabel="Create Project"
    />
  )
}

interface CreateCampaignDialogProps {
  trigger: React.ReactNode
  projectId: string
  onSuccess?: () => void
}

export function CreateCampaignDialog({ trigger, projectId, onSuccess }: CreateCampaignDialogProps) {
  const { user } = useAuth()

  const fields: FormField[] = [
    {
      name: 'name',
      label: 'Campaign Name',
      type: 'text',
      placeholder: 'Enter campaign name',
      required: true,
      maxLength: 50
    },
    {
      name: 'description',
      label: 'Description',
      type: 'textarea',
      placeholder: 'Describe your campaign goals',
      rows: 3,
      maxLength: 200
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
    },
    {
      name: 'postingFrequency',
      label: 'Posting Frequency',
      type: 'select',
      placeholder: 'Select frequency',
      options: [
        { value: 'daily', label: 'Daily' },
        { value: 'weekly', label: 'Weekly' },
        { value: 'custom', label: 'Custom Schedule' }
      ]
    }
  ]

  const handleSubmit = async (data: Record<string, string>) => {
    if (!user?.uid) {
      toast.error('You must be logged in to create a campaign')
      return
    }

    try {
      // Build settings object with only defined values
      const settings: any = {
        postingFrequency: (data.postingFrequency as 'daily' | 'weekly' | 'custom') || 'daily'
      }
      
      if (data.targetAudience && data.targetAudience.trim()) {
        settings.targetAudience = data.targetAudience.trim()
      }
      
      if (data.contentTheme && data.contentTheme.trim()) {
        settings.contentTheme = data.contentTheme.trim()
      }

      await DatabaseService.createCampaign(user.uid, {
        name: data.name,
        description: data.description || undefined,
        projectId,
        settings
      })
      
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

interface CreatePostDialogProps {
  trigger: React.ReactNode
  campaignId: string
  onSuccess?: () => void
}

export function CreatePostDialog({ trigger, campaignId, onSuccess }: CreatePostDialogProps) {
  const { user } = useAuth()

  const fields: FormField[] = [
    {
      name: 'content',
      label: 'Post Content',
      type: 'textarea',
      placeholder: 'Write your post content...',
      required: true,
      rows: 4,
      maxLength: 500
    },
    {
      name: 'scheduledDate',
      label: 'Scheduled Date',
      type: 'date',
      placeholder: 'Select date',
      required: true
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
      type: 'multi-select',
      placeholder: 'Select platforms',
      required: true,
      multiSelectOptions: ['Twitter', 'LinkedIn', 'Instagram', 'Facebook', 'TikTok']
    },
    {
      name: 'hashtags',
      label: 'Hashtags',
      type: 'text',
      placeholder: 'e.g., #ai #startup #tech (comma-separated)',
      maxLength: 200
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
        .filter(p => ['twitter', 'linkedin', 'instagram', 'facebook', 'tiktok'].includes(p)) as ('twitter' | 'linkedin' | 'instagram' | 'facebook' | 'tiktok')[]

      // Parse hashtags
      const hashtags = data.hashtags
        ? data.hashtags.split(',').map(h => h.trim()).filter(h => h.length > 0)
        : []

      // Build content object conditionally
      const content: any = {
        text: data.content
      }
      
      if (hashtags.length > 0) {
        content.hashtags = hashtags
      }

      await DatabaseService.createScheduledPost(user.uid, {
        campaignId,
        content,
        scheduledFor: scheduledDate,
        platforms
      })
      
      toast.success('Post scheduled successfully!')
      onSuccess?.()
    } catch (error) {
      console.error('Error creating post:', error)
      toast.error('Failed to schedule post. Please try again.')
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
    />
  )
}
