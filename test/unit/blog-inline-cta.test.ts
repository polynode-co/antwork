import fs from 'fs'
import path from 'path'
import { splitAfterFirstSection } from '@/lib/article-content'
import { automationTopicForTags } from '@/lib/automation-pages'

// #3242: blog posts get an inline CTA after their first section, pointed at
// the `/automate` hub a post's tags name.

describe('splitAfterFirstSection', () => {
  it('cuts where the second ## section starts', () => {
    const body = 'Intro.\n\n## One\n\nA.\n\n## Two\n\nB.'
    expect(splitAfterFirstSection(body)).toEqual({ before: 'Intro.\n\n## One\n\nA.\n', after: '## Two\n\nB.' })
  })

  it('ignores ## lines inside fenced code and ### headings', () => {
    const body = '## One\n\n```md\n## not a heading\n```\n\n### Sub\n\n## Two\n\nB.'
    expect(splitAfterFirstSection(body)?.after).toBe('## Two\n\nB.')
  })

  it('returns null with fewer than two sections', () => {
    expect(splitAfterFirstSection('Intro.\n\n## Only\n\nA.')).toBeNull()
  })
})

describe('automationTopicForTags', () => {
  it('maps an exact client-name tag to its hub', () => {
    expect(automationTopicForTags(['ChatGPT', 'Instagram'])).toEqual({ name: 'ChatGPT', href: '/automate/chatgpt' })
    expect(automationTopicForTags(['MCP', 'claude code'])).toEqual({ name: 'Claude Code', href: '/automate/claude-code' })
  })

  it('does not match a tag that only contains a client name', () => {
    expect(automationTopicForTags(['ChatGPT plugins', 'AI Agents', 'Cursor AI'])).toBeNull()
  })

  it('every blog post splits into two sections, so it gets both CTAs', () => {
    const root = path.join(process.cwd(), 'content/blog')
    for (const locale of ['en', 'es']) {
      for (const file of fs.readdirSync(path.join(root, locale)).filter((f) => f.endsWith('.mdx'))) {
        const body = fs.readFileSync(path.join(root, locale, file), 'utf8').replace(/^---[\s\S]*?\n---\n/, '')
        expect([file, splitAfterFirstSection(body) !== null]).toEqual([file, true])
      }
    }
  })
})
