"use client"

import React from 'react'
import { ActionDialog, FormField } from '@/components/ui/action-dialog'
import { DatabaseService } from '@/services/database-service'
import { StorageService } from '@/services/storage-service'
import { useAuth } from '@/components/auth/auth-context'
import { useProject } from '@/contexts/project-context'
import { toast } from 'sonner'
import { FORM_CONSTANTS } from '@/components/forms/shared/form-constants'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { Camera, Upload, Trash2 } from 'lucide-react'
import Image from 'next/image'
import { CreateProjectDialog } from '@/components/forms/projects/create-project-form'

interface CreateTeamDialogProps {
  trigger: React.ReactNode
  onSuccess?: () => void
}

export function CreateTeamDialog({ trigger, onSuccess }: CreateTeamDialogProps) {
  const { user } = useAuth()
  const { refreshData } = useProject()
  const [logoPreview, setLogoPreview] = React.useState<string | null>(null)
  const [selectedFile, setSelectedFile] = React.useState<File | null>(null)
  const [isProjectDialogOpen, setIsProjectDialogOpen] = React.useState(false)
  const [createdTeamId, setCreatedTeamId] = React.useState<string | null>(null)
  const fileInputRef = React.useRef<HTMLInputElement>(null)

  const handleFileSelect = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (file) {
      setSelectedFile(file)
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
    if (fileInputRef.current) {
      fileInputRef.current.value = ''
    }
  }

  const handleProjectCreated = async () => {
    setIsProjectDialogOpen(false)
    setCreatedTeamId(null)
  }

  const fields: FormField[] = [
    {
      name: 'name',
      label: 'Team Name',
      type: 'text',
      placeholder: 'Enter team name',
      required: true,
      maxLength: FORM_CONSTANTS.MAX_LENGTHS.TEAM_NAME
    }
  ]

  const handleSubmit = async (data: Record<string, string>) => {
    if (!user?.uid) {
      toast.error('You must be logged in to create a team')
      return
    }

    try {
      // Create team first
      const teamId = await DatabaseService.createTeam(user.uid, {
        name: data.name
      })
      
      // Upload logo if provided
      let logoUrl: string | undefined
      if (selectedFile) {
        logoUrl = await StorageService.uploadTeamLogo(teamId, selectedFile)
        
        // Update team with logo URL
        await DatabaseService.updateTeam(teamId, {
          logoUrl
        })
      }
      
      // Refresh data to include the new team
      await refreshData()
      
      // Reset logo state
      setLogoPreview(null)
      setSelectedFile(null)
      
      // Store team ID and open project creation dialog
      setCreatedTeamId(teamId)
      setIsProjectDialogOpen(true)
      
      toast.success('Team created successfully!')
      onSuccess?.()
    } catch (error) {
      console.error('Error creating team:', error)
      toast.error('Failed to create team. Please try again.')
    }
  }

  return (
    <>
      <ActionDialog
        trigger={trigger}
        title="Create New Team"
        description="Create a new team to organize your projects and campaigns."
        fields={fields}
        onSubmit={handleSubmit}
        submitLabel="Create Team"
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
                  id="team-logo-upload"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => fileInputRef.current?.click()}
                  className="bg-palette-cream border-palette-navy/20 text-palette-navy hover:bg-palette-cream/80"
                >
                  <Upload className="w-4 h-4 mr-2" />
                  Upload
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
                    Creating...
                  </>
                ) : (
                  <>
                    Create Team
                    <Image 
                      src="/logo.png" 
                      alt="Antwork Logo" 
                      width={16} 
                      height={16}
                      className="object-contain"
                    />
                  </>
                )}
              </Button>
            </div>
          </div>
        )}
      />
      
      {/* Project Creation Dialog */}
      {createdTeamId && (
        <CreateProjectDialog
          teamId={createdTeamId}
          onSuccess={handleProjectCreated}
          open={isProjectDialogOpen}
          onOpenChange={setIsProjectDialogOpen}
          trigger={<div />}
        />
      )}
    </>
  )
}

