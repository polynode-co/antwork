'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { useAuth } from '@/components/auth/auth-context'
import { reportClientFailure } from '@/lib/client-failure'
import {
  composeMediaTypeFor,
  uploadAndRegisterComposeMedia,
  uploadFailureDetail,
  type ComposeUploadStage,
} from '@/lib/media/compose-upload'
import { needsImageFit } from '@/lib/media/fit-image-upload'
import { isStorageLimitError, showStorageLimitToast } from '@/lib/media/storage-limit-client'
import { formatUploadCap, uploadCapForFile } from '@/lib/media/upload-limits'
import { browserUploadPauseGate, hiddenPagesSuspendUploads } from '@/lib/media/upload-pause'
import { settleInTurns } from '@/lib/media/upload-queue'
import { resolveVideoDurationForUpload } from '@/lib/media/video-duration-probe'
import { StorageService } from '@/services/storage-service'

/** Files into the media library, with progress and the page guard: the Media page's upload, and the YouTube page's. */
export function useLibraryUpload(
  workspaceId: string,
  {
    onChanged,
    onSettled,
    videoOnly = false,
  }: {
    /** With the links of what landed. Also called, with none, when the storage limit refused a file. */
    onChanged: (urls: string[]) => void | Promise<void>
    onSettled?: () => void
    videoOnly?: boolean
  }
) {
  const tToasts = useTranslations('media.toasts')
  const tStorage = useTranslations('media.storage')
  const { user } = useAuth()

  const [uploading, setUploading] = useState(false)
  /** Across every file of the running upload; null when none runs. */
  const [uploadPercent, setUploadPercent] = useState<number | null>(null)

  // Reloading or closing the tab mid-upload loses the upload and starts it
  // from nothing (the resumable session lives in memory), so the browser asks
  // first. Without a sign that an upload is moving, a reload minutes in
  // throws it away (#3515).
  useEffect(() => {
    if (!uploading) return
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [uploading])

  const uploadFiles = async (files: File[]) => {
    if (files.length === 0) return

    const validFiles = files.filter((file) => {
      const isImage = !videoOnly && file.type.startsWith('image/')
      const isVideo = file.type.startsWith('video/')
      const isPdf = !videoOnly && (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf'))
      // Video used to be held to the image cap here, which refused any clip
      // over 10 MB while agent-service accepted the same file at up to 100 MB
      // and the docs advertised 25. `uploadCapForFile` is the one the store
      // actually enforces.
      const sizeLimit = uploadCapForFile(file)

      if (!isImage && !isVideo && !isPdf) {
        toast.error(tToasts(videoOnly ? 'invalidVideo' : 'invalidFile', { filename: file.name }))
        return false
      }
      // A photo over the image cap goes up as a smaller copy
      // (`fit-image-upload.ts`, in the shared upload); only what cannot be
      // shrunk is refused here.
      if (file.size > sizeLimit && !needsImageFit(file)) {
        // Name the limit that applied. The message hardcoded "10MB", so a
        // refused video reported the image cap and the number the user was
        // told to aim for was wrong for the file they had.
        toast.error(
          tToasts('fileTooLarge', {
            filename: file.name,
            limit: formatUploadCap(sizeLimit),
          })
        )
        return false
      }
      return true
    })

    if (validFiles.length === 0) return

    if (!user?.uid) {
      toast.error(tToasts('mustBeLoggedIn'))
      return
    }

    // The same upload Compose runs (#3515): bytes sent are shown, an upload
    // that stops sending for a minute is given up with a message, and leaving
    // the page asks first (`uploadPercent` arms the beforeunload guard). This
    // page used to show "Uploading…" and nothing else, so a long video looked
    // stuck and could be reloaded away minutes in.
    const uid = user.uid
    const toastId = toast.loading(tToasts('uploading', { count: validFiles.length }), {
      description: tToasts('keepPageOpen'),
    })
    const sentBytes = validFiles.map(() => 0)
    const totalBytes = validFiles.reduce((sum, file) => sum + file.size, 0)
    let shownPercent = 0
    const showProgress = (index: number, loaded: number) => {
      sentBytes[index] = loaded
      if (totalBytes <= 0) return
      const percent = Math.min(100, Math.floor((sentBytes.reduce((a, b) => a + b, 0) / totalBytes) * 100))
      if (percent === shownPercent) return
      shownPercent = percent
      setUploadPercent(percent)
      toast.loading(tToasts('uploading', { count: validFiles.length }), {
        id: toastId,
        description: `${tToasts('uploadProgress', { percent })} ${tToasts('keepPageOpen')}`,
      })
    }

    setUploading(true)
    setUploadPercent(0)
    const stages: ComposeUploadStage[] = validFiles.map(() => 'prepare')
    // Offline, or a phone hiding the page: uploads pause and carry on by
    // themselves, as Compose's do (#3517).
    const pause = browserUploadPauseGate({ pauseWhenHidden: hiddenPagesSuspendUploads() })
    try {
      // A few at a time, as Compose sends them (#3517): every file at once
      // split a slow uplink between them all. Nothing inside rejects outside
      // `settleInTurns`: one file failing no longer hides that the others landed.
      const results = await settleInTurns(
        validFiles,
        async (file, index) => {
          // Measured here rather than at publish time: a video's length is the
          // one platform limit nothing enforced until the Cloud Task had
          // already downloaded the file and the user had left.
          const durationSeconds = await resolveVideoDurationForUpload(file)
          return uploadAndRegisterComposeMedia({
            workspaceId,
            file,
            userId: uid,
            authToken: undefined,
            getAuthToken: () => user.getIdToken(),
            tags: [],
            durationSeconds,
            upload: (id, f, signal, onProgress) =>
              StorageService.uploadWorkspaceMedia(id, f, { signal, onProgress }),
            // Refused after the bytes were stored (the storage limit, when
            // several files passed the pre-upload check together): the file
            // is not in the library, so it does not stay in the bucket either.
            discard: (url) => {
              StorageService.forgetResumableUpload(file)
              return StorageService.deleteFile(url)
            },
            onStage: (stage) => {
              stages[index] = stage
            },
            onProgress: (loaded) => showProgress(index, loaded),
            pause,
          })
        },
        { beforeEach: pause.whenResumed }
      )

      let uploaded = 0
      let timedOut = 0
      let storageRefusal: unknown = null
      results.forEach((result, index) => {
        const file = validFiles[index]
        if (result.status === 'fulfilled') {
          uploaded += 1
          // In the library now: the next upload of this file is a new object.
          StorageService.forgetResumableUpload(file)
          return
        }
        if ((result.reason as { name?: unknown } | null)?.name === 'TimeoutError') timedOut += 1
        if (!storageRefusal && isStorageLimitError(result.reason)) storageRefusal = result.reason
        // Through the classifier: a dropped connection or a server refusal is
        // a counted outcome, not an issue. Size and step say how far a failed
        // upload got, which `reason` alone could not (#3515).
        reportClientFailure(result.reason, 'media_page.file_select', {
          mediaType: composeMediaTypeFor(file),
          mimeType: file.type || 'none',
          sizeBytes: file.size,
          fileCount: validFiles.length,
          ...uploadFailureDetail(stages[index], result.reason),
        })
      })

      const failed = validFiles.length - uploaded
      if (failed === 0) {
        toast.success(tToasts('uploadSuccess'), { id: toastId, description: undefined })
      } else if (storageRefusal && isStorageLimitError(storageRefusal)) {
        showStorageLimitToast(storageRefusal, tStorage, { id: toastId })
      } else {
        toast.error(
          timedOut === failed
            ? tToasts('uploadTimedOut', { count: failed })
            : uploaded > 0
              ? tToasts('uploadPartial', { count: failed })
              : tToasts('uploadError'),
          { id: toastId, description: undefined }
        )
      }
      if (uploaded > 0 || storageRefusal) await onChanged(results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : [])))
    } finally {
      setUploading(false)
      setUploadPercent(null)
      onSettled?.()
    }
  }

  return { uploading, uploadPercent, uploadFiles }
}
