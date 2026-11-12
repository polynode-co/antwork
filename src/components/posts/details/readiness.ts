import type { SocialAccount } from '@/types/database'
import type { CharLimitInfo, DraftAssessment } from '@/lib/posts/post-readiness'
import type { PublishVerdictView } from '@/components/workspace/compose/publish-verdict-view'
import { mediaSummary, needsReconnect } from './post-view'

/**
 * The "Ready to go out" rows (Pencil `OPCda`), from the composer's answer for
 * the stored post. `ok: null` is "not known yet": the server has not answered
 * and the browser cannot judge it alone.
 */
export interface ReadinessRow {
  key: 'account' | 'media' | 'caption' | 'firstComment' | 'other'
  ok: boolean | null
  count?: number
  limit?: number
  kind?: 'images' | 'videos' | 'files'
}

/** Blockers the media row already speaks for. */
const MEDIA_CODES = new Set([
  'media_required',
  'media_too_large',
  'image_aspect_ratio',
  'video_unsupported',
  'unsupported_media',
  'video_too_long',
  'video_too_short',
  'tiktok_video_too_long',
])
/** Blockers the caption row already speaks for. */
const CAPTION_CODES = new Set(['over_character_limit'])

export function readinessRows(input: {
  platform: string
  account: SocialAccount | null
  mediaUrls: string[]
  chars: CharLimitInfo
  firstComment: string | undefined
  /** The server's draft-phase assessment; null until it answers. */
  readiness: DraftAssessment | null
  verdict: PublishVerdictView | null
  /** The send verdict's blocker codes. */
  blockers: string[]
}): ReadinessRow[] {
  const { account, mediaUrls, chars, firstComment, readiness, verdict, blockers } = input
  const answered = readiness !== null || verdict !== null
  const summary = mediaSummary(mediaUrls)
  const count = mediaUrls.length
  const mediaRefused =
    !!readiness?.mediaRequired ||
    (!!readiness?.publishBlocker && MEDIA_CODES.has(String(readiness.publishBlocker.error))) ||
    !!verdict?.mediaFile ||
    !!verdict?.videoUnsupported ||
    verdict?.tiktok?.code === 'video_too_long' ||
    blockers.some((code) => MEDIA_CODES.has(code))

  const rows: ReadinessRow[] = [
    { key: 'account', ok: !needsReconnect(account) },
    {
      key: 'media',
      ok: mediaRefused ? false : answered ? true : null,
      count,
      kind: summary?.kind,
    },
    {
      key: 'caption',
      ok: !chars.overLimit && !blockers.some((code) => CAPTION_CODES.has(code)),
      count: chars.characterCount,
      limit: chars.characterLimit,
    },
  ]
  if (firstComment) rows.push({ key: 'firstComment', ok: true })
  // A draft blocker that is not about the files (an Instagram tag Instagram refused) is "other" too.
  const draftOther = readiness?.publishBlocker && !MEDIA_CODES.has(String(readiness.publishBlocker.error))
  if (draftOther || blockers.some((code) => !MEDIA_CODES.has(code) && !CAPTION_CODES.has(code))) rows.push({ key: 'other', ok: false })
  return rows
}
