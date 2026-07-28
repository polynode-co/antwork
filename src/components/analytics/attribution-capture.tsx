'use client'

import { useEffect } from 'react'
import { usePathname, useSearchParams } from 'next/navigation'
import { captureAttribution } from '@/lib/attribution'

/**
 * Renders nothing — records where the visitor came from into localStorage on
 * every route change, so the signup write can stamp it onto the user doc.
 * Mounted alongside PostHogPageView in the locale layout.
 */
export function AttributionCapture() {
  const pathname = usePathname()
  const searchParams = useSearchParams()

  useEffect(() => {
    captureAttribution()
  }, [pathname, searchParams])

  return null
}
