/**
 * Every "Start here" pick must be a live post. The first version picked four
 * that had been retired (merged or noindexed), so the box silently showed two
 * guides in English and none in Spanish.
 */
import fs from 'fs'
import path from 'path'
import { START_HERE } from '@/lib/blog-start-here'
import { isRetiredPost } from '@/lib/blog-retired'

const ROOT = path.join(__dirname, '..', '..')

describe('blog Start here', () => {
  it.each(Object.entries(START_HERE))('%s picks are live posts', (locale, slugs) => {
    expect(slugs.length).toBeGreaterThan(0)
    for (const slug of slugs) {
      expect(fs.existsSync(path.join(ROOT, 'content', 'blog', locale, `${slug}.mdx`))).toBe(true)
      expect(isRetiredPost(slug, locale)).toBe(false)
    }
  })
})
