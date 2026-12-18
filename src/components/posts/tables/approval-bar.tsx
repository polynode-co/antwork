'use client'

import React from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { Check, Hourglass, Link2 } from 'lucide-react'
import type { ScheduledPost } from '@/types/database'
import { copyToClipboard } from '@/lib/clipboard'
import { flatButtonClass } from '@/components/ui/flat-button'
import { intentHasPassed, latestRequest } from '../shared/approval'
import { useApprovalDecision } from '../shared/approval-panel'

/** A client link the held posts went to. Client links are their own feature; the bar shows one when it exists. */
export interface ApprovalBarClientLink {
  name: string
  url: string
  sentAt?: Date | null
}

/**
 * The band over the posts list while posts wait for approval (Agency): how
 * many, for whom, since when, and the admin's way through them all at once.
 *
 * "Approve as admin" approves every held post whose time is still ahead (or
 * that asked to go out now). One whose time has passed is left for its row,
 * where the reviewer picks "publish now" or a new time, because approving it
 * in bulk would publish it on the spot.
 */
export function ApprovalBar({
  pending,
  workspaceName,
  requireApproval,
  canDecide,
  clientLink,
  onDecided,
}: {
  /** Every held post in the workspace, whatever the tab shows. */
  pending: ScheduledPost[]
  workspaceName: string
  requireApproval: boolean
  canDecide: boolean
  clientLink?: ApprovalBarClientLink | null
  onDecided: () => void | Promise<void>
}) {
  const t = useTranslations('posts.approval.bar')
  const locale = useLocale()
  const { decide } = useApprovalDecision()
  const [approvingAll, setApprovingAll] = React.useState(false)

  if (pending.length === 0) return null

  const sentAt = clientLink?.sentAt ?? latestRequest(pending)
  const when = sentAt ? relative(sentAt, locale) : null

  const approveAll = async () => {
    setApprovingAll(true)
    const now = new Date()
    let approved = 0
    let refused = 0
    let failedMessage: string | null = null
    const passed = pending.filter((post) => intentHasPassed(post, now))
    try {
      for (const post of pending) {
        if (intentHasPassed(post, now)) continue
        const result = await decide(post, { decision: 'approve' }, { quiet: true })
        if (result?.kind === 'approved') approved += 1
        else if (result?.kind !== 'stale') {
          refused += 1
          if (result?.kind === 'refused' && result.message) failedMessage ??= result.message
        }
      }
      if (approved > 0) toast.success(t('approvedAll', { count: approved }))
      if (refused > 0) toast.error(t('someRefused', { count: refused }), failedMessage ? { description: failedMessage } : undefined)
      if (passed.length > 0) toast.info(t('skippedPassed', { count: passed.length }), { duration: 10000 })
    } finally {
      setApprovingAll(false)
      await onDecided()
    }
  }

  const copyLink = async () => {
    if (!clientLink) return
    if (await copyToClipboard(clientLink.url)) {
      toast.success(t('linkCopied'))
    } else {
      // The link is not on the page, so the toast carries it to select by hand.
      toast.error(t('linkCopyFailed'), { description: clientLink.url, duration: 20000 })
    }
  }

  return (
    <div
      role="status"
      className="flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-4 mb-4 px-4 py-3 bg-flame-tint/60 border border-flame rounded-[4px]"
    >
      <Hourglass className="hidden sm:block w-4 h-4 shrink-0 text-flame" aria-hidden />
      <div className="flex-1 min-w-0 flex flex-col gap-0.5">
        <span className="font-sans text-[14px] font-semibold text-ink">
          {t('title', { count: pending.length, client: workspaceName })}
        </span>
        <span className="font-sans text-[13px] text-ink-soft">
          {[
            clientLink && when ? t('sentTo', { name: clientLink.name, when }) : when ? t('sentAt', { when }) : null,
            requireApproval ? t('on') : t('off'),
          ]
            .filter(Boolean)
            .join(' ')}
        </span>
      </div>
      {(clientLink || canDecide) && (
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {clientLink && (
            <button type="button" onClick={copyLink} className={flatButtonClass()}>
              <Link2 className="w-3.5 h-3.5" />
              {t('copyLink')}
            </button>
          )}
          {canDecide && (
            <button
              type="button"
              onClick={approveAll}
              disabled={approvingAll}
              className={flatButtonClass('primary')}
            >
              <Check className="w-3.5 h-3.5" />
              {approvingAll ? t('approvingAll') : t('approveAll')}
            </button>
          )}
        </div>
      )}
    </div>
  )
}

/** "2 hours ago", in the page's locale. */
export function relative(date: Date, locale: string): string {
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })
  const minutes = Math.round((date.getTime() - Date.now()) / 60_000)
  if (Math.abs(minutes) < 60) return rtf.format(Math.min(minutes, 0), 'minute')
  const hours = Math.round(minutes / 60)
  if (Math.abs(hours) < 24) return rtf.format(hours, 'hour')
  return rtf.format(Math.round(hours / 24), 'day')
}
