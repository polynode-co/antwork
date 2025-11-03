"use client"

import React from 'react'
import { ActionDialog, FormField } from '@/components/ui/action-dialog'
import { DatabaseService } from '@/services/database-service'
import { StorageService } from '@/services/storage-service'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { FORM_CONSTANTS } from '@/components/forms/shared/form-constants'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { Camera, Upload, Trash2 } from 'lucide-react'
import Image from 'next/image'

interface CreateWorkspaceDialogProps {
  trigger: React.ReactNode
  onSuccess?: () => void
}

export function CreateWorkspaceDialog({ trigger, onSuccess }: CreateWorkspaceDialogProps) {
  const { user } = useAuth()
  const { refreshData } = useWorkspace()
  const router = useRouter()
  const [logoPreview, setLogoPreview] = React.useState<string | null>(null)
  const [selectedFile, setSelectedFile] = React.useState<File | null>(null)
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

  const fields: FormField[] = [
    {
      name: 'name',
      label: 'Workspace Name',
      type: 'text',
      placeholder: 'Enter workspace name',
      required: true,
      maxLength: FORM_CONSTANTS.MAX_LENGTHS.WORKSPACE_NAME
    }
  ]

  const handleSubmit = async (data: Record<string, string>) => {
    if (!user?.uid) {
      toast.error('You must be logged in to create a workspace')
      return
    }

    try {
      // Check workspace limit by counting existing workspaces
      const userWorkspaces = await DatabaseService.getWorkspacesByUser(user.uid)
      const ownedWorkspaces = userWorkspaces.filter(ws => ws.ownerId === user.uid)
      
      // Get subscription data via API (since SubscriptionService uses Admin SDK)
      const token = await user.getIdToken()
      const subscriptionResponse = await fetch('/api/user/subscription', {
        headers: { 'Authorization': `Bearer ${token}` }
      })
      const subscription = subscriptionResponse.ok ? await subscriptionResponse.json() : null
      const plan = subscription?.plan || 'starter' // Default to starter plan
      
      // Use client-safe utility for subscription limits
      const { getSubscriptionLimits } = await import('@/lib/subscription-limits')
      const limits = getSubscriptionLimits(plan)
      
      if (ownedWorkspaces.length >= limits.maxWorkspaces) {
        toast.error(`Workspace limit reached. Your ${plan} plan allows ${limits.maxWorkspaces} workspace${limits.maxWorkspaces === 1 ? '' : 's'}. Please upgrade to create more workspaces.`)
        return
      }
      
      // Create workspace first
      const workspaceId = await DatabaseService.createWorkspace(user.uid, {
        name: data.name
      })
      
      // Upload logo if provided
      let logoUrl: string | undefined
      if (selectedFile) {
        logoUrl = await StorageService.uploadWorkspaceLogo(workspaceId, selectedFile)
        
        // Update workspace with logo URL
        await DatabaseService.updateWorkspace(workspaceId, {
          logoUrl
        })
      }
      
      // Refresh data to include the new workspace
      await refreshData()
      
      // Reset logo state
      setLogoPreview(null)
      setSelectedFile(null)
      
      toast.success('Workspace created successfully!')
      
      // Redirect to the new workspace
      router.push(`/workspace/${workspaceId}/dashboard`)
      
      onSuccess?.()
    } catch (error) {
      console.error('Error creating workspace:', error)
      toast.error('Failed to create workspace. Please try again.')
    }
  }

  return (
    <>
      <ActionDialog
        trigger={trigger}
        title="Create New Workspace"
        description="Create a new workspace to organize your campaigns and content."
        fields={fields}
        onSubmit={handleSubmit}
        submitLabel="Create Workspace"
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
                  id="workspace-logo-upload"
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
                    Create Workspace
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
        )}
      />
    </>
  )
}