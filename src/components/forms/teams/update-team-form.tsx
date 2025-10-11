"use client"

import React from 'react'
import { ActionDialog, FormField } from '@/components/ui/action-dialog'
import { DatabaseService } from '@/services/database-service'
import { StorageService } from '@/services/storage-service'
import { useAuth } from '@/components/auth/auth-context'
import { toast } from 'sonner'
import { Team } from '@/types/database'
import { FORM_CONSTANTS } from '@/components/forms/shared/form-constants'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { Camera, Upload, Trash2 } from 'lucide-react'

interface UpdateTeamDialogProps {
  trigger: React.ReactNode
  team: Team
  onSuccess?: () => void
}

export function UpdateTeamDialog({ trigger, team, onSuccess }: UpdateTeamDialogProps) {
  const { user } = useAuth()
  const [logoPreview, setLogoPreview] = React.useState<string | null>(team.logoUrl || null)
  const [selectedFile, setSelectedFile] = React.useState<File | null>(null)
  const [shouldDeleteLogo, setShouldDeleteLogo] = React.useState(false)
  const fileInputRef = React.useRef<HTMLInputElement>(null)

  const handleFileSelect = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (file) {
      setSelectedFile(file)
      setShouldDeleteLogo(false) // Cancel any pending deletion
      const reader = new FileReader()
      reader.onloadend = () => {
        setLogoPreview(reader.result as string)
      }
      reader.readAsDataURL(file)
    }
  }

  const handleRemoveLogo = () => {
    setSelectedFile(null)
    setLogoPreview(null)
    setShouldDeleteLogo(true) // Mark for deletion
    if (fileInputRef.current) {
      fileInputRef.current.value = ''
    }
  }

  const fields: FormField[] = [
    {
      name: 'name',
      label: 'Team Name',
      type: 'text',
      placeholder: 'Enter team name',
      required: true,
      maxLength: FORM_CONSTANTS.MAX_LENGTHS.TEAM_NAME,
      defaultValue: team.name
    }
  ]

  const handleSubmit = async (data: Record<string, string>) => {
    if (!user?.uid) {
      toast.error('You must be logged in to update a team')
      return
    }

    try {
      const updateData: { name: string; logoUrl?: string } = {
        name: data.name
      }
      
      // Handle logo deletion
      if (shouldDeleteLogo && team.logoUrl) {
        // Delete from storage
        await StorageService.deleteTeamLogo(team.logoUrl)
        // Set logoUrl to empty string to remove it from the database (will be converted to deleteField in service)
        updateData.logoUrl = ''
      }
      // Upload new logo if provided
      else if (selectedFile) {
        // Delete old logo if it exists
        if (team.logoUrl) {
          await StorageService.deleteTeamLogo(team.logoUrl)
        }
        
        // Upload new logo
        updateData.logoUrl = await StorageService.uploadTeamLogo(team.id, selectedFile)
      }
      
      await DatabaseService.updateTeam(team.id, updateData)
      
      // Reset states
      setShouldDeleteLogo(false)
      setSelectedFile(null)
      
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
      footer={({ handleSubmit: submit, canSubmit, isLoading, setDialogOpen }) => (
        <div className="w-full space-y-4">
          {/* Avatar Section */}
          <div className="flex flex-col items-center gap-3 pb-4 border-b border-palette-navy/10">
            <label className="text-sm font-medium text-palette-navy">Team Logo</label>
            <div className="relative">
              <Avatar className="w-24 h-24 border-2 border-palette-navy/20">
                <AvatarImage src={logoPreview || undefined} alt="Team logo" />
                <AvatarFallback className="bg-palette-cream text-palette-navy text-2xl">
                  <Camera className="w-10 h-10 text-palette-navy/40" />
                </AvatarFallback>
              </Avatar>
            </div>
            <div className="flex gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleFileSelect}
                className="hidden"
                id="team-logo-update"
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => fileInputRef.current?.click()}
                className="bg-palette-cream border-palette-navy/20 text-palette-navy hover:bg-palette-cream/80"
              >
                <Upload className="w-4 h-4 mr-2" />
                {logoPreview ? 'Change' : 'Upload'}
              </Button>
              {logoPreview && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleRemoveLogo}
                  className="bg-palette-cream border-palette-navy/20 text-red-600 hover:bg-red-50"
                >
                  <Trash2 className="w-4 h-4 mr-2" />
                  Remove
                </Button>
              )}
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex justify-end gap-3">
            <Button 
              type="button"
              variant="outline" 
              onClick={() => setDialogOpen(false)} 
              className="bg-palette-cream border-palette-navy/20 text-palette-navy hover:bg-palette-cream/80 px-6"
              disabled={isLoading}
            >
              Cancel
            </Button>
            <Button 
              type="button"
              onClick={submit} 
              className="bg-palette-gold text-palette-navy hover:bg-palette-gold/90 gap-2 px-6"
              disabled={!canSubmit || isLoading}
            >
              {isLoading ? (
                <>
                  <span className="animate-spin">⏳</span>
                  Updating...
                </>
              ) : (
                'Update Team'
              )}
            </Button>
          </div>
        </div>
      )}
    />
  )
}

