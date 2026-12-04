import type { SocialAccount, UserTag } from '@/types/database'
import { ApiResponseError, apiResponseError } from '@/lib/client-failure'
import { buildTargetDraftPayload } from './draft-payload'
import {
  addedTargetsBody,
  planDraftSend,
  planScheduledEdit,
  scheduledEditTiming,
  type CampaignEdit,
  type DraftSendPlan,
} from './campaign-targets'

/**
 * Save an edit of a scheduled post over the documents it was loaded from.
 *
 * The composer's Save and Update on a scheduled post. Every request goes
 * through the same routes the rest of the composer uses: `PUT
 * /api/posts/update` (the `updatePost` engine MCP `update_post` shares) for
 * every target that stays, `POST /api/posts/create` for an added account (in
 * the same campaign, scheduled at the same time), and `DELETE
 * /api/posts/delete` for a removed one. Nothing is unscheduled, and an
 * unchanged target is never deleted and created again (`planScheduledEdit`).
 *
 * Updates run first, so a failure part-way leaves every surviving target with
 * the new copy. Throws an `ApiResponseError` on the first refusal.
 *
 * "Post now" on a scheduled post is this same save with `publishNow`: each
 * update says so and the server sets the time, a minute out on its own clock
 * (`wanted`, from `publishNowTime`, only shapes the body). The edit and the new
 * time land in one request per document, which moves its Cloud Task, so the
 * very documents that were scheduled are the ones that publish, under their own ids.
 *
 * `draftSend`: Schedule or Post now on a saved draft (2026-11-20). The same
 * save, planned by `planDraftSend`: each draft is scheduled in place through
 * `updatePost` (status draft -> scheduled, which runs every check a fresh
 * schedule does), so it keeps its id. Two differences, both what the old
 * create-and-delete send did: a target refused fails alone (`rejected`) and
 * the others still go, and an account taken out of the send keeps its draft.
 * Throws only when no target went out.
 */
export interface ScheduledEditInput {
  edit: CampaignEdit
  accountIds: string[]
  text: string
  /** accountId -> its own copy; only across several targets. */
  texts: Record<string, string>
  mediaUrls: string[]
  platformMetadata: Record<string, Record<string, unknown>>
  userTags: UserTag[]
  socialAccounts: readonly Pick<SocialAccount, 'id' | 'platform'>[]
  /** postId -> what the composer last read of it (`text`: its copy as the composer reads it). */
  stored: Record<string, { status?: string; scheduledFor?: Date | string | null; text?: string } | undefined>
  /** The composer's chosen time, or null to keep each post's own. */
  wanted: Date | null
  /** The loaded post's time: what an added account or a draft version is scheduled at without `wanted`. */
  fallback: Date | null
  userId: string
  workspaceId: string
  token: string
  fetch: typeof fetch
  mintCampaignId: () => string
  /** Sending saved drafts: targets fail alone, removed accounts keep their drafts (`planDraftSend`). */
  draftSend?: boolean
  /**
   * Post now: every request says `publishNow`, so the server picks the time on
   * its own clock and a device running slow is not refused as past (#3526).
   */
  publishNow?: boolean
}

export interface ScheduledEditResult {
  /** The set as it stands after the save, so the next save writes over it again. */
  edit: CampaignEdit
  /** Posts the save created for added accounts. */
  created: { accountId: string | null; postId?: string; platform?: string | null; status?: string; pendingApproval?: true }[]
  /** The documents written over in place; `pendingApproval` when the workspace held the new schedule for approval. */
  updated: { accountId: string; postId: string; pendingApproval?: true }[]
  /** `draftSend` only: the targets refused, each with the route's answer. The others went. */
  rejected: { accountId: string; postId?: string; error: ApiResponseError }[]
}

/**
 * Whether an in-place save of a scheduled post must not start: several
 * versions, and at least one fails the composer's checks (`false` in
 * `validations`, as the account cards mark it).
 *
 * `saveScheduledEdit` writes the versions in turn and stops at the first
 * refusal, so a press that the send button labelled "Update 1 of 4" wrote
 * the versions before the refused one and none after it. A version could be
 * saved without the media the others kept. The composer blocks the press
 * instead, with the reason. A draft send (`draftSend`) is exempt: there a
 * refused version fails alone and stays a draft.
 */
export function blocksInPlaceSave(accountIds: readonly string[], validations: Readonly<Record<string, boolean>>): boolean {
  return accountIds.length > 1 && accountIds.some(id => validations[id] === false)
}

export async function saveScheduledEdit(input: ScheduledEditInput): Promise<ScheduledEditResult> {
  const draftSend = input.draftSend === true
  const plan: DraftSendPlan = draftSend
    ? planDraftSend(input.edit, input.accountIds, input.mintCampaignId)
    : { ...planScheduledEdit(input.edit, input.accountIds, input.mintCampaignId), detach: [] }
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${input.token}` }
  // Forks only exist across several targets, as the draft saves treat them.
  const texts = input.accountIds.length > 1 ? input.texts : {}
  const postIdByAccount: Record<string, string> = {}
  const updated: ScheduledEditResult['updated'] = []
  const rejected: ScheduledEditResult['rejected'] = []

  for (const target of plan.update) {
    const payload = buildTargetDraftPayload({
      accountId: target.accountId,
      text: input.text,
      forkedTexts: texts,
      mediaUrls: input.mediaUrls,
      scheduledFor: new Date(0),
      platformMetadata: input.platformMetadata,
      userTags: input.userTags,
      socialAccounts: input.socialAccounts,
    })
    const response = await input.fetch('/api/posts/update', {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        postId: target.postId,
        userId: input.userId,
        content: payload.content,
        accountId: target.accountId,
        ...(payload.platformMetadata ? { platformMetadata: payload.platformMetadata } : {}),
        campaignId: plan.campaignId,
        ...scheduledEditTiming(input.stored[target.postId] ?? { status: 'scheduled' }, input.wanted, input.fallback),
        ...(input.publishNow ? { publishNow: true } : {}),
      }),
    })
    if (!response.ok) {
      const error = await apiResponseError(response, 'Failed to update the post')
      if (!draftSend) throw error
      // Refused alone: still a draft under its id, and still a version of
      // this post, so a later send tries it again with the rest.
      rejected.push({ accountId: target.accountId, postId: target.postId, error })
      postIdByAccount[target.accountId] = target.postId
      continue
    }
    postIdByAccount[target.accountId] = target.postId
    const answer = await response.json().catch(() => {
      // error-reporting: log-only — the update was accepted; only the approval hint is lost.
      return null
    }) as { status?: string } | null
    updated.push({
      accountId: target.accountId,
      postId: target.postId,
      ...(answer?.status === 'pending_approval' ? { pendingApproval: true as const } : {}),
    })
  }

  const created: ScheduledEditResult['created'] = []
  let firstCreateRefusal: ApiResponseError | null = null
  if (plan.create.length > 0) {
    const at = input.wanted ?? input.fallback
    if (!at) throw new ApiResponseError('Pick a date and time to schedule the new versions.', 400)
    // Each added account's own copy and options, never a removed account's
    // or another platform's (`addedTargetsBody`).
    const added = addedTargetsBody({
      added: plan.create,
      kept: plan.update.map(target => target.accountId),
      text: input.text,
      texts,
      removedTexts: [...plan.remove, ...plan.detach]
        .map(target => input.stored[target.postId]?.text)
        .filter((text): text is string => typeof text === 'string'),
      platformMetadata: input.platformMetadata,
    })
    const response = await input.fetch('/api/posts/create', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        userId: input.userId,
        workspaceId: input.workspaceId,
        content: {
          text: input.text,
          mediaUrls: input.mediaUrls,
          ...(input.userTags.length > 0 && { userTags: input.userTags }),
        },
        accountIds: plan.create,
        // Joining the post's own campaign, not starting another.
        ...(plan.campaignId ? { campaignId: plan.campaignId } : {}),
        texts: added.texts,
        scheduledFor: at.toISOString(),
        status: 'scheduled',
        // Post now: queued at once, not refused for a device clock running slow.
        ...(input.publishNow ? { publishNow: true } : {}),
        ...(Object.keys(added.platformMetadata).length > 0 && { platformMetadata: added.platformMetadata }),
      }),
    })
    if (!response.ok) {
      const error = await apiResponseError(response, 'Failed to add the new versions')
      if (!draftSend) throw error
      for (const accountId of plan.create) rejected.push({ accountId, error })
    } else {
      const body = await response.json() as {
        success?: boolean
        error?: string
        code?: string
        posts?: ScheduledEditResult['created']
      }
      if (body.success === false) {
        const error = new ApiResponseError(body.error || 'Failed to add the new versions', response.status, body.error, body.code)
        if (!draftSend) throw error
        // Each refused target is in `posts` with its own reason; this is the
        // sentence the send shows if nothing else went either.
        if ((body.posts ?? []).length === 0) for (const accountId of plan.create) rejected.push({ accountId, error })
        else firstCreateRefusal = error
      }
      for (const post of body.posts ?? []) {
        created.push(post)
        if (post.accountId && post.postId && post.status === 'queued') postIdByAccount[post.accountId] = post.postId
      }
    }
  }

  if (draftSend) {
    const sent = updated.length > 0 || created.some(post => post.status === 'queued')
    if (!sent) throw rejected[0]?.error ?? firstCreateRefusal ?? new ApiResponseError('Failed to send the post', 400)
  }

  for (const target of plan.remove) {
    const response = await input.fetch('/api/posts/delete', {
      method: 'DELETE',
      headers,
      body: JSON.stringify({ postId: target.postId, userId: input.userId }),
    })
    if (!response.ok) throw await apiResponseError(response, 'Failed to remove a version')
  }

  // A draft left out of the send leaves the campaign the sent versions keep.
  // Best effort: the send already happened, and a draft still grouped with
  // them is only a draft version of the same post.
  for (const target of plan.detach) {
    const response = await input.fetch('/api/posts/update', {
      method: 'PUT',
      headers,
      body: JSON.stringify({ postId: target.postId, userId: input.userId, campaignId: target.campaignId }),
    }).catch((error: unknown) => {
      // error-reporting: log-only — the send went out; this only regroups a draft.
      console.warn('[compose] could not take a left-out draft out of the post', error)
      return null
    })
    // error-reporting: log-only — same: the send went out, the draft is intact.
    if (response && !response.ok) console.warn('[compose] could not take a left-out draft out of the post', response.status)
  }

  return { edit: { campaignId: plan.campaignId ?? '', postIdByAccount }, created, updated, rejected }
}
