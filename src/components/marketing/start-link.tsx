'use client'

import { useTranslations } from 'next-intl'
import { ArrowRight } from 'lucide-react'
import { Link } from '@/i18n/routing'
import { useAuth } from '@/components/auth/auth-context'
import { marketingAnalytics, type StartCtaPlacement } from '@/lib/analytics'

/**
 * The marketing site's "start" button, aware of who is reading.
 *
 * Signed out it says what the page asks for ("Start free") and goes to
 * /login. Signed in, "Start free" is the wrong offer and /login only bounces
 * through /home, so it says "Go to app" and goes straight there. The same
 * test the header and footer run: until auth settles it renders the
 * signed-out shape, which is what the server rendered, so nothing flips under
 * the reader and there is no hydration mismatch.
 *
 * `placement` names the button in `start_cta_clicked`; without it nothing is
 * tracked. `href` replaces /login as the signed-out destination, for a CTA
 * that points at a topic's `/automate` page first.
 */
export function StartLink({
  label,
  className,
  onClick,
  placement,
  href = '/login',
}: {
  label: string
  className: string
  onClick?: () => void
  placement?: StartCtaPlacement
  href?: string
}) {
  const t = useTranslations('aiNative.header')
  const { user, loading } = useAuth()
  const isAuthed = !loading && !!user
  return (
    <Link
      href={isAuthed ? '/home' : href}
      onClick={() => {
        if (placement) marketingAnalytics.startCtaClicked(placement, isAuthed)
        onClick?.()
      }}
      className={className}
    >
      {isAuthed ? t('goToApp') : label}
      <ArrowRight className="w-4 h-4" aria-hidden />
    </Link>
  )
}
