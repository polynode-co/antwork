'use client'

import { useCallback, useRef } from 'react'
import type { MouseEvent } from 'react'
import { useRouter } from 'next/navigation'
import { useWorkspace } from '@/contexts/workspace-context'

/** The scroll containers a reselect scrolls back up (`PageShell` marks its own). */
const PAGE_SCROLL_ATTR = 'data-page-scroll'

/** At most one data refresh per this long, however fast the item is pressed. */
const REFRESH_EVERY_MS = 5_000

/**
 * Whether `href` is the page on screen, not a parent of it: Posts on
 * `/posts/abc` still navigates back to the list. The pathname may carry a
 * locale prefix (`/es/workspace/…`) that the nav's hrefs leave out.
 */
export function isCurrentPage(pathname: string | null | undefined, href: string): boolean {
  if (!pathname) return false
  const path = pathname.replace(/\/+$/, '')
  const target = href.split(/[?#]/)[0].replace(/\/+$/, '')
  if (path === target) return true
  return path.endsWith(target) && /^\/[a-z]{2}$/.test(path.slice(0, path.length - target.length))
}

/**
 * Pressing the nav item of the page you are on (#3314). A link to the current
 * URL does nothing visible, so people pressed Home again and again: it now
 * scrolls the page back to the top and refreshes its data, the way a tab bar's
 * current tab answers in a native app. A modified click (new tab, new window)
 * is left to the browser.
 */
export function useReselectPage() {
  const router = useRouter()
  const { refreshPosts } = useWorkspace()
  const lastRefresh = useRef(0)

  return useCallback(
    (event: MouseEvent<HTMLAnchorElement>) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return
      event.preventDefault()

      document.querySelectorAll(`[${PAGE_SCROLL_ATTR}]`).forEach((el) => el.scrollTo({ top: 0, behavior: 'smooth' }))
      window.scrollTo({ top: 0, behavior: 'smooth' })

      const now = Date.now()
      if (now - lastRefresh.current < REFRESH_EVERY_MS) return
      lastRefresh.current = now
      void refreshPosts()
      router.refresh()
    },
    [refreshPosts, router]
  )
}
