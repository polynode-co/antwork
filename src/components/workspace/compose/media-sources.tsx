'use client'

import React from 'react'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { Images, Link2, Loader2, Upload } from 'lucide-react'
import { ingestMediaUrl } from '@/hooks/use-media-paste-drop'
import { reportClientFailure } from '@/lib/client-failure'
import { isStorageLimitError, showStorageLimitToast } from '@/lib/media/storage-limit-client'
import { linkFailureText } from '@/lib/media/link-failure'
import { flatButtonClass } from '@/components/ui/flat-button'

/**
 * The ways to add media, beside the thumbnails rather than behind a menu
 * (bWrAL): a file from this computer, the workspace library, or a link. A
 * link is stored server-side by the same ingest a pasted image link uses
 * (`ingestMediaUrl`, the web twin of MCP add_media(url)), then attached.
 */
export function MediaSources({
  workspaceId,
  accept,
  disabled = false,
  onFiles,
  onLibrary,
  onLinked,
}: {
  workspaceId: string
  accept: string
  disabled?: boolean
  onFiles: (files: File[]) => void
  onLibrary: () => void
  onLinked: (url: string) => void
}) {
  const t = useTranslations('compose.editor.media')
  const tPaste = useTranslations('media.paste')
  const tStorage = useTranslations('media.storage')
  const fileInput = React.useRef<HTMLInputElement>(null)
  const [linkOpen, setLinkOpen] = React.useState(false)
  const [link, setLink] = React.useState('')
  const [adding, setAdding] = React.useState(false)

  const addLink = async () => {
    const url = link.trim()
    if (!/^https?:\/\//i.test(url)) {
      toast.error(t('linkInvalid'))
      return
    }
    setAdding(true)
    const toastId = toast.loading(tPaste('fetching'))
    try {
      const stored = await ingestMediaUrl(workspaceId, url)
      toast.success(tPaste('fetched'), { id: toastId })
      onLinked(stored.url)
      setLink('')
      setLinkOpen(false)
    } catch (error) {
      // Tiered by the classifier: a refused link is a counted outcome, only a
      // failure nothing explains is an `$exception`.
      reportClientFailure(error, 'compose.media_link')
      if (isStorageLimitError(error)) showStorageLimitToast(error, tStorage, { id: toastId })
      else {
        const failure = linkFailureText(error)
        toast.error(tPaste('fetchFailed'), { id: toastId, description: tPaste(`failures.${failure.key}`, failure.values) })
      }
    } finally {
      setAdding(false)
    }
  }

  const row =
    'inline-flex items-center gap-2 font-sans text-[13px] text-ink-soft hover:text-ink disabled:opacity-50 disabled:pointer-events-none'
  return (
    <div className="flex flex-col items-start gap-1.5 min-w-0">
      <button type="button" className={row} disabled={disabled} onClick={() => fileInput.current?.click()}>
        <Upload className="w-3.5 h-3.5" aria-hidden />
        {t('fromComputer')}
      </button>
      <input
        ref={fileInput}
        type="file"
        multiple
        accept={accept}
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(e) => {
          const files = Array.from(e.target.files ?? [])
          e.target.value = ''
          if (files.length) onFiles(files)
        }}
      />
      <button type="button" className={row} disabled={disabled} onClick={onLibrary}>
        <Images className="w-3.5 h-3.5" aria-hidden />
        {t('fromLibrary')}
      </button>
      {linkOpen ? (
        <form
          className="flex items-center gap-1.5 w-full max-w-[340px]"
          onSubmit={(e) => {
            e.preventDefault()
            void addLink()
          }}
        >
          <input
            type="url"
            autoFocus
            value={link}
            onChange={(e) => setLink(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setLinkOpen(false)
            }}
            placeholder={t('linkPlaceholder')}
            aria-label={t('fromLink')}
            className="flex-1 min-w-0 h-7 px-2.5 rounded-[6px] border border-rule-strong bg-white font-sans text-[12.5px] text-ink placeholder:text-ink-muted focus:outline-none focus:border-ink"
          />
          <button type="submit" disabled={adding || !link.trim()} className={flatButtonClass('neutral', 'xs')}>
            {adding && <Loader2 className="w-3 h-3 animate-spin" aria-hidden />}
            {t('linkAdd')}
          </button>
        </form>
      ) : (
        <button type="button" className={row} disabled={disabled} onClick={() => setLinkOpen(true)}>
          <Link2 className="w-3.5 h-3.5" aria-hidden />
          {t('fromLink')}
        </button>
      )}
    </div>
  )
}
