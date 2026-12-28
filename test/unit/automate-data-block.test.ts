/**
 * The original-data block on the `/automate` test pages (#258): which pages
 * carry it, the 50-post floor, the strings it shows, and the refresh script
 * that rewrites its JSON.
 *
 * The script is plain ESM so it can run with bare `node`; it is exercised in a
 * child process rather than imported, like the newsletter script's test.
 */
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import data from '@/lib/automate-data-block.json'
import { DATA_BLOCK_MIN_POSTS, DATA_BLOCK_PAGES, dataBlockFor, dataBlockView } from '@/lib/automate-data-block'

const ROOT = path.join(__dirname, '..', '..')
const SCRIPT = path.join(ROOT, 'scripts/automate-data-block.mjs')

function runScript(expression: string): unknown {
  const out = execFileSync(
    process.execPath,
    ['--input-type=module', '-e', `import * as m from ${JSON.stringify(SCRIPT)}; console.log(JSON.stringify(${expression}))`],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
  )
  return JSON.parse(out)
}

describe('automate data block', () => {
  it('is on its six pages only', () => {
    expect(dataBlockFor('claude', 'youtube')).not.toBeNull()
    expect(dataBlockFor('claude', 'linkedin')).not.toBeNull()
    expect(dataBlockFor('claude', 'x')).not.toBeNull()
    expect(dataBlockFor('chatgpt', 'facebook')).not.toBeNull()
    expect(dataBlockFor('chatgpt', 'linkedin')).not.toBeNull()
    expect(dataBlockFor('chatgpt', 'x')).not.toBeNull()
    expect(DATA_BLOCK_PAGES).toHaveLength(6)
    expect(dataBlockFor('claude', 'facebook')).toBeNull()
    expect(dataBlockFor('claude', 'tiktok')).toBeNull()
    expect(dataBlockFor('chatgpt', 'youtube')).toBeNull()
    expect(dataBlockFor('claude', 'instagram')).toBeNull()
  })

  it('never ships a 30-day total under the floor', () => {
    for (const page of DATA_BLOCK_PAGES) {
      const platform = page.split('/')[1]
      const figures = (data.platforms as Record<string, { last30: number }>)[platform]
      expect(figures.last30).toBeGreaterThanOrEqual(DATA_BLOCK_MIN_POSTS)
    }
  })

  it('shows a thin week as under the floor, not as its count', () => {
    const figures = dataBlockFor('claude', 'linkedin')!
    const thin = { ...figures, weeks: [{ start: '2026-11-16', posts: DATA_BLOCK_MIN_POSTS - 1 }, { start: '2026-11-23', posts: 120 }] }
    const view = dataBlockView(thin, 'LinkedIn', 'en')
    expect(view.weeks[0].value).toBe(`<${DATA_BLOCK_MIN_POSTS}`)
    expect(view.weeks[0].label).toBe(`Fewer than ${DATA_BLOCK_MIN_POSTS} posts, week of 16 Nov`)
    expect(view.weeks[1].value).toBe('120')
  })

  it('names the platform noun and the period in both languages', () => {
    const yt = dataBlockFor('claude', 'youtube')!
    expect(dataBlockView(yt, 'YouTube', 'en').caption).toBe('videos, last 30 days')
    expect(dataBlockView(yt, 'YouTube', 'es').caption).toBe('vídeos, últimos 30 días')
    const fb = dataBlockFor('chatgpt', 'facebook')!
    expect(dataBlockView(fb, 'Facebook', 'en').caption).toBe('posts, last 30 days')
    expect(dataBlockView(fb, 'Facebook', 'es').weeks[0].caption).toMatch(/^publicaciones, semana del \d+ [a-z]+$/)
    expect(dataBlockView(fb, 'Facebook', 'en').source).toMatch(/^Facebook posts published through Antwork, .+ to .+\./)
  })

  it('refreshes the same platforms the pages use', () => {
    const platforms = [...new Set(DATA_BLOCK_PAGES.map((p) => p.split('/')[1]))].sort()
    expect(runScript('m.PLATFORMS')).toEqual(platforms)
    expect(Object.keys(data.platforms).sort()).toEqual(platforms)
  })

  it('counts complete weeks and the 30 days before the day it runs', () => {
    expect(runScript("m.weekStarts('2026-12-12')")).toEqual([
      '2026-10-19', '2026-10-26', '2026-11-02', '2026-11-09', '2026-11-16', '2026-11-23', '2026-11-30',
    ])
    const out = runScript(
      "m.toDataFile([['youtube','last30',70],['youtube','2026-11-30',12],['linkedin','last30',10],['x','last30',50],['facebook','last30',60]], '2026-12-12')"
    ) as { file: { last30: { from: string; to: string }; platforms: Record<string, { weeks: { posts: number }[] }> }; tooFew: string[] }
    expect(out.file.last30).toEqual({ from: '2026-11-12', to: '2026-12-11' })
    expect(out.file.platforms.youtube.weeks.at(-1)?.posts).toBe(12)
    expect(out.tooFew).toEqual(['linkedin'])
  })

  it('reads only: one HogQL select over post_published, internal accounts excluded', () => {
    const sql = runScript("m.buildQuery('2026-12-12')") as string
    expect(sql).toMatch(/^SELECT /)
    expect(sql).not.toMatch(/\b(INSERT|UPDATE|DELETE|ALTER|DROP)\b/i)
    expect(sql).toContain("event = 'post_published'")
    expect(sql).toContain('properties.is_internal')
    expect(() => runScript("m.buildQuery('x')")).toThrow()
  })
})
