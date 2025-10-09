"use client"

import React from 'react'
import { ActionDialog, FormField } from '@/components/ui/action-dialog'
import { DatabaseService } from '@/services/database-service'
import { useAuth } from '@/components/auth/auth-context'
import { toast } from 'sonner'
import { Team } from '@/types/database'
import { FORM_CONSTANTS } from '@/components/forms/shared/form-constants'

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
      maxLength: FORM_CONSTANTS.MAX_LENGTHS.TEAM_NAME,
      defaultValue: team.name
    },
    {
      name: 'description',
      label: 'Description',
      type: 'textarea',
      placeholder: 'Describe your team or business',
      rows: 3,
      maxLength: FORM_CONSTANTS.MAX_LENGTHS.DESCRIPTION,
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

