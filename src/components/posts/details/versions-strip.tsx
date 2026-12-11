'use client'

import Image from 'next/image'
import { CalendarClock, CircleCheck, Layers, TriangleAlert } from 'lucide-react'
import { useLocale, useTranslations } from 'next-intl'
import { Link } from '@/i18n/routing'
import { cn } from '@/lib/utils'
import type { ScheduledPost, SocialAccount } from '@/types/database'
import { getPlatformDisplayName, getPlatformLogo } from '@/lib/platform-utils'
import { buildMetricCells } from '@/lib/metrics/build-cells'
import { detailsStatus, toDate } from './post-view'
import { versionLabels } from './version-set'
import { POSTS_ORIGIN, withPostOrigin, type PostOrigin } from '@/lib/posts/post-origin'

/**
 * The post's versions, one tab per account (Pencil `o8CNN`, `ppNvU`): the
 * same idea sent to Instagram, X and Threads is one post with a version per
 * network. Each tab says how its version is doing (views, its time, failed)
 * and opens that version's own page. Two accounts on one network are told
 * apart by the account's name (`versionLabels`).
 */
export function VersionsStrip({
  workspaceId,
  origin = POSTS_ORIGIN,
  current,
  versions,
  accounts = [],
  variant,
}: {
  workspaceId: string
  /** The page the post was opened from; another version keeps it. */
  origin?: PostOrigin
  current: ScheduledPost
  versions: ScheduledPost[]
  accounts?: SocialAccount[]
  variant: 'tabs' | 'chips'
}) {
  const t = useTranslations('posts.details.page')
  const locale = useLocale()
  const time = (d: Date | null) => (d ? d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }) : null)

  const meta = (post: ScheduledPost) => {
    const status = detailsStatus(post)
    const platform = post.platform || ''
    if (status === 'published') {
      const entry = (post.platformMetrics as Record<string, Parameters<typeof buildMetricCells>[1]> | undefined)?.[platform]
      const value = entry ? buildMetricCells(platform, entry).impressions.value : null
      return { status, text: value !== null ? value.toLocaleString(locale) : null }
    }
    if (status === 'scheduled' || status === 'pending_approval') return { status, text: time(toDate(post.scheduledFor)) }
    if (status === 'failed') return { status, text: t('versionFailed') }
    return { status, text: t('versionDraft') }
  }

  const href = (post: ScheduledPost) => withPostOrigin(`/workspace/${workspaceId}/posts/${post.id}`, origin)
  const single = versions.length < 2
  const labels = versionLabels(versions, accounts)

  const logo = (platform: string, size: number) => {
    const src = getPlatformLogo(platform)
    return src ? (
      <Image
        src={src}
        alt=""
        width={size}
        height={size}
        className="object-contain"
        style={{ width: size, height: size }}
      />
    ) : null
  }

  if (variant === 'chips') {
    return (
      <div className="flex flex-col gap-2">
        <span className="font-mono text-[10px] uppercase tracking-[0.1em] text-ink-muted">
          {single ? t('onlyOn', { platform: getPlatformDisplayName(current.platform || '') }) : t('versionPerNetwork')}
        </span>
        <div className="flex gap-1.5 overflow-x-auto overflow-y-hidden scrollbar-hide -mx-4 px-4 pb-0.5">
          {versions.map((v) => {
            const m = meta(v)
            const active = v.id === current.id
            return (
              <Link
                key={v.id}
                href={href(v)}
                replace
                className={cn(
                  'shrink-0 inline-flex items-center gap-1.5 h-8 px-2.5 rounded-[6px] border bg-white font-sans text-[12.5px]',
                  active ? 'border-ink text-ink font-medium' : 'border-rule text-ink-soft',
                )}
              >
                {logo(v.platform || '', 13)}
                {active && labels[v.id]}
                {m.text && (
                  <span className={cn('font-mono text-[10.5px] tabular-nums', m.status === 'failed' ? 'text-danger' : 'text-ink-muted')}>{m.text}</span>
                )}
              </Link>
            )
          })}
        </div>
      </div>
    )
  }

  return (
    <div className="flex items-end justify-between gap-4 border-b border-rule">
      <nav className="flex items-end gap-5 min-w-0 overflow-x-auto overflow-y-hidden scrollbar-hide" aria-label={t('versionsLabel')}>
        <span className="shrink-0 flex items-center gap-1.5 pb-2.5 font-mono text-[10.5px] uppercase tracking-[0.08em] text-ink-muted">
          <Layers className="w-3.5 h-3.5" />
          {t('versionsCount', { count: versions.length })}
        </span>
        {versions.map((v) => {
          const m = meta(v)
          const active = v.id === current.id
          return (
            <Link
              key={v.id}
              href={href(v)}
              replace
              aria-current={active ? 'page' : undefined}
              className={cn(
                'shrink-0 flex items-center gap-2 pb-2.5 -mb-px border-b-2 font-sans text-[13.5px] transition-colors',
                active ? 'border-ink text-ink font-semibold' : 'border-transparent text-ink-soft hover:text-ink',
              )}
            >
              {logo(v.platform || '', 14)}
              {labels[v.id]}
              {m.status === 'published' && <CircleCheck className="w-3.5 h-3.5 text-ok" />}
              {(m.status === 'scheduled' || m.status === 'pending_approval') && <CalendarClock className="w-3.5 h-3.5 text-ink-muted" />}
              {m.status === 'failed' && <TriangleAlert className="w-3.5 h-3.5 text-danger" />}
              {m.text && (
                <span
                  className={cn(
                    'font-mono text-[10.5px] tabular-nums',
                    m.status === 'failed' ? 'uppercase tracking-[0.06em] text-danger' : 'text-ink-muted',
                    m.status === 'draft' && 'uppercase tracking-[0.06em]',
                  )}
                >
                  {m.text}
                </span>
              )}
            </Link>
          )
        })}
      </nav>
      <span className="hidden sm:block shrink-0 pb-2.5 font-sans text-[12.5px] text-ink-soft">
        {single ? t('onlyOn', { platform: getPlatformDisplayName(current.platform || '') }) : t('versionPerNetworkSentence')}
      </span>
    </div>
  )
}
