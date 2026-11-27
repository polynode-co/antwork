/**
 * Googlebot may fetch Next's build assets but must not index them (#3502).
 *
 * robots.txt used to `Disallow: /_next/*`. That stopped Google fetching the JS
 * and CSS it needs to render a page, and since a blocked URL is never fetched,
 * Google never learned the assets were not pages: chunk, CSS and font URLs
 * with old `?dpl=` ids can be listed as "Indexed, though blocked by
 * robots.txt". Now the assets are allowed and carry `X-Robots-Tag: noindex`.
 * The share images at `/api/og` get the same treatment; the rest of `/api/`
 * stays blocked.
 */
import fs from 'fs';
import path from 'path';

type Policy = { userAgent: string; allow?: string[]; disallow?: string[] };

function prdPolicy(): Policy {
  let policy: Policy | undefined;
  jest.isolateModules(() => {
    const before = process.env.NEXT_PUBLIC_ENV;
    process.env.NEXT_PUBLIC_ENV = 'prd';
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const config = require('../../next-sitemap.config.js');
      policy = config.robotsTxtOptions.policies.find((p: Policy) => p.userAgent === '*');
    } finally {
      process.env.NEXT_PUBLIC_ENV = before;
    }
  });
  if (!policy) throw new Error('no `User-agent: *` policy in next-sitemap.config.js');
  return policy;
}

/** Google's robots.txt pattern: `*` is any run of characters, a trailing `$` anchors the end. */
function ruleMatches(rule: string, urlPath: string): boolean {
  const anchored = rule.endsWith('$');
  const body = (anchored ? rule.slice(0, -1) : rule)
    .split('*')
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*');
  return new RegExp(`^${body}${anchored ? '$' : ''}`).test(urlPath);
}

/** Google's precedence: the longest matching rule wins, and Allow wins a tie. */
function isAllowed(policy: Policy, urlPath: string): boolean {
  const longest = (rules: string[] = []) =>
    Math.max(-1, ...rules.filter((r) => ruleMatches(r, urlPath)).map((r) => r.length));
  const allow = longest(policy.allow);
  const disallow = longest(policy.disallow);
  return disallow < 0 || allow >= disallow;
}

describe('robots.txt lets Googlebot fetch what it renders pages with', () => {
  const policy = prdPolicy();

  it.each([
    '/_next/static/chunks/1ak170b0jyfoc.js?dpl=dpl_abc123',
    '/_next/static/css/0f3b2c1d.css',
    '/_next/static/media/inter-latin.woff2',
    '/_next/image?url=%2Fimages%2Fhero.png&w=1080&q=75',
    '/api/og?title=Pricing&locale=en',
  ])('allows %s', (url) => {
    expect(isAllowed(policy, url)).toBe(true);
  });

  it.each([
    '/_next/data/build-id/index.json',
    '/_next/webpack-hmr',
    '/api/posts',
    '/api/v1/posts',
  ])(
    'still blocks %s',
    (url) => {
      expect(isAllowed(policy, url)).toBe(false);
    }
  );

  it('still allows ordinary pages', () => {
    expect(isAllowed(policy, '/pricing')).toBe(true);
  });
});

describe('build assets are served noindex, and pages are not', () => {
  const src = fs.readFileSync(path.join(process.cwd(), 'next.config.mjs'), 'utf8');
  const noindexSources = Array.from(
    src.matchAll(
      /source:\s*'([^']+)',\s*headers:\s*\[\{\s*key:\s*'X-Robots-Tag',\s*value:\s*'noindex'\s*\}\]/g
    )
  ).map((m) => m[1]);

  it('sends X-Robots-Tag: noindex on /_next/static, /_next/image and /api/og', () => {
    expect(noindexSources).toEqual(['/_next/static/:path*', '/_next/image', '/api/og']);
  });

  it('sends X-Robots-Tag nowhere else, so pages stay indexable', () => {
    // Every X-Robots-Tag in the file is one of the rules above; one on a
    // broader source (`/:path*`) would de-index the whole site.
    expect(src.match(/'X-Robots-Tag'/g)).toHaveLength(noindexSources.length);
  });

  it('keeps the long cache on static assets', () => {
    expect(src).toMatch(
      /source:\s*'\/_next\/static\/:path\*',\s*headers:\s*\[\s*\{\s*key:\s*'Cache-Control',\s*value:\s*isProduction\s*\?\s*'public, max-age=31536000, immutable'/
    );
  });
});
