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
  DropdownMenuSeparator,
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
  const { isMobile } = useSidebar()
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

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton
              size="lg"
              className="data-[state=open]:bg-black/5 data-[state=open]:text-sidebar-accent-foreground hover:bg-black/5"
            >
              <Avatar className="h-8 w-8 rounded-lg">
                {userAvatar ? (
                  <AvatarImage 
                    src={userAvatar} 
                    alt={displayName}
                  />
                ) : null}
                <AvatarFallback className="rounded-lg">{getInitials(displayName)}</AvatarFallback>
              </Avatar>
              <div className="grid flex-1 text-left text-sm leading-tight">
                <span className="truncate font-medium text-sidebar-foreground">{displayName}</span>
                <span className="truncate text-xs text-sidebar-foreground/80">
                  {userEmail}
                </span>
              </div>
              <MoreVerticalIcon className="ml-auto size-4" />
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            className="w-[--radix-dropdown-menu-trigger-width] min-w-56 rounded-lg shadow-lg border-gray-300 dark:border-gray-700 bg-sidebar"
            side={isMobile ? "bottom" : "right"}
            align="end"
            sideOffset={4}
          >
            <DropdownMenuLabel className="p-0 font-normal">
              <div className="flex items-center gap-2 px-1 py-1.5 text-left text-sm">
                <Avatar className="h-8 w-8 rounded-lg">
                  {userAvatar ? (
                    <AvatarImage 
                      src={userAvatar} 
                      alt={displayName}
                    />
                  ) : null}
                  <AvatarFallback className="rounded-lg">{getInitials(displayName)}</AvatarFallback>
                </Avatar>
                <div className="grid flex-1 text-left text-sm leading-tight">
                  <span className="truncate font-medium text-sidebar-foreground">{displayName}</span>
                  <span className="truncate text-xs text-sidebar-foreground/80">
                    {userEmail}
                  </span>
                </div>
              </div>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem 
                onClick={() => router.push(currentWorkspace ? `/workspace/${currentWorkspace.id}/usage` : '/usage')}
                className="hover:bg-black/5 dark:hover:!bg-palette-dark-lighter/50 focus:bg-black/5 dark:focus:!bg-palette-dark-lighter/50"
              >
                <TrendingUp />
                {t('usage')}
              </DropdownMenuItem>
              <DropdownMenuItem 
                onClick={() => router.push('/billing')}
                className="hover:bg-black/5 dark:hover:!bg-palette-dark-lighter/50 focus:bg-black/5 dark:focus:!bg-palette-dark-lighter/50"
              >
                <CreditCard />
                {t('billing')}
              </DropdownMenuItem>
              <DropdownMenuItem 
                onClick={() => router.push(currentWorkspace ? `/workspace/${currentWorkspace.id}/settings` : '/settings')}
                className="hover:bg-black/5 dark:hover:!bg-palette-dark-lighter/50 focus:bg-black/5 dark:focus:!bg-palette-dark-lighter/50"
              >
                <Settings />
                {t('settings')}
              </DropdownMenuItem>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem 
              onClick={handleLogout} 
              disabled={logoutLoading}
              className="hover:bg-black/5 dark:hover:!bg-palette-dark-lighter/50 focus:bg-black/5 dark:focus:!bg-palette-dark-lighter/50"
            >
              <LogOutIcon />
              {logoutLoading ? t('loggingOut') : t('signOut')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}
