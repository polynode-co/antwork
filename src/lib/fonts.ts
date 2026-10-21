import localFont from 'next/font/local'

/**
 * Self-hosted fonts. Do not move these back to `next/font/google`.
 *
 * `next/font/google` downloads the font files from Google's CDN *at build time*
 * and has no retry. That fetch failing takes the whole production build with it:
 *
 *     src/lib/fonts.ts
 *     `next/font` error:
 *     Failed to fetch `IBM Plex Sans` from Google Fonts.
 *     > Build failed because of webpack errors
 *
 * and a deploy that fails that way leaves Cloud Run serving the previous
 * revision, though nothing about the app is wrong: a third-party CDN blinked
 * during `docker build`.
 *
 * The files in `src/fonts/` are the same ones Google was serving — the `latin`
 * subset, which is what the old config requested and which covers every accented
 * character in both locales (`ñ á é í ó ú ü ¿ ¡` all live in U+0000-00FF).
 *
 * All four families are variable fonts, so each is a single file spanning its
 * whole weight axis rather than one file per weight. Google's own CSS confirms
 * this: requesting IBM Plex Sans at 400/500/600/700 returns four `@font-face`
 * blocks that all point at the *same* woff2.
 *
 * To update a font, re-download the `latin` woff2 from the Google Fonts CSS API
 * with a modern browser User-Agent (an old UA gets you ttf) and replace the file.
 */

export const inter = localFont({
  src: '../fonts/inter-latin-variable.woff2',
  weight: '100 900',
  style: 'normal',
  display: 'optional',
  preload: true,
  variable: '--font-inter',
})

export const jetbrainsMono = localFont({
  src: '../fonts/jetbrains-mono-latin-variable.woff2',
  weight: '100 800',
  style: 'normal',
  display: 'optional',
  preload: true,
  variable: '--font-jetbrains-mono',
})

export const ibmPlexSans = localFont({
  src: '../fonts/ibm-plex-sans-latin-variable.woff2',
  // The old config asked for 400/500/600/700; the variable axis is a superset.
  weight: '100 700',
  style: 'normal',
  display: 'optional',
  preload: true,
  variable: '--font-ibm-plex-sans',
})

// The landing's display face: the hero headline, set heavy and tight.
export const plusJakartaSans = localFont({
  src: '../fonts/plus-jakarta-sans-latin-variable.woff2',
  weight: '200 800',
  style: 'normal',
  display: 'optional',
  preload: true,
  variable: '--font-plus-jakarta-sans',
})
