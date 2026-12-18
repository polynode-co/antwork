/**
 * The scheduling demo in the data posts (#3790): every post that uses it has
 * the full block once, after its first data table and before its second
 * section, with 1 to 5 complete rows, and the short block once, at the end.
 * The rows are read off `<DemoRow>` children because the blog's MDX takes no
 * JS expressions, so a typo there would silently drop a row.
 */
import fs from 'fs'
import path from 'path'
import matter from 'gray-matter'
import { MAX_DEMO_ROWS, demoTimeline } from '@/components/blog/scheduling-demo-timeline'
import { clientFromSlug, hasAutomationLeafPage } from '@/lib/automation-pages'

const ROOT = path.join(__dirname, '..', '..')

const DEMO_POSTS = {
  en: [
    'best-time-to-post-on-instagram',
    'best-time-to-post-on-youtube',
    'instagram-reels-vs-posts',
    'how-to-get-more-views-on-tiktok',
    'how-to-get-more-followers-on-instagram',
    'how-to-get-more-views-on-youtube',
    'how-to-schedule-linkedin-posts',
    'how-to-schedule-tweets',
    'how-to-schedule-instagram-posts',
    'how-to-schedule-tiktok-posts',
    'how-long-should-a-linkedin-post-be',
    'how-often-to-post-on-social-media',
  ],
  es: [
    'mejor-hora-para-publicar-en-instagram',
    'mejor-dia-y-hora-para-subir-videos-a-youtube',
    'reels-vs-publicaciones-de-instagram',
    'como-programar-publicaciones-en-instagram',
    'como-programar-publicaciones-en-facebook',
    'como-tener-mas-vistas-en-tiktok',
    'como-ganar-seguidores-en-instagram',
    'como-programar-publicaciones-en-linkedin',
    'como-programar-tweets',
    'como-programar-videos-en-tiktok',
    'cuantos-caracteres-debe-tener-un-post-de-linkedin',
  ],
}

const read = (locale: string, slug: string) =>
  matter(fs.readFileSync(path.join(ROOT, 'content', 'blog', locale, `${slug}.mdx`), 'utf8')).content

describe('SchedulingDemo in the data posts', () => {
  for (const [locale, slugs] of Object.entries(DEMO_POSTS)) {
    for (const slug of slugs) {
      describe(`${locale}/${slug}`, () => {
        const body = read(locale, slug)
        const full = [...body.matchAll(/<SchedulingDemo (?![^>]*\bshort\b)[^>]*>([\s\S]*?)<\/SchedulingDemo>/g)]
        const short = [...body.matchAll(/<SchedulingDemo [^>]*\bshort\b[^>]*\/>/g)]

        it('has one full block and one short block', () => {
          expect(full).toHaveLength(1)
          expect(short).toHaveLength(1)
        })

        it('places the full block after the first table and before the second section', () => {
          const at = full[0].index!
          const firstTable = body.search(/^\|.*\|\s*$/m)
          const sections = [...body.matchAll(/^## /gm)].map((m) => m.index!)
          expect(firstTable).toBeGreaterThan(-1)
          expect(at).toBeGreaterThan(firstTable)
          expect(at).toBeLessThan(sections[1])
        })

        it('ends with the short block', () => {
          expect(body.trimEnd().endsWith(short[0][0])).toBe(true)
        })

        it('names a platform and a prompt, and every row has a day, a time and a post', () => {
          const open = full[0][0].slice(0, full[0][0].indexOf('>') + 1)
          expect(open).toMatch(/platform="(instagram|youtube|facebook|tiktok|linkedin|x)"/)
          expect(open).toMatch(/prompt="[^"]{20,}"/)
          const lines = full[0][1].split('\n').filter((l) => l.trim())
          expect(lines.length).toBeGreaterThanOrEqual(1)
          expect(lines.length).toBeLessThanOrEqual(MAX_DEMO_ROWS)
          for (const line of lines) expect(line.trim()).toMatch(/^<DemoRow day="[^"]+" time="[^"]+" post="[^"]+" \/>$/)
        })
      })
    }
  }
})

// The early box: once, before the first ## section, linking an automate leaf
// page that exists, with a line and the link's text.
describe('AutomateBox in the blog posts', () => {
  for (const locale of ['en', 'es']) {
    for (const file of fs.readdirSync(path.join(ROOT, 'content', 'blog', locale)).filter((f) => f.endsWith('.mdx'))) {
      const body = read(locale, file.replace(/\.mdx$/, ''))
      const boxes = [...body.matchAll(/<AutomateBox [^>]*\/>/g)]
      if (boxes.length === 0) continue
      it(`${locale}/${file} has one box before its first section, linking a real automate page`, () => {
        expect(boxes).toHaveLength(1)
        expect(boxes[0].index).toBeLessThan(body.search(/^## /m))
        const tag = boxes[0][0]
        expect(tag).toMatch(/platform="[a-z]+"/)
        expect(tag).toMatch(/line="[^"]{20,}"/)
        expect(tag).toMatch(/guideLabel="[^"]+"/)
        const guide = tag.match(/guide="\/automate\/([a-z-]+)\/([a-z]+)"/)
        expect(guide).not.toBeNull()
        const client = clientFromSlug(guide![1])
        expect(client && hasAutomationLeafPage(client, guide![2])).toBe(true)
      })
    }
  }
})

describe('demoTimeline', () => {
  it('fills every row before scheduling starts, and finishes after the last flip', () => {
    const t = demoTimeline(5)
    expect(t.rowsFrom).toBeGreaterThan(t.drafted)
    expect(t.scheduling).toBeGreaterThan(t.rowsFrom + 4 * 280)
    expect(t.scheduled).toBeGreaterThan(t.flipsFrom)
    expect(t.end).toBeGreaterThan(t.scheduled)
  })
})
