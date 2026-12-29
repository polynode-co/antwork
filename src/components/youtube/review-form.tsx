'use client'

import React from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { ArrowLeft, ChevronDown, Play } from 'lucide-react'
import { CoverImageField } from '@/components/workspace/compose/cover-image-field'
import { YouTubeTagsField } from '@/components/workspace/compose/youtube-tags-field'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { flatButtonClass } from '@/components/ui/flat-button'
import { mediaDisplayUrl, seekToPosterFrame } from '@/lib/media/media-display'
import { YOUTUBE_CATEGORIES } from '@/lib/platforms/youtube/categories'
import { cn } from '@/lib/utils'
import { DESCRIPTION_MAX, descriptionBytes, TITLE_MAX } from '@/lib/youtube-uploads/answers'
import type { ReviewChannel } from '@/lib/youtube-uploads/list'
import { formatZonedTime, zoneCity } from '@/lib/youtube-uploads/zoned-time'
import { blockerOf, type Draft } from './review-state'
import { TermsLine } from './terms-line'
import { Segmented } from './segmented'
import { DurationMark } from './video-thumb'
import { ZonedTimeField } from './zoned-time-field'

const SHORT_MAX_SECONDS = 180

/** The video itself. Playing it is part of the check, so it is one press away. */
function Preview({ url, seconds, onShape }: { url: string; seconds: number | null; onShape: (shape: { ratio: number; seconds: number }) => void }) {
  const t = useTranslations('youtubeReview')
  const ref = React.useRef<HTMLVideoElement>(null)
  const [playing, setPlaying] = React.useState(false)
  const [ratio, setRatio] = React.useState(9 / 16)
  const [missing, setMissing] = React.useState(false)
  return (
    <div className="relative w-full overflow-hidden rounded-[8px] bg-ink" style={{ aspectRatio: ratio }}>
      {!missing && (
        <video
          ref={ref}
          src={mediaDisplayUrl(url)}
          preload="metadata"
          playsInline
          controls={playing}
          className="absolute inset-0 h-full w-full object-contain"
          onLoadedMetadata={(event) => {
            const video = event.currentTarget
            if (video.videoWidth && video.videoHeight) {
              setRatio(video.videoWidth / video.videoHeight)
              onShape({ ratio: video.videoWidth / video.videoHeight, seconds: video.duration })
            }
            seekToPosterFrame(event)
          }}
          onError={() => setMissing(true)}
        />
      )}
      {missing && <p className="absolute inset-0 flex items-center justify-center p-4 text-center font-sans text-[12.5px] text-white">{t('noPreview')}</p>}
      {!playing && !missing && (
        <button
          type="button"
          aria-label={t('play')}
          className="absolute inset-0 flex items-center justify-center focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-flame"
          onClick={() => {
            const video = ref.current
            if (!video) return
            video.currentTime = 0
            setPlaying(true)
            // error-reporting: log-only — the browser would not start it by itself; its own controls are showing.
            void video.play().catch(() => undefined)
          }}
        >
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-ink/75">
            <Play className="h-5 w-5 text-white" strokeWidth={1.75} />
          </span>
        </button>
      )}
      {!playing && <DurationMark seconds={seconds} className="bottom-2 right-2" />}
    </div>
  )
}

export interface ReviewSubject {
  /** Changes with the video, so the preview and the open settings start over. */
  key: string
  url: string
  fileName: string
  durationSeconds: number | null
  /** "Also on Instagram, TikTok", "From your media library". */
  origin: string
}

export function ReviewForm({
  workspaceId,
  subject,
  draft,
  onDraft,
  channels,
  timeZone,
  suggestion,
  notice,
  error,
  busy,
  submitLabel,
  unchanged = false,
  onSubmit,
  secondary,
  back,
  position,
}: {
  workspaceId: string
  subject: ReviewSubject
  draft: Draft
  onDraft: (change: Partial<Draft>) => void
  channels: ReviewChannel[]
  timeZone: string
  /** Under the time: where the suggestion came from, or that it passed. */
  suggestion: string | null
  /** Something changed and needs another look. */
  notice: string | null
  error: string | null
  busy: boolean
  submitLabel: string
  /** An edit with nothing to save yet. */
  unchanged?: boolean
  onSubmit: () => void
  secondary: { label: string; onClick: () => void }
  /** Set on a phone, and on an edit: the review covers the list. */
  back: { label: string; onClick: () => void; phoneOnly: boolean }
  position: string | null
}) {
  const t = useTranslations('youtubeReview')
  const tc = useTranslations('compose.actions')
  const locale = useLocale()
  const id = React.useId()
  const [shape, setShape] = React.useState<{ ratio: number; seconds: number } | null>(null)
  const [more, setMore] = React.useState(false)
  const channel = channels.find((c) => c.id === draft.accountId) ?? null
  const blocker = blockerOf(draft, channel)
  const connected = channels.filter((c) => c.connected)
  const titleLength = Array.from(draft.title.trim()).length
  const bytes = descriptionBytes(draft.description.trim())
  const category = YOUTUBE_CATEGORIES.find((c) => c.id === draft.categoryId)
  const time = draft.at ? formatZonedTime(draft.at, timeZone, locale) : ''

  const kind = shape ? (shape.ratio < 0.99 ? 'vertical' : shape.ratio > 1.01 ? 'horizontal' : 'square') : null
  const shapeText = kind ? t(shape!.seconds <= SHORT_MAX_SECONDS && kind !== 'horizontal' ? `shape.${kind}Short` : `shape.${kind}`) : ' '

  const yesNo = [
    { value: 'yes' as const, label: t('yes') },
    { value: 'no' as const, label: t('no') },
  ]
  const asAnswer = (value: boolean | null) => (value === null ? null : value ? ('yes' as const) : ('no' as const))
  const summary = channel
    ? t('bar.to', {
        channel: channel.name,
        visibility: t(`visibilityInline.${draft.privacyStatus}`),
        when: draft.when === 'now' ? t('bar.now') : time || t('bar.noTime'),
      })
    : null
  const label = 'font-sans text-[13.5px] font-semibold text-ink'
  const counter = 'font-mono text-[11px] tabular-nums'
  const help = 'font-sans text-[13px] leading-[1.45] text-ink-muted'
  const box = 'w-full rounded-[6px] border bg-white px-3 font-sans text-[14px] text-ink outline-none focus:border-ink'

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col bg-paper">
      <div className={cn('flex h-[52px] shrink-0 items-center justify-between border-b border-rule px-5 md:px-7', back.phoneOnly && 'md:hidden')}>
        <button type="button" onClick={back.onClick} className="flex items-center gap-2 font-sans text-[15px] font-semibold text-ink">
          <ArrowLeft className="h-4 w-4" strokeWidth={2} />
          {back.label}
        </button>
        {position && <span className="font-mono text-[12.5px] text-ink-soft tabular-nums">{position}</span>}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="flex flex-col gap-5 px-5 py-5 md:px-7 md:py-6 xl:flex-row xl:gap-[26px]">
          <div className="flex shrink-0 items-center gap-4 xl:w-[236px] xl:flex-col xl:items-stretch xl:gap-3">
            <div className="w-[112px] shrink-0 md:w-[140px] xl:w-full">
              <Preview key={subject.key} url={subject.url} seconds={subject.durationSeconds} onShape={setShape} />
            </div>
            <div className="flex min-w-0 flex-col gap-1.5 xl:gap-2.5">
              <p className="font-sans text-[13px] font-medium text-ink xl:font-normal xl:text-ink-soft">{shapeText}</p>
              <p className="font-sans text-[13px] text-ink-soft xl:text-ink-muted">{subject.origin}</p>
              <p className="break-all font-mono text-[11px] text-ink-muted">{subject.fileName}</p>
            </div>
          </div>

          <div className="flex min-w-0 flex-1 flex-col gap-5">
            {notice && (
              <p role="status" className="rounded-[6px] bg-flame-tint px-3 py-2.5 font-sans text-[13px] leading-[1.45] text-ink">
                {notice}
              </p>
            )}
            {connected.length > 1 && (
              <div className="flex flex-col gap-2">
                <span className={label}>{t('fields.channel')}</span>
                <Select value={draft.accountId ?? undefined} onValueChange={(accountId) => onDraft({ accountId })} disabled={busy}>
                  <SelectTrigger aria-label={t('fields.channel')}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {connected.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            <div className="flex flex-col gap-2">
              <div className="flex items-baseline justify-between">
                <label htmlFor={`${id}-title`} className={label}>
                  {t('fields.title')}
                </label>
                <span className={cn(counter, titleLength > TITLE_MAX ? 'text-danger' : 'text-ink-muted')}>
                  {titleLength}/{TITLE_MAX}
                </span>
              </div>
              <input
                id={`${id}-title`}
                value={draft.title}
                disabled={busy}
                aria-invalid={blocker === 'title_missing' || blocker === 'title_long' || undefined}
                onChange={(event) => onDraft({ title: event.target.value })}
                className={cn(box, 'h-[42px]', titleLength === 0 || titleLength > TITLE_MAX ? 'border-flame' : 'border-rule-strong')}
              />
              {titleLength === 0 && <p className="font-sans text-[13px] text-[#9A3F00]">{t('help.titleMissing')}</p>}
              {titleLength > TITLE_MAX && <p className="font-sans text-[13px] text-[#9A3F00]">{t('help.titleLong', { over: titleLength - TITLE_MAX })}</p>}
            </div>

            <div className="flex flex-col gap-2">
              <div className="flex items-baseline justify-between">
                <label htmlFor={`${id}-description`} className={label}>
                  {t('fields.description')}
                </label>
                <span className={cn(counter, bytes > DESCRIPTION_MAX ? 'text-danger' : 'text-ink-muted')}>
                  {bytes}/{DESCRIPTION_MAX}
                </span>
              </div>
              <textarea
                id={`${id}-description`}
                value={draft.description}
                disabled={busy}
                rows={3}
                onChange={(event) => onDraft({ description: event.target.value })}
                className={cn(box, 'min-h-[84px] resize-y py-2.5 leading-[1.45]', bytes > DESCRIPTION_MAX ? 'border-flame' : 'border-rule-strong')}
              />
            </div>

            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2 lg:gap-4">
              <div className="flex flex-col gap-2">
                <span id={`${id}-privacy`} className={label}>
                  {t('fields.visibility')}
                </span>
                <Segmented
                  labelledBy={`${id}-privacy`}
                  options={(['public', 'unlisted', 'private'] as const).map((value) => ({ value, label: t(`visibility.${value}`) }))}
                  value={draft.privacyStatus}
                  disabled={busy}
                  onChange={(privacyStatus) => onDraft({ privacyStatus })}
                />
              </div>
              <div className="flex flex-col gap-2">
                <span id={`${id}-kids`} className={label}>
                  {t('fields.kids')}
                </span>
                <Segmented
                  labelledBy={`${id}-kids`}
                  options={yesNo}
                  value={asAnswer(draft.madeForKids)}
                  invalid={draft.madeForKids === null}
                  disabled={busy}
                  onChange={(value) => onDraft({ madeForKids: value === 'yes' })}
                />
                {draft.madeForKids === null && <p className="font-sans text-[13px] text-[#9A3F00]">{t('help.kidsMissing')}</p>}
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <span id={`${id}-synthetic`} className={label}>
                {t('fields.synthetic')}
              </span>
              <Segmented
                labelledBy={`${id}-synthetic`}
                options={yesNo}
                value={asAnswer(draft.synthetic)}
                invalid={draft.synthetic === null}
                disabled={busy}
                onChange={(value) => onDraft({ synthetic: value === 'yes' })}
              />
              <p className={draft.synthetic === null ? 'font-sans text-[13px] leading-[1.45] text-[#9A3F00]' : help}>
                {draft.synthetic === null ? t('help.syntheticMissing') : t('help.synthetic')}
              </p>
            </div>

            <div className="flex flex-col gap-2">
              <span id={`${id}-when`} className={label}>
                {t('fields.when')}
              </span>
              <div className="flex flex-col gap-2 lg:flex-row lg:gap-3">
                <Segmented
                  labelledBy={`${id}-when`}
                  className="lg:w-[210px] lg:shrink-0"
                  options={[
                    { value: 'time' as const, label: t('when.time') },
                    { value: 'now' as const, label: t('when.now') },
                  ]}
                  value={draft.when}
                  disabled={busy}
                  onChange={(when) => onDraft({ when })}
                />
                {draft.when === 'time' && (
                  <div className="min-w-0 flex-1">
                    <ZonedTimeField
                      value={draft.at}
                      onChange={(at) => onDraft({ at })}
                      timeZone={timeZone}
                      label={t('fields.when')}
                      placeholder={t('when.choose')}
                      min={new Date().toISOString()}
                      disabled={busy}
                      invalid={blocker === 'time_missing' || blocker === 'time_passed'}
                    />
                  </div>
                )}
              </div>
              <p className={help}>
                {[suggestion, draft.when === 'time' ? t('when.zone', { city: zoneCity(timeZone) }) : null].filter(Boolean).join(' ')}
              </p>
            </div>

            <div className="border-t border-rule">
              <button type="button" aria-expanded={more} onClick={() => setMore((open) => !open)} className="flex w-full items-center gap-2.5 py-3 text-left">
                <span className={cn(label, 'shrink-0')}>{t('more.title')}</span>
                <span className="min-w-0 flex-1 truncate font-sans text-[13.5px] text-ink-muted">
                  <span className="md:hidden">{t('more.phone')}</span>
                  <span className="hidden md:inline">
                    {[
                      category ? tc(`youtubeCategories.${category.key}`) : null,
                      draft.playlist.trim() || t('more.noPlaylist'),
                      t('more.tags', { count: draft.tags.length }),
                      draft.thumbnailUrl || draft.keepCover ? t('more.ownCover') : t('more.videoCover'),
                    ]
                      .filter(Boolean)
                      .join(', ')}
                  </span>
                </span>
                <ChevronDown className={cn('h-4 w-4 shrink-0 text-ink-soft transition-transform', more && 'rotate-180')} strokeWidth={1.75} />
              </button>
              {more && (
                <div className="flex flex-col gap-5 pb-2 pt-1">
                  <div className="flex flex-col gap-2">
                    <span className={label}>{tc('youtubeCategory')}</span>
                    <Select value={draft.categoryId} onValueChange={(categoryId) => onDraft({ categoryId })} disabled={busy}>
                      <SelectTrigger aria-label={tc('youtubeCategory')}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {YOUTUBE_CATEGORIES.map((c) => (
                          <SelectItem key={c.id} value={c.id}>
                            {tc(`youtubeCategories.${c.key}`)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="flex flex-col gap-2">
                    <label htmlFor={`${id}-playlist`} className={label}>
                      {t('fields.playlist')}
                    </label>
                    <input
                      id={`${id}-playlist`}
                      value={draft.playlist}
                      maxLength={150}
                      disabled={busy}
                      onChange={(event) => onDraft({ playlist: event.target.value })}
                      className={cn(box, 'h-[42px] border-rule-strong')}
                    />
                    <p className={help}>{t('help.playlist')}</p>
                  </div>
                  <YouTubeTagsField tags={draft.tags} onTagsChange={(tags) => onDraft({ tags })} disabled={busy} />
                  <CoverImageField
                    workspaceId={workspaceId}
                    label={tc('youtubeThumbnail')}
                    hint={draft.keepCover ? t('help.keptCover') : tc('tooltips.youtubeThumbnail')}
                    value={draft.thumbnailUrl ?? undefined}
                    disabled={busy}
                    onChange={(url) => onDraft({ thumbnailUrl: url || null, keepCover: false })}
                  />
                  {draft.keepCover && (
                    <button type="button" className="self-start font-sans text-[12.5px] text-ink-soft underline-offset-2 hover:underline" onClick={() => onDraft({ keepCover: false })}>
                      {t('more.dropCover')}
                    </button>
                  )}
                </div>
              )}
            </div>

            <TermsLine />
          </div>
        </div>
      </div>

      <div className="shrink-0 border-t border-rule bg-band px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:flex md:items-center md:justify-between md:gap-4 md:px-7 md:py-3.5">
        <div className="min-w-0 pb-2.5 md:pb-0">
          <p className="font-sans text-[13.5px] font-medium text-ink" aria-live="polite">
            {error ? <span className="text-danger">{error}</span> : blocker ? t(`blocked.${blocker}`) : summary}
          </p>
          <p className="mt-0.5 hidden font-sans text-[12.5px] text-ink-soft md:block">{blocker && summary ? summary : t('bar.exact')}</p>
        </div>
        <div className="flex flex-col-reverse items-stretch gap-1 md:shrink-0 md:flex-row md:items-center md:gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={secondary.onClick}
            className="h-10 px-2.5 font-sans text-[13.5px] text-ink-soft hover:text-ink disabled:opacity-50 md:h-[38px]"
          >
            {secondary.label}
          </button>
          <button
            type="button"
            disabled={busy || blocker !== null || unchanged}
            onClick={onSubmit}
            className={flatButtonClass('primary', 'sm', 'h-11 px-4 text-[14px] font-semibold md:h-[38px]')}
          >
            {busy ? t('working') : submitLabel}
          </button>
        </div>
      </div>
    </div>
  )
}
