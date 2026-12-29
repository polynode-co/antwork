'use client'

import React from 'react'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { useAuth } from '@/components/auth/auth-context'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { flatButtonClass } from '@/components/ui/flat-button'
import { ZonedTimeField } from '@/components/youtube/zoned-time-field'
import { reportClientFailure } from '@/lib/client-failure'
import { zoneCity } from '@/lib/youtube-uploads/zoned-time'
import { VIDEO_DESCRIPTION_MAX, VIDEO_TITLE_MAX, type VideoDetails } from '@/lib/media/video-details'

const LABEL = 'font-sans text-[13px] font-semibold text-ink'
const FIELD =
  'w-full rounded-[6px] border border-rule-strong bg-white px-3 font-sans text-[14px] text-ink outline-none focus:border-ink'

/** A library video's title and description, and its suggested time where a page uses it (`withTime`). */
export function VideoDetailsDialog({
  workspaceId,
  file,
  withTime,
  timeZone,
  onClose,
  onSaved,
}: {
  workspaceId: string
  file: { id: string; name: string } & Partial<VideoDetails>
  withTime: boolean
  timeZone: string
  onClose: () => void
  onSaved: (id: string, details: VideoDetails) => void
}) {
  const t = useTranslations('media.videoDetails')
  const { user } = useAuth()
  const [title, setTitle] = React.useState(file.title ?? '')
  const [description, setDescription] = React.useState(file.description ?? '')
  const [suggestedAt, setSuggestedAt] = React.useState<string | null>(file.suggestedAt ?? null)
  const [saving, setSaving] = React.useState(false)

  async function save(event: React.FormEvent) {
    event.preventDefault()
    if (!user || saving) return
    setSaving(true)
    const details: VideoDetails = { title: title.trim() || null, description: description.trim() || null, suggestedAt }
    try {
      const token = await user.getIdToken()
      const response = await fetch(`/api/workspace/${workspaceId}/media`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        // A time that is not shown is left as it is.
        body: JSON.stringify({ mediaId: file.id, title: details.title, description: details.description, ...(withTime ? { suggestedAt } : {}) }),
      })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      onSaved(file.id, details)
      onClose()
    } catch (error) {
      reportClientFailure(error, 'media_page.video_details')
      toast.error(t('failed'))
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="border border-rule">
        <DialogTitle className="font-sans text-[17px] text-ink">{t('heading')}</DialogTitle>
        <DialogDescription className="break-all font-mono text-[12px] text-ink-muted">{file.name}</DialogDescription>
        <form onSubmit={save} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="video-title" className={LABEL}>{t('title')}</label>
            <input id="video-title" className={`${FIELD} h-10`} value={title} maxLength={VIDEO_TITLE_MAX} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="video-description" className={LABEL}>{t('description')}</label>
            <textarea
              id="video-description"
              rows={4}
              className={`${FIELD} resize-y py-2`}
              value={description}
              maxLength={VIDEO_DESCRIPTION_MAX}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
          {withTime && (
            <div className="flex flex-col gap-1.5">
              <label htmlFor="video-time" className={LABEL}>{t('time')}</label>
              <ZonedTimeField
                id="video-time"
                value={suggestedAt}
                onChange={setSuggestedAt}
                timeZone={timeZone}
                label={t('time')}
                placeholder={t('noTime')}
              />
              <p className="flex justify-between gap-3 font-sans text-[12.5px] text-ink-muted">
                {t('timeHelp', { city: zoneCity(timeZone) })}
                {suggestedAt && (
                  <button type="button" className="shrink-0 underline underline-offset-2 hover:text-ink" onClick={() => setSuggestedAt(null)}>
                    {t('clearTime')}
                  </button>
                )}
              </p>
            </div>
          )}
          <div className="flex justify-end gap-2">
            <button type="button" className={flatButtonClass()} onClick={onClose}>{t('cancel')}</button>
            <button type="submit" className={flatButtonClass('primary')} disabled={saving}>{t('save')}</button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
