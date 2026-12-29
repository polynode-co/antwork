'use client'

import React from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { Ellipsis, ListVideo } from 'lucide-react'
import { flatButtonClass } from '@/components/ui/flat-button'
import { cn } from '@/lib/utils'
import { Link } from '@/i18n/routing'
import type { ReviewChannel, ReviewVideo } from '@/lib/youtube-uploads/list'
import type { VideoCounts } from '@/lib/youtube-uploads/stats'
import type { UploadView } from '@/lib/youtube-uploads/view'
import { formatZonedTime, toZonedInput, zoneCity } from '@/lib/youtube-uploads/zoned-time'
import { hasPassed, progressOf } from './review-state'
import { VideoThumb } from './video-thumb'

const action = 'h-[34px] px-3.5 text-[13px] font-semibold'
const quiet = 'h-[34px] px-2 font-sans text-[13px] text-ink-soft hover:text-ink disabled:opacity-50'

function Row({ url, name, seconds, title, children, side, compact = false }: { url: string; name: string; seconds: number | null; title: string; children: React.ReactNode; side?: React.ReactNode; compact?: boolean }) {
  return (
    <li className={cn('flex gap-3 border-b border-rule py-4 last:border-b-0 md:flex-row md:items-center md:gap-4', compact ? 'items-center' : 'flex-col')}>
      <div className="flex min-w-0 flex-1 items-center gap-4">
        <VideoThumb url={url} name={name} seconds={seconds} />
        <div className="min-w-0 flex-1">
          <p className="font-sans text-[14px] font-medium leading-[1.35] text-ink">{title || name}</p>
          {children}
        </div>
      </div>
      {side && <div className="flex shrink-0 items-center justify-end gap-2 md:min-w-[110px]">{side}</div>}
    </li>
  )
}

const line = 'mt-1 font-sans text-[13px] leading-[1.45] text-ink-soft'
const heading = 'font-mono text-[11px] uppercase tracking-[0.06em] text-ink-muted'

/** "Approved by Marta today, 10:42." */
function useApproval(timeZone: string) {
  const t = useTranslations('youtubeReview')
  const locale = useLocale()
  return (upload: UploadView, withTime: boolean) => {
    const day = (iso: string) => toZonedInput(iso, timeZone).slice(0, 10)
    const full = formatZonedTime(upload.approvedAt, timeZone, locale)
    const today = day(upload.approvedAt) === day(new Date().toISOString())
    const clock = full.split(', ')[1]
    const when = today ? (withTime ? t('approvedTodayAt', { time: clock }) : t('approvedToday')) : full.split(', ')[0]
    const name = upload.approvedBy?.split(' ')[0]
    return name ? t('approvedBy', { name, when }) : t('approved', { when })
  }
}

export function ScheduledTab({
  uploads,
  waiting,
  timeZone,
  channels,
  onContinue,
  onEdit,
}: {
  uploads: UploadView[]
  waiting: number
  timeZone: string
  channels: ReviewChannel[]
  onContinue: () => void
  onEdit: (upload: UploadView) => void
}) {
  const t = useTranslations('youtubeReview')
  const locale = useLocale()
  const approval = useApproval(timeZone)
  const sending = uploads.filter((u) => u.status === 'uploading')
  const later = uploads.filter((u) => u.status !== 'uploading')
  const mayChange = (u: UploadView) => channels.find((c) => c.id === u.accountId)?.mayApprove
  return (
    <div className="flex flex-col gap-7">
      {waiting > 0 && uploads.length > 0 && (
        <div className="flex flex-col gap-3 rounded-[8px] bg-flame-tint px-4 py-3.5 md:flex-row md:items-center md:gap-4">
          <ListVideo aria-hidden className="hidden h-[18px] w-[18px] shrink-0 text-flame md:block" strokeWidth={1.75} />
          <div className="min-w-0 flex-1">
            <p className="font-sans text-[14px] font-semibold text-ink">{t('banner.waiting', { count: waiting })}</p>
            <p className="mt-0.5 font-sans text-[13px] text-ink-soft">{t('banner.approved', { count: uploads.length })}</p>
          </div>
          <button type="button" onClick={onContinue} className={flatButtonClass('primary', 'sm', action)}>
            {t('banner.continue')}
          </button>
        </div>
      )}
      {sending.length > 0 && (
        <section>
          <h2 className={heading}>{t('uploadingNow')}</h2>
          <ul>
            {sending.map((u) => {
              const progress = progressOf(u.progress)
              return (
                <Row
                  key={u.id}
                  url={u.videoUrl}
                  name={u.fileName}
                  seconds={u.durationSeconds}
                  title={u.title}
                  side={
                    <div className="w-full md:w-[220px]">
                      <div
                        role="progressbar"
                        aria-label={t('uploadingNow')}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={progress?.percent ?? 0}
                        className="h-1 overflow-hidden rounded-full bg-rule"
                      >
                        <div className="h-full bg-flame transition-[width] duration-500" style={{ width: `${progress?.percent ?? 0}%` }} />
                      </div>
                      <p className="mt-2 font-mono text-[11.5px] text-ink-soft tabular-nums">
                        {progress ? (progress.minutes === null ? `${progress.percent}%` : t('progress', { percent: progress.percent, minutes: progress.minutes })) : t('starting')}
                      </p>
                    </div>
                  }
                >
                  <p className={line}>
                    {t(`visibility.${u.privacyStatus as 'public'}`)}. {approval(u, true)}
                  </p>
                </Row>
              )
            })}
          </ul>
        </section>
      )}
      {later.length > 0 && (
        <section>
          <h2 className={heading}>{t('scheduledZone', { city: zoneCity(timeZone) })}</h2>
          <ul>
            {later.map((u) => (
              <Row
                key={u.id}
                url={u.videoUrl}
                name={u.fileName}
                seconds={u.durationSeconds}
                title={u.title}
                compact
                side={
                  mayChange(u) ? (
                    <>
                      <button type="button" onClick={() => onEdit(u)} className={flatButtonClass('neutral', 'sm', `${action} max-md:hidden`)}>
                        {t('editOrCancel')}
                      </button>
                      <button type="button" aria-label={t('editOrCancel')} onClick={() => onEdit(u)} className="p-2 text-ink-soft md:hidden">
                        <Ellipsis className="h-5 w-5" strokeWidth={1.75} />
                      </button>
                    </>
                  ) : null
                }
              >
                <p className={line}>
                  {hasPassed(u.scheduledFor) ? t('goingUp') : `${formatZonedTime(u.scheduledFor, timeZone, locale)}.`} {t(`visibility.${u.privacyStatus as 'public'}`)}.{' '}
                  {approval(u, false)}
                </p>
                {u.movedFrom && <p className="mt-0.5 font-sans text-[13px] text-[#9A3F00]">{t('moved', { when: formatZonedTime(u.movedFrom, timeZone, locale) })}</p>}
              </Row>
            ))}
          </ul>
        </section>
      )}
      {uploads.length === 0 && <p className="py-10 text-center font-sans text-[14px] text-ink-soft">{t('nothing.scheduled')}</p>}
    </div>
  )
}

export function AttentionTab({
  uploads,
  workspaceId,
  timeZone,
  channels,
  busy,
  onEdit,
  onRetry,
  onAlreadyUp,
}: {
  uploads: UploadView[]
  workspaceId: string
  timeZone: string
  channels: ReviewChannel[]
  busy: boolean
  onEdit: (upload: UploadView) => void
  onRetry: (upload: UploadView) => void
  onAlreadyUp: (upload: UploadView) => void
}) {
  const t = useTranslations('youtubeReview')
  const locale = useLocale()
  if (!uploads.length) return <p className="py-10 text-center font-sans text-[14px] text-ink-soft">{t('nothing.attention')}</p>
  return (
    <ul className="-mt-4">
      {uploads.map((u) => {
        const channel = channels.find((c) => c.id === u.accountId)
        const name = channel?.name ?? 'YouTube'
        const passed = hasPassed(u.scheduledFor)
        const when = formatZonedTime(u.scheduledFor, timeZone, locale)
        // Connected again since: only a new time is missing.
        const problem = u.problem === 'reconnect' && channel?.connected ? 'reconnected' : (u.problem ?? 'retry')
        const reason =
          problem === 'reconnect'
            ? t(passed ? 'problem.reconnectPassed' : 'problem.reconnect', { channel: name, when })
            : problem === 'edit'
              ? `${t('problem.edit')}${u.problemDetail ? ` ${u.problemDetail}` : ''}`
              : t(`problem.${problem}`, { channel: name, when })
        const edit = (
          <button type="button" disabled={busy} onClick={() => onEdit(u)} className={quiet}>
            {t('edit')}
          </button>
        )
        const primary = flatButtonClass('primary', 'sm', `${action} flex-1 md:min-w-[126px] md:flex-none`)
        return (
          <Row
            key={u.id}
            url={u.videoUrl}
            name={u.fileName}
            seconds={u.durationSeconds}
            title={u.title}
            side={
              problem === 'reconnect' ? (
                <>
                  {channel?.mayApprove && edit}
                  <Link href={`/workspace/${workspaceId}/connections` as never} className={primary}>
                    {t('reconnect')}
                  </Link>
                </>
              ) : !channel?.mayApprove ? null : problem === 'reconnected' || problem === 'limit' || problem === 'edit' ? (
                <button type="button" disabled={busy} onClick={() => onEdit(u)} className={primary}>
                  {t(problem === 'edit' ? 'edit' : 'newTime')}
                </button>
              ) : (
                <>
                  {problem === 'check' ? (
                    <button type="button" disabled={busy} onClick={() => onAlreadyUp(u)} className={quiet}>
                      {t('alreadyUp')}
                    </button>
                  ) : (
                    edit
                  )}
                  <button type="button" disabled={busy} onClick={() => onRetry(u)} className={primary}>
                    {t(problem === 'check' ? 'uploadAgain' : 'tryAgain')}
                  </button>
                </>
              )
            }
          >
            <p className="mt-1 font-sans text-[13px] leading-[1.45] text-danger">{reason}</p>
          </Row>
        )
      })}
    </ul>
  )
}

export function PublishedTab({
  uploads,
  total,
  counts,
  timeZone,
  onMore,
}: {
  uploads: UploadView[]
  total: number
  counts: Record<string, VideoCounts>
  timeZone: string
  onMore: () => void
}) {
  const t = useTranslations('youtubeReview')
  const locale = useLocale()
  if (!uploads.length) return <p className="py-10 text-center font-sans text-[14px] text-ink-soft">{t('nothing.published')}</p>
  return (
    <div>
      <ul className="-mt-4">
        {uploads.map((u) => {
          const numbers = counts[u.id]
          return (
            <Row
              key={u.id}
              url={u.videoUrl}
              name={u.fileName}
              seconds={u.durationSeconds}
              title={u.title}
              side={
                u.url ? (
                  <a href={u.url} target="_blank" rel="noreferrer" className={flatButtonClass('neutral', 'sm', action)}>
                    {t('open')}
                  </a>
                ) : null
              }
            >
              <p className={line}>
                {u.publishedAt ? `${formatZonedTime(u.publishedAt, timeZone, locale)}. ` : ''}
                {t(`visibility.${u.privacyStatus as 'public'}`)}.
              </p>
              {numbers && (
                <p className="mt-0.5 font-sans text-[13px] text-ink-muted">
                  {[
                    numbers.views === null ? null : t('stats.views', { count: numbers.views }),
                    numbers.likes === null ? null : t('stats.likes', { count: numbers.likes }),
                    numbers.comments === null ? null : t('stats.comments', { count: numbers.comments }),
                  ]
                    .filter(Boolean)
                    .join(', ')}
                </p>
              )}
            </Row>
          )
        })}
      </ul>
      {uploads.length < total && (
        <button type="button" onClick={onMore} className={flatButtonClass('neutral', 'sm', `${action} mt-4`)}>
          {t('showMore')}
        </button>
      )}
    </div>
  )
}

/** Videos marked "Not for YouTube", to bring one back. */
export function HiddenList({ videos, busy, onBack, onRestore }: { videos: ReviewVideo[]; busy: boolean; onBack: () => void; onRestore: (video: ReviewVideo) => void }) {
  const t = useTranslations('youtubeReview')
  return (
    <div>
      <button type="button" onClick={onBack} className="font-sans text-[13px] font-semibold text-ink underline-offset-2 hover:underline">
        ← {t('hidden.back')}
      </button>
      <ul className="mt-1">
        {videos.map((v) => (
          <Row
            key={v.fileId}
            url={v.url}
            name={v.fileName}
            seconds={v.durationSeconds}
            title={v.title}
            side={
              <button type="button" disabled={busy} onClick={() => onRestore(v)} className={flatButtonClass('neutral', 'sm', action)}>
                {t('hidden.restore')}
              </button>
            }
          >
            <p className={line}>{t('hidden.note')}</p>
          </Row>
        ))}
      </ul>
    </div>
  )
}
