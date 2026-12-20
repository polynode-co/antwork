import { fontFaceRules, fontStack, type FontFaceSpec } from '@/lib/font-faces'
import { inter } from '@/lib/fonts'

/**
 * The two faces only the landing page needs before its first paint, preloaded
 * on that route alone (`FontFaces` in its page).
 *
 * They used to be declared next to the shell's fonts, so every page on the
 * site preloaded them (74 KB of high-priority download) to draw text that is
 * on `/`. See the note in `./fonts` and #3332. Import this module from the
 * landing page only; importing it from a layout puts the preloads back on
 * every route under that layout.
 */

// The landing's display face: the hero headline, set heavy and tight. Used
// through `var(--font-plus-jakarta-sans)`, which `LANDING_FONT_CLASS` sets.
export const plusJakartaSans: FontFaceSpec = {
  family: 'plusJakartaSans',
  file: 'plus-jakarta-sans-latin-variable.cd8db90cd9.woff2',
  weight: '200 800',
  fallback: { ascent: '98.16%', descent: '20.99%', lineGap: '0.0%', sizeAdjust: '105.75%' },
}

/** Inter (the shell's face, same file and URL) for the copy, Plus Jakarta for the headlines. */
export const LANDING_PRELOADED_FONTS: readonly FontFaceSpec[] = [inter, plusJakartaSans]

/** On the landing page's wrapper: Inter as its face, and the variable its headlines read. */
export const LANDING_FONT_CLASS = 'antwork-fonts-landing'

/** Inter's `@font-face` is already in the shell's CSS on every page; only Plus Jakarta is declared here. */
export const LANDING_FONT_CSS =
  fontFaceRules(plusJakartaSans) +
  `.${LANDING_FONT_CLASS}{font-family:${fontStack(inter)};font-style:normal;--font-plus-jakarta-sans:${fontStack(plusJakartaSans)}}`
