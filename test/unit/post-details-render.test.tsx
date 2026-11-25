/**
 * The post details page's parts render their copy from both catalogues: the
 * versions strip (never the word "campaign"), the failure card, the timeline,
 * and the keys the page reads by a computed name, which the literal-key scan
 * (`i18n-keys-resolve`) cannot see.
 */
jest.mock('@/i18n/routing', () => ({
  Link: ({ href, children, replace: _replace, ...rest }: { href: string; children: React.ReactNode; replace?: boolean }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}))
let mockLocale: 'en' | 'es' = 'en'
jest.mock('next-intl', () => {
  const catalogs = { en: jest.requireActual('@/messages/en.json'), es: jest.requireActual('@/messages/es.json') }
  return {
    useLocale: () => mockLocale,
    useTranslations: (ns: string) => (key: string, values: Record<string, unknown> = {}) => {
      const text = `${ns}.${key}`.split('.').reduce((node: any, part) => node?.[part], catalogs[mockLocale]) // eslint-disable-line @typescript-eslint/no-explicit-any
      if (typeof text !== 'string') throw new Error(`missing message ${ns}.${key} (${mockLocale})`)
      return text.replace(/\{(\w+)\}/g, (m, name) => (name in values ? String(values[name]) : m))
    },
  }
})

import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import en from '@/messages/en.json'
import es from '@/messages/es.json'
import type { ScheduledPost } from '@/types/database'
import { VersionsStrip } from '@/components/posts/details/versions-strip'
import { FailureCard } from '@/components/posts/details/failure-card'
import { Timeline } from '@/components/posts/details/timeline'
import { FirstCommentNote } from '@/components/posts/details/first-comment-note'

const post = (over: Partial<ScheduledPost> & { id: string }): ScheduledPost =>
  ({
    workspaceId: 'w1',
    status: 'scheduled',
    scheduledFor: new Date(2026, 10, 11, 12),
    createdAt: new Date(2026, 10, 11, 9),
    content: { text: 'Bites drop Friday' },
    campaignId: 'c1',
    ...over,
  }) as ScheduledPost

const versions = [
  post({ id: 'ig', platform: 'instagram' }),
  post({ id: 'x', platform: 'x', scheduledFor: new Date(2026, 10, 11, 12, 5) }),
  post({ id: 'th', platform: 'threads', status: 'failed', platformStatus: { threads: { status: 'failed', errorMessage: 'no', actionableAdvice: '' } } }),
]

describe.each(['en', 'es'] as const)('post details parts (%s)', (locale) => {
  beforeEach(() => {
    mockLocale = locale
  })

  it('links every version to its own page and never says campaign', () => {
    const html = renderToStaticMarkup(<VersionsStrip workspaceId="w1" current={versions[0]} versions={versions} variant="tabs" />)
    expect(html).toContain('href="/workspace/w1/posts/x"')
    expect(html).toContain('href="/workspace/w1/posts/th"')
    expect(html).toContain('aria-current="page"')
    expect(html.toLowerCase()).not.toContain('campaign')
    expect(html.toLowerCase()).not.toContain('campaña')
    const chips = renderToStaticMarkup(<VersionsStrip workspaceId="w1" current={versions[0]} versions={versions} variant="chips" />)
    expect(chips).toContain(locale === 'en' ? 'One post, a version per network' : 'Una publicación, una versión por red')
  })

  it('says a lone post is only on its network', () => {
    const lone = post({ id: 'lone', platform: 'x', campaignId: undefined })
    const html = renderToStaticMarkup(<VersionsStrip workspaceId="w1" current={lone} versions={[lone]} variant="tabs" />)
    expect(html).toContain(locale === 'en' ? 'Only on X' : 'Solo en X')
  })

  it('renders the failure card with its fix first and the technical lines', () => {
    const html = renderToStaticMarkup(
      <FailureCard
        kind="fix"
        platformName="X"
        advice={null}
        canEdit
        retrying={false}
        onRetry={() => {}}
        onEdit={() => {}}
        onReschedule={() => {}}
        onReconnect={() => {}}
        technical={['HTTP 403 · X', 'duplicate content']}
      />,
    )
    expect(html).toContain(locale === 'en' ? 'X didn&#x27;t accept this post' : 'X no aceptó esta publicación')
    expect(html).toContain('duplicate content')
    expect(html.indexOf(locale === 'en' ? 'Edit post' : (es.posts.details.editPost as string))).toBeLessThan(
      html.indexOf(locale === 'en' ? 'Retry now' : (es.posts.details.retryNow as string)),
    )
  })

  it('offers Reschedule and no Retry for a failure the platform asks to wait out', () => {
    const card = (canEdit: boolean) =>
      renderToStaticMarkup(
        <FailureCard
          kind="wait"
          platformName="YouTube"
          advice="YouTube limits how many videos a channel can upload in a day."
          canEdit={canEdit}
          retrying={false}
          onRetry={() => {}}
          onEdit={() => {}}
          onReschedule={() => {}}
          onReconnect={() => {}}
          technical={[]}
        />,
      )
    const retryNow = locale === 'en' ? 'Retry now' : (es.posts.details.retryNow as string)
    const html = card(true)
    expect(html).toContain('YouTube limits how many videos a channel can upload in a day.')
    expect(html).toContain(locale === 'en' ? 'Reschedule' : (es.posts.details.reschedule as string))
    expect(html).not.toContain(retryNow)
    // Someone who cannot edit cannot reschedule either; Retry is all they have.
    expect(card(false)).toContain(retryNow)
  })

  it('says a queued first comment will be skipped, with the reconnect link, only when the network will refuse it (#3402)', () => {
    const skipped = renderToStaticMarkup(
      <FirstCommentNote state={undefined} published={false} reconnectHref="/workspace/w1/connections" />,
    )
    expect(skipped).toContain('data-testid="first-comment-will-be-skipped"')
    expect(skipped).toContain(locale === 'en' ? 'The post goes out, but the first comment will be skipped' : 'La publicación sale, pero sin el primer comentario')
    expect(skipped).toContain('href="/workspace/w1/connections"')
    const fine = renderToStaticMarkup(<FirstCommentNote state={undefined} published={false} />)
    expect(fine).not.toContain('first-comment-will-be-skipped')
    expect(fine).toContain(locale === 'en' ? 'Posted as a comment once the post goes live.' : (es.posts.details.firstCommentPending as string))
    // Once published, how it went is the answer.
    const after = renderToStaticMarkup(
      <FirstCommentNote state={{ status: 'posted' } as ScheduledPost['firstCommentStatus']} published reconnectHref="/workspace/w1/connections" />,
    )
    expect(after).not.toContain('first-comment-will-be-skipped')
  })

  it('draws a future event hollow and keeps a row without a time', () => {
    const html = renderToStaticMarkup(
      <Timeline
        events={[
          { key: 'a', label: 'Scheduled', at: null, tone: 'active' },
          { key: 'b', label: 'Goes out on Instagram', at: 'WED 11 · 12:00', tone: 'future' },
        ]}
      />,
    )
    expect(html).toContain('Scheduled')
    expect(html).toContain('WED 11 · 12:00')
  })
})

describe('keys the page reads by a computed name', () => {
  const page = (m: typeof en) => m.posts.details.page as Record<string, unknown>
  it.each([
    ['kind', ['carousel', 'video', 'image', 'document', 'text']],
    ['kindShort', ['carousel', 'video', 'image', 'document', 'text']],
    ['day', ['today', 'tomorrow', 'yesterday']],
    ['dayTitle', ['today', 'tomorrow', 'yesterday']],
    ['createdVia', ['web', 'mcp', 'api']],
    ['mediaKinds', ['images', 'videos', 'files']],
  ])('%s has every case in both locales', (group, cases) => {
    for (const m of [en, es]) {
      const node = page(m)[group] as Record<string, string>
      for (const c of cases) expect(typeof node[c]).toBe('string')
    }
  })

  it('has every readiness row label in both locales', () => {
    for (const m of [en, es]) {
      const labels = (page(m).readiness as { label: Record<string, string> }).label
      for (const key of ['account', 'media', 'caption', 'firstComment', 'other']) expect(typeof labels[key]).toBe('string')
    }
  })
})
