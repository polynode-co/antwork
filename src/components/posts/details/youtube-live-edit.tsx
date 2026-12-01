'use client'

import { useEffect, useState } from 'react'
import { Pencil, X } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import type { User } from 'firebase/auth'
import { cn } from '@/lib/utils'
import { apiResponseError, reportClientFailure } from '@/lib/client-failure'
import { CAPTION_MAX_BYTES, CAPTIONS_MAX_TRACKS, captionProblem, isLanguageCode, type YouTubeCaptionInput } from '@/lib/platforms/youtube/captions'
import { flatButtonClass } from '@/components/ui/flat-button'
import { CoverImageField } from '@/components/workspace/compose/cover-image-field'
import { answersPostGone, usePostGone } from './post-gone'

const inputClass =
  'w-full px-2.5 py-2 bg-paper border-[1.5px] border-rule rounded-[4px] font-sans text-[14px] leading-[1.5] text-ink focus:outline-none focus:border-ink'
const labelClass = 'font-sans text-[11.5px] font-semibold text-ink-soft'

const TITLE_MAX = 100
const DESCRIPTION_MAX = 5000

interface Track extends YouTubeCaptionInput {
  file: string
}

/**
 * "Edit video" on a published YouTube post (#2766): title, description, tags
 * and spoken language (#2947), caption tracks and the playlist, changed on YouTube itself through
 * `POST /api/posts/[postId]/live-edit`. The full form only when the server says the
 * channel's owner has the YouTube permission it needs (`GET` on the same
 * route): `youtube.force-ssl`, asked only of allowlisted accounts while
 * `YOUTUBE_REPLIES_LIVE` is off. Everyone else gets "Change thumbnail", the one change
 * `youtube.upload` covers (#3568).
 */
export function YouTubeLiveEditPanel({
  postId,
  workspaceId,
  description: published,
  user,
  onSaved,
}: {
  postId: string
  workspaceId: string
  description: string
  user: User | null
  onSaved: () => void | Promise<void>
}) {
  const t = useTranslations('posts.details.liveEdit')
  const postGone = usePostGone()
  const [available, setAvailable] = useState(false)
  const [thumbnailAllowed, setThumbnailAllowed] = useState(false)
  const [thumbnailUrl, setThumbnailUrl] = useState('')
  const [savedTitle, setSavedTitle] = useState('')
  const [open, setOpen] = useState(false)
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState(published)
  const [playlist, setPlaylist] = useState('')
  // Left empty, the video keeps YouTube's current tags and language.
  const [tags, setTags] = useState('')
  const [videoLanguage, setVideoLanguage] = useState('')
  const [language, setLanguage] = useState('')
  const [tracks, setTracks] = useState<Track[]>([])
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!user) return
    let cancelled = false
    void (async () => {
      try {
        const res = await fetch(`/api/posts/${postId}/live-edit`, { headers: { Authorization: `Bearer ${await user.getIdToken()}` } })
        if (!res.ok) {
          // Deleted elsewhere since the list was loaded: the page shows that (#3680).
          if (!cancelled && (await answersPostGone(res))) postGone()
          return
        }
        const data = (await res.json()) as { youtube?: { available?: boolean; thumbnail?: boolean; title?: string } }
        if (cancelled) return
        setAvailable(Boolean(data.youtube?.available))
        setThumbnailAllowed(Boolean(data.youtube?.thumbnail))
        setSavedTitle(data.youtube?.title ?? '')
      } catch (error) {
        // error-reporting: log-only — without the answer the panel stays hidden, which is the safe default
        console.warn('[youtube live edit] availability check failed:', error)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [postId, user, postGone])

  if (!available && !thumbnailAllowed) return null

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => {
          setTitle(savedTitle || published.slice(0, TITLE_MAX))
          setDescription(published)
          setPlaylist('')
          setTags('')
          setVideoLanguage('')
          setTracks([])
          setThumbnailUrl('')
          setOpen(true)
        }}
        className="self-start flex items-center gap-1.5 font-sans text-[12.5px] font-medium text-ink-soft hover:text-ink hover:underline underline-offset-2"
      >
        <Pencil className="w-[12px] h-[12px]" />
        {available ? t('youtube.open') : t('youtube.openThumbnail')}
      </button>
    )
  }

  const addFile = async (file: File | undefined) => {
    if (!file) return
    const lang = language.trim()
    if (file.size > CAPTION_MAX_BYTES) {
      toast.error(t('youtube.captionTooLarge', { kb: String(CAPTION_MAX_BYTES / 1024) }))
      return
    }
    const srt = await file.text()
    const problem = captionProblem({ language: lang, srt })
    if (problem) {
      toast.error(lang ? t('youtube.captionInvalid') : t('youtube.languageRequired'))
      return
    }
    setTracks((prev) => [...prev, { language: lang, srt, file: file.name }].slice(0, CAPTIONS_MAX_TRACKS))
    setLanguage('')
  }

  const titleChanged = title.trim() !== (savedTitle || published.slice(0, TITLE_MAX)).trim()
  const descriptionChanged = description.trim() !== published.trim()
  const tagList = tags.split(',').map((tag) => tag.trim()).filter(Boolean)
  const fullChange = available && (titleChanged || descriptionChanged || tracks.length > 0 || Boolean(playlist.trim()) || tagList.length > 0 || Boolean(videoLanguage.trim()))
  const nothing = !fullChange && !thumbnailUrl
  const invalid =
    available &&
    (!title.trim() ||
      [...title].length > TITLE_MAX ||
      !description.trim() ||
      [...description].length > DESCRIPTION_MAX ||
      (Boolean(videoLanguage.trim()) && !isLanguageCode(videoLanguage)))

  const save = async () => {
    if (!user || nothing || invalid || saving) return
    setSaving(true)
    try {
      const youtube = {
        ...(available && titleChanged ? { title: title.trim() } : {}),
        ...(available && descriptionChanged ? { description: description.trim() } : {}),
        ...(available && tagList.length ? { tags: tagList } : {}),
        ...(available && videoLanguage.trim() ? { defaultAudioLanguage: videoLanguage.trim() } : {}),
        ...(available && tracks.length ? { captions: tracks.map(({ language: l, srt }) => ({ language: l, srt })) } : {}),
        ...(available && playlist.trim() ? { playlist: playlist.trim() } : {}),
        ...(thumbnailUrl ? { thumbnailUrl } : {}),
      }
      const res = await fetch(`/api/posts/${postId}/live-edit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await user.getIdToken()}` },
        body: JSON.stringify({ youtube }),
      })
      if (!res.ok) throw await apiResponseError(res, t('failed', { platform: 'YouTube' }))
      const data = (await res.json()) as { youtube?: { notApplied?: Array<{ change: string; message: string }> } }
      const missed = data.youtube?.notApplied ?? []
      if (missed.length) toast.warning(t('youtube.partly', { list: missed.map((m) => m.change).join(', ') }))
      else toast.success(t('saved', { platform: 'YouTube' }))
      if (available && titleChanged) setSavedTitle(title.trim())
      setOpen(false)
      await onSaved()
    } catch (error) {
      reportClientFailure(error, 'post_details.youtube_live_edit', { platform: 'youtube' })
      toast.error(error instanceof Error && error.message ? error.message : t('failed', { platform: 'YouTube' }))
    } finally {
      setSaving(false)
    }
  }

  const thumbnailField = (
    <CoverImageField
      workspaceId={workspaceId}
      label={t('youtube.thumbnail')}
      hint={t('youtube.thumbnailHint')}
      value={thumbnailUrl || undefined}
      disabled={saving}
      onChange={setThumbnailUrl}
    />
  )

  return (
    <div className="flex flex-col gap-2">
      <p className="font-sans text-[12px] leading-[1.45] text-ink-soft">{available ? t('youtube.note') : t('youtube.thumbnailNote')}</p>
      {available ? (
      <>
      <label className="flex flex-col gap-1">
        <span className={labelClass}>{t('youtube.title')}</span>
        <input value={title} onChange={(e) => setTitle(e.target.value)} className={inputClass} maxLength={TITLE_MAX} />
      </label>
      <label className="flex flex-col gap-1">
        <span className={labelClass}>{t('youtube.description')}</span>
        <textarea
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          className={cn(inputClass, 'min-h-[120px] resize-y')}
        />
        <span className={cn('font-mono text-[10.5px] tabular-nums', [...description].length > DESCRIPTION_MAX ? 'text-danger' : 'text-ink-muted')}>
          {[...description].length}/{DESCRIPTION_MAX}
        </span>
      </label>
      <label className="flex flex-col gap-1">
        <span className={labelClass}>{t('youtube.tags')}</span>
        <input value={tags} onChange={(e) => setTags(e.target.value)} className={inputClass} placeholder={t('youtube.tagsPlaceholder')} />
      </label>
      <label className="flex flex-col gap-1">
        <span className={labelClass}>{t('youtube.videoLanguage')}</span>
        <input
          value={videoLanguage}
          onChange={(e) => setVideoLanguage(e.target.value)}
          className={cn(inputClass, 'w-[140px]')}
          placeholder={t('youtube.videoLanguagePlaceholder')}
          maxLength={35}
        />
      </label>
      <label className="flex flex-col gap-1">
        <span className={labelClass}>{t('youtube.playlist')}</span>
        <input value={playlist} onChange={(e) => setPlaylist(e.target.value)} className={inputClass} placeholder={t('youtube.playlistPlaceholder')} maxLength={150} />
      </label>
      <div className="flex flex-col gap-1">
        <span className={labelClass}>{t('youtube.captions')}</span>
        {tracks.map((track, i) => (
          <span key={`${track.file}-${i}`} className="flex items-center gap-2 font-sans text-[12.5px] text-ink">
            <span className="font-mono text-[11px] text-ink-soft">{track.language}</span>
            {track.file}
            <button
              type="button"
              aria-label={t('youtube.removeCaption')}
              onClick={() => setTracks((prev) => prev.filter((_, j) => j !== i))}
              className="text-ink-muted hover:text-ink"
            >
              <X className="w-[12px] h-[12px]" />
            </button>
          </span>
        ))}
        {tracks.length < CAPTIONS_MAX_TRACKS && (
          <span className="flex items-center gap-2">
            <input
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className={cn(inputClass, 'w-[90px]')}
              placeholder={t('youtube.languagePlaceholder')}
              aria-label={t('youtube.language')}
            />
            <input
              type="file"
              accept=".srt,.vtt,text/vtt,application/x-subrip"
              aria-label={t('youtube.captionFile')}
              disabled={!language.trim()}
              onChange={(e) => {
                void addFile(e.target.files?.[0])
                e.target.value = ''
              }}
              className="font-sans text-[12px] text-ink-soft disabled:opacity-50"
            />
          </span>
        )}
      </div>
      </>
      ) : null}
      {thumbnailField}
      <div className="flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={() => setOpen(false)}
          disabled={saving}
          className="font-sans text-[12px] font-semibold text-ink-soft hover:text-ink disabled:opacity-50"
        >
          {t('cancel')}
        </button>
        <button type="button" onClick={() => void save()} disabled={nothing || invalid || saving} className={flatButtonClass('primary')}>
          {saving ? t('saving') : t('save', { platform: 'YouTube' })}
        </button>
      </div>
    </div>
  )
}
