"use client"

import {
  LogOutIcon,
  MoreVerticalIcon,
  Settings,
  TrendingUp,
  CreditCard,
} from "lucide-react"

import {
  Avatar,
  AvatarFallback,
  AvatarImage,
} from "@/components/ui/avatar"
import { useAuth } from "@/components/auth/auth-context"
import { useWorkspace } from "@/contexts/workspace-context"
import { useRouter } from "next/navigation"
import { useState } from "react"
import { useTranslations } from "next-intl"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,

  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar"

export function NavUser() {
  const t = useTranslations('navigation')
  const { isMobile, state } = useSidebar()
  const isCollapsed = state === "collapsed"
  const { user: authUser, userProfile, logout } = useAuth()
  const { currentWorkspace } = useWorkspace()
  const router = useRouter()
  const [logoutLoading, setLogoutLoading] = useState(false)


  const handleLogout = async () => {
    if (logoutLoading) return
    setLogoutLoading(true)
    try {
      await logout()
      router.push("/")
    } catch (error) {
      console.error("Logout error:", error)
      router.push("/")
    } finally {
      setLogoutLoading(false)
    }
  }

  // Don't render if user is not authenticated
  if (!authUser) {
    return null;
  }

  // Get user display info with fallbacks
  const displayName = userProfile?.displayName || authUser.displayName || 'User';
  const userEmail = authUser.email || 'No email';
  
  // Handle avatar with fallbacks
  let userAvatar = userProfile?.photoURL || authUser.photoURL || '';
  
  // If no custom avatar, show initials
  if (!userAvatar) {
    userAvatar = '';
  }
  
  // Generate initials for avatar fallback
  const getInitials = (name: string) => {
    return name
      .split(' ')
      .map(word => word.charAt(0))
      .join('')
      .toUpperCase()
      .slice(0, 2);
  };

  const menuItemClasses = "cursor-pointer font-jetbrains text-[11px] text-[#9CA3AF] hover:!bg-[#1a1a1a] focus:!bg-[#1a1a1a] hover:!text-[#FAFAFA] focus:!text-[#FAFAFA] py-2 px-3 gap-2.5 [&>svg]:size-3.5 [&>svg]:text-[#4B5563]"

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton
              size="lg"
              className={`data-[state=open]:bg-[#1a1a1a] hover:bg-[#1a1a1a] rounded-none ${isCollapsed ? '!w-full !h-12 justify-center' : ''}`}
            >
              <Avatar className="h-7 w-7 rounded border border-[#2a2a2a] flex-shrink-0">
                {userAvatar ? (
                  <AvatarImage
                    src={userAvatar}
                    alt={displayName}
                  />
                ) : null}
                <AvatarFallback className="rounded bg-[#1a1a1a] text-[#4B5563] font-jetbrains text-[10px] font-semibold">{getInitials(displayName)}</AvatarFallback>
              </Avatar>
              {!isCollapsed && (
                <>
                  <div className="grid flex-1 text-left leading-tight">
                    <span className="truncate font-jetbrains text-[11px] font-semibold text-[#FAFAFA]">{displayName}</span>
                    <span className="truncate font-jetbrains text-[10px] text-[#4B5563]">
                      {userEmail}
                    </span>
                  </div>
                  <MoreVerticalIcon className="ml-auto size-3.5 text-[#4B5563]" />
                </>
              )}
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            className="w-[--radix-dropdown-menu-trigger-width] min-w-52 rounded-none shadow-2xl border-[#2a2a2a] bg-[#0F0F0F] p-0"
            side={isMobile ? "bottom" : "right"}
            align="end"
            sideOffset={4}
          >
            <DropdownMenuLabel className="p-0 font-normal">
              <div className="flex items-center gap-2.5 px-3 py-3 border-b border-[#1a1a1a]">
                <Avatar className="h-7 w-7 rounded border border-[#2a2a2a]">
                  {userAvatar ? (
                    <AvatarImage
                      src={userAvatar}
                      alt={displayName}
                    />
                  ) : null}
                  <AvatarFallback className="rounded bg-[#1a1a1a] text-[#4B5563] font-jetbrains text-[10px] font-semibold">{getInitials(displayName)}</AvatarFallback>
                </Avatar>
                <div className="grid flex-1 text-left leading-tight">
                  <span className="truncate font-jetbrains text-[11px] font-semibold text-[#FAFAFA]">{displayName}</span>
                  <span className="truncate font-jetbrains text-[10px] text-[#4B5563]">
                    {userEmail}
                  </span>
                </div>
              </div>
            </DropdownMenuLabel>
            <DropdownMenuGroup className="py-1">
              <DropdownMenuItem
                onClick={() => router.push(currentWorkspace ? `/workspace/${currentWorkspace.id}/usage` : '/usage')}
                className={menuItemClasses}
              >
                <TrendingUp />
                {t('usage')}
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => router.push('/billing')}
                className={menuItemClasses}
              >
                <CreditCard />
                {t('billing')}
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => router.push(currentWorkspace ? `/workspace/${currentWorkspace.id}/settings` : '/settings')}
                className={menuItemClasses}
              >
                <Settings />
                {t('settings')}
              </DropdownMenuItem>
            </DropdownMenuGroup>
            <div className="border-t border-[#1a1a1a]">
              <DropdownMenuItem
                onClick={handleLogout}
                disabled={logoutLoading}
                className={`${menuItemClasses} my-1 hover:!text-red-400 focus:!text-red-400`}
              >
                <LogOutIcon />
                {logoutLoading ? t('loggingOut') : t('signOut')}
              </DropdownMenuItem>
            </div>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}
