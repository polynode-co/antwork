/**
 * A tab that outlived a deploy can run new code against the OLD rules module
 * still in memory, which lacks a list added since (#3579): the
 * composer crashed on `rules.maxTotalItemsEnforced.includes` and "Try again"
 * crashed the same way. With a list missing, each check falls back to what held
 * before the list existed instead of throwing.
 */
type MediaSpecs = typeof import('@/lib/platforms/common/media-specs')

const LISTS = [
  'maxTotalItemsEnforced',
  'photosOrOneVideo',
  'captionOptional',
  'captionOptionalWithMedia',
  'shortsMaxDurationSeconds',
] as const

/** media-specs loaded against a rules file without `missing`. */
function withoutRules(missing: readonly string[]): MediaSpecs {
  let mod!: MediaSpecs
  jest.isolateModules(() => {
    jest.doMock('@/lib/platforms/common/platform-rules.json', () => {
      const actual = { ...jest.requireActual('@/lib/platforms/common/platform-rules.json') }
      for (const key of missing) delete actual[key]
      return actual
    })
    mod = require('@/lib/platforms/common/media-specs')
  })
  jest.dontMock('@/lib/platforms/common/platform-rules.json')
  return mod
}

describe('media-specs against a rules module from an older build', () => {
  const stale = withoutRules(LISTS)
  const current: MediaSpecs = jest.requireActual('@/lib/platforms/common/media-specs')

  it('skips the file-count check instead of crashing the composer', () => {
    expect(current.findMediaCountProblem('telegram', 20)).not.toBeNull()
    expect(() => stale.findMediaCountProblem('telegram', 20)).not.toThrow()
    expect(stale.findMediaCountProblem('telegram', 20)).toBeNull()
  })

  it('skips the photos-or-one-video check', () => {
    expect(current.findMediaMixProblem('facebook', ['image', 'video'])).not.toBeNull()
    expect(stale.findMediaMixProblem('facebook', ['image', 'video'])).toBeNull()
  })

  it('still refuses a LinkedIn PDF beside photos, which needs no list', () => {
    expect(stale.findMediaMixProblem('linkedin', ['document', 'image'])).toEqual(
      expect.objectContaining({ kind: 'document_and_media' })
    )
  })

  it('requires text, the safe default', () => {
    expect(stale.isTextRequired('x', { hasMedia: true })).toBe(true)
    expect(stale.isTextRequired('linkedin')).toBe(true)
  })

  it('has no Shorts cutoff', () => {
    expect(stale.shortsMaxDurationSeconds('youtube')).toBeUndefined()
  })

  it('reads the same as before when only one list is missing', () => {
    const partial = withoutRules(['maxTotalItemsEnforced'])
    expect(partial.findMediaCountProblem('telegram', 20)).toBeNull()
    expect(partial.findMediaMixProblem('facebook', ['image', 'video'])).toEqual(
      current.findMediaMixProblem('facebook', ['image', 'video'])
    )
  })
})
