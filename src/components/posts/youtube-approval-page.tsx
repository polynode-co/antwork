'use client'

import React from 'react'
import { useTranslations } from 'next-intl'
import { useAuth } from '@/components/auth/auth-context'
import { PageHeader, PageShell } from '@/components/ui/app-page'
import { flatButtonClass } from '@/components/ui/flat-button'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { reportHandledError } from '@/lib/error-reporting'

/**
 * Approve in Antwork: each YouTube upload's summary and one Approve
 * (`/api/posts/youtube-approval`). Opened from the AI's `approveUrl`, the
 * owner's "videos ready to approve" email, and a held post's details. Opening
 * the page approves nothing; only the button does.
 */

interface Summary {
  postId: string
  video: { fileName: string; url: string; durationSec: number | null }[]
  thumbnailUrl: string | null
  title: string
  descriptionStart: string
  visibility: string
  madeForKids: boolean | null
  alteredOrSyntheticContent: boolean | null
  playlist: string | null
  scheduledFor: string | null
}

type Row =
  | { postId: string; ok: true; summary: Summary; status: string }
  | { postId: string; ok: false; reason: string }

type Result = { postId: string; ok: boolean; sent?: string; at?: string; error?: string; reason?: string }

function duration(sec: number | null): string {
  if (!sec) return ''
  const m = Math.floor(sec / 60)
  const s = Math.round(sec % 60)
  return `${m}:${String(s).padStart(2, '0')}`
}

export function YouTubeApprovalPage({ workspaceId, postIds }: { workspaceId: string; postIds: string[] }) {
  const t = useTranslations('posts.youtubeApproval')
  const { user, access } = useAuth()
  const [rows, setRows] = React.useState<Row[] | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [busy, setBusy] = React.useState(false)
  const [results, setResults] = React.useState<Record<string, Result>>({})

  React.useEffect(() => {
    if (!user || !postIds.length) return
    let live = true
    ;(async () => {
      try {
        const token = await user.getIdToken()
        const response = await fetch(
          `/api/posts/youtube-approval?workspaceId=${encodeURIComponent(workspaceId)}&posts=${postIds.map(encodeURIComponent).join(',')}`,
          { headers: { Authorization: `Bearer ${token}` } },
        )
        const body = await response.json()
        if (!live) return
        if (!response.ok) setError(body?.error ?? t('loadFailed'))
        else setRows(body.posts as Row[])
      } catch (err) {
        reportHandledError(err, 'youtube_approval.load')
        if (live) setError(t('loadFailed'))
      }
    })()
    return () => {
      live = false
    }
  }, [user, workspaceId, postIds, t])

  const approvable = (rows ?? []).filter((r): r is Extract<Row, { ok: true }> => r.ok && !results[r.postId]?.ok)

  async function approve(ids: string[]) {
    if (!user || !ids.length) return
    setBusy(true)
    try {
      const token = await user.getIdToken()
      const response = await fetch('/api/posts/youtube-approval', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ workspaceId, postIds: ids }),
      })
      const body = await response.json()
      if (!response.ok) {
        setError(body?.error ?? t('approveFailed'))
        return
      }
      setResults((prev) => ({ ...prev, ...Object.fromEntries((body.posts as Result[]).map((r) => [r.postId, r])) }))
    } catch (err) {
      reportHandledError(err, 'youtube_approval.approve')
      setError(t('approveFailed'))
    } finally {
      setBusy(false)
    }
  }

  if (!postIds.length) {
    return (
      <PageShell>
        <PageHeader title={t('title')} description={t('none')} />
      </PageShell>
    )
  }
  if (!rows && !error) return <BrandedLoading />

  return (
    <PageShell>
      <PageHeader
        eyebrow={t('eyebrow')}
        title={t('title')}
        description={t('lede')}
        actions={
          approvable.length > 1 && !access.youtubePage ? (
            <button
              type="button"
              className={flatButtonClass('primary')}
              disabled={busy}
              onClick={() => approve(approvable.map((r) => r.postId))}
            >
              {t('approveAll', { count: approvable.length })}
            </button>
          ) : null
        }
      />
      {error && <p className="mt-4 text-[13px] text-danger" role="alert">{error}</p>}
      <ul className="mt-6 flex flex-col gap-4">
        {(rows ?? []).map((row) => {
          const result = results[row.postId]
          if (!row.ok) {
            return (
              <li key={row.postId} className="border border-rule rounded-md p-4 text-[13px] text-ink-soft">
                {t(`unavailable.${row.reason === 'not_youtube' || row.reason === 'not_sendable' ? row.reason : 'not_found'}`)}
              </li>
            )
          }
          const s = row.summary
          return (
            <li key={row.postId} className="border border-rule rounded-md p-4 flex flex-col gap-3" data-post-id={row.postId}>
              <div className="flex items-start gap-4">
                {s.thumbnailUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={s.thumbnailUrl} alt="" className="w-32 aspect-video object-cover rounded" />
                )}
                <div className="min-w-0 flex-1">
                  <h2 className="font-semibold text-[15px] text-ink break-words">{s.title || t('untitled')}</h2>
                  <p className="mt-1 text-[13px] text-ink-soft whitespace-pre-line break-words">{s.descriptionStart}</p>
                </div>
              </div>
              <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-[13px]">
                <dt className="text-ink-soft">{t('fields.video')}</dt>
                <dd className="break-all">
                  {s.video.length
                    ? s.video.map((v) => `${v.fileName}${v.durationSec ? ` (${duration(v.durationSec)})` : ''}`).join(', ')
                    : t('fields.noVideo')}
                </dd>
                <dt className="text-ink-soft">{t('fields.visibility')}</dt>
                <dd>{t(`visibility.${['public', 'unlisted', 'private'].includes(s.visibility) ? s.visibility : 'public'}`)}</dd>
                <dt className="text-ink-soft">{t('fields.madeForKids')}</dt>
                <dd>{s.madeForKids === null ? t('notSet') : s.madeForKids ? t('yes') : t('no')}</dd>
                <dt className="text-ink-soft">{t('fields.synthetic')}</dt>
                <dd>{s.alteredOrSyntheticContent === null ? t('notSet') : s.alteredOrSyntheticContent ? t('yes') : t('no')}</dd>
                <dt className="text-ink-soft">{t('fields.playlist')}</dt>
                <dd>{s.playlist ?? t('none')}</dd>
                <dt className="text-ink-soft">{t('fields.when')}</dt>
                <dd>{s.scheduledFor ? new Date(s.scheduledFor).toLocaleString() : t('now')}</dd>
              </dl>
              <div className="flex items-center gap-3">
                {result?.ok ? (
                  <p className="text-[13px] text-ink" role="status">
                    {result.sent === 'scheduled'
                      ? t('done.scheduled', { at: new Date(result.at ?? '').toLocaleString() })
                      : result.sent === 'pending_approval'
                        ? t('done.pendingReview')
                        : t('done.published')}
                  </p>
                ) : (
                  <>
                    <button
                      type="button"
                      className={flatButtonClass('primary')}
                      disabled={busy}
                      onClick={() => approve([row.postId])}
                    >
                      {s.scheduledFor ? t('approveSchedule') : t('approvePublish')}
                    </button>
                    {result && !result.ok && (
                      <span className="text-[13px] text-danger">{result.reason === 'not_allowed' ? t('notAllowed') : (result.error ?? t('approveFailed'))}</span>
                    )}
                  </>
                )}
              </div>
            </li>
          )
        })}
      </ul>
      <p className="mt-6 text-[12px] text-ink-soft">{t('footnote')}</p>
    </PageShell>
  )
}
