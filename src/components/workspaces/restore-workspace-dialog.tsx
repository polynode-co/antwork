"use client"

import React, { useState, useEffect } from 'react'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { DatabaseService } from '@/services/database-service'
import { Workspace } from '@/types/database'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Loader2, RotateCcw } from 'lucide-react'

interface RestoreWorkspaceDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function RestoreWorkspaceDialog({ open, onOpenChange }: RestoreWorkspaceDialogProps) {
  const { user } = useAuth()
  const { refreshData } = useWorkspace()
  const t = useTranslations('toasts.common')
  const [deletedWorkspaces, setDeletedWorkspaces] = useState<Workspace[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [restoringId, setRestoringId] = useState<string | null>(null)

  useEffect(() => {
    if (!open || !user?.uid) return

    const loadDeletedWorkspaces = async () => {
      setIsLoading(true)
      try {
        const workspaces = await DatabaseService.getDeletedWorkspacesByUser(user.uid)
        setDeletedWorkspaces(workspaces)
      } catch (error) {
        console.error('Error loading deleted workspaces:', error)
      } finally {
        setIsLoading(false)
      }
    }

    loadDeletedWorkspaces()
  }, [open, user?.uid])

  const handleRestore = async (workspaceId: string) => {
    if (!user) return

    try {
      setRestoringId(workspaceId)
      const token = await user.getIdToken()
      const response = await fetch(`/api/workspace/${workspaceId}/restore`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
      })

      if (!response.ok) {
        const errorData = await response.json()
        throw new Error(errorData.error || 'Failed to restore workspace')
      }

      toast.success(t('workspaceRestored'))

      // Remove from local list
      setDeletedWorkspaces(prev => prev.filter(w => w.id !== workspaceId))

      // Refresh workspace data
      await refreshData()

      // Close dialog if no more deleted workspaces
      const remaining = deletedWorkspaces.filter(w => w.id !== workspaceId)
      if (remaining.length === 0) {
        onOpenChange(false)
      }
    } catch (error) {
      console.error('Error restoring workspace:', error)
      toast.error(t('failedRestoreWorkspace'))
    } finally {
      setRestoringId(null)
    }
  }

  const getDaysRemaining = (purgeAfter?: Date) => {
    if (!purgeAfter) return null
    const now = new Date()
    const diff = purgeAfter.getTime() - now.getTime()
    return Math.max(0, Math.ceil(diff / (1000 * 60 * 60 * 24)))
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md bg-white dark:bg-palette-dark border-gray-300 dark:border-border">
        <DialogHeader>
          <DialogTitle className="text-palette-navy dark:text-palette-cream">
            Restore Workspace
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4 mt-2">
          {isLoading ? (
            <div className="flex items-center justify-center py-8">
              <Loader2 className="w-6 h-6 animate-spin text-palette-navy dark:text-palette-cream" />
            </div>
          ) : deletedWorkspaces.length === 0 ? (
            <p className="text-sm text-gray-500 dark:text-palette-cream/60 text-center py-4">
              No deleted workspaces found.
            </p>
          ) : (
            deletedWorkspaces.map((workspace) => {
              const daysRemaining = getDaysRemaining(workspace.purgeAfter)
              return (
                <div
                  key={workspace.id}
                  className="flex items-center justify-between p-3 rounded-lg border border-gray-200 dark:border-border"
                >
                  <div className="flex-1 min-w-0 mr-3">
                    <p className="font-medium text-sm text-palette-navy dark:text-palette-cream truncate">
                      {workspace.name}
                    </p>
                    <p className="text-xs text-gray-500 dark:text-palette-cream/60">
                      {workspace.deletedAt
                        ? `Deleted ${new Date(workspace.deletedAt).toLocaleDateString()}`
                        : 'Deleted'}
                      {daysRemaining !== null && (
                        <span className="ml-1">
                          &middot; {daysRemaining} {daysRemaining === 1 ? 'day' : 'days'} remaining
                        </span>
                      )}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => handleRestore(workspace.id)}
                    disabled={restoringId !== null}
                    className="flex-shrink-0 gap-1.5 border-gray-300 dark:border-border text-palette-navy dark:text-palette-cream"
                  >
                    {restoringId === workspace.id ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <RotateCcw className="w-3.5 h-3.5" />
                    )}
                    Restore
                  </Button>
                </div>
              )
            })
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
