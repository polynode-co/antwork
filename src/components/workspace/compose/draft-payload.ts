import type { ScheduledPost, SocialAccount, UserTag } from '@/types/database'
import { userTagsForPlatform } from '@/lib/posts/user-tags'

/**
 * What one post document gets written with when the composer saves.
 *
 * Every save path on the compose page goes through this: the explicit Save
 * draft button, the campaign write-back, and the silent auto-saves (on a
 * sidebar switch, and after the canvas pushes new text or media). They used to
 * build their own objects, and the silent ones forgot `platformMetadata`, the
 * per-account copy and the mention tags, so a draft reopened after an
 * auto-save had lost its TikTok privacy level or its LinkedIn mentions.
 *
 * Pure, so the shape is tested without a composer.
 */
export interface TargetDraftInput {
  accountId: string | undefined
  /** The shared body. */
  text: string
  /** accountId -> its own copy; an account with no entry uses `text`. */
  forkedTexts?: Record<string, string>
  mediaUrls: string[]
  scheduledFor: Date
  /** The whole selection's metadata, keyed by accountId. Only this target's entry is written. */
  platformMetadata?: Record<string, Record<string, unknown>>
  /** The composer's whole tag list. Only this target's platform's tags are written. */
  userTags?: readonly UserTag[]
  socialAccounts: readonly Pick<SocialAccount, 'id' | 'platform'>[]
}

export interface TargetDraftPayload {
  content: { text: string; mediaUrls: string[]; userTags?: UserTag[] }
  accountId: string | undefined
  /**
   * The account's platform, written beside `accountId`. Every server path
   * (scheduling, publishing, the posting guards) reads the post's own
   * `platform`, so a draft saved without it showed as Facebook in the list and
   * then refused to schedule: "post is not bound to a connected social account"
   * (dev, 2026-10-15).
   */
  platform?: string
  scheduledFor: Date
  platformMetadata?: Record<string, Record<string, unknown>>
}

export function buildTargetDraftPayload(input: TargetDraftInput): TargetDraftPayload {
  const { accountId } = input
  const forked = accountId ? input.forkedTexts?.[accountId] : undefined
  const platform = accountId
    ? input.socialAccounts.find((a) => a.id === accountId)?.platform
    : undefined
  const tags = userTagsForPlatform(input.userTags, platform)
  const own = accountId ? input.platformMetadata?.[accountId] : undefined

  return {
    content: {
      text: forked ?? input.text,
      mediaUrls: input.mediaUrls,
      ...(tags.length > 0 && { userTags: tags }),
    },
    accountId,
    ...(platform && { platform }),
    scheduledFor: input.scheduledFor,
    ...(own !== undefined && accountId && { platformMetadata: { [accountId]: own } }),
  }
}

/**
 * A campaign's per-account options, gathered back into one map.
 *
 * Each target stores only its own entry (`createPosts` writes
 * `{ [accountId]: own }`), so reopening the campaign reads each sibling's entry
 * under its own account and nothing else.
 */
export function campaignPlatformMetadata(
  siblings: readonly Pick<ScheduledPost, 'accountId' | 'platformMetadata'>[],
): Record<string, Record<string, unknown>> {
  const merged: Record<string, Record<string, unknown>> = {}
  for (const sibling of siblings) {
    if (!sibling.accountId) continue
    const own = (sibling.platformMetadata as Record<string, unknown> | undefined)?.[sibling.accountId]
    if (own && typeof own === 'object' && !merged[sibling.accountId]) {
      merged[sibling.accountId] = own as Record<string, unknown>
    }
  }
  return merged
}

/**
 * The media a silent save after a canvas push carries.
 *
 * A push that changes media names the new list, and the page sets it into
 * state in the same call that saves; the list the page renders from is still
 * the one from before the push until the next render. Reading that one sent
 * the old media, and only the next save corrected it. So the push's own list
 * wins, and the rendered one is used only when the push did not touch media.
 */
export function mediaForCanvasPush(
  update: { content?: { mediaUrls?: string[] } },
  rendered: readonly string[],
): string[] {
  return [...(update.content?.mediaUrls ?? rendered)]
}
