/**
 * The paths next-sitemap would emit in production: the config's real
 * `additionalPaths`, which only exists under NEXT_PUBLIC_ENV=prd. English
 * paths have no prefix, Spanish ones start with `/es`.
 */
export async function sitemapLocs(): Promise<string[]> {
  const previous = process.env.NEXT_PUBLIC_ENV
  process.env.NEXT_PUBLIC_ENV = 'prd'
  try {
    let config: { additionalPaths?: (c: { siteUrl: string }) => Promise<{ loc: string }[]> } = {}
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      config = require('../../next-sitemap.config.js')
    })
    if (typeof config.additionalPaths !== 'function') throw new Error('next-sitemap.config.js has no additionalPaths under prd')
    const paths = await config.additionalPaths({ siteUrl: 'https://antwork.io' })
    return paths.map((p) => p.loc)
  } finally {
    process.env.NEXT_PUBLIC_ENV = previous
  }
}
