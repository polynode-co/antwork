/**
 * Bluesky rich-text facets.
 *
 * Bluesky does not parse post text. A link, an @mention or a #tag is plain
 * text unless the record carries a facet that marks its span, so without these
 * every link we publish is dead text. Spans are UTF-8 BYTE offsets, not
 * JavaScript string indices: "café" is 4 UTF-16 units and 5 bytes, an emoji is
 * 2 units and 4 bytes, and an index off by either puts the link on the wrong
 * characters. https://docs.bsky.app/docs/advanced-guides/post-richtext
 *
 * Detection follows the official client's rules (`@atproto/api` RichText) for
 * the shapes marketing copy contains: http(s) and `www.` links, @handles with a
 * dot in them, and #tags that are not all digits. A mention whose handle does
 * not resolve is left as plain text, which is what the Bluesky app does.
 */

export interface ByteSlice {
  byteStart: number;
  byteEnd: number;
}

export type FacetFeature =
  | { $type: 'app.bsky.richtext.facet#link'; uri: string }
  | { $type: 'app.bsky.richtext.facet#mention'; did: string }
  | { $type: 'app.bsky.richtext.facet#tag'; tag: string };

export interface Facet {
  index: ByteSlice;
  features: FacetFeature[];
}

export interface DetectedSpan {
  kind: 'link' | 'mention' | 'tag';
  /** UTF-16 indices into the text, for slicing. */
  start: number;
  end: number;
  /** The link's URI, the handle without `@`, or the tag without `#`. */
  value: string;
}

const encoder = new TextEncoder();

/** UTF-8 byte length of `text`. */
export function utf8Length(text: string): number {
  return encoder.encode(text).length;
}

/** UTF-16 `[start, end)` in `text` → UTF-8 byte offsets. */
export function toByteSlice(text: string, start: number, end: number): ByteSlice {
  const byteStart = utf8Length(text.slice(0, start));
  return { byteStart, byteEnd: byteStart + utf8Length(text.slice(start, end)) };
}

// Trailing punctuation that ends a sentence rather than a URL.
const TRAILING_PUNCTUATION = /[.,;:!?'")\]}>]+$/;

const URL_RE = /(^|[\s(])((?:https?:\/\/|www\.)[^\s<>"]+)/gi;
// A handle is a domain name: labels joined by dots, at least one dot.
const MENTION_RE = /(^|[\s(])@((?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)/g;
// `#` or the full-width `＃`, then anything up to whitespace. Validated below.
const TAG_RE = /(^|\s)[#＃]([^\s­⁠ ​‌‍⃢]+)/gu;
const TAG_MAX_LENGTH = 64;

/** Every link, mention and tag in `text`, in order, without resolving anything. */
export function detectSpans(text: string): DetectedSpan[] {
  const spans: DetectedSpan[] = [];

  for (const match of text.matchAll(URL_RE)) {
    const value = match[2].replace(TRAILING_PUNCTUATION, '');
    if (!value || value.length < 5) continue;
    const start = (match.index ?? 0) + match[1].length;
    const uri = /^https?:\/\//i.test(value) ? value : `https://${value}`;
    spans.push({ kind: 'link', start, end: start + value.length, value: uri });
  }

  for (const match of text.matchAll(MENTION_RE)) {
    const handle = match[2].replace(/\.+$/, '');
    const start = (match.index ?? 0) + match[1].length;
    spans.push({ kind: 'mention', start, end: start + 1 + handle.length, value: handle.toLowerCase() });
  }

  for (const match of text.matchAll(TAG_RE)) {
    const tag = match[2].replace(/\p{P}+$/u, '');
    // All digits ("#1") is a number, not a tag, on Bluesky as everywhere.
    if (!tag || /^\d+$/.test(tag) || tag.length > TAG_MAX_LENGTH) continue;
    const start = (match.index ?? 0) + match[1].length;
    spans.push({ kind: 'tag', start, end: start + 1 + tag.length, value: tag });
  }

  // A mention or tag inside a URL ("https://x.com/#/a", ".../@user.site") is
  // part of the link.
  const links = spans.filter((s) => s.kind === 'link');
  return spans
    .filter((s) => s.kind === 'link' || !links.some((l) => s.start >= l.start && s.start < l.end))
    .sort((a, b) => a.start - b.start);
}

/**
 * Facets for `text`. `resolveHandle` turns a handle into a DID, or null to
 * leave that mention as plain text.
 */
export async function buildFacets(
  text: string,
  resolveHandle: (handle: string) => Promise<string | null>,
): Promise<Facet[]> {
  const facets: Facet[] = [];
  const resolved = new Map<string, string | null>();

  for (const span of detectSpans(text)) {
    const index = toByteSlice(text, span.start, span.end);
    if (span.kind === 'link') {
      facets.push({ index, features: [{ $type: 'app.bsky.richtext.facet#link', uri: span.value }] });
    } else if (span.kind === 'tag') {
      facets.push({ index, features: [{ $type: 'app.bsky.richtext.facet#tag', tag: span.value }] });
    } else {
      if (!resolved.has(span.value)) resolved.set(span.value, await resolveHandle(span.value));
      const did = resolved.get(span.value);
      if (did) facets.push({ index, features: [{ $type: 'app.bsky.richtext.facet#mention', did }] });
    }
  }

  return facets;
}

/** The first link in `text`, for the link card. */
export function firstLink(text: string): string | null {
  return detectSpans(text).find((s) => s.kind === 'link')?.value ?? null;
}
