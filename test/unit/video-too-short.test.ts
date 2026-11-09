/**
 * Instagram refuses a video under 3 seconds (Reel, carousel video and story
 * alike), at its end and after the container is made. The floor is in
 * `platform-rules.json` (`minDurationSeconds`) and refused at draft, attach
 * and dispatch as `video_too_short`.
 */

import { checkDurationTooShort, minDurationSecondsFor } from '@/lib/platforms/common/video-duration-check'
import { checkMediaForPublish } from '@/lib/posts/post-readiness'

const VIDEO = 'https://firebasestorage.googleapis.com/v0/b/bkt/o/clip.mp4?alt=media'

describe('checkDurationTooShort', () => {
  it('holds Instagram to 3 seconds, with a tenth of slack for container rounding', () => {
    expect(minDurationSecondsFor('instagram')).toBe(3)
    expect(checkDurationTooShort('instagram', 2.4)).toMatch(/2\.4s long and Instagram needs at least 3s/)
    expect(checkDurationTooShort('instagram', 2.95)).toBeNull()
    expect(checkDurationTooShort('instagram', 15)).toBeNull()
  })

  it('never blocks an unknown length, or a platform with no floor', () => {
    expect(checkDurationTooShort('instagram', null)).toBeNull()
    expect(checkDurationTooShort('instagram', 0)).toBeNull()
    expect(minDurationSecondsFor('tiktok')).toBeNull()
    expect(checkDurationTooShort('tiktok', 1)).toBeNull()
  })
})

describe('checkMediaForPublish with a short video', () => {
  it('refuses an Instagram video under 3 seconds as video_too_short, with the next step', () => {
    const out = checkMediaForPublish('instagram', [VIDEO], null, new Map([[VIDEO, 2]]))
    expect(out).toMatchObject({
      error: 'video_too_short',
      platform: 'instagram',
      durationSeconds: 2,
      minDurationSeconds: 3,
    })
    expect(String(out?.nextStep)).toMatch(/longer cut/)
  })

  it('passes a 3-second video and a short one with no recorded length', () => {
    expect(checkMediaForPublish('instagram', [VIDEO], null, new Map([[VIDEO, 3]]))).toBeNull()
    expect(checkMediaForPublish('instagram', [VIDEO], null, new Map())).toBeNull()
  })
})
