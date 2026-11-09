import rules from '../common/platform-rules.json';

/**
 * YouTube video tags (`snippet.tags`) as every surface reads and checks them.
 *
 * Client-safe on purpose: the composer's Tags field and the MCP / API
 * `platform_options.tags` check (`draft-input.ts`) count with the same code,
 * so the remaining characters the composer shows are the ones the server
 * refuses past.
 */

/** YouTube's total for all tags together, from the `tags` field in `platform-rules.json`. */
export const YOUTUBE_TAGS_MAX_LENGTH: number =
  (rules.postSettings.fields.youtube as Array<{ key: string; maxLength?: number }>).find(
    (field) => field.key === 'tags'
  )?.maxLength ?? 500;

/**
 * A `tags` setting as stored: a list of trimmed strings, `#` dropped, repeats
 * removed. A string is one list flattened: split on commas when it has one,
 * so "home battery, solar power" stays two tags, else on whitespace. Null when
 * it is neither a string nor a list of strings.
 */
export function normalizeTagList(value: unknown): string[] | null {
  let raw: unknown[];
  if (typeof value === 'string') raw = value.split(value.includes(',') ? ',' : /\s+/);
  else if (Array.isArray(value)) raw = value;
  else return null;
  if (!raw.every((t) => typeof t === 'string')) return null;
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const t of raw as string[]) {
    const tag = t.trim().split(/\s+/).join(' ').replace(/^#+/, '').trim();
    if (tag && !seen.has(tag.toLowerCase())) {
      seen.add(tag.toLowerCase());
      tags.push(tag);
    }
  }
  return tags;
}

/**
 * Characters YouTube counts against its 500 for tags: each tag (in code
 * points), a comma between them, and the quotes it adds around a tag with a
 * space.
 */
export function youtubeTagsLength(tags: string[]): number {
  return tags.reduce((n, t, i) => n + Array.from(t).length + (/\s/.test(t) ? 2 : 0) + (i ? 1 : 0), 0);
}

export type YouTubeTagsProblem =
  | { code: 'angle_brackets' }
  | { code: 'too_long'; length: number; max: number };

/** Why YouTube would refuse these tags, or null when it would take them. */
export function youtubeTagsProblem(
  tags: string[],
  max: number = YOUTUBE_TAGS_MAX_LENGTH
): YouTubeTagsProblem | null {
  if (tags.some((t) => /[<>]/.test(t))) return { code: 'angle_brackets' };
  const length = youtubeTagsLength(tags);
  return length > max ? { code: 'too_long', length, max } : null;
}
