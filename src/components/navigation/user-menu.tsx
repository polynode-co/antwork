'use client'

// The account menu. Lives on its own because the header it used to sit in is
// gone: the workspace top bar carried nothing but this and a row of MCP-client
// logos, and the logos duplicated what the Connections page already shows.
// Rendered from the workspace rail on desktop and the mobile bar under 768px.

import * as React from 'react'
import { useRouter } from '@/i18n/routing'
import { useTranslations } from 'next-intl'
import { ChevronsUpDown, Cookie, CreditCard, LogOut, Settings } from 'lucide-react'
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
 * `avatar` is the bare circular button the mobile bar needs, where the only
 * space is a 36px square. `card` is the raised, bordered block the sidebar is
 * built from — same shape, border and drop shadow as the workspace switcher at
 * the top of the rail and the usage card above it, so the foot of the sidebar
 * stops reading as an unstyled leftover row.
 */
type UserMenuVariant = 'avatar' | 'card' | 'row'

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
  const isCard = variant === 'card'
  // `row`: the sidebar's foot, flat — the avatar and the name, no box, with
  // support and docs as icons beside it.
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
              className="flex items-center gap-2.5 flex-1 min-w-0 px-1.5 py-1.5 rounded-[3px] hover:bg-ink/[0.04] transition-colors text-left"
            >
              <Avatar className="w-[26px] h-[26px] rounded-full">
                {avatarUrl ? <AvatarImage src={avatarUrl} alt={displayName} /> : null}
                <AvatarFallback className="rounded-full bg-ink text-paper font-sans text-[11px] font-semibold">
                  {getInitials(displayName)}
                </AvatarFallback>
              </Avatar>
              <span className="min-w-0 truncate font-sans text-[13px] font-semibold text-ink">{displayName}</span>
            </button>
          ) : isCard ? (
            <button
              type="button"
              aria-label={displayName}
              className="flex items-center gap-2.5 w-full min-w-0 px-[11px] py-2.5 bg-paper border-[1.5px] border-ink rounded-[4px] shadow-[0_2px_0_0_theme(colors.lift)] hover:bg-band transition-colors text-left"
            >
              <Avatar className="w-7 h-7 rounded-[4px]">
                {avatarUrl ? (
                  <AvatarImage src={avatarUrl} alt={displayName} className="rounded-[4px]" />
                ) : null}
                <AvatarFallback className="rounded-[4px] bg-ink text-paper font-sans text-[11px] font-semibold">
                  {getInitials(displayName)}
                </AvatarFallback>
              </Avatar>
              <span className="min-w-0 flex-1 flex flex-col gap-[1px]">
                <span className="font-sans text-[14px] font-semibold text-ink truncate">
                  {displayName}
                </span>
                {userEmail && (
                  <span className="font-mono text-[10px] text-ink-muted truncate">{userEmail}</span>
                )}
              </span>
              <ChevronsUpDown className="w-3.5 h-3.5 shrink-0 text-[#8C857D]" strokeWidth={2} />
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
          align={isCard || isRow ? 'start' : 'end'}
          side={isCard || isRow ? 'top' : 'bottom'}
          sideOffset={6}
          className="w-64 p-0 overflow-hidden"
        >
          {/* Accent strip — same device the destructive dialogs use, in brand
              orange. Gives the panel an edge instead of a plain rectangle. */}
          <div aria-hidden className="h-[2px] w-full bg-flame" />
          {/* The card trigger already prints the name and the email, so the
              panel repeating them back would be the same two lines twice. */}
          {!isCard && (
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
          )}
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
