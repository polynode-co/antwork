/**
 * The calendar's status colours and its legend filter (2026-11-19): every
 * status has its own colour from the surface tokens, drafts start hidden, a
 * legend click toggles one status, and the choice survives a reload per user.
 */
import fs from 'fs'
import path from 'path'
import {
  DEFAULT_HIDDEN_STATUSES,
  STATUS_TONE,
  countByStatus,
  isStatusShown,
  legendStatuses,
  readHiddenStatuses,
  statusFilterKey,
  toggleStatus,
  visiblePosts,
  writeHiddenStatuses,
} from '@/components/calendar/calendar-status'
import type { PostStatus } from '@/components/calendar/calendar-v3'
import { groupPostsByCampaign } from '@/components/posts/shared/post-groups'
import { campaignStatusOf } from '@/components/calendar/calendar-posts'
import type { ScheduledPost } from '@/types/database'

function memoryStorage(initial: Record<string, string> = {}) {
  const data = { ...initial }
  return {
    data,
    getItem: (k: string) => (k in data ? data[k] : null),
    setItem: (k: string, v: string) => {
      data[k] = v
    },
  }
}

describe('status colours', () => {
  it('maps scheduled blue, draft grey, published green, failed red, to approve orange', () => {
    expect(STATUS_TONE.scheduled).toMatchObject({ edge: 'border-l-info', dot: 'bg-info', bar: 'bg-info' })
    expect(STATUS_TONE.draft).toMatchObject({ edge: 'border-l-ink-muted', tint: 'bg-band', bar: 'bg-ink-muted' })
    expect(STATUS_TONE.draft.dot).toContain('border-dashed')
    expect(STATUS_TONE.published).toMatchObject({ edge: 'border-l-ok', dot: 'bg-ok', bar: 'bg-ok' })
    expect(STATUS_TONE.failed).toMatchObject({ edge: 'border-l-danger', dot: 'bg-danger', bar: 'bg-danger' })
    expect(STATUS_TONE.pending_approval).toMatchObject({ edge: 'border-l-flame', bar: 'bg-flame' })
  })

  it('gives every status a distinct edge colour', () => {
    const edges = Object.values(STATUS_TONE).map((t) => t.edge)
    expect(new Set(edges).size).toBe(edges.length)
  })

  it('uses only named colour tokens, never a raw hex', () => {
    for (const tone of Object.values(STATUS_TONE)) {
      expect(Object.values(tone).join(' ')).not.toMatch(/#[0-9a-f]{3,6}/i)
    }
  })

  it('names tokens that exist in the Tailwind palette', () => {
    const config = fs.readFileSync(path.join(process.cwd(), 'tailwind.config.js'), 'utf8')
    for (const token of ['info', 'ok', 'danger', 'flame', 'band']) expect(config).toMatch(new RegExp(`\\b${token}:`))
  })
})

describe('status filter', () => {
  it('hides drafts by default and shows everything else', () => {
    expect(DEFAULT_HIDDEN_STATUSES).toEqual(['draft'])
    const hidden = [...DEFAULT_HIDDEN_STATUSES]
    expect(isStatusShown('draft', hidden)).toBe(false)
    for (const s of ['scheduled', 'published', 'failed', 'pending_approval'] as PostStatus[]) {
      expect(isStatusShown(s, hidden)).toBe(true)
    }
  })

  it('always draws a status the app cannot place', () => {
    expect(isStatusShown('unknown', ['scheduled', 'draft', 'published', 'failed', 'pending_approval'])).toBe(true)
  })

  it('toggles one status off and back on', () => {
    const off = toggleStatus(['draft'], 'published')
    expect(off.sort()).toEqual(['draft', 'published'])
    expect(toggleStatus(off, 'draft')).toEqual(['published'])
    expect(toggleStatus(['draft'], 'draft')).toEqual([])
  })

  it('filters post by post before versions fold, so a draft version drops and its siblings stay', () => {
    const at = new Date(2026, 10, 21, 9, 30)
    const posts = [
      { id: 'a', status: 'scheduled', campaignId: 'c1', scheduledFor: at },
      { id: 'b', status: 'draft', campaignId: 'c1', scheduledFor: at },
      { id: 'c', status: 'draft', scheduledFor: at },
    ] as ScheduledPost[]
    const statusOf = (p: ScheduledPost) => p.status as PostStatus
    const shown = visiblePosts(posts, statusOf, ['draft'])
    expect(shown.map((p) => p.id)).toEqual(['a'])
    const entries = groupPostsByCampaign(shown)
    expect(entries).toHaveLength(1)
    expect(campaignStatusOf(entries[0].posts.map(statusOf))).toBe('scheduled')
    expect(visiblePosts(posts, statusOf, []).map((p) => p.id)).toEqual(['a', 'b', 'c'])
  })

  it('counts every status in the period, hidden ones included', () => {
    const statuses: PostStatus[] = ['scheduled', 'scheduled', 'draft', 'failed']
    expect(countByStatus(statuses, (s) => s)).toEqual({ scheduled: 2, draft: 1, failed: 1 })
  })

  it('lists To approve in the legend only when the calendar shows it', () => {
    expect(legendStatuses(false)).toEqual(['scheduled', 'draft', 'published', 'failed'])
    expect(legendStatuses(true)).toEqual(['scheduled', 'draft', 'published', 'failed', 'pending_approval'])
  })
})

describe('status filter persistence', () => {
  it('namespaces the key per user', () => {
    expect(statusFilterKey('uid-1')).toBe('antwork:calendar:statuses:uid-1')
    expect(statusFilterKey(undefined)).toBe('antwork:calendar:statuses')
  })

  it('round-trips the hidden statuses', () => {
    const storage = memoryStorage()
    writeHiddenStatuses(storage, 'k', ['published', 'failed'])
    expect(readHiddenStatuses(storage, 'k')).toEqual(['published', 'failed'])
    writeHiddenStatuses(storage, 'k', [])
    expect(readHiddenStatuses(storage, 'k')).toEqual([])
  })

  it('falls back to the defaults on nothing stored, garbage, a wrong shape, or no storage', () => {
    expect(readHiddenStatuses(memoryStorage(), 'k')).toEqual(['draft'])
    expect(readHiddenStatuses(memoryStorage({ k: '{not json' }), 'k')).toEqual(['draft'])
    expect(readHiddenStatuses(memoryStorage({ k: '["draft"]' }), 'k')).toEqual(['draft'])
    expect(readHiddenStatuses(memoryStorage({ k: '{"hidden":"draft"}' }), 'k')).toEqual(['draft'])
    expect(readHiddenStatuses(null, 'k')).toEqual(['draft'])
    const throwing = { getItem: () => { throw new Error('blocked') } }
    expect(readHiddenStatuses(throwing, 'k')).toEqual(['draft'])
  })

  it('drops statuses it does not know', () => {
    expect(readHiddenStatuses(memoryStorage({ k: '{"hidden":["draft","bogus","unknown"]}' }), 'k')).toEqual(['draft'])
  })

  it('survives a storage that refuses writes', () => {
    const refusing = { setItem: () => { throw new Error('quota') } }
    expect(() => writeHiddenStatuses(refusing, 'k', ['draft'])).not.toThrow()
  })
})
