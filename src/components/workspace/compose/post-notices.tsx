'use client'

import { useLocale, useTranslations } from 'next-intl'
import { AlertTriangle, Hourglass, Loader2, RectangleHorizontalPlay } from 'lucide-react'
import { Link } from '@/i18n/routing'

/** Shown while a post opened by link is fetched, instead of an empty composer. */
export function LoadingPostNotice() {
  const t = useTranslations('compose.editor.postNotice')
  return (
    <div
      data-testid="compose-loading-post"
      className="flex items-center gap-2.5 px-4 py-2.5 bg-band border-b border-[#D8D3C9]"
    >
      <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin text-ink-muted" />
      <p className="font-sans text-[12px] leading-[18px] text-ink-soft">{t('loading')}</p>
    </div>
  )
}

/**
 * A failed post opens editable, so the fix happens where the user already is:
 * change what the platform refused, then schedule it or post it now. Before,
 * the link an agent hands out for a failed post opened a blank composer and a
 * toast saying only drafts and scheduled posts can be edited.
 */
export function FailedPostNotice({ advice, helpHref }: { advice: string | null; helpHref?: string | null }) {
  const t = useTranslations('compose.editor.postNotice')
  return (
    <div
      data-testid="compose-failed-post"
      role="status"
      className="flex items-start gap-2.5 px-4 py-3 bg-red-50 border-b border-red-200"
    >
      <AlertTriangle className="w-4 h-4 mt-px shrink-0 text-red-600" />
      <div className="min-w-0 font-sans text-[12px] leading-[18px]">
        <p className="font-semibold text-red-800">{t('failedTitle')}</p>
        {advice && <p className="text-red-800 break-words">{advice}</p>}
        <p className="text-ink-soft">
          {t('failedHint')}
          {helpHref && (
            <>
              {' '}
              <Link href={helpHref as never} target="_blank" className="underline hover:no-underline">
                {t('howToFix')}
              </Link>
            </>
          )}
        </p>
      </div>
    </div>
  )
}

/**
 * A YouTube upload stored failed but only waiting for the daily upload reset
 * (`waitingUntil`): it goes out on its own, as the posts list and the post's
 * page say. Read as a failure, it sent people to Post now, which only held it
 * again until the same reset (2026-11-30, #3623).
 */
export function WaitingPostNotice({ at }: { at: Date }) {
  const t = useTranslations('compose.editor.postNotice')
  const locale = useLocale()
  const time = at.toLocaleString(locale, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
  return (
    <div
      data-testid="compose-waiting-post"
      role="status"
      className="flex items-start gap-2.5 px-4 py-3 bg-band border-b border-[#D8D3C9]"
    >
      <Hourglass className="w-4 h-4 mt-px shrink-0 text-ink-soft" />
      <div className="min-w-0 font-sans text-[12px] leading-[18px]">
        <p className="font-semibold text-ink">{t('waitingTitle')}</p>
        <p className="text-ink-soft break-words">{t('waitingBody', { time })}</p>
      </div>
    </div>
  )
}

/** The YouTube version is not sent from here: it opens on the YouTube page for its own approval. */
export function YouTubeReviewNotice({ alone }: { alone: boolean }) {
  const t = useTranslations('compose.editor.postNotice')
  return (
    <p data-testid="compose-youtube-review" className="flex items-start gap-2 font-sans text-[13px] leading-[1.45] text-ink-soft">
      <RectangleHorizontalPlay className="mt-px h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden />
      {t(alone ? 'youtubeAlone' : 'youtubeSome')}
    </p>
  )
}
