/**
 * X's weighted character count.
 *
 * X does not count characters; it counts *weight*. Three rules, each of which
 * `text.length` gets wrong in a different direction:
 *
 *  1. Code points up to U+10FF (Latin, Greek, Cyrillic, Arabic, Hebrew and
 *     the other alphabets in that block) and common punctuation cost 1.
 *     Everything else (CJK, emoji) costs 2. Counting naively lets a
 *     280-character Japanese post through that X rejects at 560.
 *  2. Every link is rewritten to t.co and billed at a flat 23, whatever its
 *     real length. A 120-character tracking URL costs 23, so counting it
 *     literally refuses a post X would have accepted; a 10-character bare
 *     domain also costs 23, so counting *that* literally under-counts.
 *  3. An emoji costs 2 no matter how many code points it is built from. The
 *     family emoji is seven code points and eleven UTF-16 units; X charges 2.
 *
 * The rules live in `platform-rules.json` so the Python MCP server applies the
 * same ones; the MCP tools count through `post-readiness.ts`, which calls this.
 *
 * Two documented approximations, both in the URL rule, because X matches links
 * against the full IANA TLD list and we do not carry one:
 *   - a bare domain on an unusual TLD is counted literally rather than as 23
 *   - `.com`-style TLDs inside ordinary prose (rare, but "fin.de" happens) are
 *     counted as a link
 * Everything else — the weight table, the emoji clustering, NFC normalisation
 * — matches X's published configuration exactly.
 */
import rules from './platform-rules.json';

const CONFIG = rules.textCounting as Record<
  string,
  {
    lightRanges: number[][];
    defaultWeight: number;
    lightWeight: number;
    transformedUrlLength: number;
  }
>;

/**
 * TLDs common enough to be worth recognising in a bare domain. X uses the full
 * IANA list; this covers what marketing copy actually contains. A domain on a
 * TLD outside this list is counted literally.
 */
const COMMON_TLDS = [
  'com', 'org', 'net', 'edu', 'gov', 'mil', 'int',
  'io', 'co', 'ai', 'app', 'dev', 'me', 'tv', 'fm', 'gg', 'xyz', 'sh', 'so',
  'cloud', 'tech', 'store', 'shop', 'blog', 'news', 'site', 'online', 'live',
  'es', 'fr', 'de', 'it', 'nl', 'pt', 'be', 'ch', 'at', 'se', 'no', 'dk', 'fi',
  'uk', 'ie', 'pl', 'cz', 'ru', 'ua', 'tr', 'gr',
  'us', 'ca', 'mx', 'br', 'ar', 'cl', 'pe',
  'jp', 'cn', 'kr', 'in', 'au', 'nz', 'sg', 'hk', 'tw', 'id', 'ph', 'th', 'vn',
  'za', 'ng', 'ke', 'ae', 'il',
];

// Kept as one source string so the Python port compiles the identical pattern.
// Scheme-qualified links and `www.` first, then bare domains on a known TLD.
export const URL_PATTERN =
  '(?:https?://|www\\.)[^\\s<>"\']+' +
  '|' +
  '\\b[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*' +
  `\\.(?:${COMMON_TLDS.join('|')})\\b(?:/[^\\s<>"']*)?`;

const URL_REGEX = new RegExp(URL_PATTERN, 'gi');

// Emoji clustering. Rather than depend on Intl.Segmenter here and the `regex`
// module there — two implementations that can disagree — both sides run these
// same rules.
const ZWJ = 0x200d;
const VARIATION_SELECTOR_16 = 0xfe0f;
const KEYCAP = 0x20e3;
const SKIN_TONE_START = 0x1f3fb;
const SKIN_TONE_END = 0x1f3ff;
const REGIONAL_START = 0x1f1e6;
const REGIONAL_END = 0x1f1ff;

function isEmojiBase(cp: number): boolean {
  return (
    (cp >= 0x1f000 && cp <= 0x1faff) || // pictographs, symbols, supplemental
    (cp >= 0x2600 && cp <= 0x27bf) || // misc symbols and dingbats
    (cp >= 0x2190 && cp <= 0x21ff) || // arrows
    (cp >= 0x2b00 && cp <= 0x2bff) || // misc symbols and arrows
    (cp >= 0x1f1e6 && cp <= 0x1f1ff) || // regional indicators
    cp === 0x203c ||
    cp === 0x2049 ||
    (cp >= 0x2122 && cp <= 0x2139) ||
    (cp >= 0x3030 && cp <= 0x303d) ||
    (cp >= 0x3297 && cp <= 0x3299)
  );
}

function isSkinTone(cp: number): boolean {
  return cp >= SKIN_TONE_START && cp <= SKIN_TONE_END;
}

function isRegional(cp: number): boolean {
  return cp >= REGIONAL_START && cp <= REGIONAL_END;
}

/**
 * Length in code points of the emoji cluster starting at `i`, or 0 if none.
 *
 * Handles the four shapes that make an emoji more than one code point: flags
 * (two regional indicators), keycaps (`1️⃣`), skin-tone modifiers, and ZWJ
 * sequences of any length.
 */
function emojiClusterLength(cps: number[], i: number): number {
  const cp = cps[i];

  // Keycap: digit or # or * , then FE0F, then the enclosing keycap mark.
  if (
    ((cp >= 0x30 && cp <= 0x39) || cp === 0x23 || cp === 0x2a) &&
    cps[i + 1] === VARIATION_SELECTOR_16 &&
    cps[i + 2] === KEYCAP
  ) {
    return 3;
  }

  if (!isEmojiBase(cp)) return 0;

  // Flag: exactly two regional indicators.
  if (isRegional(cp)) {
    return isRegional(cps[i + 1] ?? -1) ? 2 : 1;
  }

  let len = 1;
  for (;;) {
    // Trailing modifiers on the current base.
    while (
      cps[i + len] === VARIATION_SELECTOR_16 ||
      isSkinTone(cps[i + len] ?? -1)
    ) {
      len += 1;
    }
    // A ZWJ continues the sequence, but only if something joinable follows.
    if (cps[i + len] === ZWJ && isEmojiBase(cps[i + len + 1] ?? -1)) {
      len += 2;
      continue;
    }
    break;
  }
  return len;
}

/**
 * Platforms whose limit counts GRAPHEMES — what a reader sees as one
 * character — rather than code points: Bluesky's 300. An emoji built from
 * seven code points is one grapheme, and so is "é" typed as `e` + U+0301.
 */
const GRAPHEME_COUNTED = new Set<string>(rules.graphemeCounted as string[]);

/**
 * Platforms that count graphemes but bill every link at a flat length:
 * Mastodon's 500 (`StatusLengthValidator`). Mastodon also counts a remote
 * mention, `@name@server.social`, as just `@name`.
 *
 * Only scheme-qualified links get the flat rate there (its extractor runs
 * with `extract_url_without_protocol: false`), so a bare `antwork.io` is
 * counted letter by letter. Trailing punctuation is left out of the link and
 * counted, which can only over-count by a character, never let a post through
 * the server refuses.
 */
const GRAPHEME_URL_LENGTH = rules.graphemeUrlLength as Record<string, number>;
const SCHEMED_URL = /https?:\/\/[^\s<>"']+/gi;
const TRAILING_PUNCTUATION = new Set('.,:;!?)]}\'"');

/** The run of trailing punctuation a link does not count, scanned from the end (a `[…]+$` regex is quadratic on a long run of it). */
function trailingPunctuation(url: string): string {
  let start = url.length;
  while (start > 0 && TRAILING_PUNCTUATION.has(url[start - 1])) start--;
  return url.slice(start);
}
const REMOTE_MENTION = /(?<![=/\w])@([a-z0-9_]+(?:[a-z0-9_.-]+[a-z0-9_]+)?)@[\w.-]+\w/gi;

/** `text` as Mastodon measures it: each link as `urlLength` x's, remote mentions without their server. */
function mastodonCountable(text: string, urlLength: number): string {
  const placeholder = 'x'.repeat(urlLength);
  return text
    .replace(SCHEMED_URL, (url) => {
      const tail = trailingPunctuation(url);
      return placeholder + tail;
    })
    .replace(REMOTE_MENTION, '@$1');
}

/**
 * Whether `platform` counts by something other than characters: weight (X),
 * graphemes (Bluesky) or graphemes with flat-rate links (Mastodon).
 *
 * For these a plain `.length` is not a bound in either direction — a long URL
 * costs 23 on X, a family emoji is eleven UTF-16 units and one grapheme on
 * Bluesky — so nothing should hard-cap their text by `.length`.
 */
export function hasWeightedCount(platform: string): boolean {
  return (
    Object.prototype.hasOwnProperty.call(CONFIG, platform) ||
    GRAPHEME_COUNTED.has(platform) ||
    Object.prototype.hasOwnProperty.call(GRAPHEME_URL_LENGTH, platform)
  );
}

const COMBINING_MARK = /\p{M}/u;
const TAG_START = 0xe0020;
const TAG_END = 0xe007f;

/** Code points that attach to the grapheme before them (UAX #29 Extend/ZWJ/SpacingMark). */
function extendsPrevious(cp: number): boolean {
  return (
    cp === ZWJ ||
    (cp >= TAG_START && cp <= TAG_END) ||
    COMBINING_MARK.test(String.fromCodePoint(cp))
  );
}

/**
 * Number of graphemes in `text`.
 *
 * Not `Intl.Segmenter`, for the reason the emoji rules above are hand-rolled:
 * The MCP tools run these same rules through `post-readiness.ts`, so the composer and the MCP tool
 * reach the same number, where Segmenter and Python's `regex` module could
 * disagree. Covers what post copy contains: emoji clusters (ZWJ sequences,
 * skin tones, flags, keycaps, tag flags), combining accents, CRLF. Hangul
 * jamo sequences and Indic conjuncts are counted per code point, an
 * over-count, so the error only ever refuses early, never lets a post through
 * that Bluesky rejects.
 */
export function graphemeLength(text: string | null | undefined): number {
  const cps = Array.from(text ?? '').map(ch => ch.codePointAt(0) as number);
  let count = 0;
  for (let i = 0; i < cps.length; ) {
    count += 1;
    if (cps[i] === 0x0d && cps[i + 1] === 0x0a) {
      i += 2;
      continue;
    }
    i += Math.max(1, emojiClusterLength(cps, i));
    while (i < cps.length && extendsPrevious(cps[i])) i += 1;
  }
  return count;
}

/**
 * Weighted length of `text` for `platform`.
 *
 * Bluesky counts graphemes (`graphemeLength`); Mastodon graphemes with every
 * link at 23 (`mastodonCountable`). Platforms without any of these configs
 * count code points, which is what every caller assumed all along — so this is
 * safe to use everywhere, not just for X.
 * Note it counts CODE POINTS, not UTF-16 units, so an astral character outside
 * an emoji cluster costs 1 unit rather than JavaScript's 2.
 */
export function weightedLength(platform: string, text: string | null | undefined): number {
  const config = CONFIG[platform];
  const source = text ?? '';

  if (GRAPHEME_COUNTED.has(platform)) {
    return graphemeLength(source);
  }

  const urlLength = GRAPHEME_URL_LENGTH[platform];
  if (urlLength !== undefined) {
    return graphemeLength(mastodonCountable(source, urlLength));
  }

  if (!config) {
    return Array.from(source).length;
  }

  const normalized = source.normalize('NFC');

  // Split around the links: each one is billed at the flat rate, and only the
  // text between them is weighed character by character.
  let weight = 0;
  let cursor = 0;
  URL_REGEX.lastIndex = 0;

  for (let match = URL_REGEX.exec(normalized); match; match = URL_REGEX.exec(normalized)) {
    weight += weighSegment(normalized.slice(cursor, match.index), config);
    weight += config.transformedUrlLength;
    cursor = match.index + match[0].length;
  }
  weight += weighSegment(normalized.slice(cursor), config);

  return weight;
}

/** Weigh a stretch of text known to contain no links. */
function weighSegment(
  segment: string,
  config: { lightRanges: number[][]; defaultWeight: number; lightWeight: number }
): number {
  const cps = Array.from(segment).map(ch => ch.codePointAt(0) as number);
  let weight = 0;

  for (let i = 0; i < cps.length; ) {
    const clusterLength = emojiClusterLength(cps, i);
    if (clusterLength > 0) {
      weight += config.defaultWeight;
      i += clusterLength;
      continue;
    }

    const cp = cps[i];
    const isLight = config.lightRanges.some(([lo, hi]) => cp >= lo && cp <= hi);
    weight += isLight ? config.lightWeight : config.defaultWeight;
    i += 1;
  }

  return weight;
}

/**
 * X's counting constants, as the rules file carries them, for copy that has
 * to state them (the character counter's Twitter page). `undefined` for a
 * platform that counts plain code points or graphemes.
 */
export function countingRules(platform: string):
  | { defaultWeight: number; lightWeight: number; transformedUrlLength: number }
  | undefined {
  const config = CONFIG[platform];
  if (!config) return undefined;
  const { defaultWeight, lightWeight, transformedUrlLength } = config;
  return { defaultWeight, lightWeight, transformedUrlLength };
}
