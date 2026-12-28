import path from 'path';
import fs from 'fs';
import createNextIntlPlugin from 'next-intl/plugin';
import createMDX from '@next/mdx';
import { withPostHogConfig } from '@posthog/nextjs-config';

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');

// Blog posts retired from search (2026-09-28). One list, also read by
// src/lib/blog-retired.ts and next-sitemap.config.js. `merged` becomes 301s here;
// `noindex` posts stay served and are handled in page metadata and the sitemap.
const retiredBlog = JSON.parse(
  fs.readFileSync(path.join(process.cwd(), 'content', 'blog', 'retired.json'), 'utf8')
);
const blogMergeRedirects = ['en', 'es'].flatMap((locale) =>
  Object.entries(retiredBlog[locale]?.merged ?? {}).flatMap(([from, to]) =>
    locale === 'en'
      ? [
          { source: `/blog/${from}`, destination: `/blog/${to}`, permanent: true },
          { source: `/en/blog/${from}`, destination: `/blog/${to}`, permanent: true },
        ]
      : [{ source: `/${locale}/blog/${from}`, destination: `/${locale}/blog/${to}`, permanent: true }]
  )
);

// Plugins are named as strings, not imported functions. Turbopack requires the loader's
// options to be serializable, and a function reference is not — passing imports here makes
// `next dev --turbo` fail to start. `@next/mdx`'s own loader resolves these names at
// compile time (see mdx-js-loader.js `importPlugin`), so webpack builds behave identically.
// Keep `@next/mdx` on the same major as `next`: a v16 plugin emits Next-16-shaped
// turbopack rules that Next 15 rejects outright.
const withMDX = createMDX({
  extension: /\.mdx?$/,
  options: {
    remarkPlugins: [['remark-gfm', {}]],
    rehypePlugins: [
      ['rehype-slug', {}],
      [
        'rehype-pretty-code',
        {
          theme: 'github-dark',
          keepBackground: false, // Use custom colors from Tailwind
        },
      ],
      [
        'rehype-autolink-headings',
        {
          behavior: 'wrap',
          properties: {
            className: ['anchor-link'],
          },
        },
      ],
    ],
  },
});

// The published product video, as `/demo.mp4` resolves it.
//
// Kept in step with `DEMO_VIDEO_SRC` in src/components/landing/ai-native/
// demo-video.ts by test/unit/demo-video-link.test.ts — this file is .mjs and
// cannot import the TypeScript one, so a test holds the two together.
const DEMO_VIDEO_OBJECT = 'landing%2Fproduct-video-2026-09.mp4'
const DEMO_VIDEO_BUCKET =
  process.env.NEXT_PUBLIC_ENV === 'prd'
    ? 'antwork-app-prd-01.firebasestorage.app'
    : 'antwork-app-dev-01.firebasestorage.app'
const DEMO_VIDEO_URL = `https://firebasestorage.googleapis.com/v0/b/${DEMO_VIDEO_BUCKET}/o/${DEMO_VIDEO_OBJECT}?alt=media`

// Blog slugs that exist in English and have no Spanish post under the same
// slug (#3260). A visitor with an es cookie or browser was locale-redirected
// from `/blog/<slug>` to `/es/blog/<slug>` and got a 404; the proxy serves these
// in English instead (`src/lib/blog-locale.ts`). Read here, at build time,
// because the proxy cannot glob the content folder.
const blogSlugs = (locale) =>
  fs
    .readdirSync(path.join(process.cwd(), 'content', 'blog', locale))
    .filter((file) => file.endsWith('.mdx'))
    .map((file) => file.replace(/\.mdx$/, ''));
const blogEsSlugs = new Set(blogSlugs('es'));
const BLOG_EN_ONLY_SLUGS = blogSlugs('en').filter((slug) => !blogEsSlugs.has(slug)).join(',');

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Enable standalone output for Docker builds
  output: 'standalone',

  // Inlined at build time where it is read (only `src/lib/blog-locale.ts`).
  env: {
    BLOG_EN_ONLY_SLUGS,
  },

  // Version-skew protection. With a deployment id, a client navigation whose
  // RSC response comes from another build becomes a full reload, and every
  // static asset URL carries `?dpl=<id>` so no cache can hand a tab a chunk
  // from the wrong build. `COMMIT_SHA` is already passed into the Docker build
  // by Cloud Build (Dockerfile, the infrastructure repo) for source maps, so one
  // value names both. Unset locally, where it is a no-op. A tab that already
  // holds a prefetched route from the old build can still fail on a chunk; the
  // error boundaries reload once for that (src/lib/stale-deploy.ts).
  deploymentId: process.env.COMMIT_SHA || undefined,

  // Type-checking runs as a dedicated parallel `verify` step in Cloud Build
  // (the infrastructure repo), which gates the Cloud Run deploy. Running it again here
  // would repeat ~69s of work serially inside the image build for no extra safety.
  // Locally, use `npm run type-check` / `npm run lint`.
  //
  // The `eslint` key is GONE, not merely unset: Next 16 removed both `next lint`
  // and this option, and `next build` no longer runs ESLint at all. Linting is
  // `eslint .` (flat config in eslint.config.mjs), run by the same verify step.
  typescript: { ignoreBuildErrors: true },

  // Optimize performance
  // NOTE: `swcMinify` was removed here — SWC minification is unconditional from
  // 15 onward and the option is no longer recognised.
  compress: true,
  poweredByHeader: false,

  // Browser source maps, needed for de-minified stack traces in PostHog Error Tracking.
  //
  // Driven by the same signal as the upload below (see `withSourceMaps`) so the two can
  // never disagree — generating maps nobody uploads just grows the image, and asking for
  // an upload with no maps generated fails the build.
  //
  // Emitting them is safe here only because `deleteAfterUpload` removes them once PostHog
  // has them. Next serves .next/static/**/*.js.map publicly, so leaving them in place would
  // ship the app's source to every visitor.
  productionBrowserSourceMaps: Boolean(process.env.POSTHOG_CLI_API_KEY),
  
  // Optimize React for production
  reactStrictMode: true,
  
  // Packages kept out of the server bundle and required at runtime instead.
  // Was `experimental.serverComponentsExternalPackages` on 14.x — stable and
  // renamed in 15.
  serverExternalPackages: ['firebase-admin', '@google-cloud/tasks', 'sharp', 'pdf-to-png-converter', '@napi-rs/canvas', 'pdfjs-dist'],

  turbopack: {
    rules: {
      // `import css from '@/styles/globals.css?critical'`: the public pages'
      // share of the stylesheet as a string, inlined in their <head> so the
      // first paint does not wait for the full sheet (#3355). See
      // scripts/critical-css/loader.cjs and src/components/layout/critical-styles.tsx.
      // `?critical-automate`: the /automate pages' smaller share.
      '*.css': [
        {
          condition: { query: '?critical' },
          loaders: [{ loader: path.join(process.cwd(), 'scripts', 'critical-css', 'loader.cjs'), options: { scope: 'public' } }],
          as: '*.js',
        },
        {
          condition: { query: '?critical-automate' },
          loaders: [{ loader: path.join(process.cwd(), 'scripts', 'critical-css', 'loader.cjs'), options: { scope: 'automate' } }],
          as: '*.js',
        },
      ],
    },
  },

  experimental: {
    // Never write ISR results to disk. Cloud Run's filesystem is memory, so
    // since #1461 made routes static, every regenerated page and every cached
    // 404 for a probed `blog/[slug]` / `compare/[slug]` (~1.8 MB each) stayed
    // resident until the instance died. Build-time pages are still read from the image;
    // regenerated ones live in Next's in-memory LRU (`cacheMaxMemorySize`,
    // 50 MB). Also keeps the `/_next/image` cache off disk.
    isrFlushToDisk: false,
    // Load each route's modules on its first request, not all of them at start
    // (#3478). With this on (Next's default), the server opens its port and then
    // requires every one of the ~440 routes in the background, which blocks
    // the event loop. On a 1-vCPU instance with `cpu_idle` that work only gets
    // CPU while a request is in flight, so every request in a new instance's
    // first seconds waited for it, static files included, and all finished
    // together. Locally, a static file right after start went from ~775 ms to
    // ~58 ms. Also keeps unused routes out of memory.
    preloadEntriesOnStart: false,
    // NOTE: `instrumentationHook` was removed from here. From 15 onward
    // src/instrumentation.ts is picked up automatically and the flag is no
    // longer recognised — leaving it in produces an unknown-option warning.
    // Optimize package imports for faster builds and smaller bundles
    // Only list packages that are (a) real and (b) actually imported — entries
    // for absent packages are silently ignored, which hides typos.
    optimizePackageImports: [
      'lucide-react',
      '@radix-ui/react-avatar',
      '@radix-ui/react-dialog',
      '@radix-ui/react-dropdown-menu',
      '@radix-ui/react-select',
      '@radix-ui/react-tabs',
      '@radix-ui/react-tooltip',
      'framer-motion',
      'recharts',
      'date-fns',
    ],
    // Optimize CSS loading
    optimizeCss: true,
  },
  
  // Compiler optimizations
  // Note: removeConsole only works in production builds (not with Turbopack dev mode)
  // Only include compiler config in production to avoid Turbopack compatibility issues
  ...(process.env.NODE_ENV === 'production' && {
    compiler: {
      removeConsole: {
        exclude: ['error', 'warn'],
      },
    },
  }),

  // No `webpack` config. Next 16 runs Turbopack for BOTH `next dev` and
  // `next build`, so a webpack function is dead code unless someone passes
  // `--webpack`. The one this replaced set an `@` alias (tsconfig `paths`
  // already covers it), `resolve.fallback` stubs for ~14 Node builtins, and
  // next-intl warning suppression. A full Turbopack build with it removed
  // compiles all 132 pages, so none of it was load-bearing — and leaving inert
  // config that looks live is how you get someone "fixing" a file that never runs.

  
  // Firebase Auth's handler, served from our own origin (#185). On antwork.io
  // and dev.antwork.io the browser config names the page's own host as its
  // `authDomain` (`SAME_ORIGIN_AUTH_HOSTS` in src/lib/config.ts), so the Google
  // sign-in popup opens `/__/auth/handler` here instead of on firebaseapp.com,
  // and the state the handler keeps while Google is open stays first-party in
  // browsers that partition storage (every iOS browser). `/api/firebase-auth`
  // proxies those paths to the project's own handler, as Firebase's guide on
  // redirect sign-in in storage-partitioned browsers describes. A route rather
  // than an external rewrite, which answers a bare 500 the first time the
  // connection fails (#437; `src/lib/firebase-auth-helper.ts`). `beforeFiles`,
  // so no page route can shadow them; `src/proxy.ts` leaves `/__/` alone.
  async rewrites() {
    const firebaseProject =
      process.env.NEXT_PUBLIC_PROJECT_ID ||
      (process.env.NEXT_PUBLIC_ENV === 'prd' ? 'antwork-app-prd-01' : 'antwork-app-dev-01')
    const firebaseHandler = `https://${firebaseProject}.firebaseapp.com`
    return {
      beforeFiles: [
        { source: '/__/auth/:path*', destination: '/api/firebase-auth/:path*' },
        { source: '/__/firebase/init.json', destination: `${firebaseHandler}/__/firebase/init.json` },
      ],
    }
  },

  // Add HTTP headers for performance
  // Only apply aggressive caching in production (prd) to allow hot reloading in dev/stg
  async headers() {
    // CORS for `/api/v1/*`, for a partner app that calls the API from a
    // browser frame: its origin is `API_V1_BROWSER_ORIGIN`, a build argument
    // (headers are fixed when the app is built), and unset means no CORS.
    // Static headers here, not `proxy.ts`: the proxy buffers request bodies up
    // to 10MB and would truncate media uploads. Next answers the preflight
    // `OPTIONS` itself and these headers ride on it. Safe because `/api/v1`
    // authenticates by bearer token only, never by cookie; one origin, because
    // the header takes one.
    const API_V1_BROWSER_ORIGIN = /^https:\/\/[a-z0-9.-]+$/i.test(process.env.API_V1_BROWSER_ORIGIN ?? '')
      ? process.env.API_V1_BROWSER_ORIGIN
      : '';
    const apiV1Cors = API_V1_BROWSER_ORIGIN
      ? [
          {
            source: '/api/v1/:path*',
            headers: [
              { key: 'Access-Control-Allow-Origin', value: API_V1_BROWSER_ORIGIN },
              { key: 'Access-Control-Allow-Methods', value: 'GET, POST, PUT, PATCH, DELETE, OPTIONS' },
              { key: 'Access-Control-Allow-Headers', value: 'Authorization, Content-Type, Idempotency-Key' },
              { key: 'Access-Control-Expose-Headers', value: 'X-RateLimit-Limit, X-RateLimit-Remaining, X-RateLimit-Reset, Retry-After' },
              { key: 'Access-Control-Max-Age', value: '600' },
            ],
          },
        ]
      : [];

    // Disable aggressive caching in dev/stg/local development
    const isDev = process.env.NEXT_PUBLIC_ENV === 'dev' || 
                  process.env.NEXT_PUBLIC_ENV === 'stg' || 
                  process.env.NODE_ENV === 'development';
    const isProduction = process.env.NEXT_PUBLIC_ENV === 'prd';
    
    return [
      ...apiV1Cors,
      {
        // Baseline security headers on every response (defense-in-depth).
        source: '/:path*',
        headers: [
          {
            key: 'Strict-Transport-Security',
            value: 'max-age=31536000; includeSubDomains',
          },
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=(), browsing-topics=()',
          },
        ],
      },
      {
        // woff2: the fonts in public/fonts/, whose names carry a hash of
        // their content (src/lib/font-faces.ts).
        source: '/:all*(svg|jpg|jpeg|png|webp|gif|ico|woff2)',
        headers: [
          {
            key: 'Cache-Control',
            value: isProduction
              ? 'public, max-age=31536000, immutable'
              : 'public, max-age=0, must-revalidate',
          },
        ],
      },
      {
        // Build assets and optimized images are crawlable (robots.txt lets
        // Googlebot fetch them to render pages) but are not pages to index.
        // A crawlable URL with no noindex can be listed on its own, old
        // `?dpl=` chunk URLs included (#3502).
        source: '/_next/static/:path*',
        headers: [{ key: 'X-Robots-Tag', value: 'noindex' }],
      },
      {
        source: '/_next/image',
        headers: [{ key: 'X-Robots-Tag', value: 'noindex' }],
      },
      {
        // The share images (og:image). Crawlable for the same reason, and
        // for link-preview bots; an image, not a page.
        source: '/api/og',
        headers: [{ key: 'X-Robots-Tag', value: 'noindex' }],
      },
      {
        source: '/_next/static/:path*',
        headers: [
          {
            key: 'Cache-Control',
            value: isProduction 
              ? 'public, max-age=31536000, immutable'
              : 'no-cache, no-store, must-revalidate',
          },
        ],
      },
      {
        source: '/api/:path*',
        headers: [
          {
            key: 'Cache-Control',
            value: 'no-store, max-age=0',
          },
        ],
      },
    ];
  },
  
  // Redirects for renamed routes
  async redirects() {
    return [
      // The ChatGPT listicle was published as `chatgpt-apps-social-media` on
      // 2026-10-13 and renamed the same day: OpenAI now calls ChatGPT apps
      // plugins (developers.openai.com/apps-sdk is titled "Plugins"), and US
      // searches for `chatgpt plugins` rose from 720/mo to 3,600/mo by August
      // 2026 while `best chatgpt apps` fell. Permanent, so any link or crawl of
      // the first slug consolidates on the new one.
      {
        source: '/compare/chatgpt-apps-social-media',
        destination: '/compare/chatgpt-plugins-social-media',
        permanent: true,
      },
      {
        source: '/:locale(en|es)/compare/chatgpt-apps-social-media',
        destination: '/:locale/compare/chatgpt-plugins-social-media',
        permanent: true,
      },
      // A short, stable link to the product video, for anywhere off this site:
      // a press kit, a directory listing, a post that wants the file itself.
      //
      // The object it points at is versioned by name and served immutable, so
      // its own URL can never be reused for a different cut. This alias is what
      // absorbs that: re-cut the video, change the name here, and every place
      // that ever published antwork.io/demo.mp4 follows.
      //
      // Temporary (307) for exactly that reason. A 301 is cached by browsers
      // and intermediaries more or less forever, which would pin the alias to
      // today's cut in the one place we cannot clear.
      {
        source: '/demo.mp4',
        destination: DEMO_VIDEO_URL,
        permanent: false,
      },
      // `/tools/best-time-to-post/x` -> `/twitter` (2026-09-02). The slug
      // tracked the rename, but the search demand did not: "best time to post
      // on twitter" runs ~1,000/mo in the US against ~590 for "...on x". The
      // page targets both names; the URL now carries the one people type.
      //
      // Both locale forms, `/tools/...` and `/es/tools/...`, were public URLs,
      // so this has to keep resolving rather than 404.
      {
        source: '/tools/best-time-to-post/x',
        destination: '/tools/best-time-to-post/twitter',
        permanent: true,
      },
      {
        source: '/:locale(en|es)/tools/best-time-to-post/x',
        destination: '/:locale/tools/best-time-to-post/twitter',
        permanent: true,
      },
      // The installer-page lineage, all of it now landing on /automate.
      //
      // /connect-ai was the original, /connect replaced it, and /connect is
      // retired here (2026-08-29). The funnel goes to signup and then to the
      // workspace connections tab, which is members-only, so there is no public
      // page whose job is "connect your AI" any more. /automate is the heir:
      // same question, same client grid, and its CTA goes to signup.
      //
      // These URLs can still be reached from old links, bookmarks and earlier
      // emails. Each hop below points at
      // the destination directly rather than chaining through the last name.
      {
        source: '/connect',
        destination: '/automate',
        permanent: true,
      },
      {
        source: '/:locale(en|es)/connect',
        destination: '/:locale/automate',
        permanent: true,
      },
      {
        source: '/connect-ai',
        destination: '/automate',
        permanent: true,
      },
      {
        source: '/:locale(en|es)/connect-ai',
        destination: '/:locale/automate',
        permanent: true,
      },
      // `/skills` moved into the docs section 2026-09-01. It is reference
      // material — an install block, what the plugin contains, four questions —
      // and it was in neither the header nor the docs it belongs to.
      //
      // The URL has to keep resolving: it is the landing target for the
      // registry listings (ClawHub, PulseMCP, mcpservers.org, the official MCP
      // registry), and those entries are not ours to edit.
      {
        source: '/skills',
        destination: '/docs/skills',
        permanent: true,
      },
      {
        source: '/:locale(en|es)/skills',
        destination: '/:locale/docs/skills',
        permanent: true,
      },
      // `/docs/mcp/<client>` retired 2026-08-31. Eight URLs generated from
      // MCP_CLIENTS that answered "how do I connect <client>" — which is what
      // `/automate/<client>` answers, off the same array, with a fuller page.
      // The two blocks the docs page had and the automate hub did not (server
      // details, the three common failures) moved there before these went.
      //
      // Live in the wild: both welcome-email templates linked all eight in
      // both locales since they were written. Those now point at
      // `/automate/<client>` directly — and the Spanish template links the
      // Spanish page for the first time; it had always sent Spanish readers to
      // the English URL.
      //
      // Enumerated rather than `:client`, because `/docs/mcp` grew real children
      // afterwards. A catch-all here sent `/docs/mcp/tools` to `/automate/tools`,
      // which is not a client and 404s — a redirect that eats its own section's
      // new pages, silently, the moment someone adds one. These eight ids are
      // the only ones that ever existed, so anything else under `/docs/mcp/` is
      // either a real page or a genuine 404.
      // claude-desktop's hub is /automate/claude (see the rename below); sent
      // there directly rather than through a second hop.
      {
        source: '/docs/mcp/claude-desktop',
        destination: '/automate/claude',
        permanent: true,
      },
      {
        source: '/:locale(en|es)/docs/mcp/claude-desktop',
        destination: '/:locale/automate/claude',
        permanent: true,
      },
      {
        source: '/docs/mcp/:client(chatgpt|claude-code|openclaw|cursor|vscode|gemini-cli)',
        destination: '/automate/:client',
        permanent: true,
      },
      {
        source: '/:locale(en|es)/docs/mcp/:client(chatgpt|claude-code|openclaw|cursor|vscode|gemini-cli)',
        destination: '/:locale/automate/:client',
        permanent: true,
      },
      // Windsurf -> Codex, 2026-10-09. Windsurf's hub was retired on demand:
      // "windsurf mcp" fell from 260/mo to 20 (US, DataForSEO), while "codex mcp" holds
      // ~1,600/mo. Windsurf still installs (MCP_CLIENTS, the
      // install panel), so its URLs go to the server reference, not to a
      // different app's page.
      { source: '/docs/mcp/windsurf', destination: '/docs/mcp', permanent: true },
      { source: '/:locale(en|es)/docs/mcp/windsurf', destination: '/:locale/docs/mcp', permanent: true },
      { source: '/automate/windsurf/:platform*', destination: '/docs/mcp', permanent: true },
      { source: '/:locale(en|es)/automate/windsurf/:platform*', destination: '/:locale/docs/mcp', permanent: true },
      // `/automate/<client>/<platform>` cut from the full cross product to the pairs with
      // search demand, 2026-09-08, and grown since (`AUTOMATION_LEAF_PAGES`
      // in src/lib/automation-pages.ts carries the numbers).
      //
      // The cross product split real, commercial demand for queries like "connect claude to
      // linkedin" across pages too thin to win any of it. The pairs a keyword actually names
      // keep a page; the rest fold
      // into the client hub, which answers the same question and carries that
      // client's install steps.
      //
      // Both segments enumerated, same lesson as the block above: an open
      // `:platform` would swallow every future child of `/automate/<client>/`
      // and redirect it to the parent the moment someone adds one. Redirects
      // run before routing, so a pair that gains a leaf MUST leave its group
      // here or its page is unreachable.
      //
      // Permanent (308): a temporary redirect passes no consolidation signal,
      // which was the point of the cut.
      {
        source:
          '/automate/:client(openclaw|cursor|vscode|codex|gemini-cli|hermes|grok|muse|grok-bot|openai-dots|claude-duet|n8n|make|zapier|perplexity|le-chat|gemini|antigravity)/:platform(linkedin|x|instagram|threads|tiktok|youtube|facebook|pinterest|bluesky|discord|mastodon|telegram|google_business|slack)',
        destination: '/automate/:client',
        permanent: true,
      },
      {
        source:
          '/:locale(en|es)/automate/:client(openclaw|cursor|vscode|codex|gemini-cli|hermes|grok|muse|grok-bot|openai-dots|claude-duet|n8n|make|zapier|perplexity|le-chat|gemini|antigravity)/:platform(linkedin|x|instagram|threads|tiktok|youtube|facebook|pinterest|bluesky|discord|mastodon|telegram|google_business|slack)',
        destination: '/:locale/automate/:client',
        permanent: true,
      },
      // Claude Code keeps a leaf for LinkedIn and Instagram (2026-10-23) and X
      // (2026-11-10), so
      // its group lists every other platform, on the rule above.
      {
        source: '/automate/:client(claude-code)/:platform(threads|tiktok|youtube|facebook|pinterest|bluesky|discord|mastodon|telegram|google_business|slack)',
        destination: '/automate/:client',
        permanent: true,
      },
      {
        source: '/:locale(en|es)/automate/:client(claude-code)/:platform(threads|tiktok|youtube|facebook|pinterest|bluesky|discord|mastodon|telegram|google_business|slack)',
        destination: '/:locale/automate/:client',
        permanent: true,
      },
      // claude-desktop -> claude, 2026-10-09. The connector is the same in
      // claude.ai, the desktop app and mobile, and people ask how to get
      // "Claude" to post; the client id stays `claude-desktop` everywhere
      // else (AUTOMATION_URL_SLUGS in src/lib/automation-pages.ts).
      //
      // Load-bearing: external links point at /automate/claude-desktop/... Each
      // old URL goes to its successor in one hop, and Next keeps the query
      // string, so a `utm_source` on those links still attributes.
      //
      // Leaf pairs move to their new leaf; every other platform goes straight
      // to the new hub rather than chaining through the old one.
      {
        source: '/automate/claude-desktop',
        destination: '/automate/claude',
        permanent: true,
      },
      {
        source: '/:locale(en|es)/automate/claude-desktop',
        destination: '/:locale/automate/claude',
        permanent: true,
      },
      {
        source: '/automate/claude-desktop/:platform(linkedin|instagram|facebook|tiktok|youtube|x)',
        destination: '/automate/claude/:platform',
        permanent: true,
      },
      {
        source: '/:locale(en|es)/automate/claude-desktop/:platform(linkedin|instagram|facebook|tiktok|youtube|x)',
        destination: '/:locale/automate/claude/:platform',
        permanent: true,
      },
      // claude and chatgpt each exclude the pairs that keep a page. Redirects
      // run before routing: a pair that gains a leaf MUST leave these groups.
      {
        source: '/automate/:client(claude|claude-desktop)/:platform(threads|pinterest|bluesky|discord|mastodon|telegram|google_business|slack)',
        destination: '/automate/claude',
        permanent: true,
      },
      {
        source: '/:locale(en|es)/automate/:client(claude|claude-desktop)/:platform(threads|pinterest|bluesky|discord|mastodon|telegram|google_business|slack)',
        destination: '/:locale/automate/claude',
        permanent: true,
      },
      {
        source: '/automate/chatgpt/:platform(threads|youtube|pinterest|bluesky|discord|mastodon|telegram|google_business|slack)',
        destination: '/automate/chatgpt',
        permanent: true,
      },
      {
        source: '/:locale(en|es)/automate/chatgpt/:platform(threads|youtube|pinterest|bluesky|discord|mastodon|telegram|google_business|slack)',
        destination: '/:locale/automate/chatgpt',
        permanent: true,
      },
      // The /features cluster, every URL one hop from its destination. The en
      // and es rules are spelled out instead of /:locale/...: next-intl strips
      // /en with a second redirect, and /es/#x bounces through /es/ -> /es.
      //
      // Retired 2026-08-13: connect-your-ai (connecting an AI is the setup
      // step, not a feature), media (folded into drafting) and the /features
      // index (the landing grid is the list). brand-dna went the same day: the
      // extraction pipeline it described no longer exists.
      //
      // The last five pages folded 2026-10-26. Each goes to the page that answers what it
      // was about:
      // - ai-content: Antwork does not write the posts, your AI does, which is
      //   what /automate is about (its one query with search volume is "ai posting").
      // - analytics: the metrics are the MCP tool get_performance, listed in
      //   the catalogue.
      // - scheduling: the landing's "how it works" is the draft-schedule loop.
      // - voice-profiles: there is no stored profile; the landing's drafting
      //   section shows voice read from each account's recent posts. brand-dna
      //   used to point here and now goes there directly.
      // - workspaces: unlimited workspaces, free members and per-account
      //   billing are pricing facts.
      ...[
        ['/features', '/#features'],
        ['/features/connect-your-ai', '/automate'],
        ['/features/media', '/automate'],
        ['/features/brand-dna', '/#features'],
        ['/features/ai-content', '/automate'],
        ['/features/analytics', '/docs/mcp/tools'],
        ['/features/scheduling', '/#how-it-works'],
        ['/features/voice-profiles', '/#features'],
        ['/features/workspaces', '/pricing'],
      ].flatMap(([from, to]) => [
        { source: from, destination: to, permanent: true },
        { source: `/en${from}`, destination: to, permanent: true },
        { source: `/es${from}`, destination: to.startsWith('/#') ? `/es${to.slice(1)}` : `/es${to}`, permanent: true },
      ]),
      // mcp-apps removed 2026-10-16 (#1843): Antwork renders no panels in the
      // chat any more. Tools answer in text and link into the web app, which
      // /docs/mcp describes.
      {
        source: '/features/mcp-apps',
        destination: '/docs/mcp',
        permanent: true,
      },
      {
        source: '/:locale(en|es)/features/mcp-apps',
        destination: '/:locale/docs/mcp',
        permanent: true,
      },
      // Solutions merged 2026-08-20. Five audience pages shared one template and
      // restated each other. Community managers do the same job as
      // agencies (accounts that belong to someone else), and startups have the
      // same problem as any small company (social is nobody's main job). Both
      // vocabularies survive in the copy and FAQs of the pages that absorbed them.
      // The /solutions index is gone: it was a hub with three cards and no
      // content of its own, and the landing section at /#use-cases now does
      // that job in the page people actually land on. Same move as /features.
      // The /solutions pages are gone too (2026-10-21): their audiences are not the ones the
      // landing leads with. Every /solutions URL, including the older
      // community-managers and startups ones, goes straight to the landing's
      // "Who it's for", so nothing chains.
      {
        source: '/solutions/:path*',
        destination: '/#who-its-for',
        permanent: true,
      },
      {
        source: '/:locale(en|es)/solutions/:path*',
        destination: '/:locale/#who-its-for',
        permanent: true,
      },
      {
        source: '/platforms',
        destination: '/socials',
        permanent: true,
      },
      {
        source: '/platforms/:platform',
        destination: '/socials/:platform',
        permanent: true,
      },
      {
        source: '/:locale(en|es)/platforms',
        destination: '/:locale/socials',
        permanent: true,
      },
      {
        source: '/:locale(en|es)/platforms/:platform',
        destination: '/:locale/socials/:platform',
        permanent: true,
      },
      // Blog slug renames (2026-02-16)
      {
        source: '/blog/social-media-management-pricing-the-value-of-ai-for-on',
        destination: '/blog/decoding-social-media-management-pricing',
        permanent: true,
      },
      {
        source: '/blog/free-ai-social-media-post-generators-the-hidden-costs-of',
        destination: '/blog',
        permanent: true,
      },
      {
        source: '/:locale(en|es)/blog/las-mejores-herramientas-de-gestion-de-redes-sociales-con',
        destination: '/:locale/blog/las-mejores-alternativas-a-hootsuite-con-ia-para-contenido',
        permanent: true,
      },
      {
        source: '/:locale(en|es)/blog/las-redes-sociales-mas-utilizadas-en-20242025-guia-para',
        destination: '/:locale/blog/las-redes-sociales-mas-utilizadas-en-20242025-guia',
        permanent: true,
      },
      {
        source: '/:locale(en|es)/blog/las-redes-sociales-mas-utilizadas',
        destination: '/:locale/blog/las-redes-sociales-mas-utilizadas-en-20242025-guia',
        permanent: true,
      },
      // Content consolidation redirects (2026-03-04)
      // Spanish merges
      {
        source: '/:locale(en|es)/blog/gestion-redes-sociales-ia-empresas-automatizacion',
        destination: '/:locale/blog',
        permanent: true,
      },
      {
        source: '/:locale(en|es)/blog/las-mejores-herramientas-de-gestion-de-redes-sociales-con-ia',
        destination: '/:locale/blog/las-mejores-alternativas-a-hootsuite-con-ia-para-contenido',
        permanent: true,
      },
      {
        source: '/:locale(en|es)/blog/ia-y-voz-de-marca-en-la-gestion-redes-sociales',
        destination: '/:locale/blog/ia-para-crear-contenido-de-redes-sociales-on-brand-guia',
        permanent: true,
      },
      // English merges
      {
        source: '/blog/ai-social-media-content-generators-for-on-brand-posts',
        destination: '/blog',
        permanent: true,
      },
      {
        source: '/blog/ai-powered-social-media-management-tips',
        destination: '/blog/ai-social-media-management-for-small-business-antwork',
        permanent: true,
      },
      {
        source: '/blog/free-ai-social-media-post-generators-the-hidden-costs',
        destination: '/blog',
        permanent: true,
      },
      {
        source: '/blog/ai-social-media-content-editor-on-brand',
        destination: '/blog/best-ai-social-media-content-management-tools-2026',
        permanent: true,
      },
      // Blog retirement (2026-09-28): merges generated from content/blog/retired.json.
      // Kept apart from the redirects above so edits to the automate/other blocks
      // cannot collide with it. Destinations above that pointed at a now-retired
      // post were retargeted in the same change (see blog-retired.test.ts).
      ...blogMergeRedirects,
      // Was a 404; the post was removed without a redirect.
      {
        source: '/es/blog/mcp-vs-apis-tradicionales-nuevo-protocolo-ia-redes-sociales',
        destination: '/es/blog',
        permanent: true,
      },
      // Old blog posts and external backlinks still point at the pre-pivot URLs.
      //
      // /signup used to land on /connect, an install-instructions page with no
      // way to create an account on it. It is the one URL in this file whose
      // visitor has already stated the intent the whole funnel is built around,
      // and it was the only one not being sent to signup.
      {
        source: '/signup',
        destination: '/login',
        permanent: true,
      },
      {
        source: '/:locale(en|es)/signup',
        destination: '/:locale/login',
        permanent: true,
      },
      // Was a two-hop chain through /features/connect-your-ai.
      {
        source: '/features/ai-agent',
        destination: '/automate',
        permanent: true,
      },
      {
        source: '/:locale(en|es)/features/ai-agent',
        destination: '/:locale/automate',
        permanent: true,
      },
      // Blog tag archives removed (2026-08-12): thin, half of them orphaned, and
      // their locale-mirrored hreflang pointed at pages that never existed.
      // Consolidate the archive URLs into the journal index.
      {
        source: '/blog/tags/:tag',
        destination: '/blog',
        permanent: true,
      },
      {
        source: '/:locale(en|es)/blog/tags/:tag',
        destination: '/:locale/blog',
        permanent: true,
      },
    ];
  },

  // Allow ngrok dev origins
  allowedDevOrigins: ['*.ngrok-free.dev', '*.ngrok.dev', '*.ngrok.io', '*.ngrok.app'],

  // Image optimization
  images: {
    unoptimized: false,

    // Next 16 changed this default from "allow anything" to `[75]`, and coerces
    // any other value to the nearest allowed one. `connected-social-account.tsx`
    // asks for 95 on avatars; without listing it the image silently degrades.
    qualities: [75, 95],

    // Next 16 also narrowed the default for *local* sources to `search: ''`,
    // i.e. a same-origin src carrying any query string is rejected outright —
    // `next/image` throws and the nearest error boundary takes the page.
    //
    // We serve three surfaces through `/api/image/proxy?url=…`: the social
    // avatars on Connections, the media library grid, and calendar post
    // thumbnails. All three were throwing. The route already validates and
    // allow-lists the `url` it will fetch (see app/api/image/proxy/route.ts),
    // so the query string is checked where it can actually be checked.
    // Omitting `search` is what allows an arbitrary query string — there is no
    // wildcard value for it; `search: ''` means "no query string at all".
    localPatterns: [
      { pathname: '/api/image/proxy' },
      { pathname: '/api/image/proxy-external' },
      { pathname: '/**', search: '' },
    ],

    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'api.dicebear.com',
      },
      {
        protocol: 'https',
        hostname: 'lh3.googleusercontent.com',
      },
      {
        protocol: 'https',
        hostname: 'static.licdn.com',
      },
      {
        protocol: 'https',
        hostname: 'media.licdn.com',
      },
      {
        protocol: 'https',
        hostname: '*.licdn.com',
      },
      {
        protocol: 'https',
        hostname: 'platform-lookaside.fbsbx.com',
      },
      {
        protocol: 'https',
        hostname: '*.fbsbx.com',
      },
      {
        protocol: 'https',
        hostname: '*.cdninstagram.com',
      },
      {
        protocol: 'https',
        hostname: '*.fbcdn.net',
      },
      {
        protocol: 'https',
        hostname: '*.twimg.com',
      },
      {
        protocol: 'https',
        hostname: 'pbs.twimg.com',
      },
      {
        protocol: 'https',
        hostname: 'abs.twimg.com',
      },
      {
        protocol: 'https',
        hostname: 'graph.facebook.com',
      },
      {
        protocol: 'https',
        hostname: 'firebasestorage.googleapis.com',
      },
      {
        protocol: 'https',
        hostname: 'storage.googleapis.com',
      },
      {
        protocol: 'https',
        hostname: 'yt3.ggpht.com',
      },
      {
        protocol: 'https',
        hostname: '*.ggpht.com',
      },
      {
        protocol: 'https',
        hostname: 's.pinimg.com',
      },
      {
        protocol: 'https',
        hostname: '*.pinimg.com',
      },
      {
        protocol: 'https',
        hostname: '*.tiktokcdn.com',
      },
      {
        protocol: 'https',
        hostname: '*.tiktokcdn-eu.com',
      },
      {
        protocol: 'https',
        hostname: '*.tiktokcdn-us.com',
      },
      {
        protocol: 'https',
        hostname: 'images.unsplash.com',
      },
      {
        protocol: 'https',
        hostname: 'commondatastorage.googleapis.com',
      },
      {
        protocol: 'https',
        hostname: '*.ngrok-free.dev',
      },
      {
        protocol: 'https',
        hostname: '*.ngrok.dev',
      },
      {
        protocol: 'https',
        hostname: '*.ngrok.io',
      },
      {
        protocol: 'https',
        hostname: '*.ngrok.app',
      },
      {
        protocol: 'http',
        hostname: 'localhost',
      },
      {
        protocol: 'http',
        hostname: '127.0.0.1',
      },
    ],
  },
}

// Source maps for PostHog Error Tracking.
//
// Without them a captured exception points at `chunk-8fa2c1.js:1:284471`, which
// is useless to a human and equally useless to the routine that reads Error
// Tracking and opens PRs — it cannot name a file, so it correctly declines to
// build anything. De-minified frames are what make a captured error a fixable one.
//
// `withPostHogConfig` generates, uploads and then deletes the maps as part of
// `next build`. Deleting matters: `productionBrowserSourceMaps` makes Next serve
// them publicly, and the app's own source should not ship to every visitor.
//
// Gated on the API key rather than on env, so a build without the secret (local,
// or any environment where the key is absent) is a normal build rather than a
// failure. In practice that means prd only — see the infrastructure repo.
const withSourceMaps = (config) => {
  if (!process.env.POSTHOG_CLI_API_KEY) {
    return config
  }

  return withPostHogConfig(config, {
    personalApiKey: process.env.POSTHOG_CLI_API_KEY,
    projectId: process.env.POSTHOG_CLI_PROJECT_ID,
    host: process.env.POSTHOG_CLI_HOST || 'https://eu.posthog.com',
    sourcemaps: {
      enabled: true,
      releaseName: 'antwork.io',
      // Defaults to the current git commit, and there is no .git inside the
      // Docker build context — so Cloud Build passes $COMMIT_SHA explicitly.
      // This is the handle that ties an exception back to the deploy that
      // introduced it, and tells the routine which commit to read.
      releaseVersion: process.env.COMMIT_SHA,
      deleteAfterUpload: true,
    },
  })
}

export default withSourceMaps(withNextIntl(withMDX(nextConfig))) 