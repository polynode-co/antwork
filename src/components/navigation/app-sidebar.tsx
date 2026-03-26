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
  Settings,
  BarChart3,
  Calendar,
  FileText,
  PenTool,
  Image as ImageIcon,
  RotateCcw,

  Share2,
} from "lucide-react"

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
import { RestoreWorkspaceDialog } from "@/components/workspaces/restore-workspace-dialog"
import { useAuth } from "@/components/auth/auth-context"
import { useWorkspace } from "@/contexts/workspace-context"
import { useSubscription } from "@/hooks/use-subscription"
import { DatabaseService } from "@/services/database-service"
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
  } = useWorkspace()
  
  const isCollapsed = state === "collapsed"
  const [restoreDialogOpen, setRestoreDialogOpen] = useState(false)
  const [hasDeletedWorkspaces, setHasDeletedWorkspaces] = useState(false)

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

  return (
    <>
    <Sidebar collapsible="icon" {...props}>
      <TooltipProvider delayDuration={0}>
        <SidebarHeader className="relative flex flex-row items-center gap-2 p-3 h-14 border-b border-[#1a1a1a]">
          {isCollapsed ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  data-tour="workspace-dropdown"
                  onClick={() => currentWorkspace && router.push(`/workspace/${currentWorkspace.id}/settings`)}
                  className="flex items-center justify-center w-full p-2 hover:bg-[#1a1a1a] transition-all"
                >
                  <Settings className="h-4 w-4 text-[#4B5563]" />
                </button>
              </TooltipTrigger>
              <TooltipContent side="right" className="bg-[#0F0F0F] text-[#FAFAFA] border-[#2a2a2a] font-jetbrains text-xs">
                <p>{currentWorkspace?.name || t('selectWorkspace')}</p>
              </TooltipContent>
            </Tooltip>
          ) : (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  data-tour="workspace-dropdown"
                  className="flex items-center gap-2 w-full px-1 min-w-0 hover:bg-[#1a1a1a] p-2 transition-all"
                >
                  <div className="flex-1 min-w-0 text-left">
                    <div className="font-jetbrains text-[12px] font-semibold text-[#FAFAFA] truncate">
                      {currentWorkspace?.name || t('selectWorkspace')}
                    </div>
                  </div>
                  <ChevronDown className="h-3 w-3 text-[#4B5563] flex-shrink-0" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-52 bg-[#0F0F0F] border-[#2a2a2a] rounded-none shadow-2xl p-1">
                <DropdownMenuItem
                  className="font-jetbrains text-[11px] text-[#9CA3AF] hover:!bg-[#1a1a1a] cursor-pointer gap-2 py-2"
                  onClick={() => currentWorkspace && router.push(`/workspace/${currentWorkspace.id}/workspace-settings`)}
                >
                  <Settings className="h-3.5 w-3.5 text-[#4B5563]" />
                  {t('settings')}
                </DropdownMenuItem>
                {hasDeletedWorkspaces && (
                  <DropdownMenuItem
                    className="font-jetbrains text-[11px] text-[#9CA3AF] hover:!bg-[#1a1a1a] cursor-pointer gap-2 py-2"
                    onClick={() => setRestoreDialogOpen(true)}
                  >
                    <RotateCcw className="h-3.5 w-3.5 text-[#4B5563]" />
                    {t('restoreWorkspace')}
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </SidebarHeader>
        
        <SidebarContent className="px-2 pt-4 pb-4 scrollbar-hide">

        {/* Navigation */}
        {currentWorkspace && (
          <div>
            <div className="space-y-0.5">
              {/* Agent — disabled (AI engine removed, users connect via MCP clients) */}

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
            style={{ left: isCollapsed ? 'calc(var(--sidebar-rail-width, 56px) + var(--sidebar-width-icon, 3rem) + 32px)' : 'calc(var(--sidebar-rail-width, 56px) + var(--sidebar-width, 16rem) + 12px)' }}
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