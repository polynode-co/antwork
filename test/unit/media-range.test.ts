import { capByteRange, parseByteRange } from '@/lib/media/range'

const SIZE = 1000

describe('parseByteRange', () => {
  it('returns null when there is no header', () => {
    expect(parseByteRange(null, SIZE)).toBeNull()
    expect(parseByteRange('', SIZE)).toBeNull()
  })

  it('resolves the open-ended range a media element opens with', () => {
    expect(parseByteRange('bytes=0-', SIZE)).toEqual({ start: 0, end: 999 })
  })

  it('resolves a closed range', () => {
    expect(parseByteRange('bytes=100-199', SIZE)).toEqual({ start: 100, end: 199 })
  })

  it('clamps an end past the last byte instead of failing', () => {
    expect(parseByteRange('bytes=900-5000', SIZE)).toEqual({ start: 900, end: 999 })
  })

  it('reads a suffix range as the last N bytes', () => {
    // Where an MP4 keeps its moov atom when it was not written faststart.
    expect(parseByteRange('bytes=-500', SIZE)).toEqual({ start: 500, end: 999 })
  })

  it('clamps a suffix longer than the file to the whole file', () => {
    expect(parseByteRange('bytes=-5000', SIZE)).toEqual({ start: 0, end: 999 })
  })

  it('reports a start past the end as unsatisfiable', () => {
    expect(parseByteRange('bytes=1000-', SIZE)).toBe('unsatisfiable')
    expect(parseByteRange('bytes=1200-1300', SIZE)).toBe('unsatisfiable')
  })

  it('reports an empty suffix as unsatisfiable', () => {
    expect(parseByteRange('bytes=-0', SIZE)).toBe('unsatisfiable')
  })

  it('reports an inverted range as unsatisfiable', () => {
    expect(parseByteRange('bytes=500-100', SIZE)).toBe('unsatisfiable')
  })

  it('falls back to the whole file for anything it does not handle', () => {
    // Multipart and non-byte units are both answerable with a plain 200.
    expect(parseByteRange('bytes=0-99,200-299', SIZE)).toBeNull()
    expect(parseByteRange('items=0-99', SIZE)).toBeNull()
    expect(parseByteRange('bytes=-', SIZE)).toBeNull()
    expect(parseByteRange('bytes=0-', 0)).toBeNull()
  })

  it('ignores surrounding whitespace', () => {
    expect(parseByteRange('  bytes=0-9  ', SIZE)).toEqual({ start: 0, end: 9 })
  })
})

describe('capByteRange', () => {
  it('shortens a range longer than the cap', () => {
    expect(capByteRange({ start: 0, end: 999 }, 100)).toEqual({ start: 0, end: 99 })
    expect(capByteRange({ start: 500, end: 999 }, 100)).toEqual({ start: 500, end: 599 })
  })

  it('leaves a range within the cap alone', () => {
    expect(capByteRange({ start: 10, end: 19 }, 100)).toEqual({ start: 10, end: 19 })
  })
})
