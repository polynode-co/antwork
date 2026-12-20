/**
 * The site's fonts are declared inline (src/lib/font-faces.ts), not through
 * `next/font`, whose font-face stylesheet was a render-blocking request on
 * every page: one more round trip before a phone's first paint, and on the
 * /automate pages the LCP (their hero text) with it.
 *
 * The files sit in `public/fonts/`, which is served with a year-long immutable
 * cache, so each name carries a hash of its content: a replaced font must get
 * a new name, or browsers keep the old file.
 */
import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import { FONT_DIR, fontFaceRules, fontUrl, type FontFaceSpec } from '@/lib/font-faces'
import { SHELL_FONT_CLASS, SHELL_FONT_CSS, SHELL_PRELOADED_FONTS, ibmPlexSans, inter, jetbrainsMono } from '@/lib/fonts'
import { LANDING_FONT_CLASS, LANDING_FONT_CSS, LANDING_PRELOADED_FONTS, plusJakartaSans } from '@/lib/fonts-landing'

const REPO_ROOT = path.resolve(__dirname, '../..')
const FACES: FontFaceSpec[] = [inter, jetbrainsMono, ibmPlexSans, plusJakartaSans]

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) return walk(full)
    return /\.(tsx?|jsx?)$/.test(entry.name) ? [full] : []
  })
}

describe('inline font faces', () => {
  it.each(FACES.map((face) => [face.family, face] as const))('%s: the file exists and its name is its hash', (_family, face) => {
    const file = path.join(REPO_ROOT, 'public', FONT_DIR, face.file)
    const bytes = fs.readFileSync(file)
    const hash = crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 10)
    expect(face.file).toMatch(/^[a-z0-9-]+\.[0-9a-f]{10}\.woff2$/)
    expect(face.file.split('.').at(-2)).toBe(hash)
  })

  it('serves woff2 with the immutable cache the hashed names rely on', () => {
    const config = fs.readFileSync(path.join(REPO_ROOT, 'next.config.mjs'), 'utf8')
    const rule = config.match(/source: '\/:all\*\(([^)]+)\)',\s*headers:\s*\[\s*\{\s*key: 'Cache-Control',\s*value: isProduction\s*\?\s*'([^']+)'/)
    expect(rule?.[1].split('|')).toContain('woff2')
    expect(rule?.[2]).toBe('public, max-age=31536000, immutable')
  })

  it('declares each face with font-display optional and a metric-matched fallback', () => {
    const rules = fontFaceRules(inter)
    expect(rules).toContain(`font-family:"inter";src:url(${fontUrl(inter)}) format("woff2");font-display:optional;font-weight:100 900`)
    expect(rules).toContain('font-family:"inter Fallback";src:local(Arial);ascent-override:89.79%;descent-override:22.36%;line-gap-override:0.0%;size-adjust:107.89%')
  })

  it('gives the body Inter and the variables Tailwind reads, and leaves --font-inter unset as before', () => {
    expect(SHELL_FONT_CSS).toContain(`.${SHELL_FONT_CLASS}{font-family:"inter", "inter Fallback"`)
    expect(SHELL_FONT_CSS).toContain('--font-jetbrains-mono:"jetbrainsMono", "jetbrainsMono Fallback"')
    expect(SHELL_FONT_CSS).toContain('--font-ibm-plex-sans:"ibmPlexSans", "ibmPlexSans Fallback"')
    expect(SHELL_FONT_CSS).not.toContain('--font-inter')
    for (const face of [inter, jetbrainsMono, ibmPlexSans]) expect(SHELL_FONT_CSS).toContain(fontFaceRules(face))
  })

  it('gives the landing page Plus Jakarta and the same Inter file, preloaded there alone', () => {
    expect(LANDING_FONT_CSS).toContain(fontFaceRules(plusJakartaSans))
    expect(LANDING_FONT_CSS).toContain(`.${LANDING_FONT_CLASS}{font-family:"inter", "inter Fallback"`)
    expect(LANDING_FONT_CSS).toContain('--font-plus-jakarta-sans:"plusJakartaSans", "plusJakartaSans Fallback"')
    expect(LANDING_PRELOADED_FONTS.map(fontUrl)).toEqual([fontUrl(inter), fontUrl(plusJakartaSans)])
    expect(SHELL_PRELOADED_FONTS).not.toContain(inter)
  })

  it('imports next/font nowhere in src/', () => {
    const offenders = walk(path.join(REPO_ROOT, 'src')).filter((file) =>
      /from\s+['"]next\/font(\/[^'"]*)?['"]/.test(fs.readFileSync(file, 'utf8'))
    )
    expect(offenders.map((f) => path.relative(REPO_ROOT, f))).toEqual([])
  })
})
