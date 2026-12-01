'use client'

import React from 'react'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { apiResponseError, reportClientFailure } from '@/lib/client-failure'
import { isStorageLimitError, showStorageLimitToast } from '@/lib/media/storage-limit-client'
import { linkFailureText } from '@/lib/media/link-failure'
import {
  createPasteOwners,
  dragCarriesMedia,
  extractTransferMedia,
  isPostMediaFile,
  type ExtractedMedia,
} from '@/lib/media/paste-drop'

/**
 * Paste (⌘V / Ctrl+V) and drag-and-drop of media, one implementation for every
 * surface that adds media: the composer, the media picker and the media
 * library page. Each used to have its own, or none: the composer read only
 * `clipboardData.items` and took no drop, the picker took a drop but no paste,
 * the library page took neither.
 *
 * Files come to `onFiles`; the caller uploads them its usual way. An image
 * that arrived as a link (`<img src>` html) is stored server-side here, through
 * `POST /api/workspace/[id]/media/ingest`, and comes to `onIngested` as a
 * library file. Reading the transfer is `paste-drop.ts`.
 */

export interface IngestedLibraryMedia {
  mediaId: string
  url: string
  type: string
}

/** One page-wide registry: the surface enabled last answers a paste. */
const pasteOwners = createPasteOwners()

/**
 * The paste listener's body, outside React so the tests can drive it.
 * True when it took the paste (and prevented the browser's own).
 */
export function handleMediaPaste(
  event: Pick<ClipboardEvent, 'defaultPrevented' | 'preventDefault'> & { clipboardData: ClipboardEvent['clipboardData'] | null },
  {
    owner,
    owners = pasteOwners,
    accept,
    onMedia,
  }: {
    owner: symbol
    owners?: ReturnType<typeof createPasteOwners>
    accept?: (file: File) => boolean
    onMedia: (media: ExtractedMedia) => void
  }
): boolean {
  // Somebody nearer the target already claimed it.
  if (event.defaultPrevented) return false
  if (!owners.isTop(owner)) return false
  const media = extractTransferMedia(event.clipboardData, { accept })
  if (!media) return false
  event.preventDefault()
  onMedia(media)
  return true
}

/** Stores a pasted or dropped image link in the library, server-side. */
export async function ingestMediaUrl(workspaceId: string, url: string): Promise<IngestedLibraryMedia> {
  const { getAuth } = await import('firebase/auth')
  const token = await getAuth().currentUser?.getIdToken()
  const response = await fetch(`/api/workspace/${workspaceId}/media/ingest`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ url }),
  })
  if (!response.ok) throw await apiResponseError(response, 'Failed to add the image')
  return (await response.json()) as IngestedLibraryMedia
}

export function useMediaPasteDrop({
  workspaceId,
  enabled,
  accept = isPostMediaFile,
  onFiles,
  onIngested,
}: {
  workspaceId: string
  /** Off while read-only, signed out, or (a modal) closed. */
  enabled: boolean
  accept?: (file: File) => boolean
  onFiles: (files: File[]) => void
  onIngested: (media: IngestedLibraryMedia) => void
}) {
  const tPaste = useTranslations('media.paste')
  const tStorage = useTranslations('media.storage')
  const [dragActive, setDragActive] = React.useState(false)
  // dragenter/dragleave fire for every child crossed; a count, not a boolean.
  const depth = React.useRef(0)

  // Callers pass inline closures; the listener must not re-register per render.
  const latest = React.useRef({ workspaceId, accept, onFiles, onIngested, tPaste, tStorage })
  React.useEffect(() => {
    latest.current = { workspaceId, accept, onFiles, onIngested, tPaste, tStorage }
  })

  const take = React.useCallback((media: ExtractedMedia) => {
    const { workspaceId: wid, onFiles: files, onIngested: ingested, tPaste: tp, tStorage: ts } = latest.current
    if (media.kind === 'files') {
      files(media.files)
      return
    }
    const toastId = toast.loading(tp('fetching'))
    void ingestMediaUrl(wid, media.url)
      .then((stored) => {
        toast.success(tp('fetched'), { id: toastId })
        ingested(stored)
      })
      .catch((error: unknown) => {
        // Tiered by the classifier: a refused link is a counted outcome, only
        // a failure nothing explains is an `$exception`.
        reportClientFailure(error, 'media_paste.ingest_url')
        if (isStorageLimitError(error)) showStorageLimitToast(error, ts, { id: toastId })
        else {
          const failure = linkFailureText(error)
          toast.error(tp('fetchFailed'), { id: toastId, description: tp(`failures.${failure.key}`, failure.values) })
        }
      })
  }, [])

  React.useEffect(() => {
    if (!enabled) return
    const owner = Symbol('media-paste')
    pasteOwners.claim(owner)
    const onPaste = (event: ClipboardEvent) => {
      handleMediaPaste(event, { owner, accept: latest.current.accept, onMedia: take })
    }
    document.addEventListener('paste', onPaste)
    return () => {
      document.removeEventListener('paste', onPaste)
      pasteOwners.release(owner)
    }
  }, [enabled, take])

  const dropHandlers = React.useMemo(() => {
    const over = (event: React.DragEvent) => {
      if (!enabled || !dragCarriesMedia(event.dataTransfer?.types)) return
      event.preventDefault()
      event.stopPropagation()
      event.dataTransfer.dropEffect = 'copy'
    }
    return {
      onDragEnter: (event: React.DragEvent) => {
        if (!enabled || !dragCarriesMedia(event.dataTransfer?.types)) return
        event.preventDefault()
        event.stopPropagation()
        depth.current += 1
        setDragActive(true)
      },
      onDragOver: over,
      onDragLeave: (event: React.DragEvent) => {
        if (!enabled) return
        event.stopPropagation()
        depth.current = Math.max(0, depth.current - 1)
        if (depth.current === 0) setDragActive(false)
      },
      onDrop: (event: React.DragEvent) => {
        if (!enabled) return
        depth.current = 0
        setDragActive(false)
        const media = extractTransferMedia(event.dataTransfer, { accept: latest.current.accept })
        if (!media) return
        // Prevented only when taken: a text drop still lands in the editor.
        event.preventDefault()
        event.stopPropagation()
        take(media)
      },
    }
  }, [enabled, take])

  // A zone disabled mid-drag (the modal closed) must not stay lit.
  return { dragActive: enabled && dragActive, dropHandlers }
}
