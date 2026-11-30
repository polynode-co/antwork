/**
 * The second-network offer's shape and event properties, safe for the browser.
 * The decision itself is server-only: `second-network-offer.ts`.
 */
export const SECOND_NETWORK_FLAG_KEY = 'second-network-offer';

export type SecondNetworkOffer =
  | { kind: 'connect'; publishedPlatform: string | null; variant: string }
  | {
      kind: 'draft';
      publishedPlatform: string | null;
      variant: string;
      accountId: string;
      platform: string;
      accountName: string;
      /** A published post to start the draft from: the composer's Reuse. */
      sourcePostId: string;
    };

/** On for `true` (a boolean rollout) or `test` (an experiment's variant). */
export function flagIsOn(value: string | boolean | null): boolean {
  return value === true || value === 'test';
}

/**
 * What `second_network_offer_shown` and `second_network_offer_accepted` carry
 * on every surface (the agent's copy: `second_network_event_props` in
 * agent-service/app/mcp/server.py). `platform` is the network offered: the
 * account's for a draft, the one picked for a connect (null until picked).
 */
export function secondNetworkEventProps(
  offer: SecondNetworkOffer,
  platform: string | null = offer.kind === 'draft' ? offer.platform : null
): Record<string, unknown> {
  return {
    offer: offer.kind,
    platform,
    published_platform: offer.publishedPlatform,
    variant: offer.variant,
    [`$feature/${SECOND_NETWORK_FLAG_KEY}`]: offer.variant,
  };
}
