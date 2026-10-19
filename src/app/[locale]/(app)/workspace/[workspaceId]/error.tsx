'use client'

import React from 'react'
import { AlertCircle } from 'lucide-react'

import { isNextInternalContextError, reportBoundaryError } from '@/lib/error-reporting'
import { useStaleDeployRecovery } from '@/lib/stale-deploy'
import { RaisedButton } from '@/components/ui/raised-button'
import { IconTile, readoutClass, firmPanelClass } from '@/components/ui/app-surface'

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  // Previously console-only, so workspace failures never reached Error Tracking.
  // `reportBoundaryError` applies the same narrow Next.js false-positive filter
  // the rest of the app uses, rather than the looser inline `includes` check.
  // A chunk from another deploy (the "View post" toast right after a deploy)
  // reloads the page once instead (log tier, no report); see `stale-deploy.ts`.
  const recovering = useStaleDeployRecovery(error, () =>
    reportBoundaryError(error, 'WorkspaceRouteError', null)
  )
  if (recovering) {
    return null
  }

  const showDetail =
    process.env.NODE_ENV === 'development' &&
    error.message &&
    !isNextInternalContextError(error)

  return (
    <div className="flex items-center justify-center min-h-full p-4 bg-paper">
      <div className={firmPanelClass('w-full max-w-md p-6 flex flex-col gap-4')}>
        <IconTile icon={AlertCircle} size="sm" />
        <div className="flex flex-col gap-1.5">
          <h1 className="font-sans font-semibold text-[18px] tracking-[-0.015em] text-ink">
            Something went wrong
          </h1>
          <p className="font-sans text-[13px] leading-[1.55] text-ink-muted">
            An error occurred while loading this page.
          </p>
        </div>

        {showDetail && (
          <p className={readoutClass('font-mono text-[12px] break-all')}>{error.message}</p>
        )}

        <div className="flex flex-wrap gap-3">
          <RaisedButton
            variant="primary"
            onClick={reset}
            className="px-5 py-2.5 font-sans text-[13px] font-semibold"
          >
            Try again
          </RaisedButton>
          <RaisedButton
            onClick={() => {
              if (typeof window !== 'undefined') {
                window.location.href = '/home'
              }
            }}
            className="px-5 py-2.5 font-sans text-[13px] font-medium"
          >
            Go to Home
          </RaisedButton>
        </div>
      </div>
    </div>
  )
}
