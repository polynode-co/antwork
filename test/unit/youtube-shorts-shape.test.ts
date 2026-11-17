import { isYouTubeShortShape } from '@/lib/platforms/youtube/shorts-shape'

describe('isYouTubeShortShape', () => {
  it('is a Short when vertical and within the Shorts limit', () => {
    expect(isYouTubeShortShape({ width: 1080, height: 1920, duration: 32 })).toBe(true)
  })

  it('counts square as a Short, like YouTube does', () => {
    expect(isYouTubeShortShape({ width: 1080, height: 1080, duration: 60 })).toBe(true)
  })

  it('is not a Short when landscape', () => {
    expect(isYouTubeShortShape({ width: 1920, height: 1080, duration: 32 })).toBe(false)
  })

  it('is not a Short when longer than three minutes', () => {
    expect(isYouTubeShortShape({ width: 1080, height: 1920, duration: 181 })).toBe(false)
    expect(isYouTubeShortShape({ width: 1080, height: 1920, duration: 180 })).toBe(true)
  })

  it('decides on shape alone when the duration is unknown', () => {
    expect(isYouTubeShortShape({ width: 1080, height: 1920, duration: NaN })).toBe(true)
    expect(isYouTubeShortShape({ width: 1080, height: 1920, duration: Infinity })).toBe(true)
  })

  it('is not a Short before the metadata loads', () => {
    expect(isYouTubeShortShape(null)).toBe(false)
    expect(isYouTubeShortShape({ width: 0, height: 0, duration: 0 })).toBe(false)
  })
})
