/**
 * Text an AI client wrote, made safe to put in a GitHub issue.
 *
 * A report's `whatHappened` and `expected` are free text from whatever model
 * the user runs, and through it from anything that model read. In an issue
 * that text must not ping anyone (`@someone`, `@org/team`), reference other
 * issues (`#12`, `owner/repo#12`), load an image (a tracking pixel in
 * Markdown or HTML), render a link, or close a code block early. So it goes
 * into a fenced block whose fence is longer than any backtick run inside it,
 * after the same neutralising the fence would give it anyway, in case a
 * renderer ever treats it differently. Capped in length; control characters
 * dropped.
 */

const ZWSP = '​';

/** Control characters other than tab and newline, and bidi overrides that make text read differently than it is. */
const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f‪-‮⁦-⁩]/g;

export function clip(value: string, limit: number): string {
  return value.length <= limit ? value : `${value.slice(0, limit)}…`;
}

/** No mention, no issue reference, no image, no HTML tag survives this. */
export function neutralize(value: string): string {
  return value
    .replace(CONTROL, '')
    .replace(/\r\n?/g, '\n')
    .replace(/@/g, `@${ZWSP}`)
    .replace(/#(?=\d)/g, `#${ZWSP}`)
    .replace(/!\[/g, `!${ZWSP}[`)
    .replace(/</g, '‹')
    .replace(/>/g, '›');
}

/** Untrusted text as a fenced block, so nothing in it renders. */
export function fencedBlock(value: string, limit: number): string {
  const text = clip(neutralize(value.trim()), limit);
  const longestRun = Math.max(0, ...[...text.matchAll(/`+/g)].map((m) => m[0].length));
  const fence = '`'.repeat(Math.max(3, longestRun + 1));
  return `${fence}text\n${text}\n${fence}`;
}

/**
 * A short value shown inline (a client name, an id): only the characters an id
 * or a product name needs, so it cannot carry Markdown at all.
 */
export function inlineValue(value: string | null | undefined, limit = 80): string {
  if (!value) return '—';
  const cleaned = value.replace(/[^\p{L}\p{N} ._:/()+-]/gu, '').trim();
  return cleaned ? `\`${clip(cleaned, limit)}\`` : '—';
}
