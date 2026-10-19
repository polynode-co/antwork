import type { ScheduledPost } from '@/types/database'

/**
 * The text the composer edits for a saved post.
 *
 * The composer has one representation of a hashtag: `#tag` inline in the copy.
 * An MCP `create_post` can also store them apart, in `content.hashtags`, and no
 * text publisher reads that array (only YouTube, as video tags). So a draft
 * opened here showed its copy without them, and publishing it from here sent a
 * fresh post whose content was only what the composer held: the tags were gone
 * from the platform and from the stored post (e.g. a TikTok draft with
 * `hashtags=["a","b"]`).
 *
 * Folding them into the text makes them visible and editable, and the next save
 * writes `content` without the array, leaving the text as the only copy. A tag
 * the text already carries is not added twice, so reopening a draft that was
 * never saved in between, or one whose model wrote the tags in both places,
 * does not stack them.
 */
export function composerTextOf(post: Pick<ScheduledPost, 'content'>): string {
  const text = post.content?.text ?? ''
  const stored = post.content?.hashtags
  if (!Array.isArray(stored) || stored.length === 0) return text

  const seen = new Set<string>()
  const missing: string[] = []
  for (const raw of stored) {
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
