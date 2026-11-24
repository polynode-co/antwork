/**
 * One representation of a hashtag: `#tag` inline in the post text.
 *
 * MCP drafts used to store hashtags apart, in `content.hashtags`, and no text
 * publisher reads that array (only YouTube, as video tags), so they never
 * reached the platform. Folding them into the text makes the text the only
 * copy, and the copy that character limits are counted on.
 *
 * Mirrored by `agent-service/app/mcp/hashtags.py`, which folds at write time.
 * `test/unit/fold-hashtags.test.ts` writes the shared cases to
 * `test/fixtures/fold-hashtags.json`; the Python parity test reads them.
 */

import { normalizeTopicTag, topicTagProblem } from '@/lib/platforms/threads/topic-tag'

/**
 * Platforms that read `content.hashtags` as a field of their own, not copy:
 * YouTube as video tags, Threads a single one as the post's topic
 * (`threads/topic-tag.ts`), so neither gets them appended to the text.
 */
export const HASHTAG_FIELD_PLATFORMS: ReadonlySet<string> = new Set(['youtube', 'threads'])

/**
 * `text` with every stored hashtag it does not already carry appended as
 * `#tag`, after a blank line. A tag already in the text (whole tag, any case)
 * is not added twice, so folding is idempotent.
 */
export function foldHashtags(text: string, hashtags: unknown): string {
  if (!Array.isArray(hashtags) || hashtags.length === 0) return text

  const seen = new Set<string>()
  const missing: string[] = []
  for (const raw of hashtags) {
    if (typeof raw !== 'string') continue
    // A hashtag ends at whitespace, so a stored "social media" posts as one tag.
    const tag = raw.replace(/\s+/g, '').replace(/^#+/, '')
    if (!tag) continue
    const key = tag.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    if (!textHasHashtag(text, tag)) missing.push(`#${tag}`)
  }
  if (missing.length === 0) return text

  const body = text.trimEnd()
  return body ? `${body}\n\n${missing.join(' ')}` : missing.join(' ')
}

function textHasHashtag(text: string, tag: string): boolean {
  const escaped = tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(^|[^\\p{L}\\p{N}_])#${escaped}(?![\\p{L}\\p{N}_])`, 'iu').test(text)
}

/**
 * The text and hashtag list to store for a post on `platform`: folded into the
 * text everywhere but the `HASHTAG_FIELD_PLATFORMS` (YouTube keeps them as
 * video tags). A folded list comes back empty, so the stored array is cleared.
 * `null` hashtags means "not given" and leaves both alone.
 *
 * Threads takes no hashtags in the text: one hashtag becomes the post's topic
 * (`topicTag`, which the caller sets unless the post names its own), and
 * several are not kept, with a `note` saying Threads takes one topic. The text
 * is never changed there and the stored list is cleared.
 *
 * Port of `fold_for_platform` (agent-service `hashtags.py`), for the MCP draft
 * and update writes moving to Next.js.
 */
export function foldHashtagsForPlatform(
  platform: string,
  text: string,
  hashtags: string[] | null | undefined
): { text: string; hashtags: string[] | null | undefined; topicTag?: string; note?: string } {
  if (hashtags == null) return { text, hashtags }
  if (platform === 'threads') return { text, hashtags: [], ...threadsTopicFromHashtags(hashtags) }
  if (HASHTAG_FIELD_PLATFORMS.has(platform)) return { text, hashtags }
  return { text: foldHashtags(text || '', hashtags), hashtags: [] }
}

/** Threads: the one hashtag given, as the post's topic; otherwise a note. */
export function threadsTopicFromHashtags(hashtags: unknown): { topicTag?: string; note?: string } {
  if (!Array.isArray(hashtags)) return {}
  const seen = new Map<string, string>()
  for (const raw of hashtags) {
    if (typeof raw !== 'string') continue
    const tag = normalizeTopicTag(raw)
    if (tag && !seen.has(tag.toLowerCase())) seen.set(tag.toLowerCase(), tag)
  }
  const tags = [...seen.values()]
  if (tags.length === 0) return {}
  if (tags.length === 1 && !topicTagProblem(tags[0])) {
    return {
      topicTag: tags[0],
      note: `Threads takes one topic per post, not hashtags in the text: "${tags[0]}" is the post's topic (platform_options.topicTag).`,
    }
  }
  const why = tags.length === 1 ? `"${tags[0]}" ${topicTagProblem(tags[0])}` : `${tags.length} were given`
  return {
    note:
      'hashtags were not added: Threads takes one topic per post, set with platform_options.topicTag ' +
      `(up to 50 characters, spaces allowed, no . or &), and no hashtags in the text; ${why}.`,
  }
}
