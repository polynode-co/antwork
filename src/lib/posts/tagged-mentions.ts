import type { UserTag } from '@/types/database'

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
      spans.push({ start, end, platform: tag.platform })
    }
  }
  return spans.sort((a, b) => a.start - b.start)
}
