'use client'

import { useEffect } from 'react'

import { isNextInternalContextError, reportBoundaryError } from '@/lib/error-reporting'

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  useEffect(() => {
    // This used to only console.error, which meant every error reaching this
    // boundary — including server component failures — was invisible to Error
    // Tracking. `reportBoundaryError` filters the known Next.js false positive
    // itself, so the check that used to live here is no longer duplicated.
    //
    // `digest` is the only handle tying a server-thrown error to its
    // server-side counterpart; without it the two cannot be correlated.
    reportBoundaryError(error, 'AppRouteError', null)
  }, [error])

  // For useContext/usePathname SSR errors, just retry — they resolve on hydration
  if (isNextInternalContextError(error)) {
    return (
      <div className="min-h-screen bg-[#0A0A0A] flex items-center justify-center">
        <div className="text-center space-y-4">
          <div className="font-jetbrains text-sm text-[#6B7280]">loading...</div>
          <button
            onClick={reset}
            className="font-jetbrains text-xs text-palette-orange hover:text-palette-orange/80"
          >
            retry
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-[#0A0A0A] flex items-center justify-center px-4">
      <div className="text-center space-y-4 max-w-md">
        <h1 className="font-jetbrains text-xl font-bold text-[#FAFAFA]">
          {'// something went wrong'}
        </h1>
        <p className="font-jetbrains text-xs text-[#6B7280]">
          an error occurred while loading this page.
        </p>
        <div className="flex gap-3 justify-center">
          <button
            onClick={reset}
            className="font-jetbrains text-xs text-[#0A0A0A] bg-palette-orange hover:bg-palette-orange/90 px-4 py-2"
          >
            try again
          </button>
          <button
            onClick={() => { window.location.href = '/home' }}
            className="font-jetbrains text-xs text-[#9CA3AF] border border-[#2a2a2a] hover:border-[#444] px-4 py-2"
          >
            go home
          </button>
        </div>
      </div>
    </div>
  )
}
