/** The YouTube page's form rules: what a video starts with, what stops its approval, and what an edit or a new text changes. */
import {
  answersOf,
  blockerOf,
  draftOf,
  draftOfUpload,
  mergeNewText,
  nextAfter,
  onlyTimeChanged,
  pickChannel,
  progressOf,
} from '@/components/youtube/review-state'
import type { ReviewChannel, ReviewVideo } from '@/lib/youtube-uploads/list'
import type { UploadView } from '@/lib/youtube-uploads/view'

const NOW = Date.parse('2027-01-10T10:00:00.000Z')
const LATER = '2027-01-14T16:00:00.000Z'
const EARLIER = '2027-01-09T16:00:00.000Z'

const video = (extra: Partial<ReviewVideo> = {}) =>
  ({ fileId: 'f1', title: 'Dough', description: 'Rest it', suggestedAt: LATER, settings: {}, ...extra }) as unknown as ReviewVideo
const channel = (extra: Partial<ReviewChannel> = {}) =>
  ({ id: 'yt-1', name: 'Nighthawk', connected: true, mayApprove: true, defaults: { madeForKids: false }, ...extra }) as unknown as ReviewChannel
const ready = () => ({ ...draftOf(video(), channel(), NOW), synthetic: false })

describe('what a video starts with', () => {
  it('never answers "AI-made or altered", whatever the defaults carry', () => {
    const defaults = { madeForKids: false, containsSyntheticMedia: true } as unknown as ReviewChannel['defaults']
    const settings = { containsSyntheticMedia: false } as unknown as ReviewVideo['settings']
    expect(draftOf(video({ settings }), channel({ defaults }), NOW).synthetic).toBeNull()
  })

  it('takes the suggested time, offers now when it passed, and asks when there is none', () => {
    expect(draftOf(video(), channel(), NOW)).toMatchObject({ when: 'time', at: LATER })
    expect(draftOf(video({ suggestedAt: EARLIER }), channel(), NOW)).toMatchObject({ when: 'now', at: null })
    const none = { ...draftOf(video({ suggestedAt: null }), channel(), NOW), synthetic: false }
    expect(none).toMatchObject({ when: 'time', at: null })
    expect(blockerOf(none, channel(), NOW)).toBe('time_missing')
  })
})

describe('what stops an approval', () => {
  it.each([
    ['not_allowed', {}, channel({ mayApprove: false })],
    ['needs_reviewer', {}, channel({ mayApprove: false, needsReviewer: true })],
    ['no_channel', {}, channel({ connected: false })],
    ['title_missing', { title: '  ' }, channel()],
    ['title_long', { title: 'x'.repeat(101) }, channel()],
    ['description_long', { description: 'x'.repeat(5001) }, channel()],
    ['kids', { madeForKids: null }, channel()],
    ['synthetic', { synthetic: null }, channel()],
    ['time_passed', { at: EARLIER }, channel()],
  ])('%s', (blocker, change, on) => {
    expect(blockerOf({ ...ready(), ...change }, on, NOW)).toBe(blocker)
  })

  it('nothing, once every answer is there', () => {
    expect(blockerOf(ready(), channel(), NOW)).toBeNull()
    expect(answersOf({ ...ready(), when: 'now' }).at).toBeNull()
  })
})

describe('text that changed while it was on screen', () => {
  it('replaces what the reviewer had not touched and keeps what they wrote', () => {
    const before = video()
    const after = video({ title: 'New title', description: 'New text', suggestedAt: '2027-01-15T16:00:00.000Z' })
    const merged = mergeNewText({ ...ready(), title: 'Mine' }, before, after, NOW)
    expect(merged).toMatchObject({ title: 'Mine', description: 'New text', at: '2027-01-15T16:00:00.000Z' })
  })
})

describe('an approved video', () => {
  const upload = { accountId: 'yt-1', title: 'Dough', description: '', privacyStatus: 'public', madeForKids: false, containsSyntheticMedia: true, scheduledFor: LATER, categoryId: '26', playlist: null, tags: [], hasCover: true } as unknown as UploadView

  it('keeps its answers, and tells a new time from any other change', () => {
    const draft = draftOfUpload(upload, NOW)
    expect(draft.synthetic).toBe(true)
    expect(onlyTimeChanged(draft, { ...draft, at: EARLIER })).toBe(true)
    expect(onlyTimeChanged(draft, { ...draft, at: EARLIER, title: 'Other' })).toBe(false)
  })
})

it('opens the row that takes the place of the one approved, and none after the last', () => {
  const rows = ['a', 'b', 'c'].map((fileId) => video({ fileId }))
  expect(nextAfter(rows, 'a')).toBe('b')
  expect(nextAfter(rows, 'c')).toBe('b')
  expect(nextAfter([rows[0]], 'a')).toBeNull()
})

it('picks a connected channel, the wanted one first', () => {
  const channels = [channel({ id: 'off', connected: false }), channel({ id: 'other', mayApprove: false }), channel({ id: 'mine' })]
  expect(pickChannel(channels, 'off', 'other')?.id).toBe('other')
  expect(pickChannel(channels, 'off')?.id).toBe('mine')
})

it('estimates the time left from the bytes sent so far', () => {
  const startedAt = new Date(NOW - 60_000).toISOString()
  expect(progressOf({ sent: 25, total: 100, startedAt }, NOW)).toEqual({ percent: 25, minutes: 3 })
  expect(progressOf({ sent: 0, total: 100, startedAt }, NOW)).toEqual({ percent: 0, minutes: null })
})
