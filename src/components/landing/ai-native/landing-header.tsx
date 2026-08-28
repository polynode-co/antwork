'use client'

import React from 'react'
import Image from 'next/image'
import { Link, usePathname, useRouter } from '@/i18n/routing'
import { useTranslations } from 'next-intl'
import { ArrowRight, CreditCard, LogOut, Menu, X } from 'lucide-react'
import { cn, getInitials } from '@/lib/utils'
import { useAuth } from '@/components/auth/auth-context'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { LanguageSwitcher } from '@/components/ui/language-switcher'
import { raisedClass } from '@/components/ui/raised-button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'

/** How far off the top counts as scrolled. */
const SCROLL_THRESHOLD = 8

/**
 * All three store functions are module constants, and have to stay that way.
 *
 * They were inline arrows inside `useScrolled`, which meant a fresh identity
 * for each of them on every render. React re-runs the `useSyncExternalStore`
 * effect whenever `subscribe` or `getSnapshot` changes identity, and that
 * effect re-reads the snapshot and forces another render if it disagrees with
 * the one just rendered. Mid-scroll, `window.scrollY` is a moving target, so
 * the two reads could disagree on every pass: render → effect → render, with
 * new functions each time and no way out. React caps that and throws
 * "Maximum update depth exceeded", which the public route's error boundary
 * caught — the landing page died on scroll, in production shape.
 *
 * Hoisted, React subscribes once and re-renders only when the boolean actually
 * flips. `install-panel.tsx` keeps its store functions at module scope for the
 * same reason.
 */
function subscribeToScroll(onChange: () => void): () => void {
  window.addEventListener('scroll', onChange, { passive: true })
  return () => window.removeEventListener('scroll', onChange)
}

const getScrolledSnapshot = (): boolean => window.scrollY > SCROLL_THRESHOLD

/** A fresh load is at the top, which is what the server can safely assume. */
const getScrolledServerSnapshot = (): boolean => false

/**
 * True once the page has moved off the top.
 *
 * `useSyncExternalStore` rather than an effect that seeds state: a browser that
 * restores scroll position lands mid-page, and a header that only learns it is
 * scrolled on the next wheel event spends that whole time in the wrong shape.
 */
function useScrolled(): boolean {
  return React.useSyncExternalStore(
    subscribeToScroll,
    getScrolledSnapshot,
    getScrolledServerSnapshot
  )
}

export function LandingHeader() {
  const t = useTranslations('aiNative.header')
  const tNav = useTranslations('navigation')
  const [open, setOpen] = React.useState(false)
  const { user, userProfile, loading, logout } = useAuth()
  const router = useRouter()
  const pathname = usePathname()
  const scrolled = useScrolled()

  const navLinks = [
    { href: '/#how-it-works', label: t('nav.howItWorks') },
    { href: '/#use-cases', label: t('nav.solutions') },
    { href: '/#features', label: t('nav.features') },
    { href: '/pricing', label: t('nav.pricing') },
  ]

  /**
   * Only a real route can be current.
   *
   * Three of the four links are hashes into the landing page, and nothing here
   * tracks which section is on screen — marking one of those "current" would be
   * a guess wearing the same highlight as the fact.
   */
  const isCurrent = (href: string) =>
    !href.includes('#') && (pathname === href || pathname.startsWith(`${href}/`))

  const isAuthed = !loading && !!user
  const displayName = userProfile?.displayName || user?.displayName || 'User'
  const userEmail = user?.email || ''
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
          className={cn(
            'mx-auto w-full max-w-[1280px] flex items-center justify-between gap-6 md:gap-10',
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
              alt="Antwork"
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
          <nav className="hidden md:flex items-center gap-1">
            {navLinks.map((link) => {
              const current = isCurrent(link.href)
              return (
                <a
                  key={link.label}
                  href={link.href}
                  aria-current={current ? 'page' : undefined}
                  className={cn(
                    'rounded-[4px] font-sans transition-colors',
                    scrolled ? 'px-[11px] py-1.5 text-[13px]' : 'px-[13px] py-2 text-[14px]',
                    current
                      ? 'bg-flame-tint text-ink font-semibold'
                      : 'text-ink-soft hover:bg-band hover:text-ink'
                  )}
                >
                  {link.label}
                </a>
              )
            })}
          </nav>

          {/* Desktop actions */}
          <div className="hidden md:flex items-center gap-3 shrink-0">
            {/* Dropped once scrolled: the compact bar is for getting back to
                what you were reading, and language is a once-per-visit choice. */}
            {!scrolled && (
              <>
                <LanguageSwitcher />
                <div className="w-px h-[22px] bg-[#D8D3C9]" />
              </>
            )}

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
                  href="/login"
                  className={cn(
                    'px-1 font-sans font-semibold text-ink hover:text-flame transition-colors',
                    scrolled ? 'text-[13px]' : 'text-[14px] py-[9px]'
                  )}
                >
                  {t('signIn')}
                </Link>
                <Link
                  href="/login"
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
          <div className="flex md:hidden items-center gap-2.5 shrink-0">
            <Link
              href={isAuthed ? '/home' : '/login'}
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
          'md:hidden overflow-hidden transition-[max-height] duration-300 ease-out',
          open ? 'max-h-[640px] border-t border-[#D8D3C9]' : 'max-h-0'
        )}
      >
        <div className="flex flex-col px-3.5 pt-2.5 pb-[18px] bg-paper">
          {navLinks.map((link) => {
            const current = isCurrent(link.href)
            return (
              <a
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
              </a>
            )
          })}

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
              <Link
                href="/billing"
                onClick={() => setOpen(false)}
                className="mt-4 inline-flex items-center justify-center gap-2 px-4 py-3 bg-paper border-[1.5px] border-ink rounded-[4px] shadow-[0_2px_0_0_theme(colors.lift)] font-sans text-[15px] font-semibold text-ink"
              >
                <CreditCard className="w-3.5 h-3.5" />
                {tNav('billing')}
              </Link>
              <button
                type="button"
                onClick={() => {
                  setOpen(false)
                  handleLogout()
                }}
                className="mt-2.5 inline-flex items-center justify-center gap-2 px-4 py-3 font-sans text-[15px] font-semibold text-danger"
              >
                <LogOut className="w-3.5 h-3.5" />
                {tNav('signOut')}
              </button>
            </>
          ) : (
            <Link
              href="/login"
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
