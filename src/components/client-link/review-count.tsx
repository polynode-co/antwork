'use client'

import { createContext, useContext, useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'

/**
 * The "To review · N" tab and the review list share one count. The header is
 * rendered by the server page, so on its own it only moved when
 * `router.refresh()` brought a new page, and after "Request changes" it was
 * seen to keep the old number while the list already read "Nothing to
 * review". `ClientReview` publishes the count it derives from its cards here,
 * and the tab reads it, so both move with the same click.
 */
const PendingCount = createContext<{ count: number; set: (n: number) => void } | null>(null)

export function ClientReviewCountProvider({ initial, children }: { initial: number; children: React.ReactNode }) {
  const [count, set] = useState(initial)
  return <PendingCount.Provider value={{ count, set }}>{children}</PendingCount.Provider>
}

/** The tab's label, from the shared count. */
export function ReviewTabLabel({ fallback }: { fallback: number }) {
  const t = useTranslations('clientLink')
  const shared = useContext(PendingCount)
  return <>{t('tabs.toReview', { count: shared?.count ?? fallback })}</>
}

/** Called by the review list with the count it shows. */
export function usePublishPendingCount(count: number) {
  const shared = useContext(PendingCount)
  const set = shared?.set
  useEffect(() => {
    set?.(count)
  }, [set, count])
}
