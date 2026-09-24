import '@/styles/globals.css'
import type { Metadata } from 'next'
import { headers } from 'next/headers'
import { inter, jetbrainsMono, ibmPlexSans } from '@/lib/fonts'
import { DOM_MUTATION_GUARD_SOURCE } from '@/lib/dom-mutation-guard'

const isDev = process.env.NEXT_PUBLIC_ENV === 'dev' || process.env.NEXT_PUBLIC_ENV === 'stg' || process.env.NODE_ENV === 'development';

export const metadata: Metadata = {
  // Base metadata - locale-specific metadata is handled in [locale]/layout.tsx
  icons: {
    // SVG first for browsers that take it (it stays crisp at any tab density);
    // favicon.ico is the fallback, and now carries the same mark rather than
    // the silhouette it replaced.
    //
    // `?v=shard` is not decoration. The mark changed under the SAME paths, which
    // are served `max-age=31536000, immutable`, so every cache that had the old
    // silhouette kept it — including Google's favicon service. That one is not
    // cosmetic: claude.ai renders a custom connector's icon from
    // `google.com/s2/favicons?domain=antwork.io`, never from the MCP server's
    // own `serverInfo.icons`, so a stale entry there is the logo users see next
    // to "antwork" in their connector list. Bump the token when the mark changes.
    icon: [
      { url: '/logo.svg?v=shard', type: 'image/svg+xml' },
      { url: '/favicon.ico?v=shard', sizes: '32x32' },
    ],
    shortcut: '/favicon.ico?v=shard',
    // A real raster: iOS ignores SVG for the home-screen icon and would have
    // fallen back to a screenshot of the page.
    apple: '/apple-icon.png?v=shard',
  },
  robots: {
    index: !isDev,
    follow: !isDev,
  },
}

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
}

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  // Extract locale from middleware-set header
  // With ISR (not force-static), middleware runs on first request,
  // ensuring headers are available and locale is correctly set
  const headersList = await headers()
  const locale = headersList.get('x-locale') || 'en'
  
  return (
    // `data-scroll-behavior="smooth"` opts back into Next's scroll override.
    // globals.css sets `html { scroll-behavior: smooth }` for in-page anchors;
    // Next 15 silently forced it to `auto` during route transitions so
    // navigation jumped instantly. Next 16 stopped doing that unless this
    // attribute is present, which would make every route change animate-scroll
    // the full page height. See hash-scroll.tsx, which exists because of the
    // same CSS rule.
    <html lang={locale} suppressHydrationWarning data-scroll-behavior="smooth">
      <head>
        {/* First thing in <head> so it is in place before React hydrates. A raw
            <script>, not next/script: that defers to afterInteractive, which is
            after the commits it has to protect. See dom-mutation-guard.ts. */}
        <script dangerouslySetInnerHTML={{ __html: DOM_MUTATION_GUARD_SOURCE }} />
        {/* Theme bootstrap script removed — the AI-first redesign is committed
            cream and there's no dark/light toggle. Stripping this prevents a
            stale `localStorage.theme = 'dark'` from flashing the page black on
            initial paint. */}
        {/* No font preconnects: the fonts are self-hosted out of `src/fonts/`
            and served from our own origin. These pointed at fonts.googleapis.com
            and fonts.gstatic.com, which the browser never contacted even before
            that — `next/font` has always served the files itself. */}
        <link rel="dns-prefetch" href="https://www.googletagmanager.com" />
        <link rel="dns-prefetch" href="https://www.google-analytics.com" />
        <link rel="dns-prefetch" href="https://firebasestorage.googleapis.com" />
      </head>
      <body
        className={`${inter.className} ${jetbrainsMono.variable} ${ibmPlexSans.variable} bg-[#FDFCF9] text-[#1A1A1A]`}
      >
        {children}
      </body>
    </html>
  )
} 