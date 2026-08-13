/**
 * Structural checks on `platform-rules.json`.
 *
 * `PLATFORM_SPECS` is cast out of JSON, so `tsc` no longer catches a typo in a
 * media-type key or a stray field. These assertions cover what the compiler
 * lost, and a couple of things it never checked in the first place.
 *
 * They run in `npm test`, which is a required check on every PR
 * (.github/workflows/verify.yml).
 */
import rules from '@/lib/platforms/common/platform-rules.json'
import { PLATFORM_SPECS, type MediaType } from '@/lib/platforms/common/media-specs'
import { PLATFORM_TEXT_LIMITS } from '@/lib/platforms/common/text-validations'

const MEDIA_TYPES: MediaType[] = ['image', 'video', 'document', 'gif']

const platformEntries = Object.entries(PLATFORM_SPECS)

describe('platform key sets', () => {
  it('platforms and textLimits cover exactly the same platforms', () => {
    expect(Object.keys(rules.platforms).sort()).toEqual(Object.keys(rules.textLimits).sort())
  })

  it('each platform block agrees with the key it is filed under', () => {
    for (const [key, spec] of platformEntries) {
      expect(spec.platform).toBe(key)
    }
  })

  it('every platform key is lowercase — getPlatformSpecs lowercases its argument', () => {
    for (const key of Object.keys(rules.platforms)) {
      expect(key).toBe(key.toLowerCase())
    }
  })
})

describe('media type keys', () => {
  it('only declares known media types', () => {
    for (const [key, spec] of platformEntries) {
      for (const mediaType of Object.keys(spec.mediaTypes)) {
        expect(MEDIA_TYPES).toContain(mediaType as MediaType)
        expect(`${key}.${mediaType}`).toBeTruthy()
      }
    }
  })

  it('canMixWith only references known media types the platform actually supports', () => {
    for (const [key, spec] of platformEntries) {
      for (const [mediaType, typeSpec] of Object.entries(spec.mediaTypes)) {
        for (const other of typeSpec!.canMixWith) {
          expect(MEDIA_TYPES).toContain(other)
          // Mixing with a type the platform has no spec for is unreachable —
          // it means the data disagrees with itself.
          expect(Object.keys(spec.mediaTypes)).toContain(other)
          expect(`${key}.${mediaType} mixes with ${other}`).toBeTruthy()
        }
      }
    }
  })

  it('declares at least one media type per platform', () => {
    for (const [, spec] of platformEntries) {
      expect(Object.keys(spec.mediaTypes).length).toBeGreaterThan(0)
    }
  })
})

describe('size limits', () => {
  /**
   * `maxSizeHuman` used to be decorative — the literals carried a `// 5 MB`
   * comment and JSON cannot. Checking it against the byte count makes the
   * string load-bearing, so it can be read as documentation and trusted.
   */
  function parseHuman(human: string): number {
    const match = human.match(/^([\d.]+)\s*(KB|MB|GB)$/)
    if (!match) throw new Error(`unparseable maxSizeHuman: ${human}`)
    const unit = { KB: 1024, MB: 1024 ** 2, GB: 1024 ** 3 }[match[2] as 'KB' | 'MB' | 'GB']
    return Number(match[1]) * unit
  }

  it('maxSizeHuman agrees with maxSizeBytes', () => {
    for (const [key, spec] of platformEntries) {
      for (const [mediaType, typeSpec] of Object.entries(spec.mediaTypes)) {
        expect(`${key}.${mediaType}: ${parseHuman(typeSpec!.maxSizeHuman)}`).toBe(
          `${key}.${mediaType}: ${typeSpec!.maxSizeBytes}`
        )
      }
    }
  })
})

describe('extension / mimeType pairing', () => {
  /**
   * `resolvePlatformContentType` pairs these two arrays BY INDEX: it finds the
   * extension's position and reads `mimeTypes[thatIndex]`. Unequal lengths
   * silently fall through to a generic guess, which is how a PNG could reach a
   * platform that does not accept one.
   */
  it('extensions and mimeTypes are the same length', () => {
    for (const [key, spec] of platformEntries) {
      for (const [mediaType, typeSpec] of Object.entries(spec.mediaTypes)) {
        expect(`${key}.${mediaType}: ${typeSpec!.extensions.length} ext`).toBe(
          `${key}.${mediaType}: ${typeSpec!.mimeTypes.length} ext`
        )
      }
    }
  })

  it('every extension starts with a dot and is lowercase', () => {
    for (const [, spec] of platformEntries) {
      for (const typeSpec of Object.values(spec.mediaTypes)) {
        for (const ext of typeSpec!.extensions) {
          expect(ext).toMatch(/^\.[a-z0-9]+$/)
        }
      }
    }
  })
})

describe('text limits', () => {
  it('are positive integers', () => {
    for (const limit of Object.values(PLATFORM_TEXT_LIMITS)) {
      expect(Number.isInteger(limit)).toBe(true)
      expect(limit).toBeGreaterThan(0)
    }
  })
})
