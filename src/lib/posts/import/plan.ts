import type { Platform } from '@/lib/platforms/common/text-validations'
import { textLimitFor } from '@/lib/platforms/common/text-validations'
import { weightedLength } from '@/lib/platforms/common/weighted-count'
import { isMediaRequired } from '@/lib/platforms/common/media-specs'
import { zonedTimeToUtc } from '@/lib/posts/posting-settings'
import type { ImportRow, RowOptions } from './presets'

/**
 * Turn import rows into posts to write: which accounts, when, as a draft or
 * scheduled, and what is wrong with each row. Pure, so the preview and the
 * server agree on every decision; the server re-checks what only it can (the
 * accounts are the workspace's, the schedule window, the plan's caps) through
 * `createPosts`.
 *
 * A row fails alone. A problem that only stops scheduling (no date, a time
 * already past, TikTok's per-post settings, missing media on a network that
 * needs it) makes the row a draft with a warning, so nothing the user brought
 * is dropped: they finish it in Antwork.
 */

/** Rows one import takes. A bigger queue is two files. */
export const MAX_IMPORT_ROWS = 200
/** Media links one row may bring (Metricool allows 10 pictures). */
export const MAX_MEDIA_PER_ROW = 10

export interface ImportAccount {
  id: string
  platform: Platform
  accountName?: string
  accountHandle?: string
}

export type ImportMode = 'draft' | 'schedule'

export interface PlanOptions {
  timeZone: string
  mode: ImportMode
  /** Which account takes a network when the workspace has several on it. */
  accountForPlatform: Partial<Record<Platform, string>>
  /** The accounts for rows that name no network (a per-channel export: Buffer, Hootsuite). */
  defaultAccountIds: string[]
  now?: number
}

export type IssueCode =
  | 'empty'
  | 'bad_date'
  | 'no_account'
  | 'account_not_found'
  | 'not_connected'
  | 'choose_account'
  | 'too_many_media'
  | 'no_date_draft'
  | 'past_date_draft'
  | 'media_required_draft'
  | 'tiktok_settings_draft'
  | 'over_limit'

export interface RowIssue {
  code: IssueCode
  /** `error` skips the row; `warning` keeps it (often as a draft). */
  level: 'error' | 'warning'
  platform?: Platform
}

/** The settings a target's post carries, in Antwork's `platformMetadata` shape. */
export interface TargetOptions {
  title?: string
  link?: string
  /** A board name: the server resolves it to the account's board id. */
  board?: string
  publishType?: 'timeline' | 'story'
}

export interface PlannedTarget {
  accountId: string
  platform: Platform
  options: TargetOptions
}

export interface PlannedRow {
  line: number
  text: string
  mediaUrls: string[]
  /** ISO instant; for a draft, the time it proposes (or none). */
  scheduledFor: string | null
  asDraft: boolean
  targets: PlannedTarget[]
  issues: RowIssue[]
}

const clean = (s: string | undefined) => (s ?? '').trim().replace(/^@/, '').toLowerCase()

function matchAccount(hint: string, accounts: ImportAccount[]): ImportAccount[] {
  const h = clean(hint)
  if (!h) return []
  return accounts.filter((a) => clean(a.accountHandle) === h || clean(a.accountName) === h)
}

/** The settings that apply to one network: the row's shared ones, then its own. */
function optionsFor(row: ImportRow, platform: Platform): TargetOptions {
  const own: RowOptions = row.perPlatform[platform] ?? {}
  const merged: TargetOptions = {}
  const title = own.title ?? row.options.title
  // Only the networks that have a title field get one; elsewhere it is not a post field.
  if (title && (platform === 'youtube' || platform === 'pinterest')) merged.title = title
  if (platform === 'pinterest') {
    const link = own.link ?? row.options.link
    const board = own.board ?? row.options.board
    if (link) merged.link = link
    if (board) merged.board = board
  }
  if (own.publishType && (platform === 'instagram' || platform === 'facebook')) merged.publishType = own.publishType
  return merged
}

export function planRow(row: ImportRow, accounts: ImportAccount[], opts: PlanOptions): PlannedRow {
  const issues: RowIssue[] = []
  const now = opts.now ?? Date.now()

  // ── Accounts ──
  let targets: Array<{ account: ImportAccount }> = []
  if (row.account) {
    let found = matchAccount(row.account, accounts)
    if (row.platforms?.length) found = found.filter((a) => row.platforms!.includes(a.platform))
    if (found.length === 0) issues.push({ code: 'account_not_found', level: 'error' })
    targets = found.slice(0, 1).map((account) => ({ account }))
  } else if (row.platforms && row.platforms.length > 0) {
    for (const platform of row.platforms) {
      const onPlatform = accounts.filter((a) => a.platform === platform)
      const chosen = opts.accountForPlatform[platform]
      const account = onPlatform.find((a) => a.id === chosen) ?? (onPlatform.length === 1 ? onPlatform[0] : undefined)
      if (account) targets.push({ account })
      else if (onPlatform.length === 0) issues.push({ code: 'not_connected', level: 'warning', platform })
      else issues.push({ code: 'choose_account', level: 'error', platform })
    }
    if (targets.length === 0 && !issues.some((i) => i.level === 'error')) {
      issues.push({ code: 'no_account', level: 'error' })
    }
  } else {
    targets = accounts.filter((a) => opts.defaultAccountIds.includes(a.id)).map((account) => ({ account }))
    if (targets.length === 0) issues.push({ code: 'no_account', level: 'error' })
  }

  // ── Content ──
  const mediaUrls = row.mediaUrls.slice(0, MAX_MEDIA_PER_ROW)
  if (row.mediaUrls.length > MAX_MEDIA_PER_ROW) issues.push({ code: 'too_many_media', level: 'warning' })
  if (!row.text && mediaUrls.length === 0) issues.push({ code: 'empty', level: 'error' })
  for (const { account } of targets) {
    if (row.text && weightedLength(account.platform, row.text) > textLimitFor(account.platform, mediaUrls.length > 0)) {
      issues.push({ code: 'over_limit', level: 'warning', platform: account.platform })
    }
  }

  // ── When ──
  let scheduledFor: string | null = null
  let asDraft = opts.mode === 'draft' || row.draft
  if (row.when === undefined) {
    issues.push({ code: 'bad_date', level: 'error' })
  } else if (row.when === null) {
    if (!asDraft) issues.push({ code: 'no_date_draft', level: 'warning' })
    asDraft = true
  } else {
    const ms =
      row.when.kind === 'instant'
        ? row.when.ms
        : zonedTimeToUtc(row.when.year, row.when.month, row.when.day, row.when.hour, row.when.minute, opts.timeZone)
    scheduledFor = new Date(ms).toISOString()
    if (!asDraft && ms <= now) {
      issues.push({ code: 'past_date_draft', level: 'warning' })
      asDraft = true
    }
  }

  if (!asDraft) {
    // TikTok's per-post settings are the user's to choose, never the importer's.
    if (targets.some(({ account }) => account.platform === 'tiktok')) {
      issues.push({ code: 'tiktok_settings_draft', level: 'warning', platform: 'tiktok' })
      asDraft = true
    } else if (mediaUrls.length === 0) {
      const needs = targets.find(({ account }) => isMediaRequired(account.platform))
      if (needs) {
        issues.push({ code: 'media_required_draft', level: 'warning', platform: needs.account.platform })
        asDraft = true
      }
    }
  }

  return {
    line: row.line,
    text: row.text,
    mediaUrls,
    scheduledFor,
    asDraft,
    targets: targets.map(({ account }) => ({
      accountId: account.id,
      platform: account.platform,
      options: optionsFor(row, account.platform),
    })),
    issues,
  }
}

export function planImport(rows: ImportRow[], accounts: ImportAccount[], opts: PlanOptions): PlannedRow[] {
  return rows.slice(0, MAX_IMPORT_ROWS).map((row) => planRow(row, accounts, opts))
}

/** A row the import will write: it has accounts and no error. */
export function isImportable(row: PlannedRow): boolean {
  return row.targets.length > 0 && !row.issues.some((i) => i.level === 'error')
}

/** Networks the file names that the workspace has several accounts on: the user picks one each. */
export function platformsNeedingChoice(rows: ImportRow[], accounts: ImportAccount[]): Platform[] {
  const named = new Set(rows.flatMap((r) => (r.account ? [] : (r.platforms ?? []))))
  return Array.from(named).filter((p) => accounts.filter((a) => a.platform === p).length > 1)
}
