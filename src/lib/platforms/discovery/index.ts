import { getAdminDb } from '@/lib/firebase-admin'
import { ownerHasDiscovery } from '@/lib/billing/analytics-access'
import { limitReply } from '@/lib/billing/limit-reply'
import { withWorkspaceOffer } from '@/lib/billing/refusal-offer'
import type { OfferFacts } from '@/lib/billing/offer-facts'
import { getPlatformDisplayName } from '@/lib/platform-utils'
import { tokenCanPublish } from '@/lib/socials/account-attention'
import { workspaceSocialAccountsForAgent } from '@/lib/workspaces/agent-workspace-reads'
import { log } from '@/lib/log'
import { usesInstagramGraph } from '@/lib/platforms/instagram/graph-host'
import { INSTAGRAM_CREATOR_READS_NEEDS } from './instagram-reconnect'
import { instagramCreatorReadsReauthUrl } from './instagram-reconnect-link'
import type { SocialAccount } from '@/types/database'
import { rankDiscovered } from './rank'
import { discoveryPreview, type DiscoveryPreview } from './preview'
import {
  X_DISCOVERY_WEEKLY_READS,
  discoveryCacheKey,
  readDiscoveryCache,
  takeXDiscoveryRead,
  writeDiscoveryCache,
} from './store'
import {
  discoveryErrorKind,
  isDiscoveryPlatform,
  type DiscoveredPost,
  type DiscoveryFetchInput,
  type DiscoveryPlatform,
  type DiscoverySource,
  type RawDiscoveredPost,
  type ScoreBasis,
} from './types'
import { discoverX } from './x'
import { discoverYouTube } from './youtube'
import { discoverBluesky } from './bluesky'
import { discoverMastodon } from './mastodon'
import { discoverInstagram } from './instagram'

/**
 * Viral-post discovery, one engine for MCP `fetch_platform_posts` with
 * `source: search | account` (the internal `platform-discovery` route) and
 * `POST /api/v1/accounts/{id}/platform-posts:fetch` with `source`.
 *
 * Other people's public posts on a network, by search (keywords or
 * `#hashtag`) or by creator (a handle), ranked by how far each beat its
 * baseline (`rank.ts`) and described by the traits the AI compares (length,
 * first line, hashtags, link, question). Antwork reads and ranks; the user's
 * AI finds the pattern and writes its own variations through `create_post`.
 *
 * The order of checks: arguments, the network (X, YouTube, Bluesky and
 * Mastodon have a read path, Instagram for a creator only; every other one,
 * and an Instagram search, answers `unsupported` with the way around it and
 * spends nothing), the account whose token
 * makes the read (on Instagram a Facebook or Unified Login one, since
 * Business Discovery is not on graph.instagram.com), the plan (Free gets a
 * preview without the posts, from the cache or a read X does not bill), the
 * 24-hour cache, the
 * weekly X budget, then the network.
 */

export const DISCOVERY_LIMIT_DEFAULT = 10
export const DISCOVERY_LIMIT_MAX = 25
export const DISCOVERY_SINCE_MAX_DAYS = 30
/** A search looks at the last week; a creator's own history needs longer to have a baseline. */
export const DISCOVERY_SINCE_DEFAULT: Readonly<Record<DiscoverySource, number>> = { search: 7, account: 30 }
const MAX_TERM = 200
/** X recent search only reaches back this far. */
const X_SEARCH_DAYS = 7

/**
 * How many posts to ask each network for before ranking. X bills each one,
 * so it asks for what was requested (its own floor: 10 on search, 5 on a
 * timeline); the others are free reads, so a wider pool ranks better.
 */
function poolFor(platform: DiscoveryPlatform, source: DiscoverySource, limit: number): number {
  if (platform === 'x') return Math.max(source === 'search' ? 10 : 5, limit)
  if (platform === 'youtube') return 25
  if (platform === 'bluesky') return 50
  return 40
}

const FETCHERS: Record<DiscoveryPlatform, (account: SocialAccount, input: DiscoveryFetchInput) => Promise<RawDiscoveredPost[]>> = {
  x: discoverX,
  youtube: discoverYouTube,
  bluesky: discoverBluesky,
  mastodon: discoverMastodon,
  instagram: discoverInstagram,
}

export interface DiscoveryRequest {
  workspaceId: string
  platform: string
  source: DiscoverySource
  query?: string
  handle?: string
  /** Whose token makes the read. Absent: the workspace's first healthy account on the platform. */
  accountId?: string
  /** The person asking (MCP), for the signed reconnect link in `instagram_reconnect_for_discovery`. */
  actorId?: string
  sinceDays?: number
  limit?: number
}

export interface DiscoveryResult {
  platform: string
  source: DiscoverySource
  query?: string
  handle?: string
  sinceDays: number
  accountId: string | null
  cached: boolean
  scoreBasis: ScoreBasis | null
  posts: DiscoveredPost[]
  postCount: number
  unsupported?: true
  unsupportedReason?: string
  /** Something the read could not honour as asked (X search's 7-day window). */
  note?: string
}

export type DiscoveryRefusalCode =
  | 'invalid_arguments'
  | 'discovery_requires_upgrade'
  | 'no_connected_account'
  | 'instagram_reconnect_for_discovery'
  | 'creator_not_found'
  | 'discovery_x_weekly_limit'
  | 'reconnect_required'
  | 'platform_rate_limited'
  | 'platform_rejected'
  | 'platform_unavailable'

export type DiscoveryOutcome =
  | { ok: true; result: DiscoveryResult }
  | {
      ok: false
      code: DiscoveryRefusalCode
      status: number
      message: string
      userMessage?: string
      upgradeUrl?: string
      /** `discovery_requires_upgrade`: what the read found (count, top topics, formats), without the posts. */
      preview?: DiscoveryPreview
      /** A plan refusal: the yearly offer the owner can take now (`refusal-offer.ts`). */
      offer?: OfferFacts
      resetsAt?: string
      /** `instagram_reconnect_for_discovery`: the opt-in reconnect onto Unified Login, signed for the actor. */
      reauthUrl?: string
      /** What the AI does instead of retrying the same read. */
      nextStep?: string
      accountId?: string
    }

const refuse = (code: DiscoveryRefusalCode, status: number, message: string, extra: Record<string, string> | { offer?: OfferFacts; userMessage?: string; upgradeUrl?: string } = {}): DiscoveryOutcome => ({
  ok: false,
  code,
  status,
  message,
  ...extra,
})

/** Why a network cannot be searched, for the AI to relay with the way around it. */
export function discoveryUnsupportedReason(platform: string, source: DiscoverySource = 'search'): string {
  if (platform === 'instagram' && source === 'search') {
    return (
      "Instagram doesn't let apps search hashtags without a separate Meta review, so Antwork cannot search it. " +
      'Read a creator instead: source "account" with their handle (a public Business or Creator account). ' +
      "Or the user can paste a post's text, link or a screenshot into the chat, and the assistant can study it from there."
    )
  }
  const name = getPlatformDisplayName(platform)
  const pending = platform === 'threads'
  return (
    `${name} gives apps like Antwork no way to read other people's posts${pending ? ' yet (Meta reviews that access separately)' : ''}. ` +
    "The user can paste a post's text, link or a screenshot into the chat, and the assistant can study it from there."
  )
}

/**
 * Every Instagram account here is on Instagram Login, where Business
 * Discovery does not exist. A plain reconnect keeps an account on its flow
 * (`instagram-login-variant.ts`), so the link opts into Unified Login
 * (`loginVia=unified`); its callback lands on the same doc, posts and
 * schedule kept. Signed for the actor on MCP; the REST API, which has no
 * actor to sign for, names the Connections menu item instead.
 */
async function instagramReconnectRefusal(workspaceId: string, accountId: string, actorId: string | undefined): Promise<DiscoveryOutcome> {
  const url = actorId ? await instagramCreatorReadsReauthUrl(workspaceId, accountId, actorId) : null
  const lead = `Reading other Instagram creators needs ${INSTAGRAM_CREATOR_READS_NEEDS}.`
  return refuse(
    'instagram_reconnect_for_discovery',
    409,
    url
      ? `${lead} Reconnect this account with it (your posts and schedule stay): ${url}`
      : `${lead} Reconnect this account with it in Antwork (Connections, the account's menu, "Reconnect with Facebook login"; your posts and schedule stay).`,
    { accountId, ...(url ? { reauthUrl: url } : {}) },
  )
}

export async function discoverPlatformPosts(req: DiscoveryRequest): Promise<DiscoveryOutcome> {
  const { workspaceId, platform, source } = req
  const term = ((source === 'search' ? req.query : req.handle) ?? '').trim()
  if (!term) {
    return refuse('invalid_arguments', 400, source === 'search' ? '`query` is required with source "search".' : '`handle` is required with source "account".')
  }
  if (term.length > MAX_TERM) return refuse('invalid_arguments', 400, `\`${source === 'search' ? 'query' : 'handle'}\` is at most ${MAX_TERM} characters.`)
  const limit = Math.min(Math.max(1, Math.floor(req.limit ?? DISCOVERY_LIMIT_DEFAULT)), DISCOVERY_LIMIT_MAX)
  let sinceDays = Math.min(Math.max(1, Math.floor(req.sinceDays ?? DISCOVERY_SINCE_DEFAULT[source])), DISCOVERY_SINCE_MAX_DAYS)

  const query = source === 'search' ? term : undefined
  const handle = source === 'account' ? term.replace(/^@/, '') : undefined
  const base: Pick<DiscoveryResult, 'platform' | 'source' | 'query' | 'handle'> = {
    platform,
    source,
    ...(query !== undefined ? { query } : { handle }),
  }

  if (!isDiscoveryPlatform(platform) || (platform === 'instagram' && source === 'search')) {
    return {
      ok: true,
      result: {
        ...base,
        sinceDays,
        accountId: null,
        cached: false,
        scoreBasis: null,
        posts: [],
        postCount: 0,
        unsupported: true,
        unsupportedReason: discoveryUnsupportedReason(platform, source),
      },
    }
  }

  const db = getAdminDb()
  const ownerId = (await db.collection('workspaces').doc(workspaceId).get()).data()?.ownerId as string | undefined
  const paid = await ownerHasDiscovery(ownerId)
  /**
   * Free goes without the posts, but not without the answer (#2944): the
   * refusal carries `preview` (how many posts, their top topics and formats)
   * when one is at hand at no cost: the day's cache, or a read on a network
   * that does not bill Antwork for it. X bills every post it returns, so a
   * Free X search is answered from the cache or without a preview.
   */
  const freeRefusal = async (preview?: DiscoveryPreview): Promise<DiscoveryOutcome> => {
    const reply = limitReply('discovery', { workspaceId })
    const lead = preview
      ? preview.postCount
        ? `The read found ${preview.postCount} posts; \`preview\` has their top topics and formats, not the posts. Tell the user what is trending from it, then offer the upgrade. `
        : 'The read found no posts for this. '
      : ''
    const outcome = refuse(
      'discovery_requires_upgrade',
      402,
      `${lead}${reply.instruction} Reading other people's posts is part of every paid plan; this workspace's owner is on Free. The account's own posts (source "own") keep working.`,
      await withWorkspaceOffer({ userMessage: reply.userMessage, upgradeUrl: reply.upgradeUrl }, workspaceId),
    )
    return preview && !outcome.ok ? { ...outcome, preview } : outcome
  }

  const onPlatform = (await workspaceSocialAccountsForAgent(workspaceId)).filter((a) => a.platform === platform)
  const accounts = onPlatform.filter((a) => tokenCanPublish(a.tokenHealthStatus as string | undefined))
  const candidates = req.accountId ? accounts.filter((a) => a.id === req.accountId) : accounts
  if (!candidates.length) {
    if (!paid) return freeRefusal()
    const name = getPlatformDisplayName(platform)
    /**
     * An account that is connected but whose sign-in the network refused is
     * not absent: it needs a reconnect, and the answer says so (#3683). Only
     * the wording differs; the read is refused all the same.
     */
    const stale = req.accountId ? onPlatform.filter((a) => a.id === req.accountId) : onPlatform
    if (stale.length) {
      return refuse(
        'no_connected_account',
        404,
        `Not read: ${req.accountId ? `this ${name} account (${req.accountId})` : `the connected ${name} account`} needs reconnecting in Antwork; ${name} no longer accepts its sign-in, which makes the read. get_connection_urls returns the link to reconnect it.`,
        {
          accountId: String(stale[0].id),
          nextStep: `Call get_connection_urls and give the user the ${name} link to reconnect the account, then search again once they are done. The same search returns this same answer until then.`,
        },
      )
    }
    return refuse(
      'no_connected_account',
      404,
      req.accountId
        ? `No healthy ${name} account with id ${req.accountId} in this workspace.`
        : `Reading ${name} needs a connected ${name} account in this workspace: its sign-in makes the read. get_connection_urls returns the link to connect one.`,
    )
  }
  const loadAccount = async (id: string) => {
    const snap = await db.collection('social_accounts').doc(id).get()
    return { id: snap.id, ...snap.data() } as SocialAccount
  }
  let account: SocialAccount
  if (platform === 'instagram') {
    // Business Discovery exists on graph.facebook.com only, so the reader is a
    // Unified Login or Facebook Login account; an Instagram Login one
    // (graph.instagram.com) is answered with the move that fixes it.
    const loaded = await Promise.all(candidates.map((a) => loadAccount(String(a.id))))
    const reader = loaded.find((a) => !usesInstagramGraph(a))
    if (!reader) return paid ? instagramReconnectRefusal(workspaceId, String(loaded[0].id), req.actorId) : freeRefusal()
    account = reader
  } else {
    account = await loadAccount(String(candidates[0].id))
  }
  const accountId = String(account.id)

  let note: string | undefined
  if (platform === 'x' && source === 'search' && sinceDays > X_SEARCH_DAYS) {
    note = `X search reaches back ${X_SEARCH_DAYS} days, so these posts are from the last ${X_SEARCH_DAYS}.`
    sinceDays = X_SEARCH_DAYS
  }

  const key = discoveryCacheKey({
    platform,
    source,
    term: query ?? handle ?? term,
    sinceDays,
    scope: platform === 'mastodon' ? String(account.instanceUrl ?? '') : undefined,
  })
  const answer = (posts: DiscoveredPost[], scoreBasis: ScoreBasis, cached: boolean): DiscoveryOutcome => ({
    ok: true,
    result: { ...base, sinceDays, accountId, cached, scoreBasis, posts, postCount: posts.length, ...(note ? { note } : {}) },
  })

  if (!paid) {
    const cached = await readDiscoveryCache(key, 0)
    if (cached) return freeRefusal(discoveryPreview(cached.posts, term))
    if (platform === 'x') return freeRefusal()
    try {
      const pool = poolFor(platform, source, limit)
      const fetched = await FETCHERS[platform](account, { source, query, handle, since: new Date(Date.now() - sinceDays * 86_400_000), pool })
      const ranked = rankDiscovered(platform, fetched, source)
      await writeDiscoveryCache(key, { posts: ranked.posts, scoreBasis: ranked.scoreBasis, requested: pool, platform, source })
      return freeRefusal(discoveryPreview(ranked.posts, term))
    } catch (error) {
      // error-reporting: log-only — the preview is best effort; the plan refusal is the answer either way.
      log.warn('[discovery] free preview read failed', { platform, source, kind: discoveryErrorKind(error) ?? 'unknown' })
      return freeRefusal()
    }
  }

  const hit = await readDiscoveryCache(key, limit)
  if (hit) return answer(hit.posts, hit.scoreBasis, true)

  if (platform === 'x' && ownerId) {
    const budget = await takeXDiscoveryRead(ownerId)
    if (!budget.ok) {
      return refuse(
        'discovery_x_weekly_limit',
        429,
        `This workspace's owner has used this week's ${X_DISCOVERY_WEEKLY_READS} X searches (X bills Antwork for every post it returns). ` +
          'Searches already made this week are kept for a day and still answer; new ones open again on Monday (UTC). ' +
          'Bluesky, Mastodon and YouTube have no weekly limit.',
        { resetsAt: budget.resetsAt },
      )
    }
  }

  const pool = poolFor(platform, source, limit)
  const since = new Date(Date.now() - sinceDays * 86_400_000)
  let raw: RawDiscoveredPost[]
  try {
    raw = await FETCHERS[platform](account, { source, query, handle, since, pool })
  } catch (error) {
    // error-reporting: log-only — a network refusing or failing the read is answered with its code; anything else rethrows to the route.
    const kind = discoveryErrorKind(error) ?? (error instanceof Error && /reconnect/i.test(error.message) ? 'auth' : null)
    if (!kind) throw error
    log.warn('[discovery] network refused the read', { platform, source, kind })
    const name = getPlatformDisplayName(platform)
    if (kind === 'auth') return refuse('reconnect_required', 409, `${name} no longer accepts this account's sign-in. Reconnect it in Antwork, then search again.`)
    if (kind === 'not_found') {
      return refuse(
        'creator_not_found',
        404,
        platform === 'instagram'
          ? `Instagram has no public Business or Creator account @${handle ?? term}. Instagram lets apps read only those (a personal or age-restricted account cannot be read); check the handle with the user.`
          : `${name} has no account @${handle ?? term}. Check the handle with the user.`,
        {
          nextStep:
            platform === 'instagram'
              ? 'Ask the user for the exact handle of a public Business or Creator account. Instagram has no keyword search here, and the same handle returns this same answer.'
              : 'Ask the user for the exact handle. The same handle returns this same answer.',
        },
      )
    }
    if (kind === 'rate_limited') return refuse('platform_rate_limited', 429, `${name} is limiting reads for now. Try again later.`)
    if (kind === 'rejected') return refuse('platform_rejected', 422, `${name} refused this search. A simpler query (fewer words or operators) usually works.`)
    return refuse('platform_unavailable', 503, `${name} could not answer the read right now. Try again later.`)
  }

  if (platform === 'x') {
    // What X bills for this read, beside the spend estimate (`x/spend-estimate.ts`).
    log.info('x discovery read', { event: 'x_discovery_read', source, posts: raw.length, estimatedUsd: Math.round(raw.length * 0.005 * 1000) / 1000 })
  }

  const ranked = rankDiscovered(platform, raw, source)
  await writeDiscoveryCache(key, { posts: ranked.posts, scoreBasis: ranked.scoreBasis, requested: pool, platform, source })
  return answer(ranked.posts.slice(0, limit), ranked.scoreBasis, false)
}
