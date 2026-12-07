import type { PublishVerdict } from '@/lib/posts/publish-verdict'
import { dailyCapView, type DailyCapView } from '@/lib/limits/limits-view'

/**
 * What the validation bar takes from the server's send verdict
 * (`publish-verdict.ts`): the verdicts and the figures, never the wording,
 * which is written for the model. The bar words each in the user's language.
 *
 * These four have no client rule behind them any more: empty text, the
 * Pinterest board, TikTok's paid-partnership and creator-cap rules, the daily
 * cap. The verdict is live: the composer checks the post on screen shortly
 * after each change (`/api/posts/check`), and keeps the non-text verdicts
 * while the user types (`server-readiness.ts`). Until the first answer the
 * bar says nothing about them, except the TikTok cap (see `tiktokVideoChecked`).
 *
 * Pure, so the bar's reading is tested without rendering it.
 */
export interface PublishVerdictView {
  /** No copy on a platform that needs it (`text_required`). */
  textRequired: boolean
  /** A Pinterest account with no board to pin to. */
  pinterestNoBoard: boolean
  /** The TikTok problem to show: the video's length first, then paid partnership. */
  tiktok:
    | { code: 'video_too_long'; maxSeconds: number; actualSeconds: number }
    | { code: 'branded_not_private' }
    | null
  /** A video whose frame rate or resolution the platform refuses (`video_unsupported`). */
  videoUnsupported:
    | { problem: 'frame_rate'; fps: number }
    | { problem: 'resolution'; width: number; height: number }
    | null
  /** A file over the platform's size cap, or an Instagram feed image's aspect ratio. */
  mediaFile:
    | { problem: 'too_large'; sizeBytes: number; maxSizeBytes: number }
    | { problem: 'aspect_ratio'; width: number; height: number }
    | null
  /**
   * A video over what this post takes (`video_too_long`), from its recorded
   * length: the platform's cap, or a story's 60 seconds (#3341).
   */
  videoTooLong: { maxSeconds: number; actualSeconds: number } | null
  /**
   * An X plan rule: a link on Free, the fair-use ceiling of X posts this
   * billing cycle, or a link past the plan's included link posts with no
   * credit left (`x-allowance.ts`).
   */
  x:
    | { problem: 'links_need_paid' }
    | { problem: 'fair_use'; limit: number; used: number }
    | { problem: 'link_credits'; limit: number }
    /** A plan with no X posts included (a lifetime plan): every X post needs a credit, and none is left. */
    | { problem: 'credits_only' }
    /** A thread that cannot go out whole (`invalid_thread`): a part over 280, or links in more than one post. */
    | { problem: 'thread' }
    | null
  /** At 80% of the X fair-use ceiling or past it, with what comes next (#2725). Advisory. */
  xWarning: { level: 'near' | 'reached'; used: number; ceiling: number; creditsOnSale: boolean; postCredits: number; resetsAt: string } | null
  /**
   * A YouTube post's playlist or captions the upload will go out without:
   * the account lacks the permission they need (#3460). Advisory; empty when
   * nothing is skipped.
   */
  youtubeExtrasSkipped: Array<'playlist' | 'captions'>
  /** The server judged the TikTok video against this creator's cap. */
  tiktokVideoChecked: boolean
  /** The account's daily cap, as the limits route's figures are shown. */
  dailyCap: DailyCapView | null
}

const NOTHING: PublishVerdictView = {
  textRequired: false,
  pinterestNoBoard: false,
  tiktok: null,
  videoUnsupported: null,
  mediaFile: null,
  videoTooLong: null,
  x: null,
  xWarning: null,
  youtubeExtrasSkipped: [],
  tiktokVideoChecked: false,
  dailyCap: null,
}

export function publishVerdictView(verdict: PublishVerdict | null | undefined): PublishVerdictView {
  if (!verdict) return NOTHING
  const find = (code: string) => verdict.blockers.find((b) => b.code === code)
  const tooLong = find('tiktok_video_too_long')
  const max = Number(tooLong?.maxDurationSeconds)
  const actual = Number(tooLong?.durationSeconds)
  const unsupported = find('video_unsupported')
  const fps = Number(unsupported?.fps)
  const width = Number(unsupported?.width)
  const height = Number(unsupported?.height)
  const tooLarge = find('media_too_large')
  const aspect = find('image_aspect_ratio')
  const size = Number(tooLarge?.sizeBytes)
  const maxSize = Number(tooLarge?.maxSizeBytes)
  const aspectW = Number(aspect?.width)
  const aspectH = Number(aspect?.height)
  const videoLong = find('video_too_long')
  const videoMax = Number(videoLong?.maxDurationSeconds)
  const videoActual = Number(videoLong?.durationSeconds)
  return {
    textRequired: Boolean(find('text_required')),
    pinterestNoBoard: Boolean(find('pinterest_board_required')),
    tiktok: tooLong && max > 0 && actual > 0
      ? { code: 'video_too_long', maxSeconds: max, actualSeconds: actual }
      : find('tiktok_branded_not_private')
        ? { code: 'branded_not_private' }
        : null,
    videoUnsupported: !unsupported
      ? null
      : fps > 0
        ? { problem: 'frame_rate', fps }
        : width > 0 && height > 0
          ? { problem: 'resolution', width, height }
          : null,
    mediaFile: size > 0 && maxSize > 0
      ? { problem: 'too_large', sizeBytes: size, maxSizeBytes: maxSize }
      : aspectW > 0 && aspectH > 0
        ? { problem: 'aspect_ratio', width: aspectW, height: aspectH }
        : null,
    videoTooLong: videoMax > 0 && videoActual > 0 ? { maxSeconds: videoMax, actualSeconds: videoActual } : null,
    x: find('invalid_thread') ? { problem: 'thread' } : xView(find('x_link_requires_paid'), find('x_fair_use_reached'), find('x_link_credits_needed')),
    xWarning: verdict.xWarning
      ? {
          level: verdict.xWarning.level,
          used: verdict.xWarning.used,
          ceiling: verdict.xWarning.ceiling,
          creditsOnSale: verdict.xWarning.creditsOnSale,
          postCredits: verdict.xWarning.postCredits,
          resetsAt: verdict.xWarning.resetsAt,
        }
      : null,
    youtubeExtrasSkipped: Array.isArray(verdict.youtubeExtrasSkipped)
      ? verdict.youtubeExtrasSkipped.filter((extra) => extra === 'playlist' || extra === 'captions')
      : [],
    tiktokVideoChecked: verdict.tiktokVideoChecked === true,
    dailyCap: dailyCapView(verdict.dailyCap),
  }
}

function xView(
  linksNeedPaid: { code: string } | undefined,
  fairUse: Record<string, string | number> | undefined,
  linkCredits: Record<string, string | number> | undefined
): PublishVerdictView['x'] {
  if (linksNeedPaid) return { problem: 'links_need_paid' }
  if ((fairUse && Number(fairUse.limit) === 0) || (linkCredits && Number(linkCredits.limit) === 0)) return { problem: 'credits_only' }
  if (fairUse && Number(fairUse.limit) > 0) return { problem: 'fair_use', limit: Number(fairUse.limit), used: Number(fairUse.used) }
  if (linkCredits) return { problem: 'link_credits', limit: Number(linkCredits.limit) || 0 }
  return null
}
