/**
 * Data shared between a server page and a client component must not live in a
 * `'use client'` module.
 *
 * When a server component imports a plain value out of a client module, Next
 * hands it a client-reference proxy rather than the value: a function that
 * throws if called. Nothing catches that. It type-checks, because types are
 * erased, and it does not throw at render, because the page only interpolated
 * it — `String(proxy)` stringifies the function source. /tools/image-size-guide
 * and /tools/font-generator shipped a stat reading
 * "function() { throw new Error(\"Attempted to call GUIDE_PLATFORM_COUNT() from
 * the server…" which forced the layout to 2,279px and pushed the page off
 * screen. The only signal was the rendering.
 *
 * So: the modules a page imports counts from are asserted to be free of the
 * directive, and the counts are asserted to be numbers.
 */
import fs from 'fs'
import path from 'path'
import { FONT_STYLE_COUNT, fonts } from '@/components/tools/font-generator/fonts'
import { GUIDE_PLATFORMS, platformSizesData } from '@/components/tools/image-size-guide/size-data'
import { PLATFORM_TEXT_LIMITS } from '@/lib/platforms/common/text-validations'

const SHARED_MODULES = [
  'src/components/tools/font-generator/fonts.ts',
  'src/components/tools/image-size-guide/size-data.tsx',
  'src/components/tools/best-time-to-post/platform-data.ts',
  'src/components/tools/engagement-calculator/benchmarks.ts',
  'src/components/tools/engagement-calculator/leaves.ts',
  'src/components/tools/thread-maker/split.ts',
  'src/components/tools/character-counter/leaves.ts',
  'src/components/tools/hashtag-generator/hashtag-rules.ts',
  'src/components/tools/hashtag-generator/niches.ts',
  'src/components/tools/hashtag-generator/generate.ts',
]

describe('modules a server page imports data from', () => {
  it.each(SHARED_MODULES)('%s is not a client module', (file) => {
    const source = fs.readFileSync(path.join(process.cwd(), file), 'utf8')
    expect(source.trimStart().startsWith("'use client'")).toBe(false)
    expect(source.trimStart().startsWith('"use client"')).toBe(false)
  })
})

describe('the counts the tool pages advertise', () => {
  it('are real numbers, not proxies', () => {
    for (const count of [
      FONT_STYLE_COUNT,
      GUIDE_PLATFORMS.length,
      Object.keys(PLATFORM_TEXT_LIMITS).length,
    ]) {
      expect(typeof count).toBe('number')
      expect(Number.isInteger(count)).toBe(true)
      expect(count).toBeGreaterThan(0)
      // The failure mode was a long stringified function, so guard the render.
      expect(String(count).length).toBeLessThan(4)
    }
  })

  it('match the data they are counting', () => {
    expect(FONT_STYLE_COUNT).toBe(Object.keys(fonts).length)
    expect(GUIDE_PLATFORMS.every((p) => platformSizesData[p])).toBe(true)
  })
})
