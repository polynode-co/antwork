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
  Megaphone,
  Share2,
  LayoutDashboard,
  Calendar,
  FileText,
  PenTool,
  Users,
  Image as ImageIcon,
  RotateCcw,
  Bot,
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
import { WorkspaceSettingsModal } from "@/components/forms/brand-dna/workspace-settings-modal"
import { RestoreWorkspaceDialog } from "@/components/workspaces/restore-workspace-dialog"
import { useAuth } from "@/components/auth/auth-context"
import { useWorkspace } from "@/contexts/workspace-context"
import { DatabaseService } from "@/services/database-service"
import { getImageUrl } from "@/lib/image-utils"
import { BrandDNA } from "@/types/database"
import { getDocFromServer, getDoc, doc } from "firebase/firestore"
import { db } from "@/lib/firebase"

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
  const [workspaceSettingsModalOpen, setWorkspaceSettingsModalOpen] = useState(false)
  const [selectedWorkspaceForSettings, setSelectedWorkspaceForSettings] = useState<typeof workspaces[0] | null>(null)
  const [workspaceSettingsModalTab, setWorkspaceSettingsModalTab] = useState(1)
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
    setSelectedWorkspaceForSettings(workspace)
    setWorkspaceSettingsModalTab(3)
    setWorkspaceSettingsModalOpen(true)
  }

  const handleWorkspaceClick = async (workspace: typeof workspaces[0]) => {
    await setCurrentWorkspace(workspace)
    
    // Extract the current page path after the workspace ID
    // e.g., /workspace/123/posts -> /posts
    const pathParts = pathname ? pathname.split('/') : []
    const workspaceIndex = pathParts.indexOf('workspace')
    
    // Get the path after /workspace/{workspaceId}
    let pagePath = 'dashboard' // default to dashboard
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
        <SidebarHeader className="relative flex flex-row items-center gap-2 p-4 h-20 border-b border-gray-200 dark:border-palette-cream/10">
          {/* Workspace Selector */}
          <div className="flex-1 min-w-0">
            <DropdownMenu>
              {isCollapsed ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <DropdownMenuTrigger asChild>
                      <button 
                        data-tour="workspace-dropdown"
                        className="flex items-center justify-center w-full p-3 rounded-lg hover:bg-gray-50 dark:hover:bg-palette-dark-lighter/50 hover:shadow-sm transition-all"
                      >
                        <Avatar className="w-8 h-8 flex-shrink-0 rounded-lg">
                          {logoUrl ? (
                            <AvatarImage src={getImageUrl(logoUrl)} alt={currentWorkspace?.name || ''} className="object-contain p-0.5" />
                          ) : null}
                          <AvatarFallback className="bg-sidebar-accent text-sidebar-accent-foreground font-bold text-sm rounded-lg">
                            {currentWorkspace?.name ? getIcon(currentWorkspace.name) : user?.displayName ? getIcon(user.displayName) : 'W'}
                          </AvatarFallback>
                        </Avatar>
                      </button>
                    </DropdownMenuTrigger>
                  </TooltipTrigger>
                  <TooltipContent side="right" className="bg-palette-navy text-white border-palette-navy">
                    <p>{currentWorkspace?.name || t('selectWorkspace')}</p>
                  </TooltipContent>
                </Tooltip>
              ) : (
                <DropdownMenuTrigger asChild>
                  <button 
                    data-tour="workspace-dropdown"
                    className="flex items-center gap-3 w-full p-3 rounded-lg hover:bg-gray-50 dark:hover:bg-palette-dark-lighter/50 hover:shadow-sm transition-all"
                  >
                    <Avatar className="w-8 h-8 flex-shrink-0 rounded-lg">
                      {logoUrl ? (
                        <AvatarImage src={getImageUrl(logoUrl)} alt={currentWorkspace?.name || ''} className="object-contain p-0.5" />
                      ) : null}
                      <AvatarFallback className="bg-sidebar-accent text-sidebar-accent-foreground font-bold text-sm rounded-lg">
                        {currentWorkspace?.name ? getIcon(currentWorkspace.name) : user?.displayName ? getIcon(user.displayName) : 'W'}
                      </AvatarFallback>
                    </Avatar>
                    <div className="flex-1 text-left min-w-0">
                      <div className="font-medium text-base text-sidebar-foreground truncate">
                        {currentWorkspace?.name || t('selectWorkspace')}
                      </div>
                    </div>
                    <ChevronDown className="h-4 w-4 text-sidebar-foreground flex-shrink-0" />
                  </button>
                </DropdownMenuTrigger>
              )}
              <DropdownMenuContent align="start" className="w-64 bg-sidebar border-gray-300 dark:border-gray-700 max-h-96 flex flex-col p-0 overflow-hidden">
                <div className="p-1 overflow-y-auto flex-1 min-h-0 mention-dropdown-scrollbar">
                  {loading ? (
                    <div className="text-center py-4 text-sm text-sidebar-foreground">{t('loading')}</div>
                  ) : workspaces.length === 0 ? (
                    <div className="text-center py-4 text-sm text-sidebar-foreground">{t('noWorkspaces')}</div>
                  ) : (
                    workspaces.map((workspace) => (
                      <div key={workspace.id} className="flex items-center justify-between px-2 py-1.5 min-w-0 group hover:bg-gray-50 dark:hover:bg-palette-dark-lighter/50 rounded transition-colors">
                        <DropdownMenuItem 
                          className="flex items-center gap-2 cursor-pointer flex-1 p-0 hover:!bg-transparent focus:!bg-transparent data-[highlighted]:!bg-transparent dark:hover:!bg-transparent dark:focus:!bg-transparent"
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
                          <span className={`text-sm truncate flex-1 text-sidebar-foreground ${currentWorkspace?.id === workspace.id ? 'font-semibold' : ''}`}>
                            {workspace.name}
                          </span>
                        </DropdownMenuItem>
                        <button
                          className="opacity-0 group-hover:opacity-100 rounded p-0.5 transition-opacity hover:bg-gray-100 dark:hover:bg-gray-700"
                          onClick={(e) => handleWorkspaceSettingsClick(workspace, e)}
                        >
                          <Settings className="h-3.5 w-3.5 text-sidebar-foreground hover:text-sidebar-foreground flex-shrink-0" />
                        </button>
                      </div>
                    ))
                  )}
                </div>
                
                {/* Create Workspace & Restore Buttons */}
                <div className="border-t border-gray-300 dark:border-gray-700 p-2 flex-shrink-0 space-y-1">
                  <CreateWorkspaceDialog
                    onSuccess={handleWorkspaceCreated}
                    trigger={
                      <button className="w-full flex items-center gap-2 py-2 px-2 cursor-pointer hover:bg-gray-50 dark:hover:bg-palette-dark-lighter/50 rounded text-sidebar-foreground hover:text-sidebar-foreground">
                        <Plus className="h-4 w-4" />
                        <span className="text-base font-medium">{t('createWorkspace')}</span>
                      </button>
                    }
                  />
                  {hasDeletedWorkspaces && (
                    <button
                      className="w-full flex items-center gap-2 py-2 px-2 cursor-pointer hover:bg-gray-50 dark:hover:bg-palette-dark-lighter/50 rounded text-sidebar-foreground hover:text-sidebar-foreground"
                      onClick={() => setRestoreDialogOpen(true)}
                    >
                      <RotateCcw className="h-4 w-4" />
                      <span className="text-base font-medium">{t('restoreWorkspace')}</span>
                    </button>
                  )}
                </div>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </SidebarHeader>
        
        <SidebarContent className="p-4">

        {/* Overview Section */}
        {currentWorkspace && (
          <div className="mb-6">
            {!isCollapsed && <h3 className="text-base font-semibold text-sidebar-foreground mb-3">{t('overview')}</h3>}
            <div className="space-y-1">
              {/* Dashboard */}
              {isCollapsed ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button 
                      onClick={() => router.push(`/workspace/${currentWorkspace.id}/dashboard`)}
                      className={`flex items-center gap-3 p-3 rounded-lg transition-all w-full justify-center ${
                        pathname?.includes('/dashboard') 
                          ? 'bg-gray-100 dark:bg-palette-dark-lighter/50 text-sidebar-foreground font-semibold' 
                          : 'hover:bg-gray-50 dark:hover:bg-palette-dark-lighter/50 hover:shadow-sm text-sidebar-foreground hover:text-sidebar-foreground'
                      }`}
                    >
                      <LayoutDashboard className="h-5 w-5 flex-shrink-0" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="right" className="bg-palette-navy text-white border-palette-navy">
                    <p>{t('dashboard')}</p>
                  </TooltipContent>
                </Tooltip>
              ) : (
                <button 
                  onClick={() => router.push(`/workspace/${currentWorkspace.id}/dashboard`)}
                  className={`flex items-center gap-3 p-3 rounded-lg transition-all w-full ${
                    pathname?.includes('/dashboard') 
                      ? 'bg-gray-100 dark:bg-palette-dark-lighter/50 text-sidebar-foreground font-semibold' 
                      : 'hover:bg-gray-50 dark:hover:bg-palette-dark-lighter/50 hover:shadow-sm text-sidebar-foreground hover:text-sidebar-foreground'
                  }`}
                >
                  <LayoutDashboard className="h-5 w-5 flex-shrink-0" />
                  <span className="text-base font-medium text-sidebar-foreground">{t('dashboard')}</span>
                </button>
              )}

            </div>
          </div>
        )}


        {/* Content Section */}
        {currentWorkspace && (
          <div className="mb-6">
            {!isCollapsed && <h3 className="text-base font-semibold text-sidebar-foreground mb-3">{t('content')}</h3>}
            <div className="space-y-1">
              {/* Compose View */}
              {isCollapsed ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button 
                      onClick={() => router.push(`/workspace/${currentWorkspace.id}/compose`)}
                      className={`flex items-center gap-3 p-3 rounded-lg transition-all w-full justify-center ${
                        pathname?.includes('/compose') 
                          ? 'bg-gray-100 dark:bg-palette-dark-lighter/50 text-sidebar-foreground font-semibold' 
                          : 'hover:bg-gray-50 dark:hover:bg-palette-dark-lighter/50 hover:shadow-sm text-sidebar-foreground hover:text-sidebar-foreground'
                      }`}
                    >
                      <PenTool className="h-5 w-5 flex-shrink-0" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="right" className="bg-palette-navy text-white border-palette-navy">
                    <p>{t('compose')}</p>
                  </TooltipContent>
                </Tooltip>
              ) : (
                <button
                  data-tour="compose"
                  onClick={() => router.push(`/workspace/${currentWorkspace.id}/compose`)}
                  className={`flex items-center gap-3 p-3 rounded-lg transition-all w-full ${
                    pathname?.includes('/compose')
                      ? 'bg-gray-100 dark:bg-palette-dark-lighter/50 text-sidebar-foreground font-semibold'
                      : 'hover:bg-gray-50 dark:hover:bg-palette-dark-lighter/50 hover:shadow-sm text-sidebar-foreground hover:text-sidebar-foreground'
                  }`}
                >
                  <PenTool className="h-5 w-5 flex-shrink-0" />
                  <span className="text-base font-medium text-sidebar-foreground">{t('compose')}</span>
                </button>
              )}

              {/* Calendar View */}
              {isCollapsed ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button 
                      onClick={() => router.push(`/workspace/${currentWorkspace.id}/calendar`)}
                      className={`flex items-center gap-3 p-3 rounded-lg transition-all w-full justify-center ${
                        pathname?.includes('/calendar') 
                          ? 'bg-gray-100 dark:bg-palette-dark-lighter/50 text-sidebar-foreground font-semibold' 
                          : 'hover:bg-gray-50 dark:hover:bg-palette-dark-lighter/50 hover:shadow-sm text-sidebar-foreground hover:text-sidebar-foreground'
                      }`}
                    >
                      <Calendar className="h-5 w-5 flex-shrink-0" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="right" className="bg-palette-navy text-white border-palette-navy">
                    <p>{t('calendar')}</p>
                  </TooltipContent>
                </Tooltip>
              ) : (
                <button
                  data-tour="calendar"
                  onClick={() => router.push(`/workspace/${currentWorkspace.id}/calendar`)}
                  className={`flex items-center gap-3 p-3 rounded-lg transition-all w-full ${
                    pathname?.includes('/calendar')
                      ? 'bg-gray-100 dark:bg-palette-dark-lighter/50 text-sidebar-foreground font-semibold'
                      : 'hover:bg-gray-50 dark:hover:bg-palette-dark-lighter/50 hover:shadow-sm text-sidebar-foreground hover:text-sidebar-foreground'
                  }`}
                >
                  <Calendar className="h-5 w-5 flex-shrink-0" />
                  <span className="text-base font-medium text-sidebar-foreground">{t('calendar')}</span>
                </button>
              )}

              {/* Campaigns View */}
              {isCollapsed ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button 
                      data-tour="campaigns"
                      onClick={() => router.push(`/workspace/${currentWorkspace.id}/campaigns`)}
                      className={`flex items-center gap-3 p-3 rounded-lg transition-all w-full justify-center ${
                        pathname?.endsWith('/campaigns') 
                          ? 'bg-gray-100 dark:bg-palette-dark-lighter/50 text-sidebar-foreground font-semibold' 
                          : 'hover:bg-gray-50 dark:hover:bg-palette-dark-lighter/50 hover:shadow-sm text-sidebar-foreground hover:text-sidebar-foreground'
                      }`}
                    >
                      <Megaphone className="h-5 w-5 flex-shrink-0" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="right" className="bg-palette-navy text-white border-palette-navy">
                    <p>{t('campaigns')}</p>
                  </TooltipContent>
                </Tooltip>
              ) : (
                <button 
                  data-tour="campaigns"
                  onClick={() => router.push(`/workspace/${currentWorkspace.id}/campaigns`)}
                  className={`flex items-center gap-3 p-3 rounded-lg transition-all w-full ${
                    pathname?.endsWith('/campaigns') 
                      ? 'bg-gray-100 dark:bg-palette-dark-lighter/50 text-sidebar-foreground font-semibold' 
                      : 'hover:bg-gray-50 dark:hover:bg-palette-dark-lighter/50 hover:shadow-sm text-sidebar-foreground hover:text-sidebar-foreground'
                  }`}
                >
                  <Megaphone className="h-5 w-5 flex-shrink-0" />
                  <span className="text-base font-medium text-sidebar-foreground">{t('campaigns')}</span>
                </button>
              )}

              {/* Posts View */}
              {isCollapsed ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      onClick={() => router.push(`/workspace/${currentWorkspace.id}/posts`)}
                      className={`flex items-center gap-3 p-3 rounded-lg transition-all w-full justify-center ${
                        pathname?.includes('/posts')
                          ? 'bg-gray-100 dark:bg-palette-dark-lighter/50 text-sidebar-foreground font-semibold'
                          : 'hover:bg-gray-50 dark:hover:bg-palette-dark-lighter/50 hover:shadow-sm text-sidebar-foreground hover:text-sidebar-foreground'
                      }`}
                    >
                      <FileText className="h-5 w-5 flex-shrink-0" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="right" className="bg-palette-navy text-white border-palette-navy max-w-xs">
                    <p>{t('posts')}</p>
                  </TooltipContent>
                </Tooltip>
              ) : (
                <button
                  data-tour="posts"
                  onClick={() => router.push(`/workspace/${currentWorkspace.id}/posts`)}
                  className={`flex items-center gap-3 p-3 rounded-lg transition-all w-full ${
                    pathname?.includes('/posts')
                      ? 'bg-gray-100 dark:bg-palette-dark-lighter/50 text-sidebar-foreground font-semibold'
                      : 'hover:bg-gray-50 dark:hover:bg-palette-dark-lighter/50 hover:shadow-sm text-sidebar-foreground hover:text-sidebar-foreground'
                  }`}
                >
                  <FileText className="h-5 w-5 flex-shrink-0" />
                  <span className="text-base font-medium text-sidebar-foreground">{t('posts')}</span>
                </button>
              )}

              {/* Media View */}
              {isCollapsed ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button 
                      onClick={() => router.push(`/workspace/${currentWorkspace.id}/media`)}
                      className={`flex items-center gap-3 p-3 rounded-lg transition-all w-full justify-center ${
                        pathname?.includes('/media') 
                          ? 'bg-gray-100 dark:bg-palette-dark-lighter/50 text-sidebar-foreground font-semibold' 
                          : 'hover:bg-gray-50 dark:hover:bg-palette-dark-lighter/50 hover:shadow-sm text-sidebar-foreground hover:text-sidebar-foreground'
                      }`}
                    >
                      <ImageIcon className="h-5 w-5 flex-shrink-0" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="right" className="bg-palette-navy text-white border-palette-navy">
                    <p>{t('media')}</p>
                  </TooltipContent>
                </Tooltip>
              ) : (
                <button
                  data-tour="media"
                  onClick={() => router.push(`/workspace/${currentWorkspace.id}/media`)}
                  className={`flex items-center gap-3 p-3 rounded-lg transition-all w-full ${
                    pathname?.includes('/media')
                      ? 'bg-gray-100 dark:bg-palette-dark-lighter/50 text-sidebar-foreground font-semibold'
                      : 'hover:bg-gray-50 dark:hover:bg-palette-dark-lighter/50 hover:shadow-sm text-sidebar-foreground hover:text-sidebar-foreground'
                  }`}
                >
                  <ImageIcon className="h-5 w-5 flex-shrink-0" />
                  <span className="text-base font-medium text-sidebar-foreground">{t('media')}</span>
                </button>
              )}

              {/* Agent */}
              {isCollapsed ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      onClick={() => router.push(`/workspace/${currentWorkspace.id}/agent`)}
                      className={`flex items-center gap-3 p-3 rounded-lg transition-all w-full justify-center ${
                        pathname?.includes('/agent')
                          ? 'bg-gray-100 dark:bg-palette-dark-lighter/50 text-sidebar-foreground font-semibold'
                          : 'hover:bg-gray-50 dark:hover:bg-palette-dark-lighter/50 hover:shadow-sm text-sidebar-foreground hover:text-sidebar-foreground'
                      }`}
                    >
                      <Bot className="h-5 w-5 flex-shrink-0" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="right" className="bg-palette-navy text-white border-palette-navy">
                    <p>{t('agent')}</p>
                  </TooltipContent>
                </Tooltip>
              ) : (
                <button
                  onClick={() => router.push(`/workspace/${currentWorkspace.id}/agent`)}
                  className={`flex items-center gap-3 p-3 rounded-lg transition-all w-full ${
                    pathname?.includes('/agent')
                      ? 'bg-gray-100 dark:bg-palette-dark-lighter/50 text-sidebar-foreground font-semibold'
                      : 'hover:bg-gray-50 dark:hover:bg-palette-dark-lighter/50 hover:shadow-sm text-sidebar-foreground hover:text-sidebar-foreground'
                  }`}
                >
                  <Bot className="h-5 w-5 flex-shrink-0" />
                  <span className="text-base font-medium text-sidebar-foreground">{t('agent')}</span>
                </button>
              )}
            </div>
          </div>
        )}

        {/* Configuration Section */}
        {currentWorkspace && (
          <div className="mb-6">
            {!isCollapsed && <h3 className="text-base font-semibold text-sidebar-foreground mb-3">{t('configuration')}</h3>}
            <div className="space-y-1">
              {/* Socials */}
              {isCollapsed ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button 
                      data-tour="social-connections"
                      onClick={() => router.push(`/workspace/${currentWorkspace.id}/socials`)}
                      className={`flex items-center gap-3 p-3 rounded-lg transition-all w-full justify-center ${
                        pathname?.includes('/socials') 
                          ? 'bg-gray-100 dark:bg-palette-dark-lighter/50 text-sidebar-foreground font-semibold' 
                          : 'hover:bg-gray-50 dark:hover:bg-palette-dark-lighter/50 hover:shadow-sm text-sidebar-foreground hover:text-sidebar-foreground'
                      }`}
                    >
                      <Share2 className="h-5 w-5 flex-shrink-0" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="right" className="bg-palette-navy text-white border-palette-navy">
                    <p>{t('socials')}</p>
                  </TooltipContent>
                </Tooltip>
              ) : (
                <button
                  data-tour="social-connections"
                  onClick={() => router.push(`/workspace/${currentWorkspace.id}/socials`)}
                  className={`flex items-center gap-3 p-3 rounded-lg transition-all w-full ${
                    pathname?.includes('/socials') 
                      ? 'bg-gray-100 dark:bg-palette-dark-lighter/50 text-sidebar-foreground font-semibold' 
                      : 'hover:bg-gray-50 dark:hover:bg-palette-dark-lighter/50 hover:shadow-sm text-sidebar-foreground hover:text-sidebar-foreground'
                  }`}
                >
                  <Share2 className="h-5 w-5 flex-shrink-0" />
                  <span className="text-base font-medium text-sidebar-foreground">{t('socials')}</span>
                </button>
              )}

              {/* Team */}
              {isCollapsed ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      onClick={() => router.push(`/workspace/${currentWorkspace.id}/team`)}
                      className={`flex items-center gap-3 p-3 rounded-lg transition-all w-full justify-center ${
                        pathname?.includes('/team') 
                          ? 'bg-gray-100 dark:bg-palette-dark-lighter/50 text-sidebar-foreground font-semibold' 
                          : 'hover:bg-gray-50 dark:hover:bg-palette-dark-lighter/50 hover:shadow-sm text-sidebar-foreground hover:text-sidebar-foreground'
                      }`}
                    >
                      <Users className="h-5 w-5 flex-shrink-0" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="right" className="bg-palette-navy text-white border-palette-navy">
                    <p>{t('team')}</p>
                  </TooltipContent>
                </Tooltip>
              ) : (
                <button
                  onClick={() => router.push(`/workspace/${currentWorkspace.id}/team`)}
                  className={`flex items-center gap-3 p-3 rounded-lg transition-all w-full ${
                    pathname?.includes('/team') 
                      ? 'bg-gray-100 dark:bg-palette-dark-lighter/50 text-sidebar-foreground font-semibold' 
                      : 'hover:bg-gray-50 dark:hover:bg-palette-dark-lighter/50 hover:shadow-sm text-sidebar-foreground hover:text-sidebar-foreground'
                  }`}
                >
                  <Users className="h-5 w-5 flex-shrink-0" />
                  <span className="text-base font-medium text-sidebar-foreground">{t('team')}</span>
                </button>
              )}

              {/* Settings */}
              {isCollapsed ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button 
                      onClick={() => {
                        if (currentWorkspace) {
                          setSelectedWorkspaceForSettings(currentWorkspace)
                          setWorkspaceSettingsModalTab(1)
                          setWorkspaceSettingsModalOpen(true)
                        }
                      }}
                      className="flex items-center gap-3 p-3 rounded-lg transition-all w-full justify-center hover:bg-gray-50 dark:hover:bg-palette-dark-lighter/50 hover:shadow-sm text-sidebar-foreground hover:text-sidebar-foreground"
                    >
                      <Settings className="h-5 w-5 flex-shrink-0" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="right" className="bg-palette-navy text-white border-palette-navy">
                    <p>{t('settings')}</p>
                  </TooltipContent>
                </Tooltip>
              ) : (
                <button 
                  onClick={() => {
                    if (currentWorkspace) {
                      setSelectedWorkspaceForSettings(currentWorkspace)
                      setWorkspaceSettingsModalTab(1)
                      setWorkspaceSettingsModalOpen(true)
                    }
                  }}
                  className="flex items-center gap-3 p-3 rounded-lg transition-all w-full hover:bg-gray-50 dark:hover:bg-palette-dark-lighter/50 hover:shadow-sm text-sidebar-foreground hover:text-sidebar-foreground"
                >
                  <Settings className="h-5 w-5 flex-shrink-0" />
                  <span className="text-base font-medium text-sidebar-foreground">{t('settings')}</span>
                </button>
              )}

            </div>
          </div>
        )}

        </SidebarContent>
      </TooltipProvider>
      
      <SidebarFooter className="p-4 pt-0">
        {/* Horizontal separator */}
        <div className="border-t border-gray-200 dark:border-sidebar-border mb-4" style={{ borderTopWidth: '0.5px' }}></div>
        
        <NavUser />
      </SidebarFooter>
      
      {/* Workspace Settings Modal */}
      {selectedWorkspaceForSettings && (
        <WorkspaceSettingsModal
          open={workspaceSettingsModalOpen}
          onOpenChange={(open) => {
            setWorkspaceSettingsModalOpen(open)
            if (!open) {
              setSelectedWorkspaceForSettings(null)
            }
          }}
          workspace={selectedWorkspaceForSettings}
          initialTab={workspaceSettingsModalTab}
        />
      )}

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
            <div className="h-8 w-1 bg-gray-300 dark:bg-gray-600 group-hover:opacity-0 transition-opacity rounded-full" />
            <div className="absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
              {isCollapsed ? (
                <ChevronRight className="h-5 w-5 text-gray-700 dark:text-gray-300" />
              ) : (
                <ChevronLeft className="h-5 w-5 text-gray-700 dark:text-gray-300" />
              )}
            </div>
          </button>
        </TooltipTrigger>
        <TooltipContent side="right" className="bg-palette-navy text-white border-palette-navy">
          <p>{isCollapsed ? t('expandSidebar') : t('collapseSidebar')}</p>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
    </>
  )
}