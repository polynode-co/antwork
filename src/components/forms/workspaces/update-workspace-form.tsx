"use client"

import React from 'react'
import { ActionDialog, FormField } from '@/components/ui/action-dialog'
import { DatabaseService } from '@/services/database-service'
import { StorageService } from '@/services/storage-service'
import { useAuth } from '@/components/auth/auth-context'
import { toast } from 'sonner'
import { Workspace } from '@/types/database'
import { FORM_CONSTANTS } from '@/components/forms/shared/form-constants'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { Camera, Upload, Trash2 } from 'lucide-react'

interface UpdateWorkspaceDialogProps {
  trigger: React.ReactNode
  workspace: Workspace
  onSuccess?: () => void
}

export function UpdateWorkspaceDialog({ trigger, workspace, onSuccess }: UpdateWorkspaceDialogProps) {
  const { user } = useAuth()
  const [logoPreview, setLogoPreview] = React.useState<string | null>(workspace.logoUrl || null)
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
      label: 'Workspace Name',
      type: 'text',
      placeholder: 'Enter workspace name',
      required: true,
      maxLength: FORM_CONSTANTS.MAX_LENGTHS.WORKSPACE_NAME,
      defaultValue: workspace.name
    }
  ]

  const handleSubmit = async (data: Record<string, string>) => {
    if (!user?.uid) {
      toast.error('You must be logged in to update a workspace')
      return
    }

    try {
      const updateData: { name: string; logoUrl?: string } = {
        name: data.name
      }
      
      // Handle logo deletion
      if (shouldDeleteLogo && workspace.logoUrl) {
        // Delete from storage
        await StorageService.deleteWorkspaceLogo(workspace.logoUrl)
        // Set logoUrl to empty string to remove it from the database (will be converted to deleteField in service)
        updateData.logoUrl = ''
      }
      // Upload new logo if provided
      else if (selectedFile) {
        // Delete old logo if it exists
        if (workspace.logoUrl) {
          await StorageService.deleteWorkspaceLogo(workspace.logoUrl)
        }
        
        // Upload new logo
        updateData.logoUrl = await StorageService.uploadWorkspaceLogo(workspace.id, selectedFile)
      }
      
      await DatabaseService.updateWorkspace(workspace.id, updateData)
      
      // Reset states
      setShouldDeleteLogo(false)
      setSelectedFile(null)
      
      toast.success('Workspace updated successfully!')
      onSuccess?.()
    } catch (error) {
      console.error('Error updating workspace:', error)
      toast.error('Failed to update workspace. Please try again.')
    }
  }

  return (
    <ActionDialog
      trigger={trigger}
      title="Update Workspace"
      description="Update your workspace's information."
      fields={fields}
      onSubmit={handleSubmit}
      submitLabel="Update Workspace"
      footer={({ handleSubmit: submit, canSubmit, isLoading, setDialogOpen }) => (
        <div className="w-full space-y-4">
          {/* Avatar Section */}
          <div className="flex flex-col items-center gap-3 pb-4 border-b border-palette-navy/10">
            <label className="text-sm font-medium text-palette-navy">Workspace Logo</label>
            <div className="relative">
              <Avatar className="w-24 h-24 border-2 border-palette-navy/20">
                <AvatarImage src={logoPreview || undefined} alt="Workspace logo" />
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
                id="workspace-logo-update"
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
                'Update Workspace'
              )}
            </Button>
          </div>
        </div>
      )}
    />
  )
}
