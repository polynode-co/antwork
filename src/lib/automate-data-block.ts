import data from './automate-data-block.json'

/**
 * The original-data block on a few `/automate/<client>/<platform>` heroes:
 * how many posts went out to that platform through Antwork in the last 30
 * days, and the weeks before it as micro bars.
 *
 * Totals only, from PostHog's server-side `post_published` (one per post that
 * reached the network), internal accounts excluded, the same source as `/live`.
 * The values are static: `scripts/automate-data-block.mjs` recomputes them
 * (read-only HogQL) and rewrites `automate-data-block.json`, once a month.
 *
 * Only the pages in `DATA_BLOCK_PAGES` show it; every other `/automate` page
 * keeps its chips, so the two can be compared.
 */

/** A figure counted from fewer posts than this is never shown as a number. */
export const DATA_BLOCK_MIN_POSTS = 50

/** `<client slug>/<platform>` of the pages that carry the block, both locales. */
export const DATA_BLOCK_PAGES = [
  'claude/youtube',
  'claude/linkedin',
  'claude/x',
  'chatgpt/facebook',
  'chatgpt/linkedin',
  'chatgpt/x',
] as const

export interface DataBlockWeek {
  /** Monday the week starts, UTC, `YYYY-MM-DD`. */
  start: string
  posts: number
}

export interface DataBlockFigures {
  platform: string
  /** Posts in the 30 days `from`..`to`, both inclusive. */
  last30: number
  from: string
  to: string
  /** Complete weeks, oldest first. */
  weeks: DataBlockWeek[]
}

type DataFile = {
  last30: { from: string; to: string }
  platforms: Record<string, { last30: number; weeks: DataBlockWeek[] }>
}

/**
 * The figures for a page, or null when it is not a test page, has no data, or
 * its 30-day total is under `DATA_BLOCK_MIN_POSTS`.
 */
export function dataBlockFor(slug: string, platform: string): DataBlockFigures | null {
  if (!(DATA_BLOCK_PAGES as readonly string[]).includes(`${slug}/${platform}`)) return null
  const file = data as DataFile
  const figures = file.platforms[platform]
  if (!figures || figures.last30 < DATA_BLOCK_MIN_POSTS || figures.weeks.length === 0) return null
  return { platform, last30: figures.last30, from: file.last30.from, to: file.last30.to, weeks: figures.weeks }
}

export interface DataBlockView {
  /** The counter by default. */
  total: string
  /** The caption under it by default. */
  caption: string
  /** One per week, oldest first: the counter and caption while it is hovered or tapped. */
  weeks: { value: string; caption: string; label: string; posts: number }[]
  /** Source and exact period, for the title and screen readers. */
  source: string
}

const COPY = {
  en: {
    noun: (platform: string) => (platform === 'youtube' ? 'videos' : 'posts'),
    last30: (noun: string) => `${noun}, last 30 days`,
    week: (noun: string, date: string) => `${noun}, week of ${date}`,
    fewer: `<${DATA_BLOCK_MIN_POSTS}`,
    fewerLabel: (noun: string, date: string) => `Fewer than ${DATA_BLOCK_MIN_POSTS} ${noun}, week of ${date}`,
    label: (value: string, noun: string, date: string) => `${value} ${noun}, week of ${date}`,
    source: (noun: string, platform: string, from: string, to: string) =>
      `${platform} ${noun} published through Antwork, ${from} to ${to}. Antwork's own publishing data, totals only.`,
  },
  es: {
    noun: (platform: string) => (platform === 'youtube' ? 'vídeos' : 'publicaciones'),
    last30: (noun: string) => `${noun}, últimos 30 días`,
    week: (noun: string, date: string) => `${noun}, semana del ${date}`,
    fewer: `<${DATA_BLOCK_MIN_POSTS}`,
    fewerLabel: (noun: string, date: string) => `Menos de ${DATA_BLOCK_MIN_POSTS} ${noun}, semana del ${date}`,
    label: (value: string, noun: string, date: string) => `${value} ${noun}, semana del ${date}`,
    source: (noun: string, platform: string, from: string, to: string) =>
      `${noun[0].toUpperCase()}${noun.slice(1)} de ${platform} ${noun === 'vídeos' ? 'publicados' : 'publicadas'} con Antwork, del ${from} al ${to}. Datos de publicación de Antwork, solo totales.`,
  },
} as const

/** The strings the block shows, in the page's language. */
export function dataBlockView(figures: DataBlockFigures, platformName: string, locale: 'en' | 'es'): DataBlockView {
  const t = COPY[locale]
  const tag = locale === 'es' ? 'es-ES' : 'en-GB'
  const num = new Intl.NumberFormat(tag)
  const day = new Intl.DateTimeFormat(tag, { day: 'numeric', month: 'short', timeZone: 'UTC' })
  const full = new Intl.DateTimeFormat(tag, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
  const at = (d: string) => new Date(`${d}T00:00:00Z`)
  const noun = t.noun(figures.platform)
  return {
    total: num.format(figures.last30),
    caption: t.last30(noun),
    weeks: figures.weeks.map((w) => {
      const date = day.format(at(w.start)).replace('.', '')
      const shown = w.posts >= DATA_BLOCK_MIN_POSTS
      const value = shown ? num.format(w.posts) : t.fewer
      return {
        value,
        caption: t.week(noun, date),
        label: shown ? t.label(value, noun, date) : t.fewerLabel(noun, date),
        posts: w.posts,
      }
    }),
    source: t.source(noun, platformName, full.format(at(figures.from)), full.format(at(figures.to))),
  }
}
