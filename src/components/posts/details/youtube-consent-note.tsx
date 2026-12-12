'use client'

import { Link } from '@/i18n/routing'
import { useTranslations } from 'next-intl'
import { approvalDate } from '@/components/posts/shared/approval'
import type { ScheduledPost } from '@/types/database'

/**
 * A YouTube post's consent on its details page: when and how the channel
 * owner approved this version (in the AI chat, in Antwork, or from the
 * composer), with the version it covers; or, for a post held for that yes, a
 * link to approve it. An edit that changes what was approved removes the
 * consent (`updatePost`), so a consent shown here is the current version's.
 */
export function YouTubeConsentNote({ post, workspaceId }: { post: ScheduledPost; workspaceId: string }) {
  const t = useTranslations('posts.youtubeApproval')
  const consent = post.youtubeConsent
  const held = post.status === 'pending_approval' && post.approval?.kind === 'youtube_consent'

  if (held) {
    return (
      <div className="border border-rule rounded-[6px] bg-white px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-[13px]">
        <span>{t('consentNeeded')}</span>
        <Link href={`/workspace/${workspaceId}/youtube-approval?posts=${encodeURIComponent(post.id)}`} className="underline">
          {t('openApproval')}
        </Link>
      </div>
    )
  }
  if (!consent) return null
  const at = approvalDate(consent.at)
  return (
    <p className="text-[12.5px] text-ink-soft" data-youtube-consent={consent.versionHash}>
      {t('consentRecord', {
        when: at ? at.toLocaleString() : '',
        how: t(`consentHow.${consent.source}`),
      })}
      {' · '}
      <span className="font-mono">{consent.versionHash.slice(0, 8)}</span>
    </p>
  )
}
