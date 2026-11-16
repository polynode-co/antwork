/**
 * The typed boundary over `platformMetadata` on the public API.
 *
 * Internally that field is an untyped escape hatch with a different shape per
 * platform. The only thing making it safe to expose is that this mapper refuses
 * anything it does not recognise — and "refuses" is a property that decays
 * silently, because a mapper that started passing unknown keys through would
 * still satisfy every happy-path test.
 *
 * The rules are the `postSettings` table the composer and the MCP tools read;
 * there is no API-only table to drift from them.
 */

jest.mock('@/lib/firebase-admin', () => ({ getAdminDb: jest.fn() }))

import { mapPlatformOptions } from '@/lib/api-v1/options'
import { apiOptionKeys, isPublicApiPlatform } from '@/lib/platforms/common/platform-options'
import { platformSettingFields } from '@/lib/posts/draft-input'
import { SUPPORTED_PLATFORMS } from '@/lib/posts/create-posts'
import type { Platform } from '@/lib/platforms/common/text-validations'

const target = (accountId: string, platform: Platform | null) => ({ accountId, platform })

const X = target('acc-x', 'x')
const LI = target('acc-li', 'linkedin')
const YT = target('acc-yt', 'youtube')
const PIN = target('acc-pin', 'pinterest')
const TT = target('acc-tt', 'tiktok')

describe('the platforms on the API', () => {
  it('is every platform Antwork publishes to', () => {
    for (const platform of SUPPORTED_PLATFORMS) expect(isPublicApiPlatform(platform)).toBe(true)
    expect(isPublicApiPlatform('myspace')).toBe(false)
  })

  it('accepts exactly the composer settings, plus the Pinterest board and the Slack channel', () => {
    const destination: Record<string, string> = { pinterest: 'boardId', slack: 'channel' }
    for (const platform of SUPPORTED_PLATFORMS) {
      const composer = platformSettingFields(platform).map(f => f.key)
      expect(apiOptionKeys(platform)).toEqual(destination[platform] ? [destination[platform], ...composer] : composer)
    }
    expect(apiOptionKeys('youtube')).toEqual(['privacyStatus', 'title', 'categoryId', 'defaultAudioLanguage', 'madeForKids', 'containsSyntheticMedia', 'thumbnailUrl', 'tags', 'playlist', 'captions', 'firstComment'])
    expect(apiOptionKeys('linkedin')).toEqual(['firstComment'])
    expect(apiOptionKeys('x')).toEqual(['threadParts'])
    expect(apiOptionKeys('discord')).toEqual([])
  })
})

describe('accepting what a platform takes', () => {
  it('fans a platform-level option onto every account of that platform', () => {
    const second = target('acc-yt2', 'youtube')
    const { platformMetadata, errors } = mapPlatformOptions(
      { youtube: { privacyStatus: 'unlisted', title: '  Launch ' } },
      [YT, second, LI],
    )

    expect(errors).toEqual([])
    expect(platformMetadata).toEqual({
      'acc-yt': { privacyStatus: 'unlisted', title: 'Launch' },
      'acc-yt2': { privacyStatus: 'unlisted', title: 'Launch' },
    })
  })

  it('stores the Pinterest board beside the pin settings', () => {
    expect(mapPlatformOptions({ pinterest: { boardId: 'b1', link: 'https://shop.example.com' } }, [PIN])).toEqual({
      platformMetadata: { 'acc-pin': { boardId: 'b1', link: 'https://shop.example.com' } },
      errors: [],
    })
  })

  it('produces nothing at all when there are no options', () => {
    expect(mapPlatformOptions(undefined, [X])).toEqual({ platformMetadata: {}, errors: [] })
    expect(mapPlatformOptions(null, [X])).toEqual({ platformMetadata: {}, errors: [] })
  })
})

describe('refusing what it does not recognise', () => {
  it('rejects an unknown field and names what the platform does accept', () => {
    const { errors, platformMetadata } = mapPlatformOptions({ youtube: { resolution: '4k' } }, [YT])

    expect(platformMetadata).toEqual({})
    expect(errors).toEqual([
      {
        param: 'options.youtube.resolution',
        message: 'unknown option. youtube accepts: captions, categoryId, containsSyntheticMedia, defaultAudioLanguage, firstComment, madeForKids, playlist, privacyStatus, tags, thumbnailUrl, title',
      },
    ])
  })

  it('tells a caller plainly what linkedin takes (the first comment), and what x takes (its thread)', () => {
    expect(mapPlatformOptions({ linkedin: { visibility: 'PUBLIC' } }, [LI]).errors).toEqual([
      { param: 'options.linkedin.visibility', message: 'unknown option. linkedin accepts: firstComment' },
    ])
    const { errors, platformMetadata } = mapPlatformOptions(
      { x: { communityId: 'c-1', shareWithFollowers: true } },
      [X],
    )
    expect(platformMetadata).toEqual({})
    expect(errors.map(e => e.param)).toEqual(['options.x.communityId', 'options.x.shareWithFollowers'])
    expect(errors[0].message).toBe('unknown option. x accepts: threadParts')
  })

  it('refuses TikTok settings with their own code: the owner chooses them', () => {
    const { errors, platformMetadata } = mapPlatformOptions({ tiktok: { privacyLevel: 'SELF_ONLY' } }, [TT])
    expect(platformMetadata).toEqual({})
    expect(errors).toHaveLength(1)
    expect(errors[0]).toMatchObject({ param: 'options.tiktok', code: 'tiktok_settings_need_the_creator' })
  })

  it('says a made-up platform is not a platform', () => {
    expect(mapPlatformOptions({ myspace: { x: 1 } }, [X]).errors[0].message).toContain('is not a platform')
  })

  it('rejects a wrong value rather than coercing it', () => {
    const { errors } = mapPlatformOptions({ youtube: { madeForKids: 'yes' } }, [YT])
    expect(errors).toEqual([{ param: 'options.youtube.madeForKids', message: 'madeForKids must be true or false.' }])
  })

  it('rejects an empty board id', () => {
    expect(mapPlatformOptions({ pinterest: { boardId: '  ' } }, [PIN]).errors[0].param).toBe('options.pinterest.boardId')
  })

  it('rejects options for a platform nothing in the request targets', () => {
    // Silently ignoring these means the setting the caller asked for never
    // happens and nothing says so.
    const { errors } = mapPlatformOptions({ youtube: { title: 'T' } }, [LI])
    expect(errors[0].param).toBe('options.youtube')
    expect(errors[0].message).toContain('no youtube account is targeted')
  })

  it('rejects a non-object options bag', () => {
    expect(mapPlatformOptions('nope', [X]).errors[0].param).toBe('options')
    expect(mapPlatformOptions([1, 2], [X]).errors[0].param).toBe('options')
    expect(mapPlatformOptions({ youtube: 'nope' }, [YT]).errors[0].param).toBe('options.youtube')
  })

  it('collects every problem rather than stopping at the first', () => {
    const { errors } = mapPlatformOptions(
      { youtube: { title: 1, madeForKids: 'no', bogus: true } },
      [YT],
    )
    expect(errors.map(e => e.param)).toEqual([
      'options.youtube.title',
      'options.youtube.madeForKids',
      'options.youtube.bogus',
    ])
  })

  it('writes nothing for a platform that had any error', () => {
    // Partial application would publish with half the settings the caller
    // asked for, which is worse than refusing.
    const { platformMetadata } = mapPlatformOptions({ youtube: { title: 'T', bogus: true } }, [YT])
    expect(platformMetadata).toEqual({})
  })
})

describe('unresolved targets', () => {
  it('ignores a target with no platform when fanning out', () => {
    const { platformMetadata } = mapPlatformOptions({ youtube: { title: 'T' } }, [
      YT,
      target('acc-unknown', null),
    ])
    expect(Object.keys(platformMetadata)).toEqual(['acc-yt'])
  })
})
