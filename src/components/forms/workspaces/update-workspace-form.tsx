"use client"

import React from 'react'
import { ActionDialog, FormField } from '@/components/ui/action-dialog'
import { DatabaseService } from '@/services/database-service'
import { StorageService } from '@/services/storage-service'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Workspace } from '@/types/database'
import { FORM_CONSTANTS } from '@/components/forms/shared/form-constants'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { Camera, Upload, Trash2 } from 'lucide-react'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'

interface UpdateWorkspaceDialogProps {
  trigger: React.ReactNode
  workspace: Workspace
  onSuccess?: () => void
}

export function UpdateWorkspaceDialog({ trigger, workspace, onSuccess }: UpdateWorkspaceDialogProps) {
  const { user } = useAuth()
  const { refreshData, workspaces } = useWorkspace()
  const router = useRouter()
  const [logoPreview, setLogoPreview] = React.useState<string | null>(workspace.logoUrl || null)
  const [selectedFile, setSelectedFile] = React.useState<File | null>(null)
  const [shouldDeleteLogo, setShouldDeleteLogo] = React.useState(false)
  const [showDeleteDialog, setShowDeleteDialog] = React.useState(false)
  const [isDeleting, setIsDeleting] = React.useState(false)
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

  const handleDeleteWorkspace = async () => {
    if (!user?.uid) {
      toast.error('You must be logged in to delete a workspace')
      return
    }

    try {
      setIsDeleting(true)
      
      // Call the API route to delete the workspace
      const response = await fetch(`/api/workspace/${workspace.id}?userId=${user.uid}`, {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
        },
      })

      if (!response.ok) {
        const errorData = await response.json()
        throw new Error(errorData.error || 'Failed to delete workspace')
      }
      
      // Refresh workspace data
      await refreshData()
      
      toast.success('Workspace deleted successfully!')
      
      // Find another workspace to redirect to
      const remainingWorkspaces = workspaces.filter(w => w.id !== workspace.id)
      
      if (remainingWorkspaces.length > 0) {
        // Redirect to the first remaining workspace
        const nextWorkspace = remainingWorkspaces[0]
        router.push(`/workspace/${nextWorkspace.id}/dashboard`)
      } else {
        // No workspaces left, redirect to home
        router.push('/home')
      }
      
      onSuccess?.()
    } catch (error) {
      console.error('Error deleting workspace:', error)
      toast.error('Failed to delete workspace. Please try again.')
    } finally {
      setIsDeleting(false)
      setShowDeleteDialog(false)
    }
  }

  return (
    <>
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
          <div className="flex justify-between items-center">
            <Button 
              type="button"
              variant="outline" 
              onClick={() => setShowDeleteDialog(true)} 
              className="bg-red-50 border-red-200 text-red-600 hover:bg-red-100 px-6"
              disabled={isLoading}
            >
              <Trash2 className="w-4 h-4 mr-2" />
              Delete Workspace
            </Button>
            <div className="flex gap-3">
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
        </div>
      )}
    />

    {/* Delete Workspace Confirmation Dialog */}
    <AlertDialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
      <AlertDialogContent className="bg-white border-gray-200">
        <AlertDialogHeader>
          <AlertDialogTitle>Delete Workspace</AlertDialogTitle>
          <AlertDialogDescription className="space-y-4 text-left">
            <p className="text-base text-gray-700 leading-relaxed">
              Are you absolutely sure you want to delete <span className="font-semibold">{workspace.name}</span>?
            </p>
            <div className="bg-red-50 border border-red-200 rounded-lg p-4">
              <p className="font-semibold text-sm text-red-900 mb-3">This action will permanently:</p>
              <ul className="space-y-2 text-sm text-red-800">
                <li className="flex items-start gap-2">
                  <span className="text-red-600 mt-0.5">•</span>
                  <span>Delete the workspace and all its data</span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-red-600 mt-0.5">•</span>
                  <span>Remove all campaigns and posts in this workspace</span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-red-600 mt-0.5">•</span>
                  <span>Delete the workspace logo and any uploaded files</span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-red-600 mt-0.5">•</span>
                  <span>Remove all workspace settings and configurations</span>
                </li>
              </ul>
            </div>
            <p className="font-semibold text-red-600 text-center py-2 bg-red-50 rounded-md border border-red-200">
              ⚠️ This action cannot be undone
            </p>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="gap-3 mt-6">
          <AlertDialogCancel 
            className="bg-palette-cream border-palette-navy/20 text-palette-navy hover:bg-palette-cream/80"
            disabled={isDeleting}
          >
            Cancel
          </AlertDialogCancel>
          <AlertDialogAction 
            onClick={handleDeleteWorkspace}
            className="bg-red-600 text-white hover:bg-red-700"
            disabled={isDeleting}
          >
            {isDeleting ? (
              <>
                <span className="animate-spin mr-2">⏳</span>
                Deleting...
              </>
            ) : (
              'Delete Workspace'
            )}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </>
  )
}
