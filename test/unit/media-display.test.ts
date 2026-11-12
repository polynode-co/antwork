import {
  formatBytes,
  formatDuration,
  mediaFormatLabel,
  groupMediaByDate,
  mediaDisplayUrl,
  mediaGroupFor,
  posterFrameTime,
  seekToPosterFrame,
  resolveMediaKind,
} from '@/lib/media/media-display'

/**
 * The media library's display rules.
 *
 * All four were inline in a 967-line page component and therefore untestable.
 * `mediaDisplayUrl` in particular existed TWICE, character for character — once
 * on the image branch and once on the video branch — so a fix to one silently
 * missed the other.
 */
describe('resolveMediaKind', () => {
  it('trusts an explicit type', () => {
    expect(resolveMediaKind({ type: 'video', name: 'x.png' })).toBe('video')
  })

  it('falls back to the filename when the type is missing or "other"', () => {
    // Older docs, and some MCP and server paths, saved 'other' or nothing at
    // all — which rendered PNGs as generic file icons.
    expect(resolveMediaKind({ type: 'other', name: 'shot.PNG' })).toBe('image')
    expect(resolveMediaKind({ name: 'clip.mp4' })).toBe('video')
    expect(resolveMediaKind({ name: 'onepager.pdf' })).toBe('document')
  })

  it('reads through a query string', () => {
    // Firebase Storage URLs always carry ?alt=media&token=…, so a `$` anchored
    // extension test never matches.
    expect(resolveMediaKind({ url: 'https://x/a.jpg?alt=media&token=abc' })).toBe('image')
    expect(resolveMediaKind({ name: 'a.mov?v=2' })).toBe('video')
  })

  it('sees the extension inside an encoded Firebase Storage path', () => {
    // What the compose preview card hands it: the path is percent-encoded and
    // the extension sits right before `?alt=media`. This is the case that
    // decides between a <video> and a broken-image glyph.
    expect(
      resolveMediaKind({
        url: 'https://firebasestorage.googleapis.com/v0/b/b/o/workspaces%2Fw%2Fmedia%2Fdemo.mov?alt=media&token=t',
      })
    ).toBe('video')
    expect(
      resolveMediaKind({
        url: 'https://firebasestorage.googleapis.com/v0/b/b/o/workspaces%2Fw%2Fmedia%2Fshot.webp?alt=media&token=t',
      })
    ).toBe('image')
  })

  it('gives up rather than guessing', () => {
    expect(resolveMediaKind({ name: 'notes' })).toBe('other')
    expect(resolveMediaKind({})).toBe('other')
  })
})

describe('mediaDisplayUrl', () => {
  it('proxies a Firebase Storage URL', () => {
    // The direct CDN links expire and start 403ing.
    const url = 'https://firebasestorage.googleapis.com/v0/b/x/o/y.jpg?alt=media'
    expect(mediaDisplayUrl(url)).toBe(`/api/image/proxy?url=${encodeURIComponent(url)}`)
  })

  it('never double-wraps a URL that is already proxied', () => {
    // THE BUG THIS PREVENTS: a proxy of a proxy, which the endpoint cannot
    // resolve, so the thumbnail silently fails to load.
    const already = '/api/image/proxy?url=https%3A%2F%2Ffirebasestorage.googleapis.com%2Fa.jpg'
    expect(mediaDisplayUrl(already)).toBe(already)
    const external = '/api/image/proxy-external?url=https%3A%2F%2Fcdn.example.com%2Fa.png'
    expect(mediaDisplayUrl(external)).toBe(external)
    // And an absolute one, which is the other shape actually stored.
    expect(mediaDisplayUrl('https://app.antwork.io/api/image/proxy?url=x')).toBe(
      'https://app.antwork.io/api/image/proxy?url=x'
    )
  })

  it('leaves anything else alone', () => {
    expect(mediaDisplayUrl('https://cdn.example.com/a.png')).toBe('https://cdn.example.com/a.png')
    expect(mediaDisplayUrl('')).toBe('')
  })
})

describe('formatBytes', () => {
  it('returns null for a size we never recorded', () => {
    // Every file discovered from a post rather than uploaded here has size 0.
    // Null lets the caller fall back instead of printing "0 B".
    expect(formatBytes(0)).toBeNull()
  })

  it('scales to the largest sensible unit', () => {
    expect(formatBytes(900)).toBe('900 B')
    expect(formatBytes(1536)).toBe('1.5 KB')
    expect(formatBytes(20 * 1024 * 1024)).toBe('20 MB')
  })
})

describe('mediaGroupFor', () => {
  const now = new Date(2026, 7, 27, 9, 0)

  it('buckets by calendar day, not elapsed hours', () => {
    // A file uploaded at 23:50 is "today" until midnight, not for 24 hours.
    expect(mediaGroupFor(new Date(2026, 7, 27, 23, 50), now)).toBe('today')
    expect(mediaGroupFor(new Date(2026, 7, 26, 23, 50), now)).toBe('thisWeek')
  })

  it('splits this week from earlier at seven days', () => {
    expect(mediaGroupFor(new Date(2026, 7, 21), now)).toBe('thisWeek')
    expect(mediaGroupFor(new Date(2026, 7, 20), now)).toBe('earlier')
  })
})

describe('groupMediaByDate', () => {
  const now = new Date(2026, 7, 27, 9, 0)

  it('keeps display order and omits empty buckets', () => {
    const files = [
      { id: 'a', uploadedAt: new Date(2026, 6, 1) },
      { id: 'b', uploadedAt: new Date(2026, 7, 27, 8) },
    ]
    expect(groupMediaByDate(files, now).map((g) => g.key)).toEqual(['today', 'earlier'])
  })

  it('loses nothing', () => {
    const files = Array.from({ length: 9 }, (_, i) => ({
      id: String(i),
      uploadedAt: new Date(2026, 7, 27 - i),
    }))
    const total = groupMediaByDate(files, now).reduce((n, g) => n + g.files.length, 0)
    expect(total).toBe(files.length)
  })
})

describe('posterFrameTime', () => {
  // The product video opens on two seconds of empty cream, so frame zero is a
  // blank rectangle that reads as a broken thumbnail.
  it('lands a minute-long video after its intro', () => {
    expect(posterFrameTime(71.6)).toBe(2)
  })

  it('scales with a short video rather than overshooting it', () => {
    expect(posterFrameTime(6)).toBeCloseTo(0.6)
  })

  it('never seeks less than half a second in', () => {
    expect(posterFrameTime(2)).toBe(0.5)
  })

  it('halves a video shorter than a second', () => {
    expect(posterFrameTime(0.8)).toBeCloseTo(0.4)
  })

  it('falls back to a bare nudge when the duration is unreadable', () => {
    expect(posterFrameTime(NaN)).toBe(0.01)
    expect(posterFrameTime(Infinity)).toBe(0.01)
    expect(posterFrameTime(0)).toBe(0.01)
  })
})

describe('seekToPosterFrame', () => {
  // `preload="metadata"` gives the element a size, not a picture. The seek is
  // what makes Safari paint anything at all, and it must not fight a video
  // that has already moved on.
  it('seeks a freshly loaded video to its poster frame', () => {
    const video = { currentTime: 0, duration: 71.6 } as HTMLVideoElement
    seekToPosterFrame({ currentTarget: video })
    expect(video.currentTime).toBe(2)
  })

  it('leaves a video alone once it has a position', () => {
    const video = { currentTime: 4.2, duration: 71.6 } as HTMLVideoElement
    seekToPosterFrame({ currentTarget: video })
    expect(video.currentTime).toBe(4.2)
  })
})

describe('formatDuration', () => {
  it('reads as a clock, hours only when there are some', () => {
    expect(formatDuration(24)).toBe('0:24')
    expect(formatDuration(62.4)).toBe('1:02')
    expect(formatDuration(3725)).toBe('1:02:05')
  })

  it('shows nothing for an unknown length', () => {
    expect(formatDuration(undefined)).toBeNull()
    expect(formatDuration(0)).toBeNull()
    expect(formatDuration(Number.NaN)).toBeNull()
  })
})

describe('mediaFormatLabel', () => {
  it('takes the extension from the name, then the URL', () => {
    expect(mediaFormatLabel({ name: 'hero.png' }, 'image')).toBe('PNG')
    expect(mediaFormatLabel({ name: 'clip', url: 'https://x/a%2Fclip.mov?alt=media' }, 'video')).toBe('MOV')
  })

  it('says JPG for jpeg, the way people say it', () => {
    expect(mediaFormatLabel({ name: 'upload.jpeg' }, 'image')).toBe('JPG')
  })

  it('falls back to the kind', () => {
    expect(mediaFormatLabel({ name: 'menu' }, 'document')).toBe('PDF')
    expect(mediaFormatLabel({ name: 'clip' }, 'video')).toBe('MP4')
  })
})
