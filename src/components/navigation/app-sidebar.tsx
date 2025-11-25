"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { useSafePathname } from "@/hooks/use-safe-pathname"
import { useState, useEffect } from "react"
import {
  ChevronDown,
  ChevronsLeft,
  ChevronsRight,
  Plus,
  Settings,
  HelpCircleIcon,
  Megaphone,
  Share2,
  LayoutDashboard,
  Calendar,
  Dna,
  FileText,
  PenTool,
  Users,
  Image as ImageIcon,
  Database,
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
import { UpdateWorkspaceDialog } from "@/components/forms/workspaces/update-workspace-form"
import { useAuth } from "@/components/auth/auth-context"
import { useWorkspace } from "@/contexts/workspace-context"
import { getImageUrl } from "@/lib/image-utils"
import { BrandDNA } from "@/types/database"
import { getDocFromServer, getDoc, doc } from "firebase/firestore"
import { db } from "@/lib/firebase"

export function AppSidebar({ ...props }: React.ComponentProps<typeof Sidebar>) {
  const { user } = useAuth()
  const { state, toggleSidebar } = useSidebar()
  const router = useRouter()
  const pathname = useSafePathname()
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

  // Get icon from name (first letter or first two letters)
  const getIcon = (name: string) => {
    if (name.length <= 2) return name.toUpperCase()
    return name.substring(0, 1).toUpperCase()
  }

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

  const handleWorkspaceUpdated = async () => {
    await refreshData()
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
    <Sidebar collapsible="icon" {...props}>
      <TooltipProvider delayDuration={0}>
        <SidebarHeader className="relative flex flex-row items-center gap-2 p-4 pr-12 border-b border-gray-200">
          {/* Workspace Selector */}
          <div className="flex-1 min-w-0">
            <DropdownMenu>
              {isCollapsed ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <DropdownMenuTrigger asChild>
                      <button 
                        data-tour="workspace-dropdown"
                        className="flex items-center justify-center w-full p-2 rounded-lg hover:bg-black/5 hover:shadow-sm transition-all"
                      >
                        <Avatar className="w-8 h-8 flex-shrink-0 rounded-lg">
                          {logoUrl ? (
                            <AvatarImage src={getImageUrl(logoUrl)} alt={currentWorkspace?.name || ''} className="object-contain p-0.5" />
                          ) : null}
                          <AvatarFallback className="bg-palette-gold text-palette-navy font-bold text-sm rounded-lg">
                            {currentWorkspace?.name ? getIcon(currentWorkspace.name) : user?.displayName ? getIcon(user.displayName) : 'W'}
                          </AvatarFallback>
                        </Avatar>
                      </button>
                    </DropdownMenuTrigger>
                  </TooltipTrigger>
                  <TooltipContent side="right" className="bg-palette-navy text-white border-palette-navy">
                    <p>{currentWorkspace?.name || 'Select workspace'}</p>
                  </TooltipContent>
                </Tooltip>
              ) : (
                <DropdownMenuTrigger asChild>
                  <button 
                    data-tour="workspace-dropdown"
                    className="flex items-center gap-3 w-full p-2 rounded-lg hover:bg-black/5 hover:shadow-sm transition-all"
                  >
                    <Avatar className="w-8 h-8 flex-shrink-0 rounded-lg">
                      {logoUrl ? (
                        <AvatarImage src={getImageUrl(logoUrl)} alt={currentWorkspace?.name || ''} className="object-contain p-0.5" />
                      ) : null}
                      <AvatarFallback className="bg-palette-gold text-palette-navy font-bold text-sm rounded-lg">
                        {currentWorkspace?.name ? getIcon(currentWorkspace.name) : user?.displayName ? getIcon(user.displayName) : 'W'}
                      </AvatarFallback>
                    </Avatar>
                    <div className="flex-1 text-left min-w-0">
                      <div className="font-semibold text-sidebar-foreground truncate">
                        {currentWorkspace?.name || 'Select workspace'}
                      </div>
                    </div>
                    <ChevronDown className="h-4 w-4 text-sidebar-foreground/60" />
                  </button>
                </DropdownMenuTrigger>
              )}
              <DropdownMenuContent align="start" className="w-64 bg-palette-cream border-gray-300">
                <div className="p-2 space-y-2">
                  {loading ? (
                    <div className="text-center py-4 text-sm text-muted-foreground">Loading...</div>
                  ) : workspaces.length === 0 ? (
                    <div className="text-center py-4 text-sm text-muted-foreground">No workspaces yet</div>
                  ) : (
                    workspaces.map((workspace) => (
                      <div key={workspace.id} className="flex items-center justify-between py-1 min-w-0 group">
                        <DropdownMenuItem 
                          className="flex items-center gap-2 cursor-pointer flex-1 p-0 hover:bg-transparent focus:bg-transparent data-[highlighted]:bg-transparent"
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
                        <UpdateWorkspaceDialog
                          workspace={workspace}
                          onSuccess={handleWorkspaceUpdated}
                          trigger={
                            <button 
                              className="opacity-0 group-hover:opacity-100 rounded p-0.5 transition-opacity hover:bg-black/5"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <Settings className="h-3.5 w-3.5 text-muted-foreground hover:text-sidebar-foreground flex-shrink-0" />
                            </button>
                          }
                        />
                      </div>
                    ))
                  )}
                </div>
                
                {/* Create Workspace Button */}
                <div className="border-t border-gray-300 p-2">
                  <CreateWorkspaceDialog
                    onSuccess={handleWorkspaceCreated}
                    trigger={
                      <button className="w-full flex items-center gap-2 py-2 px-2 cursor-pointer hover:bg-black/5 rounded text-muted-foreground hover:text-sidebar-foreground">
                        <Plus className="h-4 w-4" />
                        <span className="text-base font-medium">Create workspace</span>
                      </button>
                    }
                  />
                </div>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          
          {/* Collapsible trigger - positioned on the sidebar border */}
          <button
            onClick={toggleSidebar}
            className="absolute -right-4 top-1/2 -translate-y-1/2 h-6 w-6 flex items-center justify-center rounded-full bg-white border border-gray-300 shadow-sm hover:shadow-md transition-all text-sidebar-foreground/60 hover:text-sidebar-foreground z-10"
            aria-label={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {isCollapsed ? (
              <ChevronsRight className="h-3.5 w-3.5" />
            ) : (
              <ChevronsLeft className="h-3.5 w-3.5" />
            )}
          </button>
        </SidebarHeader>
        
        <SidebarContent className="p-4">

        {/* Overview Section */}
        {currentWorkspace && (
          <div className="mb-6">
            {!isCollapsed && <h3 className="text-base font-semibold text-sidebar-foreground mb-3">Overview</h3>}
            <div className="space-y-1">
              {/* Dashboard */}
              {isCollapsed ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button 
                      onClick={() => router.push(`/workspace/${currentWorkspace.id}/dashboard`)}
                      className={`flex items-center gap-3 p-3 rounded-lg transition-all w-full justify-center ${
                        pathname?.includes('/dashboard') 
                          ? 'bg-black/10 text-sidebar-foreground' 
                          : 'hover:bg-black/5 hover:shadow-sm text-sidebar-foreground/60 hover:text-sidebar-foreground'
                      }`}
                    >
                      <LayoutDashboard className="h-5 w-5 flex-shrink-0" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="right" className="bg-palette-navy text-white border-palette-navy">
                    <p>Dashboard</p>
                  </TooltipContent>
                </Tooltip>
              ) : (
                <button 
                  onClick={() => router.push(`/workspace/${currentWorkspace.id}/dashboard`)}
                  className={`flex items-center gap-3 p-3 rounded-lg transition-all w-full ${
                    pathname?.includes('/dashboard') 
                      ? 'bg-black/10 text-sidebar-foreground' 
                      : 'hover:bg-black/5 hover:shadow-sm text-sidebar-foreground/60 hover:text-sidebar-foreground'
                  }`}
                >
                  <LayoutDashboard className="h-5 w-5 flex-shrink-0" />
                  <span className="text-base font-medium">Dashboard</span>
                </button>
              )}

              {/* Brand DNA */}
              {isCollapsed ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button 
                      onClick={() => router.push(`/workspace/${currentWorkspace.id}/brand-dna`)}
                      className={`flex items-center gap-3 p-3 rounded-lg transition-all w-full justify-center ${
                        pathname?.includes('/brand-dna') 
                          ? 'bg-black/10 text-sidebar-foreground' 
                          : 'hover:bg-black/5 hover:shadow-sm text-sidebar-foreground/60 hover:text-sidebar-foreground'
                      }`}
                    >
                      <Dna className="h-5 w-5 flex-shrink-0" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="right" className="bg-palette-navy text-white border-palette-navy">
                    <p>Brand DNA</p>
                  </TooltipContent>
                </Tooltip>
              ) : (
                <button 
                  onClick={() => router.push(`/workspace/${currentWorkspace.id}/brand-dna`)}
                  className={`flex items-center gap-3 p-3 rounded-lg transition-all w-full ${
                    pathname?.includes('/brand-dna') 
                      ? 'bg-black/10 text-sidebar-foreground' 
                      : 'hover:bg-black/5 hover:shadow-sm text-sidebar-foreground/60 hover:text-sidebar-foreground'
                  }`}
                >
                  <Dna className="h-5 w-5 flex-shrink-0" />
                  <span className="text-base font-medium">Brand DNA</span>
                </button>
              )}

              {/* Knowledge Base */}
              {isCollapsed ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button 
                      onClick={() => router.push(`/workspace/${currentWorkspace.id}/knowledge-base`)}
                      className={`flex items-center gap-3 p-3 rounded-lg transition-all w-full justify-center ${
                        pathname?.includes('/knowledge-base') 
                          ? 'bg-black/10 text-sidebar-foreground' 
                          : 'hover:bg-black/5 hover:shadow-sm text-sidebar-foreground/60 hover:text-sidebar-foreground'
                      }`}
                    >
                      <Database className="h-5 w-5 flex-shrink-0" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="right" className="bg-palette-navy text-white border-palette-navy">
                    <p>Knowledge Base</p>
                  </TooltipContent>
                </Tooltip>
              ) : (
                <button 
                  onClick={() => router.push(`/workspace/${currentWorkspace.id}/knowledge-base`)}
                  className={`flex items-center gap-3 p-3 rounded-lg transition-all w-full ${
                    pathname?.includes('/knowledge-base') 
                      ? 'bg-black/10 text-sidebar-foreground' 
                      : 'hover:bg-black/5 hover:shadow-sm text-sidebar-foreground/60 hover:text-sidebar-foreground'
                  }`}
                >
                  <Database className="h-5 w-5 flex-shrink-0" />
                  <span className="text-base font-medium">Knowledge Base</span>
                </button>
              )}
            </div>
          </div>
        )}


        {/* Content Section */}
        {currentWorkspace && (
          <div className="mb-6">
            {!isCollapsed && <h3 className="text-base font-semibold text-sidebar-foreground mb-3">Content</h3>}
            <div className="space-y-1">
              {/* Compose View */}
              {isCollapsed ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button 
                      onClick={() => router.push(`/workspace/${currentWorkspace.id}/compose`)}
                      className={`flex items-center gap-3 p-3 rounded-lg transition-all w-full justify-center ${
                        pathname?.includes('/compose') 
                          ? 'bg-black/10 text-sidebar-foreground' 
                          : 'hover:bg-black/5 hover:shadow-sm text-sidebar-foreground/60 hover:text-sidebar-foreground'
                      }`}
                    >
                      <PenTool className="h-5 w-5 flex-shrink-0" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="right" className="bg-palette-navy text-white border-palette-navy">
                    <p>Compose</p>
                  </TooltipContent>
                </Tooltip>
              ) : (
                <button 
                  onClick={() => router.push(`/workspace/${currentWorkspace.id}/compose`)}
                  className={`flex items-center gap-3 p-3 rounded-lg transition-all w-full ${
                    pathname?.includes('/compose') 
                      ? 'bg-black/10 text-sidebar-foreground' 
                      : 'hover:bg-black/5 hover:shadow-sm text-sidebar-foreground/60 hover:text-sidebar-foreground'
                  }`}
                >
                  <PenTool className="h-5 w-5 flex-shrink-0" />
                  <span className="text-base font-medium">Compose</span>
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
                          ? 'bg-black/10 text-sidebar-foreground' 
                          : 'hover:bg-black/5 hover:shadow-sm text-sidebar-foreground/60 hover:text-sidebar-foreground'
                      }`}
                    >
                      <Calendar className="h-5 w-5 flex-shrink-0" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="right" className="bg-palette-navy text-white border-palette-navy">
                    <p>Calendar</p>
                  </TooltipContent>
                </Tooltip>
              ) : (
                <button 
                  onClick={() => router.push(`/workspace/${currentWorkspace.id}/calendar`)}
                  className={`flex items-center gap-3 p-3 rounded-lg transition-all w-full ${
                    pathname?.includes('/calendar') 
                      ? 'bg-black/10 text-sidebar-foreground' 
                      : 'hover:bg-black/5 hover:shadow-sm text-sidebar-foreground/60 hover:text-sidebar-foreground'
                  }`}
                >
                  <Calendar className="h-5 w-5 flex-shrink-0" />
                  <span className="text-base font-medium">Calendar</span>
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
                          ? 'bg-black/10 text-sidebar-foreground' 
                          : 'hover:bg-black/5 hover:shadow-sm text-sidebar-foreground/60 hover:text-sidebar-foreground'
                      }`}
                    >
                      <Megaphone className="h-5 w-5 flex-shrink-0" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="right" className="bg-palette-navy text-white border-palette-navy">
                    <p>Campaigns</p>
                  </TooltipContent>
                </Tooltip>
              ) : (
                <button 
                  data-tour="campaigns"
                  onClick={() => router.push(`/workspace/${currentWorkspace.id}/campaigns`)}
                  className={`flex items-center gap-3 p-3 rounded-lg transition-all w-full ${
                    pathname?.endsWith('/campaigns') 
                      ? 'bg-black/10 text-sidebar-foreground' 
                      : 'hover:bg-black/5 hover:shadow-sm text-sidebar-foreground/60 hover:text-sidebar-foreground'
                  }`}
                >
                  <Megaphone className="h-5 w-5 flex-shrink-0" />
                  <span className="text-base font-medium">Campaigns</span>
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
                          ? 'bg-black/10 text-sidebar-foreground' 
                          : 'hover:bg-black/5 hover:shadow-sm text-sidebar-foreground/60 hover:text-sidebar-foreground'
                      }`}
                    >
                      <FileText className="h-5 w-5 flex-shrink-0" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="right" className="bg-palette-navy text-white border-palette-navy max-w-xs">
                    <p>Posts</p>
                    <p className="text-xs text-gray-300 mt-1">Manage posts and publications</p>
                  </TooltipContent>
                </Tooltip>
              ) : (
                <button 
                  onClick={() => router.push(`/workspace/${currentWorkspace.id}/posts`)}
                  className={`flex items-center gap-3 p-3 rounded-lg transition-all w-full ${
                    pathname?.includes('/posts') 
                      ? 'bg-black/10 text-sidebar-foreground' 
                      : 'hover:bg-black/5 hover:shadow-sm text-sidebar-foreground/60 hover:text-sidebar-foreground'
                  }`}
                >
                  <FileText className="h-5 w-5 flex-shrink-0" />
                  <span className="text-base font-medium">Posts</span>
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
                          ? 'bg-black/10 text-sidebar-foreground' 
                          : 'hover:bg-black/5 hover:shadow-sm text-sidebar-foreground/60 hover:text-sidebar-foreground'
                      }`}
                    >
                      <ImageIcon className="h-5 w-5 flex-shrink-0" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="right" className="bg-palette-navy text-white border-palette-navy">
                    <p>Media</p>
                  </TooltipContent>
                </Tooltip>
              ) : (
                <button 
                  onClick={() => router.push(`/workspace/${currentWorkspace.id}/media`)}
                  className={`flex items-center gap-3 p-3 rounded-lg transition-all w-full ${
                    pathname?.includes('/media') 
                      ? 'bg-black/10 text-sidebar-foreground' 
                      : 'hover:bg-black/5 hover:shadow-sm text-sidebar-foreground/60 hover:text-sidebar-foreground'
                  }`}
                >
                  <ImageIcon className="h-5 w-5 flex-shrink-0" />
                  <span className="text-base font-medium">Media</span>
                </button>
              )}
            </div>
          </div>
        )}

        {/* Configuration Section */}
        {currentWorkspace && (
          <div className="mb-6">
            {!isCollapsed && <h3 className="text-base font-semibold text-sidebar-foreground mb-3">Configuration</h3>}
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
                          ? 'bg-black/10 text-sidebar-foreground' 
                          : 'hover:bg-black/5 hover:shadow-sm text-sidebar-foreground/60 hover:text-sidebar-foreground'
                      }`}
                    >
                      <Share2 className="h-5 w-5 flex-shrink-0" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="right" className="bg-palette-navy text-white border-palette-navy">
                    <p>Socials</p>
                  </TooltipContent>
                </Tooltip>
              ) : (
                <button 
                  data-tour="social-connections"
                  onClick={() => router.push(`/workspace/${currentWorkspace.id}/socials`)}
                  className={`flex items-center gap-3 p-3 rounded-lg transition-all w-full ${
                    pathname?.includes('/socials') 
                      ? 'bg-black/10 text-sidebar-foreground' 
                      : 'hover:bg-black/5 hover:shadow-sm text-sidebar-foreground/60 hover:text-sidebar-foreground'
                  }`}
                >
                  <Share2 className="h-5 w-5 flex-shrink-0" />
                  <span className="text-base font-medium">Socials</span>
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
                          ? 'bg-black/10 text-sidebar-foreground' 
                          : 'hover:bg-black/5 hover:shadow-sm text-sidebar-foreground/60 hover:text-sidebar-foreground'
                      }`}
                    >
                      <Users className="h-5 w-5 flex-shrink-0" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="right" className="bg-palette-navy text-white border-palette-navy">
                    <p>Team</p>
                  </TooltipContent>
                </Tooltip>
              ) : (
                <button 
                  onClick={() => router.push(`/workspace/${currentWorkspace.id}/team`)}
                  className={`flex items-center gap-3 p-3 rounded-lg transition-all w-full ${
                    pathname?.includes('/team') 
                      ? 'bg-black/10 text-sidebar-foreground' 
                      : 'hover:bg-black/5 hover:shadow-sm text-sidebar-foreground/60 hover:text-sidebar-foreground'
                  }`}
                >
                  <Users className="h-5 w-5 flex-shrink-0" />
                  <span className="text-base font-medium">Team</span>
                </button>
              )}
            </div>
          </div>
        )}

        {/* Help Section */}
        {currentWorkspace && (
          <div className="mb-6">
            {!isCollapsed && <h3 className="text-base font-semibold text-sidebar-foreground mb-3">Help</h3>}
            <div className="space-y-1">
              {/* Support */}
              {isCollapsed ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button 
                      onClick={() => router.push(`/workspace/${currentWorkspace.id}/support`)}
                      className={`flex items-center gap-3 p-3 rounded-lg transition-all w-full justify-center ${
                        pathname?.includes('/support') 
                          ? 'bg-black/10 text-sidebar-foreground' 
                          : 'hover:bg-black/5 hover:shadow-sm text-sidebar-foreground/60 hover:text-sidebar-foreground'
                      }`}
                    >
                      <HelpCircleIcon className="h-5 w-5 flex-shrink-0" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="right" className="bg-palette-navy text-white border-palette-navy">
                    <p>Support</p>
                  </TooltipContent>
                </Tooltip>
              ) : (
                <button 
                  onClick={() => router.push(`/workspace/${currentWorkspace.id}/support`)}
                  className={`flex items-center gap-3 p-3 rounded-lg transition-all w-full ${
                    pathname?.includes('/support') 
                      ? 'bg-black/10 text-sidebar-foreground' 
                      : 'hover:bg-black/5 hover:shadow-sm text-sidebar-foreground/60 hover:text-sidebar-foreground'
                  }`}
                >
                  <HelpCircleIcon className="h-5 w-5 flex-shrink-0" />
                  <span className="text-base font-medium">Support</span>
                </button>
              )}
            </div>
          </div>
        )}

        </SidebarContent>
      </TooltipProvider>
      
      <SidebarFooter className="p-4 pt-0">
        {/* Horizontal separator */}
        <div className="border-t border-gray-400 mb-4" style={{ borderTopWidth: '0.5px' }}></div>
        
        <NavUser />
      </SidebarFooter>
    </Sidebar>
  )
}