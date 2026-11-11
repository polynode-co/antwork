'use client'

// The account menu. Lives on its own because the header it used to sit in is
// gone: the workspace top bar carried nothing but this and a row of MCP-client
// logos, and the logos duplicated what the Connections page already shows.
// Rendered from the workspace rail on desktop and the mobile bar under 768px.

import * as React from 'react'
import { useRouter } from '@/i18n/routing'
import { useTranslations } from 'next-intl'
import { Cookie, CreditCard, Ellipsis, LogOut, Settings } from 'lucide-react'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { cn, getInitials } from '@/lib/utils'
import { useAuth } from '@/components/auth/auth-context'
import { UserSettingsModal } from '@/components/settings/user-settings-modal'
import { useSubscriptionContext } from '@/contexts/subscription-context'
import { hasBillingToManage, hasPlanPage } from '@/lib/billing/billing-portal-access'
import { reopenCookieSettings } from '@/lib/cookie-consent'

/**
 * `avatar` is the bare circular button the mobile bar and the collapsed rail
 * need. `row` is the sidebar's foot (antwork.pen WS/Sidebar v3): the avatar,
 * the name and a quiet ellipsis, no box.
 */
type UserMenuVariant = 'avatar' | 'row'

export function UserMenu({ variant = 'avatar' }: { variant?: UserMenuVariant } = {}) {
  const router = useRouter()
  const tNav = useTranslations('navigation')
  const tCookies = useTranslations('cookieConsent')
  const { user, userProfile, logout } = useAuth()
  const { subscription } = useSubscriptionContext()
  const [logoutLoading, setLogoutLoading] = React.useState(false)
  const [settingsOpen, setSettingsOpen] = React.useState(false)

  if (!user) return null

  const displayName = userProfile?.displayName || user.displayName || 'User'
  const userEmail = user.email || ''
  const avatarUrl = userProfile?.photoURL || user.photoURL || ''
  const isRow = variant === 'row'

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

  // Everything else about a row is the DropdownMenuItem default now. The one
  // override left is the hover: it lands on `shell` rather than the default
  // `band`, so rows still read as distinct from the identity block above them,
  // which is itself `band`.
  const itemClasses = 'hover:bg-shell focus:bg-shell'

  return (
    <>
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
          ) : (
            <button
              type="button"
              aria-label={displayName}
              className="flex items-center justify-center w-9 h-9 rounded-full overflow-hidden border border-[#E5E2DC] hover:border-[#C4BFB6] transition-colors"
            >
              <Avatar className="w-full h-full rounded-full">
                {avatarUrl ? <AvatarImage src={avatarUrl} alt={displayName} /> : null}
                <AvatarFallback className="rounded-full bg-[#1A1A1A] text-[#FDFCF9] font-sans text-[11px] font-semibold">
                  {getInitials(displayName)}
                </AvatarFallback>
              </Avatar>
            </button>
          )}
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align={isRow ? 'start' : 'end'}
          side={isRow ? 'top' : 'bottom'}
          sideOffset={6}
          className="w-64 p-0 overflow-hidden"
        >
          <DropdownMenuLabel className="p-0 font-normal">
            <div className="flex items-center gap-2.5 px-3 py-3 border-b border-rule bg-band">
              <Avatar className="h-9 w-9 border border-rule">
                {avatarUrl ? <AvatarImage src={avatarUrl} alt={displayName} /> : null}
                <AvatarFallback className="bg-ink text-paper font-sans text-[10px] font-semibold">
                  {getInitials(displayName)}
                </AvatarFallback>
              </Avatar>
              <div className="flex-1 min-w-0 leading-tight">
                <div className="truncate font-sans text-[13px] font-semibold text-ink">
                  {displayName}
                </div>
                {userEmail && (
                  <div className="truncate font-sans text-[11px] text-ink-muted">{userEmail}</div>
                )}
              </div>
            </div>
          </DropdownMenuLabel>
          <DropdownMenuGroup className="py-1.5">
            <DropdownMenuItem onClick={() => setSettingsOpen(true)} className={itemClasses}>
              <Settings />
              {tNav('settings')}
            </DropdownMenuItem>
            {/* Payers, and everyone on the plans: their /billing is the plan
                page. A per-account free user has no subscription to manage,
                and the price they would pay is already on Connections. */}
            {(hasBillingToManage(subscription) || hasPlanPage(subscription)) && (
              <DropdownMenuItem onClick={() => router.push('/billing')} className={itemClasses}>
                <CreditCard />
                {tNav('billing')}
              </DropdownMenuItem>
            )}
            {/* The app has no footer, so the cookie answer is changed here. */}
            <DropdownMenuItem onClick={() => reopenCookieSettings()} className={itemClasses}>
              <Cookie />
              {tCookies('settings')}
            </DropdownMenuItem>
          </DropdownMenuGroup>
          <DropdownMenuSeparator className="my-0" />
          <DropdownMenuItem
            onClick={handleLogout}
            disabled={logoutLoading}
            variant="destructive"
            className={cn(itemClasses, 'my-1.5')}
          >
            <LogOut />
            {logoutLoading ? tNav('loggingOut') : tNav('signOut')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <UserSettingsModal open={settingsOpen} onOpenChange={setSettingsOpen} />
    </>
  )
}
