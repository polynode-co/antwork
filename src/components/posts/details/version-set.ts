import type { ScheduledPost, SocialAccount } from '@/types/database'
import { getPlatformDisplayName } from '@/lib/platform-utils'
import { isGoingOut } from '@/components/posts/shared/quick-actions'
import { detailsStatus } from './post-view'

/**
 * Which versions a send from the post details page moves. One post with a
 * version per network is one thing to the user ("One post, a version per
 * network"), so Schedule on a draft schedules every draft version, Reschedule
 * moves every scheduled one and Move to draft takes every scheduled one back.
 * Versions in any other state (published, failed, waiting for approval) are
 * left alone. Before this, each of the three moved only the version on screen
 * and the others stayed as they were, silently (prd, 2026-11-20: two Slack
 * drafts, Schedule on one, the other still a draft).
 *
 * The version on screen comes first; an empty list when it is in none of
 * these states (the page shows none of the three then).
 */
export function versionsToSend(current: ScheduledPost, versions: readonly ScheduledPost[]): ScheduledPost[] {
  const status = detailsStatus(current)
  if (status !== 'draft' && status !== 'scheduled') return []
  const others = versions.filter((v) => v.id !== current.id && detailsStatus(v) === status)
  return [current, ...others]
}

/**
 * Which versions Publish now on the post details page sends: the one on screen,
 * then every other version still to go out, draft or scheduled, as Schedule
 * sends them (#3353). A version already published, failed, waiting for
 * approval, or publishing (scheduled and its time has come) is left alone.
 * Before this, Publish now sent only the version on screen and a post written
 * for several networks went out half published.
 */
export function versionsToPublish(
  current: ScheduledPost,
  versions: readonly ScheduledPost[],
  now: Date = new Date(),
): ScheduledPost[] {
  const sendable = (v: ScheduledPost) => {
    const status = detailsStatus(v)
    return status === 'draft' || (status === 'scheduled' && !isGoingOut(v, now))
  }
  const status = detailsStatus(current)
  if (status !== 'draft' && status !== 'scheduled') return []
  return [current, ...versions.filter((v) => v.id !== current.id && sendable(v))]
}

/**
 * The name of each version's tab:the network, and when a network repeats
 * (two Slack workspaces, two LinkedIn pages) the account's name too, as
 * "Slack · Polynode", so two tabs never read the same. An account the page
 * cannot name (disconnected, not loaded) keeps the network alone.
 */
export function versionLabels(
  versions: readonly ScheduledPost[],
  accounts: readonly SocialAccount[],
): Record<string, string> {
  const perPlatform = new Map<string, number>()
  for (const v of versions) perPlatform.set(v.platform || '', (perPlatform.get(v.platform || '') ?? 0) + 1)
  const byId = new Map(accounts.map((a) => [a.id, a]))
  const labels: Record<string, string> = {}
  for (const v of versions) {
    const network = getPlatformDisplayName(v.platform || '')
    const account = v.accountId ? byId.get(v.accountId) : undefined
    const name = account ? (account.accountName || account.accountHandle || '').trim() : ''
    labels[v.id] = (perPlatform.get(v.platform || '') ?? 0) > 1 && name ? `${network} · ${name}` : network
  }
  return labels
}

/**
 * A several-post answer (`PUT /api/posts/update` with `postIds`,
 * `POST /api/posts/disapprove`), counted: posts moved, posts held for
 * approval, posts refused and the first refusal's own sentence. A body with no
 * `results` (the whole call refused, or would not parse) counts as nothing done.
 */
export function readBatchAnswer(body: unknown): { done: number; held: number; failed: number; reason: string | null } {
  const results = (body && typeof body === 'object' ? (body as { results?: unknown }).results : undefined) as
    | Array<{ success?: unknown; error?: unknown; status?: unknown }>
    | undefined
  const rows = Array.isArray(results) ? results : []
  const ok = rows.filter((r) => r?.success === true)
  const refused = rows.filter((r) => r?.success !== true)
  const reason = refused.map((r) => r?.error).find((e): e is string => typeof e === 'string' && e.length > 0) ?? null
  return {
    done: ok.filter((r) => r.status !== 'pending_approval').length,
    held: ok.filter((r) => r.status === 'pending_approval').length,
    failed: refused.length,
    reason,
  }
}

/**
 * The same answer, version by version: which versions went, which were held
 * for approval, and each refused one with its own sentence, named by its tab
 * label (`versionLabels`), so a refusal on "Slack · test" is not read as one on
 * the other Slack. `ids` are the versions asked for: one the answer does not
 * mention counts as refused with no reason.
 */
export function readBatchByVersion(
  body: unknown,
  ids: readonly string[],
  labels: Readonly<Record<string, string>>,
): { sent: string[]; sentIds: string[]; held: string[]; refused: Array<{ label: string; reason: string | null }> } {
  const results = (body && typeof body === 'object' ? (body as { results?: unknown }).results : undefined) as
    | Array<{ postId?: unknown; success?: unknown; error?: unknown; status?: unknown }>
    | undefined
  const byId = new Map((Array.isArray(results) ? results : []).filter((r) => typeof r?.postId === 'string').map((r) => [r.postId as string, r]))
  const sent: string[] = []
  // The ids of `sent`, for following them to their outcome.
  const sentIds: string[] = []
  const held: string[] = []
  const refused: Array<{ label: string; reason: string | null }> = []
  for (const id of ids) {
    const row = byId.get(id)
    const label = labels[id] ?? id
    if (row?.success === true && row.status === 'pending_approval') held.push(label)
    else if (row?.success === true) {
      sent.push(label)
      sentIds.push(id)
    } else refused.push({ label, reason: typeof row?.error === 'string' && row.error ? row.error : null })
  }
  return { sent, sentIds, held, refused }
}
