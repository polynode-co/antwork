import { SHELL_FONT_CLASS, SHELL_FONT_CSS, SHELL_PRELOADED_FONTS } from '@/lib/fonts'
import { FontFaces } from '@/components/layout/font-faces'
import { DOM_MUTATION_GUARD_SOURCE } from '@/lib/dom-mutation-guard'

/**
 * The `<html>` / `<head>` / `<body>` shell every page renders inside.
 *
 * It used to live in `app/layout.tsx`, which read the locale for `lang` from
 * an `x-locale` header the proxy set. Calling `headers()` in the ROOT layout
 * made every route in the app dynamic, so the `revalidate = 3600` on the public
 * pages did nothing (#796). The root layout is now a pass-through, and the two
 * places that render a document call this instead:
 *
 * - `app/[locale]/layout.tsx`, which already has the locale from its params,
 *   so the pages under it can be prerendered per locale.
 * - `app/not-found.tsx`, which replaces `[locale]/layout.tsx` when it renders,
 *   so it has to bring its own document.
 */
export function HtmlDocument({
  locale,
  children,
}: {
  locale: string
  children: React.ReactNode
}) {
  return (
    // `data-scroll-behavior="smooth"` opts back into Next's scroll override.
    // globals.css sets `html { scroll-behavior: smooth }` for in-page anchors;
    // Next 15 silently forced it to `auto` during route transitions so
    // navigation jumped instantly. Next 16 stopped doing that unless this
    // attribute is present, which would make every route change animate-scroll
    // the full page height. See hash-scroll.tsx, which exists because of the
    // same CSS rule.
    <html lang={locale} suppressHydrationWarning data-scroll-behavior="smooth">
      {/* The rule exempts `app/` only; this is the App Router document <head>,
          not a Pages Router page, so `next/head` does not apply. */}
      {/* eslint-disable-next-line @next/next/no-head-element */}
      <head>
        {/* First thing in <head> so it is in place before React hydrates. A raw
            <script>, not next/script: that defers to afterInteractive, which is
            after the commits it has to protect. See dom-mutation-guard.ts. */}
        <script dangerouslySetInnerHTML={{ __html: DOM_MUTATION_GUARD_SOURCE }} />
        {/* Theme bootstrap script removed — the AI-first redesign is committed
            cream and there's no dark/light toggle. Stripping this prevents a
            stale `localStorage.theme = 'dark'` from flashing the page black on
            initial paint. */}
        {/* The fonts' rules inline, so the first paint waits for no stylesheet
            request (src/lib/font-faces.ts). No font preconnects: the files are
            self-hosted in `public/fonts/` and served from our own origin. */}
        <FontFaces id="antwork-fonts" css={SHELL_FONT_CSS} preloads={SHELL_PRELOADED_FONTS} />
        <link rel="dns-prefetch" href="https://firebasestorage.googleapis.com" />
      </head>
      <body className={`${SHELL_FONT_CLASS} bg-[#FDFCF9] text-[#1A1A1A]`}>
        {children}
      </body>
    </html>
  )
}
