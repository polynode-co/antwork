'use client'

import { useTranslations } from 'next-intl'
import { AlertTriangle, Loader2 } from 'lucide-react'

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
export function FailedPostNotice({ advice }: { advice: string | null }) {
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
        <p className="text-ink-soft">{t('failedHint')}</p>
      </div>
    </div>
  )
}
