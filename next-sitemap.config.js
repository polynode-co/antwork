/**
 * `lastmod` policy — read this before adding one back.
 *
 * Every URL used to carry `lastmod: new Date().toISOString()`, so all of
 * them shared one timestamp to the millisecond and it moved on every deploy.
 * That tells Google the whole site changed at once, every time, which is the
 * documented way to make it stop trusting the field.
 *
 * The obvious fix — last git commit date per file — is NOT available here.
 * There is no .git in the Docker build context (see the COMMIT_SHA comment in
 * Dockerfile); `git log` would return nothing, the catch below would swallow
 * it, and the sitemap would silently collapse to the 5-route fallback. File
 * mtime is no better: `COPY . .` takes them from a fresh CI checkout, so they
 * are all identical too — the same bug, harder to see.
 *
 * So: MDX-backed URLs get a real date from their own frontmatter, and
 * everything else omits `lastmod` entirely. An absent lastmod is valid and
 * means "no claim"; a fabricated one is a lie Google learns to discount.
 *
 * NOTE: three separate things stamped that timestamp, and removing one alone
 * changes nothing. `autoLastmod` (library default `true`) is now off, the
 * transform() below no longer sets it, and neither do the additionalPaths.
 */
const matter = require('gray-matter');

/**
 * Real modification date for an MDX-backed page, as YYYY-MM-DD.
 *
 * Prefers `updated:` (set it by hand when a post is revised — a rewrite that
 * keeps the original `date:` should still tell Google it changed) and falls
 * back to the publish date. Returns undefined rather than today's date if the
 * file or field is missing, so a parse failure omits lastmod instead of
 * reintroducing the bug it is here to fix.
 */
function mdxLastmod(fs, path, contentType, locale, slug) {
  try {
    const file = path.join(process.cwd(), 'content', contentType, locale, `${slug}.mdx`);
    const { data } = matter(fs.readFileSync(file, 'utf8'));
    const raw = data.updated || data.date;
    if (!raw) return undefined;
    const d = new Date(raw);
    return Number.isNaN(d.getTime()) ? undefined : d.toISOString().slice(0, 10);
  } catch {
    return undefined;
  }
}

/**
 * Every signed-in page, as sitemap exclusion patterns in all three spellings
 * (`/x`, `/en/x`, `/es/x`).
 *
 * The (app) layout serves `noindex, nofollow`, so none of these belong in the
 * sitemap. The hand-written list below only named the routes someone
 * remembered, and four that were added later (/agency, /partner,
 * /setup/first-account, /testimonial) reached the sitemap from the build
 * manifest as `/es/...` noindexed URLs (#3503). Deriving the list from the
 * directory means a new signed-in page is excluded the day it is created.
 * A dynamic segment cuts the route there and excludes everything below it.
 */
function appRouteExcludes() {
  const fs = require('fs');
  const path = require('path');
  const appDir = path.join(process.cwd(), 'src', 'app', '[locale]', '(app)');
  const routes = new Set();
  function walk(dir, segments) {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (entry.name.startsWith('[')) {
          routes.add(`/${segments.join('/')}/*`);
          continue;
        }
        // Route groups and private folders add no URL segment.
        const segment = entry.name.startsWith('(') || entry.name.startsWith('_') ? null : entry.name;
        walk(path.join(dir, entry.name), segment ? [...segments, segment] : segments);
      } else if (entry.name === 'page.tsx' && segments.length > 0) {
        routes.add(`/${segments.join('/')}`);
      }
    }
  }
  walk(appDir, []);
  return [...routes].flatMap((route) => [route, `/en${route}`, `/es${route}`]);
}

/**
 * The pages written in English only (`src/lib/english-only-pages.ts`), read
 * out of that file's text like the automate arrays below. Their `/es/` URL
 * only redirects to the Spanish hub, so it is never listed: excluded here for
 * the build manifest and skipped in additionalPaths, where `exclude` does not
 * apply.
 */
function englishOnlyPages() {
  const fs = require('fs');
  const path = require('path');
  const src = fs.readFileSync(path.join(process.cwd(), 'src', 'lib', 'english-only-pages.ts'), 'utf8');
  const block = src.slice(src.indexOf('export const ENGLISH_ONLY_PAGES'), src.indexOf('const PAGES'));
  const pages = Array.from(block.matchAll(/'(\/[a-z0-9/-]+)'/g)).map((m) => m[1]);
  if (pages.length === 0) {
    throw new Error(
      'next-sitemap: parsed zero pages from ENGLISH_ONLY_PAGES in ' +
      'src/lib/english-only-pages.ts — their /es/ redirects would be listed.'
    );
  }
  return pages;
}

/** @type {import('next-sitemap').IConfig} */
module.exports = {
  siteUrl: process.env.SITE_URL || 'https://antwork.io',
  generateRobotsTxt: true,
  generateIndexSitemap: false,
  // Library default is true, which stamps every entry with build time.
  autoLastmod: false,
  exclude: [
    '/api/*',
    '/_next/*',
    '/admin/*',
    '/private/*',
    '/temp/*',
    '/draft/*',
    '/test/*',
    // Exclude all authenticated app routes (signed-in pages)
    '/en/billing',
    '/es/billing',
    '/en/home',
    '/es/home',
    '/en/onboarding',
    '/es/onboarding',
    '/en/onboarding/*',
    '/es/onboarding/*',
    '/en/settings',
    '/es/settings',
    '/en/settings/*',
    '/es/settings/*',
    '/en/workspace/*',
    '/es/workspace/*',
    '/en/brand-setup/*',
    '/es/brand-setup/*',
    '/en/data-deletion-status',
    '/en/data-deletion-confirm',
    '/es/data-deletion-status',
    '/es/data-deletion-confirm',
    '/en/usage',
    '/es/usage',
    // Also exclude non-locale paths (will be redirected)
    '/billing',
    '/home',
    '/onboarding',
    '/onboarding/*',
    '/settings',
    '/settings/*',
    '/workspace/*',
    '/brand-setup/*',
    '/data-deletion-status',
    '/data-deletion-confirm',
    '/usage',
    // Exclude /en/* public routes since English is the default locale (localePrefix: 'as-needed')
    // These URLs redirect to the non-prefixed versions and should not be in sitemap
    '/en',
    '/en/',
    '/en/login',
    '/en/pricing',
    '/en/privacy',
    '/en/terms',
    '/en/data-deletion-request',
    '/en/verify-email',
    '/en/blog',
    '/en/blog/*',
    // Every auth surface serves `noindex, nofollow`, so none of them belong in
    // the sitemap either. A noindexed URL in a sitemap is a contradiction: it
    // asks Google to crawl a page whose only instruction is to go away. These
    // were absent by accident (route discovery never reached them) rather than
    // by rule; now that robots.txt no longer blocks them, make it a rule.
    // `/en/login` and `/en/verify-email` are already excluded above as default-
    // locale duplicates.
    '/verify-email',
    '/es/verify-email',
    '/oauth/*',
    '/en/oauth/*',
    '/es/oauth/*',
    '/login',
    '/es/login',
    '/reset-password',
    '/en/reset-password',
    '/es/reset-password',
    '/auth/*',
    '/en/auth/*',
    '/es/auth/*',
    // Client links (Agency): private pages behind a token, noindex.
    '/client/*',
    '/en/client/*',
    '/es/client/*',
    // The AppSumo redeem page (#2878): for buyers holding a code, never indexed.
    '/appsumo',
    '/en/appsumo',
    '/es/appsumo',
    // src/app/manifest.ts is a metadata route, not a page: the build manifest
    // lists it like one, so it is excluded by name (#3503).
    '/manifest.webmanifest',
    ...appRouteExcludes(),
    ...englishOnlyPages().flatMap((page) => [`/es${page}`, `/en${page}`]),
  ],
  robotsTxtOptions: {
    policies: [
      // Allow facebookexternalhit in staging environment
      ...(process.env.NEXT_PUBLIC_ENV === 'stg' ? [{
        userAgent: 'facebookexternalhit',
        allow: ['/'],
        disallow: [
          '/api/*',
          '/admin/*',
          '/private/*',
          '/temp/*',
          '/draft/*',
          '/test/*',
          '/_next/*',
          '/billing',
          '/home',
          '/onboarding',
          '/workspace/*',
          '/brand-setup/*',
          '/settings',
          '/settings/*',
          '/usage',
          '/data-deletion-status',
          '/data-deletion-confirm',
          '/verify-email',
        ],
      }] : []),
      {
        userAgent: '*',
        // Default-deny: only NEXT_PUBLIC_ENV=prd opens the door. Anything else
        // (dev, stg, undefined, local builds) blocks all crawling.
        ...(process.env.NEXT_PUBLIC_ENV === 'prd' ? {
          // The build assets and the image optimizer are what Googlebot needs
          // to render a page: with them blocked it saw unstyled HTML with no
          // client JS (#3502). They are longer than `/_next/*`, so Google's
          // longest-match rule lets them through while the rest of `/_next/`
          // stays blocked. They stay out of the index through the
          // `X-Robots-Tag: noindex` next.config.mjs sends on them, which a
          // crawler only reads on a URL it may fetch. `/api/og` is the share
          // image every page's og:image names, and is noindex the same way;
          // the rest of `/api/` stays blocked.
          allow: ['/', '/_next/static/', '/_next/image', '/api/og'],
          disallow: [
            '/api/*',
            '/admin/*',
            '/private/*',
            '/temp/*',
            '/draft/*',
            '/test/*',
            '/_next/*',
            '/billing',
            // `/home` is NOT disallowed: the signed-in app layout serves
            // `noindex, nofollow`, and a blocked URL never shows Google that
            // tag, which leaves it eligible for link-only indexing.
            '/onboarding',
            '/workspace/*',
            '/brand-setup/*',
            '/settings',
            '/settings/*',
            '/usage',
            '/data-deletion-status',
            '/data-deletion-confirm',
            // Client links: the URL is the access, so a leaked one must not
            // be fetched by crawlers at all, whatever its noindex says.
            '/client/',
            '/es/client/',
            // The auth surfaces (/login, /reset-password, /verify-email,
            // /auth/*, /oauth/*) are deliberately NOT disallowed here. They
            // each serve `noindex, nofollow`, and a crawler blocked in
            // robots.txt never fetches the page, so it never reads that tag --
            // leaving the URL eligible for link-only indexing with no way to
            // drop out. Two conflicting signals cancelled each other; the meta
            // tag is the one that actually de-indexes, so it wins alone.
            // These patterns were also anchored at the root, so they never
            // matched the localized `/en/...` and `/es/...` copies anyway.
          ],
        } : {
          disallow: ['/'],
          noindex: true,
        }),
      },
    ],
    // Comments only, no rule changes (#3378): where an agent finds the
    // Markdown version of every page. Crawlers read robots.txt first, so it
    // is where they learn the `.md` URLs exist.
    transformRobotsTxt: async (_config, robotsTxt) =>
      process.env.NEXT_PUBLIC_ENV === 'prd'
        ? `${robotsTxt.trimEnd()}\n\n` +
          '# Markdown for agents and LLMs: every page in the sitemap is also served as\n' +
          '# Markdown at its URL plus .md (https://antwork.io/pricing.md, homepage\n' +
          '# https://antwork.io/index.md) and to Accept: text/markdown.\n' +
          '# Every Markdown URL: https://antwork.io/sitemap.md\n' +
          '# Overview: https://antwork.io/llms.txt\n'
        : robotsTxt,
    // For dev and stg environments: add noindex meta tag
    additionalSitemaps: process.env.NEXT_PUBLIC_ENV === 'prd' ? [
      'https://antwork.io/sitemap.xml',
    ] : [],
  },
  // Environment-specific configurations.
  // Default-deny: only `prd` produces a real sitemap. Anything else (dev, stg,
  // undefined, local builds) generates a blocking robots.txt and an empty sitemap.
  ...(process.env.NEXT_PUBLIC_ENV !== 'prd' ? {
    generateRobotsTxt: true, // Generate robots.txt that blocks all crawling
    generateIndexSitemap: false, // Don't generate sitemap for non-prd
    outDir: 'public', // Generate in public directory
    exclude: ['/*'], // Exclude all routes from sitemap
    sitemapSize: 0, // No sitemap entries
  } : {
    // Production environment: full sitemap generation
    generateRobotsTxt: true,
    generateIndexSitemap: false,
    outDir: 'public', // Generate in public directory for production
    // Additional production-specific options
    changefreq: 'weekly',
    priority: 0.7,
    sitemapSize: 5000,
    // Explicitly define paths for dynamic routes
    additionalPaths: async (config) => {
      const baseUrl = config.siteUrl || 'https://antwork.io';
      const locales = ['en', 'es'];
      const paths = [];
      
      try {
        const fs = require('fs');
        const path = require('path');
        
        // Automatically discover all public pages by scanning the (public) directory
        const publicDir = path.join(process.cwd(), 'src', 'app', '[locale]', '(public)');
        
        // Function to recursively find all page.tsx files
        function findPages(dir, basePath = '') {
          const routes = [];
          
          if (!fs.existsSync(dir)) {
            return routes;
          }
          
          const entries = fs.readdirSync(dir, { withFileTypes: true });
          
          for (const entry of entries) {
            const fullPath = path.join(dir, entry.name);
            
            if (entry.isDirectory()) {
              // Skip dynamic route segments (starting with [)
              if (entry.name.startsWith('[')) {
                continue;
              }
              
              // Recursively search subdirectories
              const subRoutes = findPages(fullPath, `${basePath}/${entry.name}`);
              routes.push(...subRoutes);
            } else if (entry.isFile() && entry.name === 'page.tsx') {
              // Found a page, add its route
              routes.push(basePath || '/');
            }
          }
          
          return routes;
        }
        
        // Get all public routes
        const publicRoutes = findPages(publicDir);
        
        // Routes to exclude from sitemap (authenticated/private pages)
        const excludedRoutes = [
          '/data-deletion-status',
          '/data-deletion-confirm',
          '/reset-password',
          '/verify-email',
          '/oauth/consent',
          // Auth surfaces are noindex, and several have no crawlable content at
          // all (client-only token handoffs).
          '/login',
          // The AppSumo redeem page (#2878), for buyers holding a code: noindex.
          '/appsumo',
        ];

        // The top-level `exclude` list does NOT apply to additionalPaths, so
        // every rule there has to be restated here. As a prefix rule rather
        // than a list of literals: `/auth/reviewer` was added later, nobody
        // remembered this file, and it sat in the sitemap as a noindexed URL
        // asking Google to crawl a page whose only instruction is to go away.
        const excludedPrefixes = ['/auth/', '/oauth/', '/client/'];

        // Pages written in English only: their `/es/` URL only redirects.
        const englishOnly = englishOnlyPages();

        // Add all public routes for each locale
        for (const locale of locales) {
          for (const route of publicRoutes) {
            // Skip excluded routes
            if (
              excludedRoutes.includes(route) ||
              excludedPrefixes.some((prefix) => route.startsWith(prefix)) ||
              (locale !== 'en' && englishOnly.includes(route))
            ) {
              continue;
            }
            
            const path = locale === 'en' ? route : `/${locale}${route}`;
            const isRoot = route === '/';
            
            // No lastmod: these are hand-built pages with no per-page date
            // available at build time. See the policy note at the top.
            paths.push({
              loc: path,
              changefreq: isRoot ? 'daily' : 'weekly',
              priority: isRoot ? 1.0 : 0.7,
            });
          }
        }
        
        // `/docs/mcp/<client>` used to be emitted here, parsed out of
        // MCP_CLIENTS. Those eight routes are gone: they were install
        // instructions for one AI client, which is what `/automate/<client>`
        // already is, off the same array. The automate hubs are emitted below
        // from AUTOMATION_MATRIX and the retired URLs 301 onto them
        // (next.config.mjs).

        // Add blog posts dynamically, minus the ones retired from search
        // (content/blog/retired.json — noindexed or merged into another post).
        const retiredBlog = JSON.parse(
          fs.readFileSync(path.join(process.cwd(), 'content', 'blog', 'retired.json'), 'utf8')
        );
        for (const locale of locales) {
          const blogDir = path.join(process.cwd(), 'content', 'blog', locale);
          const retiredHere = new Set([
            ...(retiredBlog[locale]?.noindex ?? []),
            ...Object.keys(retiredBlog[locale]?.merged ?? {}),
          ]);
          if (fs.existsSync(blogDir)) {
            const files = fs.readdirSync(blogDir).filter(file => file.endsWith('.mdx'));
            for (const file of files) {
              const slug = file.replace(/\.mdx$/, '');
              if (retiredHere.has(slug)) continue;
              const urlPath = locale === 'en' ? `/blog/${slug}` : `/${locale}/blog/${slug}`;
              paths.push({
                loc: urlPath,
                lastmod: mdxLastmod(fs, path, 'blog', locale, slug),
                changefreq: 'monthly',
                priority: 0.7,
              });
            }
          }
        }

        // Blog tag archives (/blog/tags/[tag]) used to be emitted here. Removed
        // 2026-08-12 along with the route: tag slugs come from per-locale
        // frontmatter, so the shared hreflang builder advertised an alternate in
        // the other locale that did not exist, so each one was a 404. Those
        // URLs now 301 to /blog via next.config.mjs.

        // Add the /automate cluster. Same reason as the /docs/mcp block above:
        // the routes are dynamic, so the (public) directory scan skips them.
        //
        // Two parses, because the module now keeps two lists: AUTOMATION_MATRIX
        // (which client can drive which platform — the hubs come from its
        // clients) and AUTOMATION_LEAF_PAGES (the pairs with a page of their
        // own, currently 2 where there were 64). Both are read out of the
        // source text rather than duplicated here, so editing either array is
        // the only change needed to move what gets indexed.
        const automationSrc = fs.readFileSync(
          path.join(process.cwd(), 'src', 'lib', 'automation-pages.ts'),
          'utf8'
        );
        const matrixBlock = automationSrc.slice(
          automationSrc.indexOf('AUTOMATION_MATRIX'),
          automationSrc.indexOf('export function isAutomationPair')
        );
        const automationPairs = Array.from(
          matrixBlock.matchAll(/\{\s*client:\s*'([a-z0-9-]+)',\s*platform:\s*'([a-z0-9_-]+)'\s*\}/g)
        ).map((m) => ({ client: m[1], platform: m[2] }));
        if (automationPairs.length === 0) {
          throw new Error(
            'next-sitemap: parsed zero pairs from AUTOMATION_MATRIX in ' +
            'src/lib/automation-pages.ts — every /automate/<client> hub would ' +
            'silently drop out of the sitemap.'
          );
        }
        const leafBlock = automationSrc.slice(
          automationSrc.indexOf('export const AUTOMATION_LEAF_PAGES'),
          automationSrc.indexOf('export function hasAutomationLeafPage')
        );
        const automationLeaves = Array.from(
          leafBlock.matchAll(/\{\s*client:\s*'([a-z0-9-]+)',\s*platform:\s*'([a-z0-9_-]+)'\s*\}/g)
        ).map((m) => ({ client: m[1], platform: m[2] }));
        if (automationLeaves.length === 0) {
          throw new Error(
            'next-sitemap: parsed zero pairs from AUTOMATION_LEAF_PAGES in ' +
            'src/lib/automation-pages.ts — /automate/<client>/<platform> would ' +
            'silently drop out of the sitemap.'
          );
        }
        // The per-client hubs (/automate/<client>). Derived from the same
        // pairs so a hub can never be advertised for a client with no pages —
        // the leaf breadcrumbs point at these, and before the route existed
        // that crumb named a URL that 404s.
        // URL segment per client id, from AUTOMATION_URL_SLUGS (claude-desktop
        // is served at /automate/claude). Advertising the id would list URLs
        // that only 301.
        const slugBlock =
          (automationSrc.match(/AUTOMATION_URL_SLUGS[^=]*=\s*\{([^}]*)\}/) || [])[1] || '';
        const urlSlugs = Object.fromEntries(
          Array.from(slugBlock.matchAll(/'([a-z0-9-]+)':\s*'([a-z0-9-]+)'/g)).map((m) => [m[1], m[2]])
        );
        if (!urlSlugs['claude-desktop']) {
          throw new Error(
            'next-sitemap: AUTOMATION_URL_SLUGS no longer maps claude-desktop — ' +
            'the sitemap would list /automate/claude-desktop URLs that 301.'
          );
        }
        const slugOf = (client) => urlSlugs[client] || client;
        const automationHubs = [...new Set(automationPairs.map((p) => slugOf(p.client)))];
        for (const locale of locales) {
          for (const client of automationHubs) {
            const base = `/automate/${client}`;
            paths.push({
              loc: locale === 'en' ? base : `/${locale}${base}`,
              changefreq: 'monthly',
              priority: 0.8,
            });
          }
          for (const { client, platform } of automationLeaves) {
            const base = `/automate/${slugOf(client)}/${platform}`;
            paths.push({
              loc: locale === 'en' ? base : `/${locale}${base}`,
              changefreq: 'monthly',
              priority: 0.8,
            });
          }
        }

        // Add comparison articles dynamically (/compare/[slug])
        for (const locale of locales) {
          const compareDir = path.join(process.cwd(), 'content', 'compare', locale);
          if (fs.existsSync(compareDir)) {
            const files = fs.readdirSync(compareDir).filter(file => file.endsWith('.mdx'));
            for (const file of files) {
              const slug = file.replace(/\.mdx$/, '');
              const urlPath = locale === 'en' ? `/compare/${slug}` : `/${locale}/compare/${slug}`;
              paths.push({
                loc: urlPath,
                lastmod: mdxLastmod(fs, path, 'compare', locale, slug),
                changefreq: 'monthly',
                priority: 0.7,
              });
            }
          }
        }
      } catch (error) {
        // If pages can't be loaded, fallback to a minimal list
        console.error('Error discovering public pages for sitemap:', error.message);
        console.error('Falling back to minimal sitemap.');
        
        // Minimal fallback routes
        const fallbackRoutes = ['/', '/login', '/pricing', '/privacy', '/terms'];
        for (const locale of locales) {
          for (const route of fallbackRoutes) {
            const path = locale === 'en' ? route : `/${locale}${route}`;
            paths.push({
              loc: path,
              changefreq: 'weekly',
              priority: route === '/' ? 1.0 : 0.7,
            });
          }
        }
      }
      
      return paths;
    },
  }),
  // Transform function to add environment-specific metadata and hreflang
  transform: async (config, path) => {
    const baseUrl = process.env.SITE_URL || 'https://antwork.io';

    // Default-deny: only `prd` writes real sitemap entries.
    if (process.env.NEXT_PUBLIC_ENV !== 'prd') {
      return {
        loc: path,
        changefreq: 'never',
        priority: 0.0,
        lastmod: new Date().toISOString(),
        noindex: true,
      };
    }
    
    // Filter out /en/* paths since English is the default locale (localePrefix: 'as-needed')
    // These URLs redirect to non-prefixed versions and should not be in sitemap
    // Check both with and without domain prefix
    const pathWithoutDomain = path.replace(baseUrl, '');
    if (pathWithoutDomain.startsWith('/en') || pathWithoutDomain.startsWith('/en/') || pathWithoutDomain === '/en') {
      return null;
    }
    
    // For production: normal sitemap entries
    // Note: hreflang alternates are handled in HTML head via metadata
    // Removing alternates from sitemap to avoid XML validation errors
    // The next-sitemap library doesn't properly serialize alternatesRefs
    // No lastmod. This transform runs over the statically discovered routes,
    // which have no per-page date at build time. MDX-backed URLs come through
    // additionalPaths instead and carry a real date from their frontmatter.
    return {
      loc: path,
      changefreq: config.changefreq || 'weekly',
      priority: config.priority || 0.7,
    };
  },
};
