"use client"

import * as React from "react"
import { useRouter } from "@/i18n/routing"
import { useSafePathname } from "@/hooks/use-safe-pathname"
import { useState, useEffect } from "react"
import { useTranslations } from "next-intl"
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Plus,
  Settings,
  BarChart3,
  Calendar,
  FileText,
  PenTool,
  Image as ImageIcon,
  RotateCcw,
  MessageSquare,
  Share2,
} from "lucide-react"

import { NavUser } from "./nav-user"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  useSidebar,
} from "@/components/ui/sidebar"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { CreateWorkspaceDialog } from "@/components/forms/workspaces/create-workspace-form"
import { RestoreWorkspaceDialog } from "@/components/workspaces/restore-workspace-dialog"
import { useAuth } from "@/components/auth/auth-context"
import { useWorkspace } from "@/contexts/workspace-context"
import { useSubscription } from "@/hooks/use-subscription"
import { DatabaseService } from "@/services/database-service"
import { getImageUrl } from "@/lib/image-utils"
import { BrandDNA } from "@/types/database"
import { getDocFromServer, getDoc, doc } from "firebase/firestore"
import { db } from "@/lib/firebase"
import { Crown } from "lucide-react"

// Trial banner component for free trial users
function TrialBanner({ isCollapsed }: { isCollapsed: boolean }) {
  const { subscription, subscriptionStatus } = useSubscription()
  const router = useRouter()

  const justPaid = typeof window !== 'undefined' && localStorage.getItem('antwork_payment_completed') === 'true'
  if (justPaid || !subscriptionStatus.isTrialing || !subscription?.trialEnd) return null

  const now = new Date()
  const trialEnd = new Date(subscription.trialEnd)
  const daysLeft = Math.max(0, Math.ceil((trialEnd.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)))
  const isExpired = daysLeft === 0

  if (isCollapsed) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            onClick={() => router.push('/pricing')}
            className={`flex items-center justify-center w-full p-1.5 transition-all ${
              isExpired
                ? 'bg-red-500/10 text-red-400 hover:bg-red-500/15'
                : 'bg-[#1a1a1a] text-palette-orange hover:bg-[#222]'
            }`}
          >
            <Crown className="h-3.5 w-3.5" />
          </button>
        </TooltipTrigger>
        <TooltipContent side="right" className="bg-[#0F0F0F] text-[#FAFAFA] border-[#2a2a2a] font-jetbrains text-xs">
          <p>{isExpired ? 'Trial expired — Subscribe now' : `Free trial — ${daysLeft} days left`}</p>
        </TooltipContent>
      </Tooltip>
    )
  }

  return (
    <button
      onClick={() => router.push('/pricing')}
      className={`w-full flex items-center gap-2 px-3 py-2 transition-all ${
        isExpired
          ? 'bg-red-500/10 hover:bg-red-500/15 border-t border-red-500/20'
          : 'bg-[#1a1a1a] hover:bg-[#222] border-t border-[#2a2a2a]'
      }`}
    >
      <Crown className={`h-3 w-3 flex-shrink-0 ${isExpired ? 'text-red-400' : 'text-[#4B5563]'}`} />
      <span className={`font-jetbrains text-[11px] font-medium truncate ${isExpired ? 'text-red-400' : 'text-[#9CA3AF]'}`}>
        {isExpired ? 'Trial expired' : `Free trial — ${daysLeft}d`}
      </span>
      <span className={`ml-auto font-jetbrains text-[10px] font-semibold ${isExpired ? 'text-red-400' : 'text-palette-orange'}`}>Upgrade</span>
    </button>
  )
}

export function AppSidebar({ ...props }: React.ComponentProps<typeof Sidebar>) {
  const { user } = useAuth()
  const { state, toggleSidebar } = useSidebar()
  const router = useRouter()
  const pathname = useSafePathname()
  const t = useTranslations('navigation')
  const { 
    currentWorkspace, 
    workspaces, 
    setCurrentWorkspace,
    refreshData,
    loading
  } = useWorkspace()
  
  const isCollapsed = state === "collapsed"
  const [logoUrl, setLogoUrl] = useState<string | null>(null)
  const [workspaceLogos, setWorkspaceLogos] = useState<Record<string, string | null>>({})
  const [restoreDialogOpen, setRestoreDialogOpen] = useState(false)
  const [hasDeletedWorkspaces, setHasDeletedWorkspaces] = useState(false)

  // Get icon from name (first letter or first two letters)
  const getIcon = (name: string) => {
    if (name.length <= 2) return name.toUpperCase()
    return name.substring(0, 1).toUpperCase()
  }

  // Check if user has deleted workspaces (for showing restore option)
  useEffect(() => {
    const checkDeletedWorkspaces = async () => {
      if (!user?.uid) {
        setHasDeletedWorkspaces(false)
        return
      }
      try {
        const deleted = await DatabaseService.getDeletedWorkspacesByUser(user.uid)
        setHasDeletedWorkspaces(deleted.length > 0)
      } catch (error) {
        console.error('Error checking deleted workspaces:', error)
        setHasDeletedWorkspaces(false)
      }
    }
    checkDeletedWorkspaces()
  }, [user?.uid, workspaces]) // Re-check when workspaces change (after delete or restore)

  // Load logo from brand DNA for current workspace
  useEffect(() => {
    // Clear logo immediately when workspace changes to prevent showing stale data
    setLogoUrl(null)
    
    const loadLogo = async () => {
      if (!currentWorkspace?.id) {
        setLogoUrl(null)
        return
      }
      try {
        // Try getDocFromServer first to bypass cache, fallback to getDoc if it fails
        let brandDnaDoc
        try {
          brandDnaDoc = await getDocFromServer(doc(db, 'brand_dna', currentWorkspace.id))
        } catch (serverError) {
          // Fallback to regular getDoc if getDocFromServer fails (e.g., offline)
          console.warn('getDocFromServer failed, using getDoc:', serverError)
          brandDnaDoc = await getDoc(doc(db, 'brand_dna', currentWorkspace.id))
        }
        
        if (brandDnaDoc.exists()) {
          const brandDna = brandDnaDoc.data() as BrandDNA
          const logo = brandDna.brandIdentity?.branding?.logo
          setLogoUrl(logo || null)
        } else {
          setLogoUrl(null)
        }
      } catch (error) {
        console.error('Error loading logo:', error)
        setLogoUrl(null)
      }
    }
    loadLogo()
  }, [currentWorkspace?.id])

  // Load logos from brand DNA for all workspaces
  useEffect(() => {
    // Clear logos immediately when workspaces change
    setWorkspaceLogos({})
    
    const loadWorkspaceLogos = async () => {
      const logos: Record<string, string | null> = {}
      try {
        // Use getDocFromServer to bypass cache and get fresh data
        await Promise.all(
          workspaces.map(async (workspace) => {
            try {
              // Try getDocFromServer first, fallback to getDoc
              let brandDnaDoc
              try {
                brandDnaDoc = await getDocFromServer(doc(db, 'brand_dna', workspace.id))
              } catch {
                // Fallback to regular getDoc if getDocFromServer fails
                brandDnaDoc = await getDoc(doc(db, 'brand_dna', workspace.id))
              }
              
              if (brandDnaDoc.exists()) {
                const brandDna = brandDnaDoc.data() as BrandDNA
                const logo = brandDna.brandIdentity?.branding?.logo
                logos[workspace.id] = logo || null
              } else {
                logos[workspace.id] = null
              }
            } catch (error) {
              console.error(`Error loading logo for workspace ${workspace.id}:`, error)
              logos[workspace.id] = null
            }
          })
        )
        setWorkspaceLogos(logos)
      } catch (error) {
        console.error('Error loading workspace logos:', error)
      }
    }
    if (workspaces.length > 0) {
      loadWorkspaceLogos()
    }
  }, [workspaces])

  // Handlers for dialogs with refresh
  const handleWorkspaceCreated = async () => {
    await refreshData()
  }

  const handleWorkspaceSettingsClick = (workspace: typeof workspaces[0], e: React.MouseEvent) => {
    e.stopPropagation()
    router.push(`/workspace/${workspace.id}/settings`)
  }

  const handleWorkspaceClick = async (workspace: typeof workspaces[0]) => {
    await setCurrentWorkspace(workspace)
    
    // Extract the current page path after the workspace ID
    // e.g., /workspace/123/posts -> /posts
    const pathParts = pathname ? pathname.split('/') : []
    const workspaceIndex = pathParts.indexOf('workspace')
    
    // Get the path after /workspace/{workspaceId}
    let pagePath = 'agent' // default to agent
    if (workspaceIndex !== -1 && pathParts.length > workspaceIndex + 2) {
      // Join everything after the workspaceId
      pagePath = pathParts.slice(workspaceIndex + 2).join('/')
    }
    
    router.push(`/workspace/${workspace.id}/${pagePath}`)
  }

  return (
    <>
    <Sidebar collapsible="icon" {...props}>
      <TooltipProvider delayDuration={0}>
        <SidebarHeader className="relative flex flex-row items-center gap-2 p-3 h-14 border-b border-[#1a1a1a]">
          {/* Workspace Selector */}
          <div className="flex-1 min-w-0">
            <DropdownMenu>
              {isCollapsed ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <DropdownMenuTrigger asChild>
                      <button 
                        data-tour="workspace-dropdown"
                        className="flex items-center justify-center w-full p-2 hover:bg-[#1a1a1a] transition-all"
                      >
                        <Avatar className="w-7 h-7 flex-shrink-0 rounded border border-[#2a2a2a]">
                          {logoUrl ? (
                            <AvatarImage src={getImageUrl(logoUrl)} alt={currentWorkspace?.name || ''} className="object-contain p-0.5" />
                          ) : null}
                          <AvatarFallback className="rounded bg-[#1a1a1a] text-[#4B5563] font-jetbrains text-[10px] font-semibold">
                            {currentWorkspace?.name ? getIcon(currentWorkspace.name) : user?.displayName ? getIcon(user.displayName) : 'W'}
                          </AvatarFallback>
                        </Avatar>
                      </button>
                    </DropdownMenuTrigger>
                  </TooltipTrigger>
                  <TooltipContent side="right" className="bg-[#0F0F0F] text-[#FAFAFA] border-[#2a2a2a] font-jetbrains text-xs">
                    <p>{currentWorkspace?.name || t('selectWorkspace')}</p>
                  </TooltipContent>
                </Tooltip>
              ) : (
                <DropdownMenuTrigger asChild>
                  <button
                    data-tour="workspace-dropdown"
                    className="flex items-center gap-2.5 w-full p-2 hover:bg-[#1a1a1a] transition-all"
                  >
                    <Avatar className="w-7 h-7 flex-shrink-0 rounded border border-[#2a2a2a]">
                      {logoUrl ? (
                        <AvatarImage src={getImageUrl(logoUrl)} alt={currentWorkspace?.name || ''} className="object-contain p-0.5" />
                      ) : null}
                      <AvatarFallback className="rounded bg-[#1a1a1a] text-[#4B5563] font-jetbrains text-[10px] font-semibold">
                        {currentWorkspace?.name ? getIcon(currentWorkspace.name) : user?.displayName ? getIcon(user.displayName) : 'W'}
                      </AvatarFallback>
                    </Avatar>
                    <div className="flex-1 text-left min-w-0">
                      <div className="font-jetbrains text-[12px] font-semibold text-[#FAFAFA] truncate">
                        {currentWorkspace?.name || t('selectWorkspace')}
                      </div>
                    </div>
                    <ChevronDown className="h-3.5 w-3.5 text-[#4B5563] flex-shrink-0" />
                  </button>
                </DropdownMenuTrigger>
              )}
              <DropdownMenuContent align="start" className="w-60 bg-[#0F0F0F] border-[#2a2a2a] max-h-96 flex flex-col p-0 overflow-hidden rounded-none shadow-2xl">
                <div className="p-1 overflow-y-auto flex-1 min-h-0 mention-dropdown-scrollbar">
                  {loading ? (
                    <div className="text-center py-4 font-jetbrains text-[11px] text-[#4B5563]">{t('loading')}</div>
                  ) : workspaces.length === 0 ? (
                    <div className="text-center py-4 font-jetbrains text-[11px] text-[#4B5563]">{t('noWorkspaces')}</div>
                  ) : (
                    workspaces.map((workspace) => (
                      <div key={workspace.id} className="flex items-center justify-between px-2 py-1.5 min-w-0 group hover:bg-[#1a1a1a] transition-colors">
                        <DropdownMenuItem
                          className="flex items-center gap-2 cursor-pointer flex-1 p-0 hover:!bg-transparent focus:!bg-transparent data-[highlighted]:!bg-transparent dark:hover:!bg-transparent dark:focus:!bg-transparent"
                          onClick={() => handleWorkspaceClick(workspace)}
                        >
                          <Avatar className="w-5 h-5 flex-shrink-0 rounded border border-[#2a2a2a]">
                            {workspaceLogos[workspace.id] ? (
                              <AvatarImage src={getImageUrl(workspaceLogos[workspace.id]!)} alt={workspace.name} className="object-contain p-0.5" />
                            ) : null}
                            <AvatarFallback className="rounded bg-[#1a1a1a] text-[#4B5563] font-jetbrains text-[9px] font-semibold">
                              {getIcon(workspace.name)}
                            </AvatarFallback>
                          </Avatar>
                          <span className={`font-jetbrains text-[11px] truncate flex-1 text-[#9CA3AF] ${currentWorkspace?.id === workspace.id ? 'font-semibold text-[#FAFAFA]' : ''}`}>
                            {workspace.name}
                          </span>
                        </DropdownMenuItem>
                        <button
                          className="opacity-0 group-hover:opacity-100 p-0.5 transition-opacity hover:bg-[#2a2a2a]"
                          onClick={(e) => handleWorkspaceSettingsClick(workspace, e)}
                        >
                          <Settings className="h-3 w-3 text-[#4B5563] hover:text-[#9CA3AF] flex-shrink-0" />
                        </button>
                      </div>
                    ))
                  )}
                </div>
                
                {/* Create Workspace & Restore Buttons */}
                <div className="border-t border-[#1a1a1a] p-1.5 flex-shrink-0 space-y-0.5">
                  <CreateWorkspaceDialog
                    onSuccess={handleWorkspaceCreated}
                    trigger={
                      <button className="w-full flex items-center gap-2 py-1.5 px-2 cursor-pointer hover:bg-[#1a1a1a] text-[#4B5563] hover:text-[#9CA3AF] transition-colors">
                        <Plus className="h-3.5 w-3.5" />
                        <span className="font-jetbrains text-[11px] font-medium">{t('createWorkspace')}</span>
                      </button>
                    }
                  />
                  {hasDeletedWorkspaces && (
                    <button
                      className="w-full flex items-center gap-2 py-1.5 px-2 cursor-pointer hover:bg-[#1a1a1a] text-[#4B5563] hover:text-[#9CA3AF] transition-colors"
                      onClick={() => setRestoreDialogOpen(true)}
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span className="font-jetbrains text-[11px] font-medium">{t('restoreWorkspace')}</span>
                    </button>
                  )}
                </div>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </SidebarHeader>
        
        <SidebarContent className="px-2 pt-4 pb-4 scrollbar-hide">

        {/* Navigation */}
        {currentWorkspace && (
          <div>
            <div className="space-y-0.5">
              {/* Agent */}
              {isCollapsed ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      onClick={() => router.push(`/workspace/${currentWorkspace.id}/chat`)}
                      className={`flex items-center gap-3 py-2 px-3 transition-all w-full justify-center ${
                        pathname?.includes('/chat')
                          ? 'bg-[#FF6D1F]/10 text-[#FF6D1F] font-semibold'
                          : 'hover:bg-[#1a1a1a] text-[#4B5563] hover:text-[#9CA3AF]'
                      }`}
                    >
                      <MessageSquare className="h-4 w-4 flex-shrink-0" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="right" className="bg-[#0F0F0F] text-[#FAFAFA] border-[#2a2a2a] font-jetbrains text-xs">
                    <p>{t('agent')}</p>
                  </TooltipContent>
                </Tooltip>
              ) : (
                <button
                  onClick={() => router.push(`/workspace/${currentWorkspace.id}/chat`)}
                  className={`flex items-center gap-3 py-2 px-3 transition-all w-full ${
                    pathname?.includes('/chat')
                      ? 'bg-[#FF6D1F]/10 text-[#FF6D1F] font-semibold'
                      : 'hover:bg-[#1a1a1a] text-[#4B5563] hover:text-[#9CA3AF]'
                  }`}
                >
                  <MessageSquare className="h-4 w-4 flex-shrink-0" />
                  <span className="font-jetbrains text-[11px] font-medium">{t('agent')}</span>
                </button>
              )}

              {/* Compose View */}
              {isCollapsed ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      onClick={() => router.push(`/workspace/${currentWorkspace.id}/compose`)}
                      className={`flex items-center gap-3 py-2 px-3 transition-all w-full justify-center ${
                        pathname?.includes('/compose')
                          ? 'bg-[#FF6D1F]/10 text-[#FF6D1F] font-semibold'
                          : 'hover:bg-[#1a1a1a] text-[#4B5563] hover:text-[#9CA3AF]'
                      }`}
                    >
                      <PenTool className="h-4 w-4 flex-shrink-0" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="right" className="bg-[#0F0F0F] text-[#FAFAFA] border-[#2a2a2a] font-jetbrains text-xs">
                    <p>{t('compose')}</p>
                  </TooltipContent>
                </Tooltip>
              ) : (
                <button
                  data-tour="compose"
                  onClick={() => router.push(`/workspace/${currentWorkspace.id}/compose`)}
                  className={`flex items-center gap-3 py-2 px-3 transition-all w-full ${
                    pathname?.includes('/compose')
                      ? 'bg-[#FF6D1F]/10 text-[#FF6D1F] font-semibold'
                      : 'hover:bg-[#1a1a1a] text-[#4B5563] hover:text-[#9CA3AF]'
                  }`}
                >
                  <PenTool className="h-4 w-4 flex-shrink-0" />
                  <span className="font-jetbrains text-[11px] font-medium">{t('compose')}</span>
                </button>
              )}

              {/* Calendar View */}
              {isCollapsed ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button 
                      onClick={() => router.push(`/workspace/${currentWorkspace.id}/calendar`)}
                      className={`flex items-center gap-3 py-2 px-3 transition-all w-full justify-center ${
                        pathname?.includes('/calendar') 
                          ? 'bg-[#FF6D1F]/10 text-[#FF6D1F] font-semibold' 
                          : 'hover:bg-[#1a1a1a] text-[#4B5563] hover:text-[#9CA3AF]'
                      }`}
                    >
                      <Calendar className="h-4 w-4 flex-shrink-0" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="right" className="bg-[#0F0F0F] text-[#FAFAFA] border-[#2a2a2a] font-jetbrains text-xs">
                    <p>{t('calendar')}</p>
                  </TooltipContent>
                </Tooltip>
              ) : (
                <button
                  data-tour="calendar"
                  onClick={() => router.push(`/workspace/${currentWorkspace.id}/calendar`)}
                  className={`flex items-center gap-3 py-2 px-3 transition-all w-full ${
                    pathname?.includes('/calendar')
                      ? 'bg-[#FF6D1F]/10 text-[#FF6D1F] font-semibold'
                      : 'hover:bg-[#1a1a1a] text-[#4B5563] hover:text-[#9CA3AF]'
                  }`}
                >
                  <Calendar className="h-4 w-4 flex-shrink-0" />
                  <span className="font-jetbrains text-[11px] font-medium">{t('calendar')}</span>
                </button>
              )}

              {/* Posts View */}
              {isCollapsed ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      onClick={() => router.push(`/workspace/${currentWorkspace.id}/posts`)}
                      className={`flex items-center gap-3 py-2 px-3 transition-all w-full justify-center ${
                        pathname?.includes('/posts')
                          ? 'bg-[#FF6D1F]/10 text-[#FF6D1F] font-semibold'
                          : 'hover:bg-[#1a1a1a] text-[#4B5563] hover:text-[#9CA3AF]'
                      }`}
                    >
                      <FileText className="h-4 w-4 flex-shrink-0" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="right" className="bg-[#0F0F0F] text-[#FAFAFA] border-[#2a2a2a] font-jetbrains text-xs max-w-xs">
                    <p>{t('posts')}</p>
                  </TooltipContent>
                </Tooltip>
              ) : (
                <button
                  data-tour="posts"
                  onClick={() => router.push(`/workspace/${currentWorkspace.id}/posts`)}
                  className={`flex items-center gap-3 py-2 px-3 transition-all w-full ${
                    pathname?.includes('/posts')
                      ? 'bg-[#FF6D1F]/10 text-[#FF6D1F] font-semibold'
                      : 'hover:bg-[#1a1a1a] text-[#4B5563] hover:text-[#9CA3AF]'
                  }`}
                >
                  <FileText className="h-4 w-4 flex-shrink-0" />
                  <span className="font-jetbrains text-[11px] font-medium">{t('posts')}</span>
                </button>
              )}

              {/* Media View */}
              {isCollapsed ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button 
                      onClick={() => router.push(`/workspace/${currentWorkspace.id}/media`)}
                      className={`flex items-center gap-3 py-2 px-3 transition-all w-full justify-center ${
                        pathname?.includes('/media') 
                          ? 'bg-[#FF6D1F]/10 text-[#FF6D1F] font-semibold' 
                          : 'hover:bg-[#1a1a1a] text-[#4B5563] hover:text-[#9CA3AF]'
                      }`}
                    >
                      <ImageIcon className="h-4 w-4 flex-shrink-0" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="right" className="bg-[#0F0F0F] text-[#FAFAFA] border-[#2a2a2a] font-jetbrains text-xs">
                    <p>{t('media')}</p>
                  </TooltipContent>
                </Tooltip>
              ) : (
                <button
                  data-tour="media"
                  onClick={() => router.push(`/workspace/${currentWorkspace.id}/media`)}
                  className={`flex items-center gap-3 py-2 px-3 transition-all w-full ${
                    pathname?.includes('/media')
                      ? 'bg-[#FF6D1F]/10 text-[#FF6D1F] font-semibold'
                      : 'hover:bg-[#1a1a1a] text-[#4B5563] hover:text-[#9CA3AF]'
                  }`}
                >
                  <ImageIcon className="h-4 w-4 flex-shrink-0" />
                  <span className="font-jetbrains text-[11px] font-medium">{t('media')}</span>
                </button>
              )}

              {/* Socials View */}
              {isCollapsed ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      onClick={() => router.push(`/workspace/${currentWorkspace.id}/socials`)}
                      className={`flex items-center gap-3 py-2 px-3 transition-all w-full justify-center ${
                        pathname?.includes('/socials')
                          ? 'bg-[#FF6D1F]/10 text-[#FF6D1F] font-semibold'
                          : 'hover:bg-[#1a1a1a] text-[#4B5563] hover:text-[#9CA3AF]'
                      }`}
                    >
                      <Share2 className="h-4 w-4 flex-shrink-0" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="right" className="bg-[#0F0F0F] text-[#FAFAFA] border-[#2a2a2a] font-jetbrains text-xs">
                    <p>{t('socials')}</p>
                  </TooltipContent>
                </Tooltip>
              ) : (
                <button
                  onClick={() => router.push(`/workspace/${currentWorkspace.id}/socials`)}
                  className={`flex items-center gap-3 py-2 px-3 transition-all w-full ${
                    pathname?.includes('/socials')
                      ? 'bg-[#FF6D1F]/10 text-[#FF6D1F] font-semibold'
                      : 'hover:bg-[#1a1a1a] text-[#4B5563] hover:text-[#9CA3AF]'
                  }`}
                >
                  <Share2 className="h-4 w-4 flex-shrink-0" />
                  <span className="font-jetbrains text-[11px] font-medium">{t('socials')}</span>
                </button>
              )}

              {/* Analytics */}
              {isCollapsed ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      onClick={() => router.push(`/workspace/${currentWorkspace.id}/analytics`)}
                      className={`flex items-center gap-3 py-2 px-3 transition-all w-full justify-center ${
                        pathname?.includes('/analytics')
                          ? 'bg-[#FF6D1F]/10 text-[#FF6D1F] font-semibold'
                          : 'hover:bg-[#1a1a1a] text-[#4B5563] hover:text-[#9CA3AF]'
                      }`}
                    >
                      <BarChart3 className="h-4 w-4 flex-shrink-0" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="right" className="bg-[#0F0F0F] text-[#FAFAFA] border-[#2a2a2a] font-jetbrains text-xs">
                    <p>{t('analytics')}</p>
                  </TooltipContent>
                </Tooltip>
              ) : (
                <button
                  onClick={() => router.push(`/workspace/${currentWorkspace.id}/analytics`)}
                  className={`flex items-center gap-3 py-2 px-3 transition-all w-full ${
                    pathname?.includes('/analytics')
                      ? 'bg-[#FF6D1F]/10 text-[#FF6D1F] font-semibold'
                      : 'hover:bg-[#1a1a1a] text-[#4B5563] hover:text-[#9CA3AF]'
                  }`}
                >
                  <BarChart3 className="h-4 w-4 flex-shrink-0" />
                  <span className="font-jetbrains text-[11px] font-medium">{t('analytics')}</span>
                </button>
              )}

            </div>
          </div>
        )}

        </SidebarContent>
      </TooltipProvider>
      
      <SidebarFooter className="p-0">
        {/* Free trial upgrade banner */}
        <TrialBanner isCollapsed={isCollapsed} />

        <NavUser />
      </SidebarFooter>
      
      {/* Restore Workspace Dialog */}
      <RestoreWorkspaceDialog
        open={restoreDialogOpen}
        onOpenChange={setRestoreDialogOpen}
      />
    </Sidebar>
    
    {/* Collapsible trigger - positioned outside sidebar in main content area */}
    <TooltipProvider delayDuration={0}>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            onClick={toggleSidebar}
            className="group fixed top-1/2 -translate-y-1/2 z-50 w-6 h-8 hidden md:flex items-center justify-center transition-all duration-200"
            style={{ left: isCollapsed ? 'calc(var(--sidebar-width-icon, 3rem) + 32px)' : 'calc(var(--sidebar-width, 16rem) + 12px)' }}
            aria-label={isCollapsed ? t('expandSidebar') : t('collapseSidebar')}
          >
            <div className="h-8 w-0.5 bg-[#2a2a2a] group-hover:opacity-0 transition-opacity" />
            <div className="absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
              {isCollapsed ? (
                <ChevronRight className="h-4 w-4 text-[#4B5563]" />
              ) : (
                <ChevronLeft className="h-4 w-4 text-[#4B5563]" />
              )}
            </div>
          </button>
        </TooltipTrigger>
        <TooltipContent side="right" className="bg-[#0F0F0F] text-[#FAFAFA] border-[#2a2a2a] font-jetbrains text-xs">
          <p>{isCollapsed ? t('expandSidebar') : t('collapseSidebar')}</p>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
    </>
  )
}