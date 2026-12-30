/** A library video's title, description and suggested time (`src/lib/media/video-details.ts`). */
import { parseVideoDetails, readVideoDetails, videoDetailFields } from '@/lib/media/video-details'
import { fromZonedInput, toZonedInput } from '@/lib/youtube-uploads/zoned-time'
import { youtubePageEnabled } from '@/lib/youtube-uploads/switch'

describe('parseVideoDetails', () => {
  it('keeps only the fields that were sent, trimmed, and clears with null or an empty text', () => {
    expect(parseVideoDetails({ title: '  Hot honey ' })).toEqual({ ok: true, details: { title: 'Hot honey' } })
    expect(parseVideoDetails({ title: '', description: null, suggestedAt: null })).toEqual({
      ok: true,
      details: { title: null, description: null, suggestedAt: null },
    })
    expect(parseVideoDetails({ mediaId: 'm1' })).toEqual({ ok: true, details: {} })
  })

  it('takes a time only with its offset', () => {
    expect(parseVideoDetails({ suggestedAt: '2027-01-14T17:00:00+01:00' })).toEqual({ ok: true, details: { suggestedAt: '2027-01-14T16:00:00.000Z' } })
    expect(parseVideoDetails({ suggestedAt: '2027-01-14T17:00' })).toMatchObject({ ok: false, field: 'suggestedAt' })
    expect(parseVideoDetails({ suggestedAt: 'tomorrow' })).toMatchObject({ ok: false, field: 'suggestedAt' })
  })

  it('counts characters as the agent does (`test_add_media_details.py`): most emoji are two', () => {
    expect(parseVideoDetails({ title: '😀'.repeat(250) }).ok).toBe(true)
    expect(parseVideoDetails({ title: '😀'.repeat(251) })).toMatchObject({ ok: false, field: 'title' })
  })

  it('refuses text over the limit or of another type', () => {
    expect(parseVideoDetails({ title: 'x'.repeat(501) })).toMatchObject({ ok: false, field: 'title' })
    expect(parseVideoDetails({ description: 5 })).toMatchObject({ ok: false, field: 'description' })
  })
})

it('reads back what it writes', () => {
  const details = { title: 'A', description: 'B', suggestedAt: '2027-01-14T16:00:00.000Z' }
  expect(readVideoDetails(videoDetailFields(details))).toEqual(details)
  expect(readVideoDetails({})).toEqual({ title: null, description: null, suggestedAt: null })
})

it("the time field reads and writes the workspace's clock, not the browser's", () => {
  expect(toZonedInput('2027-01-14T16:00:00.000Z', 'Europe/Madrid')).toBe('2027-01-14T17:00')
  expect(fromZonedInput('2027-07-14T17:00', 'Europe/Madrid')).toBe('2027-07-14T15:00:00.000Z')
  expect(fromZonedInput('', 'Europe/Madrid')).toBeNull()
})

describe('youtubePageEnabled', () => {
  const env = process.env
  afterEach(() => {
    process.env = env
  })
  it.each([
    [{ NEXT_PUBLIC_ENV: 'prd' }, false],
    [{ NEXT_PUBLIC_ENV: 'dev' }, true],
    [{ NEXT_PUBLIC_ENV: 'prd', YOUTUBE_PAGE_ENABLED: 'true' }, true],
    [{ NEXT_PUBLIC_ENV: 'dev', YOUTUBE_PAGE_ENABLED: 'false' }, false],
  ])('%j is %s', (vars, on) => {
    process.env = { ...env, YOUTUBE_PAGE_ENABLED: undefined, ...vars } as unknown as NodeJS.ProcessEnv
    expect(youtubePageEnabled()).toBe(on)
  })
})
