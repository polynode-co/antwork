"use client"

import React, { useState } from 'react'
import { DatabaseService } from '@/services/database-service'
import { useAuth } from '@/components/auth/auth-context'
import { toast } from 'sonner'
import { Project } from '@/types/database'
import { FORM_STYLES } from '@/components/forms/shared/form-styles'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { SocialConnectionsSettings } from '@/components/forms/social/social-connections-settings'
import Image from 'next/image'
import { Loader2 } from 'lucide-react'

interface UpdateProjectDialogProps {
  trigger?: React.ReactNode
  project: Project
  onSuccess?: () => void
  open?: boolean
  onOpenChange?: (open: boolean) => void
}

export function UpdateProjectDialog({ trigger, project, onSuccess, open: controlledOpen, onOpenChange }: UpdateProjectDialogProps) {
  const { user } = useAuth()
  const [internalOpen, setInternalOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [formData, setFormData] = useState({
    name: project.name,
    description: project.description || '',
  })

  const isControlled = controlledOpen !== undefined && onOpenChange !== undefined
  const dialogOpen = isControlled ? controlledOpen : internalOpen
  const setDialogOpen = isControlled ? onOpenChange : setInternalOpen

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()

    if (!user?.uid) {
      toast.error('You must be logged in to update a project')
      return
    }

    setLoading(true)
    try {
      const updateData: Partial<Project> = {
        name: formData.name,
        settings: project.settings, // Keep existing settings
      };

      // Only include description if it has a value
      if (formData.description.trim()) {
        updateData.description = formData.description;
      } else {
        // If description is empty, explicitly set it to empty string
        updateData.description = '';
      }

      await DatabaseService.updateProject(project.id, updateData)

      toast.success('Project updated successfully!')
      setDialogOpen(false) // Close the dialog
      onSuccess?.()
    } catch (error) {
      console.error('Error updating project:', error)
      toast.error('Failed to update project. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
      {trigger && <DialogTrigger asChild>{trigger}</DialogTrigger>}
      <DialogContent className={`max-h-[90vh] overflow-y-auto ${FORM_STYLES.dialogContent}`}>
        <DialogHeader>
          <DialogTitle className={FORM_STYLES.dialogHeader}>Project Settings</DialogTitle>
          <DialogDescription className={FORM_STYLES.dialogDescription}>
            Update your project information and connect social media accounts
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className={FORM_STYLES.formSection}>
          {/* General Settings */}
          <div className="space-y-4">
            <h3 className={FORM_STYLES.sectionTitle}>General Information</h3>
            
            <div className="space-y-2">
              <Label htmlFor="name">Project Name</Label>
              <Input
                id="name"
                value={formData.name}
                onChange={(e) =>
                  setFormData({ ...formData, name: e.target.value })
                }
                placeholder="Enter project name"
                required
                maxLength={50}
                className={FORM_STYLES.input}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="description">Description</Label>
              <Textarea
                id="description"
                value={formData.description}
                onChange={(e) =>
                  setFormData({ ...formData, description: e.target.value })
                }
                placeholder="Describe your project"
                rows={3}
                maxLength={200}
                className={FORM_STYLES.textarea}
              />
            </div>
          </div>

          {/* Social Connections */}
          <div className={`pt-4 ${FORM_STYLES.sectionDivider}`}>
            <SocialConnectionsSettings
              projectId={project.id}
              currentConnections={project.settings.socialMediaConnections}
              selectedAccounts={project.settings.selectedSocialAccounts}
            />
          </div>

          {/* Actions */}
          <div className={`${FORM_STYLES.buttonGroup} ${FORM_STYLES.sectionDivider}`}>
            <Button
              type="button"
              variant="outline"
              onClick={() => setDialogOpen(false)}
              className={FORM_STYLES.secondaryButton}
            >
              Close
            </Button>
            <Button 
              type="submit" 
              disabled={loading}
              className={FORM_STYLES.primaryButton}
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Saving...
                </>
              ) : (
                <>
                  Save Changes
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
        </form>
      </DialogContent>
    </Dialog>
  )
}

