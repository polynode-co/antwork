import type { ScheduledPost } from '@/types/database'
import { composerTextOf } from './draft-text'

/**
 * Editing a fan-out campaign in the composer.
 *
 * A campaign is N independent post documents sharing a `campaignId`, each bound
 * to its own account (see the fan-out section in CLAUDE.md). The composer's
 * multi-select is the same shape in reverse, so loading one back is a matter of
 * collapsing N documents into one shared body plus per-account forks.
 *
 * The functions here are pure so the collapse and the save plan can be tested
 * without a composer: `compose/page.tsx` owns the state and the requests.
 */

/** The campaign a loaded post belongs to, and which document serves each account. */
export interface CampaignEdit {
  campaignId: string
  /** accountId -> the post document that already targets it. */
  postIdByAccount: Record<string, string>
}

export interface HydratedCampaign {
  /** Every account the campaign targets, for the composer's multi-select. */
  accountIds: string[]
  /** The shared body: what the tab strip shows before any fork is opened. */
  content: string
  /** accountId -> its own copy, only for accounts that differ from `content`. */
  forkedTexts: Record<string, string>
  edit: CampaignEdit
}

/**
 * Every editable post in the same campaign as `post`, `post` itself included.
 *
 * Published and failed siblings are excluded: the composer can only edit a
 * draft or a scheduled post, and pulling a published one into the multi-select
 * would offer to rewrite something already out in the world.
 */
export function campaignSiblings(
  post: ScheduledPost,
  all: readonly ScheduledPost[],
): ScheduledPost[] {
  if (!post.campaignId) return [post]

  const siblings = all.filter(
    (candidate) =>
      candidate.campaignId === post.campaignId &&
      candidate.workspaceId === post.workspaceId &&
      (candidate.status === 'draft' || candidate.status === 'scheduled'),
  )

  // The clicked post is the one the user pointed at, so it must be present even
  // if the caller's list is stale and does not have it yet.
  return siblings.some((candidate) => candidate.id === post.id)
    ? siblings
    : [post, ...siblings]
}

/**
 * Collapse a campaign's documents into the composer's shared-body-plus-forks shape.
 *
 * The shared body is the text the most accounts already carry. Picking the most
 * common one rather than the clicked post's keeps the fork count minimal: a
 * campaign where five accounts share a body and one was rewritten opens with one
 * forked tab, not five. Ties go to the clicked post, which is the one the user
 * was looking at when they pressed Edit.
 */
export function hydrateCampaign(
  clicked: ScheduledPost,
  siblings: readonly ScheduledPost[],
): HydratedCampaign {
  const targets = siblings.filter((post) => !!post.accountId)

  const counts = new Map<string, number>()
  for (const post of targets) {
    const text = composerTextOf(post)
    counts.set(text, (counts.get(text) ?? 0) + 1)
  }

  const clickedText = composerTextOf(clicked)
  let content = clickedText
  let best = counts.get(clickedText) ?? 0
  for (const [text, count] of counts) {
    if (count > best) {
      content = text
      best = count
    }
  }

  const accountIds: string[] = []
  const forkedTexts: Record<string, string> = {}
  const postIdByAccount: Record<string, string> = {}

  for (const post of targets) {
    const accountId = post.accountId as string
    // Two documents on one account should not happen, but if it ever does,
    // the first wins rather than the multi-select listing the account twice.
    if (postIdByAccount[accountId]) continue

    accountIds.push(accountId)
    postIdByAccount[accountId] = post.id

    const text = composerTextOf(post)
    if (text !== content) forkedTexts[accountId] = text
  }

  return {
    accountIds,
    content,
    forkedTexts,
    edit: { campaignId: clicked.campaignId ?? '', postIdByAccount },
  }
}

export interface CampaignSavePlan {
  /** Accounts the campaign already covers: update those documents in place. */
  update: { accountId: string; postId: string }[]
  /** Accounts added in this edit: create a document for each, same campaign. */
  create: string[]
  /** Accounts dropped in this edit: their document no longer has a target. */
  remove: { accountId: string; postId: string }[]
}

/**
 * What saving an edited campaign has to do, per target.
 *
 * The composer's multi-select is the whole truth about who the campaign targets
 * when the user presses save, so an account that left the selection has to take
 * its document with it. Recreating the set instead would mint new ids, orphan
 * the Cloud Tasks of the old ones, and drop every comment on them.
 */
export function planCampaignSave(
  edit: CampaignEdit,
  selectedAccountIds: readonly string[],
): CampaignSavePlan {
  const selected = new Set(selectedAccountIds)
  const plan: CampaignSavePlan = { update: [], create: [], remove: [] }

  for (const accountId of selectedAccountIds) {
    const postId = edit.postIdByAccount[accountId]
    if (postId) plan.update.push({ accountId, postId })
    else plan.create.push(accountId)
  }

  for (const [accountId, postId] of Object.entries(edit.postIdByAccount)) {
    if (!selected.has(accountId)) plan.remove.push({ accountId, postId })
  }

  return plan
}

/**
 * The drafts a send leaves behind: only those of accounts that went out.
 *
 * Publishing or scheduling from the composer creates fresh documents, so the
 * loaded drafts of the accounts that were sent are leftovers. A campaign
 * target the user left out of the send, or one the send rejected, is still
 * the only copy of that post: on 2026-11-02 publishing a campaign's LinkedIn
 * draft alone deleted its X draft too, and the X link answered "post not
 * found".
 */
export function draftsRetiredBySend(
  edit: CampaignEdit,
  sentAccountIds: readonly string[],
): string[] {
  const sent = new Set(sentAccountIds)
  return Array.from(new Set(
    Object.entries(edit.postIdByAccount)
      .filter(([accountId]) => sent.has(accountId))
      .map(([, postId]) => postId),
  ))
}
