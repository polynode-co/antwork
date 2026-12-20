/**
 * Self-hosted variable fonts, declared as inline CSS instead of `next/font`.
 *
 * `next/font` puts its `@font-face` rules in a stylesheet of their own, a
 * `<link rel="stylesheet">` in every page's <head>. It is about 1 KB, but it is
 * render-blocking: on a phone the first paint waited one more round trip for
 * it, after the HTML had already arrived. On the /automate pages, whose LCP
 * element is the hero's text, that round trip was most of the time between
 * first byte and LCP. The same rules inlined (`FontFaces`) cost a few hundred
 * bytes of HTML and no request.
 *
 * What stays the same as with `next/font`: the files, the family names,
 * `font-display: optional`, the metric-matched Arial fallback for each face
 * (the overrides below are the values `next/font` computed from these files),
 * the CSS variables Tailwind's families read, and which faces are preloaded.
 *
 * The files live in `public/fonts/` with a hash of their content in the name,
 * because `public/` is served with a year-long immutable cache for these
 * extensions (`next.config.mjs`). Replacing a font means a new file and a new
 * name; `font-faces.test.ts` fails when a name does not match its bytes.
 */

export interface FontFaceSpec {
  /** The `font-family` name, also the key of its fallback (`<family> Fallback`). */
  family: string
  /** Under `public/fonts/`, named `<font>.<first 10 hex of its sha256>.woff2`. */
  file: string
  /** The variable font's weight axis, e.g. `100 900`. */
  weight: string
  /** Metric overrides that make Arial take the face's room until it loads. */
  fallback: { ascent: string; descent: string; lineGap: string; sizeAdjust: string }
}

export const FONT_DIR = '/fonts'

export function fontUrl(face: FontFaceSpec): string {
  return `${FONT_DIR}/${face.file}`
}

/** `"inter", "inter Fallback"`: the stack a class or a CSS variable sets. */
export function fontStack(face: FontFaceSpec): string {
  return `"${face.family}", "${face.family} Fallback"`
}

/** The two `@font-face` rules for one face: the file, and its metric-matched fallback. */
export function fontFaceRules(face: FontFaceSpec): string {
  const f = face.fallback
  return (
    `@font-face{font-family:"${face.family}";src:url(${fontUrl(face)}) format("woff2");font-display:optional;font-weight:${face.weight};font-style:normal}` +
    `@font-face{font-family:"${face.family} Fallback";src:local(Arial);ascent-override:${f.ascent};descent-override:${f.descent};line-gap-override:${f.lineGap};size-adjust:${f.sizeAdjust}}`
  )
}
