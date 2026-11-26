/**
 * Every published blog post ships a cover that exists (#3438). A post without
 * `image:` showed an empty grey box as the newest post's "Latest" card on
 * /blog, and its og:image fell back to the generated title card. A cover path
 * whose file was never committed draws nothing either.
 */
import fs from 'fs'
import path from 'path'
import matter from 'gray-matter'

const ROOT = path.join(__dirname, '..', '..')

const posts = ['en', 'es'].flatMap((locale) => {
  const dir = path.join(ROOT, 'content', 'blog', locale)
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.mdx'))
    .map((f) => {
      const { data } = matter(fs.readFileSync(path.join(dir, f), 'utf8'))
      return { id: `${locale}/${f}`, image: data.image as unknown, published: data.published ?? true }
    })
    .filter((p) => p.published)
})

describe('blog covers', () => {
  it('finds the posts', () => {
    expect(posts.length).toBeGreaterThan(20)
  })

  it.each(posts.map((p) => [p.id, p.image] as const))('%s has a cover that exists', (_id, image) => {
    expect(typeof image).toBe('string')
    const src = image as string
    if (/^https?:\/\//.test(src)) return
    expect(src.startsWith('/')).toBe(true)
    expect(fs.existsSync(path.join(ROOT, 'public', src))).toBe(true)
  })
})
