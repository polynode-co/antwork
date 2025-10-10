"use client"

import React, { useState } from 'react'
import { DatabaseService } from '@/services/database-service'
import { useAuth } from '@/components/auth/auth-context'
import { useProject } from '@/contexts/project-context'
import { toast } from 'sonner'
import { FORM_CONSTANTS } from '@/components/forms/shared/form-constants'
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
import { Loader2, ArrowLeft } from 'lucide-react'

interface CreateProjectDialogProps {
  trigger?: React.ReactNode
  teamId: string
  onSuccess?: () => void
  open?: boolean
  onOpenChange?: (open: boolean) => void
}

export function CreateProjectDialog({ trigger, teamId, onSuccess, open: controlledOpen, onOpenChange }: CreateProjectDialogProps) {
  const { user } = useAuth()
  const { refreshData, setCurrentProject } = useProject()
  const [internalOpen, setInternalOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [step, setStep] = useState<'info' | 'connections'>('info')
  const [createdProjectId, setCreatedProjectId] = useState<string | null>(null)
  const [formData, setFormData] = useState({
    name: '',
    description: '',
  })

  const isControlled = controlledOpen !== undefined && onOpenChange !== undefined
  const dialogOpen = isControlled ? controlledOpen : internalOpen
  const setDialogOpen = (open: boolean) => {
    if (isControlled) {
      onOpenChange?.(open)
    } else {
      setInternalOpen(open)
    }
    // Reset form when dialog closes
    if (!open) {
      setStep('info')
      setFormData({ name: '', description: '' })
      setCreatedProjectId(null)
    }
  }

  const handleStepOne = async (e: React.FormEvent) => {
    e.preventDefault()

    if (!user?.uid) {
      toast.error('You must be logged in to create a project')
      return
    }

    setLoading(true)
    try {
      // Create project with basic info
      const createData: {
        name: string;
        description?: string;
        teamId: string;
        settings: {
          socialMediaConnections: {
            x: boolean;
            linkedin: boolean;
            facebook: boolean;
            threads: boolean;
          };
        };
      } = {
        name: formData.name,
        teamId,
        settings: {
          socialMediaConnections: {
            x: false,
            linkedin: false,
            facebook: false,
            threads: false
          }
        }
      };

      // Only include description if it has a value
      if (formData.description.trim()) {
        createData.description = formData.description;
      }

      const projectId = await DatabaseService.createProject(user.uid, createData)
      
      // Refresh data to include the new project
      await refreshData()
      
      // Find and set the newly created project as current
      const newProject = await DatabaseService.getProject(projectId)
      if (newProject) {
        setCurrentProject(newProject)
      }
      
      // Store project ID and move to step 2
      setCreatedProjectId(projectId)
      setStep('connections')
      
      toast.success('Project created! Now connect your social media accounts.')
    } catch (error) {
      console.error('Error creating project:', error)
      toast.error('Failed to create project. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  const handleFinish = () => {
    setDialogOpen(false)
    toast.success('Project setup complete!')
    onSuccess?.()
  }

  return (
    <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
      {trigger && <DialogTrigger asChild>{trigger}</DialogTrigger>}
      <DialogContent className={`max-h-[90vh] overflow-y-auto ${FORM_STYLES.dialogContent}`}>
        <DialogHeader>
          <DialogTitle className={FORM_STYLES.dialogHeader}>
            {step === 'info' ? 'Create New Project' : 'Connect Social Media'}
          </DialogTitle>
          <DialogDescription className={FORM_STYLES.dialogDescription}>
            {step === 'info' 
              ? 'Enter your project details to get started'
              : 'Connect your social media accounts and select which ones to use for this project'
            }
          </DialogDescription>
        </DialogHeader>

        {step === 'info' ? (
          // Step 1: Project Information
          <form onSubmit={handleStepOne} className={FORM_STYLES.formSection}>
            <div className="space-y-4">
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
                  maxLength={FORM_CONSTANTS.MAX_LENGTHS.PROJECT_NAME}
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
                  maxLength={FORM_CONSTANTS.MAX_LENGTHS.DESCRIPTION}
                  className={FORM_STYLES.textarea}
                />
              </div>
            </div>

            {/* Actions */}
            <div className={`${FORM_STYLES.buttonGroup} ${FORM_STYLES.sectionDivider}`}>
              <Button
                type="button"
                variant="outline"
                onClick={() => setDialogOpen(false)}
                className={FORM_STYLES.secondaryButton}
              >
                Cancel
              </Button>
              <Button 
                type="submit" 
                disabled={loading || !formData.name}
                className={FORM_STYLES.primaryButton}
              >
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Creating...
                  </>
                ) : (
                  <>
                    Next: Connect Socials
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
        ) : (
          // Step 2: Social Media Connections
          <div className={FORM_STYLES.formSection}>
            {createdProjectId && (
              <SocialConnectionsSettings
                projectId={createdProjectId}
                currentConnections={{
                  x: false,
                  linkedin: false,
                  facebook: false,
                  threads: false
                }}
                selectedAccounts={{
                  linkedin: [],
                  x: [],
                  facebook: [],
                  threads: []
                }}
              />
            )}

            {/* Actions */}
            <div className={`${FORM_STYLES.buttonGroup} ${FORM_STYLES.sectionDivider}`}>
              <Button
                type="button"
                variant="outline"
                onClick={() => setStep('info')}
                className={FORM_STYLES.secondaryButton}
              >
                <ArrowLeft className="w-4 h-4 mr-2" />
                Back
              </Button>
              <Button 
                type="button"
                onClick={handleFinish}
                className={FORM_STYLES.primaryButton}
              >
                Done
                <Image 
                  src="/logo.png" 
                  alt="Antwork Logo" 
                  width={16} 
                  height={16}
                  className="object-contain"
                />
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}

