'use client'

// The account menu. Lives on its own because the header it used to sit in is
// gone: the workspace top bar carried nothing but this and a row of MCP-client
// logos, and the logos duplicated what the Connections page already shows.
// Rendered from the workspace rail on desktop and the mobile bar under 768px.

import * as React from 'react'
import { Link, useRouter } from '@/i18n/routing'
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
import { useSubscriptionContext } from '@/contexts/subscription-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { usePlanName } from '@/hooks/use-plan-name'
import { settingsHref } from '@/lib/settings/sections'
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
  const { currentWorkspace } = useWorkspace()
  const planName = usePlanName()
  const [logoutLoading, setLogoutLoading] = React.useState(false)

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

  // antwork.pen sPsCW: identity on top (the sidebar row prints only the
  // name), then Settings, Plan & billing with the plan as a mono tag, Cookie
  // settings, and Sign out, the one red row.
  const itemClasses = 'gap-2.5 h-8 px-2.5 mx-1.5 rounded-[6px] font-sans text-[13px] text-ink hover:bg-ink/[0.04] focus:bg-ink/[0.04] [&_svg]:text-ink-soft'
  const settingsLink = currentWorkspace ? settingsHref(currentWorkspace.id, 'profile') : null
  // On the plans, the plan is a section of Settings; off them, /billing opens the Stripe portal.
  const billingLink =
    currentWorkspace && hasPlanPage(subscription) ? settingsHref(currentWorkspace.id, 'billing') : '/billing'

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
        className="w-[264px] p-0 overflow-hidden bg-white border-rule rounded-[8px]"
      >
        <DropdownMenuLabel className="p-0 font-normal">
          <div className="flex items-center gap-2.5 px-3 py-3 border-b border-rule">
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
        </DropdownMenuLabel>
        <DropdownMenuGroup className="py-1.5">
          {settingsLink && (
            <DropdownMenuItem asChild className={itemClasses}>
              <Link href={settingsLink as never}>
                <Settings />
                {tNav('settings')}
              </Link>
            </DropdownMenuItem>
          )}
          {/* Payers, and everyone on the plans: their plan is Settings' Plan &
              billing. A per-account free user has no subscription to manage,
              and the price they would pay is already on Connections. */}
          {(hasBillingToManage(subscription) || hasPlanPage(subscription)) && (
            <DropdownMenuItem asChild className={itemClasses}>
              <Link href={billingLink as never}>
                <CreditCard />
                <span className="flex-1">{tNav('planAndBilling')}</span>
                {planName && (
                  <span className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-ink-warm">{planName}</span>
                )}
              </Link>
            </DropdownMenuItem>
          )}
          {/* The app has no footer, so the cookie answer is changed here. */}
          <DropdownMenuItem onClick={() => reopenCookieSettings()} className={itemClasses}>
            <Cookie />
            {tCookies('settings')}
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator className="my-0 bg-rule" />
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
