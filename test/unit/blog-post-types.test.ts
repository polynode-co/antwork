/**
 * The post page is one template whose layout comes from the post's `type`
 * (guide → Guide, data → Data story, article → Classic). Every post states
 * its type, so a new one is a decision rather than a silent default; a data
 * study carries the `finding` its opener draws; and a post written in both
 * languages names its pair from both sides, since that pair is the post's
 * hreflang.
 */
import fs from 'fs'
import path from 'path'
import matter from 'gray-matter'
import { parsePostFinding, parsePostType, POST_TYPES } from '@/lib/blog-shared'
import { faqAnchor, postHeadings, slugifyHeading } from '@/lib/article-content'

const ROOT = path.join(__dirname, '..', '..')

const posts = ['en', 'es'].flatMap((locale) => {
  const dir = path.join(ROOT, 'content', 'blog', locale)
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.mdx'))
    .map((f) => {
      const { data, content } = matter(fs.readFileSync(path.join(dir, f), 'utf8'))
      return { locale, slug: f.replace(/\.mdx$/, ''), data, content }
    })
})

describe('parsePostType', () => {
  it('keeps the three types and defaults anything else to article', () => {
    for (const t of POST_TYPES) expect(parsePostType(t)).toBe(t)
    expect(parsePostType(undefined)).toBe('article')
    expect(parsePostType('tutorial')).toBe('article')
    expect(parsePostType(3)).toBe('article')
  })
})

describe('parsePostFinding', () => {
  it('needs the big number and its line', () => {
    expect(parsePostFinding({ big: '2–5x', line: 'the views' })).toEqual({ big: '2–5x', line: 'the views' })
    expect(parsePostFinding({ big: '2–5x' })).toBeUndefined()
    expect(parsePostFinding('2–5x')).toBeUndefined()
  })
})

describe('post front matter', () => {
  it('finds the posts', () => {
    expect(posts.length).toBeGreaterThan(30)
  })

  it.each(posts.map((p) => [`${p.locale}/${p.slug}`, p.data.type] as const))('%s states a valid type', (_id, type) => {
    expect(POST_TYPES).toContain(type)
  })

  it('every data study has a finding with a chart the opener can draw', () => {
    const studies = posts.filter((p) => p.data.type === 'data')
    expect(studies.length).toBeGreaterThan(0)
    for (const p of studies) {
      const finding = parsePostFinding(p.data.finding)
      expect([p.slug, Boolean(finding)]).toEqual([p.slug, true])
      for (const bar of finding?.chart?.bars ?? []) expect(typeof bar.value).toBe('number')
    }
  })

  it('a translated post and its pair name each other', () => {
    const paired = posts.filter((p) => typeof p.data.translation === 'string')
    expect(paired.length).toBeGreaterThan(0)
    for (const p of paired) {
      const other = p.locale === 'en' ? 'es' : 'en'
      const pair = posts.find((q) => q.locale === other && q.slug === p.data.translation)
      expect([p.slug, pair?.data.translation]).toEqual([p.slug, p.slug])
    }
  })

  it('every guide has at least two ## sections to number as steps', () => {
    for (const p of posts.filter((q) => q.data.type === 'guide')) {
      expect([p.slug, postHeadings(p.content).filter((h) => h.level === 2).length >= 2]).toEqual([p.slug, true])
    }
  })
})

describe('postHeadings', () => {
  it('reads ## and ### outside code fences, without link or emphasis markup', () => {
    const body = '## One [link](https://x.y)\n\n```md\n## not a heading\n```\n\n### **Two**\n\n#### Three'
    expect(postHeadings(body)).toEqual([
      { level: 2, text: 'One link', id: 'one-link' },
      { level: 3, text: 'Two', id: 'two' },
    ])
  })
})

describe('faqAnchor', () => {
  it('is the question as a heading id, prefixed so the post can open it', () => {
    expect(faqAnchor('Can ChatGPT post on its own?')).toBe(`faq-${slugifyHeading('Can ChatGPT post on its own?')}`)
  })
})
