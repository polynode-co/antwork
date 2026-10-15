/**
 * The typed boundary over `platformMetadata`.
 *
 * Internally that field is an untyped escape hatch with a different shape per
 * platform. The only thing making it safe to expose is that this mapper refuses
 * anything it does not recognise — and "refuses" is a property that decays
 * silently, because a mapper that started passing unknown keys through would
 * still satisfy every happy-path test.
 */

import {
  mapPlatformOptions as mapShipped,
  OPTION_VALIDATORS,
  PLATFORM_OPTIONS,
  isPublicApiPlatform,
  type PlatformOptionsSpec,
} from '@/lib/platforms/common/platform-options'
import type { Platform } from '@/lib/platforms/common/text-validations'

/**
 * No shipped platform takes an option since X Community posting was removed,
 * so the mapper's validation and fan-out are exercised against this table:
 * the same validators, shaped like the X entry that used to ship.
 */
const SPEC: PlatformOptionsSpec = {
  linkedin: {},
  x: {
    communityId: OPTION_VALIDATORS.nonEmptyString,
    shareWithFollowers: OPTION_VALIDATORS.boolean,
  },
}
const mapPlatformOptions = (options: unknown, targets: Parameters<typeof mapShipped>[1]) =>
  mapShipped(options, targets, SPEC)

const target = (accountId: string, platform: Platform | null) => ({ accountId, platform })

const X = target('acc-x', 'x')
const LI = target('acc-li', 'linkedin')

describe('the shipped surface', () => {
  it('covers only the platforms the public API has shipped', () => {
    // Deliberately narrow. A platform appears here when its publish path has
    // been exercised through this surface, not when it exists.
    expect(Object.keys(PLATFORM_OPTIONS).sort()).toEqual(['linkedin', 'x'])
  })

  it('lists linkedin with no fields rather than leaving it out', () => {
    // An empty entry says "shipped, takes nothing". An absent one would say
    // "not shipped", and the two produce different error copy.
    expect(PLATFORM_OPTIONS.linkedin).toEqual({})
    expect(isPublicApiPlatform('linkedin')).toBe(true)
    expect(isPublicApiPlatform('tiktok')).toBe(false)
  })

  it('takes no X option: community posting is gone', () => {
    expect(PLATFORM_OPTIONS.x).toEqual({})
    const { errors, platformMetadata } = mapShipped(
      { x: { communityId: 'c-1', shareWithFollowers: true } },
      [X],
    )
    expect(platformMetadata).toEqual({})
    expect(errors.map(e => e.param)).toEqual(['options.x.communityId', 'options.x.shareWithFollowers'])
    expect(errors[0].message).toBe('x accepts no options')
  })
})

describe('accepting what a platform takes', () => {
  it('fans a platform-level option onto every account of that platform', () => {
    const second = target('acc-x2', 'x')
    const { platformMetadata, errors } = mapPlatformOptions(
      { x: { communityId: 'c-1', shareWithFollowers: true } },
      [X, second, LI],
    )

    expect(errors).toEqual([])
    expect(platformMetadata).toEqual({
      'acc-x': { communityId: 'c-1', shareWithFollowers: true },
      'acc-x2': { communityId: 'c-1', shareWithFollowers: true },
    })
  })

  it('produces nothing at all when there are no options', () => {
    expect(mapPlatformOptions(undefined, [X])).toEqual({ platformMetadata: {}, errors: [] })
    expect(mapPlatformOptions(null, [X])).toEqual({ platformMetadata: {}, errors: [] })
  })
})

describe('refusing what it does not recognise', () => {
  it('rejects an unknown field and names what the platform does accept', () => {
    const { errors, platformMetadata } = mapPlatformOptions({ x: { quoteTweetId: '1' } }, [X])

    expect(platformMetadata).toEqual({})
    expect(errors).toHaveLength(1)
    expect(errors[0].param).toBe('options.x.quoteTweetId')
    expect(errors[0].message).toContain('communityId')
  })

  it('tells a caller plainly that linkedin takes no options', () => {
    const { errors } = mapPlatformOptions({ linkedin: { visibility: 'PUBLIC' } }, [LI])

    expect(errors[0].param).toBe('options.linkedin.visibility')
    expect(errors[0].message).toBe('linkedin accepts no options')
  })

  it('distinguishes a real platform not shipped here from a made-up one', () => {
    expect(mapPlatformOptions({ tiktok: { privacy: 'SELF' } }, [X]).errors[0].message)
      .toContain('not available through the API yet')
    expect(mapPlatformOptions({ myspace: { x: 1 } }, [X]).errors[0].message)
      .toContain('is not a platform')
  })

  it('rejects a wrong type rather than coercing it', () => {
    const { errors } = mapPlatformOptions({ x: { shareWithFollowers: 'yes' } }, [X])
    expect(errors[0].param).toBe('options.x.shareWithFollowers')
    expect(errors[0].message).toBe('must be a boolean')
  })

  it('rejects an empty string where a non-empty one is required', () => {
    expect(mapPlatformOptions({ x: { communityId: '   ' } }, [X]).errors).toHaveLength(1)
  })

  it('rejects options for a platform nothing in the request targets', () => {
    // Silently ignoring these means the setting the caller asked for never
    // happens and nothing says so.
    const { errors } = mapPlatformOptions({ x: { communityId: 'c-1' } }, [LI])
    expect(errors[0].param).toBe('options.x')
    expect(errors[0].message).toContain('no x account is targeted')
  })

  it('rejects a non-object options bag', () => {
    expect(mapPlatformOptions('nope', [X]).errors[0].param).toBe('options')
    expect(mapPlatformOptions([1, 2], [X]).errors[0].param).toBe('options')
    expect(mapPlatformOptions({ x: 'nope' }, [X]).errors[0].param).toBe('options.x')
  })

  it('collects every problem rather than stopping at the first', () => {
    const { errors } = mapPlatformOptions(
      { x: { communityId: 1, shareWithFollowers: 'no', bogus: true } },
      [X],
    )
    expect(errors.map(e => e.param)).toEqual([
      'options.x.communityId',
      'options.x.shareWithFollowers',
      'options.x.bogus',
    ])
  })

  it('writes nothing for a platform that had any error', () => {
    // Partial application would publish with half the settings the caller
    // asked for, which is worse than refusing.
    const { platformMetadata } = mapPlatformOptions(
      { x: { communityId: 'c-1', bogus: true } },
      [X],
    )
    expect(platformMetadata).toEqual({})
  })
})

describe('unresolved targets', () => {
  it('ignores a target with no platform when fanning out', () => {
    const { platformMetadata } = mapPlatformOptions({ x: { communityId: 'c-1' } }, [
      X,
      target('acc-unknown', null),
    ])
    expect(Object.keys(platformMetadata)).toEqual(['acc-x'])
  })
})
