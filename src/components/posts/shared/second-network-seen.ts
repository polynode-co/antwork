'use client'

import type { SecondNetworkOffer } from '@/lib/posts/second-network-offer-shared'
import { secondNetworkEventProps } from '@/lib/posts/second-network-offer-shared'
import { whenPostHogReady } from '@/lib/posthog-ready'

/**
 * The web side of the second-network offer's "shown once" (#3626), per
 * workspace in this browser: `shown` so `second_network_offer_shown` counts a
 * person once however often the post page opens, `closed` once they dismissed
 * or took it, so neither the composer nor the post page offers it again.
 */
const key = (workspaceId: string, what: 'shown' | 'closed') => `antwork:second-network-offer:${what}:${workspaceId}`

function storage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage
  } catch {
    // error-reporting: log-only — storage blocked (private mode); the offer just shows again
    return null
  }
}

export function secondNetworkOfferClosed(workspaceId: string): boolean {
  return storage()?.getItem(key(workspaceId, 'closed')) != null
}

export function closeSecondNetworkOffer(workspaceId: string): void {
  try {
    storage()?.setItem(key(workspaceId, 'closed'), new Date().toISOString())
  } catch {
    // error-reporting: log-only — storage full or blocked; the offer may show again
  }
}

/** `second_network_offer_shown`, the first time this browser shows it for the workspace. */
export function captureSecondNetworkShown(workspaceId: string, offer: SecondNetworkOffer, placement: 'compose' | 'post_page'): void {
  const store = storage()
  if (store?.getItem(key(workspaceId, 'shown')) != null) return
  try {
    store?.setItem(key(workspaceId, 'shown'), new Date().toISOString())
  } catch {
    // error-reporting: log-only — storage full or blocked; the event may count twice
  }
  whenPostHogReady((posthog) =>
    posthog.capture('second_network_offer_shown', { ...secondNetworkEventProps(offer), surface: 'web', placement })
  )
}

/** `second_network_offer_accepted`, and the offer closes. `platform`: the network picked, for a connect. */
export function acceptSecondNetworkOffer(
  workspaceId: string,
  offer: SecondNetworkOffer,
  placement: 'compose' | 'post_page',
  platform?: string | null
): void {
  closeSecondNetworkOffer(workspaceId)
  whenPostHogReady((posthog) =>
    posthog.capture('second_network_offer_accepted', {
      ...secondNetworkEventProps(offer, platform),
      surface: 'web',
      placement,
    })
  )
}

/** Where taking the offer goes: Reuse of the post for that account, or the account picker. */
export function secondNetworkHref(workspaceId: string, offer: SecondNetworkOffer): string {
  if (offer.kind === 'draft') {
    // `reuse=<accountId>`: the composer's Reuse, for that account (`postIdInUrl`).
    const params = new URLSearchParams({ postId: offer.sourcePostId, reuse: offer.accountId })
    return `/workspace/${workspaceId}/compose?${params.toString()}`
  }
  return `/workspace/${workspaceId}/connections?addAccount=1`
}
