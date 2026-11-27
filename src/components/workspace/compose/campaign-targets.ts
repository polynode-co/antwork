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
 * What a Duplicate copies: every version of `post`, sent, failed or not, as
 * long as no other version holds its account (the clicked post wins its own).
 */
export function cloneSources(
  post: ScheduledPost,
  all: readonly ScheduledPost[],
): ScheduledPost[] {
  if (!post.campaignId) return [post]
  const versions = all.filter(
    (candidate) => candidate.id !== post.id &&
      candidate.campaignId === post.campaignId &&
      candidate.workspaceId === post.workspaceId,
  )
  return [post, ...versions]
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
 * Only for a send that creates fresh documents: a loaded failed post or one
 * held for approval. A saved draft is sent in place (`planDraftSend`) and
 * leaves nothing behind. For those that do, the loaded drafts of the
 * accounts that were sent are leftovers. A campaign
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

export interface ScheduledEditPlan {
  /**
   * Documents that stay: written over in place, never deleted and recreated.
   * `rebind` is a single post moved to another account, which keeps its id.
   */
  update: { accountId: string; postId: string; rebind: boolean }[]
  /** Accounts added in this edit: one new post each, in the same campaign and at the same time. */
  create: string[]
  /** Accounts dropped in this edit: only their own document goes. */
  remove: { accountId: string; postId: string }[]
  /** The campaign the set ends up in: null once one target is left. */
  campaignId: string | null
}

/**
 * What saving an edit of a scheduled post has to do.
 *
 * Until 2026-11-19 the composer opened a scheduled post read-only; editing it
 * meant Unschedule, and the send then created every version again under new
 * ids and a new campaign and deleted the old ones. Any X version still
 * scheduled then refused the create as a repeat of itself. Now the documents
 * stay, as MCP `update_post` keeps them: `planCampaignSave` per target, with
 * two additions:
 *
 * - a single post whose one account was swapped is rebound in place rather
 *   than deleted and recreated;
 * - a single post that gains accounts becomes a campaign, under a minted id
 *   (`mintCampaignId`), so its versions group like any other fan-out.
 */
export function planScheduledEdit(
  edit: CampaignEdit,
  selectedAccountIds: readonly string[],
  mintCampaignId: () => string,
): ScheduledEditPlan {
  const base = planCampaignSave(edit, selectedAccountIds)
  const loaded = Object.keys(edit.postIdByAccount).length
  if (loaded === 1 && selectedAccountIds.length === 1 && base.update.length === 0) {
    const [accountId] = selectedAccountIds
    const postId = Object.values(edit.postIdByAccount)[0]
    return { update: [{ accountId, postId, rebind: true }], create: [], remove: [], campaignId: null }
  }
  const targets = base.update.length + base.create.length
  return {
    update: base.update.map(target => ({ ...target, rebind: false })),
    create: base.create,
    remove: base.remove,
    campaignId: targets > 1 ? (edit.campaignId || mintCampaignId()) : null,
  }
}

export interface DraftSendPlan extends ScheduledEditPlan {
  /**
   * Drafts of accounts the user took out of the send. They stay drafts, under
   * their own ids, and leave the campaign the sent versions keep: alone
   * (`campaignId: null`), or several together under a campaign of their own.
   */
  detach: { accountId: string; postId: string; campaignId: string | null }[]
}

/**
 * What Schedule or Post now does to a saved draft (one post, or several
 * versions of one): the same documents, scheduled in place under their own
 * ids, as an edit of a scheduled post is saved (`planScheduledEdit`), and as
 * MCP `schedule_post` / `publish_post` and the REST send have always done.
 * Until 2026-11-20 the composer created fresh posts and deleted the drafts,
 * so the draft's id (its details link, an AI's handle on it) died with it.
 *
 * - every selected account that has a draft keeps it (`update`), and a single
 *   draft whose one account was swapped is rebound in place;
 * - an account added in the composer gets a new post (`create`), in the
 *   same campaign;
 * - an account taken out of the send is never deleted: its draft is still
 *   the only copy of that version (on 2026-11-02 publishing a campaign's
 *   LinkedIn draft alone deleted its X draft). It leaves the campaign
 *   (`detach`), so a later edit of the sent post does not schedule it too.
 */
export function planDraftSend(
  edit: CampaignEdit,
  selectedAccountIds: readonly string[],
  mintCampaignId: () => string,
): DraftSendPlan {
  const plan = planScheduledEdit(edit, selectedAccountIds, mintCampaignId)
  const detachTo = plan.remove.length > 1 ? mintCampaignId() : null
  return {
    ...plan,
    remove: [],
    detach: plan.remove.map(target => ({ ...target, campaignId: detachTo })),
  }
}

/** One minute: the composer picks times to the minute, the store keeps seconds. */
const MINUTE_MS = 60_000

/**
 * The status and time an in-place save sends for one stored post.
 *
 * - A scheduled post keeps its status. It sends a time only when the time
 *   moved, which reschedules it and moves its Cloud Task; otherwise the task
 *   stays and the post goes out with the edited copy.
 * - A post held for approval gets the new time as its approval's intent.
 * - A draft version of the same post (a campaign can mix them) is scheduled
 *   with the rest, at the composer's time or else the loaded post's.
 */
export function scheduledEditTiming(
  stored: { status?: string; scheduledFor?: Date | string | null },
  wanted: Date | null,
  fallback: Date | null,
): { status?: 'scheduled'; scheduledFor?: string } {
  const storedAt = stored.scheduledFor ? new Date(stored.scheduledFor) : null
  const storedMs = storedAt && !Number.isNaN(storedAt.getTime()) ? storedAt.getTime() : null
  if (stored.status === 'scheduled' || stored.status === 'pending_approval') {
    if (!wanted) return {}
    if (storedMs !== null && Math.floor(storedMs / MINUTE_MS) === Math.floor(wanted.getTime() / MINUTE_MS)) return {}
    return { scheduledFor: wanted.toISOString() }
  }
  const at = wanted ?? fallback
  return at ? { status: 'scheduled', scheduledFor: at.toISOString() } : {}
}

/**
 * Does the loaded post, or any version of it, already stand scheduled?
 *
 * Then Schedule and Post now act on those same documents in place
 * (`saveScheduledEdit`), never by creating fresh copies and deleting the old
 * ones: a fresh X copy would be refused as a repeat of the scheduled one it
 * replaces, and no guard leaves a post out because the browser names it. A
 * campaign opened from its draft version counts when a sibling is scheduled
 * (`campaignSiblings` loads both).
 */
export function loadedSetIsScheduled(
  loadedStatus: string | null,
  edit: CampaignEdit | null,
  posts: readonly Pick<ScheduledPost, 'id' | 'status'>[],
): boolean {
  if (loadedStatus === 'scheduled') return true
  if (!edit) return false
  const ids = new Set(Object.values(edit.postIdByAccount))
  return posts.some(post => ids.has(post.id) && post.status === 'scheduled')
}

/**
 * The device's guess at an in-place "Post now" time: a minute out. It only
 * shapes the request (`scheduledEditTiming`); the request also says
 * `publishNow`, and `PUT /api/posts/update` then sets the time on the
 * server's clock, so a device running slow is not refused as past (#3526).
 */
export function publishNowTime(now: Date = new Date()): Date {
  return new Date(now.getTime() + MINUTE_MS)
}

/**
 * What an account added to a loaded campaign is created with: its copy and
 * its options, and nothing that belongs to another account.
 *
 * - Copy: the account's own fork if the user wrote one, else the shared body.
 *   The shared body is not always shared: `hydrateCampaign` breaks a tie with
 *   the clicked post's text, so a campaign of an X post and a LinkedIn page
 *   post opened from the page loads the page's own copy as the shared body
 *   and the X copy as a fork. Swapping the page for another LinkedIn account
 *   then handed the new account the removed page's copy (prd, 2026-11-19).
 *   So a shared body that no kept account follows and that is exactly a
 *   removed account's stored copy is that account's, not the post's, and the
 *   added account starts from the first kept account's copy instead.
 * - Options: only the account's own `platformMetadata` entry. The create
 *   route hands a target with no entry of its own the whole map, so sending
 *   the selection's map gave the new LinkedIn account the X version's
 *   `threadParts` (and no first comment) on the same day.
 */
export function addedTargetsBody(input: {
  /** Accounts the save creates a post for. */
  added: readonly string[]
  /** Accounts whose posts stay and are written over. */
  kept: readonly string[]
  /** The composer's shared body. */
  text: string
  /** accountId -> its own copy. */
  texts: Readonly<Record<string, string>>
  /** The stored copy of each post the save deletes. */
  removedTexts: readonly string[]
  platformMetadata: Readonly<Record<string, Record<string, unknown>>>
}): { texts: Record<string, string>; platformMetadata: Record<string, Record<string, unknown>> } {
  const keptFollowsShared = input.kept.some(id => input.texts[id] === undefined)
  const sharedIsRemovedCopy = !keptFollowsShared && input.removedTexts.includes(input.text)
  const firstKept = input.kept[0]
  const base = sharedIsRemovedCopy && firstKept !== undefined
    ? (input.texts[firstKept] ?? input.text)
    : input.text

  const texts: Record<string, string> = {}
  const platformMetadata: Record<string, Record<string, unknown>> = {}
  for (const id of input.added) {
    texts[id] = input.texts[id] ?? base
    const own = input.platformMetadata[id]
    if (own !== undefined) platformMetadata[id] = own
  }
  return { texts, platformMetadata }
}

/** postId -> the copy of each loaded document, as the composer reads it, for `addedTargetsBody`. */
export function storedTextsOf(
  edit: CampaignEdit,
  posts: readonly ScheduledPost[],
): Record<string, string> {
  const ids = new Set(Object.values(edit.postIdByAccount))
  const out: Record<string, string> = {}
  for (const post of posts) if (ids.has(post.id)) out[post.id] = composerTextOf(post)
  return out
}
