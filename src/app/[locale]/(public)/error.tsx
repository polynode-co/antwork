'use client'

import { Link } from '@/i18n/routing'
import { ArrowRight } from 'lucide-react'
import { useTranslations } from 'next-intl'

import { isNextInternalContextError, reportBoundaryError } from '@/lib/error-reporting'
import { useStaleDeployRecovery } from '@/lib/stale-deploy'
import { raisedClass } from '@/components/ui/raised-button'

/**
 * Scoped error boundary for the public marketing + blog surface. Without it, any
 * RSC throw under `(public)` fell through to `src/app/global-error.tsx` — the
 * bare, English-only black screen — because the locale layout has no closer
 * boundary. This keeps a render failure inside the cream site chrome and, more
 * importantly, reports it: `reportBoundaryError` writes the (redacted) client
 * `$exception`, while `onRequestError` in `src/instrumentation.ts` carries the
 * un-redacted server counterpart under `route.app`.
 */
export default function PublicError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  const t = useTranslations('publicError')

  // `digest` is the only handle tying this client event to its server-side
  // counterpart; `reportBoundaryError` forwards it and filters the known
  // Next.js context false positive itself. A chunk from another deploy reloads
  // the page once instead (log tier, no report); see `stale-deploy.ts`.
  const recovering = useStaleDeployRecovery(error, () =>
    reportBoundaryError(error, 'PublicRouteError', null, { digest: error.digest })
  )
  if (recovering) {
    return null
  }

  // Next's useContext/usePathname SSR false positive resolves on hydration —
  // retry rather than showing a scary error page.
  if (isNextInternalContextError(error)) {
    return (
      <div className="min-h-screen bg-[#FDFCF9] flex items-center justify-center">
        <button
          onClick={reset}
          className="font-sans text-[13px] text-[#777777] hover:text-[#1A1A1A] transition-colors"
        >
          …
        </button>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-[#FDFCF9] text-[#1A1A1A] flex flex-col items-center justify-center px-6 py-12">
      <div className="flex flex-col items-center text-center max-w-[560px] w-full">
        <h1 className="font-semibold text-[#1A1A1A] text-[28px] sm:text-[34px] md:text-[40px] leading-[1.1] tracking-[-0.025em]">
          {t('title')}
        </h1>

        <p className="font-sans text-[#555555] text-[15px] md:text-[16px] leading-[1.55] mt-4 max-w-[440px]">
          {t('description')}
        </p>

        <div className="flex flex-col sm:flex-row items-center gap-3.5 mt-9">
          <button
            onClick={reset}
            className={raisedClass(
              'primary',
              'gap-2 px-6 py-3 font-sans text-[14px] font-semibold'
            )}
          >
            {t('tryAgain')}
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
          <Link
            href="/"
            className={raisedClass(
              'neutral',
              'gap-2 px-6 py-3 font-sans text-[14px] font-semibold'
            )}
          >
            {t('goHome')}
          </Link>
        </div>
      </div>
    </div>
  )
}
