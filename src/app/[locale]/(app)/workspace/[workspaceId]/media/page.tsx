'use client'

import { apiResponseError, reportClientFailure } from '@/lib/client-failure'
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { useParams, useSearchParams } from 'next/navigation'
import { toast } from 'sonner'
import { showAwaitingSendToast } from '@/components/posts/shared/awaiting-send-toast'
import {
  Download,
  Image as ImageIcon,
  LayoutGrid,
  List,
  Loader2,
  Paperclip,
  Trash2,
  Upload,
} from 'lucide-react'

import { useWorkspace } from '@/contexts/workspace-context'
import { useAuth } from '@/components/auth/auth-context'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { AppEmptyState } from '@/components/ui/app-surface'
import { Anty } from '@/components/brand/anty'
import { FirstRunBanner } from '@/components/onboarding/first-run-guide'
import { flatButtonClass } from '@/components/ui/flat-button'
import { PageShell } from '@/components/ui/app-page'
import { StorageService } from '@/services/storage-service'
import {
  formatPostDate,
  mediaDeleteOutcome,
  postsUsingFrom,
  type MediaInUse,
} from '@/lib/media/delete-outcome'
import { resolveVideoDurationForUpload } from '@/lib/media/video-duration-probe'
import { MediaPreviewDialog } from '@/components/posts/dialogs/media-preview-dialog'
import { DraftSelectionDialog } from '@/components/workspace/compose/draft-selection-dialog'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import type { ScheduledPost } from '@/types/database'
import { MediaCard, type MediaMeasure } from '@/components/media/media-card'
import { MediaTable, type MediaTableSection } from '@/components/media/media-table'
import {
  MediaToolbar,
  filterAndSortMedia,
  type MediaSortKey,
  type MediaTypeTab,
} from '@/components/media/media-toolbar'
import {
  formatBytes,
  groupMediaByDate,
  resolveMediaKind,
} from '@/lib/media/media-display'
import {
  composeMediaTypeFor,
  uploadAndRegisterComposeMedia,
  uploadFailureDetail,
  type ComposeUploadStage,
} from '@/lib/media/compose-upload'
import { settleInTurns } from '@/lib/media/upload-queue'
import { browserUploadPauseGate, hiddenPagesSuspendUploads } from '@/lib/media/upload-pause'
import { useMediaLibrary, type LibraryMediaFile } from '@/lib/media/use-media-library'
import { formatUploadCap, uploadCapForFile } from '@/lib/media/upload-limits'
import { needsImageFit } from '@/lib/media/fit-image-upload'
import { cn } from '@/lib/utils'
import { formatStorageGb, gbToBytes } from '@/lib/media/storage-format'
import { isStorageLimitError, showStorageLimitToast } from '@/lib/media/storage-limit-client'
import { useMediaPasteDrop } from '@/hooks/use-media-paste-drop'
import { VideoDetailsDialog } from '@/components/media/video-details-dialog'
import { resolveLocalZone } from '@/lib/timezones'
import { DriveImportButton } from '@/components/media/drive-import-button'

type MediaFile = LibraryMediaFile

const TYPE_TABS: MediaTypeTab[] = ['all', 'image', 'video', 'document', 'unused']

type MediaView = 'grid' | 'list'

const VIEWS: Array<{ key: MediaView; Icon: typeof List }> = [
  { key: 'grid', Icon: LayoutGrid },
  { key: 'list', Icon: List },
]

/** How many files render before "show more". Keeps a 500-file library cheap. */
const PAGE_SIZE = 48

export default function MediaPage() {
  const t = useTranslations('media')
  const tEmpty = useTranslations('media.empty')
  const tToasts = useTranslations('media.toasts')
  const tStorage = useTranslations('media.storage')
  const tSelection = useTranslations('media.selection')
  const locale = useLocale()

  const params = useParams()
  const workspaceId = params.workspaceId as string
  const fromDrive = useSearchParams()?.get('source') === 'drive'

  const { currentWorkspace, scheduledPosts, refreshPosts } = useWorkspace()
  const { socialAccounts } = useSocialAccounts()
  const { user, access } = useAuth()
  const [detailsFile, setDetailsFile] = useState<MediaFile | null>(null)

  const [uploading, setUploading] = useState(false)
  /** Across every file of the running upload; null when none runs. */
  const [uploadPercent, setUploadPercent] = useState<number | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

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

  const [query, setQuery] = useState('')
  const [typeTab, setTypeTab] = useState<MediaTypeTab>('all')
  const [sort, setSort] = useState<MediaSortKey>('newest')
  const [view, setView] = useState<MediaView>('grid')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [attaching, setAttaching] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const deletingRef = useRef(false)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [visible, setVisible] = useState(PAGE_SIZE)

  /**
   * Intrinsic sizes, learned as thumbnails load.
   *
   * We never stored width and height, so the caption would otherwise have
   * nothing to show for a file whose byte size was also never recorded: every
   * file discovered from a post rather than uploaded here. A video also
   * reports its length, for files uploaded before duration capture.
   */
  const [dimensions, setDimensions] = useState<Record<string, MediaMeasure>>({})

  const [previewMediaUrls, setPreviewMediaUrls] = useState<string[] | null>(null)
  const [previewMediaIndex, setPreviewMediaIndex] = useState(0)

  const {
    files: mediaFiles,
    loading,
    reload: loadMediaFiles,
    setFiles: setLibraryFiles,
  } = useMediaLibrary(workspaceId, {
    enabled: Boolean(currentWorkspace),
    scope: 'media_page',
    onError: () => toast.error(tToasts('loadError')),
  })


  /** Counts label every tab, so they must come from the search-filtered set. */
  const { counts, visible: filtered } = useMemo(
    () =>
      filterAndSortMedia(mediaFiles, {
        query,
        tab: typeTab,
        sort,
        kindOf: (file) => resolveMediaKind(file),
      }),
    [mediaFiles, query, typeTab, sort]
  )

  useEffect(() => {
    setVisible(PAGE_SIZE)
  }, [query, typeTab, sort])

  const shown = useMemo(() => filtered.slice(0, visible), [filtered, visible])

  /**
   * Grouped only while sorted by date. Under "largest" or "name" the buckets
   * would interleave arbitrarily and the headings would be lying about order.
   */
  const grouped = useMemo(() => {
    if (sort !== 'newest' && sort !== 'oldest') return null
    return groupMediaByDate(shown)
  }, [shown, sort])

  /**
   * The owner's media storage across all their workspaces, against the plan's
   * limit (`?storage=1`, one aggregation). Refetched after uploads and deletes.
   */
  const [storage, setStorage] = useState<{ usedBytes: number; limitGb: number | null } | null>(null)
  const loadStorage = useCallback(async () => {
    if (!user) return
    try {
      const token = await user.getIdToken()
      const res = await fetch(`/api/workspace/${workspaceId}/media?storage=1`, {
        headers: { Authorization: `Bearer ${token}` },
      })
      if (!res.ok) return
      const body = (await res.json()) as { usedBytes?: unknown; limitGb?: unknown }
      setStorage({
        usedBytes: typeof body.usedBytes === 'number' ? body.usedBytes : 0,
        limitGb: typeof body.limitGb === 'number' ? body.limitGb : null,
      })
    } catch {
      // error-reporting: log-only — the usage line is informational; the page
      // works without it, and the route reports its own failures.
    }
  }, [user, workspaceId])

  useEffect(() => {
    if (currentWorkspace) void loadStorage()
  }, [currentWorkspace, loadStorage])

  const filteredBytes = useMemo(() => filtered.reduce((sum, f) => sum + (f.size || 0), 0), [filtered])

  const selectedFiles = useMemo(
    () => filtered.filter((file) => selected.has(file.id)),
    [filtered, selected]
  )

  const toggleSelect = (id: string) => {
    setSelected((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const setMany = (ids: string[], select: boolean) => {
    setSelected((current) => {
      const next = new Set(current)
      for (const id of ids) {
        if (select) next.add(id)
        else next.delete(id)
      }
      return next
    })
  }

  const measure = useCallback((id: string, size: MediaMeasure) => {
    setDimensions((current) => (current[id] ? current : { ...current, [id]: size }))
  }, [])

  const handleUploadClick = () => fileInputRef.current?.click()

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || [])

    // Reset the input so the same file can be selected again
    if (fileInputRef.current) fileInputRef.current.value = ''
    void uploadFiles(files)
  }

  /** The picker, a paste and a drop all upload through here. */
  const uploadFiles = async (files: File[]) => {
    if (files.length === 0) return

    const validFiles = files.filter((file) => {
      const isImage = file.type.startsWith('image/')
      const isVideo = file.type.startsWith('video/')
      const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')
      // Video used to be held to the image cap here, which refused any clip
      // over 10 MB while agent-service accepted the same file at up to 100 MB
      // and the docs advertised 25. `uploadCapForFile` is the one the store
      // actually enforces.
      const sizeLimit = uploadCapForFile(file)

      if (!isImage && !isVideo && !isPdf) {
        toast.error(tToasts('invalidFile', { filename: file.name }))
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
      if (uploaded > 0 || storageRefusal) await loadMediaFiles()
    } finally {
      setUploading(false)
      setUploadPercent(null)
      void loadStorage()
    }
  }

  /**
   * The library record first, then the file, and the file only once the server
   * has agreed. The server refuses a file a post still uses (409), which is
   * the check that holds when this page's usage count is stale; deleting the
   * file first used to remove it whatever the server then said.
   *
   * @returns the posts that use the file when the server refused, else null.
   */
  const deleteOne = async (mediaFile: MediaFile): Promise<MediaInUse | null> => {
    if (mediaFile.source === 'uploaded') {
      const token = await user?.getIdToken()
      const response = await fetch(`/api/workspace/${workspaceId}/media?mediaId=${mediaFile.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      })
      const outcome = mediaDeleteOutcome(response.status)
      if (outcome === 'in_use') return { file: mediaFile, posts: await postsUsingFrom(response) }
      if (outcome === 'failed') throw await apiResponseError(response, 'Failed to delete media')
    }
    await StorageService.deletePostMedia(mediaFile.url)
    return null
  }

  /** One refused file as a line: its name and the posts that still carry it. */
  const describeInUse = ({ file, posts }: MediaInUse) =>
    posts.length === 0
      ? tToasts('inUseFileUnnamed', { name: file.name })
      : tToasts('inUseFile', {
      name: file.name,
      count: posts.length,
      posts: posts
        .slice(0, 3)
        .map((post) =>
          tToasts('inUsePost', {
            status: post.status || 'other',
            date: post.scheduledFor ? formatPostDate(post.scheduledFor, locale) : '',
          })
        )
        .join(', '),
    })

  /** The selection bar's Delete and a row menu's Delete, one file or many. */
  const deleteFiles = async (files: MediaFile[]) => {
    // One delete at a time: the selection stays live while it runs, and a
    // second press asked again for files the first was removing (#3312). The
    // ref holds across a press that lands before React re-renders the button.
    if (deletingRef.current) return
    // A file on a post is not deletable: removing it would break the post that
    // renders it. Refused per file rather than for the whole batch, so a mixed
    // selection still deletes what it can.
    const deletable = files.filter((file) => file.usedInPosts === 0)
    const blockedHere = files.length - deletable.length

    if (deletable.length === 0) {
      toast.error(tToasts('cannotDeleteSome', { count: blockedHere }))
      return
    }

    deletingRef.current = true
    setDeleting(true)
    try {
      const results = await Promise.all(deletable.map(deleteOne))
      const refused = results.filter((r): r is MediaInUse => r !== null)
      const blocked = blockedHere + refused.length
      if (refused.length > 0) {
        // The page counted these as unused and the server found posts using
        // them: mark them used now, so they leave "Unused" before the reload
        // answers, and say which posts hold each one.
        const used = new Map(refused.map((r) => [r.file.id, Math.max(1, r.posts.length)]))
        setLibraryFiles((current) =>
          current.map((file) => (used.has(file.id) ? { ...file, usedInPosts: used.get(file.id)! } : file))
        )
        toast.error(tToasts('cannotDeleteSome', { count: blocked }), {
          description: refused.slice(0, 3).map(describeInUse).join('\n'),
        })
      } else if (blocked > 0) {
        toast.error(tToasts('cannotDeleteSome', { count: blocked }))
      }
      if (results.length > refused.length) toast.success(tToasts('deleteSuccess'))
      setMany(
        files.map((file) => file.id),
        false
      )
      await loadMediaFiles()
      void loadStorage()
    } catch (error) {
      reportClientFailure(error, 'media_page.delete')
      toast.error(tToasts('deleteError'))
    } finally {
      deletingRef.current = false
      setDeleting(false)
    }
  }

  const downloadOne = async (mediaFile: MediaFile) => {
    const downloadUrl = `/api/workspace/${workspaceId}/media/download?mediaId=${encodeURIComponent(mediaFile.id)}`
    const token = await user?.getIdToken()
    const response = await fetch(downloadUrl, { headers: { Authorization: `Bearer ${token}` } })
    if (!response.ok) throw new Error('Download failed')

    const blob = await response.blob()
    const blobUrl = window.URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = blobUrl
    link.download = mediaFile.name
    link.style.display = 'none'
    document.body.appendChild(link)
    link.click()
    setTimeout(() => {
      document.body.removeChild(link)
      window.URL.revokeObjectURL(blobUrl)
    }, 100)
  }

  const downloadFiles = async (files: MediaFile[]) => {
    try {
      toast.info(tToasts('downloadPreparing'))
      // Sequential: each one appends an anchor and clicks it, and browsers
      // suppress a burst of simultaneous downloads as a popup.
      for (const file of files) {
        await downloadOne(file)
      }
      toast.success(tToasts('downloadSuccess'))
    } catch (error) {
      reportClientFailure(error, 'media_page.download')
      toast.error(tToasts('downloadError'))
    }
  }

  /**
   * Posts you can still add media to.
   *
   * Published is excluded on purpose: the platform already has the post, and
   * appending a URL here would only make our copy disagree with theirs.
   */
  const attachablePosts = useMemo(
    () =>
      scheduledPosts.filter(
        (post) => post.workspaceId === workspaceId && post.status !== 'published'
      ),
    [scheduledPosts, workspaceId]
  )

  const handleAttachToPost = async (post: ScheduledPost) => {
    setPickerOpen(false)
    setAttaching(true)
    try {
      const existing = post.content?.mediaUrls ?? []
      // Appending, not replacing, and skipping anything already on the post —
      // attaching the same file twice is never what was meant.
      const additions = selectedFiles.map((file) => file.url).filter((url) => !existing.includes(url))

      if (additions.length === 0) {
        toast.info(tToasts('attachAlreadyThere'))
        return
      }

      const token = await user?.getIdToken()
      const response = await fetch('/api/posts/update', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          postId: post.id,
          userId: user?.uid,
          content: { ...post.content, mediaUrls: [...existing, ...additions] },
        }),
      })

      // error-reporting: log-only — the body of a non-OK response may not be
      // JSON; the empty object feeds the message fallback below
      const data = await response.json().catch(() => ({}))
      if (!response.ok || !data.success) {
        // The update route validates media against the bound platform, so a
        // file that platform will not take comes back as a real message.
        toast.error(data.error || tToasts('attachError'))
        return
      }

      // A held ChatGPT send this image completed (#3555): sent, or why not.
      if (data.awaitingSend) showAwaitingSendToast(data.awaitingSend, tToasts)
      else toast.success(tToasts('attachSuccess', { count: additions.length }))
      setSelected(new Set())
      await Promise.all([refreshPosts(), loadMediaFiles()])
    } catch (error) {
      reportClientFailure(error, 'media_page.attach_to_post')
      toast.error(tToasts('attachError'))
    } finally {
      setAttaching(false)
    }
  }

  const openPreview = (file: MediaFile) => {
    setPreviewMediaUrls([file.url])
    setPreviewMediaIndex(0)
  }

  // Paste anywhere on the page, or drop on it: the same hook as the composer
  // and the picker. A pasted image link is stored server-side.
  const { dragActive, dropHandlers } = useMediaPasteDrop({
    workspaceId,
    enabled: !!user?.uid,
    onFiles: (files) => void uploadFiles(files),
    onIngested: () => {
      void loadMediaFiles()
      void loadStorage()
    },
  })


  if (!currentWorkspace) {
    return <BrandedLoading variant="inline" />
  }

  const hasAnyMedia = mediaFiles.length > 0
  const pad = 'px-4 sm:px-6 md:px-7'
  const usageLabel = (file: MediaFile) =>
    file.usedInPosts > 0 ? t('usage', { count: file.usedInPosts }) : t('unused')

  /** "TODAY · WED 11 NOV": the day is spelled out only where it is one day. */
  const groupLabel = (key: 'today' | 'thisWeek' | 'earlier') =>
    key === 'today'
      ? t('groups.todayDated', {
          date: new Date()
            .toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short' })
            .replace(/,/g, ''),
        })
      : t(`groups.${key}`)

  /** "6 files · 2 unused". Unused is the reason to look at an old group at all. */
  const groupMeta = (files: MediaFile[]) => {
    const unused = files.filter((file) => file.usedInPosts === 0).length
    const count = t('groupCount', { count: files.length })
    return unused > 0 ? `${count} · ${t('groupUnused', { count: unused })}` : count
  }

  const sections: MediaTableSection<MediaFile>[] = grouped
    ? grouped.map(({ key, files }) => ({ key, label: groupLabel(key), meta: groupMeta(files), files }))
    : [{ key: 'all', label: null, meta: null, files: shown }]

  const selectedBytes = selectedFiles.reduce((sum, f) => sum + (f.size || 0), 0)
  const blockedSelected = selectedFiles.filter((file) => file.usedInPosts > 0).length

  /** Grid / List. Labelled beside the meter from sm up, icons only in a phone's toolbar. */
  const viewSwitch = (compact: boolean) => (
    <div
      role="group"
      aria-label={t('view.label')}
      className={cn(
        'items-center rounded-[6px] border border-rule bg-white p-[2px]',
        compact ? 'inline-flex sm:hidden' : 'hidden sm:inline-flex'
      )}
    >
      {VIEWS.map(({ key, Icon }) => {
        const active = view === key
        return (
          <button
            key={key}
            type="button"
            onClick={() => setView(key)}
            aria-pressed={active}
            aria-label={compact ? t(`view.${key}`) : undefined}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-[4px] font-sans text-[12.5px] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-flame/40',
              compact ? 'h-[30px] w-[34px] justify-center' : 'h-[26px] px-2.5',
              active ? 'bg-band font-semibold text-ink' : 'text-ink-soft hover:text-ink'
            )}
          >
            <Icon className="h-3.5 w-3.5" />
            {!compact && t(`view.${key}`)}
          </button>
        )
      })}
    </div>
  )

  /** A library video's title, description and time: offered with the page that uses them, and wherever one is already set. */
  const detailsFor = (file: MediaFile) =>
    file.source === 'uploaded' &&
    resolveMediaKind(file) === 'video' &&
    (access.youtubePage || Boolean(file.title || file.description || file.suggestedAt))
      ? () => setDetailsFile(file)
      : undefined

  const renderGrid = (files: MediaFile[]) => (
    <div className="grid grid-cols-3 gap-x-2 gap-y-3 sm:gap-4 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
      {files.map((file) => (
        <MediaCard
          key={file.id}
          file={file}
          selected={selected.has(file.id)}
          selecting={selectedFiles.length > 0}
          measured={dimensions[file.id]}
          usageLabel={usageLabel(file)}
          onOpen={() => openPreview(file)}
          title={file.title ?? undefined}
          onEditDetails={detailsFor(file)}
          editDetailsLabel={t('videoDetails.edit')}
          onToggleSelect={() => toggleSelect(file.id)}
          onMeasure={(size) => measure(file.id, size)}
        />
      ))}
    </div>
  )

  return (
    <PageShell bleed>
      {/* The whole page is the drop zone, outlined while a file is over it. */}
      <div
        {...dropHandlers}
        className={cn(
          'flex-1 min-h-0 overflow-auto',
          dragActive && 'outline-dashed outline-2 -outline-offset-8 outline-flame bg-flame-tint'
        )}
      >
        {/* Header */}
        <header className={cn(pad, 'pt-6 md:pt-8 flex flex-wrap items-start justify-between gap-4')}>
          <div className="min-w-0 flex flex-col gap-1">
            <h1 className="font-ibm-plex font-light text-[24px] leading-[1.15] tracking-[-0.01em] text-ink">
              {t('title')}
            </h1>
            <p className="font-sans text-[13px] text-ink-soft">{t('description')}</p>
            {fromDrive && <p className="font-sans text-[13px] text-ink">{t('drive.hint')}</p>}
          </div>
          <div className="flex w-full flex-wrap items-center gap-3 sm:w-auto">
            {storage && <StorageMeter usedBytes={storage.usedBytes} limitGb={storage.limitGb} />}
            {hasAnyMedia && viewSwitch(false)}
            {/* `?source=drive`: the AI sent the user here after a private
                Drive link (add_media's `driveUrl`); the button is ringed. */}
            <DriveImportButton
              workspaceId={workspaceId}
              onImported={loadMediaFiles}
              highlight={fromDrive}
              className={hasAnyMedia ? undefined : 'ml-auto sm:ml-0'}
            />
            {/* An empty library has its own Upload in the empty state; two
                orange buttons for the same action on one screen. */}
            {hasAnyMedia && (
              <button
                type="button"
                onClick={handleUploadClick}
                disabled={uploading}
                className={flatButtonClass('primary', 'sm', 'ml-auto sm:ml-0')}
              >
                <Upload className="h-3.5 w-3.5" />
                {uploading
                  ? uploadPercent !== null && uploadPercent > 0
                    ? t('uploadingPercent', { percent: uploadPercent })
                    : t('uploadingShort')
                  : t('uploadMedia')}
              </button>
            )}
          </div>
        </header>

        {/* A brand-new workspace says what this page will hold and what is
            still missing. Renders nothing once the workspace has a post. */}
        <FirstRunBanner surface="media" />

        <div className={cn(pad, 'pt-5 pb-8')}>
          {hasAnyMedia && (
            <MediaToolbar
              tabs={TYPE_TABS}
              counts={counts}
              activeTab={typeTab}
              onTabChange={setTypeTab}
              query={query}
              onQueryChange={setQuery}
              sort={sort}
              onSortChange={setSort}
              trailing={viewSwitch(true)}
              labels={{
                tab: (tab) => t(`typeTabs.${tab}`),
                tabsLabel: t('typeTabsLabel'),
                sort: (key) => t(`sort.${key}`),
                sortLabel: t('sort.label'),
                searchPlaceholder: t('searchPlaceholder'),
              }}
            />
          )}

          {/* Count row, or the selection bar in its place. */}
          {hasAnyMedia &&
            !loading &&
            (selectedFiles.length > 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
                <span className="font-sans text-[13px] text-ink">
                  <span className="font-semibold">{tSelection('selected', { count: selectedFiles.length })}</span>
                  <span className="text-ink-soft">
                    {' · '}
                    {tSelection('ofTotal', { count: filtered.length })}
                    {formatBytes(selectedBytes) && ` · ${formatBytes(selectedBytes)}`}
                  </span>
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  {blockedSelected > 0 && (
                    <span className="font-sans text-[12.5px] text-ink-muted">
                      {tSelection('blockedNote', { count: blockedSelected })}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => setPickerOpen(true)}
                    disabled={attaching}
                    className={flatButtonClass()}
                  >
                    <Paperclip className="h-3.5 w-3.5" />
                    {attaching ? tSelection('attaching') : tSelection('attach')}
                  </button>
                  <button type="button" onClick={() => void downloadFiles(selectedFiles)} className={flatButtonClass()}>
                    <Download className="h-3.5 w-3.5" />
                    {tSelection('download')}
                  </button>
                  <button
                    type="button"
                    onClick={() => void deleteFiles(selectedFiles)}
                    disabled={deleting}
                    aria-busy={deleting}
                    className={flatButtonClass('neutral', 'sm', 'text-danger')}
                  >
                    {deleting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                    {deleting ? tSelection('deleting') : tSelection('delete')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelected(new Set())}
                    className="px-1.5 font-sans text-[12.5px] text-ink-soft transition-colors hover:text-ink"
                  >
                    {tSelection('clear')}
                  </button>
                </div>
              </div>
            ) : (
              <p className="py-3 font-sans text-[13px] text-ink">
                <span className="font-semibold">{t('groupCount', { count: filtered.length })}</span>
                <span className="text-ink-soft">
                  {formatBytes(filteredBytes) && ` · ${formatBytes(filteredBytes)}`}
                  <span className="hidden sm:inline">
                    {' · '}
                    {t(`sortHint.${sort}`)}
                    {' · '}
                    {t('paste.hint')}
                  </span>
                </span>
              </p>
            ))}

          {loading ? (
            <BrandedLoading variant="inline" message={t('loading')} />
          ) : filtered.length === 0 ? (
            <AppEmptyState
              icon={ImageIcon}
              art={hasAnyMedia ? undefined : <Anty pose="carrying" height={120} />}
              title={hasAnyMedia ? tEmpty('noMatches') : tEmpty('noMedia')}
              description={hasAnyMedia ? tEmpty('noMatchesDescription') : tEmpty('noMediaDescription')}
              action={
                hasAnyMedia ? undefined : (
                  <button
                    type="button"
                    onClick={handleUploadClick}
                    disabled={uploading}
                    className={flatButtonClass('primary')}
                  >
                    <Upload className="h-3.5 w-3.5" />
                    {tEmpty('uploadFirst')}
                  </button>
                )
              }
            />
          ) : view === 'list' ? (
            <MediaTable
              sections={sections}
              selected={selected}
              measured={dimensions}
              usageLabel={usageLabel}
              shownCount={shown.length}
              totalCount={filtered.length}
              onShowMore={() => setVisible((v) => v + PAGE_SIZE)}
              onToggle={toggleSelect}
              onToggleAll={setMany}
              onOpen={openPreview}
              onEditDetails={detailsFor}
              onDownload={(file) => void downloadFiles([file])}
              onDelete={(file) => void deleteFiles([file])}
              onMeasure={measure}
            />
          ) : (
            <>
              {sections.map((section) => (
                <section key={section.key}>
                  {section.label && (
                    <div className="flex items-center justify-between gap-3 pb-2.5 pt-4">
                      <h2 className="font-mono text-[10.5px] uppercase tracking-[0.1em] text-ink-soft">
                        {section.label}
                      </h2>
                      <span className="font-mono text-[10.5px] text-ink-muted tabular-nums">{section.meta}</span>
                    </div>
                  )}
                  {renderGrid(section.files)}
                </section>
              ))}

              {filtered.length > shown.length && (
                <div className="flex justify-center pt-6">
                  <button
                    type="button"
                    onClick={() => setVisible((v) => v + PAGE_SIZE)}
                    className={flatButtonClass()}
                  >
                    {t('showMore', { count: filtered.length - shown.length })}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="image/jpeg,image/jpg,image/png,image/gif,image/webp,image/avif,image/apng,video/*,application/pdf"
        onChange={handleFileSelect}
        // sr-only, not hidden: display:none drops the input from the
        // accessibility tree, so browser agents had no file input to upload into.
        className="sr-only"
        tabIndex={-1}
        aria-label={t('uploadMedia')}
      />

      <DraftSelectionDialog
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        drafts={attachablePosts}
        isLoading={false}
        onSelectDraft={handleAttachToPost}
        socialAccounts={socialAccounts}
        title={t('attach.title', { count: selectedFiles.length })}
        description={t('attach.description')}
        emptyLabel={t('attach.empty')}
      />

      {detailsFile && (
        <VideoDetailsDialog
          workspaceId={workspaceId}
          file={detailsFile}
          timeZone={currentWorkspace.settings?.defaultPostingSchedule?.timezone || resolveLocalZone()}
          onClose={() => setDetailsFile(null)}
          onSaved={(id, details) => setLibraryFiles((files) => files.map((f) => (f.id === id ? { ...f, ...details } : f)))}
        />
      )}

      {previewMediaUrls && (
        <MediaPreviewDialog
          mediaUrls={previewMediaUrls}
          initialIndex={previewMediaIndex}
          open={!!previewMediaUrls}
          onOpenChange={(open) => !open && setPreviewMediaUrls(null)}
        />
      )}
    </PageShell>
  )
}

/**
 * The owner's media storage across every workspace they own, against the
 * plan's allowance: "6.1 GB of 25 GB", the percentage, a thin bar. With no
 * allowance on record it is the used figure alone.
 */
function StorageMeter({ usedBytes, limitGb }: { usedBytes: number; limitGb: number | null }) {
  const t = useTranslations('media.storage')
  const used = formatStorageGb(usedBytes)
  if (limitGb === null) {
    return (
      <span title={t('meterTitle')} className="font-mono text-[11px] text-ink-soft tabular-nums">
        {t('meterNoLimit', { used })}
      </span>
    )
  }
  const ratio = limitGb > 0 ? usedBytes / gbToBytes(limitGb) : 1
  const percent = Math.min(100, Math.round(ratio * 100))
  const tight = percent >= 90
  return (
    <div title={t('meterTitle')} className="flex min-w-[150px] flex-1 flex-col gap-1.5 sm:w-[170px] sm:flex-none">
      <span className="flex items-baseline justify-between gap-3 font-mono text-[11px] tabular-nums">
        <span className="text-ink">{t('meter', { used, limit: limitGb })}</span>
        <span className={tight ? 'text-danger' : 'text-ink-muted'}>{percent}%</span>
      </span>
      <span
        role="progressbar"
        aria-label={t('meterTitle')}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        className="block h-[3px] w-full overflow-hidden rounded-full bg-rule"
      >
        <span
          className={cn('block h-full rounded-full', tight ? 'bg-danger' : 'bg-ink')}
          style={{ width: `${Math.max(percent, usedBytes > 0 ? 2 : 0)}%` }}
        />
      </span>
    </div>
  )
}
