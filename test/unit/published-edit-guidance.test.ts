/**
 * What a refusal to change a live post says: what Antwork can change there,
 * the manual path with its link, and that recreating the post publishes a
 * duplicate. Dead ends from 2026-11: SEO metadata or visibility on a published
 * YouTube video, a CTA cut from a published Instagram Reel caption.
 */

import rules from '@/lib/platforms/common/platform-rules.json'
import { LIVE_EDIT_PLATFORMS } from '@/lib/posts/live-edit-platforms'
import { DUPLICATE_NOTE, publishedEditGuidance } from '@/lib/posts/published-edit-guidance'

const live = (platform: string, postId: string, publishedUrl?: string) => ({
  platform,
  status: 'published',
  platformStatus: { [platform]: { status: 'success', postId, ...(publishedUrl ? { publishedUrl } : {}) } },
})

describe('publishedEditGuidance', () => {
  it('YouTube: the thumbnail in Antwork (#3568), YouTube Studio for the rest, by its id', () => {
    const g = publishedEditGuidance(live('youtube', 'AbCdEfGhIjK', 'https://youtu.be/AbCdEfGhIjK'))
    expect(g.canChangeInAntwork).toEqual(['thumbnail'])
    expect(g.message).toMatch(/^On YouTube Antwork can change the live post's thumbnail\. Anything else is changed in YouTube Studio/)
    expect(g.manualEdit.where).toBe('YouTube Studio')
    expect(g.manualEdit.url).toBe('https://studio.youtube.com/video/AbCdEfGhIjK/edit')
    expect(g.message).toContain('visibility (private, unlisted or public)')
    expect(g.message).toContain(DUPLICATE_NOTE)
  })

  it("Instagram: the caption is edited in the app, at the post's own link", () => {
    const g = publishedEditGuidance(live('instagram', '1789', 'https://www.instagram.com/reel/abc/'))
    expect(g.canChangeInAntwork).toEqual([])
    expect(g.manualEdit).toEqual(expect.objectContaining({ where: 'the Instagram app', url: 'https://www.instagram.com/reel/abc/' }))
    expect(g.message).toMatch(/^Antwork cannot change anything on a live Instagram post\. To change it, use the Instagram app/)
  })

  it('LinkedIn: the text in Antwork, anything else on LinkedIn', () => {
    const g = publishedEditGuidance(live('linkedin', 'urn:li:share:1', 'https://www.linkedin.com/feed/update/urn:li:share:1'))
    expect(g.canChangeInAntwork).toEqual(['text'])
    expect(g.message).toMatch(/^On LinkedIn Antwork can change only the live post's text, sent alone\. Anything else is changed in LinkedIn/)
  })

  it('an unknown platform still answers, without a rule', () => {
    const g = publishedEditGuidance({ platform: 'myspace', status: 'published' })
    expect(g.canChangeInAntwork).toEqual([])
    expect(g.message).toContain(DUPLICATE_NOTE)
  })

  it('names text as editable exactly where the live edit exists', () => {
    const table = rules.publishedEdits as unknown as Record<string, { antwork?: string[] } | string>
    const withText = Object.entries(table)
      .filter(([, r]) => typeof r === 'object' && r.antwork?.includes('text'))
      .map(([p]) => p)
      .sort()
    expect(withText).toEqual([...LIVE_EDIT_PLATFORMS].sort())
    for (const p of Object.keys(rules.platforms)) expect(table[p]).toBeDefined()
  })
})
