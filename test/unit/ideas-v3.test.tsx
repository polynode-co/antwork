/**
 * Ideas v3 (Pencil yCUzr, cGSeU, K6Agla, MPRGt): the Ideas tab lists open
 * ideas then the ones drafted this month, an idea has its own page with
 * "Turn into post" or what it became, and every message key either surface
 * reads exists in English and Spanish.
 */
jest.mock('sonner', () => ({ toast: { success: jest.fn(), error: jest.fn() } }))
jest.mock('@/components/auth/auth-context', () => ({
  useAuth: () => ({ user: { uid: 'me', displayName: 'Iker González', getIdToken: async () => 't' } }),
}))
jest.mock('@/i18n/routing', () => {
  const React = jest.requireActual('react')
  return {
    Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => React.createElement('a', { href, ...rest }, children),
    useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
  }
})
jest.mock('@/lib/error-reporting', () => ({ reportHandledError: jest.fn() }))

let mockPosts: unknown[] = []
jest.mock('@/contexts/workspace-context', () => ({
  useWorkspace: () => ({ scheduledPosts: mockPosts, refreshPosts: jest.fn(), currentWorkspace: { id: 'w', name: 'Nighthawk' } }),
}))
jest.mock('@/components/forms/shared/platform-selector', () => ({
  useSocialAccounts: () => ({
    socialAccounts: [
      { id: 'ig', platform: 'instagram', accountHandle: 'nighthawkpizza', accountName: 'Nighthawk', isActive: true },
      { id: 'fb', platform: 'facebook', accountHandle: '', accountName: 'Nighthawk Pizza', isActive: true },
    ],
  }),
}))

// next-intl ships ESM jest cannot load; this reads the real catalogs, records
// any key that is missing in either locale, and fills simple `{arg}`s.
const missing = new Set<string>()
let mockLocale: 'en' | 'es' = 'en'
jest.mock('next-intl', () => {
  const catalogs = { en: jest.requireActual('@/messages/en.json'), es: jest.requireActual('@/messages/es.json') }
  const read = (loc: 'en' | 'es', path: string) => path.split('.').reduce((node: any, part) => node?.[part], catalogs[loc]) // eslint-disable-line @typescript-eslint/no-explicit-any
  return {
    useLocale: () => mockLocale,
    useTranslations: (ns: string) => (key: string, values: Record<string, unknown> = {}) => {
      const path = `${ns}.${key}`
      for (const loc of ['en', 'es'] as const) if (typeof read(loc, path) !== 'string') missing.add(`${loc}:${path}`)
      return String(read(mockLocale, path) ?? key).replace(/\{(\w+)\}/g, (m, name) => (name in values ? String(values[name]) : m))
    },
  }
})

import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { PublicIdea } from '@/lib/ideas/ideas'
import type { ScheduledPost } from '@/types/database'
import { IdeasView } from '@/components/posts/ideas/ideas-view'
import { IdeaDetail } from '@/components/posts/ideas/idea-detail'
import { addedLabel, draftSummary, networksList, savedBy, splitIdeas } from '@/components/posts/ideas/idea-model'

const NOW = new Date()
const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString()

function idea(over: Partial<PublicIdea> & { id: string }): PublicIdea {
  return {
    object: 'idea',
    workspaceId: 'w',
    title: 'Our supplier: the farm behind the honey',
    notes: 'Hot honey is our best seller.',
    links: ['https://bees.example/our-farm'],
    mediaUrls: ['https://cdn.example/hives-sunrise.jpg'],
    source: null,
    createdAt: ago(4 * 86_400_000),
    updatedAt: ago(4 * 86_400_000),
    convertedAt: null,
    convertedPostIds: [],
    createdBy: 'me',
    surface: 'web',
    fromPostId: null,
    ...over,
  }
}

const post = (id: string, status: string, platform: string, accountId: string) =>
  ({ id, status, platform, accountId, scheduledFor: new Date(), createdAt: new Date(), content: { text: 'Hot honey has a home.' } }) as unknown as ScheduledPost

const open = idea({ id: 'a' })
const fromAi = idea({ id: 'b', title: 'Pizza box art contest', surface: 'mcp', source: 'ChatGPT', createdAt: ago(12 * 60_000), mediaUrls: [] })
const drafted = idea({ id: 'c', title: 'Halloween slice reveal', convertedAt: ago(60_000), convertedPostIds: ['p1', 'p2'] })

beforeEach(() => missing.clear())

describe('Ideas tab', () => {
  it.each(['en', 'es'] as const)('lists open ideas, then the drafted ones with what they became (%s)', (locale) => {
    mockLocale = locale
    mockPosts = [post('p1', 'scheduled', 'instagram', 'ig'), post('p2', 'draft', 'facebook', 'fb')]
    const html = renderToStaticMarkup(
      <IdeasView workspaceId="w" ideas={[open, fromAi, drafted]} reloadIdeas={async () => {}} posts={mockPosts as ScheduledPost[]} draftCount={3} onOpenDrafts={() => {}} />,
    )
    expect(html).toContain('Our supplier: the farm behind the honey')
    expect(html).toContain('ChatGPT')
    expect(html).toContain('chatgpt-logo.png')
    expect(html).toContain('Halloween slice reveal')
    expect(html).toContain('href="/workspace/w/posts/ideas/a"')
    expect(html).toContain('href="/workspace/w/posts/ideas/new"')
    expect(html.indexOf('Our supplier')).toBeLessThan(html.indexOf('Halloween slice reveal'))
    expect([...missing]).toEqual([])
  })

  it('shows the three ways in when there are no ideas', () => {
    mockLocale = 'en'
    const html = renderToStaticMarkup(
      <IdeasView workspaceId="w" ideas={[]} reloadIdeas={async () => {}} posts={[]} draftCount={12} onOpenDrafts={() => {}} />,
    )
    expect(html).toContain('No ideas yet')
    expect(html).toContain('Ask your AI')
    expect(html).toContain('Open Drafts · 12')
    expect([...missing]).toEqual([])
  })
})

describe('Idea page', () => {
  it.each(['en', 'es'] as const)('offers Turn into post on an open idea (%s)', (locale) => {
    mockLocale = locale
    mockPosts = []
    const html = renderToStaticMarkup(<IdeaDetail workspaceId="w" ideaId="a" initialIdea={open} />)
    expect(html).toContain('Our supplier: the farm behind the honey')
    expect(html).toContain('@nighthawkpizza')
    expect(html).toContain('hives-sunrise.jpg')
    expect(html).not.toContain('PROPOSAL')
    expect([...missing]).toEqual([])
  })

  it.each(['en', 'es'] as const)('shows where a drafted idea went (%s)', (locale) => {
    mockLocale = locale
    mockPosts = [post('p1', 'scheduled', 'instagram', 'ig'), post('p2', 'draft', 'facebook', 'fb')]
    const html = renderToStaticMarkup(<IdeaDetail workspaceId="w" ideaId="c" initialIdea={drafted} />)
    expect(html).toContain('href="/workspace/w/compose?postId=p1"')
    expect(html).toContain('href="/workspace/w/compose?postId=p2"')
    expect([...missing]).toEqual([])
  })

  it('writes a new idea on the same page', () => {
    mockLocale = 'en'
    const html = renderToStaticMarkup(<IdeaDetail workspaceId="w" ideaId="new" />)
    expect(html).toContain('Save idea')
    expect([...missing]).toEqual([])
  })
})

describe('idea model', () => {
  it('names who saved it', () => {
    expect(savedBy(fromAi, 'me')).toEqual({ kind: 'ai', name: 'ChatGPT', logo: '/mcp-clients/chatgpt-logo.png' })
    expect(savedBy(open, 'me')).toEqual({ kind: 'you' })
    expect(savedBy({ ...open, createdBy: 'someone' }, 'me')).toEqual({ kind: 'teammate' })
  })

  it('says when it was added', () => {
    expect(addedLabel(ago(12 * 60_000), NOW, 'en')).toEqual({ kind: 'minutes', count: 12 })
    const old = new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate() - 40, 12)
    expect(addedLabel(old.toISOString(), NOW, 'en').kind).toBe('date')
  })

  it('splits open from drafted this month and counts what drafts became', () => {
    const { open: o, draftedThisMonth } = splitIdeas([open, drafted], NOW)
    expect(o.map((i) => i.id)).toEqual(['a'])
    expect(draftedThisMonth.map((i) => i.id)).toEqual(['c'])
    expect(draftSummary([post('p1', 'scheduled', 'x', 'x'), post('p2', 'draft', 'x', 'x')])).toEqual({ total: 2, scheduled: 1, published: 0, waiting: 1 })
  })

  it('lists networks for the AI prompt', () => {
    expect(networksList(['instagram', 'facebook'], 'and')).toBe('Instagram and Facebook')
    expect(networksList(['instagram', 'linkedin', 'threads'], 'y')).toBe('Instagram, LinkedIn y Threads')
  })
})
