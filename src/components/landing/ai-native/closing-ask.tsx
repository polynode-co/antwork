'use client'

import type React from 'react'
import { useTranslations } from 'next-intl'
import { ArrowRight } from 'lucide-react'
import { Link, usePathname } from '@/i18n/routing'
import { useAuth } from '@/components/auth/auth-context'
import { raisedButtonClass } from '@/components/ui/raised-button'
import { loginHrefFor } from '@/lib/connections/automate-intent'
import { marketingAnalytics, type StartCtaPlacement } from '@/lib/analytics'

export type LandingFooterCta = {
  /** Defaults to the landing's closing line. */
  title?: string
  description?: string
  /**
   * Replaces the two generic buttons. The /automate pages pass the page's own
   * connect button: "Go to app" would send a signed-in reader to Connections
   * and drop the "connect Claude to Instagram" they came for.
   */
  action?: React.ReactNode
  /** Names the default start button in `start_cta_clicked`; untracked without it. */
  placement?: StartCtaPlacement
}

/**
 * The page's closing ask: its last line and button, on the footer's ground
 * just above the footer. The footer itself (M1, `site-footer.tsx`) has no
 * button, so a page still asks once. A page with its own closing line passes
 * it to `LandingFooter`; every other page gets the landing's.
 *
 * Just the buttons, with no box around them: the flame button is the one
 * thing on this ground in colour, so it is what the eye lands on.
 *
 * A client component for the auth-aware default button: signed in, "Start
 * free" becomes "Go to app".
 */
export function ClosingAsk({ cta }: { cta?: LandingFooterCta }) {
  const t = useTranslations('aiNative.footer')
  const tHeader = useTranslations('aiNative.header')

  // Same test the header runs. Gating on `loading` too means the signed-out
  // shape is what renders on the server and through the auth round-trip, so
  // the button does not flip under the reader and nothing mismatches on
  // hydration.
  const { user, loading } = useAuth()
  const isAuthed = !loading && !!user
  const loginHref = loginHrefFor(usePathname())

  return (
    <section className="bg-[#292824] px-6 py-20 text-center md:py-24">
      <div className="mx-auto flex max-w-[760px] flex-col items-center gap-5">
        <h2 className="text-balance font-ibm-plex text-[32px] font-light leading-[1.12] tracking-[-0.02em] text-white md:text-[44px]">
          {cta?.title ?? t('ctaTitle')}
        </h2>
        <p className="max-w-[520px] text-pretty text-[15px] leading-[1.55] text-[#B8B2AA]">
          {cta?.description ?? t('ctaBody')}
        </p>
        <div className="mt-3 flex flex-wrap items-center justify-center gap-x-7 gap-y-4">
          {cta?.action ?? (
            <>
              <Link
                href={(isAuthed ? '/home' : loginHref) as never}
                onClick={() => cta?.placement && marketingAnalytics.startCtaClicked(cta.placement, isAuthed)}
                className={raisedButtonClass('primary', 'lg')}
              >
                {isAuthed ? tHeader('goToApp') : t('startFree')}
                <ArrowRight aria-hidden className="h-4 w-4 shrink-0" strokeWidth={2.5} />
              </Link>
              <Link
                href="/automate"
                className="text-[15px] font-semibold text-white underline decoration-white/30 underline-offset-[6px] transition-colors hover:decoration-flame"
              >
                {t('connectAi')}
              </Link>
            </>
          )}
        </div>
      </div>
    </section>
  )
}
