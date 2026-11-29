'use client'

import { useEffect } from 'react'
import { useSearchParams } from 'next/navigation'

/** The query that opens the active-accounts picker on Connections. */
export const CHOOSE_ACTIVE_PARAM = 'choose'
export const CHOOSE_ACTIVE_VALUE = 'active'

/**
 * `?choose=active` (the link the AI tools hand out, and the plan-ended
 * banner's "Choose accounts") opens the picker, then leaves the URL. Every
 * arrival opens it, not only the first on this mount: on Connections itself
 * the banner's link is a soft navigation to the same page, so a press after
 * closing the picker must open it again (#3595). Removing the param through
 * `history.replaceState` updates `useSearchParams`, so the next press is a
 * new URL for the router. The state passed is a fresh object on purpose:
 * Next skips that sync for a state that already carries its own markers.
 * `open` must be stable (a state setter or a memoised callback).
 */
export function useChooseActiveParam(open: () => void): void {
  const searchParams = useSearchParams()
  useEffect(() => {
    if (searchParams.get(CHOOSE_ACTIVE_PARAM) !== CHOOSE_ACTIVE_VALUE) return
    open()
    const clean = new URLSearchParams(window.location.search)
    clean.delete(CHOOSE_ACTIVE_PARAM)
    const rest = clean.toString()
    window.history.replaceState({}, '', window.location.pathname + (rest ? `?${rest}` : ''))
  }, [searchParams, open])
}
