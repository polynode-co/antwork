'use client'

import React, { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useWorkspace } from '@/contexts/workspace-context'
import { useAuth } from '@/components/auth/auth-context'
import { useSafePathname } from '@/hooks/use-safe-pathname'
import {
  Calendar,
  FileText,
  LayoutGrid,
  Plus,
  User,
} from 'lucide-react'
import { useIsMobile } from '@/hooks/use-mobile'
import { cn } from '@/lib/utils'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import {
  LogOutIcon,
  Settings,
  CreditCard,
} from 'lucide-react'

export function MobileBottomNav() {
  const router = useRouter()
  const pathname = useSafePathname()
  const isMobile = useIsMobile()
  const { currentWorkspace } = useWorkspace()
  const { user: authUser, userProfile, logout } = useAuth()
  const [mounted, setMounted] = useState(false)
  const [logoutLoading, setLogoutLoading] = useState(false)

  useEffect(() => {
    setMounted(true)
  }, [])

  if (!mounted || !isMobile || !currentWorkspace) {
    return null
  }

  const workspaceId = currentWorkspace.id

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

  // Get user display info with fallbacks
  const displayName = userProfile?.displayName || authUser?.displayName || 'User'
  const userEmail = authUser?.email || 'No email'
  const userAvatar = userProfile?.photoURL || authUser?.photoURL || ''
  
  // Generate initials for avatar fallback
  const getInitials = (name: string) => {
    return name
      .split(' ')
      .map(word => word.charAt(0))
      .join('')
      .toUpperCase()
      .slice(0, 2)
  }

  const navItems = [
    {
      id: 'home',
      label: 'Home',
      icon: LayoutGrid,
      path: `/workspace/${workspaceId}/dashboard`,
      matchPath: '/dashboard',
    },
    {
      id: 'calendar',
      label: 'Calendar',
      icon: Calendar,
      path: `/workspace/${workspaceId}/calendar`,
      matchPath: '/calendar',
    },
    {
      id: 'create',
      label: 'Create',
      icon: Plus,
      path: `/workspace/${workspaceId}/compose`,
      matchPath: '/compose',
      isFab: true,
    },
    {
      id: 'posts',
      label: 'Posts',
      icon: FileText,
      path: `/workspace/${workspaceId}/posts`,
      matchPath: '/posts',
    },
  ]

  const isActive = (item: (typeof navItems)[0]) => {
    return pathname?.includes(item.matchPath) || false
  }

  const handleClick = (path: string) => {
    router.push(path)
  }

  return (
    <div className="fixed bottom-0 left-0 right-0 z-50 md:hidden bg-white dark:bg-card border-t border-gray-300 dark:border-border shadow-lg" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
      <div className="flex items-center justify-around h-16 px-2">
        {navItems.map((item) => {
          const Icon = item.icon
          const active = isActive(item)

          // Center FAB button
          if ('isFab' in item && item.isFab) {
            return (
              <button
                key={item.id}
                onClick={() => handleClick(item.path)}
                className="flex flex-col items-center justify-center flex-1 h-full min-w-0 px-1"
                aria-label={item.label}
              >
                <div className={cn(
                  'flex items-center justify-center w-12 h-12 -mt-4 rounded-full bg-[#FF6D1F] shadow-lg shadow-[#FF6D1F]/25 transition-all active:scale-95',
                  active && 'ring-2 ring-[#FF6D1F]/50'
                )}>
                  <Plus className="w-6 h-6 text-white" />
                </div>
                <span className="text-[10px] mt-0.5 font-medium text-[#FF6D1F]">
                  {item.label}
                </span>
              </button>
            )
          }

          return (
            <button
              key={item.id}
              onClick={() => handleClick(item.path)}
              className={cn(
                'flex flex-col items-center justify-center flex-1 h-full transition-colors',
                'min-w-0 px-1',
                active
                  ? 'text-gray-900 dark:text-palette-cream'
                  : 'text-gray-500 dark:text-muted-foreground'
              )}
              aria-label={item.label}
            >
              <div
                className={cn(
                  'flex items-center justify-center w-10 h-10 rounded-lg transition-all',
                  active
                    ? 'bg-gray-100 dark:bg-gray-800'
                    : 'hover:bg-gray-100 dark:hover:bg-gray-800'
                )}
              >
                <Icon
                  className={cn(
                    'w-5 h-5 transition-all',
                    active && 'scale-110'
                  )}
                />
              </div>
              <span
                className={cn(
                  'text-xs mt-0.5 font-medium truncate w-full text-center',
                  active ? 'text-gray-900 dark:text-palette-cream font-medium' : 'text-gray-500 dark:text-muted-foreground'
                )}
              >
                {item.label}
              </span>
            </button>
          )
        })}

        {/* Profile/User Menu */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              className={cn(
                'flex flex-col items-center justify-center flex-1 h-full transition-colors',
                'min-w-0 px-1',
                'text-gray-500 dark:text-muted-foreground hover:text-gray-900 dark:hover:text-palette-cream'
              )}
              aria-label="User menu"
            >
              <div className="flex items-center justify-center w-10 h-10 rounded-lg transition-all hover:bg-gray-100 dark:hover:bg-gray-800">
                {userAvatar ? (
                  <Avatar className="h-8 w-8 rounded-lg">
                    <AvatarImage src={userAvatar} alt={displayName} />
                    <AvatarFallback className="rounded-lg text-xs">{getInitials(displayName)}</AvatarFallback>
                  </Avatar>
                ) : (
                  <div className="flex items-center justify-center w-8 h-8 rounded-lg bg-gray-100 dark:bg-gray-800">
                    <User className="w-4 h-4 text-gray-900 dark:text-palette-cream" />
                  </div>
                )}
              </div>
              <span className="text-xs mt-0.5 font-medium truncate w-full text-center text-gray-500 dark:text-muted-foreground">
                Profile
              </span>
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            className="w-[calc(100vw-2rem)] max-w-[280px] rounded-lg shadow-lg mb-2"
            side="top"
            align="end"
            sideOffset={8}
          >
            <DropdownMenuLabel className="p-0 font-normal">
              <div className="flex items-center gap-2 px-1 py-1.5 text-left text-sm">
                <Avatar className="h-8 w-8 rounded-lg">
                  {userAvatar ? (
                    <AvatarImage src={userAvatar} alt={displayName} />
                  ) : null}
                  <AvatarFallback className="rounded-lg">{getInitials(displayName)}</AvatarFallback>
                </Avatar>
                <div className="grid flex-1 text-left text-sm leading-tight min-w-0">
                  <span className="truncate font-medium">{displayName}</span>
                  <span className="truncate text-xs text-muted-foreground">
                    {userEmail}
                  </span>
                </div>
              </div>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem onClick={() => router.push('/billing')} className="cursor-pointer">
                <CreditCard className="w-4 h-4 mr-2" />
                Billing
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => router.push(`/workspace/${currentWorkspace?.id}/settings`)} className="cursor-pointer">
                <Settings className="w-4 h-4 mr-2" />
                Settings
              </DropdownMenuItem>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={handleLogout} disabled={logoutLoading} className="cursor-pointer text-red-600 dark:text-red-400 focus:text-red-600 dark:focus:text-red-400">
              <LogOutIcon className="w-4 h-4 mr-2" />
              {logoutLoading ? "Logging out..." : "Log out"}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  )
}

