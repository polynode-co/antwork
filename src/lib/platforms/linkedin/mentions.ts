import type { UserTag } from '@/types/database';

/**
 * Turn a post's `@Name` text plus its LinkedIn `userTags` into what LinkedIn
 * links as a mention.
 *
 * LinkedIn's rule (UGC Posts "Mentions"): the linked span must be exactly the
 * entity's name, case-sensitive. An organization must match its full
 * registered name; a member any one of their names. A span of any other
 * length publishes as plain text, with no error. Two things follow:
 *
 * - The `@` is not part of the name, so it is dropped from the published text
 *   and the span covers the name alone. The code this replaces annotated
 *   `@Name`, one character too long, so no mention ever linked.
 * - The tag's `username` is the name to publish. Lookup stores the page's
 *   registered name there; the text may say `@Name` or `@vanity-name`
 *   (`handle`), matched case-insensitively and rewritten to the exact name.
 *
 * https://learn.microsoft.com/en-us/linkedin/compliance/integrations/shares/ugc-post-api#mentions-in-ugc-posts
 */

export interface LinkedInMention {
  /** Index into the published text, zero-based. */
  start: number;
  length: number;
  urn: string;
}

function linkedInMentionTags(tags: readonly UserTag[] | undefined): UserTag[] {
  return (tags ?? []).filter(
    tag =>
      (!tag.platform || tag.platform === 'linkedin') &&
      tag.type !== 'photo_tag' &&
      typeof tag.platformId === 'string' &&
      /^urn:li:(person|organization):/.test(tag.platformId) &&
      tag.username.trim() !== '',
  );
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * The published text and where each mention sits in it. Each tag links its
 * first `@Name` / `@handle`; a tag the text never mentions is skipped.
 */
export function resolveLinkedInMentions(
  text: string,
  tags: readonly UserTag[] | undefined,
): { text: string; mentions: LinkedInMention[] } {
  let out = text;
  const mentions: LinkedInMention[] = [];

  for (const tag of linkedInMentionTags(tags)) {
    const name = tag.username.trim();
    // Longest alias first, so "@Acme Corp" is not matched as "@Acme".
    const aliases = [name, tag.handle?.trim()]
      .filter((alias): alias is string => !!alias)
      .sort((a, b) => b.length - a.length);
    // Not inside a word ("me@acme.com"), and not cutting a longer name short.
    const pattern = new RegExp(
      `(?<![\\p{L}\\p{N}_])@(${aliases.map(escapeRegExp).join('|')})(?![\\p{L}\\p{N}_-])`,
      'iu',
    );

    // A linked name has lost its `@`, so it cannot match again.
    const match = pattern.exec(out);
    if (!match) continue;

    const start = match.index;
    const removed = match[0].length;
    out = out.slice(0, start) + name + out.slice(start + removed);
    const shift = name.length - removed;
    for (const m of mentions) if (m.start > start) m.start += shift;
    mentions.push({ start, length: name.length, urn: tag.platformId! });
  }

  mentions.sort((a, b) => a.start - b.start);
  return { text: out, mentions };
}

/** `shareCommentary` for `/v2/ugcPosts`: the text plus one attribute per mention. */
export function toUgcShareCommentary(
  text: string,
  tags: readonly UserTag[] | undefined,
): { text: string; attributes?: Array<{ start: number; length: number; value: Record<string, unknown> }> } {
  const resolved = resolveLinkedInMentions(text, tags);
  if (resolved.mentions.length === 0) return { text: resolved.text };
  return {
    text: resolved.text,
    attributes: resolved.mentions.map(m => {
      const isOrg = m.urn.startsWith('urn:li:organization:');
      return {
        start: m.start,
        length: m.length,
        value: isOrg
          ? { 'com.linkedin.common.CompanyAttributedEntity': { company: m.urn } }
          : { 'com.linkedin.common.MemberAttributedEntity': { member: m.urn } },
      };
    }),
  };
}

/**
 * Plain text as `little` text, for `/rest/posts` `commentary`. Every reserved
 * character is escaped, except a `#` that starts a word: that is how
 * `little` writes a hashtag, and escaping it would publish "#tag" unlinked.
 * Unescaped, a "(" or "*" is parsed as markup and can cut the text short.
 * https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/little-text-format
 */
export function escapeLittleText(text: string): string {
  return text.replace(/[|{}@[\]()<>#\\*_~]/g, (char, offset: number) => {
    if (char === '#' && /[\p{L}\p{N}_]/u.test(text[offset + 1] ?? '')) return char;
    return `\\${char}`;
  });
}

/** `commentary` for `/rest/posts`: escaped text with `@[Name](urn)` mentions. */
export function toLittleTextCommentary(text: string, tags: readonly UserTag[] | undefined): string {
  const { text: published, mentions } = resolveLinkedInMentions(text, tags);
  let out = '';
  let cursor = 0;
  for (const m of mentions) {
    out += escapeLittleText(published.slice(cursor, m.start));
    out += `@[${escapeLittleText(published.slice(m.start, m.start + m.length))}](${m.urn})`;
    cursor = m.start + m.length;
  }
  return out + escapeLittleText(published.slice(cursor));
}
