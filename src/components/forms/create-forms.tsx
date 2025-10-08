"use client"

import React, { useState } from 'react'
import { ActionDialog, FormField } from '@/components/ui/action-dialog'
import { DatabaseService } from '@/services/database-service'
import { useAuth } from '@/components/auth/auth-context'
import { toast } from 'sonner'
import { Team, Project, Campaign, ScheduledPost } from '@/types/database'
import { DeletePostButton } from './action-forms'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { SocialConnectionsSettings } from './social-connections-settings'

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

interface UpdateTeamDialogProps {
  trigger: React.ReactNode
  team: Team
  onSuccess?: () => void
}

export function UpdateTeamDialog({ trigger, team, onSuccess }: UpdateTeamDialogProps) {
  const { user } = useAuth()

  const fields: FormField[] = [
    {
      name: 'name',
      label: 'Team Name',
      type: 'text',
      placeholder: 'Enter team name',
      required: true,
      maxLength: 50,
      defaultValue: team.name
    },
    {
      name: 'description',
      label: 'Description',
      type: 'textarea',
      placeholder: 'Describe your team or business',
      rows: 3,
      maxLength: 200,
      defaultValue: team.description || ''
    }
  ]

  const handleSubmit = async (data: Record<string, string>) => {
    if (!user?.uid) {
      toast.error('You must be logged in to update a team')
      return
    }

    try {
      await DatabaseService.updateTeam(team.id, {
        name: data.name,
        description: data.description || undefined
      })
      
      toast.success('Team updated successfully!')
      onSuccess?.()
    } catch (error) {
      console.error('Error updating team:', error)
      toast.error('Failed to update team. Please try again.')
    }
  }

  return (
    <ActionDialog
      trigger={trigger}
      title="Update Team"
      description="Update your team's information."
      fields={fields}
      onSubmit={handleSubmit}
      submitLabel="Update Team"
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
      multiSelectOptions: ['X', 'LinkedIn', 'Instagram', 'Facebook', 'TikTok']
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
            if (['x', 'linkedin', 'instagram', 'facebook', 'tiktok'].includes(normalizedPlatform)) {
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
            x: socialConnections.x || false,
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

interface UpdateProjectDialogProps {
  trigger: React.ReactNode
  project: Project
  onSuccess?: () => void
}

export function UpdateProjectDialog({ trigger, project, onSuccess }: UpdateProjectDialogProps) {
  const { user } = useAuth()
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [formData, setFormData] = useState({
    name: project.name,
    description: project.description || '',
  })

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()

    if (!user?.uid) {
      toast.error('You must be logged in to update a project')
      return
    }

    setLoading(true)
    try {
      await DatabaseService.updateProject(project.id, {
        name: formData.name,
        description: formData.description || undefined,
        settings: project.settings, // Keep existing settings
      })

      toast.success('Project updated successfully!')
      onSuccess?.()
    } catch (error) {
      console.error('Error updating project:', error)
      toast.error('Failed to update project. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto bg-white border-2 border-gray-300">
        <DialogHeader>
          <DialogTitle>Project Settings</DialogTitle>
          <DialogDescription>
            Update your project information and connect social media accounts
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-6">
          {/* General Settings */}
          <div className="space-y-4">
            <h3 className="text-lg font-semibold">General Information</h3>
            
            <div className="space-y-2">
              <Label htmlFor="name">Project Name</Label>
              <Input
                id="name"
                value={formData.name}
                onChange={(e) =>
                  setFormData({ ...formData, name: e.target.value })
                }
                placeholder="Enter project name"
                required
                maxLength={50}
                className="border-gray-300"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="description">Description</Label>
              <Textarea
                id="description"
                value={formData.description}
                onChange={(e) =>
                  setFormData({ ...formData, description: e.target.value })
                }
                placeholder="Describe your project"
                rows={3}
                maxLength={200}
                className="border-gray-300 focus:border-black focus:ring-0"
              />
            </div>
          </div>

          {/* Social Connections */}
          <div className="pt-4 border-t border-gray-200">
            <SocialConnectionsSettings
              projectId={project.id}
              currentConnections={project.settings.socialMediaConnections}
              selectedAccounts={project.settings.selectedSocialAccounts}
            />
          </div>

          {/* Actions */}
          <div className="flex justify-end gap-2 pt-4 border-t border-gray-200">
            <Button
              type="button"
              variant="outline"
              onClick={() => setOpen(false)}
              className="border-gray-300 hover:bg-gray-50"
            >
              Close
            </Button>
            <Button 
              type="submit" 
              disabled={loading}
              className="bg-black text-white hover:bg-gray-800"
            >
              {loading ? 'Saving...' : 'Save Changes'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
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
      const settings: Record<string, unknown> = {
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
        settings: settings as Campaign['settings']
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

interface UpdateCampaignDialogProps {
  trigger: React.ReactNode
  campaign: Campaign
  onSuccess?: () => void
}

export function UpdateCampaignDialog({ trigger, campaign, onSuccess }: UpdateCampaignDialogProps) {
  const { user } = useAuth()

  const fields: FormField[] = [
    {
      name: 'name',
      label: 'Campaign Name',
      type: 'text',
      placeholder: 'Enter campaign name',
      required: true,
      maxLength: 50,
      defaultValue: campaign.name
    },
    {
      name: 'description',
      label: 'Description',
      type: 'textarea',
      placeholder: 'Describe your campaign goals',
      rows: 3,
      maxLength: 200,
      defaultValue: campaign.description || ''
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
      ],
      defaultValue: campaign.settings.postingFrequency || 'daily'
    }
  ]

  const handleSubmit = async (data: Record<string, string>) => {
    if (!user?.uid) {
      toast.error('You must be logged in to update a campaign')
      return
    }

    try {
      // Build settings object with only defined values
      const settings: Record<string, unknown> = {
        postingFrequency: (data.postingFrequency as 'daily' | 'weekly' | 'custom') || 'daily'
      }
      
      if (data.targetAudience && data.targetAudience.trim()) {
        settings.targetAudience = data.targetAudience.trim()
      }
      
      if (data.contentTheme && data.contentTheme.trim()) {
        settings.contentTheme = data.contentTheme.trim()
      }

      await DatabaseService.updateCampaign(campaign.id, {
        name: data.name,
        description: data.description || undefined,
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
      multiSelectOptions: ['X', 'LinkedIn', 'Instagram', 'Facebook', 'TikTok']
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
        .filter(p => ['x', 'linkedin', 'instagram', 'facebook', 'tiktok'].includes(p)) as ('x' | 'linkedin' | 'instagram' | 'facebook' | 'tiktok')[]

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
          campaignId,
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
    />
  )
}

interface UpdatePostDialogProps {
  trigger: React.ReactNode
  post: ScheduledPost
  onSuccess?: () => void
}

export function UpdatePostDialog({ trigger, post, onSuccess }: UpdatePostDialogProps) {
  const { user } = useAuth()
  const [isOpen, setIsOpen] = React.useState(false)

  // Format date and time from post.scheduledFor
  const formatDate = (date: Date) => {
    const year = date.getFullYear()
    const month = String(date.getMonth() + 1).padStart(2, '0')
    const day = String(date.getDate()).padStart(2, '0')
    return `${year}-${month}-${day}`
  }

  const formatTime = (date: Date) => {
    const hours = String(date.getHours()).padStart(2, '0')
    const minutes = String(date.getMinutes()).padStart(2, '0')
    return `${hours}:${minutes}`
  }

  // Get current platforms (capitalize first letter for display)
  const currentPlatforms = post.platforms.map(p => p.charAt(0).toUpperCase() + p.slice(1))

  const fields: FormField[] = [
    {
      name: 'content',
      label: 'Post Content',
      type: 'textarea',
      placeholder: 'Write your post content...',
      required: true,
      rows: 4,
      maxLength: 500,
      defaultValue: post.content.text
    },
    {
      name: 'scheduledDate',
      label: 'Scheduled Date',
      type: 'date',
      placeholder: 'Select date',
      required: true,
      defaultValue: formatDate(post.scheduledFor)
    },
    {
      name: 'scheduledTime',
      label: 'Scheduled Time',
      type: 'time',
      placeholder: 'Select time',
      required: true,
      defaultValue: formatTime(post.scheduledFor)
    },
    {
      name: 'platforms',
      label: 'Platforms',
      type: 'multi-select',
      placeholder: 'Select platforms',
      required: true,
      multiSelectOptions: ['X', 'LinkedIn', 'Instagram', 'Facebook', 'TikTok'],
      defaultChips: currentPlatforms
    },
    {
      name: 'hashtags',
      label: 'Hashtags',
      type: 'text',
      placeholder: 'e.g., #ai #startup #tech (comma-separated)',
      maxLength: 200,
      defaultValue: post.content.hashtags?.join(', ') || ''
    }
  ]

  const handleSubmit = async (data: Record<string, string>) => {
    if (!user?.uid) {
      toast.error('You must be logged in to update a post')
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
        .filter(p => ['x', 'linkedin', 'instagram', 'facebook', 'tiktok'].includes(p)) as ('x' | 'linkedin' | 'instagram' | 'facebook' | 'tiktok')[]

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

      // Call the API to update the post and reschedule the Cloud Task
      const response = await fetch('/api/posts/update', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          postId: post.id,
          content,
          scheduledFor: scheduledDate.toISOString(),
          platforms
        }),
      })

      if (!response.ok) {
        const errorData = await response.json()
        throw new Error(errorData.error || 'Failed to update post')
      }

      const result = await response.json()
      console.log('Post updated:', result)
      
      toast.success('Post updated successfully!')
      onSuccess?.()
    } catch (error) {
      console.error('Error updating post:', error)
      toast.error(error instanceof Error ? error.message : 'Failed to update post. Please try again.')
    }
  }

  return (
    <ActionDialog
      trigger={trigger}
      title="Update Post"
      description="Update your scheduled social media post."
      fields={fields}
      onSubmit={handleSubmit}
      submitLabel="Update Post"
      open={isOpen}
      onOpenChange={setIsOpen}
      footer={({ handleSubmit: submitForm, canSubmit, isLoading, setDialogOpen }) => (
        <div className="flex gap-3 w-full">
          <DeletePostButton
            postId={post.id}
            postTitle={post.content.text.substring(0, 50)}
            onSuccess={() => {
              setDialogOpen(false)
              onSuccess?.()
            }}
          />
          <div className="flex gap-3 flex-1">
            <Button 
              type="button"
              variant="outline" 
              onClick={() => setDialogOpen(false)} 
              className="flex-1 bg-white border-gray-200 text-gray-700 hover:bg-gray-50"
              disabled={isLoading}
            >
              Cancel
            </Button>
            <Button 
              type="button"
              onClick={submitForm} 
              className="flex-1 bg-gray-900 text-white hover:bg-gray-800"
              disabled={!canSubmit || isLoading}
            >
              {isLoading ? 'Updating...' : 'Update Post'}
            </Button>
          </div>
        </div>
      )}
    />
  )
}
