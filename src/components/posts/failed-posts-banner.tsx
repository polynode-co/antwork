'use client'

import { useMemo, useState } from 'react'
import { useTranslations } from 'next-intl'
import { TriangleAlert, X } from 'lucide-react'
import { Link } from '@/i18n/routing'
import { useWorkspace } from '@/contexts/workspace-context'
import { useSafePathname } from '@/hooks/use-safe-pathname'

/** How far back a failure still earns the banner. Older ones live on the posts page only. */
const RECENT_MS = 7 * 24 * 60 * 60 * 1000

const dismissKey = (workspaceId: string) => `antwork:failed-banner:${workspaceId}`

/** The newest failure the user dismissed the banner at, 0 for none. */
function readDismissedAt(workspaceId: string): number {
  try {
    const stored = window.localStorage.getItem(dismissKey(workspaceId))
    return stored ? Number(stored) : 0
  } catch {
    // error-reporting: log-only — storage blocked; the banner just cannot be dismissed for good.
    return 0
  }
}

function toMillis(value: unknown): number {
  if (value instanceof Date) return value.getTime()
  if (value && typeof (value as { toMillis?: () => number }).toMillis === 'function') {
    return (value as { toMillis: () => number }).toMillis()
  }
  const parsed = typeof value === 'string' ? Date.parse(value) : NaN
  return Number.isNaN(parsed) ? 0 : parsed
}

/**
 * A scheduled post fails while its owner is somewhere else, and until this the
 * only in-app trace was the attention panel on the posts page, which they had
 * to think to open. This names the recent failures on every workspace page and
 * links there.
 *
 * Reads the posts the workspace context holds, so it makes no query of its own.
 * Hidden on the posts page (the panel is right there). Dismissing remembers the
 * newest failure it was showing, so a later failure brings it back.
 */
export function FailedPostsBanner({ workspaceId }: { workspaceId: string }) {
  const t = useTranslations('posts.failedBanner')
  const { scheduledPosts, postsGlance } = useWorkspace()
  // The glance only while the posts are on their way, so the banner is there
  // from the page's first frame.
  const posts = postsGlance?.open ?? scheduledPosts
  const pathname = useSafePathname()
  // Read in the first render, not an effect after it: an effect let the banner
  // in one frame late, pushing the page down under someone already reading it.
  // The workspace layout renders this only in the browser.
  const [dismissed, setDismissed] = useState(() => ({ workspaceId, at: readDismissedAt(workspaceId) }))
  const dismissedAt = dismissed.workspaceId === workspaceId ? dismissed.at : readDismissedAt(workspaceId)
  const setDismissedAt = (at: number) => setDismissed({ workspaceId, at })

  const { count, newest } = useMemo(() => {
    const since = Date.now() - RECENT_MS
    let n = 0
    let latest = 0
    for (const post of posts) {
      if (post.status !== 'failed') continue
      const at = toMillis(post.updatedAt)
      if (at < since) continue
      n++
      latest = Math.max(latest, at)
    }
    return { count: n, newest: latest }
  }, [posts])

  if (count === 0 || newest <= dismissedAt) return null
  // The posts page has the attention panel; compose is mid-task.
  if (pathname?.includes('/posts') || pathname?.includes('/compose')) return null

  const dismiss = () => {
    setDismissedAt(newest)
    try {
      window.localStorage.setItem(dismissKey(workspaceId), String(newest))
    } catch {
      // error-reporting: log-only — storage blocked; dismissed for this visit only.
    }
  }

  return (
    <div
      role="status"
      className="flex items-center gap-3 border-b border-[#F0CFC9] bg-[#FBEDEA] px-4 py-2.5 sm:px-6"
    >
      <TriangleAlert className="h-4 w-4 shrink-0 text-danger" aria-hidden />
      <p className="min-w-0 flex-1 font-sans text-[13px] text-ink">
        <span className="font-semibold">{t('title', { count })}</span>{' '}
        <span className="text-ink-soft">{t('body')}</span>
      </p>
      <Link
        href={`/workspace/${workspaceId}/posts` as never}
        className="shrink-0 font-sans text-[13px] font-semibold text-[#C2410C] hover:underline"
      >
        {t('cta')}
      </Link>
      <button
        type="button"
        onClick={dismiss}
        aria-label={t('dismiss')}
        className="shrink-0 rounded-[4px] p-1 text-ink-soft hover:bg-white/60 hover:text-ink"
      >
        <X className="h-3.5 w-3.5" aria-hidden />
      </button>
    </div>
  )
}
