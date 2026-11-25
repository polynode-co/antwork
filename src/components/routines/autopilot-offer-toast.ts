'use client'

import { toast } from 'sonner'
import { whenPostHogReady } from '@/lib/posthog-ready'

type Translate = (key: string) => string

interface OfferOptions {
  workspaceId: string
  postIds: string[]
  getToken: () => Promise<string>
  t: Translate
  navigate: (path: string) => void
}

/** Lets the "live" toast be read before the offer stacks under it. */
const OFFER_DELAY_MS = 1500

/**
 * Offer Autopilot right after the workspace's first published post (decided
 * 2026-11-10, #2640). The route decides "first" (`isFirstPublish`); the AI's
 * `publish_post` result carries the same offer.
 */
export async function offerAutopilotAfterFirstPublish({ workspaceId, postIds, getToken, t, navigate }: OfferOptions) {
  let offer = false
  try {
    const res = await fetch(
      `/api/workspace/${workspaceId}/autopilot-offer?postIds=${encodeURIComponent(postIds.join(','))}`,
      { headers: { Authorization: `Bearer ${await getToken()}` } }
    )
    offer = res.ok && (await res.json()).offer === true
  } catch (error) {
    // error-reporting: log-only — an optional offer; the post is already live.
    console.warn('Autopilot offer check failed:', error)
  }
  if (!offer) return

  setTimeout(() => {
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
  }, OFFER_DELAY_MS)
}
