import fs from 'fs'
import path from 'path'
import matter from 'gray-matter'
import {
  CHANGE_TYPES,
  SEGMENTS,
  type ChangeType,
  type ChangelogEntry,
  type ChangelogItem,
  type ChangelogMedia,
  type Segment,
} from './changelog-shared'

export type { ChangelogEntry, ChangelogItem, ChangelogMedia, ChangeType, Segment }

/**
 * The changelog, read from `content/changelog/<locale>/<YYYY-MM-DD>.md`.
 *
 * Each file is one shipped batch, and everything lives in its frontmatter:
 * the page and the monthly email both render from the same structured items,
 * so neither has to parse prose. A malformed file throws rather than being
 * skipped, because a changelog that silently drops an entry is the failure
 * mode this one is replacing (the old one was wrong and nobody noticed).
 * `test/unit/changelog.test.ts` reads every file, so the throw lands in the
 * gate, not on the page.
 */

const DATE_FILE = /^(\d{4}-\d{2}-\d{2})(?:-[a-z0-9-]+)?\.md$/

function directory(locale: string): string {
  return path.join(process.cwd(), 'content', 'changelog', locale)
}

const MEDIA_PATH = /^\/changelog\/[a-z0-9/._-]+\.(png|jpg|gif|mp4)$/

/** The file itself must exist in `public/`, so a typo fails the gate, not the inbox. */
function parseMedia(raw: unknown, where: string): ChangelogMedia {
  const media = (raw ?? {}) as { image?: unknown; video?: unknown; alt?: unknown }
  const asset = (value: unknown, kind: 'image' | 'video'): string => {
    const ok = typeof value === 'string' && MEDIA_PATH.test(value) && value.endsWith('.mp4') === (kind === 'video')
    if (!ok) throw new Error(`${where}.${kind} must be a /changelog/... ${kind === 'video' ? '.mp4' : '.png, .jpg or .gif'} path`)
    if (!fs.existsSync(path.join(process.cwd(), 'public', value as string))) {
      throw new Error(`${where}.${kind}: public${value} does not exist`)
    }
    return value as string
  }
  if (typeof media.alt !== 'string' || !media.alt.trim()) throw new Error(`${where}.alt is required`)
  return {
    image: asset(media.image, 'image'),
    ...(media.video !== undefined ? { video: asset(media.video, 'video') } : {}),
    alt: media.alt.trim(),
  }
}

function readEntry(locale: string, fileName: string): ChangelogEntry {
  const match = DATE_FILE.exec(fileName)
  if (!match) throw new Error(`changelog/${locale}/${fileName}: name it YYYY-MM-DD.md`)
  const slug = fileName.replace(/\.md$/, '')
  const { data } = matter(fs.readFileSync(path.join(directory(locale), fileName), 'utf8'))
  const where = `changelog/${locale}/${fileName}`

  // gray-matter parses an unquoted YAML date into a Date. Accept either.
  const date = data.date instanceof Date ? data.date.toISOString().slice(0, 10) : String(data.date ?? '')
  if (date !== match[1]) throw new Error(`${where}: date ${date || '(missing)'} does not match the file name`)
  if (typeof data.title !== 'string' || !data.title.trim()) throw new Error(`${where}: title is required`)
  if (typeof data.summary !== 'string' || !data.summary.trim()) throw new Error(`${where}: summary is required`)
  if (!Array.isArray(data.items) || data.items.length === 0) throw new Error(`${where}: items must be a non-empty list`)

  const items: ChangelogItem[] = data.items.map((raw: unknown, i: number) => {
    const item = (raw ?? {}) as { type?: unknown; text?: unknown; audience?: unknown; media?: unknown }
    if (!CHANGE_TYPES.includes(item.type as ChangeType)) {
      throw new Error(`${where}: items[${i}].type must be one of ${CHANGE_TYPES.join(', ')}`)
    }
    if (typeof item.text !== 'string' || !item.text.trim()) throw new Error(`${where}: items[${i}].text is required`)
    if (item.audience !== undefined) {
      const ok = Array.isArray(item.audience) && item.audience.every((a) => SEGMENTS.includes(a as Segment))
      if (!ok) throw new Error(`${where}: items[${i}].audience must be a list of ${SEGMENTS.join(', ')}`)
    }
    const media = item.media === undefined ? undefined : parseMedia(item.media, `${where}: items[${i}].media`)
    return {
      type: item.type as ChangeType,
      text: item.text.trim(),
      ...(item.audience ? { audience: item.audience as Segment[] } : {}),
      ...(media ? { media } : {}),
    }
  })

  return {
    slug,
    date,
    title: data.title.trim(),
    summary: data.summary.trim(),
    items,
    ...(typeof data.through === 'string' ? { through: data.through } : {}),
  }
}

/** Every entry for a locale, newest first. */
export function getChangelog(locale: string = 'en'): ChangelogEntry[] {
  const dir = directory(locale)
  if (!fs.existsSync(dir)) return []
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.md'))
    .map((f) => readEntry(locale, f))
    .sort((a, b) => (a.slug < b.slug ? 1 : a.slug > b.slug ? -1 : 0))
}

/** Entries whose date falls in a month (`YYYY-MM`), newest first. */
export function getChangelogForMonth(month: string, locale: string = 'en'): ChangelogEntry[] {
  return getChangelog(locale).filter((e) => e.date.startsWith(`${month}-`))
}
