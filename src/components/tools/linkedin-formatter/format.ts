/**
 * LinkedIn post formatting, as plain-text transforms.
 *
 * LinkedIn posts have no rich text. What every "LinkedIn bold" tool does, and
 * what this does, is swap Latin letters for their lookalikes in Unicode's
 * Mathematical Alphanumeric Symbols block, plus combining marks for underline
 * and strikethrough. The feed shows them as typed.
 *
 * Sans-serif alphabets, not the serif ones the font generator leads with: they
 * sit next to LinkedIn's own UI type instead of looking pasted in. The sans and
 * monospace ranges have no "letterlike holes" (those are in the serif italic,
 * script, fraktur and double-struck blocks), so offsets from `fromCodePoint`
 * are exact here. `linkedin-formatter.test.ts` checks every glyph.
 *
 * Not in the client component: the page is a server component and reads
 * nothing from here, but the tests do, and plain modules keep that simple.
 */

import { PLATFORM_TEXT_LIMITS } from '@/lib/platforms/common/text-validations';

export type InlineStyle = 'bold' | 'italic' | 'boldItalic' | 'mono' | 'strike' | 'underline';

const RANGES: Record<'bold' | 'italic' | 'boldItalic' | 'mono', { upper: number; lower: number; digits?: number }> = {
  bold: { upper: 0x1d5d4, lower: 0x1d5ee, digits: 0x1d7ec },
  italic: { upper: 0x1d608, lower: 0x1d622 },
  boldItalic: { upper: 0x1d63c, lower: 0x1d656 },
  mono: { upper: 0x1d670, lower: 0x1d68a, digits: 0x1d7f6 },
};

const STRIKE = '̶';
const UNDERLINE = '̲';

const A = 0x41;
const a = 0x61;
const ZERO = 0x30;

/** Every styled code point back to its plain letter or digit. */
const TO_PLAIN: Map<number, string> = (() => {
  const map = new Map<number, string>();
  for (const r of Object.values(RANGES)) {
    for (let i = 0; i < 26; i++) {
      map.set(r.upper + i, String.fromCharCode(A + i));
      map.set(r.lower + i, String.fromCharCode(a + i));
    }
    if (r.digits !== undefined) {
      for (let i = 0; i < 10; i++) map.set(r.digits + i, String.fromCharCode(ZERO + i));
    }
  }
  return map;
})();

/** Strip every style this tool can apply. Anything else passes through. */
export function toPlain(text: string): string {
  return [...text]
    .filter((c) => c !== STRIKE && c !== UNDERLINE)
    .map((c) => TO_PLAIN.get(c.codePointAt(0)!) ?? c)
    .join('')
    .normalize('NFC');
}

/**
 * Accented letters are decomposed first, so "función" styles as styled "o"
 * plus a combining acute instead of leaving a plain "ó" in a bold word. The
 * tools ship in Spanish too, so this is a common case, not an edge one.
 */
function mapAlphabet(style: keyof typeof RANGES, plain: string): string {
  const r = RANGES[style];
  return [...plain.normalize('NFD')]
    .map((c) => {
      const code = c.codePointAt(0)!;
      if (code >= A && code < A + 26) return String.fromCodePoint(r.upper + code - A);
      if (code >= a && code < a + 26) return String.fromCodePoint(r.lower + code - a);
      if (r.digits !== undefined && code >= ZERO && code < ZERO + 10) {
        return String.fromCodePoint(r.digits + code - ZERO);
      }
      return c;
    })
    .join('');
}

/** A combining mark after every visible character; spaces and breaks stay clean. */
function combine(mark: string, plain: string): string {
  return [...plain].map((c) => (/\s/.test(c) ? c : c + mark)).join('');
}

/** Style a run of text. The run is normalised first, so styles replace rather than stack. */
export function applyInline(style: InlineStyle, text: string): string {
  const plain = toPlain(text);
  if (style === 'strike') return combine(STRIKE, plain);
  if (style === 'underline') return combine(UNDERLINE, plain);
  return mapAlphabet(style, plain);
}

/** True when the run is already entirely in `style`, so the button should undo it. */
export function isStyled(style: InlineStyle, text: string): boolean {
  return /\S/.test(text) && applyInline(style, text) === text;
}

/** Toggle: styled text goes back to plain, anything else takes the style. */
export function toggleInline(style: InlineStyle, text: string): string {
  return isStyled(style, text) ? toPlain(text) : applyInline(style, text);
}

const BULLET = '• ';
const NUMBERED = /^\d+\.\s/;

/**
 * Turn lines into a list, or back. Blank lines are left alone so paragraph
 * breaks survive, and numbering restarts after each one.
 */
export function toggleList(kind: 'bullet' | 'number', block: string): string {
  const lines = block.split('\n');
  const content = lines.filter((l) => l.trim());
  const already = content.length > 0 && content.every((l) => (kind === 'bullet' ? l.startsWith(BULLET) : NUMBERED.test(l)));
  const strip = (l: string) => l.replace(/^• /, '').replace(NUMBERED, '');
  if (already) return lines.map(strip).join('\n');
  let n = 0;
  return lines
    .map((l) => {
      if (!l.trim()) {
        n = 0;
        return l;
      }
      n += 1;
      return (kind === 'bullet' ? BULLET : `${n}. `) + strip(l);
    })
    .join('\n');
}

/** LinkedIn's post limit, from the same platform rules the publisher enforces. */
export const LINKEDIN_POST_LIMIT = PLATFORM_TEXT_LIMITS.linkedin;

/** Characters as a person counts them: one per code point, combining marks included. */
export function countChars(text: string): number {
  return [...text].length;
}

/**
 * Where the feed folds the post behind "see more", approximately.
 *
 * LinkedIn does not publish the rule and it moves with the viewport, so this
 * is a preview aid rather than a promise: the first few lines, or fewer when
 * those lines run long. The page says so next to the preview.
 */
export function foldPost(text: string, device: 'desktop' | 'mobile'): { visible: string; folded: boolean } {
  const maxLines = device === 'desktop' ? 3 : 2;
  const maxChars = device === 'desktop' ? 210 : 140;
  const lines = text.split('\n');
  let visible = lines.slice(0, maxLines).join('\n');
  const chars = [...visible];
  if (chars.length > maxChars) visible = chars.slice(0, maxChars).join('').replace(/\s+\S*$/, '');
  return { visible, folded: countChars(visible) < countChars(text.trimEnd()) };
}
