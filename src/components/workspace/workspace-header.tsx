'use client'

import React, { useState, useEffect, useMemo } from 'react'
import {
  Search, HelpCircle, Bell, Plus, FileText, Mail, Building2, ArrowRight,
  ChevronDown, Settings, RotateCcw, BarChart3, Calendar, PenTool, Share2,
  Image as ImageIcon, MessageSquare, LogOut, TrendingUp, CreditCard, Users,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useRouter } from 'next/navigation'
import { useSafePathname } from '@/hooks/use-safe-pathname'
import { useWorkspace } from '@/contexts/workspace-context'
import { useAuth } from '@/components/auth/auth-context'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { db } from '@/lib/firebase'
import { collection, query, where, getDocs, getDocFromServer, getDoc, doc } from 'firebase/firestore'
import { WorkspaceInvitation, BrandDNA } from '@/types/database'
import { DatabaseService } from '@/services/database-service'
import {
  calculateBrandIdentityCompletion,
  calculateContentGuidelinesCompletion
} from '@/lib/brand-dna-completion'
import { useTranslations } from 'next-intl'
import { CommandPalette } from '@/components/workspace/command-palette'
import { WorkspaceSettingsModal } from '@/components/forms/brand-dna/workspace-settings-modal'
import { TeamModal } from '@/components/workspace/team-modal'
import { SupportModal } from '@/components/workspace/support-modal'
import { CreateWorkspaceDialog } from '@/components/forms/workspaces/create-workspace-form'
import { RestoreWorkspaceDialog } from '@/components/workspaces/restore-workspace-dialog'
import { ThemeToggle } from '@/components/ui/theme-toggle'
import { getImageUrl } from '@/lib/image-utils'
import { cn } from '@/components/ui/utils'
import { Crown } from 'lucide-react'

// Navigation items for the horizontal nav bar
const NAV_ITEMS = [
  { key: 'agent', path: 'chat', icon: MessageSquare, matchPath: '/chat', dataTour: 'nav-chat' },
  { key: 'compose', path: 'compose', icon: PenTool, matchPath: '/compose', dataTour: 'nav-compose' },
  { key: 'posts', path: 'posts', icon: FileText, matchPath: '/posts', dataTour: 'nav-posts' },
  { key: 'calendar', path: 'calendar', icon: Calendar, matchPath: '/calendar', dataTour: 'nav-calendar' },
  { key: 'media', path: 'media', icon: ImageIcon, matchPath: '/media', dataTour: 'nav-media' },
  { key: 'socials', path: 'socials', icon: Share2, matchPath: '/socials', dataTour: 'nav-socials' },
  { key: 'analytics', path: 'analytics', icon: BarChart3, matchPath: '/analytics', dataTour: 'nav-analytics' },
] as const

// Compact trial banner for the top navbar — fetches directly from API to avoid stale cache
function TrialPill() {
  const { user } = useAuth()
  const router = useRouter()
  const [trialData, setTrialData] = React.useState<{ isTrialing: boolean; trialEnd: string | null } | null>(null)

  React.useEffect(() => {
    if (!user) return
    let cancelled = false

    const fetchStatus = async () => {
      try {
        const token = await user.getIdToken()
        const res = await fetch('/api/user/subscription', {
          headers: { Authorization: `Bearer ${token}` },
        })
        if (!res.ok) return
        const data = await res.json()
        if (!cancelled && data) {
          setTrialData({
            isTrialing: data.subscriptionStatus === 'trialing',
            trialEnd: data.trialEnd || null,
          })
        }
      } catch {
        // Silently fail
      }
    }

    fetchStatus()
    return () => { cancelled = true }
  }, [user])

  if (!trialData?.isTrialing || !trialData.trialEnd) return null

  const now = new Date()
  const trialEnd = new Date(trialData.trialEnd)
  const daysLeft = Math.max(0, Math.ceil((trialEnd.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)))
  const isExpired = daysLeft === 0

  return (
    <button
      onClick={() => router.push('/billing')}
      className={cn(
        'hidden md:flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium transition-all',
        isExpired
          ? 'bg-red-500/10 text-red-500 hover:bg-red-500/20 border border-red-500/20'
          : 'bg-amber-500/10 text-amber-600 dark:text-amber-400 hover:bg-amber-500/20 border border-amber-500/20'
      )}
    >
      <Crown className="h-3 w-3" />
      <span>{isExpired ? 'Trial expired' : `${daysLeft}d left`}</span>
      <span className="text-[10px] opacity-60">Upgrade</span>
    </button>
  )
}

export function WorkspaceHeader() {
  const t = useTranslations('common')
  const tNav = useTranslations('navigation')
  const tPendingActions = useTranslations('analytics.pendingActions')
  const tBrandDna = useTranslations('analytics.brandDna')
  const tTooltips = useTranslations('tooltips')

  const [searchQuery, setSearchQuery] = useState('')
  const [mounted, setMounted] = useState(false)
  const [pendingInvitations, setPendingInvitations] = useState<WorkspaceInvitation[]>([])
  const [notificationsOpen, setNotificationsOpen] = useState(false)
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false)
  const [brandDnaCompletion, setBrandDnaCompletion] = useState({ brandIdentity: 0, contentGuidelines: 0 })
  const [workspaceSettingsModalOpen, setWorkspaceSettingsModalOpen] = useState(false)
  const [selectedWorkspaceForSettings, setSelectedWorkspaceForSettings] = useState<typeof workspaces[0] | null>(null)
  const [workspaceSettingsModalTab, setWorkspaceSettingsModalTab] = useState(1)
  const [teamModalOpen, setTeamModalOpen] = useState(false)
  const [supportModalOpen, setSupportModalOpen] = useState(false)
  const [restoreDialogOpen, setRestoreDialogOpen] = useState(false)
  const [hasDeletedWorkspaces, setHasDeletedWorkspaces] = useState(false)
  const [logoUrl, setLogoUrl] = useState<string | null>(null)
  const [workspaceLogos, setWorkspaceLogos] = useState<Record<string, string | null>>({})
  const [logoutLoading, setLogoutLoading] = useState(false)

  const router = useRouter()
  const pathname = useSafePathname()
  const { currentWorkspace, workspaces, setCurrentWorkspace, refreshData, loading } = useWorkspace()
  const { user, userProfile, logout } = useAuth()

  useEffect(() => { setMounted(true) }, [])

  // --- Workspace selector logic (from sidebar) ---

  const getIcon = (name: string) => {
    if (name.length <= 2) return name.toUpperCase()
    return name.substring(0, 1).toUpperCase()
  }

  // Check deleted workspaces
  useEffect(() => {
    const checkDeletedWorkspaces = async () => {
      if (!user?.uid) { setHasDeletedWorkspaces(false); return }
      try {
        const deleted = await DatabaseService.getDeletedWorkspacesByUser(user.uid)
        setHasDeletedWorkspaces(deleted.length > 0)
      } catch { setHasDeletedWorkspaces(false) }
    }
    checkDeletedWorkspaces()
  }, [user?.uid, workspaces])

  // Load current workspace logo
  useEffect(() => {
    setLogoUrl(null)
    const loadLogo = async () => {
      if (!currentWorkspace?.id) { setLogoUrl(null); return }
      try {
        let brandDnaDoc
        try { brandDnaDoc = await getDocFromServer(doc(db, 'brand_dna', currentWorkspace.id)) }
        catch { brandDnaDoc = await getDoc(doc(db, 'brand_dna', currentWorkspace.id)) }
        if (brandDnaDoc.exists()) {
          const brandDna = brandDnaDoc.data() as BrandDNA
          setLogoUrl(brandDna.brandIdentity?.branding?.logo || null)
        } else { setLogoUrl(null) }
      } catch { setLogoUrl(null) }
    }
    loadLogo()
  }, [currentWorkspace?.id])

  // Load all workspace logos
  useEffect(() => {
    setWorkspaceLogos({})
    const loadWorkspaceLogos = async () => {
      const logos: Record<string, string | null> = {}
      await Promise.all(workspaces.map(async (workspace) => {
        try {
          let brandDnaDoc
          try { brandDnaDoc = await getDocFromServer(doc(db, 'brand_dna', workspace.id)) }
          catch { brandDnaDoc = await getDoc(doc(db, 'brand_dna', workspace.id)) }
          if (brandDnaDoc.exists()) {
            const brandDna = brandDnaDoc.data() as BrandDNA
            logos[workspace.id] = brandDna.brandIdentity?.branding?.logo || null
          } else { logos[workspace.id] = null }
        } catch { logos[workspace.id] = null }
      }))
      setWorkspaceLogos(logos)
    }
    if (workspaces.length > 0) loadWorkspaceLogos()
  }, [workspaces])

  const handleWorkspaceCreated = async () => { await refreshData() }

  const handleWorkspaceSettingsClick = (workspace: typeof workspaces[0], e: React.MouseEvent) => {
    e.stopPropagation()
    setSelectedWorkspaceForSettings(workspace)
    setWorkspaceSettingsModalTab(3)
    setWorkspaceSettingsModalOpen(true)
  }

  const handleWorkspaceClick = async (workspace: typeof workspaces[0]) => {
    await setCurrentWorkspace(workspace)
    const pathParts = pathname ? pathname.split('/') : []
    const workspaceIndex = pathParts.indexOf('workspace')
    let pagePath = 'chat'
    if (workspaceIndex !== -1 && pathParts.length > workspaceIndex + 2) {
      pagePath = pathParts.slice(workspaceIndex + 2).join('/')
    }
    router.push(`/workspace/${workspace.id}/${pagePath}`)
  }

  // --- Keyboard shortcut for command palette ---
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === 'k' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault()
        setCommandPaletteOpen((open) => !open)
        if (!commandPaletteOpen) {
          setTimeout(() => {
            const searchInput = document.querySelector('input[type="search"]') as HTMLInputElement
            searchInput?.focus()
          }, 100)
        }
      }
      if (e.key === 'Escape' && commandPaletteOpen) {
        setCommandPaletteOpen(false)
        setSearchQuery('')
      }
    }
    document.addEventListener('keydown', down)
    return () => document.removeEventListener('keydown', down)
  }, [commandPaletteOpen])

  // --- Notifications logic ---
  useEffect(() => {
    const fetchPendingInvitations = async () => {
      if (!user?.email) { setPendingInvitations([]); return }
      try {
        const invitationsRef = collection(db, 'workspace_invitations')
        const q = query(invitationsRef, where('invitedEmail', '==', user.email.toLowerCase()), where('status', '==', 'pending'))
        const snapshot = await getDocs(q)
        setPendingInvitations(snapshot.docs.map(d => ({ id: d.id, ...d.data() })) as WorkspaceInvitation[])
      } catch { setPendingInvitations([]) }
    }
    fetchPendingInvitations()
  }, [user?.email])

  useEffect(() => {
    const loadBrandDnaCompletion = async () => {
      if (!currentWorkspace) return
      try {
        const brandDnaDoc = await DatabaseService.getDoc(`brand_dna/${currentWorkspace.id}`)
        if (brandDnaDoc.exists()) {
          const brandDna = brandDnaDoc.data() as BrandDNA
          setBrandDnaCompletion({
            brandIdentity: calculateBrandIdentityCompletion(brandDna),
            contentGuidelines: calculateContentGuidelinesCompletion(brandDna)
          })
        } else { setBrandDnaCompletion({ brandIdentity: 0, contentGuidelines: 0 }) }
      } catch { setBrandDnaCompletion({ brandIdentity: 0, contentGuidelines: 0 }) }
    }
    loadBrandDnaCompletion()
  }, [currentWorkspace])

  const incompleteBrandDnaSections = useMemo(() => {
    const sections: Array<{ name: string; nameKey: string; completion: number; icon: React.ReactNode }> = []
    if (brandDnaCompletion.brandIdentity < 100) {
      sections.push({ name: tBrandDna('brandIdentity'), nameKey: 'brandIdentity', completion: brandDnaCompletion.brandIdentity, icon: <Building2 className="h-4 w-4 text-orange-600" /> })
    }
    if (brandDnaCompletion.contentGuidelines < 100) {
      sections.push({ name: tBrandDna('contentGuidelines'), nameKey: 'contentGuidelines', completion: brandDnaCompletion.contentGuidelines, icon: <FileText className="h-4 w-4 text-purple-600" /> })
    }
    return sections
  }, [brandDnaCompletion, tBrandDna])

  const pendingActionsCount = useMemo(() => pendingInvitations.length + incompleteBrandDnaSections.length, [pendingInvitations.length, incompleteBrandDnaSections.length])

  // --- User menu ---
  const handleLogout = async () => {
    if (logoutLoading) return
    setLogoutLoading(true)
    try { await logout(); router.push('/') }
    catch { router.push('/') }
    finally { setLogoutLoading(false) }
  }

  const displayName = userProfile?.displayName || user?.displayName || 'User'
  const userEmail = user?.email || 'No email'
  const userAvatar = userProfile?.photoURL || user?.photoURL || ''
  const getInitials = (name: string) => name.split(' ').map(w => w.charAt(0)).join('').toUpperCase().slice(0, 2)

  if (!mounted) {
    return (
      <header className="sticky top-0 z-40 w-full bg-white dark:bg-background border-b border-gray-200 dark:border-palette-cream/10">
        <div className="flex h-14 items-center gap-4 px-4">
          <div className="w-8 h-8 rounded-lg bg-accent/10 dark:bg-accent/20" />
          <div className="flex-1" />
          <div className="flex items-center gap-2">
            <div className="h-8 w-8 rounded-md bg-gray-100" />
            <div className="h-8 w-8 rounded-md bg-gray-100" />
          </div>
        </div>
      </header>
    )
  }

  return (
    <>
      <header className="sticky top-0 z-40 w-full bg-white dark:bg-background border-b border-gray-200 dark:border-palette-cream/10">
        <div className="flex h-14 items-center gap-2 px-3 md:px-4">
          {/* Left: Workspace Selector */}
          <div className="flex-shrink-0">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  data-tour="workspace-dropdown"
                  className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-gray-50 dark:hover:bg-palette-dark-lighter/50 transition-all"
                >
                  <Avatar className="w-7 h-7 flex-shrink-0 rounded-lg">
                    {logoUrl ? (
                      <AvatarImage src={getImageUrl(logoUrl)} alt={currentWorkspace?.name || ''} className="object-contain p-0.5" />
                    ) : null}
                    <AvatarFallback className="bg-sidebar-accent text-sidebar-accent-foreground font-bold text-xs rounded-lg">
                      {currentWorkspace?.name ? getIcon(currentWorkspace.name) : 'W'}
                    </AvatarFallback>
                  </Avatar>
                  <span className="hidden md:block text-sm font-medium text-gray-900 dark:text-palette-cream truncate max-w-[120px]">
                    {currentWorkspace?.name || tNav('selectWorkspace')}
                  </span>
                  <ChevronDown className="h-3.5 w-3.5 text-gray-500 flex-shrink-0" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-64 bg-white dark:bg-palette-dark border-gray-300 dark:border-gray-700 max-h-96 flex flex-col p-0 overflow-hidden">
                <div className="p-1 overflow-y-auto flex-1 min-h-0 mention-dropdown-scrollbar">
                  {loading ? (
                    <div className="text-center py-4 text-sm text-gray-600 dark:text-palette-cream/70">{tNav('loading')}</div>
                  ) : workspaces.length === 0 ? (
                    <div className="text-center py-4 text-sm text-gray-600 dark:text-palette-cream/70">{tNav('noWorkspaces')}</div>
                  ) : (
                    workspaces.map((workspace) => (
                      <div key={workspace.id} className="flex items-center justify-between px-2 py-1.5 min-w-0 group hover:bg-gray-50 dark:hover:bg-palette-dark-lighter/50 rounded transition-colors">
                        <DropdownMenuItem
                          className="flex items-center gap-2 cursor-pointer flex-1 p-0 hover:!bg-transparent focus:!bg-transparent data-[highlighted]:!bg-transparent"
                          onClick={() => handleWorkspaceClick(workspace)}
                        >
                          <Avatar className="w-6 h-6 flex-shrink-0 rounded-lg">
                            {workspaceLogos[workspace.id] ? (
                              <AvatarImage src={getImageUrl(workspaceLogos[workspace.id]!)} alt={workspace.name} className="object-contain p-0.5" />
                            ) : null}
                            <AvatarFallback className="bg-palette-blue text-white font-bold text-xs rounded-lg">
                              {getIcon(workspace.name)}
                            </AvatarFallback>
                          </Avatar>
                          <span className={`text-sm truncate flex-1 ${currentWorkspace?.id === workspace.id ? 'font-semibold' : ''}`}>
                            {workspace.name}
                          </span>
                        </DropdownMenuItem>
                        <button
                          className="opacity-0 group-hover:opacity-100 rounded p-0.5 transition-opacity hover:bg-gray-100 dark:hover:bg-gray-700"
                          onClick={(e) => handleWorkspaceSettingsClick(workspace, e)}
                        >
                          <Settings className="h-3.5 w-3.5 text-gray-500 hover:text-gray-700 dark:text-palette-cream/50 flex-shrink-0" />
                        </button>
                      </div>
                    ))
                  )}
                </div>
                <div className="border-t border-gray-300 dark:border-gray-700 p-2 flex-shrink-0 space-y-1">
                  <CreateWorkspaceDialog
                    onSuccess={handleWorkspaceCreated}
                    trigger={
                      <button className="w-full flex items-center gap-2 py-2 px-2 cursor-pointer hover:bg-gray-50 dark:hover:bg-palette-dark-lighter/50 rounded text-gray-700 dark:text-palette-cream/70">
                        <Plus className="h-4 w-4" />
                        <span className="text-sm font-medium">{tNav('createWorkspace')}</span>
                      </button>
                    }
                  />
                  {hasDeletedWorkspaces && (
                    <button
                      className="w-full flex items-center gap-2 py-2 px-2 cursor-pointer hover:bg-gray-50 dark:hover:bg-palette-dark-lighter/50 rounded text-gray-700 dark:text-palette-cream/70"
                      onClick={() => setRestoreDialogOpen(true)}
                    >
                      <RotateCcw className="h-4 w-4" />
                      <span className="text-sm font-medium">{tNav('restoreWorkspace')}</span>
                    </button>
                  )}
                </div>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>

          {/* Separator */}
          <div className="hidden md:block h-6 w-px bg-gray-200 dark:bg-palette-cream/10 flex-shrink-0" />

          {/* Center: Navigation Items - Desktop only */}
          {currentWorkspace && (
            <nav className="hidden md:flex items-center gap-0.5 flex-1 min-w-0 overflow-x-auto scrollbar-hide">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon
                const isActive = pathname?.includes(item.matchPath) || false
                return (
                  <TooltipProvider key={item.key} delayDuration={300}>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button
                          data-tour={'dataTour' in item ? item.dataTour : undefined}
                          onClick={() => router.push(`/workspace/${currentWorkspace.id}/${item.path}`)}
                          className={cn(
                            'flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-sm font-medium transition-all whitespace-nowrap',
                            isActive
                              ? 'bg-gray-100 dark:bg-palette-dark-lighter/50 text-gray-900 dark:text-palette-cream'
                              : 'text-gray-600 dark:text-palette-cream/60 hover:text-gray-900 dark:hover:text-palette-cream hover:bg-gray-50 dark:hover:bg-palette-dark-lighter/30'
                          )}
                        >
                          <Icon className="h-4 w-4 flex-shrink-0" />
                          <span className="hidden lg:inline">{tNav(item.key)}</span>
                        </button>
                      </TooltipTrigger>
                      <TooltipContent side="bottom" className="lg:hidden bg-palette-navy text-white border-palette-navy">
                        <p>{tNav(item.key)}</p>
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                )
              })}
            </nav>
          )}

          {/* Right: Search + Actions + User */}
          <div className="flex items-center gap-1 md:gap-1.5 ml-auto flex-shrink-0">
            {/* Free trial upgrade banner */}
            <TrialPill />

            {/* Search - Desktop */}
            <div className="hidden md:flex items-center relative">
              <CommandPalette
                open={commandPaletteOpen}
                onOpenChange={setCommandPaletteOpen}
                searchQuery={searchQuery}
                onSearchQueryChange={setSearchQuery}
                trigger={
                  <div className="relative" onClick={(e) => { e.preventDefault(); e.stopPropagation() }}>
                    <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground dark:text-palette-cream/50 pointer-events-none z-10" />
                    <Input
                      type="search"
                      placeholder={t('search')}
                      value={searchQuery}
                      onChange={(e) => { setSearchQuery(e.target.value); if (!commandPaletteOpen) setCommandPaletteOpen(true) }}
                      onFocus={(e) => { e.preventDefault(); e.stopPropagation(); setCommandPaletteOpen(true) }}
                      onClick={(e) => { e.preventDefault(); e.stopPropagation(); setCommandPaletteOpen(true) }}
                      className="w-[240px] xl:w-[320px] pl-8 pr-12 h-8 text-sm border-0 bg-gray-100 dark:bg-palette-dark-lighter focus:bg-gray-100 dark:focus:bg-palette-dark-lighter placeholder:text-muted-foreground dark:placeholder:text-palette-cream/50 relative z-10"
                    />
                    <kbd className="absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none hidden xl:inline-flex h-4 select-none items-center gap-0.5 rounded border border-gray-300 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter px-1 font-mono text-[9px] font-medium text-gray-500 dark:text-palette-cream/60 z-10">
                      <span className="text-[10px]">&#8984;</span>K
                    </kbd>
                  </div>
                }
              />
            </div>

            <ThemeToggle />

            {/* Support */}
            <TooltipProvider delayDuration={300}>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-gray-500 dark:text-palette-cream/50 hover:text-gray-900 dark:hover:text-palette-cream hover:bg-accent/10 dark:hover:bg-accent"
                    onClick={() => setSupportModalOpen(true)}
                  >
                    <HelpCircle className="h-4 w-4" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom" className="bg-palette-navy text-white border-palette-navy">
                  <p>Support</p>
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>

            {/* Team */}
            <TooltipProvider delayDuration={300}>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-gray-500 dark:text-palette-cream/50 hover:text-gray-900 dark:hover:text-palette-cream hover:bg-accent/10 dark:hover:bg-accent"
                    onClick={() => setTeamModalOpen(true)}
                  >
                    <Users className="h-4 w-4" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom" className="bg-palette-navy text-white border-palette-navy">
                  <p>{tTooltips('team')}</p>
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>

            {/* Settings */}
            <TooltipProvider delayDuration={300}>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-gray-500 dark:text-palette-cream/50 hover:text-gray-900 dark:hover:text-palette-cream hover:bg-accent/10 dark:hover:bg-accent"
                    onClick={() => {
                      if (currentWorkspace) {
                        setSelectedWorkspaceForSettings(currentWorkspace)
                        setWorkspaceSettingsModalTab(3)
                        setWorkspaceSettingsModalOpen(true)
                      }
                    }}
                  >
                    <Settings className="h-4 w-4" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom" className="bg-palette-navy text-white border-palette-navy">
                  <p>{tTooltips('settings')}</p>
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>

            {/* Notifications */}
            <Popover open={notificationsOpen} onOpenChange={setNotificationsOpen}>
              <PopoverTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 text-gray-500 dark:text-palette-cream/50 hover:text-gray-900 dark:hover:text-palette-cream hover:bg-accent/10 dark:hover:bg-accent relative"
                  title={tTooltips('notifications')}
                >
                  <Bell className="h-4 w-4" />
                  {pendingActionsCount > 0 && (
                    <span className="absolute -top-0.5 -right-0.5 h-4 w-4 rounded-full bg-red-500 text-white text-[10px] font-semibold flex items-center justify-center border-2 border-white dark:border-background">
                      {pendingActionsCount > 9 ? '9+' : pendingActionsCount}
                    </span>
                  )}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-80 p-0 bg-white dark:bg-palette-dark-lighter border border-gray-300 dark:border-border z-[100] opacity-100" align="end">
                <div className="p-4">
                  <h3 className="font-semibold text-sm mb-3">{tPendingActions('title')}</h3>
                  <div className="space-y-2 max-h-[400px] overflow-y-auto">
                    {pendingInvitations.length > 0 && (
                      <button
                        onClick={() => { if (currentWorkspace) router.push(`/workspace/${currentWorkspace.id}/chat`); setNotificationsOpen(false) }}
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
                    {incompleteBrandDnaSections.length > 0 && (
                      <div className={`space-y-2 ${pendingInvitations.length > 0 ? 'pt-2 border-t border-border' : ''}`}>
                        {incompleteBrandDnaSections.map((section) => (
                          <button
                            key={section.nameKey}
                            onClick={() => {
                              if (currentWorkspace) {
                                const tab = section.nameKey === 'brandIdentity' ? 1 : 2
                                setSelectedWorkspaceForSettings(currentWorkspace)
                                setWorkspaceSettingsModalTab(tab)
                                setWorkspaceSettingsModalOpen(true)
                              }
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

            {/* User Menu */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button className="flex items-center justify-center h-8 w-8 rounded-full hover:bg-accent/10 dark:hover:bg-accent transition-colors ml-0.5">
                  <Avatar className="h-7 w-7 rounded-full">
                    {userAvatar ? <AvatarImage src={userAvatar} alt={displayName} /> : null}
                    <AvatarFallback className="rounded-full text-xs">{getInitials(displayName)}</AvatarFallback>
                  </Avatar>
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent className="w-56 rounded-lg shadow-lg border-gray-300 dark:border-gray-700 bg-white dark:bg-palette-dark" align="end" sideOffset={8}>
                <DropdownMenuLabel className="p-0 font-normal">
                  <div className="flex items-center gap-2 px-2 py-2 text-left text-sm">
                    <Avatar className="h-8 w-8 rounded-full">
                      {userAvatar ? <AvatarImage src={userAvatar} alt={displayName} /> : null}
                      <AvatarFallback className="rounded-full">{getInitials(displayName)}</AvatarFallback>
                    </Avatar>
                    <div className="grid flex-1 text-left text-sm leading-tight min-w-0">
                      <span className="truncate font-medium">{displayName}</span>
                      <span className="truncate text-xs text-muted-foreground">{userEmail}</span>
                    </div>
                  </div>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                  <DropdownMenuItem onClick={() => router.push(`/workspace/${currentWorkspace?.id}/usage`)} className="cursor-pointer">
                    <TrendingUp className="w-4 h-4 mr-2" />
                    {tNav('usage')}
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => router.push('/billing')} className="cursor-pointer">
                    <CreditCard className="w-4 h-4 mr-2" />
                    {tNav('billing')}
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => router.push(`/workspace/${currentWorkspace?.id}/settings`)} className="cursor-pointer">
                    <Settings className="w-4 h-4 mr-2" />
                    {tNav('settings')}
                  </DropdownMenuItem>
                </DropdownMenuGroup>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={handleLogout} disabled={logoutLoading} className="cursor-pointer text-red-600 dark:text-red-400 focus:text-red-600 dark:focus:text-red-400">
                  <LogOut className="w-4 h-4 mr-2" />
                  {logoutLoading ? tNav('loggingOut') : tNav('signOut')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </header>

      {/* Workspace Settings Modal */}
      {selectedWorkspaceForSettings && (
        <WorkspaceSettingsModal
          open={workspaceSettingsModalOpen}
          onOpenChange={(open) => { setWorkspaceSettingsModalOpen(open); if (!open) setSelectedWorkspaceForSettings(null) }}
          workspace={selectedWorkspaceForSettings}
          initialTab={workspaceSettingsModalTab}
        />
      )}

      {/* Fallback: Settings modal opened from notifications */}
      {!selectedWorkspaceForSettings && currentWorkspace && (
        <WorkspaceSettingsModal
          open={workspaceSettingsModalOpen}
          onOpenChange={setWorkspaceSettingsModalOpen}
          initialTab={1}
        />
      )}

      {/* Team Modal */}
      <TeamModal
        open={teamModalOpen}
        onOpenChange={setTeamModalOpen}
      />

      {/* Support Modal */}
      <SupportModal
        open={supportModalOpen}
        onOpenChange={setSupportModalOpen}
      />

      {/* Restore Workspace Dialog */}
      <RestoreWorkspaceDialog
        open={restoreDialogOpen}
        onOpenChange={setRestoreDialogOpen}
      />
    </>
  )
}
