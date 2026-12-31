/**
 * More files than a platform publishes in one post are refused before the
 * send, not by the publisher after it (#3539: a Telegram album of 20 failed
 * at publish, and 10 had to be removed one at a time).
 *
 * Only the platforms whose publisher refuses past `maxTotalItems` are
 * enforced (`maxTotalItemsEnforced`). Instagram's documented 10 is not: a
 * 20-file carousel published, so a guard there would refuse posts that work.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const docs = new Map<string, Record<string, unknown>>()

jest.mock('firebase-admin/firestore', () => ({
  Timestamp: { now: () => ({ __ts: 'now' }), fromDate: (d: Date) => ({ __ts: d.toISOString() }) },
}))
jest.mock('@/lib/firebase-admin', () => {
  const adminDb = {
    collection: () => ({
      doc: (id: string) => ({
        create: jest.fn(async (data: Record<string, unknown>) => {
          docs.set(id, data)
        }),
        get: jest.fn(async () => ({ exists: docs.has(id), data: () => docs.get(id) })),
        update: jest.fn(async () => undefined),
        set: jest.fn(async () => undefined),
      }),
      where: () => ({ where: () => ({ get: async () => ({ docs: [] }) }), get: async () => ({ docs: [] }) }),
    }),
    getAll: jest.fn(async () => []),
  }
  return { getAdminDb: () => adminDb }
})
jest.mock('@/lib/webhooks/emit', () => ({ emitPostEvent: jest.fn(async () => undefined) }))
jest.mock('@/lib/server-analytics',() => ({ captureServer: jest.fn(async () => undefined) }))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn(async () => undefined) }))
jest.mock('@/services/cloud-tasks-service', () => ({
  CloudTasksService: { schedulePost: jest.fn(async () => 'projects/p/locations/l/queues/q/tasks/t') },
}))
jest.mock('@/lib/posts/commit-post', () => {
  let seq = 0
  return {
    commitPost: jest.fn(async () => ({ postId: `post-${++seq}`, quota: {} })),
    PostQuotaExceededError: class extends Error {},
  }
})
jest.mock('@/lib/services/token-validation-service', () => ({
  validateTokensForScheduledDate: jest.fn(async () => ({ errors: [], warnings: [], results: [] })),
  ensureTokensValidForScheduledDate: jest.fn(async () => ({ refreshed: 0, failed: 0, results: [] })),
}))

import { findMediaCountProblem, mediaCountMessage } from '@/lib/platforms/common/media-specs'
import { checkMediaForPublish } from '@/lib/posts/post-readiness'
import { createPosts, type ResolvedTarget } from '@/lib/posts/create-posts'
import { TELEGRAM_MAX_MEDIA } from '@/lib/platforms/telegram/publisher'
import { DISCORD_MAX_ATTACHMENTS } from '@/lib/platforms/discord/publisher'
import { SLACK_MAX_FILES } from '@/lib/platforms/slack/publisher'
import { BLUESKY_MAX_IMAGES } from '@/lib/platforms/bluesky/publisher'
import { MASTODON_MAX_IMAGES } from '@/lib/platforms/mastodon/publisher'
import rules from '@/lib/platforms/common/platform-rules.json'
import en from '@/messages/en.json'
import es from '@/messages/es.json'

const photo = (i: number) =>
  `https://firebasestorage.googleapis.com/v0/b/bkt/o/${encodeURIComponent(`workspaces/ws-1/media/p${i}.jpg`)}?alt=media&token=t`
const photos = (n: number) => Array.from({ length: n }, (_, i) => photo(i))

const TELEGRAM_11 = 'Telegram posts take up to 10 files, and this one has 11. Remove 1.'

describe('the shared rule', () => {
  it('names the limit and how many to remove', () => {
    const problem = findMediaCountProblem('telegram', 11)
    expect(problem).toEqual({ count: 11, max: 10 })
    expect(mediaCountMessage('telegram', problem!)).toBe(TELEGRAM_11)
    expect(mediaCountMessage('google_business', findMediaCountProblem('google_business', 2)!)).toBe(
      'Google Business Profile posts take one file, and this one has 2. Keep one.',
    )
  })

  it('lets a post at the limit through', () => {
    expect(findMediaCountProblem('telegram', 10)).toBeNull()
    expect(findMediaCountProblem('google_business', 1)).toBeNull()
  })

  it('leaves the platforms whose publisher takes more alone', () => {
    expect(rules.maxTotalItemsEnforced).toEqual(['telegram', 'discord', 'slack', 'google_business', 'bluesky', 'mastodon', 'tiktok'])
    for (const platform of ['instagram', 'threads', 'facebook', 'linkedin', 'x', 'pinterest']) {
      expect(findMediaCountProblem(platform, 21)).toBeNull()
    }
  })

  it('enforces the same number each publisher refuses past', () => {
    const max = (p: string) => (rules.platforms as Record<string, { maxTotalItems: number }>)[p].maxTotalItems
    expect(max('telegram')).toBe(TELEGRAM_MAX_MEDIA)
    expect(max('discord')).toBe(DISCORD_MAX_ATTACHMENTS)
    expect(max('slack')).toBe(SLACK_MAX_FILES)
    expect(max('bluesky')).toBe(BLUESKY_MAX_IMAGES)
    expect(max('mastodon')).toBe(MASTODON_MAX_IMAGES)
    expect(max('google_business')).toBe(1)
  })
})

describe('readiness (draft notice, dispatch, attach_media)', () => {
  it('refuses 11 files on Telegram with the count', () => {
    expect(checkMediaForPublish('telegram', photos(11))).toMatchObject({
      error: 'unsupported_media',
      message: TELEGRAM_11,
      mediaCount: 11,
      maxMediaItems: 10,
    })
  })

  it('passes 10 on Telegram and 20 on Instagram', () => {
    expect(checkMediaForPublish('telegram', photos(10))).toBeNull()
    expect(checkMediaForPublish('instagram', photos(20))).toBeNull()
  })
})

describe('posts/create (web, API, MCP)', () => {
  const resolved = new Map<string, ResolvedTarget>([
    ['acc-tg', { ref: 'acc-tg', accountId: 'acc-tg', platform: 'telegram', label: 'Channel', active: true }],
    ['acc-ig', { ref: 'acc-ig', accountId: 'acc-ig', platform: 'instagram', label: 'Shop', active: true }],
  ])

  beforeEach(() => docs.clear())

  it('refuses the Telegram target alone, with the same message', async () => {
    const result = await createPosts({
      ownerId: 'user-1',
      workspaceId: 'ws-1',
      content: { text: 'New stock', mediaUrls: photos(11) },
      scheduledDate: new Date('2026-12-01T09:00:00Z'),
      isDraft: false,
      publishNow: false,
      status: 'scheduled',
      createdVia: 'web',
      surface: 'internal_schedule',
      resolved,
      targets: ['acc-tg', 'acc-ig'],
      docIdFor: (i) => `req-${i}`,
    })
    expect(result.posts.map((p) => [p.ref, p.status, p.reason])).toEqual([
      ['acc-tg', 'rejected', 'unsupported_media'],
      ['acc-ig', 'queued', undefined],
    ])
    expect(JSON.stringify(result)).toContain(TELEGRAM_11)
  })
})

describe('the composer', () => {
  it('blocks on it and ships the copy in both locales', () => {
    const bar = readFileSync(join(process.cwd(), 'src/components/workspace/compose/validation-bar.tsx'), 'utf8')
    const block = bar.slice(bar.indexOf('findMediaCountProblem(platformName'), bar.indexOf('// Validate platform-specific configuration'))
    expect(block).toContain('mediaValid = false')
    expect(block).toContain("t('tooManyFiles'")
    expect(bar).toContain('mixError ?? countError ??')

    const enV = (en as unknown as { compose: { validation: Record<string, string> } }).compose.validation
    const esV = (es as unknown as { compose: { validation: Record<string, string> } }).compose.validation
    const filled = enV.tooManyFiles
      .replace('{platform}', 'Telegram')
      .replace('{max}', '10')
      .replace('{count}', '11')
      .replace('{remove}', '1')
    expect(filled).toBe(TELEGRAM_11)
    for (const key of ['tooManyFiles', 'tooManyFilesOne']) {
      expect(esV[key]).toBeTruthy()
      expect(esV[key]).not.toBe(enV[key])
    }
  })
})
