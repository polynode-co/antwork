/**
 * Changelog types and the inline formatter, without `fs`.
 *
 * Split from `changelog.ts` for the same reason `blog-shared.ts` is: anything a
 * client component or the email renderer imports must not drag `fs` along.
 */

export const CHANGE_TYPES = ['new', 'improved', 'fixed'] as const
export type ChangeType = (typeof CHANGE_TYPES)[number]

export interface ChangelogItem {
  type: ChangeType
  /** One sentence. Supports `**bold**`, `` `code` `` and `[text](url)`, nothing else. */
  text: string
  /**
   * Marks one of the month's few important changes: it goes in the monthly
   * email, under this short name, which also builds the subject line
   * ("New in Antwork: Zapier and team invites"). Everything else stays on
   * the page.
   */
  featured?: string
  /**
   * Where a featured item sits in the email (1 first). Featured items without
   * one follow, newest entry first, in file order, so a month can lead with
   * its most important change even when an older entry holds it.
   */
  featuredOrder?: number
  /** A picture of the change, shown under the item on the page and in the email. */
  media?: ChangelogMedia
}

/**
 * Email clients do not play video, so `image` is what every inbox shows (an
 * animated GIF loops in most of them) and `video` is what the page plays.
 * `image` is a site path under `public/changelog/`; `video` is a Firebase
 * Storage URL, because videos never go in the repo.
 */
export interface ChangelogMedia {
  /** PNG, JPG or GIF. The email's picture, and the page's when there is no video. */
  image: string
  /** MP4 in prd Storage (`landing/`). Played on the page, muted and looping; the email links its picture to the page. */
  video?: string
  /** Describes what the picture shows, for screen readers and images-off inboxes. */
  alt: string
}

export interface ChangelogEntry {
  /** The file name without `.md`, which is also the entry's date and its anchor. */
  slug: string
  /** YYYY-MM-DD, the day the work reached production. */
  date: string
  title: string
  /** One line. The email preheader and the page's lede for the entry. */
  summary: string
  items: ChangelogItem[]
  /** Last commit on `main` this entry covers. `changelog:candidates` starts after it. */
  through?: string
  /** One plain paragraph for the month's email, under the featured items (no picture, not in the subject). */
  notice?: string
  /**
   * A drawn cover for the month's email (1280x480 shown at 640 wide, under
   * `public/changelog/YYYY-MM/`), in place of the markup masthead. It has the
   * month and the names drawn in, so only the locale it was drawn for sets it.
   */
  cover?: { image: string; alt: string }
}

export type InlineSegment =
  | { kind: 'text'; value: string }
  | { kind: 'bold'; value: string }
  | { kind: 'code'; value: string }
  | { kind: 'link'; value: string; href: string }

// Order matters only for overlap, and the three never nest: an entry is one
// sentence, and anything that needs nesting needs a blog post instead.
const INLINE = /\*\*([^*]+)\*\*|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)/g

/**
 * Split an item's text into the segments the page and the email both render.
 *
 * One parser for both surfaces is the point: if the page and the email each
 * had their own idea of what a link is, the same entry would read differently
 * in the two places the changelog exists.
 */
export function parseInline(text: string): InlineSegment[] {
  const out: InlineSegment[] = []
  let last = 0
  for (const m of text.matchAll(INLINE)) {
    const at = m.index ?? 0
    if (at > last) out.push({ kind: 'text', value: text.slice(last, at) })
    if (m[1] !== undefined) out.push({ kind: 'bold', value: m[1] })
    else if (m[2] !== undefined) out.push({ kind: 'code', value: m[2] })
    else out.push({ kind: 'link', value: m[3], href: m[4] })
    last = at + m[0].length
  }
  if (last < text.length) out.push({ kind: 'text', value: text.slice(last) })
  return out
}

/** The text with its formatting removed, for the plain-text email. Links keep their URL. */
export function plainInline(text: string, absolute: (href: string) => string = (h) => h): string {
  return parseInline(text)
    .map((s) => (s.kind === 'link' ? `${s.value} (${absolute(s.href)})` : s.value))
    .join('')
}

export function formatChangelogDate(date: string, locale: string): string {
  // Noon UTC so no timezone turns the 26th into the 25th.
  const d = new Date(`${date}T12:00:00Z`)
  return d.toLocaleDateString(locale === 'es' ? 'es-ES' : 'en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  })
}
