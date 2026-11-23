/**
 * #3260: a Spanish cookie or browser redirected `/blog/<slug>` to
 * `/es/blog/<slug>`, a 404 for every English-only post. The proxy now serves
 * those in English; posts with no such problem keep normal locale routing.
 */
import fs from 'fs'
import path from 'path'

const slugs = (locale: string) =>
  fs
    .readdirSync(path.join(process.cwd(), 'content', 'blog', locale))
    .filter((f) => f.endsWith('.mdx'))
    .map((f) => f.replace(/\.mdx$/, ''))

const EN = slugs('en')
const ES = slugs('es')
const EN_ONLY = EN.filter((s) => !ES.includes(s))

// What next.config.mjs inlines at build time.
process.env.BLOG_EN_ONLY_SLUGS = EN_ONLY.join(',')

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { englishOnlyBlogRewrite } = require('@/lib/blog-locale') as typeof import('@/lib/blog-locale')

describe('englishOnlyBlogRewrite', () => {
  it('serves the post from the issue in English', () => {
    expect(englishOnlyBlogRewrite('/blog/can-chatgpt-post-to-social-media')).toBe(
      '/en/blog/can-chatgpt-post-to-social-media'
    )
  })

  it('covers every English post with no Spanish post under the same slug', () => {
    expect(EN_ONLY.length).toBeGreaterThan(0)
    for (const slug of EN_ONLY) {
      expect(englishOnlyBlogRewrite(`/blog/${slug}`)).toBe(`/en/blog/${slug}`)
    }
  })

  it('leaves a slug that exists in Spanish to locale routing', () => {
    expect(englishOnlyBlogRewrite('/blog/shared', new Set())).toBeNull()
    for (const slug of ES) expect(englishOnlyBlogRewrite(`/blog/${slug}`)).toBeNull()
  })

  it('leaves prefixed paths, the index and unknown slugs alone', () => {
    const slug = EN_ONLY[0]
    expect(englishOnlyBlogRewrite(`/es/blog/${slug}`)).toBeNull()
    expect(englishOnlyBlogRewrite(`/en/blog/${slug}`)).toBeNull()
    expect(englishOnlyBlogRewrite('/blog')).toBeNull()
    expect(englishOnlyBlogRewrite('/blog/not-a-post')).toBeNull()
    expect(englishOnlyBlogRewrite(`/blog/${slug}/extra`)).toBeNull()
  })

  it('is wired into the proxy before the locale middleware', () => {
    const proxy = fs.readFileSync('src/proxy.ts', 'utf8')
    const hook = proxy.indexOf('englishOnlyBlogRewrite(pathname)')
    expect(hook).toBeGreaterThan(-1)
    expect(hook).toBeLessThan(proxy.indexOf('intlMiddleware(request)'))
  })

  it('next.config.mjs builds the list it reads', () => {
    const config = fs.readFileSync('next.config.mjs', 'utf8')
    expect(config).toMatch(/env:\s*\{\s*BLOG_EN_ONLY_SLUGS/)
  })
})
