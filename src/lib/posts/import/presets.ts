import type { Platform } from '@/lib/platforms/common/text-validations'

/**
 * What a row of someone else's scheduler export means, for queue import.
 *
 * One importer, many files: a generic column mapping, plus presets for the
 * tools people move from, recognised by their headers. The presets follow
 * each tool's own documented template (researched 2026-11-07):
 *
 * - **Metricool** bulk CSV: `Text, Date, Time, Draft`, one TRUE/FALSE column
 *   per network (`Facebook`, `Twitter/X`, `LinkedIn`, `GBP`, `Instagram`,
 *   `Pinterest`, `TikTok`, `YouTube`, `Threads`, `Bluesky`), `Picture Url 1`…
 *   `Picture Url 10`, and per-network fields (`Pinterest Board`, `Pinterest
 *   Pin Title`, `Pinterest Pin Link`, `Instagram Post Type`, `YouTube Video
 *   Title`, …). Date `YYYY-MM-DD`, time `HH:mm:ss`.
 * - **Buffer** bulk upload: `Text, Image URL, Tags, Posting Time` (+ `Board
 *   Name` for Pinterest), one file per channel, time `YYYY-MM-DD HH:mm`.
 * - **Hootsuite** Bulk Composer: no header row; date-time, message, optional
 *   link (`N/A` for none), 24-hour time, day/month order chosen at upload.
 * - **Pinterest** bulk create: `Title, Media URL, Pinterest board, Thumbnail,
 *   Description, Link, Publish date, Keywords`.
 * - **Publer**: `Date, Text, Link, Media, Title, Label(s), Alt Text(s),
 *   Board/Album/Category, CTA, Subtype` (older files: `Message`, `Media
 *   URLs`), several media URLs comma-separated in one cell.
 *
 * Pure: runs in the browser for the preview and on the server for the import.
 */

export type PresetId = 'metricool' | 'buffer' | 'hootsuite' | 'pinterest' | 'publer' | 'generic'

/** A field a column can feed. `media` may come from several columns. */
export const IMPORT_FIELDS = ['text', 'date', 'time', 'media', 'platform', 'account', 'title', 'link', 'board'] as const
export type ImportField = (typeof IMPORT_FIELDS)[number]

/** Column indexes per field, chosen by a preset or by the user. */
export type ColumnMapping = Partial<Record<ImportField, number[]>>

/** A date and time as written in the file, before a timezone gives it an instant. */
export type When =
  | { kind: 'wall'; year: number; month: number; day: number; hour: number; minute: number }
  | { kind: 'instant'; ms: number }

/** Per-network settings a row carries (Pinterest board, YouTube title, Instagram story). */
export interface RowOptions {
  title?: string
  link?: string
  board?: string
  publishType?: 'timeline' | 'story'
}

export interface ImportRow {
  /** 1-based line of the row in the file, header included, so the user can find it. */
  line: number
  text: string
  /** The date cells as written, for the preview and for a refusal. */
  whenRaw: string
  /** `null` when the row has no date (a draft), `undefined` when it had one we could not read. */
  when: When | null | undefined
  /** Networks the row names; `null` when the file does not say (a per-channel export). */
  platforms: Platform[] | null
  /** A handle or account name the row names, if the file has one. */
  account: string | null
  mediaUrls: string[]
  /** Shared settings (generic files) and per-network ones (Metricool). */
  options: RowOptions
  perPlatform: Partial<Record<Platform, RowOptions>>
  /** The source tool marked it a draft (Metricool `Draft`). */
  draft: boolean
}

export type DateOrder = 'dmy' | 'mdy'

export interface ParsedFile {
  preset: PresetId
  /** The header row, or synthetic names for a headerless file. */
  header: string[]
  mapping: ColumnMapping
  /** Data rows with their 1-based line numbers. */
  rows: Array<{ line: number; cells: string[] }>
}

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ')

/** Network names as they appear in exports, to our platform ids. */
const PLATFORM_ALIASES: Record<string, Platform> = {
  x: 'x',
  twitter: 'x',
  'twitter/x': 'x',
  'x (twitter)': 'x',
  linkedin: 'linkedin',
  facebook: 'facebook',
  fb: 'facebook',
  threads: 'threads',
  instagram: 'instagram',
  ig: 'instagram',
  youtube: 'youtube',
  tiktok: 'tiktok',
  pinterest: 'pinterest',
  bluesky: 'bluesky',
  mastodon: 'mastodon',
  telegram: 'telegram',
  discord: 'discord',
  slack: 'slack',
  gbp: 'google_business',
  'google business': 'google_business',
  'google business profile': 'google_business',
  'google my business': 'google_business',
}

export function platformFromName(value: string): Platform | null {
  return PLATFORM_ALIASES[norm(value)] ?? null
}

/** Header synonyms the generic mapping guesses from, most specific first. */
const GENERIC_SYNONYMS: Record<ImportField, string[]> = {
  text: ['text', 'caption', 'message', 'content', 'post', 'description', 'copy', 'body', 'texto', 'mensaje', 'contenido'],
  date: ['date', 'posting time', 'publish date', 'scheduled', 'scheduled at', 'schedule', 'datetime', 'date time', 'fecha', 'when'],
  time: ['time', 'hora'],
  media: ['media', 'media url', 'media urls', 'image url', 'image', 'images', 'picture url', 'video url', 'url de imagen', 'imagen'],
  platform: ['platform', 'network', 'channel', 'social network', 'red', 'plataforma'],
  account: ['account', 'profile', 'handle', 'username', 'page', 'cuenta'],
  title: ['title', 'titulo', 'título'],
  link: ['link', 'url', 'destination link', 'enlace'],
  board: ['board', 'board name', 'pinterest board', 'tablero'],
}

/** Guess a mapping from header names: exact synonyms first, then prefixes. */
export function guessMapping(header: string[]): ColumnMapping {
  const names = header.map(norm)
  const taken = new Set<number>()
  const mapping: ColumnMapping = {}
  for (const field of IMPORT_FIELDS) {
    for (const syn of GENERIC_SYNONYMS[field]) {
      const exact = names.findIndex((n, i) => !taken.has(i) && n === syn)
      if (exact >= 0) {
        mapping[field] = [exact]
        taken.add(exact)
        break
      }
    }
  }
  // Numbered media columns (`Image 1`, `Picture Url 2`) all feed media.
  const numbered = names
    .map((n, i) => ({ n, i }))
    .filter(({ n, i }) => !taken.has(i) && /^(media|image|picture|photo|video)( url)? ?\d+$/.test(n))
  if (numbered.length) {
    mapping.media = [...(mapping.media ?? []), ...numbered.map(({ i }) => i)]
    numbered.forEach(({ i }) => taken.add(i))
  }
  return mapping
}

const has = (names: string[], ...needles: string[]) => needles.every((n) => names.includes(n))

/**
 * Which tool made this file, from its first row. A headerless file whose first
 * cell reads as a date is Hootsuite's Bulk Composer layout.
 */
export function detectPreset(firstRow: string[]): PresetId {
  const names = firstRow.map(norm)
  if (has(names, 'text', 'date', 'time') && (names.includes('twitter/x') || names.some((n) => n.startsWith('picture url')))) {
    return 'metricool'
  }
  if (has(names, 'text', 'posting time')) return 'buffer'
  if (has(names, 'title', 'media url', 'pinterest board')) return 'pinterest'
  if (names.includes('date') && (names.includes('text') || names.includes('message')) && names.some((n) => n === 'media' || n === 'media urls' || n === 'label(s)' || n === 'subtype')) {
    return 'publer'
  }
  if (firstRow.length >= 2 && parseDateTime(firstRow[0], '', 'dmy')) return 'hootsuite'
  return 'generic'
}

/** The mapping a preset implies, for the fields it shares with the generic one. */
function presetMapping(preset: PresetId, header: string[]): ColumnMapping {
  const names = header.map(norm)
  const at = (...candidates: string[]) => {
    for (const c of candidates) {
      const i = names.indexOf(c)
      if (i >= 0) return [i]
    }
    return undefined
  }
  switch (preset) {
    case 'metricool':
      return {
        text: at('text'),
        date: at('date'),
        time: at('time'),
        media: names.map((n, i) => (/^picture url \d+/.test(n) ? i : -1)).filter((i) => i >= 0),
      }
    case 'buffer':
      return { text: at('text'), date: at('posting time'), media: at('image url'), board: at('board name') }
    case 'hootsuite':
      return { date: [0], text: [1], link: header.length > 2 ? [2] : undefined }
    case 'pinterest':
      return {
        title: at('title'),
        media: at('media url'),
        board: at('pinterest board'),
        text: at('description'),
        link: at('link'),
        date: at('publish date'),
      }
    case 'publer':
      return {
        date: at('date'),
        text: at('text', 'message'),
        link: at('link'),
        media: at('media', 'media urls'),
        title: at('title'),
        board: at('board/album/category'),
      }
    case 'generic':
      return guessMapping(header)
  }
}

/** Split a CSV into its preset, header and data rows. */
export function readFile(table: string[][], forced?: PresetId): ParsedFile {
  if (table.length === 0) return { preset: 'generic', header: [], mapping: {}, rows: [] }
  const preset = forced ?? detectPreset(table[0])
  const headerless = preset === 'hootsuite'
  const width = Math.max(...table.map((r) => r.length))
  const header = headerless ? Array.from({ length: width }, (_, i) => `Column ${i + 1}`) : table[0]
  const rows = (headerless ? table : table.slice(1)).map((cells, i) => ({ line: i + (headerless ? 1 : 2), cells }))
  return { preset, header, mapping: presetMapping(preset, header), rows }
}

// ── Dates ───────────────────────────────────────────────────────────────────

/**
 * Read a date (and optional separate time) as written. ISO with an offset or
 * `Z` is an instant; everything else is a wall-clock reading the user's
 * timezone turns into one. `null` for an empty cell, `undefined` for one we
 * cannot read. Day/month order matters only for `nn/nn/yyyy`.
 */
export function parseDateTime(dateCell: string, timeCell: string, order: DateOrder): When | null | undefined {
  const raw = `${dateCell.trim()} ${timeCell.trim()}`.trim()
  if (!raw) return null

  const iso = raw.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?\s*(Z|[+-]\d{2}:?\d{2})$/i)
  if (iso) {
    const ms = Date.parse(raw.replace(' ', 'T'))
    return Number.isNaN(ms) ? undefined : { kind: 'instant', ms }
  }

  let year: number, month: number, day: number
  let rest: string
  const ymd = raw.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(.*)$/)
  const xyz = raw.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})(.*)$/)
  if (ymd) {
    year = +ymd[1]
    month = +ymd[2]
    day = +ymd[3]
    rest = ymd[4]
  } else if (xyz) {
    const a = +xyz[1]
    const b = +xyz[2]
    year = xyz[3].length === 2 ? 2000 + +xyz[3] : +xyz[3]
    ;[day, month] = order === 'dmy' ? [a, b] : [b, a]
    rest = xyz[4]
  } else {
    return undefined
  }

  let hour = 0
  let minute = 0
  const t = rest.replace(/^[T,\s]+/, '').trim()
  if (t) {
    const tm = t.match(/^(\d{1,2})[:.h](\d{2})(?:[:.]\d{2}(?:\.\d+)?)?\s*([ap]\.?m\.?)?$/i)
    if (!tm) return undefined
    hour = +tm[1]
    minute = +tm[2]
    const ampm = tm[3]?.toLowerCase().replace(/\./g, '')
    if (ampm) {
      if (hour < 1 || hour > 12) return undefined
      if (ampm === 'pm' && hour < 12) hour += 12
      if (ampm === 'am' && hour === 12) hour = 0
    }
  }
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) return undefined
  return { kind: 'wall', year, month, day, hour, minute }
}

/**
 * Day/month order for a file, from its own dates: a first part over 12 means
 * day first, a second part over 12 means month first. `null` when every date
 * reads both ways (the user is asked).
 */
export function inferDateOrder(values: string[]): DateOrder | null {
  let dmy = false
  let mdy = false
  for (const v of values) {
    const m = v.trim().match(/^(\d{1,2})[-/.](\d{1,2})[-/.]\d{2,4}/)
    if (!m) continue
    if (+m[1] > 12) dmy = true
    if (+m[2] > 12) mdy = true
  }
  if (dmy && !mdy) return 'dmy'
  if (mdy && !dmy) return 'mdy'
  return null
}

// ── Rows ────────────────────────────────────────────────────────────────────

const cell = (cells: string[], cols: number[] | undefined) =>
  (cols ?? []).map((i) => (cells[i] ?? '').trim()).filter(Boolean)

const truthy = (value: string | undefined) => /^(true|yes|1|x|sí|si)$/i.test((value ?? '').trim())

/** URLs in a cell: one per cell, or several separated by commas, spaces or newlines. */
export function splitUrls(values: string[]): string[] {
  const out: string[] = []
  for (const v of values) {
    for (const part of v.split(/[\s,;|]+/)) {
      if (/^https?:\/\/\S+$/i.test(part) && !out.includes(part)) out.push(part)
    }
  }
  return out
}

const METRICOOL_NETWORKS: Array<[string, Platform]> = [
  ['facebook', 'facebook'],
  ['twitter/x', 'x'],
  ['linkedin', 'linkedin'],
  ['gbp', 'google_business'],
  ['instagram', 'instagram'],
  ['pinterest', 'pinterest'],
  ['tiktok', 'tiktok'],
  ['youtube', 'youtube'],
  ['threads', 'threads'],
  ['bluesky', 'bluesky'],
]

/** Append a link to the caption unless it is already in it (Hootsuite, Publer, generic). */
function withLink(text: string, link: string): string {
  if (!link || /^n\/?a$/i.test(link) || text.includes(link)) return text
  return text ? `${text}\n\n${link}` : link
}

/** Turn the file's data rows into import rows, using its preset and mapping. */
export function extractRows(file: ParsedFile, mapping: ColumnMapping, order: DateOrder): ImportRow[] {
  const names = file.header.map(norm)
  const col = (name: string) => names.indexOf(name)
  return file.rows.map(({ line, cells }) => {
    const get = (field: ImportField) => cell(cells, mapping[field])
    const dateCells = get('date')
    const timeCells = get('time')
    const whenRaw = [...dateCells, ...timeCells].join(' ')
    const when = parseDateTime(dateCells[0] ?? '', timeCells[0] ?? '', order)

    let text = get('text').join('\n')
    const link = get('link')[0] ?? ''
    const options: RowOptions = {}
    const perPlatform: Partial<Record<Platform, RowOptions>> = {}
    let platforms: Platform[] | null = null
    let draft = false

    if (file.preset === 'metricool') {
      platforms = METRICOOL_NETWORKS.filter(([name]) => truthy(cells[col(name)])).map(([, p]) => p)
      draft = truthy(cells[col('draft')])
      const value = (name: string) => (col(name) >= 0 ? (cells[col(name)] ?? '').trim() : '')
      const pinterest: RowOptions = {
        board: value('pinterest board') || undefined,
        title: value('pinterest pin title') || undefined,
        link: value('pinterest pin link') || undefined,
      }
      if (pinterest.board || pinterest.title || pinterest.link) perPlatform.pinterest = pinterest
      if (value('youtube video title')) perPlatform.youtube = { title: value('youtube video title') }
      if (/^story$/i.test(value('instagram post type'))) perPlatform.instagram = { publishType: 'story' }
      if (/^story$/i.test(value('facebook post type'))) perPlatform.facebook = { publishType: 'story' }
    } else {
      if (file.preset === 'pinterest') platforms = ['pinterest']
      const named = get('platform')
        .flatMap((v) => v.split(/[,;|/]+/))
        .map(platformFromName)
        .filter((p): p is Platform => p !== null)
      if (named.length) platforms = Array.from(new Set([...(platforms ?? []), ...named]))
      // A Pinterest link is the pin's destination; elsewhere a link joins the caption.
      if (file.preset === 'pinterest') options.link = link || undefined
      else text = withLink(text, link)
      const title = get('title')[0]
      if (title) options.title = title
      const board = get('board')[0]
      if (board) options.board = board
    }

    return {
      line,
      text: text.trim(),
      whenRaw,
      when,
      platforms,
      account: get('account')[0] ?? null,
      mediaUrls: splitUrls(get('media')),
      options,
      perPlatform,
      draft,
    }
  })
}
