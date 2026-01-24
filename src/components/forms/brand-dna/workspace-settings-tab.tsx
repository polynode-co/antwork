"use client"

import React from 'react'
import { Workspace } from '@/types/database'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Trash2, Loader2 } from 'lucide-react'
import { FORM_CONSTANTS } from '@/components/forms/shared/form-constants'

interface WorkspaceSettingsTabProps {
  workspace: Workspace
  workspaceName: string
  setWorkspaceName: (name: string) => void
  onUpdate: () => void
  onDelete: () => void
  isUpdating: boolean
}

export function WorkspaceSettingsTab({
  workspace,
  workspaceName,
  setWorkspaceName,
  onUpdate,
  onDelete,
  isUpdating
}: WorkspaceSettingsTabProps) {
  const hasChanges = workspaceName.trim() !== workspace.name

  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-lg font-semibold text-palette-navy dark:text-palette-cream mb-4">
          Workspace Information
        </h3>
        
        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="workspace-name" className="text-palette-navy dark:text-palette-cream">
              Workspace Name
            </Label>
            <Input
              id="workspace-name"
              type="text"
              value={workspaceName}
              onChange={(e) => setWorkspaceName(e.target.value)}
              placeholder="Enter workspace name"
              maxLength={FORM_CONSTANTS.MAX_LENGTHS.WORKSPACE_NAME}
              className="bg-white dark:bg-palette-dark-lighter border-gray-300 dark:border-palette-cream/10 text-palette-navy dark:text-palette-cream"
            />
          </div>

          <Button
            onClick={onUpdate}
            disabled={!hasChanges || isUpdating}
            className="bg-palette-navy text-white hover:bg-palette-navy/90 gap-2"
          >
            {isUpdating ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Updating...
              </>
            ) : (
              'Update Workspace'
            )}
          </Button>
        </div>
      </div>

      <div className="border-t border-gray-300 dark:border-palette-cream/10 pt-6">
        <h3 className="text-lg font-semibold text-red-600 dark:text-red-400 mb-4">
          Danger Zone
        </h3>
        
        <div className="space-y-4">
          <p className="text-sm text-gray-600 dark:text-palette-cream/70">
            Once you delete a workspace, there is no going back. Please be certain.
          </p>
          
          <Button
            onClick={onDelete}
            variant="outline"
            className="bg-white dark:bg-palette-dark-lighter border-gray-300 dark:border-palette-cream/10 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20"
          >
            <Trash2 className="w-4 h-4 mr-2" />
            Delete Workspace
          </Button>
        </div>
      </div>
    </div>
  )
}
