'use client'

import React, { useState } from 'react'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { UploadMediaModal } from '@/components/posts/dialogs/upload-media-modal'
import { raisedButtonClass } from '@/components/ui/raised-button'
import { PlatformOptionField } from '@/components/workspace/compose/platform-option'
import { uploadAndRegisterComposeMedia } from '@/lib/media/compose-upload'
import { StorageService } from '@/services/storage-service'

/**
 * One image a platform shows in place of the video's own frame: YouTube's
 * custom thumbnail, an Instagram Reel's cover. Chosen from the library or
 * uploaded into it, then stored as the setting's URL (`thumbnailUrl` /
 * `coverUrl` in `platform-rules.json`), the same value MCP and the API set.
 */
export function CoverImageField({
  workspaceId,
  label,
  hint,
  value,
  disabled,
  onChange,
}: {
  workspaceId: string
  label: React.ReactNode
  hint?: React.ReactNode
  value: string | undefined
  disabled?: boolean
  onChange: (url: string) => void
}) {
  const t = useTranslations('compose.actions')
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)

  const choose = async (files: Array<{ firebaseUrl?: string; file?: File; preview?: string }>) => {
    const [picked] = files
    if (!picked) return
    if (picked.firebaseUrl) {
      onChange(picked.firebaseUrl)
      return
    }
    if (!picked.file) return
    setBusy(true)
    try {
      const { getAuth } = await import('firebase/auth')
      const user = getAuth().currentUser
      if (!user) return
      const url = await uploadAndRegisterComposeMedia({
        workspaceId,
        file: picked.file,
        userId: user.uid,
        authToken: await user.getIdToken(),
        upload: (id, file, signal, onProgress) => StorageService.uploadWorkspaceMedia(id, file, { signal, onProgress }),
        discard: (u) => StorageService.deleteFile(u),
      })
      onChange(url)
    } catch (error) {
      // error-reporting: log-only — the upload path reports its own failures; the setting stays as it was.
      console.warn('[cover-image] upload failed:', error)
      toast.error(t('coverUploadFailed'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <PlatformOptionField label={label} hint={hint}>
      <div className="flex items-center gap-3">
        {value ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={value} alt="" className="h-12 w-12 shrink-0 rounded-[3px] border border-rule object-cover" />
        ) : null}
        <button
          type="button"
          className={raisedButtonClass('neutral', 'sm')}
          disabled={disabled || busy}
          onClick={() => setOpen(true)}
        >
          {value ? t('coverReplace') : t('coverChoose')}
        </button>
        {value ? (
          <button
            type="button"
            className="font-sans text-[12.5px] text-ink-soft underline-offset-2 hover:underline disabled:opacity-50"
            disabled={disabled || busy}
            onClick={() => onChange('')}
          >
            {t('coverRemove')}
          </button>
        ) : null}
      </div>
      <UploadMediaModal
        open={open}
        onOpenChange={setOpen}
        onSelectMedia={(files) => {
          setOpen(false)
          void choose(files)
        }}
        workspaceId={workspaceId}
        selectedPlatforms={[]}
        socialAccounts={[]}
        attachedMediaTypes={[]}
        acceptTypes="image/jpeg,image/png"
      />
    </PlatformOptionField>
  )
}
