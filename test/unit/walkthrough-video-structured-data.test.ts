/**
 * Google rejects a VideoObject whose uploadDate has no timezone ("Datetime
 * property uploadDate is missing a timezone"), and the walkthrough is on every
 * /automate and /compare page. Content keeps the readable date; the markup
 * must carry one Google accepts.
 */
import { walkthroughVideoStructuredData } from '@/components/video/walkthrough-video'

const video = {
  file: 'clip.mp4',
  poster: '/poster.jpg',
  title: 'Title',
  description: 'Description',
  duration: 58,
  uploadDate: '2026-09-26',
}

describe('walkthroughVideoStructuredData', () => {
  it('gives a date-only uploadDate a timezone', () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(walkthroughVideoStructuredData(video as any, 'https://antwork.io', 'en').uploadDate).toBe(
      '2026-09-26T00:00:00Z',
    )
  })

  it('leaves a full timestamp alone', () => {
    const full = { ...video, uploadDate: '2026-09-26T10:00:00+02:00' }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(walkthroughVideoStructuredData(full as any, 'https://antwork.io', 'en').uploadDate).toBe(
      '2026-09-26T10:00:00+02:00',
    )
  })
})
