'use client'

import React from 'react'
import Image from 'next/image'
import { useLocale, useTranslations } from 'next-intl'
import { useSearchParams } from 'next/navigation'
import { Upload } from 'lucide-react'
import { useAuth } from '@/components/auth/auth-context'
import { Anty } from '@/components/brand/anty'
import { PageShell } from '@/components/ui/app-page'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { flatButtonClass } from '@/components/ui/flat-button'
import { useWorkspace } from '@/contexts/workspace-context'
import { useLibraryUpload } from '@/hooks/use-library-upload'
import { Link } from '@/i18n/routing'
import { reportClientFailure } from '@/lib/client-failure'
import { getPlatformDisplayName } from '@/lib/platform-utils'
import { resolveLocalZone } from '@/lib/timezones'
import { cn } from '@/lib/utils'
import type { ReviewChannel, ReviewList, ReviewVideo, UploadLists } from '@/lib/youtube-uploads/list'
import type { VideoCounts } from '@/lib/youtube-uploads/stats'
import type { UploadView } from '@/lib/youtube-uploads/view'
import { formatZonedTime } from '@/lib/youtube-uploads/zoned-time'
import { ChannelCard } from './channel-card'
import { ReviewForm } from './review-form'
import { answersOf, draftOf, draftOfUpload, hasPassed, mergeNewText, nextAfter, onlyTimeChanged, pickChannel, type Draft, type PageData } from './review-state'
import { AttentionTab, HiddenList, PublishedTab, ScheduledTab } from './upload-rows'
import { VideoThumb } from './video-thumb'
import { announceReadyCount, youtubeApi, type Answer, type Refusal } from './youtube-api'

type Tab = 'ready' | 'scheduled' | 'published' | 'attention'
const TABS: Tab[] = ['ready', 'scheduled', 'published', 'attention']
const PAGE = 25
/** While something is going up, or about to. */
const POLL_MS = 4000
const UNDO_MS = 8000

/** What the reviewer changed on one video, over the version they saw. */
interface Touched {
  draft: Draft
  base: ReviewVideo
  newText: boolean
}

interface Editing {
  upload: UploadView
  before: Draft
  draft: Draft
  previewUrl: string | null
  from: Tab
}

/** "Ready for YouTube": the owner checks each video and approves it, one at a time. */
export function YouTubeReviewPage({ workspaceId }: { workspaceId: string }) {
  const t = useTranslations('youtubeReview')
  const locale = useLocale()
  const { user } = useAuth()
  const { currentWorkspace } = useWorkspace()
  const params = useSearchParams()
  const linked = params.get('video')
  const linkedTab = TABS.find((key) => key === params.get('tab'))
  /** The link at the end of a reminder email. */
  const turnOff = params.get('reminders') === 'off'
  const timeZone = currentWorkspace?.settings?.defaultPostingSchedule?.timezone || resolveLocalZone()

  const [data, setData] = React.useState<PageData | null>(null)
  const [loadFailed, setLoadFailed] = React.useState<'failed' | 'forbidden' | null>(null)
  const [tab, setTab] = React.useState<Tab>(linkedTab ?? 'ready')
  const [limit, setLimit] = React.useState(PAGE)
  const [publishedLimit, setPublishedLimit] = React.useState(PAGE)
  const [selectedId, setSelectedId] = React.useState<string | null>(linked)
  const [phoneOpen, setPhoneOpen] = React.useState(Boolean(linked))
  const [touched, setTouched] = React.useState<Record<string, Touched>>({})
  const [channelId, setChannelId] = React.useState<string | null>(null)
  const [chosenDefaults, setChosenDefaults] = React.useState<Record<string, ReviewChannel['defaults']>>({})
  const [editing, setEditing] = React.useState<Editing | null>(null)
  const [hidden, setHidden] = React.useState<ReviewVideo[] | null>(null)
  const [busy, setBusy] = React.useState(false)
  const busyRef = React.useRef(false)
  const [error, setError] = React.useState<string | null>(null)
  const [toast, setToast] = React.useState<{ text: string; undo?: () => void } | null>(null)
  const [approvedNow, setApprovedNow] = React.useState<string[]>([])
  const [counts, setCounts] = React.useState<Record<string, VideoCounts>>({})
  const fileInput = React.useRef<HTMLInputElement>(null)

  const apply = React.useCallback(
    (fresh: PageData) => {
      setData(fresh)
      announceReadyCount(workspaceId, fresh.total)
      setTouched((current) => {
        const next = { ...current }
        for (const video of fresh.videos) {
          const known = next[video.fileId]
          if (known && known.base.version !== video.version) {
            next[video.fileId] = { draft: mergeNewText(known.draft, known.base, video), base: video, newText: true }
          }
        }
        return next
      })
    },
    [workspaceId],
  )

  const load = React.useCallback(async (): Promise<PageData | null> => {
    if (!user) return null
    try {
      const query = new URLSearchParams({ limit: String(limit), published: String(publishedLimit), ...(linked ? { video: linked } : {}) })
      const answer = await youtubeApi<PageData>(user, workspaceId, `?${query}`)
      if (!answer.ok) {
        setLoadFailed(answer.code === 'forbidden' ? 'forbidden' : 'failed')
        return null
      }
      setLoadFailed(null)
      apply(answer)
      return answer
    } catch (err) {
      reportClientFailure(err, 'youtube_page.load')
      setLoadFailed('failed')
      return null
    }
  }, [user, workspaceId, limit, publishedLimit, linked, apply])

  React.useEffect(() => {
    void load()
    const onFocus = () => void load()
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [load])

  // One going up, or due within the minute: its place and progress are asked again.
  const moving = Boolean(data?.scheduled.some((u) => u.status === 'uploading' || Date.parse(u.scheduledFor) < Date.now() + 60_000))
  React.useEffect(() => {
    if (!moving || !user) return
    const timer = window.setInterval(() => {
      if (document.hidden) return
      youtubeApi<UploadLists & { channels: ReviewChannel[] }>(user, workspaceId, `?part=uploads&published=${publishedLimit}`)
        .then((answer) => {
          if (answer.ok) setData((current) => (current ? { ...current, ...answer } : current))
        })
        // error-reporting: log-only — one missed look at the progress; the next one is seconds away.
        .catch(() => undefined)
    }, POLL_MS)
    return () => window.clearInterval(timer)
  }, [moving, user, workspaceId, publishedLimit])

  React.useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(null), UNDO_MS)
    return () => window.clearTimeout(timer)
  }, [toast])

  const setReminders = React.useCallback(
    async (on: boolean) => {
      if (!user) return
      try {
        const answer = await youtubeApi<{ on: boolean }>(user, workspaceId, '/reminders', { method: 'PUT', body: { on } })
        if (!answer.ok) {
          setToast({ text: t(answer.code === 'not_allowed' ? 'reminders.ownerOnly' : 'refused.other') })
          return
        }
        setData((current) => (current ? { ...current, reminders: { on } } : current))
        setToast(on ? { text: t('reminders.on') } : { text: t('reminders.off'), undo: () => void setReminders(true) })
      } catch (err) {
        reportClientFailure(err, 'youtube_page.reminders')
        setToast({ text: t('refused.other') })
      }
    },
    [user, workspaceId, t],
  )

  const loaded = data !== null
  const turnedOff = React.useRef(false)
  React.useEffect(() => {
    if (!turnOff || !loaded || turnedOff.current) return
    turnedOff.current = true
    // Off the address first, so a reload does not turn them off again.
    const url = new URL(window.location.href)
    url.searchParams.delete('reminders')
    window.history.replaceState(null, '', url)
    void setReminders(false)
  }, [turnOff, loaded, setReminders])

  const publishedIds = data?.published.map((u) => u.id).join(',') ?? ''
  React.useEffect(() => {
    if (tab !== 'published' || !publishedIds || !user) return
    let live = true
    youtubeApi<{ counts: Record<string, VideoCounts> }>(user, workspaceId, `/stats?uploads=${publishedIds}`)
      .then((answer) => {
        if (live && answer.ok) setCounts(answer.counts)
      })
      .catch((err: unknown) => reportClientFailure(err, 'youtube_page.stats'))
    return () => {
      live = false
    }
  }, [tab, publishedIds, user, workspaceId])

  const { uploading, uploadPercent, uploadFiles } = useLibraryUpload(workspaceId, {
    videoOnly: true,
    onChanged: async (urls) => {
      const fresh = await load()
      const added = fresh?.videos.find((v) => urls.includes(v.url))
      if (!added) return
      setTab('ready')
      setEditing(null)
      setSelectedId(added.fileId)
      setPhoneOpen(true)
    },
  })

  const channels = React.useMemo(
    () => (data?.channels ?? []).map((c) => ({ ...c, defaults: { ...c.defaults, ...data?.lastSettings[c.id], ...chosenDefaults[c.id] } })),
    [data, chosenDefaults],
  )
  const channel = pickChannel(channels, channelId, data?.lastChannelId)
  const videos = data?.videos ?? []
  const selected = videos.find((v) => v.fileId === selectedId) ?? videos[0] ?? null

  if (loadFailed && !data) {
    return (
      <PageShell>
        <p role="alert" className="font-sans text-[14px] text-ink">
          {t(loadFailed === 'forbidden' ? 'forbidden' : 'loadFailed')}
        </p>
        {loadFailed === 'failed' && (
          <button type="button" className={flatButtonClass('neutral', 'sm', 'self-start')} onClick={() => void load()}>
            {t('tryAgain')}
          </button>
        )}
      </PageShell>
    )
  }
  if (!data) return <BrandedLoading />

  const draftFor = (video: ReviewVideo): Draft =>
    touched[video.fileId]?.draft ?? draftOf(video, pickChannel(channels, video.accountId, channelId, data.lastChannelId))

  const originOf = (video: Pick<ReviewVideo, 'alsoOn'>) =>
    video.alsoOn.length ? t('alsoOn', { networks: video.alsoOn.map(getPlatformDisplayName).join(', ') }) : t('fromLibrary')

  const open = (fileId: string) => {
    setSelectedId(fileId)
    setPhoneOpen(true)
    setError(null)
  }

  const refusalText = (refusal: Refusal): string => {
    if (refusal.code === 'already_approved') {
      const name = refusal.upload?.approvedBy?.split(' ')[0]
      return name ? t('refused.already_approved_by', { name }) : t('refused.already_approved')
    }
    return t.has(`refused.${refusal.code}`) ? t(`refused.${refusal.code}`) : t('refused.other')
  }

  /** One change at a time: a second tap while the first is on its way does nothing. */
  const run = async <T = object,>(call: () => Promise<Answer<T>>, scope: string): Promise<Answer<T> | null> => {
    if (busyRef.current) return null
    busyRef.current = true
    setBusy(true)
    setError(null)
    try {
      return await call()
    } catch (err) {
      reportClientFailure(err, scope)
      setError(t('refused.other'))
      setToast({ text: t('refused.other') })
      return null
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  const leaveList = (fileId: string) => {
    const next = nextAfter(videos, fileId)
    setSelectedId(next)
    if (!next) setPhoneOpen(false)
    setData((current) => {
      if (!current) return current
      const total = Math.max(0, current.total - 1)
      announceReadyCount(workspaceId, total)
      return { ...current, videos: current.videos.filter((v) => v.fileId !== fileId), total }
    })
  }

  const undoApproval = async (upload: UploadView) => {
    setToast(null)
    const answer = await run(() => youtubeApi(user!, workspaceId, `/uploads/${upload.id}`, { method: 'DELETE' }), 'youtube_page.undo')
    if (answer && !answer.ok) setToast({ text: refusalText(answer) })
    if (answer?.ok) {
      setApprovedNow((ids) => ids.filter((id) => id !== upload.id))
      setTab('ready')
      setSelectedId(upload.fileId)
    }
    await load()
  }

  const approve = async (video: ReviewVideo, draft: Draft) => {
    const answer = await run<{ upload: UploadView }>(
      () => youtubeApi(user!, workspaceId, '/uploads', { method: 'POST', body: { fileId: video.fileId, version: video.version, ...answersOf(draft) } }),
      'youtube_page.approve',
    )
    if (!answer) return
    if (!answer.ok) {
      if (answer.code === 'changed' && answer.video) {
        // The server's row carries no starting settings: those stay as they were.
        const fresh = { ...video, ...answer.video, settings: video.settings, accountId: video.accountId }
        setTouched((current) => ({ ...current, [video.fileId]: { draft: mergeNewText(draft, video, fresh), base: fresh, newText: true } }))
        setData((current) => (current ? { ...current, videos: current.videos.map((v) => (v.fileId === video.fileId ? fresh : v)) } : current))
        return
      }
      if (['already_approved', 'already_on_youtube', 'gone'].includes(answer.code)) {
        setToast({ text: refusalText(answer) })
        leaveList(video.fileId)
        await load()
        return
      }
      setError(refusalText(answer))
      return
    }
    const { upload } = answer
    setApprovedNow((ids) => [...ids, upload.id])
    // Kept for Undo, with everything the owner typed.
    setTouched((current) => ({ ...current, [video.fileId]: { draft, base: video, newText: false } }))
    leaveList(video.fileId)
    setToast(
      draft.when === 'now'
        ? { text: t('toast.now') }
        : { text: t('toast.scheduled', { when: formatZonedTime(upload.scheduledFor, timeZone, locale) }), undo: () => void undoApproval(upload) },
    )
    await load()
  }

  const mark = async (fileId: string, value: 'not_for_youtube' | 'already_on_youtube' | null) => {
    const answer = await run<object>(() => youtubeApi(user!, workspaceId, `/videos/${fileId}`, { method: 'PUT', body: { mark: value } }), 'youtube_page.mark')
    if (answer && !answer.ok) setToast({ text: refusalText(answer) })
    return answer?.ok === true
  }

  const notForYouTube = async (video: ReviewVideo) => {
    if (!(await mark(video.fileId, 'not_for_youtube'))) return
    leaveList(video.fileId)
    setToast({
      text: t('toast.hidden'),
      undo: async () => {
        setToast(null)
        if (await mark(video.fileId, null)) setSelectedId(video.fileId)
        await load()
      },
    })
    await load()
  }

  const showHidden = async () => {
    const answer = await run<ReviewList>(() => youtubeApi(user!, workspaceId, '?part=videos&hidden=1&limit=500'), 'youtube_page.hidden')
    if (answer?.ok) setHidden(answer.videos)
  }

  const edit = async (upload: UploadView, from: Tab) => {
    const draft = draftOfUpload(upload)
    setError(null)
    setToast(null)
    setEditing({ upload, before: draft, draft, previewUrl: null, from })
    try {
      const answer = await youtubeApi<{ previewUrl: string | null }>(user!, workspaceId, `/uploads/${upload.id}`)
      if (answer.ok && answer.previewUrl) {
        setEditing((current) => (current?.upload.id === upload.id ? { ...current, previewUrl: answer.previewUrl } : current))
      }
    } catch (err) {
      reportClientFailure(err, 'youtube_page.preview')
    }
  }

  const change = async (upload: UploadView, body: Record<string, unknown>, scope: string) => {
    const answer = await run<{ upload: UploadView }>(() => youtubeApi(user!, workspaceId, `/uploads/${upload.id}`, { method: 'PATCH', body }), scope)
    if (!answer) return
    if (!answer.ok) {
      if (editing) setError(refusalText(answer))
      else setToast({ text: refusalText(answer) })
      if (['gone', 'too_late'].includes(answer.code)) await load()
      return
    }
    setEditing(null)
    setTab('scheduled')
    setToast({ text: body.at === null ? t('toast.now') : t('toast.scheduled', { when: formatZonedTime(answer.upload.scheduledFor, timeZone, locale) }) })
    await load()
  }

  const cancelEdited = async (upload: UploadView) => {
    const answer = await run(() => youtubeApi(user!, workspaceId, `/uploads/${upload.id}`, { method: 'DELETE' }), 'youtube_page.cancel')
    if (!answer) return
    if (answer.ok) setEditing(null)
    setToast({ text: answer.ok ? t('toast.canceled') : refusalText(answer) })
    await load()
  }

  const pickFile = () => fileInput.current?.click()
  const uploadLabel = uploading ? t('uploadingPercent', { percent: uploadPercent ?? 0 }) : t('uploadVideo')
  const uploadButton = (extra?: string) => (
    <button type="button" disabled={uploading} onClick={pickFile} className={flatButtonClass('neutral', 'sm', cn('h-[38px] gap-2 px-3.5 text-[13.5px] font-semibold', extra))}>
      <Upload className="h-3.5 w-3.5" strokeWidth={2} />
      {uploadLabel}
    </button>
  )

  const tabCounts: Record<Tab, number> = {
    ready: data.total,
    scheduled: data.scheduled.length,
    published: data.publishedTotal,
    attention: data.attention.length,
  }
  const goTo = (next: Tab) => {
    setTab(next)
    setEditing(null)
    setHidden(null)
    setPhoneOpen(false)
    setError(null)
  }

  const current = selected && draftFor(selected)
  const suggestionOf = (video: ReviewVideo, draft: Draft): string | null => {
    if (!video.suggestedAt) return null
    if (hasPassed(video.suggestedAt)) return t('when.passed', { when: formatZonedTime(video.suggestedAt, timeZone, locale) })
    if (draft.when !== 'time' || draft.at !== video.suggestedAt) return null
    return t(video.suggestedFrom === 'post' ? 'when.fromPost' : 'when.suggested')
  }

  const doneNow = [...data.scheduled, ...data.published].filter((u) => approvedNow.includes(u.id))
  const doneScheduled = doneNow.filter((u) => u.status !== 'published')
  const doneUp = doneNow.length - doneScheduled.length

  return (
    <PageShell bleed className="relative">
      <input
        ref={fileInput}
        type="file"
        accept="video/*"
        multiple
        className="hidden"
        aria-label={t('uploadVideo')}
        onChange={(event) => {
          const files = Array.from(event.target.files ?? [])
          event.target.value = ''
          void uploadFiles(files)
        }}
      />
      <header className="shrink-0 border-b border-rule px-5 pt-4 md:px-7 md:pt-6">
        <div className="flex flex-col gap-3.5 md:flex-row md:items-start md:justify-between md:gap-6">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5">
              <Image src="/youtube-logo.svg" alt="" width={24} height={17} className="hidden h-[17px] w-6 object-contain md:block" unoptimized />
              <h1 className="flex-1 font-sans text-[20px] font-bold leading-tight tracking-[-0.01em] text-ink md:font-ibm-plex md:text-[24px] md:font-light md:tracking-[-0.4px]">
                {t('title')}
              </h1>
              <button type="button" onClick={pickFile} disabled={uploading} aria-label={uploadLabel} className={flatButtonClass('neutral', 'sm', 'h-9 w-9 px-0 md:hidden')}>
                <Upload className="h-4 w-4" strokeWidth={2} />
              </button>
            </div>
            <p className="mt-1.5 hidden font-sans text-[13.5px] text-ink-soft md:block">{t('lede')}</p>
          </div>
          <div className="flex shrink-0 items-center gap-2.5">
            <ChannelCard
              workspaceId={workspaceId}
              channels={channels}
              channel={channel}
              onChannel={setChannelId}
              reminders={data.reminders ?? null}
              onReminders={(on) => void setReminders(on)}
              onDefaults={(defaults) => channel && setChosenDefaults((all) => ({ ...all, [channel.id]: defaults }))}
            />
            {uploadButton('hidden md:inline-flex')}
          </div>
        </div>
        <div role="tablist" aria-label={t('title')} className="scrollbar-hide -mx-5 mt-3 flex gap-5 overflow-x-auto px-5 md:mx-0 md:mt-4 md:gap-[22px] md:px-0">
          {TABS.map((key) => (
            <button
              key={key}
              type="button"
              role="tab"
              id={`youtube-tab-${key}`}
              aria-selected={tab === key}
              aria-controls="youtube-panel"
              onClick={() => goTo(key)}
              className={cn(
                '-mb-px flex shrink-0 items-baseline gap-1.5 border-b-2 pb-2.5 font-sans text-[14px] focus:outline-none focus-visible:text-flame',
                tab === key ? 'border-ink font-semibold text-ink' : 'border-transparent text-ink-soft hover:text-ink',
              )}
            >
              {t(`tabs.${key}`)}
              {tabCounts[key] > 0 && (
                <span className={cn('font-mono text-[11px] font-normal tabular-nums', key === 'attention' ? 'text-danger' : 'text-ink-muted')}>{tabCounts[key]}</span>
              )}
            </button>
          ))}
        </div>
      </header>

      <div role="tabpanel" id="youtube-panel" aria-labelledby={`youtube-tab-${tab}`} className="flex min-h-0 flex-1">
        {editing ? (
          <div className="flex min-h-0 flex-1 max-md:fixed max-md:inset-0 max-md:z-50">
            <ReviewForm
              key={editing.upload.id}
              workspaceId={workspaceId}
              subject={{
                key: `${editing.upload.id}:${editing.previewUrl ?? ''}`,
                url: editing.previewUrl ?? editing.upload.videoUrl,
                fileName: editing.upload.fileName,
                durationSeconds: editing.upload.durationSeconds,
                origin: t('approvedCopy'),
              }}
              draft={editing.draft}
              onDraft={(part) => setEditing((e) => (e ? { ...e, draft: { ...e.draft, ...part } } : e))}
              channels={channels}
              timeZone={timeZone}
              suggestion={
                hasPassed(editing.upload.scheduledFor) ? t('when.approvedPassed', { when: formatZonedTime(editing.upload.scheduledFor, timeZone, locale) }) : null
              }
              notice={null}
              error={error}
              busy={busy}
              submitLabel={
                editing.draft.when === 'now' ? t('approveNow') : onlyTimeChanged(editing.before, editing.draft) ? t('saveTime') : t('approveAgain')
              }
              unchanged={JSON.stringify(editing.before) === JSON.stringify(editing.draft)}
              onSubmit={() =>
                void change(
                  editing.upload,
                  onlyTimeChanged(editing.before, editing.draft)
                    ? { at: editing.draft.when === 'now' ? null : editing.draft.at }
                    : { ...answersOf(editing.draft), keepCover: editing.draft.keepCover },
                  'youtube_page.edit',
                )
              }
              secondary={{ label: t('cancelUpload'), onClick: () => void cancelEdited(editing.upload) }}
              back={{ label: t(`tabs.${editing.from}`), onClick: () => setEditing(null), phoneOnly: false }}
              position={null}
            />
          </div>
        ) : tab === 'ready' && !hidden && selected && current ? (
          <>
            <ReadyList
              videos={videos}
              total={data.total}
              hidden={data.hidden}
              selectedId={selected.fileId}
              timeZone={timeZone}
              originOf={originOf}
              onOpen={open}
              onMore={() => setLimit((n) => (n <= videos.length ? n + PAGE : n))}
              onHidden={() => void showHidden()}
            />
            <div className={cn('min-h-0 min-w-0 flex-1', phoneOpen ? 'flex max-md:fixed max-md:inset-0 max-md:z-50' : 'hidden md:flex')}>
              <ReviewForm
                key={selected.fileId}
                workspaceId={workspaceId}
                subject={{ key: selected.fileId, url: selected.url, fileName: selected.fileName, durationSeconds: selected.durationSeconds, origin: originOf(selected) }}
                draft={current}
                onDraft={(part) =>
                  setTouched((all) => ({
                    ...all,
                    [selected.fileId]: { base: selected, newText: all[selected.fileId]?.newText ?? false, draft: { ...draftFor(selected), ...all[selected.fileId]?.draft, ...part } },
                  }))
                }
                channels={channels}
                timeZone={timeZone}
                suggestion={suggestionOf(selected, current)}
                notice={touched[selected.fileId]?.newText ? t('textChanged') : null}
                error={error}
                busy={busy}
                submitLabel={current.when === 'now' ? t('approveNow') : t('approveSchedule')}
                onSubmit={() => void approve(selected, current)}
                secondary={{ label: t('notForYouTube'), onClick: () => void notForYouTube(selected) }}
                back={{ label: t('allVideos'), onClick: () => setPhoneOpen(false), phoneOnly: true }}
                position={t('position', { index: videos.indexOf(selected) + 1, total: data.total })}
              />
            </div>
          </>
        ) : (
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 md:px-7 md:py-[22px]">
            {tab === 'ready' && hidden && (
              <HiddenList
                videos={hidden}
                busy={busy}
                onBack={() => setHidden(null)}
                onRestore={async (video) => {
                  if (!(await mark(video.fileId, null))) return
                  const left = hidden.filter((v) => v.fileId !== video.fileId)
                  setHidden(left.length ? left : null)
                  await load()
                }}
              />
            )}
            {tab === 'ready' && !hidden && (
              <div className="flex min-h-full flex-col items-center justify-center gap-6 py-8 text-center">
                <Anty pose={doneNow.length ? 'cheer' : 'carrying'} height={doneNow.length ? 230 : 180} />
                <div className="flex max-w-[460px] flex-col gap-3">
                  <h2 className="font-ibm-plex text-[26px] font-light leading-tight tracking-[-0.4px] text-ink">
                    {doneNow.length ? t('finished.title', { count: doneNow.length }) : t('empty.title')}
                  </h2>
                  <p className="font-sans text-[14px] leading-[1.5] text-ink-soft">
                    {doneNow.length
                      ? [
                          doneScheduled.length
                            ? t('finished.scheduled', { count: doneScheduled.length, when: formatZonedTime(doneScheduled[0].scheduledFor, timeZone, locale) })
                            : null,
                          doneUp ? t('finished.up', { count: doneUp }) : null,
                        ]
                          .filter(Boolean)
                          .join(' ')
                      : t('empty.body')}
                  </p>
                </div>
                <div className="flex w-full max-w-[460px] flex-col items-stretch justify-center gap-2.5 md:w-auto md:flex-row md:items-center">
                  {doneNow.length ? (
                    <>
                      <button type="button" onClick={() => goTo('scheduled')} className={flatButtonClass('primary', 'sm', 'h-[38px] px-4 text-[13.5px] font-semibold')}>
                        {t('finished.see')}
                      </button>
                      {uploadButton()}
                    </>
                  ) : (
                    <>
                      <button type="button" disabled={uploading} onClick={pickFile} className={flatButtonClass('primary', 'sm', 'h-[38px] gap-2 px-4 text-[13.5px] font-semibold')}>
                        <Upload className="h-3.5 w-3.5" strokeWidth={2} />
                        {uploadLabel}
                      </button>
                      <Link href={`/workspace/${workspaceId}/media` as never} className={flatButtonClass('neutral', 'sm', 'h-[38px] px-3.5 text-[13.5px] font-semibold')}>
                        {t('empty.library')}
                      </Link>
                    </>
                  )}
                </div>
                {data.hidden > 0 && (
                  <button type="button" onClick={() => void showHidden()} className="font-sans text-[13px] text-ink-muted underline-offset-2 hover:underline">
                    {t('hidden.link', { count: data.hidden })}
                  </button>
                )}
              </div>
            )}
            {tab === 'scheduled' && (
              <ScheduledTab uploads={data.scheduled} waiting={data.total} timeZone={timeZone} channels={channels} onContinue={() => goTo('ready')} onEdit={(u) => void edit(u, 'scheduled')} />
            )}
            {tab === 'published' && (
              <PublishedTab uploads={data.published} total={data.publishedTotal} counts={counts} timeZone={timeZone} onMore={() => setPublishedLimit((n) => n + PAGE)} />
            )}
            {tab === 'attention' && (
              <AttentionTab
                uploads={data.attention}
                workspaceId={workspaceId}
                timeZone={timeZone}
                channels={channels}
                busy={busy}
                onEdit={(u) => void edit(u, 'attention')}
                onRetry={(u) => void change(u, { at: null }, 'youtube_page.retry')}
                onAlreadyUp={async (u) => {
                  if (await mark(u.fileId, 'already_on_youtube')) await load()
                }}
              />
            )}
          </div>
        )}
      </div>

      {toast && (
        <div
          role="status"
          className="fixed bottom-[150px] left-1/2 z-[60] flex max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-4 rounded-[8px] bg-ink px-4 py-2.5 font-sans text-[13.5px] text-white shadow-lg md:absolute md:bottom-[96px] md:left-[62%]"
        >
          <span>{toast.text}</span>
          {toast.undo && (
            <button type="button" onClick={toast.undo} className="font-semibold text-[#FF9A5C] hover:underline">
              {t('undo')}
            </button>
          )}
        </div>
      )}
    </PageShell>
  )
}

function ReadyList({
  videos,
  total,
  hidden,
  selectedId,
  timeZone,
  originOf,
  onOpen,
  onMore,
  onHidden,
}: {
  videos: ReviewVideo[]
  total: number
  hidden: number
  selectedId: string
  timeZone: string
  originOf: (video: ReviewVideo) => string
  onOpen: (fileId: string) => void
  onMore: () => void
  onHidden: () => void
}) {
  const t = useTranslations('youtubeReview')
  const locale = useLocale()
  const end = React.useRef<HTMLDivElement>(null)
  const more = React.useRef(onMore)
  React.useEffect(() => {
    more.current = onMore
  })
  React.useEffect(() => {
    const element = end.current
    if (!element || videos.length >= total) return
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) more.current()
    }, { rootMargin: '300px 0px' })
    observer.observe(element)
    return () => observer.disconnect()
  }, [videos.length, total])

  return (
    <div className="min-h-0 w-full shrink-0 overflow-y-auto border-rule md:w-[300px] md:border-r xl:w-[371px]">
      <ul>
        {videos.map((video) => {
          const active = video.fileId === selectedId
          const passed = hasPassed(video.suggestedAt)
          return (
            <li key={video.fileId} className="border-b border-rule">
              <button
                type="button"
                aria-current={active || undefined}
                onClick={() => onOpen(video.fileId)}
                className={cn(
                  'flex w-full items-center gap-3 px-5 py-3 text-left transition-colors focus:outline-none focus-visible:bg-band md:border-l-2 md:pl-3.5 md:pr-4',
                  active ? 'md:border-flame md:bg-flame-tint' : 'md:border-transparent hover:bg-band',
                )}
              >
                <VideoThumb url={video.url} name={video.fileName} seconds={video.durationSeconds} />
                <span className="flex min-w-0 flex-1 flex-col gap-[3px]">
                  <span className="line-clamp-2 font-sans text-[13.5px] font-medium leading-[1.35] text-ink">{video.title || video.fileName}</span>
                  <span className={cn('font-sans text-[12.5px]', passed ? 'text-[#9A3F00]' : 'text-ink-soft')}>
                    {passed ? t('row.passed') : video.suggestedAt ? formatZonedTime(video.suggestedAt, timeZone, locale) : t('row.noTime')}
                  </span>
                  <span className="truncate font-sans text-[12.5px] text-ink-muted">{originOf(video)}</span>
                </span>
              </button>
            </li>
          )
        })}
      </ul>
      <div ref={end} className="h-px" />
      {hidden > 0 && videos.length >= total && (
        <button type="button" onClick={onHidden} className="px-5 py-4 font-sans text-[12.5px] text-ink-muted underline-offset-2 hover:underline md:px-4">
          {t('hidden.link', { count: hidden })}
        </button>
      )}
    </div>
  )
}
