'use client'

// The account menu. Lives on its own because the header it used to sit in is
// gone: the workspace top bar carried nothing but this and a row of MCP-client
// logos, and the logos duplicated what the Connections page already shows.
// Rendered from the workspace rail on desktop and the mobile bar under 768px.

import * as React from 'react'
import { Link, useRouter } from '@/i18n/routing'
import { useTranslations } from 'next-intl'
import { Ellipsis, LogOut } from 'lucide-react'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { cn, getInitials } from '@/lib/utils'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { settingsHref } from '@/lib/settings/sections'

/**
 * `avatar` is the bare circular button the mobile bar and the collapsed rail
 * need. `row` is the sidebar's foot (antwork.pen WS/Sidebar v3): the avatar,
 * the name and a quiet ellipsis, no box. `sheet` is the phone More sheet's
 * bordered row: `label` on the left, the avatar on the right, and the whole
 * row is the trigger, so a tap on the label opens the menu too.
 */
type UserMenuVariant = 'avatar' | 'row' | 'sheet'

export function UserMenu({ variant = 'avatar', label }: { variant?: UserMenuVariant; label?: string } = {}) {
  const router = useRouter()
  const tNav = useTranslations('navigation')
  const { user, userProfile, logout } = useAuth()
  const { currentWorkspace } = useWorkspace()
  const [logoutLoading, setLogoutLoading] = React.useState(false)

  if (!user) return null

  // A magic-link sign-up has no name: the email stands in for it, shown once.
  const displayName = userProfile?.displayName || user.displayName || user.email || 'User'
  const userEmail = user.email && user.email !== displayName ? user.email : ''
  const avatarUrl = userProfile?.photoURL || user.photoURL || ''
  const isRow = variant === 'row'
  const isSheet = variant === 'sheet'

  const handleLogout = async () => {
    if (logoutLoading) return
    setLogoutLoading(true)
    try {
      await logout()
      router.push('/')
    } catch {
      // error-reporting: log-only — navigating home regardless; the session is
      // cleared server-side on the next request.
      router.push('/')
    } finally {
      setLogoutLoading(false)
    }
  }

  // Identity on top (opens Settings · Profile), then Sign out, the one red
  // row. Settings, Plan & billing and cookies live in Settings.
  const itemClasses = 'gap-2.5 h-8 px-2.5 mx-1.5 rounded-[6px] font-sans text-[13px] text-ink hover:bg-ink/[0.04] focus:bg-ink/[0.04] [&_svg]:text-ink-soft'
  const settingsLink = currentWorkspace ? settingsHref(currentWorkspace.id, 'profile') : null
  const identity = (
    <div className="flex w-full items-center gap-2.5 px-3 py-3 border-b border-rule">
      <Avatar className="h-8 w-8 rounded-full">
        {avatarUrl ? <AvatarImage src={avatarUrl} alt={displayName} /> : null}
        <AvatarFallback className="rounded-full bg-flame-tint text-flame border border-flame/20 font-mono text-[10px] font-semibold">
          {getInitials(displayName)}
        </AvatarFallback>
      </Avatar>
      <div className="flex-1 min-w-0 leading-tight">
        <div className="truncate font-sans text-[13.5px] font-semibold text-ink">{displayName}</div>
        {userEmail && <div className="truncate font-mono text-[10.5px] text-ink-warm">{userEmail}</div>}
      </div>
    </div>
  )

  const avatarImage = (
    <Avatar className="w-full h-full rounded-full">
      {avatarUrl ? <AvatarImage src={avatarUrl} alt={displayName} /> : null}
      <AvatarFallback className="rounded-full bg-[#1A1A1A] text-[#FDFCF9] font-sans text-[11px] font-semibold">
        {getInitials(displayName)}
      </AvatarFallback>
    </Avatar>
  )

  return (
    <DropdownMenu>
        <DropdownMenuTrigger asChild>
          {isRow ? (
            <button
              type="button"
              aria-label={displayName}
              className="flex items-center gap-[9px] flex-1 min-w-0 h-9 px-1.5 rounded-[6px] hover:bg-ink/[0.03] transition-colors text-left"
            >
              <Avatar className="w-6 h-6 rounded-full">
                {avatarUrl ? <AvatarImage src={avatarUrl} alt={displayName} /> : null}
                <AvatarFallback className="rounded-full bg-flame-tint text-flame font-mono text-[9.5px] font-semibold">
                  {getInitials(displayName)}
                </AvatarFallback>
              </Avatar>
              <span className="min-w-0 flex-1 truncate font-sans text-[13px] text-ink">{displayName}</span>
              <Ellipsis aria-hidden className="w-4 h-4 shrink-0 text-ink-warm" strokeWidth={1.75} />
            </button>
          ) : isSheet ? (
            <button
              type="button"
              aria-label={label ? `${label}: ${displayName}` : displayName}
              className="flex w-full items-center justify-between gap-3 px-3 py-2 rounded-[6px] border border-rule text-left active:bg-ink/[0.03] transition-colors"
            >
              <span className="font-sans text-[14px] font-semibold text-ink">{label}</span>
              <span className="flex items-center justify-center w-9 h-9 shrink-0 rounded-full overflow-hidden border border-[#E5E2DC]">
                {avatarImage}
              </span>
            </button>
          ) : (
            <button
              type="button"
              aria-label={displayName}
              className="flex items-center justify-center w-9 h-9 rounded-full overflow-hidden border border-[#E5E2DC] hover:border-[#C4BFB6] transition-colors"
            >
              {avatarImage}
            </button>
          )}
        </DropdownMenuTrigger>
      <DropdownMenuContent
        align={isRow ? 'start' : 'end'}
        side={isRow ? 'top' : 'bottom'}
        sideOffset={6}
        className="w-[264px] p-0 overflow-hidden bg-white border-rule rounded-[8px]"
      >
        {/* The person, as one row: opens Settings · Profile. Settings itself
            sits in the sidebar foot, so this menu is just who you are and
            Sign out. */}
        {settingsLink ? (
          <DropdownMenuItem asChild className="p-0 rounded-none focus:bg-ink/[0.03] hover:bg-ink/[0.03]">
            <Link href={settingsLink as never} aria-label={tNav('openProfile')}>
              {identity}
            </Link>
          </DropdownMenuItem>
        ) : (
          <DropdownMenuLabel className="p-0 font-normal">{identity}</DropdownMenuLabel>
        )}
        <DropdownMenuItem
          onClick={handleLogout}
          disabled={logoutLoading}
          variant="destructive"
          className={cn(itemClasses, 'my-1.5 text-danger [&_svg]:!text-danger')}
        >
          <LogOut />
          {logoutLoading ? tNav('loggingOut') : tNav('signOut')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
