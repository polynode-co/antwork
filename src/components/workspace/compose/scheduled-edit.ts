import type { SocialAccount, UserTag } from '@/types/database'
import { ApiResponseError, apiResponseError } from '@/lib/client-failure'
import { buildTargetDraftPayload } from './draft-payload'
import { addedTargetsBody, planScheduledEdit, scheduledEditTiming, type CampaignEdit } from './campaign-targets'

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
 * "Post now" on a scheduled post is this same save with `wanted` a minute out
 * (`publishNowTime`): the edit and the new time land in one request per
 * document, which moves its Cloud Task, so the very documents that were
 * scheduled are the ones that publish, under their own ids.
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
}

export interface ScheduledEditResult {
  /** The set as it stands after the save, so the next save writes over it again. */
  edit: CampaignEdit
  /** Posts the save created for added accounts. */
  created: { accountId: string | null; postId?: string; platform?: string | null; status?: string; pendingApproval?: true }[]
  /** The documents written over in place; `pendingApproval` when the workspace held the new schedule for approval. */
  updated: { accountId: string; postId: string; pendingApproval?: true }[]
}

export async function saveScheduledEdit(input: ScheduledEditInput): Promise<ScheduledEditResult> {
  const plan = planScheduledEdit(input.edit, input.accountIds, input.mintCampaignId)
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${input.token}` }
  // Forks only exist across several targets, as the draft saves treat them.
  const texts = input.accountIds.length > 1 ? input.texts : {}
  const postIdByAccount: Record<string, string> = {}
  const updated: ScheduledEditResult['updated'] = []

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
      }),
    })
    if (!response.ok) throw await apiResponseError(response, 'Failed to update the post')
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
      removedTexts: plan.remove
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
        ...(Object.keys(added.platformMetadata).length > 0 && { platformMetadata: added.platformMetadata }),
      }),
    })
    if (!response.ok) throw await apiResponseError(response, 'Failed to add the new versions')
    const body = await response.json() as {
      success?: boolean
      error?: string
      code?: string
      posts?: ScheduledEditResult['created']
    }
    if (body.success === false) {
      throw new ApiResponseError(body.error || 'Failed to add the new versions', response.status, body.error, body.code)
    }
    for (const post of body.posts ?? []) {
      created.push(post)
      if (post.accountId && post.postId && post.status === 'queued') postIdByAccount[post.accountId] = post.postId
    }
  }

  for (const target of plan.remove) {
    const response = await input.fetch('/api/posts/delete', {
      method: 'DELETE',
      headers,
      body: JSON.stringify({ postId: target.postId, userId: input.userId }),
    })
    if (!response.ok) throw await apiResponseError(response, 'Failed to remove a version')
  }

  return { edit: { campaignId: plan.campaignId ?? '', postIdByAccount }, created, updated }
}
