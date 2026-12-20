import { fontFaceRules, fontStack, type FontFaceSpec } from '@/lib/font-faces'

/**
 * The fonts every page uses, declared inline by the document shell
 * (`html-document.tsx`) rather than through `next/font`, whose stylesheet
 * link was render-blocking (see `./font-faces`).
 *
 * Self-hosted. Do not move these to Google Fonts or `next/font/google`: that
 * downloads the files from Google's CDN at build time with no retry, and a
 * failed fetch failed the whole production build, leaving Cloud Run on the
 * previous revision though nothing about the app was wrong.
 *
 * The files in `public/fonts/` are the ones Google serves: the `latin`
 * subset, which covers every accented character in both locales
 * (`ñ á é í ó ú ü ¿ ¡` all live in U+0000-00FF). Each family is a variable
 * font, one file spanning its whole weight axis. To update one, re-download
 * the `latin` woff2 from the Google Fonts CSS API with a modern browser
 * User-Agent (an old UA gets you ttf), name it after its new hash and update
 * `file` here.
 *
 * Which ones are preloaded is a speed decision, not a styling one. A preload is
 * a high-priority download that competes with the HTML on a slow connection,
 * and with `font-display: optional` a slow connection shows the fallback
 * anyway. Preloading all four on every page (160 KB) held the first paint of
 * the /automate pages back by about 0.8 s on slow 4G (#3332). So the shell
 * preloads only the two faces every public page sets above the fold: IBM Plex
 * (headlines) and JetBrains Mono (eyebrows). Inter and Plus Jakarta carry the
 * landing page and are preloaded there alone (`./fonts-landing`). Before adding
 * a preload here, check the face is above the fold on most routes.
 */

// The body face. Almost all marketing and app copy sets `font-sans` (the
// system stack) over it, so outside the landing page it is a few words above
// the fold: not preloaded here. The landing page preloads it itself.
export const inter: FontFaceSpec = {
  family: 'inter',
  file: 'inter-latin-variable.3100e775e8.woff2',
  weight: '100 900',
  fallback: { ascent: '89.79%', descent: '22.36%', lineGap: '0.0%', sizeAdjust: '107.89%' },
}

export const jetbrainsMono: FontFaceSpec = {
  family: 'jetbrainsMono',
  file: 'jetbrains-mono-latin-variable.18be452724.woff2',
  weight: '100 800',
  fallback: { ascent: '77.57%', descent: '22.82%', lineGap: '0.0%', sizeAdjust: '131.49%' },
}

export const ibmPlexSans: FontFaceSpec = {
  family: 'ibmPlexSans',
  file: 'ibm-plex-sans-latin-variable.e2291e842c.woff2',
  // The old config asked for 400/500/600/700; the variable axis is a superset.
  weight: '100 700',
  fallback: { ascent: '101.35%', descent: '27.19%', lineGap: '0.0%', sizeAdjust: '101.13%' },
}

/** Preloaded on every page: the faces most routes set above the fold. */
export const SHELL_PRELOADED_FONTS: readonly FontFaceSpec[] = [ibmPlexSans, jetbrainsMono]

/** The class `<body>` carries: Inter as the page's face, and the variables Tailwind's `font-mono` and `font-ibm-plex` read. */
export const SHELL_FONT_CLASS = 'antwork-fonts'

/**
 * The shell's inline font CSS. `--font-inter` is deliberately not set: the
 * shell never applied Inter's variable class, so `font-jetbrains` (which reads
 * it) has always fallen back to the inherited face, and setting it now would
 * change those pages.
 */
export const SHELL_FONT_CSS =
  [inter, jetbrainsMono, ibmPlexSans].map(fontFaceRules).join('') +
  `.${SHELL_FONT_CLASS}{font-family:${fontStack(inter)};font-style:normal;` +
  `--font-jetbrains-mono:${fontStack(jetbrainsMono)};--font-ibm-plex-sans:${fontStack(ibmPlexSans)}}`
