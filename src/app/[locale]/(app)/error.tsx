'use client'

import { AlertTriangle } from 'lucide-react'

import { isNextInternalContextError, reportBoundaryError } from '@/lib/error-reporting'
import { useStaleDeployRecovery } from '@/lib/stale-deploy'
import { RaisedButton } from '@/components/ui/raised-button'
import { IconTile } from '@/components/ui/app-surface'

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  // This used to only console.error, which meant every error reaching this
  // boundary — including server component failures — was invisible to Error
  // Tracking. `reportBoundaryError` filters the known Next.js false positive
  // itself, so the check that used to live here is no longer duplicated.
  //
  // A chunk from another deploy reloads the page once instead (log tier, no
  // report); see `stale-deploy.ts`.
  const recovering = useStaleDeployRecovery(error, () =>
    reportBoundaryError(error, 'AppRouteError', null)
  )
  if (recovering) {
    return null
  }

  // For useContext/usePathname SSR errors, just retry — they resolve on hydration
  if (isNextInternalContextError(error)) {
    return (
      <div className="min-h-screen bg-paper flex items-center justify-center">
        <div className="flex flex-col items-center gap-3 text-center">
          <span className="font-mono text-[11px] font-bold tracking-[0.28em] uppercase text-ink-muted">
            Loading
          </span>
          <button
            onClick={reset}
            className="font-sans text-[13px] font-semibold text-flame hover:text-ink transition-colors"
          >
            Retry
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-paper flex items-center justify-center px-4">
      <div className="flex flex-col items-center gap-4 text-center max-w-md">
        <IconTile icon={AlertTriangle} />
        <h1 className="font-sans font-semibold text-[22px] leading-[1.15] tracking-[-0.015em] text-ink">
          Something went wrong
        </h1>
        <p className="font-sans text-[13px] leading-[1.55] text-ink-muted">
          An error occurred while loading this page.
        </p>
        <div className="flex flex-wrap gap-3 justify-center mt-1">
          <RaisedButton
            variant="primary"
            onClick={reset}
            className="px-5 py-2.5 font-sans text-[13px] font-semibold"
          >
            Try again
          </RaisedButton>
          <RaisedButton
            onClick={() => {
              window.location.href = '/home'
            }}
            className="px-5 py-2.5 font-sans text-[13px] font-medium"
          >
            Go home
          </RaisedButton>
        </div>
      </div>
    </div>
  )
}
