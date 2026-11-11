'use client'

import { apiResponseError, reportClientFailure } from '@/lib/client-failure'
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { useParams } from 'next/navigation'
import { toast } from 'sonner'
import {
  Check,
  Download,
  Grid2x2,
  Image as ImageIcon,
  LayoutGrid,
  List,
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
import { RaisedButton } from '@/components/ui/raised-button'
import { PageHeader, PageShell } from '@/components/ui/app-page'
import { StorageService } from '@/services/storage-service'
import { resolveVideoDurationForUpload } from '@/lib/media/video-duration-probe'
import { MediaPreviewDialog } from '@/components/posts/dialogs/media-preview-dialog'
import { DraftSelectionDialog } from '@/components/workspace/compose/draft-selection-dialog'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import type { ScheduledPost } from '@/types/database'
import { MediaCard, type MediaDensity } from '@/components/media/media-card'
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
  type MediaKind,
} from '@/lib/media/media-display'
import { useMediaLibrary, type LibraryMediaFile } from '@/lib/media/use-media-library'
import { formatUploadCap, uploadCapForFile } from '@/lib/media/upload-limits'
import { cn } from '@/lib/utils'
import { formatStorageGb } from '@/lib/media/storage-format'
import { isStorageLimitError, showStorageLimitToast } from '@/lib/media/storage-limit-client'
import { GROUP_LABEL, META_TEXT } from '@/components/ui/text-styles'
import { useMediaPasteDrop } from '@/hooks/use-media-paste-drop'

type MediaFile = LibraryMediaFile

const TYPE_TABS: MediaTypeTab[] = ['all', 'image', 'video', 'document', 'unused']

const DENSITIES: Array<{ key: MediaDensity; Icon: typeof Grid2x2 }> = [
  { key: 'comfortable', Icon: Grid2x2 },
  { key: 'compact', Icon: LayoutGrid },
  { key: 'list', Icon: List },
]

/** How many files render before "show more". Keeps a 500-file library cheap. */
const PAGE_SIZE = 48

export default function MediaPage() {
  const t = useTranslations('media')
  const tEmpty = useTranslations('media.empty')
  const tToasts = useTranslations('media.toasts')
  const tStorage = useTranslations('media.storage')

  const params = useParams()
  const workspaceId = params.workspaceId as string

  const { currentWorkspace, scheduledPosts, refreshPosts } = useWorkspace()
  const { socialAccounts } = useSocialAccounts()
  const { user } = useAuth()

  const [uploading, setUploading] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const [query, setQuery] = useState('')
  const [typeTab, setTypeTab] = useState<MediaTypeTab>('all')
  const [sort, setSort] = useState<MediaSortKey>('newest')
  const [density, setDensity] = useState<MediaDensity>('compact')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [attaching, setAttaching] = useState(false)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [visible, setVisible] = useState(PAGE_SIZE)

  /**
   * Intrinsic sizes, learned as thumbnails load.
   *
   * We never stored width and height, so the caption would otherwise have
   * nothing to show for a file whose byte size was also never recorded — which
   * is every file discovered from a post rather than uploaded here.
   */
  const [dimensions, setDimensions] = useState<Record<string, { width: number; height: number }>>({})

  const [previewMediaUrls, setPreviewMediaUrls] = useState<string[] | null>(null)
  const [previewMediaIndex, setPreviewMediaIndex] = useState(0)

  const {
    files: mediaFiles,
    loading,
    reload: loadMediaFiles,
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

  const totalBytes = useMemo(() => mediaFiles.reduce((sum, f) => sum + (f.size || 0), 0), [mediaFiles])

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

  const measure = useCallback((id: string, size: { width: number; height: number }) => {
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
      if (file.size > sizeLimit) {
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

    setUploading(true)
    try {
      toast.info(tToasts('uploading', { count: validFiles.length }))

      await Promise.all(
        validFiles.map(async (file) => {
          const url = await StorageService.uploadWorkspaceMedia(workspaceId, file)

          let fileType: MediaKind = 'other'
          if (file.type.startsWith('image/')) fileType = 'image'
          else if (file.type.startsWith('video/')) fileType = 'video'
          else if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf'))
            fileType = 'document'

          // Measured here rather than at publish time: a video's length is the
          // one platform limit nothing enforced until the Cloud Task had
          // already downloaded the file and the user had left.
          const durationSeconds = await resolveVideoDurationForUpload(file)

          const token = await user.getIdToken()
          const registered = await fetch(`/api/workspace/${workspaceId}/media`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              url,
              name: file.name,
              type: fileType,
              size: file.size,
              userId: user.uid,
              tags: [],
              durationSeconds,
            }),
          })
          if (!registered.ok) {
            // Refused after the bytes were stored (the storage limit, when
            // several files passed the pre-upload check together): the file
            // is not in the library, so it does not stay in the bucket either.
            const refusal = await apiResponseError(registered, 'Failed to save media to the library')
            await StorageService.deleteFile(url)
            throw refusal
          }
        })
      )

      toast.success(tToasts('uploadSuccess'))
      await loadMediaFiles()
    } catch (error) {
      // Through the classifier: a dropped connection or a server refusal is a
      // counted outcome, not an issue (both filed as `$exception` before).
      reportClientFailure(error, 'media_page.file_select')
      if (isStorageLimitError(error)) {
        showStorageLimitToast(error, tStorage)
        await loadMediaFiles()
      } else {
        toast.error(tToasts('uploadError'))
      }
    } finally {
      setUploading(false)
      void loadStorage()
    }
  }

  /**
   * The library record first, then the file, and the file only once the server
   * has agreed. The server refuses a file a post still uses (409), which is
   * the check that holds when this page's usage count is stale; deleting the
   * file first used to remove it whatever the server then said.
   *
   * @returns false when the server refused because a post uses the file.
   */
  const deleteOne = async (mediaFile: MediaFile): Promise<boolean> => {
    if (mediaFile.source === 'uploaded') {
      const token = await user?.getIdToken()
      const response = await fetch(`/api/workspace/${workspaceId}/media?mediaId=${mediaFile.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      })
      if (response.status === 409) return false
      if (!response.ok) throw await apiResponseError(response, 'Failed to delete media')
    }
    await StorageService.deletePostMedia(mediaFile.url)
    return true
  }

  const handleDeleteSelected = async () => {
    // A file on a post is not deletable: removing it would break the post that
    // renders it. Refused per file rather than for the whole batch, so a mixed
    // selection still deletes what it can.
    const deletable = selectedFiles.filter((file) => file.usedInPosts === 0)
    const blockedHere = selectedFiles.length - deletable.length

    if (deletable.length === 0) {
      toast.error(tToasts('cannotDeleteSome', { count: blockedHere }))
      return
    }

    try {
      const deleted = await Promise.all(deletable.map(deleteOne))
      const blocked = blockedHere + deleted.filter((ok) => !ok).length
      if (blocked > 0) toast.error(tToasts('cannotDeleteSome', { count: blocked }))
      if (deleted.some(Boolean)) toast.success(tToasts('deleteSuccess'))
      setSelected(new Set())
      await loadMediaFiles()
      void loadStorage()
    } catch (error) {
      reportClientFailure(error, 'media_page.delete')
      toast.error(tToasts('deleteError'))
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

  const handleDownloadSelected = async () => {
    try {
      toast.info(tToasts('downloadPreparing'))
      // Sequential: each one appends an anchor and clicks it, and browsers
      // suppress a burst of simultaneous downloads as a popup.
      for (const file of selectedFiles) {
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

      toast.success(tToasts('attachSuccess', { count: additions.length }))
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
  const countChip =
    formatBytes(totalBytes) === null
      ? t('countChip', { count: mediaFiles.length })
      : t('countChipWithSize', { count: mediaFiles.length, size: formatBytes(totalBytes) as string })

  const gridClass =
    density === 'compact'
      ? 'grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-6 gap-4'
      : 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4'

  const renderFiles = (files: MediaFile[]) => (
    <div className={density === 'list' ? 'flex flex-col gap-2' : gridClass}>
      {files.map((file) => (
        <MediaCard
          key={file.id}
          file={file}
          density={density}
          selected={selected.has(file.id)}
          dimensions={dimensions[file.id]}
          unusedLabel={t('unused')}
          usedLabel={t('usedInPosts')}
          onOpen={() => openPreview(file)}
          onToggleSelect={() => toggleSelect(file.id)}
          onMeasure={(size) => measure(file.id, size)}
        />
      ))}
    </div>
  )

  return (
    <PageShell bleed>
      {/* Topbar */}
      <div className="shrink-0 px-4 sm:px-6 md:px-10 pt-6 md:pt-8">
        <PageHeader
          look="landing"
          eyebrow={hasAnyMedia ? `${t('title')} · ${countChip}` : t('title')}
          title={t('title')}
          description={
            storage ? (
              <>
                {t('description')}
                <span className="mt-1 block font-mono text-[12px] tracking-[0.04em] text-ink-soft">
                  {storage.limitGb === null
                    ? tStorage('usageNoLimit', { used: formatStorageGb(storage.usedBytes) })
                    : tStorage('usage', { used: formatStorageGb(storage.usedBytes), limit: storage.limitGb })}
                </span>
              </>
            ) : (
              t('description')
            )
          }
          actions={
              <div className="flex items-center gap-2.5">
                {hasAnyMedia && (
                  <div
                    role="group"
                    aria-label={t('density.label')}
                    className="flex border-[1.5px] border-[#D8D3C9] rounded-[4px] overflow-hidden"
                  >
                    {DENSITIES.map(({ key, Icon }, i) => {
                      const active = density === key
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setDensity(key)}
                          aria-pressed={active}
                          aria-label={t(`density.${key}`)}
                          title={t(`density.${key}`)}
                          className={cn(
                            'w-[34px] h-[34px] flex items-center justify-center transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-flame/40',
                            i < DENSITIES.length - 1 && 'border-r-[1.5px] border-[#D8D3C9]',
                            active ? 'bg-flame-tint text-flame' : 'bg-paper text-[#8C857D] hover:text-ink'
                          )}
                        >
                          <Icon className="w-3.5 h-3.5" />
                        </button>
                      )
                    })}
                  </div>
                )}

                {/* An empty library has its own Upload in the empty state; two
                    orange buttons for the same action on one screen. */}
                {hasAnyMedia && (
                  <RaisedButton
                    variant="primary"
                    onClick={handleUploadClick}
                    disabled={uploading}
                    className="flex items-center gap-2 px-[17px] py-2.5 font-sans text-[13px] font-semibold"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    {uploading ? t('uploadingShort') : t('uploadMedia')}
                  </RaisedButton>
                )}
              </div>
          }
        />
      </div>

      {/* A brand-new workspace says what this page will hold and what is
          still missing. Renders nothing once the workspace has a post. */}
      <FirstRunBanner surface="media" />

      {/* Toolbar */}
      {hasAnyMedia && (
        <MediaToolbar
          className="shrink-0 px-4 sm:px-8 py-3.5 border-b border-rule"
          tabs={TYPE_TABS}
          counts={counts}
          activeTab={typeTab}
          onTabChange={setTypeTab}
          query={query}
          onQueryChange={setQuery}
          sort={sort}
          onSortChange={setSort}
          labels={{
            tab: (tab) => t(`typeTabs.${tab}`),
            sort: (key) => t(`sort.${key}`),
            sortLabel: t('sort.label'),
            searchPlaceholder: t('searchPlaceholder'),
          }}
        />
      )}

      {/* Selection bar */}
      {selectedFiles.length > 0 && (
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-4 px-4 sm:px-8 py-[11px] bg-flame-tint border-b-[1.5px] border-flame">
          <div className="flex items-center gap-[11px]">
            <span className="flex h-[15px] w-[15px] items-center justify-center rounded-[3px] bg-flame">
              <Check className="h-2.5 w-2.5 text-white" strokeWidth={3} />
            </span>
            <span className="font-sans text-[13px] font-semibold text-ink">
              {t('selection.count', { count: selectedFiles.length })}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-[9px]">
            <button
              type="button"
              onClick={() => setPickerOpen(true)}
              disabled={attaching}
              className="flex items-center gap-[7px] px-3 py-[7px] bg-paper border-[1.5px] border-ink rounded-[3px] font-sans text-[12px] font-semibold text-ink hover:bg-band transition-colors disabled:opacity-50"
            >
              <Paperclip className="w-[13px] h-[13px]" />
              {attaching ? t('selection.attaching') : t('selection.attach')}
            </button>
            <button
              type="button"
              onClick={handleDownloadSelected}
              className="flex items-center gap-[7px] px-3 py-[7px] bg-paper border-[1.5px] border-ink rounded-[3px] font-sans text-[12px] font-semibold text-ink hover:bg-band transition-colors"
            >
              <Download className="w-[13px] h-[13px]" />
              {t('selection.download')}
            </button>
            <button
              type="button"
              onClick={handleDeleteSelected}
              className="flex items-center gap-[7px] px-3 py-[7px] bg-paper border-[1.5px] border-ink rounded-[3px] font-sans text-[12px] font-semibold text-[#B3261E] hover:bg-band transition-colors"
            >
              <Trash2 className="w-[13px] h-[13px]" />
              {t('selection.delete')}
            </button>
            <button
              type="button"
              onClick={() => setSelected(new Set())}
              className="px-1 font-sans text-[12px] font-semibold text-ink-soft hover:text-ink transition-colors"
            >
              {t('selection.clear')}
            </button>
          </div>
        </div>
      )}

      {/* Library. The drop zone, outlined while a file is dragged over it. */}
      <div
        {...dropHandlers}
        className={cn(
          'flex-1 min-h-0 overflow-auto px-4 sm:px-8 pb-8',
          dragActive && 'outline-dashed outline-2 -outline-offset-8 outline-flame bg-flame-tint'
        )}
      >
        <p className="pt-3 font-mono text-[11px] text-ink-faint">{t('paste.hint')}</p>
        {loading ? (
          <BrandedLoading variant="inline" message={t('loading')} />
        ) : filtered.length === 0 ? (
          <AppEmptyState
            icon={ImageIcon}
            art={hasAnyMedia ? undefined : <Anty pose="carrying" height={120} />}
            title={hasAnyMedia ? tEmpty('noMatches') : tEmpty('noMedia')}
            description={
              hasAnyMedia ? tEmpty('noMatchesDescription') : tEmpty('noMediaDescription')
            }
            action={
              hasAnyMedia ? undefined : (
                <RaisedButton
                  variant="primary"
                  onClick={handleUploadClick}
                  disabled={uploading}
                  className="gap-2 px-4 py-2.5 font-sans text-[13px] font-semibold"
                >
                  <Upload className="w-3.5 h-3.5" />
                  {tEmpty('uploadFirst')}
                </RaisedButton>
              )
            }
          />
        ) : (
          <>
            {grouped
              ? grouped.map(({ key, files }) => (
                  <section key={key}>
                    <div className="flex items-center justify-between px-[2px] pt-[18px] pb-2.5">
                      <h2 className={GROUP_LABEL}>
                        {t(`groups.${key}`)}
                      </h2>
                      <span className={META_TEXT}>
                        {t('groupCount', { count: files.length })}
                        {/* Unused is the reason to look at an old group at all —
                            it is what you would clear out or finally use. */}
                        {(() => {
                          const unused = files.filter((file) => file.usedInPosts === 0).length
                          return unused > 0 ? ` · ${t('groupUnused', { count: unused })}` : null
                        })()}
                      </span>
                    </div>
                    {renderFiles(files)}
                  </section>
                ))
              : <div className="pt-[18px]">{renderFiles(shown)}</div>}

            {filtered.length > shown.length && (
              <div className="flex justify-center pt-6">
                <button
                  type="button"
                  onClick={() => setVisible((v) => v + PAGE_SIZE)}
                  className="px-4 py-2 bg-paper border-[1.5px] border-[#D8D3C9] rounded-[4px] font-sans text-[13px] font-semibold text-ink-soft hover:border-ink hover:text-ink transition-colors"
                >
                  {t('showMore', { count: filtered.length - shown.length })}
                </button>
              </div>
            )}
          </>
        )}
      </div>

      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="image/jpeg,image/jpg,image/png,image/gif,image/avif,image/apng,video/*,application/pdf"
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
