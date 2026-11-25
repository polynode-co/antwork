'use client'

import { useTranslations } from 'next-intl'
import { CircleCheck, Clock, TriangleAlert } from 'lucide-react'
import type { ScheduledPost } from '@/types/database'
import { Link } from '@/i18n/routing'

/**
 * Under the first comment on the post details page: posted, waiting for the
 * post, why it was not, or, while the post is queued on an account whose
 * grant lacks the comment permission, that it will be skipped (#3402).
 */
export function FirstCommentNote({
  state,
  published,
  reconnectHref,
}: {
  state: ScheduledPost['firstCommentStatus']
  published: boolean
  /** Set while the post is queued and the network will refuse its comment: the Connections page. */
  reconnectHref?: string
}) {
  const t = useTranslations('posts.details')
  if (reconnectHref && !published && !state) {
    return (
      <span className="flex items-start gap-1.5 font-sans text-[12px] leading-[1.45] text-flame" data-testid="first-comment-will-be-skipped">
        <TriangleAlert className="w-3.5 h-3.5 mt-px shrink-0" />
        <span>
          {t('firstCommentWillBeSkipped')}{' '}
          <Link href={reconnectHref as never} className="underline underline-offset-2">
            {t('firstCommentReconnectCta')}
          </Link>
        </span>
      </span>
    )
  }
  if (state?.status === 'posted') {
    return (
      <span className="flex items-center gap-1.5 font-sans text-[12px] text-ink-soft">
        <CircleCheck className="w-3.5 h-3.5 text-ok" />
        {t('firstCommentPosted')}
      </span>
    )
  }
  if (state?.message) {
    return (
      <span className="flex items-center gap-1.5 font-sans text-[12px] text-danger">
        <TriangleAlert className="w-3.5 h-3.5" />
        {state.message}
      </span>
    )
  }
  if (published) return null
  return (
    <span className="flex items-center gap-1.5 font-sans text-[12px] text-ink-soft">
      <Clock className="w-3.5 h-3.5" />
      {t('firstCommentPending')}
    </span>
  )
}
