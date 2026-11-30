import type { Firestore } from 'firebase-admin/firestore';
import { getPostHogServerClient } from '@/lib/posthog-server-client';
import { onlyPublished } from '@/lib/routines/autopilot-offer';
import { SECOND_NETWORK_FLAG_KEY, flagIsOn, type SecondNetworkOffer } from '@/lib/posts/second-network-offer-shared';

/**
 * After a workspace's first published post, offer the same post on a second
 * network (#3626). A bet behind a PostHog flag, so the effect is measured.
 *
 * The one decision for every surface: the web's
 * `GET /api/workspace/[id]/first-publish-offers` (composer toast, post page)
 * and the agent's `POST /api/internal/workspace/[id]/second-network-offer`
 * (MCP `publish_post`). Two offers:
 *
 * - `draft`: the workspace already has an account on a network this post did
 *   not go to, so the offer is a draft of it for that account;
 * - `connect`: every account is on the network it went to, so the offer is
 *   to connect a second one.
 *
 * None when the posts are not the workspace's first published ones, or they
 * already went to every connected network. Flag read last, for an eligible
 * person only, so its `$feature_flag_called` exposures are the experiment.
 */
const FLAG_TIMEOUT_MS = 1500;

/** The flag's value for this person, or null when it could not be read. */
export type FlagReader = (distinctId: string) => Promise<string | boolean | null>;

export const readSecondNetworkFlag: FlagReader = async (distinctId) => {
  const client = getPostHogServerClient();
  if (!client) return null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), FLAG_TIMEOUT_MS);
  });
  try {
    const evaluation = client
      .evaluateFlags(distinctId, { flagKeys: [SECOND_NETWORK_FLAG_KEY] })
      .then((flags) => flags.getFlag(SECOND_NETWORK_FLAG_KEY) ?? null);
    return await Promise.race([evaluation, timeout]);
  } catch (error) {
    // error-reporting: log-only — an optional offer; without the flag, today's behaviour
    console.warn('[second network offer] flag evaluation failed:', error instanceof Error ? error.message : error);
    return null;
  } finally {
    clearTimeout(timer);
  }
};

type AccountDoc = { platform?: unknown; accountName?: unknown; accountHandle?: unknown; connectedAt?: unknown };

const millis = (value: unknown): number => {
  if (value && typeof (value as { toMillis?: unknown }).toMillis === 'function') {
    return (value as { toMillis: () => number }).toMillis();
  }
  const ms = typeof value === 'string' ? Date.parse(value) : NaN;
  return Number.isFinite(ms) ? ms : Number.MAX_SAFE_INTEGER;
};

/**
 * What to offer, for whom the flag is read (`distinctId`, the Firebase uid).
 * `variant` is the flag's value as a string, for the events, whenever the
 * person was eligible and the flag answered; `offer` only when it is on.
 *
 * Reads: the published posts (limited to one more than `publishedIds`), then
 * the workspace's active accounts. A later publish stops at the first.
 */
export async function secondNetworkOffer(
  db: Firestore,
  workspaceId: string,
  publishedIds: string[],
  distinctId: string,
  readFlag: FlagReader = readSecondNetworkFlag
): Promise<{ offer: SecondNetworkOffer | null; variant: string | null }> {
  const none = { offer: null, variant: null };
  const published = await onlyPublished(db, workspaceId, publishedIds);
  if (!published) return none;
  const publishedPlatforms = new Set(published.map((p) => p.platform).filter((p): p is string => !!p));

  const accounts = await db
    .collection('social_accounts')
    .where('workspaceId', '==', workspaceId)
    .where('isActive', '==', true)
    .get();
  const active = accounts.docs
    .map((d) => ({ id: d.id, ...(d.data() as AccountDoc) }))
    .filter((a): a is { id: string; platform: string } & AccountDoc => typeof a.platform === 'string' && !!a.platform);
  if (active.length === 0) return none;

  const elsewhere = active
    .filter((a) => !publishedPlatforms.has(a.platform))
    .sort((a, b) => millis(a.connectedAt) - millis(b.connectedAt));
  const networks = new Set(active.map((a) => a.platform));
  // Every connected network already has this post: nothing to offer.
  if (elsewhere.length === 0 && networks.size > 1) return none;

  const value = await readFlag(distinctId);
  if (value === null) return none;
  const variant = String(value);
  if (!flagIsOn(value)) return { offer: null, variant };

  const publishedPlatform = published.find((p) => p.platform)?.platform ?? null;
  const target = elsewhere[0];
  if (!target) return { offer: { kind: 'connect', publishedPlatform, variant }, variant };
  const name = [target.accountName, target.accountHandle].find((v): v is string => typeof v === 'string' && !!v.trim());
  return {
    offer: {
      kind: 'draft',
      publishedPlatform,
      variant,
      accountId: target.id,
      platform: target.platform,
      accountName: name?.trim() ?? '',
      sourcePostId: published[0]?.id ?? publishedIds[0],
    },
    variant,
  };
}
