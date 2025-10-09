"use client"

import React from 'react'
import { ActionDialog, FormField } from '@/components/ui/action-dialog'
import { DatabaseService } from '@/services/database-service'
import { useAuth } from '@/components/auth/auth-context'
import { toast } from 'sonner'
import { FORM_CONSTANTS } from '@/components/forms/shared/form-constants'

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
      maxLength: FORM_CONSTANTS.MAX_LENGTHS.PROJECT_NAME
    },
    {
      name: 'description',
      label: 'Description',
      type: 'textarea',
      placeholder: 'Describe your project',
      rows: 3,
      maxLength: FORM_CONSTANTS.MAX_LENGTHS.DESCRIPTION
    },
    {
      name: 'socialMediaConnections',
      label: 'Social Media Platforms',
      type: 'multi-select',
      placeholder: 'Select platforms',
      multiSelectOptions: [...FORM_CONSTANTS.PLATFORMS]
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

