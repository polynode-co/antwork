import type { UserTag } from '@/types/database'
import { mentionLinking } from '@/lib/platforms/common/mention-rules'

/**
 * Where the post text names a confirmed tag (`@Name` or `@handle` of a tag in
 * `userTags`), so the composer can show it the way the platform will: as a
 * link, not plain text. A tag the text no longer mentions shows nothing.
 *
 * Same matching as the LinkedIn publisher (linkedin/mentions.ts): case-
 * insensitive, not inside a word, longest alias first.
 */
export interface TaggedMentionSpan {
  start: number
  end: number
  platform?: UserTag['platform']
  /** The tag it names, for its page (`tagProfileUrl`). */
  tag: UserTag
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function findTaggedMentions(text: string, tags: readonly UserTag[]): TaggedMentionSpan[] {
  const spans: TaggedMentionSpan[] = []
  for (const tag of tags) {
    if (tag.type === 'photo_tag') continue
    const aliases = [tag.username, tag.handle]
      .map(alias => alias?.trim().replace(/^@/, ''))
      .filter((alias): alias is string => !!alias)
      .sort((a, b) => b.length - a.length)
    if (aliases.length === 0) continue
    const pattern = new RegExp(
      `(?<![\\p{L}\\p{N}_])@(?:${aliases.map(escapeRegExp).join('|')})(?![\\p{L}\\p{N}_-])`,
      'giu',
    )
    for (const match of text.matchAll(pattern)) {
      const start = match.index ?? 0
      const end = start + match[0].length
      if (spans.some(s => start < s.end && end > s.start)) continue
      spans.push({ start, end, platform: tag.platform, tag })
    }
  }
  return spans.sort((a, b) => a.start - b.start)
}

/** The tagged span the caret sits in or touches, if any. */
export function mentionAt(spans: readonly TaggedMentionSpan[], position: number): TaggedMentionSpan | null {
  return spans.find(span => position >= span.start && position <= span.end) ?? null
}

/**
 * The public page of a tagged account or company, or null when the tag does
 * not carry enough to build one. A LinkedIn person is known only by a URN,
 * which has no public URL; a LinkedIn tag's `username` is a display name, so
 * a company is reached by its vanity name or its organization id instead.
 */
export function tagProfileUrl(tag: UserTag): string | null {
  const user = String(tag.handle || tag.username || '').trim().replace(/^@/, '')
  switch (tag.platform) {
    case 'linkedin': {
      const vanity = tag.handle?.trim().replace(/^@/, '')
      if (tag.platformId?.startsWith('urn:li:person:')) {
        return vanity ? `https://www.linkedin.com/in/${encodeURIComponent(vanity)}/` : null
      }
      const org = tag.platformId?.match(/^urn:li:organization:(\d+)$/)?.[1]
      if (vanity) return `https://www.linkedin.com/company/${encodeURIComponent(vanity)}/`
      return org ? `https://www.linkedin.com/company/${org}/` : null
    }
    case 'instagram':
      return user ? `https://www.instagram.com/${encodeURIComponent(user)}/` : null
    case 'x':
      return user ? `https://x.com/${encodeURIComponent(user)}` : null
    case 'threads':
      return user ? `https://www.threads.net/@${encodeURIComponent(user)}` : null
    case 'tiktok':
      return user ? `https://www.tiktok.com/@${encodeURIComponent(user)}` : null
    case 'youtube':
      return user ? `https://www.youtube.com/@${encodeURIComponent(user)}` : null
    case 'bluesky':
      return user ? `https://bsky.app/profile/${encodeURIComponent(user)}` : null
    case 'telegram':
      return user ? `https://t.me/${encodeURIComponent(user)}` : null
    case 'pinterest':
      return user ? `https://www.pinterest.com/${encodeURIComponent(user)}/` : null
    case 'facebook':
      // A Page's vanity name; a tag's `username` here is a display name, which has no URL.
      return tag.handle ? `https://www.facebook.com/${encodeURIComponent(tag.handle.replace(/^@/, ''))}` : null
    case 'mastodon': {
      // `name@server` names its server; a bare name is on the poster's own, unknown here.
      const [name, server] = user.split('@')
      return name && server ? `https://${server}/@${encodeURIComponent(name)}` : null
    }
    default:
      return null
  }
}

/**
 * Stored tags as a read returns them (MCP, REST API): each with its page as
 * `url` when one can be built, the link the composer opens. Not stored; a
 * value that is not a list of tags comes back as an empty list.
 */
export function withTagUrls(tags: unknown): Array<UserTag & { url?: string }> {
  if (!Array.isArray(tags)) return []
  // Every stored entry passes through as it was, older shapes included; only a
  // tag a page can be built for gains `url`.
  return tags.map(tag => {
    if (typeof tag !== 'object' || tag === null) return tag
    const url = tagProfileUrl(tag as UserTag)
    return url ? { ...tag, url } : tag
  })
}

/**
 * The tags a copy of the post carries, for the networks it goes to: a tag for
 * another network does not apply (a LinkedIn company tag named "EXSA" is not
 * X's @EXSA). A tag with no platform applies everywhere.
 */
export function tagsForPlatforms(tags: readonly UserTag[], platforms: readonly string[]): UserTag[] {
  return tags.filter(tag => tag.type !== 'photo_tag' && (!tag.platform || platforms.includes(tag.platform)))
}

/** `@handle`, `@name.bsky.social`, `@name@server`; never inside a word or an email. */
const HANDLE_PATTERN = /(?<![\p{L}\p{N}_.@])@[\p{L}\p{N}_][\p{L}\p{N}_.-]*(?:@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+)?/gu

/**
 * What links in a copy of the post going to `platforms`, as that network will
 * link it: its own confirmed tags, and where the copy goes to one network
 * that links `@handle` by itself (X, Threads, Instagram, TikTok, YouTube,
 * Bluesky, Mastodon, Telegram), every other `@handle` as a profile there.
 */
export function mentionSpansForView(text: string, tags: readonly UserTag[], platforms: readonly string[]): TaggedMentionSpan[] {
  const spans = findTaggedMentions(text, tagsForPlatforms(tags, platforms))
  const [only] = platforms
  if (platforms.length !== 1 || mentionLinking(only) !== 'handle') return spans
  const platform = only as UserTag['platform']
  for (const match of text.matchAll(HANDLE_PATTERN)) {
    const raw = match[0].replace(/[.-]+$/, '')
    const start = match.index ?? 0
    const end = start + raw.length
    if (raw.length < 2 || spans.some(s => start < s.end && end > s.start)) continue
    spans.push({ start, end, platform, tag: { username: raw.slice(1), platform, type: 'mention' } })
  }
  return spans.sort((a, b) => a.start - b.start)
}
