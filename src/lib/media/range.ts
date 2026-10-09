/**
 * Byte-range parsing for the media proxy.
 *
 * A `<video>` is not just a download. Chrome's media stack asks for
 * `Range: bytes=0-` and, when the answer is a plain 200 with no
 * `Accept-Ranges`, marks the resource unseekable — so the seek that paints the
 * first frame silently never happens and the element renders an empty box. The
 * proxy already holds the whole file in memory, so honouring the header is a
 * slice.
 */

export type ByteRange = { start: number; end: number }

/**
 * Resolve a `Range` header against a known file size.
 *
 * Returns the inclusive byte range to serve, `'unsatisfiable'` when the header
 * is well-formed but asks for bytes that do not exist (the caller answers 416),
 * or `null` when there is no usable single range and the caller should serve
 * the whole file with a 200.
 *
 * Only single ranges are supported. A multipart request (`bytes=0-99,200-299`)
 * returns `null`, which is allowed: a server may always answer a range request
 * with the full representation.
 */
export function parseByteRange(header: string | null, size: number): ByteRange | 'unsatisfiable' | null {
  if (!header || size <= 0) return null

  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim())
  if (!match) return null

  const [, rawStart, rawEnd] = match
  if (rawStart === '' && rawEnd === '') return null

  // Suffix form: `bytes=-500` means the LAST 500 bytes, not "up to byte 500".
  if (rawStart === '') {
    const suffix = Number(rawEnd)
    if (suffix === 0) return 'unsatisfiable'
    return { start: Math.max(0, size - suffix), end: size - 1 }
  }

  const start = Number(rawStart)
  if (start >= size) return 'unsatisfiable'

  // An open-ended or over-long range clamps to the last byte rather than
  // failing — that is what `bytes=0-` from a media element relies on.
  const end = rawEnd === '' ? size - 1 : Math.min(Number(rawEnd), size - 1)
  if (end < start) return 'unsatisfiable'

  return { start, end }
}

/**
 * Shorten a range to at most `maxBytes`.
 *
 * A media element opens with `bytes=0-`, which against a 100 MB video asks for
 * all of it. A server may answer with fewer bytes than requested (the
 * `Content-Range` says which), and the browser simply asks for the next piece,
 * so capping each response keeps one video from holding the instance.
 */
export function capByteRange(range: ByteRange, maxBytes: number): ByteRange {
  return { start: range.start, end: Math.min(range.end, range.start + maxBytes - 1) }
}
