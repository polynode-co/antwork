'use client'

// No stylesheet import: this screen is styled inline, and Next puts a boundary's
// CSS into every page's payload with a preload, which would bring the full sheet
// back to every public page's first load (#3355).
import { reportCrash } from '@/lib/crash-reporting'
import { useStaleDeployRecovery } from '@/lib/stale-deploy'

/**
 * Last-resort error boundary.
 *
 * Next only reaches this when the failure happened somewhere no other boundary
 * could catch it: the root layout, the locale layout, or a `error.tsx` that
 * threw while rendering its own fallback. Before this file existed those errors
 * rendered Next's default screen and reported nothing at all — the worst class
 * of bug was also the only one that was completely invisible.
 *
 * A `global-error.tsx` REPLACES the root layout, so it has to render its own
 * <html> and <body>. That also means no providers: no next-intl, no theme, no
 * fonts, no design system. Everything here is deliberately inline-styled and
 * English-only, because reaching for any of those is exactly what would throw
 * again and leave the user on a blank page.
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  // `reportCrash`, not `reportBoundaryError`: this file replaces the root
  // layout, so the PostHog provider never mounts and anything queued through
  // `whenPostHogReady` would never be flushed. See `crash-reporting.ts`.
  // A chunk from another deploy reloads the page once instead (log tier, no
  // report); see `stale-deploy.ts`.
  const recovering = useStaleDeployRecovery(error, () => reportCrash(error, 'GlobalError'))
  if (recovering) {
    // Still has to be a document: this replaces the root layout.
    return (
      <html lang="en">
        <body style={{ margin: 0, backgroundColor: '#0A0A0A' }} />
      </html>
    )
  }

  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: '#0A0A0A',
          color: '#FAFAFA',
          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
          padding: '1rem',
        }}
      >
        <div style={{ textAlign: 'center', maxWidth: '28rem' }}>
          <h1 style={{ fontSize: '1.25rem', fontWeight: 700, margin: '0 0 0.75rem' }}>
            {'// something went wrong'}
          </h1>
          <p style={{ fontSize: '0.75rem', color: '#6B7280', margin: '0 0 1.5rem' }}>
            an unexpected error occurred. it has been reported.
          </p>
          <button
            type="button"
            onClick={reset}
            style={{
              fontFamily: 'inherit',
              fontSize: '0.75rem',
              color: '#0A0A0A',
              backgroundColor: '#FF6B35',
              border: 'none',
              padding: '0.5rem 1rem',
              cursor: 'pointer',
            }}
          >
            try again
          </button>
        </div>
      </body>
    </html>
  )
}
