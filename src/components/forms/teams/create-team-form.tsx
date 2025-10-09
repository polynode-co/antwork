"use client"

import React from 'react'
import { ActionDialog, FormField } from '@/components/ui/action-dialog'
import { DatabaseService } from '@/services/database-service'
import { useAuth } from '@/components/auth/auth-context'
import { toast } from 'sonner'
import { FORM_CONSTANTS } from '@/components/forms/shared/form-constants'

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
      maxLength: FORM_CONSTANTS.MAX_LENGTHS.TEAM_NAME
    },
    {
      name: 'description',
      label: 'Description',
      type: 'textarea',
      placeholder: 'Describe your team or business',
      rows: 3,
      maxLength: FORM_CONSTANTS.MAX_LENGTHS.DESCRIPTION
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

