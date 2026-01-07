"use client"

import React from 'react'
import { ActionDialog, FormField } from '@/components/ui/action-dialog'
import { DatabaseService } from '@/services/database-service'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Workspace } from '@/types/database'
import { FORM_CONSTANTS } from '@/components/forms/shared/form-constants'
import { Button } from '@/components/ui/button'
import { Trash2, Loader2 } from 'lucide-react'
import Image from 'next/image'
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
import { useTranslations } from 'next-intl'

interface UpdateWorkspaceDialogProps {
  trigger: React.ReactNode
  workspace: Workspace
  onSuccess?: () => void
}

export function UpdateWorkspaceDialog({ trigger, workspace, onSuccess }: UpdateWorkspaceDialogProps) {
  const { user } = useAuth()
  const { refreshData, workspaces } = useWorkspace()
  const router = useRouter()
  const tToasts = useTranslations('toasts.common')
  const [showDeleteDialog, setShowDeleteDialog] = React.useState(false)
  const [isDeleting, setIsDeleting] = React.useState(false)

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
      const updateData: { name: string } = {
        name: data.name
      }
      
      await DatabaseService.updateWorkspace(workspace.id, updateData)
      
      toast.success(tToasts('workspaceUpdated'))
      onSuccess?.()
    } catch (error) {
      console.error('Error updating workspace:', error)
      toast.error('Failed to update workspace. Please try again.')
    }
  }

  const handleDeleteWorkspace = async () => {
    if (!user?.uid) {
      toast.error(tToasts('mustBeLoggedInToDeleteWorkspace'))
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
      
      toast.success(tToasts('workspaceDeleted'))
      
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
      toast.error(tToasts('failedDeleteWorkspace'))
    } finally {
      setIsDeleting(false)
      setShowDeleteDialog(false)
    }
  }

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const handleDialogOpenChange = (_open: boolean) => {
    // Form will reset automatically via ActionDialog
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
        onOpenChange={handleDialogOpenChange}
        footer={({ handleSubmit: submit, canSubmit, isLoading, setDialogOpen }) => {
          // eslint-disable-next-line @typescript-eslint/no-unused-vars
          void setDialogOpen; // Required by ActionDialog interface but not used
          return (
            <div className="w-full space-y-4 -mt-4">
              {/* Action Buttons */}
              <div className="flex justify-between items-center pt-1">
                <Button 
                  type="button"
                  variant="outline" 
                  onClick={() => setShowDeleteDialog(true)} 
                  className="bg-white dark:bg-[#2a2a2a] border-gray-300 dark:border-palette-cream/10 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 px-6 shadow-sm"
                  disabled={isLoading}
                >
                  <Trash2 className="w-4 h-4 mr-2" />
                  Delete
                </Button>
                <Button 
                  type="button"
                  onClick={submit} 
                  className="bg-palette-navy text-white hover:bg-palette-navy/90 gap-2 px-6 shadow-sm"
                  disabled={!canSubmit || isLoading}
                >
                  {isLoading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Updating...
                    </>
                  ) : (
                    <>
                      Update
                      <Image 
                        src="/logo.svg" 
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
          )
        }}
      />

    {/* Delete Workspace Confirmation Dialog */}
    <AlertDialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
      <AlertDialogContent className="bg-white dark:bg-[#2a2a2a] border border-gray-300 dark:border-palette-cream/10">
        <AlertDialogHeader>
          <AlertDialogTitle className="text-palette-navy dark:text-palette-cream">Delete Workspace</AlertDialogTitle>
          <AlertDialogDescription className="space-y-4 text-left text-gray-600 dark:text-palette-cream/70">
            <p className="text-base leading-relaxed">
              Are you absolutely sure you want to delete <span className="font-semibold">{workspace.name}</span>?
            </p>
            <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800/50 rounded-lg p-4">
              <p className="font-semibold text-sm text-red-900 dark:text-red-300 mb-3">This action will permanently:</p>
              <ul className="space-y-2 text-sm text-red-800 dark:text-red-300">
                <li className="flex items-start gap-2">
                  <span className="text-red-600 dark:text-red-400 mt-0.5">•</span>
                  <span>Delete the workspace and all its data</span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-red-600 dark:text-red-400 mt-0.5">•</span>
                  <span>Remove all campaigns and posts in this workspace</span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-red-600 dark:text-red-400 mt-0.5">•</span>
                  <span>Remove all workspace settings and configurations</span>
                </li>
              </ul>
            </div>
            <p className="font-semibold text-red-600 dark:text-red-400 text-center py-2 bg-red-50 dark:bg-red-900/20 rounded-md border border-red-200 dark:border-red-800/50">
              ⚠️ This action cannot be undone
            </p>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="gap-3 mt-6">
          <AlertDialogCancel 
            className="bg-white dark:bg-[#2a2a2a] border-palette-navy/20 dark:border-palette-cream/10 text-palette-navy dark:text-palette-cream hover:bg-gray-50 dark:hover:bg-[#2a2a2a]/50"
            disabled={isDeleting}
          >
            Cancel
          </AlertDialogCancel>
          <AlertDialogAction 
            onClick={handleDeleteWorkspace}
            className="bg-red-600 text-white hover:bg-red-700 dark:hover:bg-red-600/90"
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
