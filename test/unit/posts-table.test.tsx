/**
 * The Posts v3 table renders flat: one row per account post, a post's
 * versions as equal rows joined by the table's edge, the status with its
 * reason, the network's own numbers, and never the word "campaign".
 */
jest.mock('@/components/auth/auth-context', () => ({ useAuth: () => ({ user: null }) }))
jest.mock('sonner', () => ({ toast: { success: jest.fn(), error: jest.fn() } }))
jest.mock('@/i18n/routing', () => ({ useRouter: () => ({ push: jest.fn() }) }))
jest.mock('@/components/posts/dialogs/schedule-post-modal', () => ({ SchedulePostModal: () => null }))
// Post now's outcome follower reads the workspace context and Firestore; rendering needs neither.
jest.mock('@/components/posts/use-publish-follower', () => ({ usePublishFollower: () => jest.fn(), publishTargetOf: jest.fn() }))
// next-intl ships ESM jest cannot load; this reads the real message files and
// fills simple `{arg}` placeholders, which is all these assertions need.
let mockLocale: 'en' | 'es' = 'en'
jest.mock('next-intl', () => {
  const catalogs = { en: jest.requireActual('@/messages/en.json'), es: jest.requireActual('@/messages/es.json') }
  return {
    useLocale: () => mockLocale,
    useTranslations: (ns: string) => (key: string, values: Record<string, unknown> = {}) => {
      const text = `${ns}.${key}`.split('.').reduce((node: any, part) => node?.[part], catalogs[mockLocale]) // eslint-disable-line @typescript-eslint/no-explicit-any
      return String(text ?? key).replace(/\{(\w+)\}/g, (m, name) => (name in values ? String(values[name]) : m))
    },
  }
})

import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { ScheduledPost, SocialAccount } from '@/types/database'
import { PostsTable, type PostRow } from '@/components/posts/tables/posts-table'
import { buildSections } from '@/components/posts/shared/post-sections'

const NOW = new Date(2026, 10, 11, 10)
const ig = { id: 'ig', platform: 'instagram', accountId: '1', accountName: 'Nighthawk', accountHandle: 'nighthawkpizza', isActive: true } as SocialAccount
const x = { id: 'x', platform: 'x', accountId: '2', accountName: 'Nighthawk', accountHandle: 'nighthawkpizza', isActive: true } as SocialAccount
const tt = { id: 'tt', platform: 'tiktok', accountId: '3', accountName: 'Nighthawk', accountHandle: 'nighthawkpizza', isActive: true } as SocialAccount

function row(account: SocialAccount, over: Partial<ScheduledPost> & { id: string }): PostRow {
  const post = {
    status: 'scheduled',
    platform: account.platform,
    accountId: account.id,
    scheduledFor: new Date(2026, 10, 11, 12),
    createdAt: new Date(2026, 10, 1),
    content: { text: 'Bites drop Friday.\nGarlic knots' },
    ...over,
  } as ScheduledPost
  return { post, platform: account.platform, account, platformStatus: 'scheduled', platformAccounts: [{ platform: account.platform, account }] }
}

function render(locale: 'en' | 'es', rows: PostRow[]) {
  mockLocale = locale
  return renderToStaticMarkup(
    <PostsTable sections={buildSections(rows, NOW)} now={NOW} selected={new Set()} onSelect={() => {}} onRowClick={() => {}} onEditPost={() => {}} />
  )
}

const rows = [
  row(ig, { id: 'lead', campaignId: 'c1', content: { text: 'Bites drop Friday.\nGarlic knots', mediaUrls: ['https://cdn/a.jpg', 'https://cdn/b.jpg'] } }),
  row(x, { id: 'version', campaignId: 'c1', scheduledFor: new Date(2026, 10, 11, 12, 5) }),
  row(x, {
    id: 'failed',
    status: 'failed',
    scheduledFor: new Date(2026, 10, 11, 9, 30),
    platformStatus: { x: { status: 'failed', errorMessage: 'duplicate', actionableAdvice: '' } },
  } as Partial<ScheduledPost> & { id: string }),
  row(tt, { id: 'tiktok', scheduledFor: new Date(2026, 10, 13, 18) }),
  row(ig, {
    id: 'pub',
    status: 'published',
    scheduledFor: new Date(2026, 10, 10, 19),
    publishedAt: new Date(2026, 10, 10, 19),
    platformStatus: { instagram: { status: 'success', postId: 'p' } },
    platformMetrics: { instagram: { metrics: { impressions: 1204, likes: 86, comments: 12, shares: 9 }, fetchedAt: NOW, platformPostId: 'p' } },
  } as Partial<ScheduledPost> & { id: string }),
]

describe('PostsTable', () => {
  it('renders sections and the first line of each post', () => {
    const html = render('en', rows)
    expect(html).toMatch(/Today · Wed (11 Nov|Nov 11)/)
    expect(html).toContain('This week')
    expect(html).toContain('Published · last 7 days')
    expect(html).toContain('Bites drop Friday.')
    expect(html).not.toContain('Garlic knots</span>')
    expect(html).toContain('Today 12:05')
  })

  it("joins a post's versions by the table edge, as equal rows a screen reader hears as versions", () => {
    const html = render('en', rows)
    // Desktop and phone each draw the two-version post once: one first, one last.
    expect(html.match(/data-group-edge="first"/g)).toHaveLength(2)
    expect(html.match(/data-group-edge="last"/g)).toHaveLength(2)
    expect(html).not.toContain('data-group-edge="middle"')
    expect(html).toContain('Version 1 of 2 of the same post')
    expect(html).toContain('Version 2 of 2 of the same post')
    expect(render('es', rows)).toContain('Versión 2 de 2 de la misma publicación')
    // No arrow, no indent, no quieter text on the versions that follow.
    expect(html).not.toContain('lucide-corner-down-right')
    expect(html).not.toContain('pl-5')
    // A divider starts a post: every desktop row but the second version has one.
    const desktopRows = [...html.matchAll(/<div role="row" class="([^"]*group\/row[^"]*)"/g)].map((m) => m[1])
    expect(desktopRows.map((c) => c.includes('border-t'))).toEqual([true, true, false, true, true])
  })

  it('marks nothing on a table of posts that each have one account', () => {
    const html = render('en', rows.filter((r) => r.post.id !== 'version'))
    expect(html).not.toContain('data-group-edge')
    expect(html).not.toContain('of the same post')
  })

  it('says what state each row is in, with the reason a post failed', () => {
    const html = render('en', rows)
    expect(html).toContain('Failed · duplicate')
    expect(html).toContain('Needs video')
    expect(html).toContain('Add a video')
    expect(html).toContain('+1')
  })

  it('shows the network numbers once published, and a dash before', () => {
    const html = render('en', rows)
    for (const n of ['1,204', '86', '12', '9']) expect(html).toContain(`>${n}<`)
    expect(html).toContain('1,204 views')
    expect(html).toContain('—')
  })

  it('gives each row its quick actions: a lead acts on all its versions, a failed post retries', () => {
    mockLocale = 'en'
    const html = renderToStaticMarkup(
      <PostsTable
        sections={buildSections(rows, NOW)}
        now={NOW}
        onEditPost={() => {}}
        onReusePost={() => {}}
        onDeletePost={() => {}}
      />
    )
    // Each desktop row's quick-action group, in the order the rows render.
    const groups = [...html.matchAll(/role="group"[^>]*>(.*?)<\/div>/g)].map((m) =>
      [...m[1].matchAll(/aria-label="([^"]+)"/g)].map((l) => l[1]),
    )
    const order = ['failed', 'lead', 'version', 'tiktok', 'pub']
    const labels = (id: string) => groups[order.indexOf(id)]
    expect(labels('lead')).toEqual(['Edit', 'Unschedule (all 2 versions)', 'Publish now (all 2 versions)', 'Duplicate', 'Delete (all 2 versions)'])
    expect(labels('version')).toEqual(['Edit', 'Unschedule', 'Publish now', 'Duplicate', 'Delete'])
    expect(labels('failed')).toEqual(['Edit', 'Retry', 'Duplicate', 'Delete'])
    expect(labels('pub')).toEqual(['View on Instagram', 'Duplicate'])
  })

  it('never says campaign, in either language', () => {
    expect(render('en', rows).toLowerCase()).not.toContain('campaign')
    expect(render('es', rows).toLowerCase()).not.toMatch(/campa[ñn]a/)
  })
})
