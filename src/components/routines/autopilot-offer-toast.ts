'use client'

import { toast } from 'sonner'
import { whenPostHogReady } from '@/lib/posthog-ready'
import type { SecondNetworkOffer } from '@/lib/posts/second-network-offer-shared'
import {
  acceptSecondNetworkOffer,
  captureSecondNetworkShown,
  closeSecondNetworkOffer,
  secondNetworkHref,
  secondNetworkOfferClosed,
} from '@/components/posts/shared/second-network-seen'

type Translate = (key: string, values?: Record<string, string>) => string

interface OfferOptions {
  workspaceId: string
  postIds: string[]
  getToken: () => Promise<string>
  /** `compose.toasts.autopilotOffer` */
  t: Translate
  /** `compose.toasts.secondNetworkOffer` */
  tSecond: Translate
  navigate: (path: string) => void
  platformName: (platform: string) => string
}

/** Lets the "live" toast be read before the offer stacks under it. */
const OFFER_DELAY_MS = 1500
/** The second offer after the first, so they arrive in order. */
const NEXT_OFFER_DELAY_MS = 600

/**
 * The offers after the workspace's first published post, in order: a second
 * network (#3626, flagged), then Autopilot (decided 2026-11-10, #2640). The
 * route decides both (`first-publish-offers`); the AI's `publish_post` result
 * carries the same two, in the same order.
 */
export async function offerAutopilotAfterFirstPublish({
  workspaceId,
  postIds,
  getToken,
  t,
  tSecond,
  navigate,
  platformName,
}: OfferOptions) {
  let autopilot = false
  let second: SecondNetworkOffer | null = null
  try {
    const res = await fetch(
      `/api/workspace/${workspaceId}/first-publish-offers?postIds=${encodeURIComponent(postIds.join(','))}`,
      { headers: { Authorization: `Bearer ${await getToken()}` } }
    )
    if (res.ok) {
      const body = (await res.json()) as { autopilot?: unknown; secondNetwork?: SecondNetworkOffer | null }
      autopilot = body.autopilot === true
      second = body.secondNetwork ?? null
    }
  } catch (error) {
    // error-reporting: log-only — optional offers; the post is already live.
    console.warn('First-publish offer check failed:', error)
  }
  if (second && secondNetworkOfferClosed(workspaceId)) second = null
  if (!autopilot && !second) return

  setTimeout(() => {
    if (second) showSecondNetworkToast(second, { workspaceId, tSecond, navigate, platformName })
    if (autopilot) setTimeout(() => showAutopilotToast(workspaceId, t, navigate), second ? NEXT_OFFER_DELAY_MS : 0)
  }, OFFER_DELAY_MS)
}

function showSecondNetworkToast(
  offer: SecondNetworkOffer,
  { workspaceId, tSecond, navigate, platformName }: Pick<OfferOptions, 'workspaceId' | 'tSecond' | 'navigate' | 'platformName'>
) {
  captureSecondNetworkShown(workspaceId, offer, 'compose')
  const draft = offer.kind === 'draft'
  const values: Record<string, string> = draft
    ? { platform: platformName(offer.platform), account: offer.accountName || platformName(offer.platform) }
    : {}
  toast(tSecond(draft ? 'draftTitle' : 'connectTitle', values), {
    id: `second-network-offer-${workspaceId}`,
    description: tSecond(draft ? 'draftDescription' : 'connectDescription', values),
    duration: 20000,
    onDismiss: () => closeSecondNetworkOffer(workspaceId),
    action: {
      label: tSecond(draft ? 'draftAction' : 'connectAction', values),
      onClick: () => {
        acceptSecondNetworkOffer(workspaceId, offer, 'compose')
        navigate(secondNetworkHref(workspaceId, offer))
      },
    },
  })
}

function showAutopilotToast(workspaceId: string, t: Translate, navigate: (path: string) => void) {
  whenPostHogReady((posthog) => posthog.capture('autopilot_offer_shown', { surface: 'web', moment: 'first_publish' }))
  toast(t('title'), {
    id: `autopilot-offer-${workspaceId}`,
    description: t('description'),
    duration: 20000,
    action: {
      label: t('action'),
      onClick: () => {
        whenPostHogReady((posthog) =>
          posthog.capture('autopilot_offer_clicked', { surface: 'web', moment: 'first_publish' })
        )
        navigate(`/workspace/${workspaceId}/routines`)
      },
    },
  })
}
