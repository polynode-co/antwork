/**
 * The TikTok and Shorts previews draw the caption, gradient and side buttons
 * over a playable video. Once it plays, the video hands over its native
 * controls along the bottom edge, so anything drawn on top of it has to let
 * clicks through, or the author presses the caption instead of pause or the
 * progress bar. TikTok's "more" is the one part of the caption that takes a
 * click.
 */
jest.mock('next-intl', () => {
  const en = jest.requireActual('@/messages/en.json')
  return {
    useTranslations: (ns: string) => (key: string, values: Record<string, unknown> = {}) => {
      const text = `${ns}.${key}`.split('.').reduce((node: any, part) => node?.[part], en) // eslint-disable-line @typescript-eslint/no-explicit-any
      return String(text ?? key).replace(/\{(\w+)\}/g, (m, name) => (name in values ? String(values[name]) : m))
    },
  }
})
jest.mock('@/contexts/workspace-context', () => ({ useWorkspace: () => ({ currentWorkspace: null }) }))

import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ComposePreviewCard } from '@/components/workspace/compose/compose-preview-card'
import type { ScheduledPost, SocialAccount } from '@/types/database'

const SOURCE = readFileSync(join(__dirname, '../../src/components/workspace/compose/compose-preview-card.tsx'), 'utf8')

/** The body of one card component, from its declaration to the next top-level function. */
function body(name: string): string {
  const start = SOURCE.indexOf(`function ${name}(`)
  expect(start).toBeGreaterThan(-1)
  const end = SOURCE.indexOf('\nfunction ', start + 1)
  return SOURCE.slice(start, end === -1 ? undefined : end)
}

describe('overlays on a playable preview video', () => {
  it.each(['TikTokCard', 'YouTubeShortCard'])('%s: every layer over the video lets clicks through', (name) => {
    const overlays = [...body(name).matchAll(/<div className=(?:"([^"]*)"|\{cn\('([^']*)')/g)]
      .map((m) => m[1] ?? m[2])
      .filter((cls) => /(^|\s)absolute(\s|$)/.test(cls))
    expect(overlays.length).toBeGreaterThanOrEqual(3)
    for (const cls of overlays) expect(cls).toMatch(/(^|\s)pointer-events-none(\s|$)/)
  })

  it('TikTok: the caption lets clicks through and its "more" still takes one', () => {
    const account = { id: 'acc', platform: 'tiktok', accountName: 'Example', accountHandle: 'example' } as SocialAccount
    const post = {
      content: { text: 'A caption long enough to fold behind the more button in the TikTok preview card.', mediaUrls: ['https://example.com/clip.mp4'] },
    } as unknown as ScheduledPost
    const html = renderToStaticMarkup(<ComposePreviewCard post={post} account={account} />)

    const caption = html.match(/<div class="([^"]*bottom-3\.5[^"]*)">/)
    expect(caption?.[1]).toMatch(/(^|\s)pointer-events-none(\s|$)/)
    const more = html.match(/<button type="button" class="([^"]*)">more<\/button>/)
    expect(more?.[1]).toMatch(/(^|\s)pointer-events-auto(\s|$)/)
  })
})
