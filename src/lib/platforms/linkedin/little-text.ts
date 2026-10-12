import type { UserTag } from '@/types/database'

/**
 * Post text in LinkedIn's `little` format, for `/rest/posts` commentary.
 *
 * UGC Posts took plain text plus an attributes array for mentions. The Posts
 * API takes one string in which `| { } @ [ ] ( ) < > # \ * _ ~` are syntax and
 * must be backslash-escaped to read as text, mentions are written inline as
 * `@[Name](urn)`, and `#word` is a hashtag.
 * Docs: https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/little-text-format
 *
 * Hashtags are kept verbatim so they stay hashtags; everything else reserved is
 * escaped. Mentions follow the UGC path's rule: the text must contain
 * `@username`, matched case-insensitively, first occurrence per tag.
 */

const RESERVED = /[|{}@[\]()<>#\\*_~]/g
const HASHTAG = /#[\p{L}\p{N}_]+/gu

export function escapeLittleText(text: string): string {
  return text.replace(RESERVED, (char) => `\\${char}`)
}

/** Escape plain text, leaving `#hashtag` words as hashtags. */
function escapeKeepingHashtags(text: string): string {
  let out = ''
  let last = 0
  for (const match of Array.from(text.matchAll(HASHTAG))) {
    const index = match.index ?? 0
    out += escapeLittleText(text.slice(last, index)) + match[0]
    last = index + match[0].length
  }
  return out + escapeLittleText(text.slice(last))
}

export function toLittleText(text: string, userTags?: UserTag[]): string {
  const mentions: Array<{ start: number; end: number; name: string; urn: string }> = []

  for (const tag of userTags ?? []) {
    if ((tag.platform && tag.platform !== 'linkedin') || !tag.platformId || tag.type === 'photo_tag') continue
    const pattern = new RegExp(`@${tag.username.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i')
    const match = text.match(pattern)
    if (!match || match.index === undefined) continue
    const start = match.index
    const end = start + match[0].length
    if (mentions.some((m) => start < m.end && end > m.start)) continue
    mentions.push({ start, end, name: match[0].slice(1), urn: tag.platformId })
  }

  mentions.sort((a, b) => a.start - b.start)

  let out = ''
  let last = 0
  for (const mention of mentions) {
    out += escapeKeepingHashtags(text.slice(last, mention.start))
    out += `@[${escapeLittleText(mention.name)}](${mention.urn})`
    last = mention.end
  }
  return out + escapeKeepingHashtags(text.slice(last))
}
