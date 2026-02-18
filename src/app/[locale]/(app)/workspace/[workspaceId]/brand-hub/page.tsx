'use client'

import React, { useState, useEffect, useCallback, useRef } from 'react'
import { useParams, useSearchParams, useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Heart, FileText, Share2, Users, Settings as SettingsIcon, Loader2 } from 'lucide-react'
import { useWorkspace } from '@/contexts/workspace-context'
import { useAuth } from '@/components/auth/auth-context'
import { BrandDNA, BrandIdentity } from '@/types/database'
import { DatabaseService } from '@/services/database-service'
import { db } from '@/lib/firebase'
import { collection, query, where, getDocs } from 'firebase/firestore'
import { BrandDnaFormContent } from '@/components/forms/brand-dna/brand-dna-form-content'
import { WorkspaceSettingsTab } from '@/components/forms/brand-dna/workspace-settings-tab'
import { SocialsTab } from '@/components/brand-hub/socials-tab'
import { TeamTab } from '@/components/brand-hub/team-tab'
import {
  calculateBrandIdentityCompletion,
  calculateContentGuidelinesCompletion
} from '@/lib/brand-dna-completion'
import { cn } from '@/components/ui/utils'
import { toast } from 'sonner'
import { BrandedLoading } from '@/components/ui/branded-loading'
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

const TABS = [
  { key: 'brand-identity', icon: Heart, step: 1 },
  { key: 'content-guidelines', icon: FileText, step: 2 },
  { key: 'socials', icon: Share2, step: null },
  { key: 'team', icon: Users, step: null },
  { key: 'settings', icon: SettingsIcon, step: null },
] as const

type TabKey = typeof TABS[number]['key']

export default function BrandHubPage() {
  const params = useParams()
  const searchParams = useSearchParams()
  const router = useRouter()
  const workspaceId = params.workspaceId as string

  const t = useTranslations('dashboard.brandDna')
  const tToasts = useTranslations('toasts.common')
  const tBrandHub = useTranslations('brandHub')

  const { currentWorkspace, refreshData, workspaces, loading } = useWorkspace()
  const { user } = useAuth()

  // Tab state synced with URL
  const tabFromUrl = (searchParams.get('tab') as TabKey) || 'brand-identity'
  const [activeTab, setActiveTab] = useState<TabKey>(
    TABS.some(t => t.key === tabFromUrl) ? tabFromUrl : 'brand-identity'
  )

  // Brand DNA state
  const [isLoading, setIsLoading] = useState(true)
  const [brandDna, setBrandDna] = useState<BrandDNA | null>(null)
  const [completion, setCompletion] = useState({ brandIdentity: 0, contentGuidelines: 0 })
  const [websiteError, setWebsiteError] = useState<string | null>(null)
  const websiteValidationTimeoutRef = useRef<NodeJS.Timeout | null>(null)

  // Settings tab state
  const [workspaceName, setWorkspaceName] = useState('')
  const [isUpdating, setIsUpdating] = useState(false)
  const [showDeleteDialog, setShowDeleteDialog] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)

  // Logo state
  const [logoUrl, setLogoUrl] = useState<string | null>(null)

  // Social accounts count
  const [socialAccountsCount, setSocialAccountsCount] = useState(0)

  // Track previous tab for auto-save on tab switch
  const prevTabRef = useRef<TabKey>(activeTab)

  // Sync URL when tab changes
  useEffect(() => {
    const currentUrlTab = searchParams.get('tab') || 'brand-identity'
    if (currentUrlTab !== activeTab) {
      const newUrl = new URL(window.location.href)
      newUrl.searchParams.set('tab', activeTab)
      window.history.replaceState({}, '', newUrl.toString())
    }
  }, [activeTab, searchParams])

  // Sync tab from URL changes (e.g. back/forward)
  useEffect(() => {
    const urlTab = searchParams.get('tab') as TabKey
    if (urlTab && TABS.some(t => t.key === urlTab) && urlTab !== activeTab) {
      setActiveTab(urlTab)
    }
  }, [searchParams]) // eslint-disable-line react-hooks/exhaustive-deps

  // Load brand DNA
  useEffect(() => {
    if (!currentWorkspace) return

    const loadBrandDna = async () => {
      setIsLoading(true)
      try {
        const brandDnaDoc = await DatabaseService.getDoc(`brand_dna/${currentWorkspace.id}`)

        if (brandDnaDoc.exists()) {
          const dna = brandDnaDoc.data() as BrandDNA
          setBrandDna(dna)
          setCompletion({
            brandIdentity: calculateBrandIdentityCompletion(dna),
            contentGuidelines: calculateContentGuidelinesCompletion(dna)
          })
          setLogoUrl(dna.brandIdentity?.branding?.logo || null)
        } else {
          setBrandDna({
            workspaceId: currentWorkspace.id,
            brandIdentity: { brandName: currentWorkspace.name || '' },
            contentGuidelines: {}
          })
          setCompletion({ brandIdentity: 0, contentGuidelines: 0 })
          setLogoUrl(null)
        }
      } catch (error) {
        console.error('Error loading brand DNA:', error)
        setBrandDna({
          workspaceId: currentWorkspace.id,
          brandIdentity: { brandName: currentWorkspace.name || '' },
          contentGuidelines: {}
        })
        setCompletion({ brandIdentity: 0, contentGuidelines: 0 })
        setLogoUrl(null)
      } finally {
        setIsLoading(false)
      }
    }

    loadBrandDna()
    setWorkspaceName(currentWorkspace.name || '')
  }, [currentWorkspace])

  // Load social accounts count
  useEffect(() => {
    if (!currentWorkspace?.id || !user?.uid) return
    const loadCount = async () => {
      try {
        const accountsRef = collection(db, 'social_accounts')
        const q = query(
          accountsRef,
          where('workspaceId', '==', currentWorkspace.id),
          where('ownerId', '==', user.uid),
          where('isActive', '==', true)
        )
        const snapshot = await getDocs(q)
        setSocialAccountsCount(snapshot.size)
      } catch (error) {
        console.error('Error loading social accounts count:', error)
      }
    }
    loadCount()
  }, [currentWorkspace?.id, user?.uid])

  // Auto-save brand DNA when switching away from brand identity/content guidelines tabs
  const saveBrandDna = useCallback(async () => {
    if (!brandDna || !currentWorkspace) return
    try {
      const cleanedDna = Object.fromEntries(
        Object.entries(brandDna).filter(([, value]) => value !== undefined)
      ) as BrandDNA
      cleanedDna.workspaceId = currentWorkspace.id
      await DatabaseService.setDoc(
        `brand_dna/${currentWorkspace.id}`,
        cleanedDna as unknown as Record<string, unknown>
      )

      // Sync workspace name with brand name
      if (cleanedDna.brandIdentity?.brandName && cleanedDna.brandIdentity.brandName.trim() !== '') {
        const newWorkspaceName = cleanedDna.brandIdentity.brandName.trim()
        if (currentWorkspace.name !== newWorkspaceName) {
          try {
            await DatabaseService.updateWorkspace(currentWorkspace.id, { name: newWorkspaceName })
            await refreshData()
          } catch (error) {
            console.error('[Brand Hub] Failed to update workspace name:', error)
          }
        }
      }
    } catch (error) {
      console.error('[Brand Hub] Error saving brand DNA:', error)
    }
  }, [brandDna, currentWorkspace, refreshData])

  // Auto-save on tab switch away from brand DNA tabs
  useEffect(() => {
    const prevTab = prevTabRef.current
    prevTabRef.current = activeTab

    if (prevTab !== activeTab && (prevTab === 'brand-identity' || prevTab === 'content-guidelines')) {
      saveBrandDna()
    }
  }, [activeTab, saveBrandDna])

  // Auto-save on unmount
  useEffect(() => {
    return () => {
      // Save if currently on a brand DNA tab
      if (prevTabRef.current === 'brand-identity' || prevTabRef.current === 'content-guidelines') {
        saveBrandDna()
      }
    }
  }, [saveBrandDna])

  const handleDataChange = useCallback((updatedBrandDna: BrandDNA) => {
    setBrandDna(updatedBrandDna)
    setCompletion({
      brandIdentity: calculateBrandIdentityCompletion(updatedBrandDna),
      contentGuidelines: calculateContentGuidelinesCompletion(updatedBrandDna)
    })
    // Update logo if changed
    const newLogo = updatedBrandDna.brandIdentity?.branding?.logo
    if (newLogo !== logoUrl) {
      setLogoUrl(newLogo || null)
    }
  }, [logoUrl])

  // Website validation
  const validateWebsite = (url: string): string | null => {
    if (!url || url.trim() === '') return null
    const trimmedUrl = url.trim()
    const domainPattern = /^(https?:\/\/)?(www\.)?[-a-zA-Z0-9@:%._\+~#=]{1,256}\.[a-zA-Z0-9()]{1,6}\b([-a-zA-Z0-9()@:%_\+.~#?&//=]*)$/
    if (!domainPattern.test(trimmedUrl)) return 'Please enter a valid website URL'
    const urlWithoutProtocol = trimmedUrl.replace(/^https?:\/\//, '').replace(/^www\./, '')
    const parts = urlWithoutProtocol.split('.')
    if (parts.length < 2 || parts[parts.length - 1].length < 2) return 'Please enter a valid website URL with a domain and extension'
    return null
  }

  const normalizeWebsiteUrl = (url: string): string => {
    if (!url || url.trim() === '') return ''
    return url.trim().replace(/^https?:\/\//, '')
  }

  const handleWebsiteChange = (value: string) => {
    if (!brandDna) return
    if (websiteValidationTimeoutRef.current) clearTimeout(websiteValidationTimeoutRef.current)
    websiteValidationTimeoutRef.current = setTimeout(() => {
      setWebsiteError(validateWebsite(value))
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

  // Settings handlers
  const handleUpdateWorkspace = async () => {
    if (!user?.uid || !currentWorkspace) {
      toast.error('You must be logged in to update a workspace')
      return
    }
    if (!workspaceName.trim()) {
      toast.error('Workspace name cannot be empty')
      return
    }
    if (workspaceName.trim() === currentWorkspace.name) return

    try {
      setIsUpdating(true)
      await DatabaseService.updateWorkspace(currentWorkspace.id, { name: workspaceName.trim() })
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
    if (!user?.uid || !currentWorkspace) {
      toast.error(tToasts('mustBeLoggedInToDeleteWorkspace'))
      return
    }
    if (workspaces.length <= 1) {
      toast.error('You cannot delete your last workspace. Create a new workspace first.')
      setShowDeleteDialog(false)
      return
    }

    try {
      setIsDeleting(true)
      const token = await user.getIdToken()
      const response = await fetch(`/api/workspace/${currentWorkspace.id}/delete?userId=${user.uid}`, {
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

      await refreshData()
      toast.success(tToasts('workspaceDeleted'))

      const remainingWorkspaces = workspaces.filter(w => w.id !== currentWorkspace.id)
      if (remainingWorkspaces.length > 0) {
        router.push(`/workspace/${remainingWorkspaces[0].id}/dashboard`)
      } else {
        router.push('/home')
      }
    } catch (error) {
      console.error('Error deleting workspace:', error)
      toast.error(tToasts('failedDeleteWorkspace'))
    } finally {
      setIsDeleting(false)
      setShowDeleteDialog(false)
    }
  }

  if (loading || !currentWorkspace) {
    return (
      <div className="flex items-center justify-center h-full w-full">
        <BrandedLoading />
      </div>
    )
  }

  return (
    <>
      <div className="flex-1 overflow-auto bg-white dark:bg-background">
        <div className="w-full py-6 md:py-8">

          {/* Tabs */}
          <div className="w-full">
            {/* Tab Navigation */}
            <div className="border-b border-gray-200 dark:border-border">
              <div className="flex gap-0 overflow-x-auto scrollbar-hide">
                {TABS.map((tab) => {
                  const Icon = tab.icon
                  const isActive = activeTab === tab.key
                  const completionValue = tab.key === 'brand-identity' ? completion.brandIdentity
                    : tab.key === 'content-guidelines' ? completion.contentGuidelines
                    : null

                  return (
                    <button
                      key={tab.key}
                      onClick={() => setActiveTab(tab.key)}
                      className={cn(
                        "px-4 py-3 text-sm font-medium border-b-2 whitespace-nowrap transition-colors flex items-center gap-2",
                        isActive
                          ? "border-palette-gold text-palette-navy dark:text-palette-cream"
                          : "border-transparent text-gray-600 dark:text-palette-cream/70 hover:text-palette-navy dark:hover:text-palette-cream hover:border-gray-300"
                      )}
                    >
                      <Icon className="w-4 h-4" />
                      <span>{tBrandHub(`tabs.${tab.key}`)}</span>
                      {completionValue !== null && (
                        <>
                          {completionValue === 100 && (
                            <span className="ml-1 text-xs text-green-600 dark:text-green-400">&#10003;</span>
                          )}
                          <span className="ml-1 text-xs text-gray-500 dark:text-palette-cream/50">
                            ({completionValue}%)
                          </span>
                        </>
                      )}
                      {tab.key === 'socials' && socialAccountsCount > 0 && (
                        <span className="ml-1 inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 text-xs font-semibold rounded-full bg-palette-gold/20 text-palette-gold dark:bg-palette-gold/15 dark:text-palette-gold">
                          {socialAccountsCount}
                        </span>
                      )}
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Tab Content */}
            <div className="py-6">
              {activeTab === 'brand-identity' && (
                <div className="[&_input]:border-gray-300 [&_input]:dark:border-border [&_textarea]:border-gray-300 [&_textarea]:dark:border-border [&_select]:border-gray-300 [&_select]:dark:border-border">
                  {isLoading ? (
                    <div className="flex items-center justify-center py-12">
                      <Loader2 className="w-8 h-8 animate-spin text-palette-navy dark:text-palette-cream" />
                    </div>
                  ) : brandDna ? (
                    <BrandDnaFormContent
                      brandDna={brandDna}
                      currentStep={1}
                      onDataChange={handleDataChange}
                      workspaceId={workspaceId}
                      onWebsiteChange={handleWebsiteChange}
                      websiteError={websiteError}
                    />
                  ) : null}
                </div>
              )}

              {activeTab === 'content-guidelines' && (
                <div className="[&_input]:border-gray-300 [&_input]:dark:border-border [&_textarea]:border-gray-300 [&_textarea]:dark:border-border [&_select]:border-gray-300 [&_select]:dark:border-border">
                  {isLoading ? (
                    <div className="flex items-center justify-center py-12">
                      <Loader2 className="w-8 h-8 animate-spin text-palette-navy dark:text-palette-cream" />
                    </div>
                  ) : brandDna ? (
                    <BrandDnaFormContent
                      brandDna={brandDna}
                      currentStep={2}
                      onDataChange={handleDataChange}
                      workspaceId={workspaceId}
                    />
                  ) : null}
                </div>
              )}

              {activeTab === 'socials' && (
                <SocialsTab workspaceId={workspaceId} />
              )}

              {activeTab === 'team' && (
                <TeamTab workspaceId={workspaceId} />
              )}

              {activeTab === 'settings' && (
                <div className="[&_input]:border-gray-300 [&_input]:dark:border-border">
                  {currentWorkspace && (
                    <WorkspaceSettingsTab
                      workspace={currentWorkspace}
                      workspaceName={workspaceName}
                      setWorkspaceName={setWorkspaceName}
                      onUpdate={handleUpdateWorkspace}
                      onDelete={() => setShowDeleteDialog(true)}
                      isUpdating={isUpdating}
                    />
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Delete Workspace Confirmation Dialog */}
      <AlertDialog
        open={showDeleteDialog}
        onOpenChange={(open) => {
          if (!open && isDeleting) return
          setShowDeleteDialog(open)
        }}
      >
        <AlertDialogContent className="bg-white dark:bg-palette-dark-lighter border border-gray-300 dark:border-palette-cream/10">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-palette-navy dark:text-palette-cream">{t('deleteWorkspace.title')}</AlertDialogTitle>
            <AlertDialogDescription className="space-y-4 text-left text-gray-600 dark:text-palette-cream/70">
              <p className="text-base leading-relaxed">
                {t('deleteWorkspace.confirmMessage', { name: currentWorkspace.name })}
              </p>
              <div className="bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800/50 rounded-lg p-4">
                <p className="font-semibold text-sm text-amber-900 dark:text-amber-300 mb-3">{t('deleteWorkspace.immediateActions')}</p>
                <ul className="space-y-2 text-sm text-amber-800 dark:text-amber-300">
                  <li className="flex items-start gap-2">
                    <span className="text-amber-600 dark:text-amber-400 mt-0.5">&bull;</span>
                    <span>{t('deleteWorkspace.socialDisconnected')}</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="text-amber-600 dark:text-amber-400 mt-0.5">&bull;</span>
                    <span>{t('deleteWorkspace.scheduledPostsCancelled')}</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="text-amber-600 dark:text-amber-400 mt-0.5">&bull;</span>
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
                  <span className="animate-spin mr-2">&#9203;</span>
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
