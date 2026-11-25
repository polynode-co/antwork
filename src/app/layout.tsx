import type { Metadata } from 'next'

// No `import '@/styles/globals.css'` here (#3355). Imported at the root it put a
// render-blocking <link> on every page. The signed-in app imports it in
// `(app)/layout.tsx`; public pages and the 404 inline their share and load the
// full sheet at the first interaction (components/layout/critical-styles.tsx).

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
    // fallen back to a screenshot of the page. Opaque, at the path iOS and
    // logo crawlers request without reading this tag; a transparent one
    // renders on black.
    apple: '/apple-touch-icon.png?v=shard',
  },
  robots: {
    index: !isDev,
    follow: !isDev,
  },
}

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  // No maximumScale: capping zoom at 1 locks out people who need to enlarge
  // text (Lighthouse a11y, meta-viewport). The shared Input and the compose
  // editor are 16px on phones, so iOS does not auto-zoom them on focus, which
  // is what a cap like this is usually there to stop.
}

/**
 * Pass-through on purpose. The document (`<html lang>`, `<head>`, `<body>`) is
 * rendered by `app/[locale]/layout.tsx`, which knows the locale from its params,
 * and by `app/not-found.tsx`. Rendering it here meant reading the locale from a
 * request header, which made every route dynamic and the public pages'
 * `revalidate` inert (#796). See `components/layout/html-document.tsx`.
 *
 * It still has to exist: `not-found.tsx` and `global-error.tsx` sit at the app
 * root, and the icons, robots and viewport below apply sitewide.
 */
export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return children
}
