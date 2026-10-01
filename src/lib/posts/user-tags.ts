import type { UserTag } from '@/types/database'

/**
 * Structured mentions (`content.userTags`) as one post document should carry them.
 *
 * The composer holds one list for the whole selection, each tag naming the
 * platform it belongs to: a LinkedIn mention carries a LinkedIn URN that means
 * nothing to X. A post document is bound to exactly one account, so it gets
 * only the tags for that account's platform, plus any tag that names no
 * platform at all, which by the type's own contract applies everywhere.
 *
 * Shared by the compose page (client saves) and `createPosts` (the server
 * fan-out), so a draft and a scheduled post scope tags the same way.
 */
export function userTagsForPlatform(
  tags: readonly UserTag[] | null | undefined,
  platform: string | null | undefined,
): UserTag[] {
  if (!Array.isArray(tags) || tags.length === 0) return []
  const target = (platform ?? '').toLowerCase()
  return tags.filter((tag) => !tag.platform || (!!target && tag.platform === target))
}

/**
 * The union of several documents' tags, for reopening a campaign.
 *
 * Each target only stored its own platform's tags, so the composer's single
 * list is rebuilt from all of them. A tag present on two targets (a
 * platform-less one, or two LinkedIn accounts) appears once.
 */
export function mergeUserTags(lists: ReadonlyArray<readonly UserTag[] | null | undefined>): UserTag[] {
  const seen = new Set<string>()
  const merged: UserTag[] = []
  for (const list of lists) {
    if (!Array.isArray(list)) continue
    for (const tag of list) {
      const key = `${tag.platform ?? ''}|${tag.platformId ?? ''}|${tag.username}|${tag.type ?? ''}`
      if (seen.has(key)) continue
      seen.add(key)
      merged.push(tag)
    }
  }
  return merged
}
