/**
 * Duration parsing, and — more importantly — what happens when it fails.
 *
 * The MP4 buffers here are built byte by byte rather than mocked, because the
 * whole point is whether we read real container bytes correctly. A mock would
 * only prove the code calls itself.
 */
import { readVideoDurationSeconds, formatDuration } from '@/lib/platforms/common/video-metadata'
import {
  checkDurationSeconds,
  checkVideoDuration,
  maxDurationSecondsFor,
} from '@/lib/platforms/common/video-duration-check'
import { shortsMaxDurationSeconds } from '@/lib/platforms/common/media-specs'

/** A box: [4-byte size][4-char type][payload]. */
function box(type: string, payload: Buffer): Buffer {
  const header = Buffer.alloc(8)
  header.writeUInt32BE(payload.length + 8, 0)
  header.write(type, 4, 'latin1')
  return Buffer.concat([header, payload])
}

/** A version-0 `mvhd` payload with the given timescale and duration. */
function mvhdV0(timescale: number, duration: number): Buffer {
  const payload = Buffer.alloc(100)
  payload.writeUInt8(0, 0) // version
  payload.writeUInt32BE(timescale, 12)
  payload.writeUInt32BE(duration, 16)
  return payload
}

/** A version-1 `mvhd`, which uses 64-bit times. */
function mvhdV1(timescale: number, duration: bigint): Buffer {
  const payload = Buffer.alloc(112)
  payload.writeUInt8(1, 0) // version
  payload.writeUInt32BE(timescale, 20)
  payload.writeBigUInt64BE(duration, 24)
  return payload
}

/** An MP4 with `ftyp`, some media data, then `moov` — the common layout. */
function mp4(mvhd: Buffer, { moovFirst = false } = {}): Buffer {
  const ftyp = box('ftyp', Buffer.from('isomiso2mp41', 'latin1'))
  const mdat = box('mdat', Buffer.alloc(512))
  const moov = box('moov', mvhd)
  return moovFirst
    ? Buffer.concat([ftyp, moov, mdat])
    : Buffer.concat([ftyp, mdat, moov])
}

describe('readVideoDurationSeconds', () => {
  it('reads a version-0 mvhd', () => {
    // 600 units at 60/s = 10 seconds.
    const buf = mp4(box('mvhd', mvhdV0(60, 600)))
    expect(readVideoDurationSeconds(buf)).toBeCloseTo(10)
  })

  it('reads a version-1 mvhd', () => {
    // BigInt(...) rather than a `141_000n` literal: tsconfig targets below
    // ES2020, where the literal syntax is a compile error even though jest
    // transpiles it happily.
    const buf = mp4(box('mvhd', mvhdV1(1000, BigInt(141_000))))
    expect(readVideoDurationSeconds(buf)).toBeCloseTo(141)
  })

  it('finds moov whether it leads or trails the media data', () => {
    const mvhd = box('mvhd', mvhdV0(1000, 5000))
    expect(readVideoDurationSeconds(mp4(mvhd, { moovFirst: true }))).toBeCloseTo(5)
    expect(readVideoDurationSeconds(mp4(mvhd, { moovFirst: false }))).toBeCloseTo(5)
  })

  it('handles a fractional duration', () => {
    const buf = mp4(box('mvhd', mvhdV0(30000, 4_204_200)))
    expect(readVideoDurationSeconds(buf)).toBeCloseTo(140.14)
  })

  it('still reads a file whose media data is truncated', () => {
    // Duration lives in mvhd, not in the media, so a partial download with an
    // intact header is answerable. Worth pinning: the alternative would be
    // treating a readable file as unknown.
    const buf = mp4(box('mvhd', mvhdV0(1000, 5000)), { moovFirst: true })
    expect(readVideoDurationSeconds(buf.subarray(0, buf.length - 200))).toBeCloseTo(5)
  })
})

describe('readVideoDurationSeconds returns null rather than guessing', () => {
  // Every one of these would be a false refusal if it returned a number.
  it('on a buffer that is not MP4 at all', () => {
    expect(readVideoDurationSeconds(Buffer.from('this is not a video'))).toBeNull()
  })

  it('on an empty buffer', () => {
    expect(readVideoDurationSeconds(Buffer.alloc(0))).toBeNull()
  })

  it('on an MP4 with no moov', () => {
    expect(readVideoDurationSeconds(box('ftyp', Buffer.alloc(16)))).toBeNull()
  })

  it('on a zero duration, which fragmented MP4s use for "unknown"', () => {
    expect(readVideoDurationSeconds(mp4(box('mvhd', mvhdV0(1000, 0))))).toBeNull()
  })

  it('on the 32-bit unknown-duration sentinel', () => {
    expect(readVideoDurationSeconds(mp4(box('mvhd', mvhdV0(1000, 0xffffffff))))).toBeNull()
  })

  it('on a zero timescale, which would divide by zero', () => {
    expect(readVideoDurationSeconds(mp4(box('mvhd', mvhdV0(0, 5000))))).toBeNull()
  })

  it('on an mvhd cut off before its duration fields', () => {
    const buf = mp4(box('mvhd', mvhdV0(1000, 5000)), { moovFirst: true })
    const mvhdStart = buf.indexOf(Buffer.from('mvhd', 'latin1'))
    // Keep the box header and the first few payload bytes, drop timescale and
    // duration.
    expect(readVideoDurationSeconds(buf.subarray(0, mvhdStart + 10))).toBeNull()
  })

  it('on a box claiming an impossible size, without hanging', () => {
    const bad = Buffer.alloc(32)
    bad.writeUInt32BE(4, 0) // smaller than its own header
    bad.write('moov', 4, 'latin1')
    expect(readVideoDurationSeconds(bad)).toBeNull()
  })
})

describe('checkVideoDuration', () => {
  const under = mp4(box('mvhd', mvhdV0(1000, 100_000))) // 100s
  const over = mp4(box('mvhd', mvhdV0(1000, 200_000))) // 200s

  it('accepts a video within the platform cap', () => {
    // X caps video at 140s.
    expect(checkVideoDuration('x', under)).toBeNull()
  })

  it('refuses one over it, saying both numbers', () => {
    const error = checkVideoDuration('x', over)
    expect(error).toContain('3:20')
    expect(error).toContain('2:20')
  })

  it('allows a second of slack for container rounding', () => {
    const justOver = mp4(box('mvhd', mvhdV0(1000, 140_500))) // 140.5s vs a 140s cap
    expect(checkVideoDuration('x', justOver)).toBeNull()
  })

  it('uses the override for TikTok, whose cap is per creator', () => {
    // The spec says 600s, but this creator is capped at 60.
    expect(checkVideoDuration('tiktok', under)).toBeNull()
    expect(checkVideoDuration('tiktok', under, { overrideMaxSeconds: 60 })).toContain('1:00')
  })

  it('does not block when the duration cannot be read', () => {
    expect(checkVideoDuration('x', Buffer.from('not a video'))).toBeNull()
  })

  it('does not block for a platform with no duration cap', () => {
    expect(checkVideoDuration('myspace', over)).toBeNull()
  })
})

describe('checkDurationSeconds', () => {
  /**
   * The pre-publish path. `checkVideoDuration` above needs the bytes, which
   * only the publisher has — by which point the post is already written,
   * scheduled and dispatched. This one takes a length that was measured at
   * upload, so the composer, `posts/create` and MCP can all refuse before any
   * of that happens.
   */
  it('refuses a video longer than the platform cap', () => {
    const error = checkDurationSeconds('x', 263)
    expect(error).toContain('4:23')
    expect(error).toContain('2:20')
  })

  it('allows a video inside the cap', () => {
    expect(checkDurationSeconds('youtube', 120)).toBeNull()
  })

  it('no longer refuses a video merely for being longer than a Short', () => {
    // The prd case of 2026-08-30 was a 4:23 clip refused on a YouTube post,
    // and at the time that was right: YouTube meant Shorts here, so three
    // minutes was the only length we could publish.
    //
    // It is wrong now. Three minutes is where YouTube stops *classifying* an
    // upload as a Short, not a limit on uploading, and long-form is supported.
    // The boundary still exists — it decides the #Shorts treatment — but it is
    // `shortsMaxDurationSeconds`, not the cap that refuses a video.
    expect(checkDurationSeconds('youtube', 263)).toBeNull()
    expect(shortsMaxDurationSeconds('youtube')).toBe(180)
  })

  it('allows a second of slack for container rounding', () => {
    expect(checkDurationSeconds('x', 140.5)).toBeNull()
    expect(checkDurationSeconds('x', 142)).not.toBeNull()
  })

  it('still refuses a video past YouTube\'s own ceiling', () => {
    // Twelve hours. Long-form is not unlimited, and the cap is real again
    // rather than a Shorts boundary wearing its name.
    expect(checkDurationSeconds('youtube', 43_200)).toBeNull()
    expect(checkDurationSeconds('youtube', 50_000)).not.toBeNull()
  })

  it('never blocks on a length it does not have', () => {
    // The case that matters most. An unmeasured video must reach the
    // publisher's own check rather than being refused on a number we invented.
    expect(checkDurationSeconds('youtube', null)).toBeNull()
    expect(checkDurationSeconds('youtube', undefined)).toBeNull()
    expect(checkDurationSeconds('youtube', 0)).toBeNull()
    expect(checkDurationSeconds('youtube', NaN)).toBeNull()
    expect(checkDurationSeconds('youtube', Infinity)).toBeNull()
  })

  it('ignores a platform it does not know', () => {
    expect(checkDurationSeconds('myspace', 99999)).toBeNull()
  })

  it('honours TikTok\'s per-creator override', () => {
    // 300s is inside TikTok's own 600s spec but outside what this creator may
    // post, and creator_info is the only source for that.
    expect(checkDurationSeconds('tiktok', 300)).toBeNull()
    expect(checkDurationSeconds('tiktok', 300, { overrideMaxSeconds: 60 })).toContain('1:00')
  })

  it('names the account rather than the platform when given one', () => {
    expect(checkDurationSeconds('youtube', 50_000, { displayName: 'Antwork Clips' })).toContain(
      'Antwork Clips'
    )
  })

  it('agrees with the buffer path on the same video', () => {
    // One rule, two entry points: a 200s clip must produce the same sentence
    // whether the length came from the container or from the media doc.
    const over = mp4(box('mvhd', mvhdV0(1000, 200_000))) // 200s
    expect(checkVideoDuration('x', over)).toEqual(checkDurationSeconds('x', 200))
  })
})

describe('maxDurationSecondsFor', () => {
  it('reads the caps from the shared rules file', () => {
    expect(maxDurationSecondsFor('youtube')).toBe(43_200)
    expect(maxDurationSecondsFor('x')).toBe(140)
    expect(maxDurationSecondsFor('tiktok')).toBe(600)
  })

  it('is null for a platform we do not cap', () => {
    expect(maxDurationSecondsFor('myspace')).toBeNull()
  })

  it('lets callers skip the lookup entirely when there is no cap', () => {
    // `posts/create` uses this to decide whether a Firestore read is worth it.
    expect(maxDurationSecondsFor('pinterest')).toBe(900)
  })
})

describe('formatDuration', () => {
  it.each([
    [45, '45s'],
    [60, '1:00'],
    [140, '2:20'],
    [180, '3:00'],
    [3600, '60:00'],
  ])('formats %ss as %s', (seconds, expected) => {
    expect(formatDuration(seconds)).toBe(expected)
  })
})
