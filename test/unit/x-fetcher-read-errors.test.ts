/**
 * The X fetcher used to `break` on any non-OK response and return what it had,
 * so a refused first page came back as an account with no posts, and was kept
 * a week as that. A refused first page now throws
 * `PlatformReadError`; a refused later page still returns the posts read.
 */
jest.mock('@/lib/platforms/x/token', () => ({ isXTokenExpired: () => false, refreshXToken: jest.fn() }))
jest.mock('@/lib/utils', () => ({ sleep: async () => undefined }))

import { fetchHistoricalPosts } from '@/lib/platforms/x/fetcher'
import { isPlatformReadError } from '@/lib/platforms/common/platform-read-error'
import type { SocialAccount } from '@/types/database'

const account = { id: 'a1', workspaceId: 'w1', accountId: '42', accessToken: 't', accountHandle: 'h' } as unknown as SocialAccount
const page = (ids: string[], next?: string) =>
  new Response(
    JSON.stringify({
      data: ids.map((id) => ({ id, text: `t${id}`, created_at: '2026-11-06T10:00:00Z', public_metrics: { like_count: 1 } })),
      meta: next ? { next_token: next } : {},
    }),
    { status: 200 }
  )

const fetchMock = jest.fn()
beforeEach(() => {
  fetchMock.mockReset()
  global.fetch = fetchMock as unknown as typeof fetch
  jest.spyOn(console, 'log').mockImplementation(() => undefined)
  jest.spyOn(console, 'warn').mockImplementation(() => undefined)
})

it('throws a PlatformReadError when X refuses the first page', async () => {
  fetchMock.mockResolvedValue(new Response('{"detail":"Your monthly spend cap has been reached."}', { status: 403 }))
  const error = await fetchHistoricalPosts(account, { maxPosts: 10 }).catch((e: unknown) => e)
  expect(isPlatformReadError(error)).toBe(true)
  expect((error as { status: number }).status).toBe(403)
})

it('returns the posts already read when a later page fails', async () => {
  fetchMock
    .mockResolvedValueOnce(page(['1', '2'], 'next'))
    .mockResolvedValueOnce(new Response('oops', { status: 503 }))
  const posts = await fetchHistoricalPosts(account, { maxPosts: 10 })
  expect(posts.map((p) => p.platformPostId)).toEqual(['1', '2'])
})

it('returns an empty list only when X answered with no posts', async () => {
  fetchMock.mockResolvedValue(page([]))
  expect(await fetchHistoricalPosts(account, { maxPosts: 10 })).toEqual([])
})

it('never asks X for fewer than 5 posts, its floor, and returns only those asked for', async () => {
  fetchMock.mockResolvedValue(page(['1', '2', '3', '4', '5']))
  const posts = await fetchHistoricalPosts(account, { maxPosts: 3 })
  expect(new URL(fetchMock.mock.calls[0][0] as string).searchParams.get('max_results')).toBe('5')
  expect(posts.map((p) => p.platformPostId)).toEqual(['1', '2', '3'])
})

it('keeps a later page at the floor too', async () => {
  fetchMock.mockResolvedValueOnce(page(['1', '2', '3', '4', '5', '6', '7', '8'], 'next')).mockResolvedValueOnce(page(['9', '10']))
  const posts = await fetchHistoricalPosts(account, { maxPosts: 10 })
  expect(new URL(fetchMock.mock.calls[1][0] as string).searchParams.get('max_results')).toBe('5')
  expect(posts).toHaveLength(10)
})
