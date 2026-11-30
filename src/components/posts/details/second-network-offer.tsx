'use client'

import * as React from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { X } from 'lucide-react'
import type { User } from 'firebase/auth'
import type { ScheduledPost } from '@/types/database'
import { flatButtonClass } from '@/components/ui/flat-button'
import { getPlatformDisplayName } from '@/lib/platform-utils'
import { whenPostHogReady } from '@/lib/posthog-ready'
import type { SecondNetworkOffer as Offer } from '@/lib/posts/second-network-offer-shared'
import {
  acceptSecondNetworkOffer,
  captureSecondNetworkShown,
  closeSecondNetworkOffer,
  secondNetworkHref,
  secondNetworkOfferClosed,
} from '@/components/posts/shared/second-network-seen'

/**
 * On a published post's page, after the workspace's first published post: put
 * the same post on a second network (#3626, flagged), then Autopilot when it
 * also applies, in that order. `first-publish-offers` decides both, for the
 * published versions on this page. Dismissed or taken, it does not come back.
 */
export function SecondNetworkOffer({
  workspaceId,
  current,
  versions,
  user,
}: {
  workspaceId: string
  current: ScheduledPost
  versions: ScheduledPost[]
  user: User | null
}) {
  const t = useTranslations('posts.details.secondNetwork')
  const router = useRouter()
  const [offers, setOffers] = React.useState<{ second: Offer; autopilot: boolean } | null>(null)

  const ids = React.useMemo(() => {
    const published = [current, ...versions.filter((v) => v.id !== current.id)].filter((v) => v.status === 'published')
    return published.map((v) => v.id).slice(0, 10)
  }, [current, versions])
  const idsKey = ids.join(',')

  React.useEffect(() => {
    if (!user || !idsKey || secondNetworkOfferClosed(workspaceId)) return
    let cancelled = false
    ;(async () => {
      try {
        const res = await fetch(
          `/api/workspace/${workspaceId}/first-publish-offers?postIds=${encodeURIComponent(idsKey)}`,
          { headers: { Authorization: `Bearer ${await user.getIdToken()}` } }
        )
        if (!res.ok || cancelled) return
        const body = (await res.json()) as { autopilot?: unknown; secondNetwork?: Offer | null }
        if (cancelled || !body.secondNetwork) return
        setOffers({ second: body.secondNetwork, autopilot: body.autopilot === true })
      } catch (error) {
        // error-reporting: log-only — an optional offer on a post already live
        console.warn('Second-network offer check failed:', error)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [user, workspaceId, idsKey])

  React.useEffect(() => {
    if (!offers) return
    captureSecondNetworkShown(workspaceId, offers.second, 'post_page')
    if (offers.autopilot) {
      whenPostHogReady((posthog) => posthog.capture('autopilot_offer_shown', { surface: 'web', moment: 'post_page' }))
    }
  }, [offers, workspaceId])

  if (!offers) return null
  const { second, autopilot } = offers
  const draft = second.kind === 'draft'
  const platform = draft ? getPlatformDisplayName(second.platform) : ''
  const values = draft ? { platform, account: second.accountName || platform } : undefined

  const dismiss = () => {
    closeSecondNetworkOffer(workspaceId)
    setOffers(null)
  }
  const accept = () => {
    acceptSecondNetworkOffer(workspaceId, second, 'post_page')
    router.push(secondNetworkHref(workspaceId, second))
  }

  return (
    <section className="flex flex-col gap-3" aria-labelledby="second-network-offer-title">
      <div className="relative flex flex-col gap-3 px-4 py-3.5 bg-white border border-rule rounded-[6px]">
        <button
          type="button"
          onClick={dismiss}
          aria-label={t('dismiss')}
          className="absolute top-2.5 right-2.5 inline-flex h-6 w-6 items-center justify-center rounded-[4px] text-ink-muted hover:bg-band hover:text-ink"
        >
          <X className="h-3.5 w-3.5" aria-hidden />
        </button>
        <div className="flex flex-col gap-1 pr-6">
          <h2 id="second-network-offer-title" className="font-sans text-[15px] font-semibold text-ink">
            {t(draft ? 'draftTitle' : 'connectTitle', values)}
          </h2>
          <p className="font-sans text-[13px] leading-[1.5] text-ink-soft">
            {t(draft ? 'draftBody' : 'connectBody', values)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={accept} className={flatButtonClass('primary')}>
            {t(draft ? 'draftAction' : 'connectAction', values)}
          </button>
          {autopilot && (
            <button
              type="button"
              onClick={() => {
                whenPostHogReady((posthog) =>
                  posthog.capture('autopilot_offer_clicked', { surface: 'web', moment: 'post_page' })
                )
                router.push(`/workspace/${workspaceId}/routines`)
              }}
              className={flatButtonClass()}
            >
              {t('autopilotAction')}
            </button>
          )}
        </div>
      </div>
    </section>
  )
}
