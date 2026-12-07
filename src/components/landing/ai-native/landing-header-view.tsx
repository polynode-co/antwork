'use client'

import React from 'react'
import Image from 'next/image'
import { Link, usePathname, useRouter } from '@/i18n/routing'
import { useTranslations } from 'next-intl'
import { ArrowRight, ArrowUpRight, CreditCard, LogOut, Menu, X } from 'lucide-react'
import { DesktopMenuItem, DesktopMenuPanel, MobileMenuAccordion, type HeaderNav, type MenuId } from './header-menus'
import { cn, getInitials } from '@/lib/utils'
import { useAuth } from '@/components/auth/auth-context'
import { marketingAnalytics } from '@/lib/analytics'
import { useSubscriptionContext } from '@/contexts/subscription-context'
import { hasBillingToManage, hasPlanPage } from '@/lib/billing/billing-portal-access'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { LanguageSwitcher } from '@/components/ui/language-switcher'
import { raisedClass } from '@/components/ui/raised-button'
import { useScrolled } from './use-scrolled'
import { loginHrefFor } from '@/lib/connections/automate-intent'
import { GitHubStarButton } from '@/components/open-source/github-star-button'
import { GitHubMark } from '@/components/open-source/github-mark'
import { TrackedRepoLink } from '@/components/open-source/tracked-repo-link'
import { REPOSITORY_URL } from '@/lib/repository'
import { formatStars } from '@/lib/github-stars'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'

/**
 * The header's client half. `LandingHeader` (`landing-header.tsx`) renders it
 * with the menu lists resolved on the server; import that, not this.
 */
export function LandingHeaderView({ nav, stars = null }: { nav: HeaderNav; stars?: number | null }) {
  const t = useTranslations('aiNative.header')
  // The GitHub button (antwork.pen "OS 1 · Header"): "Star on GitHub" until
  // the repository passes the star threshold, then "Star" and the count.
  // The bar's label is `github.headerLabel`: shorter than the menu row's in
  // Spanish, where the nav labels leave the least room.
  const githubLabels = { star: t('github.star'), starOnGitHub: t('github.headerLabel'), aria: t('github.aria') }
  const tNav = useTranslations('navigation')
  const [open, setOpen] = React.useState(false)
  const { user, userProfile, loading, logout } = useAuth()
  const { subscription } = useSubscriptionContext()
  // Same rule as the app's account menu: someone paying, or on the plans.
  const showBilling = hasBillingToManage(subscription) || hasPlanPage(subscription)
  const router = useRouter()
  const pathname = usePathname()
  const scrolled = useScrolled()

  // Five links, 2026-10-26, on the site's one model: where you post from
  // (/automate), where Antwork posts to (/socials), then the price and the
  // reference. How it works stays. /integrations, the index of both
  // hubs, is in the footer rather than beside them. The footer carries every
  // hub by name; the header names only the two indexes, so it needs no edit as
  // sources and networks land.
  // Locale-aware links: plain <a href="/pricing"> sent a reader on /es to
  // the English page.
  //
  // Since 2026-10-26 three of them open a menu (antwork.pen `twQvT`, `z1jAa`,
  // `LgmZ5`): every source hub, every network hub, the developer pages. The
  // label itself still links to the index.
  const navLinks: { href: string; label: string; menu?: MenuId }[] = [
    { href: '/#how-it-works', label: t('nav.howItWorks') },
    { href: '/automate', label: t('nav.aiApps'), menu: 'agents' },
    { href: '/socials', label: t('nav.networks'), menu: 'networks' },
    { href: '/pricing', label: t('nav.pricing') },
    { href: '/docs', label: t('nav.docs'), menu: 'docs' },
  ]

  // One desktop panel at a time. It remembers the path it was opened on, so a
  // navigation closes it without an effect: on any other path it reads closed.
  const [desktopMenu, setDesktopMenu] = React.useState<{ id: MenuId; path: string } | null>(null)
  const openMenu = desktopMenu?.path === pathname ? desktopMenu.id : null
  const setMenuOpen = (id: MenuId, next: boolean) =>
    setDesktopMenu((m) => (next ? { id, path: pathname } : m?.id === id ? null : m))
  const closeMenus = () => setDesktopMenu(null)
  const navRef = React.useRef<HTMLElement>(null)

  React.useEffect(() => {
    if (!openMenu) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      // Back to the chevron that opened it, if focus was inside.
      const trigger = navRef.current?.querySelector<HTMLElement>(`[aria-controls="header-menu-${openMenu}"]`)
      if (navRef.current?.contains(document.activeElement)) trigger?.focus()
      setDesktopMenu(null)
    }
    const onPointer = (e: PointerEvent) => {
      if (!navRef.current?.contains(e.target as Node)) setDesktopMenu(null)
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onPointer)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', onPointer)
    }
  }, [openMenu])

  // Phone accordions: several may be open at once, as the frame (`q4dox`) shows.
  const [accordions, setAccordions] = React.useState<MenuId[]>([])
  const toggleAccordion = (id: MenuId) =>
    setAccordions((a) => (a.includes(id) ? a.filter((x) => x !== id) : [...a, id]))
  const closeMobile = () => setOpen(false)

  /**
   * Only a real route can be current.
   *
   * How it works is a hash into the landing page, and nothing here tracks which
   * section is on screen — marking it "current" would be a guess wearing the
   * same highlight as the fact.
   */
  const isCurrent = (href: string) =>
    !href.includes('#') && (pathname === href || pathname.startsWith(`${href}/`))

  const isAuthed = !loading && !!user
  // On an /automate/<client>/<platform> page, signing up carries the platform
  // through to its connect. See `automate-intent.ts`.
  const loginHref = loginHrefFor(pathname)
  // A magic-link sign-up has no name: the email stands in for it, shown once.
  const displayName = userProfile?.displayName || user?.displayName || user?.email || 'User'
  const userEmail = user?.email && user.email !== displayName ? user.email : ''
  const avatarUrl = userProfile?.photoURL || user?.photoURL || ''

  const handleLogout = async () => {
    try {
      await logout()
      router.push('/')
    } catch (error) {
      // error-reporting: log-only — the redirect below runs either way, and the
      // session is cleared server-side on the next request.
      console.error('Logout error:', error)
      router.push('/')
    }
  }

  const dropdownItemClasses =
    'cursor-pointer font-sans text-[13px] rounded-none text-ink focus:bg-band focus:text-ink hover:bg-band py-2.5 px-3.5 gap-2.5 [&_svg]:size-3.5 [&_svg]:text-[#6B6B6B]'

  return (
    <header
      className={cn(
        'sticky top-0 z-50 w-full bg-paper transition-shadow duration-200',
        // Scrolling is what turns the rule into the house border. Nothing else
        // about the page says "you have left the top", and a hairline that
        // never changes leaves the header floating over content it overlaps.
        scrolled
          ? 'border-b-[1.5px] border-ink shadow-[0_3px_0_0_theme(colors.lift)]'
          : 'border-b border-[#D8D3C9]'
      )}
    >
      <div className="px-[18px] md:px-10">
        <div
          data-header-column
          className={cn(
            // The landing's 1120px column, so the logo and the button stand on
            // the hero grid's ruled edges instead of 80px outside them.
            'mx-auto w-full max-w-[1120px] flex items-center justify-between gap-6 xl:gap-8',
            'transition-[padding] duration-200',
            scrolled ? 'py-[13px] md:py-[11px]' : 'py-[13px] md:py-[19px]'
          )}
        >
          {/* Logo — the ant sits bare, no tile. Boxing it fought the mark when
              it was a silhouette and fights it more now that it carries its own
              colour. */}
          <Link href="/" className="flex items-center gap-2 md:gap-2.5 shrink-0">
            <Image
              src="/logo.svg"
              alt=""
              width={27}
              height={27}
              priority
              className={cn(
                'shrink-0 transition-[width,height] duration-200',
                scrolled ? 'w-[22px] h-[22px]' : 'w-[22px] h-[22px] md:w-[27px] md:h-[27px]'
              )}
            />
            <span
              className={cn(
                'font-ibm-plex font-bold text-ink transition-[font-size] duration-200',
                scrolled
                  ? 'text-[18px] tracking-[-0.4px]'
                  : 'text-[18px] tracking-[-0.4px] md:text-[22px] md:tracking-[-0.5px]'
              )}
            >
              Antwork
            </span>
          </Link>

          {/* Desktop nav */}
          <nav ref={navRef} className="hidden lg:flex items-center gap-1">
            {navLinks.map((link) => {
              const current = isCurrent(link.href)
              if (link.menu) {
                const menu = link.menu
                return (
                  <DesktopMenuItem
                    key={link.label}
                    id={menu}
                    href={link.href}
                    label={link.label}
                    current={current}
                    scrolled={scrolled}
                    open={openMenu === menu}
                    setOpen={(next) => setMenuOpen(menu, next)}
                    toggleLabel={t('menu.toggle', { label: link.label })}
                  >
                    <DesktopMenuPanel menu={menu} nav={nav} onNavigate={closeMenus} />
                  </DesktopMenuItem>
                )
              }
              return (
                <Link
                  key={link.label}
                  href={link.href}
                  aria-current={current ? 'page' : undefined}
                  className={cn(
                    'rounded-[4px] font-sans transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-flame focus-visible:ring-offset-2',
                    'xl:whitespace-nowrap',
                    scrolled ? 'px-[11px] py-1.5 text-[13px]' : 'px-[13px] py-2 text-[14px]',
                    current
                      ? 'bg-flame-tint text-ink font-semibold'
                      : 'text-ink-soft hover:bg-band hover:text-ink'
                  )}
                >
                  {link.label}
                </Link>
              )
            })}
          </nav>

          {/* Desktop actions */}
          <div className="hidden lg:flex items-center gap-3 shrink-0">
            {/* No language switch here: the locale follows the browser, and
                the footer and the phone menu carry it. */}
            <GitHubStarButton stars={stars} location="header" labels={githubLabels} labelFromXl />
            {isAuthed ? (
              <>
                <Link
                  href="/home"
                  className={raisedClass(
                    'primary',
                    cn(
                      'gap-2 font-semibold',
                      scrolled ? 'px-[15px] py-[9px] text-[13px]' : 'px-[18px] py-[11px] text-[14px]'
                    )
                  )}
                >
                  {t('goToApp')}
                  <ArrowRight className={scrolled ? 'w-3.5 h-3.5' : 'w-[15px] h-[15px]'} />
                </Link>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      className="rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-flame focus-visible:ring-offset-2"
                      aria-label={displayName}
                    >
                      <Avatar className="h-9 w-9 border border-rule">
                        {avatarUrl ? <AvatarImage src={avatarUrl} alt={displayName} /> : null}
                        <AvatarFallback className="bg-ink text-paper font-sans text-[12px] font-semibold">
                          {getInitials(displayName)}
                        </AvatarFallback>
                      </Avatar>
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    align="end"
                    sideOffset={8}
                    className="w-64 rounded-none border border-rule bg-paper text-ink p-0 shadow-[0_18px_50px_-12px_rgba(26,26,26,0.18)]"
                  >
                    <DropdownMenuLabel className="p-0 font-normal">
                      <div className="flex flex-col gap-2.5 px-3.5 pt-3.5 pb-3 border-b border-rule bg-band">
                        <div className="flex items-center gap-2">
                          <span className="w-5 h-px bg-flame" />
                          <span className="font-sans text-[10px] font-bold tracking-[0.25em] text-flame uppercase">
                            {tNav('account')}
                          </span>
                        </div>
                        <div className="flex items-center gap-2.5">
                          <Avatar className="h-9 w-9 border border-rule">
                            {avatarUrl ? <AvatarImage src={avatarUrl} alt={displayName} /> : null}
                            <AvatarFallback className="bg-ink text-paper font-sans text-[11px] font-semibold">
                              {getInitials(displayName)}
                            </AvatarFallback>
                          </Avatar>
                          <div className="grid flex-1 text-left leading-tight min-w-0">
                            <span className="truncate text-[15px] font-semibold text-ink tracking-[-0.012em]">
                              {displayName}
                            </span>
                            {userEmail && (
                              <span className="truncate font-sans text-[11.5px] text-ink-muted">
                                {userEmail}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    </DropdownMenuLabel>
                    {showBilling && (
                      <>
                        <DropdownMenuGroup className="py-1.5">
                          <DropdownMenuItem
                            onClick={() => router.push('/billing')}
                            className={dropdownItemClasses}
                          >
                            <CreditCard />
                            {tNav('billing')}
                          </DropdownMenuItem>
                        </DropdownMenuGroup>
                        <DropdownMenuSeparator className="bg-rule my-0" />
                      </>
                    )}
                    <DropdownMenuItem
                      onClick={handleLogout}
                      className={cn(
                        dropdownItemClasses,
                        'my-1.5 hover:!text-danger focus:!text-danger [&_svg]:hover:!text-danger [&_svg]:focus:!text-danger'
                      )}
                    >
                      <LogOut />
                      {tNav('signOut')}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </>
            ) : (
              <>
                <Link
                  href={loginHref}
                  className={cn(
                    'px-1 font-sans font-semibold text-ink hover:text-flame transition-colors',
                    scrolled ? 'text-[13px]' : 'text-[14px] py-[9px]'
                  )}
                >
                  {t('signIn')}
                </Link>
                <Link
                  href={loginHref}
                  onClick={() => marketingAnalytics.startCtaClicked('nav', false)}
                  className={raisedClass(
                    'primary',
                    cn(
                      'gap-2 font-semibold',
                      scrolled ? 'px-[15px] py-[9px] text-[13px]' : 'px-[18px] py-[11px] text-[14px]'
                    )
                  )}
                >
                  {t('startFree')}
                  <ArrowRight className={scrolled ? 'w-[13px] h-[13px]' : 'w-[15px] h-[15px]'} />
                </Link>
              </>
            )}
          </div>

          {/* Mobile actions — the CTA stays out of the menu, because it is the
              one thing someone might have come to press. */}
          <div className="flex lg:hidden items-center gap-2.5 shrink-0">
            <GitHubStarButton stars={stars} location="header_mobile" labels={githubLabels} compact />
            <Link
              href={isAuthed ? '/home' : loginHref}
              onClick={() => marketingAnalytics.startCtaClicked('nav_mobile', isAuthed)}
              className={raisedClass('primary', 'px-[13px] py-2 text-[13px] font-semibold')}
            >
              {isAuthed ? t('goToApp') : t('startFree')}
            </Link>
            <button
              type="button"
              onClick={() => setOpen((o) => !o)}
              aria-label={t('toggleMenu')}
              aria-expanded={open}
              className="w-9 h-9 flex items-center justify-center bg-paper border-[1.5px] border-ink rounded-[4px] text-ink"
            >
              {open ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </div>

      {/* Mobile menu */}
      <div
        className={cn(
          'lg:hidden transition-[max-height] duration-300 ease-out',
          // Tall enough for every accordion open at once; it scrolls inside
          // rather than pushing the page.
          open ? 'max-h-[calc(100dvh-62px)] overflow-y-auto border-t border-[#D8D3C9]' : 'max-h-0 overflow-hidden'
        )}
      >
        <div className="flex flex-col px-3.5 pt-2.5 pb-[18px] bg-paper">
          {navLinks.map((link) => {
            const current = isCurrent(link.href)
            if (link.menu) {
              const menu = link.menu
              return (
                <MobileMenuAccordion
                  key={link.label}
                  id={menu}
                  label={link.label}
                  current={current}
                  open={accordions.includes(menu)}
                  onToggle={() => toggleAccordion(menu)}
                  nav={nav}
                  onNavigate={closeMobile}
                />
              )
            }
            return (
              <Link
                key={link.label}
                href={link.href}
                onClick={() => setOpen(false)}
                aria-current={current ? 'page' : undefined}
                className={cn(
                  'flex items-center justify-between gap-3 px-3 py-3.5 rounded-[4px] font-sans text-[16px] transition-colors',
                  current
                    ? 'bg-flame-tint text-ink font-semibold border-l-2 border-flame'
                    : 'text-ink border-b border-rule'
                )}
              >
                {link.label}
                <ArrowRight
                  className={cn('w-[15px] h-[15px] shrink-0', current ? 'text-flame' : 'text-[#8C857D]')}
                />
              </Link>
            )
          })}

          {/* The repository, as its own row (decision 10 on "OS · Decisions"). */}
          <TrackedRepoLink
            href={REPOSITORY_URL}
            location="header_menu"
            className="flex items-center justify-between gap-3 px-3 py-3.5 rounded-[4px] font-sans text-[16px] text-ink border-b border-rule"
          >
            <span className="flex items-center gap-2.5">
              <GitHubMark className="w-4 h-4 shrink-0" />
              {t('github.starOnGitHub')}
            </span>
            <span className="flex items-center gap-2 font-mono text-[12.5px] text-ink-soft">
              {stars !== null && formatStars(stars)}
              <ArrowUpRight className="w-[15px] h-[15px] shrink-0 text-[#8C857D]" />
            </span>
          </TrackedRepoLink>

          {isAuthed ? (
            <>
              <div className="flex items-center gap-3 mt-4 px-1 py-3 border-b border-rule">
                <Avatar className="h-9 w-9 border border-rule">
                  {avatarUrl ? <AvatarImage src={avatarUrl} alt={displayName} /> : null}
                  <AvatarFallback className="bg-ink text-paper font-sans text-[12px] font-semibold">
                    {getInitials(displayName)}
                  </AvatarFallback>
                </Avatar>
                <div className="grid flex-1 text-left leading-tight min-w-0">
                  <span className="truncate font-sans text-[13px] font-semibold text-ink">
                    {displayName}
                  </span>
                  {userEmail && (
                    <span className="truncate font-sans text-[11px] text-ink-muted">{userEmail}</span>
                  )}
                </div>
              </div>
              {showBilling && (
                <Link
                  href="/billing"
                  onClick={() => setOpen(false)}
                  className="mt-4 inline-flex items-center justify-center gap-2 px-4 py-3 bg-paper border-[1.5px] border-ink rounded-[4px] shadow-[0_2px_0_0_theme(colors.lift)] font-sans text-[15px] font-semibold text-ink"
                >
                  <CreditCard className="w-3.5 h-3.5" />
                  {tNav('billing')}
                </Link>
              )}
              <button
                type="button"
                onClick={() => {
                  setOpen(false)
                  handleLogout()
                }}
                className={cn(showBilling ? 'mt-2.5' : 'mt-4', 'inline-flex items-center justify-center gap-2 px-4 py-3 font-sans text-[15px] font-semibold text-danger')}
              >
                <LogOut className="w-3.5 h-3.5" />
                {tNav('signOut')}
              </button>
            </>
          ) : (
            <Link
              href={loginHref}
              onClick={() => setOpen(false)}
              className="mt-4 inline-flex items-center justify-center gap-2 px-4 py-3 bg-paper border-[1.5px] border-ink rounded-[4px] shadow-[0_2px_0_0_theme(colors.lift)] font-sans text-[15px] font-semibold text-ink"
            >
              {t('signIn')}
            </Link>
          )}

          <div className="flex items-center justify-between gap-4 mt-3.5">
            <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#8C857D]">
              {t('language')}
            </span>
            <LanguageSwitcher />
          </div>
        </div>
      </div>
    </header>
  )
}
