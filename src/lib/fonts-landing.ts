import localFont from 'next/font/local'

/**
 * The two faces only the landing page needs before its first paint, preloaded
 * on that route alone.
 *
 * `next/font` preloads a face on the routes whose own module graph declares
 * it. These lived in `./fonts`, which the document shell imports, so every page
 * on the site preloaded them (74 KB of high-priority download) to draw text
 * that is on `/`. See the note in `./fonts` and #3332. Import this module from
 * the landing page only; importing it from a layout puts the preloads back on
 * every route under that layout.
 */

// The landing's display face: the hero headline, set heavy and tight. Used
// through `var(--font-plus-jakarta-sans)`, so `variable` has to be on an
// ancestor of the landing.
export const plusJakartaSans = localFont({
  src: '../fonts/plus-jakarta-sans-latin-variable.woff2',
  weight: '200 800',
  style: 'normal',
  display: 'optional',
  preload: true,
  variable: '--font-plus-jakarta-sans',
})

// The landing's body copy is Inter, inherited from <body>. That declaration
// (`inter` in ./fonts) is not preloaded; this one is the same file with the
// preload, and the landing's root sets its `className` so the copy uses it.
export const landingInter = localFont({
  src: '../fonts/inter-latin-variable.woff2',
  weight: '100 900',
  style: 'normal',
  display: 'optional',
  preload: true,
})
