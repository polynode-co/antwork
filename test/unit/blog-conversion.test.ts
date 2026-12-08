/**
 * The product step the blog layout adds to every post (#154): the platform
 * and topic a post is about, the AI pages it points at, the hold that keeps
 * measured posts unchanged, and where the "Do this with your AI" box goes.
 */
import fs from 'fs'
import path from 'path'
import { getAllPosts, getPostBySlug } from '@/lib/blog'
import { insertBeforeFirstSection } from '@/lib/article-content'
import { CONVERSION_HOLDS, aiClientLinks, isConversionHeld, postConversion, postPlatform, postTopic } from '@/lib/blog-conversion'

describe('postPlatform', () => {
  it('reads front matter first, then the first platform tag', () => {
    expect(postPlatform({ platform: 'linkedin', tags: ['Instagram'] })).toBe('linkedin')
    expect(postPlatform({ tags: ['Social Media Strategy', 'YouTube Shorts'] })).toBe('youtube')
    expect(postPlatform({ tags: ['Twitter growth'] })).toBe('x')
    expect(postPlatform({ tags: ['AI Agents', 'MCP'] })).toBeNull()
  })

  it('ignores a front matter value that is not a platform', () => {
    expect(postPlatform({ platform: 'myspace', tags: ['TikTok'] })).toBe('tiktok')
  })
})

describe('postTopic', () => {
  it('reads front matter first, then the tags, else strategy', () => {
    expect(postTopic({ topic: 'growth', tags: ['Best Time to Post'] })).toBe('growth')
    expect(postTopic({ tags: ['Instagram', 'Best Time to Post'] })).toBe('timing')
    expect(postTopic({ tags: ['Facebook', 'Programar publicaciones'] })).toBe('scheduling')
    expect(postTopic({ tags: ['TikTok', 'TikTok Views'] })).toBe('growth')
    expect(postTopic({ tags: ['MCP'] })).toBe('automation')
    expect(postTopic({ tags: ['Branding'] })).toBe('strategy')
  })
})

describe('aiClientLinks', () => {
  it('goes to the AI × platform page where there is one, else the hub', () => {
    expect(aiClientLinks({ tags: [] }, 'instagram')).toEqual([
      { client: 'Claude', href: '/automate/claude/instagram', leaf: true },
      { client: 'ChatGPT', href: '/automate/chatgpt/instagram', leaf: true },
    ])
    expect(aiClientLinks({ tags: [] }, 'youtube')).toEqual([
      { client: 'Claude', href: '/automate/claude/youtube', leaf: true },
      { client: 'ChatGPT', href: '/automate/chatgpt', leaf: false },
    ])
    expect(aiClientLinks({ tags: [] }, null).map((l) => l.href)).toEqual(['/automate/claude', '/automate/chatgpt'])
  })

  it('leads with the client a tag names', () => {
    expect(aiClientLinks({ tags: ['Claude Code'] }, 'linkedin').map((l) => l.href)).toEqual([
      '/automate/claude-code/linkedin',
      '/automate/claude/linkedin',
    ])
    expect(aiClientLinks({ tags: ['ChatGPT'] }, null).map((l) => l.client)).toEqual(['ChatGPT', 'Claude'])
  })
})

describe('conversion holds', () => {
  it('holds the six measured posts until 2026-12-22, then lets them go', () => {
    expect(CONVERSION_HOLDS).toHaveLength(6)
    for (const h of CONVERSION_HOLDS) {
      expect(fs.existsSync(path.join(process.cwd(), 'content/blog', h.locale, `${h.slug}.mdx`))).toBe(true)
      expect(isConversionHeld(h.slug, h.locale, new Date('2026-12-21T23:59:00Z'))).toBe(true)
      expect(isConversionHeld(h.slug, h.locale, new Date('2026-12-22T00:00:00Z'))).toBe(false)
    }
    expect(isConversionHeld('best-time-to-post-on-linkedin', 'en', new Date('2026-12-10T00:00:00Z'))).toBe(false)
  })

  it('marks a held post held, and a post with its own demo gets no second one', () => {
    const post = getPostBySlug('best-time-to-post-on-instagram', 'en')
    const c = postConversion(post, 'en', new Date('2026-12-10T00:00:00Z'))
    expect(c.held).toBe(true)
    expect(c.demo).toBe(false)
  })
})

describe('insertBeforeFirstSection', () => {
  it('puts the block after the intro, skipping fenced code', () => {
    expect(insertBeforeFirstSection('Intro.\n```md\n## no\n```\n## One\n\nA.', '<X />')).toBe(
      'Intro.\n```md\n## no\n```\n\n<X />\n\n## One\n\nA.'
    )
    expect(insertBeforeFirstSection('Just text.', '<X />')).toBe('<X />\n\nJust text.')
  })
})

describe('every published post', () => {
  it('points at two AI pages, and gets the demo unless it has its own or is about strategy alone', async () => {
    for (const locale of ['en', 'es']) {
      for (const post of await getAllPosts(locale)) {
        const full = getPostBySlug(post.slug, locale)
        const c = postConversion(full, locale, new Date('2027-01-01T00:00:00Z'))
        expect([post.slug, c.clients.length]).toEqual([post.slug, 2])
        if (full.content.includes('<SchedulingDemo')) expect([post.slug, c.demo]).toEqual([post.slug, false])
        expect([post.slug, c.aiBox]).toEqual([post.slug, !full.content.includes('<AutomateBox')])
        if (c.platform) expect([post.slug, c.demo || full.content.includes('<SchedulingDemo')]).toEqual([post.slug, true])
      }
    }
  })
})
