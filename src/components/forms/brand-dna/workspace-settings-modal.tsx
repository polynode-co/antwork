"use client"

import React, { useState, useEffect, useCallback, useRef } from 'react'
import { useWorkspace } from '@/contexts/workspace-context'
import { useAuth } from '@/components/auth/auth-context'
import { useRouter } from 'next/navigation'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Heart, FileText, Settings as SettingsIcon, Loader2 } from 'lucide-react'
import { BrandDNA, BrandIdentity, Workspace } from '@/types/database'
import { DatabaseService } from '@/services/database-service'
import { BrandDnaFormContent } from './brand-dna-form-content'
import { WorkspaceSettingsTab } from './workspace-settings-tab'
import { 
  calculateBrandIdentityCompletion, 
  calculateContentGuidelinesCompletion 
} from '@/lib/brand-dna-completion'
import { cn } from '@/components/ui/utils'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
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

interface WorkspaceSettingsModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  initialTab?: number
  workspace?: Workspace
}

export function WorkspaceSettingsModal({ 
  open, 
  onOpenChange, 
  initialTab = 1,
  workspace: propWorkspace 
}: WorkspaceSettingsModalProps) {
  const { currentWorkspace, refreshData, workspaces } = useWorkspace()
  const { user } = useAuth()
  const router = useRouter()
  const t = useTranslations('dashboard.brandDna')
  const tToasts = useTranslations('toasts.common')
  
  // Use prop workspace if provided, otherwise use current workspace
  const workspace = propWorkspace || currentWorkspace
  
  const [currentTab, setCurrentTab] = useState(initialTab)
  const [isLoading, setIsLoading] = useState(true)
  const [brandDna, setBrandDna] = useState<BrandDNA | null>(null)
  const [completion, setCompletion] = useState({
    brandIdentity: 0,
    contentGuidelines: 0
  })
  const [websiteError, setWebsiteError] = useState<string | null>(null)
  const [showDeleteDialog, setShowDeleteDialog] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  const [workspaceName, setWorkspaceName] = useState('')
  const [isUpdating, setIsUpdating] = useState(false)
  const websiteValidationTimeoutRef = useRef<NodeJS.Timeout | null>(null)

  // Load brand DNA when modal opens
  useEffect(() => {
    if (!open || !workspace) return

    const loadBrandDna = async () => {
      setIsLoading(true)
      try {
        const brandDnaDoc = await DatabaseService.getDoc(
          `brand_dna/${workspace.id}`
        )
        
        if (brandDnaDoc.exists()) {
          const dna = brandDnaDoc.data() as BrandDNA
          setBrandDna(dna)
          
          // Calculate completion
          const brandIdentityCompletion = calculateBrandIdentityCompletion(dna)
          const contentGuidelinesCompletion = calculateContentGuidelinesCompletion(dna)
          
          setCompletion({
            brandIdentity: brandIdentityCompletion,
            contentGuidelines: contentGuidelinesCompletion
          })
        } else {
          // Initialize with workspace name if no DNA exists
          setBrandDna({
            workspaceId: workspace.id,
            brandIdentity: {
              brandName: workspace.name || ''
            },
            contentGuidelines: {}
          })
          setCompletion({
            brandIdentity: 0,
            contentGuidelines: 0
          })
        }
      } catch (error) {
        console.error('Error loading brand DNA:', error)
        // Initialize with default values even on error so forms still render
        setBrandDna({
          workspaceId: workspace.id,
          brandIdentity: {
            brandName: workspace.name || ''
          },
          contentGuidelines: {}
        })
        setCompletion({
          brandIdentity: 0,
          contentGuidelines: 0
        })
      } finally {
        setIsLoading(false)
      }
    }

    loadBrandDna()
    setWorkspaceName(workspace.name || '')
  }, [open, workspace])

  // Reset tab when modal opens
  useEffect(() => {
    if (open) {
      setCurrentTab(initialTab)
    }
  }, [open, initialTab])

  const handleTabChange = (value: string) => {
    const tabNumber = parseInt(value, 10)
    setCurrentTab(tabNumber)
  }

  const handleDataChange = useCallback((updatedBrandDna: BrandDNA) => {
    setBrandDna(updatedBrandDna)
    
    // Recalculate completion
    const brandIdentityCompletion = calculateBrandIdentityCompletion(updatedBrandDna)
    const contentGuidelinesCompletion = calculateContentGuidelinesCompletion(updatedBrandDna)
    
    setCompletion({
      brandIdentity: brandIdentityCompletion,
      contentGuidelines: contentGuidelinesCompletion
    })
    
    // Don't call refreshData here as it can cause the modal to close
    // Data is saved directly to the database, so no refresh is needed
  }, [])

  // Validate website URL
  const validateWebsite = (url: string): string | null => {
    if (!url || url.trim() === '') return null
    const trimmedUrl = url.trim()
    const domainPattern = /^(https?:\/\/)?(www\.)?[-a-zA-Z0-9@:%._\+~#=]{1,256}\.[a-zA-Z0-9()]{1,6}\b([-a-zA-Z0-9()@:%_\+.~#?&//=]*)$/
    if (!domainPattern.test(trimmedUrl)) {
      return 'Please enter a valid website URL'
    }
    const urlWithoutProtocol = trimmedUrl.replace(/^https?:\/\//, '').replace(/^www\./, '')
    const parts = urlWithoutProtocol.split('.')
    if (parts.length < 2 || parts[parts.length - 1].length < 2) {
      return 'Please enter a valid website URL with a domain and extension'
    }
    return null
  }

  const normalizeWebsiteUrl = (url: string): string => {
    if (!url || url.trim() === '') return ''
    return url.trim().replace(/^https?:\/\//, '')
  }

  const handleWebsiteChange = (value: string) => {
    if (!brandDna) return
    
    if (websiteValidationTimeoutRef.current) {
      clearTimeout(websiteValidationTimeoutRef.current)
    }
    websiteValidationTimeoutRef.current = setTimeout(() => {
      const error = validateWebsite(value)
      setWebsiteError(error)
    }, 300)
    
    const updatedBrandDna: BrandDNA = {
      ...brandDna,
      brandIdentity: {
        ...brandDna.brandIdentity,
        website: normalizeWebsiteUrl(value)
      } as BrandIdentity
    }
    handleDataChange(updatedBrandDna)
  }

  const handleUpdateWorkspace = async () => {
    if (!user?.uid || !workspace) {
      toast.error('You must be logged in to update a workspace')
      return
    }

    if (!workspaceName.trim()) {
      toast.error('Workspace name cannot be empty')
      return
    }

    if (workspaceName.trim() === workspace.name) {
      return // No change
    }

    try {
      setIsUpdating(true)
      await DatabaseService.updateWorkspace(workspace.id, { name: workspaceName.trim() })
      toast.success(tToasts('workspaceUpdated'))
      await refreshData()
    } catch (error) {
      console.error('Error updating workspace:', error)
      toast.error('Failed to update workspace. Please try again.')
    } finally {
      setIsUpdating(false)
    }
  }

  const handleDeleteWorkspace = async () => {
    if (!user?.uid || !workspace) {
      toast.error(tToasts('mustBeLoggedInToDeleteWorkspace'))
      return
    }

    // Prevent deletion of the last workspace
    if (workspaces.length <= 1) {
      toast.error('You cannot delete your last workspace. Create a new workspace first.')
      setShowDeleteDialog(false)
      return
    }

    try {
      setIsDeleting(true)

      // Call the API route to delete the workspace
      const token = await user.getIdToken()
      const response = await fetch(`/api/workspace/${workspace.id}/delete?userId=${user.uid}`, {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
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
      
      onOpenChange(false)
    } catch (error) {
      console.error('Error deleting workspace:', error)
      toast.error(tToasts('failedDeleteWorkspace'))
    } finally {
      setIsDeleting(false)
      setShowDeleteDialog(false)
    }
  }

  const handleOpenChange = useCallback((newOpen: boolean) => {
    // When closing, save any pending changes immediately
    if (!newOpen && brandDna && workspace) {
      const saveOnClose = async () => {
        try {
          // Remove undefined values before saving
          const cleanedDna = Object.fromEntries(
            Object.entries(brandDna).filter(([, value]) => value !== undefined)
          ) as BrandDNA

          // Ensure workspaceId is set
          cleanedDna.workspaceId = workspace.id

          await DatabaseService.setDoc(
            `brand_dna/${workspace.id}`,
            cleanedDna as unknown as Record<string, unknown>
          )

          // Update workspace name to match brand name
          if (cleanedDna.brandIdentity?.brandName && cleanedDna.brandIdentity.brandName.trim() !== '') {
            const newWorkspaceName = cleanedDna.brandIdentity.brandName.trim()
            if (workspace.name !== newWorkspaceName) {
              try {
                await DatabaseService.updateWorkspace(workspace.id, { name: newWorkspaceName })
                await refreshData()
              } catch (error) {
                console.error('[Workspace Settings Modal] Failed to update workspace name on close:', error)
                // Don't show error toast - modal is closing anyway
              }
            }
          }

          console.log('[Workspace Settings Modal] Saved on close')
        } catch (error) {
          console.error('[Workspace Settings Modal] Error saving on close:', error)
          // Don't show error toast - modal is closing anyway
        }
      }
      // Save immediately before closing
      saveOnClose()
    }
    onOpenChange(newOpen)
  }, [brandDna, workspace, onOpenChange, refreshData])

  if (!workspace) {
    return null
  }

  return (
    <>
      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent 
          className={cn(
            "max-w-[90vw] w-full max-h-[90vh] p-0 gap-0 bg-white dark:bg-palette-dark border-gray-300 dark:border-border",
            "sm:max-w-6xl"
          )}
        >
          <DialogHeader className="px-6 pt-6 pb-0 border-b border-gray-200 dark:border-border">
            <DialogTitle className="text-2xl font-bold text-palette-navy dark:text-palette-cream mb-4">
              Workspace Settings
            </DialogTitle>
            
            {/* Tabs Navigation */}
            <Tabs value={currentTab.toString()} onValueChange={handleTabChange} className="w-full">
              <TabsList className="w-full justify-start bg-transparent h-auto p-0 border-b-0 rounded-none">
                <TabsTrigger
                  value="1"
                  className={cn(
                    "px-4 py-3 text-sm font-medium rounded-none border-b-2 border-transparent data-[state=active]:border-palette-gold data-[state=active]:bg-transparent data-[state=active]:text-palette-navy dark:data-[state=active]:text-palette-cream data-[state=active]:shadow-none",
                    "text-gray-600 dark:text-palette-cream/70 hover:text-palette-navy dark:hover:text-palette-cream",
                    "flex items-center gap-2"
                  )}
                >
                  <Heart className="w-4 h-4" />
                  <span>{t('brandIdentity')}</span>
                  {completion.brandIdentity === 100 && (
                    <span className="ml-1 text-xs text-green-600 dark:text-green-400">✓</span>
                  )}
                  <span className="ml-1 text-xs text-gray-500 dark:text-palette-cream/50">
                    ({completion.brandIdentity}%)
                  </span>
                </TabsTrigger>
                <TabsTrigger
                  value="2"
                  className={cn(
                    "px-4 py-3 text-sm font-medium rounded-none border-b-2 border-transparent data-[state=active]:border-palette-gold data-[state=active]:bg-transparent data-[state=active]:text-palette-navy dark:data-[state=active]:text-palette-cream data-[state=active]:shadow-none",
                    "text-gray-600 dark:text-palette-cream/70 hover:text-palette-navy dark:hover:text-palette-cream",
                    "flex items-center gap-2"
                  )}
                >
                  <FileText className="w-4 h-4" />
                  <span>{t('contentGuidelines')}</span>
                  {completion.contentGuidelines === 100 && (
                    <span className="ml-1 text-xs text-green-600 dark:text-green-400">✓</span>
                  )}
                  <span className="ml-1 text-xs text-gray-500 dark:text-palette-cream/50">
                    ({completion.contentGuidelines}%)
                  </span>
                </TabsTrigger>
                <TabsTrigger
                  value="3"
                  className={cn(
                    "px-4 py-3 text-sm font-medium rounded-none border-b-2 border-transparent data-[state=active]:border-palette-gold data-[state=active]:bg-transparent data-[state=active]:text-palette-navy dark:data-[state=active]:text-palette-cream data-[state=active]:shadow-none",
                    "text-gray-600 dark:text-palette-cream/70 hover:text-palette-navy dark:hover:text-palette-cream",
                    "flex items-center gap-2"
                  )}
                >
                  <SettingsIcon className="w-4 h-4" />
                  <span>Settings</span>
                </TabsTrigger>
              </TabsList>
            </Tabs>
          </DialogHeader>

          {/* Main Content Area */}
          <div className="flex flex-col h-[calc(90vh-180px)] overflow-hidden">
            {/* Form Content - Scrollable */}
            <div className="flex-1 overflow-y-auto custom-scrollbar px-6 py-6 [&_input]:border-gray-300 [&_input]:dark:border-border [&_textarea]:border-gray-300 [&_textarea]:dark:border-border [&_select]:border-gray-300 [&_select]:dark:border-border">
              {isLoading ? (
                <div className="flex items-center justify-center h-full">
                  <Loader2 className="w-8 h-8 animate-spin text-palette-navy dark:text-palette-cream" />
                </div>
              ) : currentTab === 3 ? (
                <WorkspaceSettingsTab
                  workspace={workspace}
                  workspaceName={workspaceName}
                  setWorkspaceName={setWorkspaceName}
                  onUpdate={handleUpdateWorkspace}
                  onDelete={() => setShowDeleteDialog(true)}
                  isUpdating={isUpdating}
                />
              ) : brandDna ? (
                <BrandDnaFormContent
                  brandDna={brandDna}
                  currentStep={currentTab}
                  onDataChange={handleDataChange}
                  workspaceId={workspace.id}
                  onWebsiteChange={handleWebsiteChange}
                  websiteError={websiteError}
                />
              ) : null}
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Delete Workspace Confirmation Dialog */}
      <AlertDialog 
        open={showDeleteDialog} 
        onOpenChange={(open) => {
          // Prevent closing the dialog while deletion is in progress
          if (!open && isDeleting) {
            return
          }
          setShowDeleteDialog(open)
        }}
      >
        <AlertDialogContent
          className="bg-white dark:bg-palette-dark-lighter border border-gray-300 dark:border-palette-cream/10"
        >
          <AlertDialogHeader>
            <AlertDialogTitle className="text-palette-navy dark:text-palette-cream">{t('deleteWorkspace.title')}</AlertDialogTitle>
            <AlertDialogDescription className="space-y-4 text-left text-gray-600 dark:text-palette-cream/70">
              <p className="text-base leading-relaxed">
                {t('deleteWorkspace.confirmMessage', { name: workspace.name })}
              </p>
              <div className="bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800/50 rounded-lg p-4">
                <p className="font-semibold text-sm text-amber-900 dark:text-amber-300 mb-3">{t('deleteWorkspace.immediateActions')}</p>
                <ul className="space-y-2 text-sm text-amber-800 dark:text-amber-300">
                  <li className="flex items-start gap-2">
                    <span className="text-amber-600 dark:text-amber-400 mt-0.5">•</span>
                    <span>{t('deleteWorkspace.socialDisconnected')}</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="text-amber-600 dark:text-amber-400 mt-0.5">•</span>
                    <span>{t('deleteWorkspace.scheduledPostsCancelled')}</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="text-amber-600 dark:text-amber-400 mt-0.5">•</span>
                    <span>{t('deleteWorkspace.workspaceHidden')}</span>
                  </li>
                </ul>
              </div>
              <p className="font-semibold text-palette-navy dark:text-palette-cream text-center py-2 bg-blue-50 dark:bg-blue-900/20 rounded-md border border-blue-200 dark:border-blue-800/50">
                {t('deleteWorkspace.gracePeriodNotice')}
              </p>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-3 mt-6">
            <AlertDialogCancel 
              className="bg-white dark:bg-palette-dark-lighter border-palette-navy/20 dark:border-palette-cream/10 text-palette-navy dark:text-palette-cream hover:bg-gray-50 dark:hover:bg-palette-dark-lighter/50"
              disabled={isDeleting}
            >
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction 
              onClick={handleDeleteWorkspace}
              className="bg-red-600 text-white"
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
