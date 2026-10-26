/**
 * The hashtag generator's engine: deterministic, in the browser, no AI.
 *
 * Antwork does not generate text on its servers (the reader's own AI writes
 * through the MCP server), so this does not pretend to. It does the parts a
 * rule can do well:
 *
 *  1. turns the reader's own words into valid tags (no spaces, no
 *     punctuation; both X's and YouTube's help pages say a space or a
 *     punctuation mark ends a hashtag),
 *  2. adds the hand-picked set for any niche the topic names (`niches.ts`),
 *  3. combines the topic with a place and a brand when given,
 *
 * and leaves the count to the platform's own published rule
 * (`hashtag-rules.ts`). Same input, same output, which is what lets
 * `test/unit/hashtag-generator.test.ts` pin it.
 *
 * Server-safe on purpose (no `'use client'`).
 */
import { NICHES, type Niche } from './niches';

export type TagLocale = 'en' | 'es';

export type TagOrigin = 'topic' | 'word' | 'niche' | 'place' | 'brand';

export interface Tag {
  /** Without the `#`, lowercase. Case is applied at display time. */
  tag: string;
  origin: TagOrigin;
}

export interface GenerateInput {
  topic: string;
  place?: string;
  brand?: string;
  /** Niche ids picked by hand, on top of the ones the topic matched. */
  niches?: string[];
  locale: TagLocale;
}

/** Most candidates the generator returns; the reader picks from these. */
export const MAX_CANDIDATES = 20;

const STOPWORDS = new Set([
  // en
  'a', 'an', 'and', 'the', 'of', 'for', 'to', 'in', 'on', 'at', 'with', 'my', 'our', 'your', 'is', 'are', 'from', 'by', 'new',
  // es
  'el', 'la', 'los', 'las', 'un', 'una', 'y', 'de', 'del', 'para', 'en', 'con', 'mi', 'mis', 'tu', 'su', 'nuestro', 'nuestra', 'por', 'al', 'nuevo', 'nueva',
]);

/** Lowercase, accents removed: "Peluquería" → "peluqueria". */
export function fold(text: string): string {
  return text.normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase();
}

/**
 * One phrase as a valid tag body: letters, digits and underscores only.
 * Accents are dropped too. Instagram and X accept them, but a tag typed
 * without them is a different tag, and people type them without.
 */
export function toTag(phrase: string): string {
  return fold(phrase).replace(/[^\p{L}\p{N}_]+/gu, '');
}

/** `#coffeeshop` → `#CoffeeShop`, from the words it was built from when known. */
export function capitalise(tag: Tag, words?: string[]): string {
  if (words && words.length > 1) {
    return words.map((w) => toTag(w)).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join('');
  }
  return tag.tag.charAt(0).toUpperCase() + tag.tag.slice(1);
}

const phrasesOf = (topic: string) =>
  topic
    .split(/[,;\n#]+/)
    .map((p) => p.trim())
    .filter(Boolean);

const wordsOf = (phrase: string) =>
  phrase
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => toTag(w).length >= 3 && !STOPWORDS.has(fold(w)));

/** The niches a topic names, by whole word or phrase, in either language. */
export function matchNiches(topic: string): Niche[] {
  const folded = ` ${fold(topic).replace(/[^\p{L}\p{N}]+/gu, ' ')} `;
  return NICHES.filter((niche) => niche.keywords.some((k) => folded.includes(` ${k} `)));
}

/**
 * Candidate tags for one input, best first: the reader's own phrases, then
 * the niche sets, then place and brand combinations, then single words.
 * Deduplicated, capped at `MAX_CANDIDATES`. An empty topic gives nothing.
 */
export function generateTags(input: GenerateInput): Tag[] {
  const phrases = phrasesOf(input.topic);
  if (phrases.length === 0) return [];

  const out: Tag[] = [];
  const seen = new Set<string>();
  const push = (raw: string, origin: TagOrigin) => {
    const tag = toTag(raw);
    // A one-letter tag is noise.
    if (tag.length < 2 || seen.has(tag)) return;
    seen.add(tag);
    out.push({ tag, origin });
  };

  for (const phrase of phrases) push(phrase, 'topic');

  const picked = new Set(input.niches ?? []);
  const niches = [
    ...matchNiches(input.topic),
    ...NICHES.filter((n) => picked.has(n.id)),
  ];
  for (const niche of niches) {
    for (const tag of niche.tags[input.locale]) push(tag, 'niche');
  }

  const place = input.place?.trim();
  if (place) {
    push(place, 'place');
    push(`${phrases[0]}${place}`, 'place');
  }

  const brand = input.brand?.trim();
  if (brand) push(brand, 'brand');

  for (const phrase of phrases) {
    const words = wordsOf(phrase);
    if (words.length > 1) for (const word of words) push(word, 'word');
  }

  return out.slice(0, MAX_CANDIDATES);
}

/** The words a candidate was built from, for capitalising it, when known. */
export function sourceWords(tag: Tag, input: GenerateInput): string[] | undefined {
  const candidates =
    tag.origin === 'topic' || tag.origin === 'word'
      ? phrasesOf(input.topic)
      : tag.origin === 'place'
        ? [input.place ?? '', `${phrasesOf(input.topic)[0] ?? ''} ${input.place ?? ''}`]
        : tag.origin === 'brand'
          ? [input.brand ?? '']
          : [];
  for (const phrase of candidates) {
    if (toTag(phrase) === tag.tag) return phrase.split(/\s+/).filter(Boolean);
  }
  return undefined;
}

/** The tags as they go into a caption: `#one #two`, space-separated. */
export function formatTags(tags: string[]): string {
  return tags.map((t) => `#${t}`).join(' ');
}
