'use client'

import React, { useState, useEffect, useMemo } from 'react'
import { Search, Grid, HelpCircle, Bell, Plus, FileText, Mail, Building2, ArrowRight, Globe } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useRouter } from 'next/navigation'
import { useWorkspace } from '@/contexts/workspace-context'
import { useAuth } from '@/components/auth/auth-context'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { db } from '@/lib/firebase'
import { collection, query, where, getDocs } from 'firebase/firestore'
import { WorkspaceInvitation, BrandDNA } from '@/types/database'
import { DatabaseService } from '@/services/database-service'
import { 
  calculateBrandIdentityCompletion, 
  calculateContentGuidelinesCompletion 
} from '@/lib/brand-dna-completion'
import { useTranslations } from 'next-intl'
import { CommandPalette } from '@/components/workspace/command-palette'
import { WorkspaceSettingsModal } from '@/components/forms/brand-dna/workspace-settings-modal'
import { ThemeToggle } from '@/components/ui/theme-toggle'

export function WorkspaceHeader({ showCampaignSidebar = false }: { showCampaignSidebar?: boolean }) {
  const t = useTranslations('common')
  const tPendingActions = useTranslations('dashboard.pendingActions')
  const tBrandDna = useTranslations('dashboard.brandDna')
  const tTooltips = useTranslations('tooltips')
  const [searchQuery, setSearchQuery] = useState('')
  const [mounted, setMounted] = useState(false)
  const [pendingInvitations, setPendingInvitations] = useState<WorkspaceInvitation[]>([])
  const [notificationsOpen, setNotificationsOpen] = useState(false)
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false)
  const [brandDnaCompletion, setBrandDnaCompletion] = useState<{
    brandIdentity: number
    contentGuidelines: number
  }>({
    brandIdentity: 0,
    contentGuidelines: 0
  })
  const [workspaceSettingsModalOpen, setWorkspaceSettingsModalOpen] = useState(false)
  const router = useRouter()
  const { currentWorkspace } = useWorkspace()
  const { user } = useAuth()

  useEffect(() => {
    setMounted(true)
  }, [])

  // Keyboard shortcut for command palette (Cmd+K / Ctrl+K)
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === 'k' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault()
        setCommandPaletteOpen((open) => !open)
        // Focus the search input when opening via keyboard
        if (!commandPaletteOpen) {
          setTimeout(() => {
            const searchInput = document.querySelector('input[type="search"]') as HTMLInputElement
            searchInput?.focus()
          }, 100)
        }
      }
      // Close on Escape
      if (e.key === 'Escape' && commandPaletteOpen) {
        setCommandPaletteOpen(false)
        setSearchQuery('')
      }
    }

    document.addEventListener('keydown', down)
    return () => document.removeEventListener('keydown', down)
  }, [commandPaletteOpen])

  // Fetch pending invitations
  useEffect(() => {
    const fetchPendingInvitations = async () => {
      if (!user?.email) {
        setPendingInvitations([])
        return
      }

      try {
        const invitationsRef = collection(db, 'workspace_invitations')
        const q = query(
          invitationsRef,
          where('invitedEmail', '==', user.email.toLowerCase()),
          where('status', '==', 'pending')
        )
        const snapshot = await getDocs(q)
        const invitationsList = snapshot.docs.map(doc => ({
          id: doc.id,
          ...doc.data(),
        })) as WorkspaceInvitation[]
        setPendingInvitations(invitationsList)
      } catch (error) {
        console.error('Error fetching pending invitations:', error)
      }
    }

    fetchPendingInvitations()
  }, [user?.email])

  // Load Brand DNA completion data (same logic as dashboard)
  useEffect(() => {
    const loadBrandDnaCompletion = async () => {
      if (!currentWorkspace) return
      
      try {
        const brandDnaDoc = await DatabaseService.getDoc(
          `brand_dna/${currentWorkspace.id}`
        )
        
        if (brandDnaDoc.exists()) {
          const brandDna = brandDnaDoc.data() as BrandDNA
          const brandIdentityCompletion = calculateBrandIdentityCompletion(brandDna)
          const contentGuidelinesCompletion = calculateContentGuidelinesCompletion(brandDna)
          
          setBrandDnaCompletion({
            brandIdentity: brandIdentityCompletion,
            contentGuidelines: contentGuidelinesCompletion
          })
        } else {
          // If no brand DNA exists, all sections are 0% complete
          setBrandDnaCompletion({
            brandIdentity: 0,
            contentGuidelines: 0
          })
        }
      } catch (error) {
        console.error('Error loading brand DNA completion:', error)
        setBrandDnaCompletion({
          brandIdentity: 0,
          contentGuidelines: 0
        })
      }
    }
    
    loadBrandDnaCompletion()
  }, [currentWorkspace])

  // Calculate incomplete brand DNA sections (same logic as dashboard)
  const incompleteBrandDnaSections = useMemo(() => {
    const sections: Array<{ name: string; nameKey: string; completion: number; icon: React.ReactNode }> = []
    
    if (brandDnaCompletion.brandIdentity < 100) {
      sections.push({
        name: tBrandDna('brandIdentity'),
        nameKey: 'brandIdentity',
        completion: brandDnaCompletion.brandIdentity,
        icon: <Building2 className="h-4 w-4 text-orange-600" />
      })
    }
    
    if (brandDnaCompletion.contentGuidelines < 100) {
      sections.push({
        name: tBrandDna('contentGuidelines'),
        nameKey: 'contentGuidelines',
        completion: brandDnaCompletion.contentGuidelines,
        icon: <FileText className="h-4 w-4 text-purple-600" />
      })
    }
    
    return sections
  }, [brandDnaCompletion, tBrandDna])

  // Check if domain verification is pending
  const isDomainVerificationPending = useMemo(() => {
    return currentWorkspace?.searchConfig?.status === 'verification_pending'
  }, [currentWorkspace?.searchConfig?.status])

  // Calculate pending actions count (invitations + incomplete brand DNA sections + domain verification)
  const pendingActionsCount = useMemo(() => {
    return pendingInvitations.length + incompleteBrandDnaSections.length + (isDomainVerificationPending ? 1 : 0)
  }, [pendingInvitations.length, incompleteBrandDnaSections.length, isDomainVerificationPending])


  // Don't render until mounted to avoid SSR/hydration issues
  if (!mounted) {
    return (
      <header className="sticky top-0 z-40 w-full bg-white dark:bg-background border-b border-gray-200 dark:border-palette-cream/10">
        <div className="flex h-20 items-center justify-between px-16 xl:px-20 2xl:px-24">
          <div className="flex items-center flex-1 max-w-md">
            <div className="w-full h-9 rounded-md bg-accent/10 dark:bg-accent/20" />
          </div>
          <div className="flex items-center gap-1 md:gap-2">
            <div className="h-9 w-9 rounded-md bg-gray-100" />
            <div className="h-9 w-9 rounded-md bg-gray-100" />
            <div className="h-9 w-9 rounded-md bg-gray-100" />
            <div className="h-9 w-9 rounded-md bg-gray-100" />
            <div className="h-9 w-9 rounded-full bg-accent/10 dark:bg-accent/20" />
          </div>
        </div>
      </header>
    )
  }

  return (
    <>
      <header className={`sticky top-0 z-40 w-full bg-white dark:bg-background border-b border-gray-200 dark:border-palette-cream/10 ${showCampaignSidebar ? 'md:ml-[20rem]' : ''}`}>
        <div className={`flex h-20 items-center justify-between ${showCampaignSidebar ? 'pl-2 xl:pl-3 2xl:pl-4 pr-16 xl:pr-20 2xl:pr-24' : 'px-16 xl:px-20 2xl:px-24'}`}>
          {/* Left: Search Bar - Hidden on mobile */}
          <div className="hidden md:flex items-center flex-1 max-w-md relative">
            <CommandPalette 
              open={commandPaletteOpen} 
              onOpenChange={setCommandPaletteOpen}
              searchQuery={searchQuery}
              onSearchQueryChange={setSearchQuery}
              trigger={
                <div className="relative w-full" onClick={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                }}>
                  <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground dark:text-palette-cream/50 pointer-events-none z-10" />
                  <Input
                    type="search"
                    placeholder={t('search')}
                    value={searchQuery}
                    onChange={(e) => {
                      setSearchQuery(e.target.value)
                      if (!commandPaletteOpen) {
                        setCommandPaletteOpen(true)
                      }
                    }}
                    onFocus={(e) => {
                      e.preventDefault()
                      e.stopPropagation()
                      setCommandPaletteOpen(true)
                    }}
                    onClick={(e) => {
                      e.preventDefault()
                      e.stopPropagation()
                      setCommandPaletteOpen(true)
                    }}
                    className="w-full pl-9 pr-16 h-9 border-0 bg-gray-100 dark:bg-palette-dark-lighter focus:bg-gray-100 dark:focus:bg-palette-dark-lighter placeholder:text-muted-foreground dark:placeholder:text-palette-cream/50 relative z-10"
                  />
                  <kbd className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none hidden sm:inline-flex h-5 select-none items-center gap-1 rounded border border-gray-300 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter px-1.5 font-mono text-[10px] font-medium text-gray-600 dark:text-palette-cream/70 opacity-100 z-10">
                    <span className="text-xs">⌘</span>K
                  </kbd>
                </div>
              }
            />
          </div>

        {/* Right: Action Icons */}
        <div className="flex items-center justify-evenly md:justify-end flex-1 md:flex-initial gap-0 md:gap-2">
          <Button
            variant="ghost"
            size="icon"
            className="h-9 w-9 md:h-9 md:w-9 text-gray-600 dark:text-palette-cream/60 hover:text-gray-900 dark:hover:text-palette-cream hover:bg-accent/10 dark:hover:bg-accent"
            title="Dashboard"
            onClick={() => {
              if (currentWorkspace) {
                router.push(`/workspace/${currentWorkspace.id}/dashboard`)
              }
            }}
          >
            <Grid className="h-5 w-5" />
          </Button>

          <Button
            variant="ghost"
            size="icon"
            className="h-9 w-9 md:h-9 md:w-9 text-gray-600 dark:text-palette-cream/60 hover:text-gray-900 dark:hover:text-palette-cream hover:bg-accent/10 dark:hover:bg-accent"
            title="Support"
            onClick={() => {
              if (currentWorkspace) {
                router.push(`/workspace/${currentWorkspace.id}/support`)
              }
            }}
          >
            <HelpCircle className="h-5 w-5" />
          </Button>

          <ThemeToggle />

          <Popover open={notificationsOpen} onOpenChange={setNotificationsOpen}>
            <PopoverTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="h-9 w-9 md:h-9 md:w-9 text-gray-600 dark:text-palette-cream/60 hover:text-gray-900 dark:hover:text-palette-cream hover:bg-accent/10 dark:hover:bg-accent relative"
                title={tTooltips('notifications')}
              >
                <Bell className="h-5 w-5" />
                {pendingActionsCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 h-5 w-5 rounded-full bg-red-500 text-white text-xs font-semibold flex items-center justify-center border-2 border-white dark:border-background">
                    {pendingActionsCount > 99 ? '99+' : pendingActionsCount}
                  </span>
                )}
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-80 p-0 bg-white dark:bg-palette-dark-lighter border border-gray-300 dark:border-border z-[100] opacity-100" align="end">
              <div className="p-4">
                <h3 className="font-semibold text-sm mb-3">{tPendingActions('title')}</h3>
                <div className="space-y-2 max-h-[400px] overflow-y-auto">
                  {/* Pending Invitations */}
                  {pendingInvitations.length > 0 && (
                    <button
                      onClick={() => {
                        if (currentWorkspace) {
                          router.push(`/workspace/${currentWorkspace.id}/dashboard`)
                        }
                        setNotificationsOpen(false)
                      }}
                      className="w-full flex items-center gap-3 p-2 rounded-md hover:bg-accent/10 dark:hover:bg-accent text-left"
                    >
                      <Mail className="h-4 w-4 text-muted-foreground" />
                      <div className="flex-1">
                        <div className="text-sm font-medium text-gray-900 dark:text-palette-cream">
                          {pendingInvitations.length} {pendingInvitations.length === 1 ? tPendingActions('pendingInvitation') : tPendingActions('pendingInvitations')}
                        </div>
                        <div className="text-xs text-muted-foreground">{tPendingActions('workspaceInvitations')}</div>
                      </div>
                    </button>
                  )}
                  
                  {/* Domain Verification Pending */}
                  {isDomainVerificationPending && (
                    <button
                      onClick={() => {
                        setWorkspaceSettingsModalOpen(true)
                        setNotificationsOpen(false)
                      }}
                      className={`w-full flex items-center justify-between p-2 rounded-md hover:bg-accent/10 dark:hover:bg-accent text-left group ${pendingInvitations.length > 0 ? 'pt-2 border-t border-border' : ''}`}
                    >
                      <div className="flex items-center gap-3">
                        <Globe className="h-4 w-4 text-blue-600" />
                        <div>
                          <div className="text-sm font-medium text-gray-900 dark:text-palette-cream">{tPendingActions('domainVerification')}</div>
                          <div className="text-xs text-muted-foreground">{tPendingActions('verifyDomain')}</div>
                        </div>
                      </div>
                      <ArrowRight className="h-4 w-4 text-muted-foreground group-hover:text-gray-900 dark:group-hover:text-palette-cream transition-colors" />
                    </button>
                  )}
                  
                  {/* Incomplete Brand DNA Sections */}
                  {incompleteBrandDnaSections.length > 0 && (
                    <div className={`space-y-2 ${(pendingInvitations.length > 0 || isDomainVerificationPending) ? 'pt-2 border-t border-border' : ''}`}>
                      {incompleteBrandDnaSections.map((section) => (
                        <button
                          key={section.nameKey}
                          onClick={() => {
                            setWorkspaceSettingsModalOpen(true)
                            setNotificationsOpen(false)
                          }}
                          className="w-full flex items-center justify-between p-2 rounded-md hover:bg-accent/10 dark:hover:bg-accent text-left group"
                        >
                          <div className="flex items-center gap-3">
                            {section.icon}
                            <div>
                              <div className="text-sm font-medium text-gray-900 dark:text-palette-cream">{section.name}</div>
                              <div className="text-xs text-muted-foreground">{section.completion} {tPendingActions('complete')}</div>
                            </div>
                          </div>
                          <ArrowRight className="h-4 w-4 text-muted-foreground group-hover:text-gray-900 dark:group-hover:text-palette-cream transition-colors" />
                        </button>
                      ))}
                    </div>
                  )}
                  
                  {pendingActionsCount === 0 && (
                    <div className="text-sm text-muted-foreground text-center py-4">
                      {tPendingActions('noPendingActions')}
                    </div>
                  )}
                </div>
              </div>
            </PopoverContent>
          </Popover>

          <Button
            data-tour="new-post"
            size="icon"
            className="hidden md:flex h-9 w-9 bg-palette-dark dark:bg-palette-orange hover:bg-palette-dark/90 text-white rounded-full ml-1"
            title="Compose"
            onClick={() => {
              if (currentWorkspace) {
                router.push(`/workspace/${currentWorkspace.id}/compose`)
              }
            }}
          >
            <Plus className="h-5 w-5" />
          </Button>
        </div>
      </div>
      </header>
      
      {/* Workspace Settings Modal */}
      {currentWorkspace && (
        <WorkspaceSettingsModal
          open={workspaceSettingsModalOpen}
          onOpenChange={setWorkspaceSettingsModalOpen}
          initialTab={1}
        />
      )}
    </>
  )
}

