'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { useParams } from 'next/navigation'
import { toast } from 'sonner'
import {
  ArrowUpDown,
  Check,
  ChevronDown,
  Download,
  Grid2x2,
  Image as ImageIcon,
  LayoutGrid,
  List,
  Paperclip,
  Search,
  Trash2,
  Upload,
} from 'lucide-react'

import { reportHandledError } from '@/lib/error-reporting'
import { useWorkspace } from '@/contexts/workspace-context'
import { useAuth } from '@/components/auth/auth-context'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { AppEmptyState } from '@/components/ui/app-surface'
import { RaisedButton } from '@/components/ui/raised-button'
import { PageShell } from '@/components/ui/app-page'
import { StorageService } from '@/services/storage-service'
import { MediaPreviewDialog } from '@/components/posts/dialogs/media-preview-dialog'
import { DraftSelectionDialog } from '@/components/workspace/compose/draft-selection-dialog'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import type { ScheduledPost } from '@/types/database'
import { MediaCard, type MediaDensity } from '@/components/media/media-card'
import {
  formatBytes,
  groupMediaByDate,
  resolveMediaKind,
  type MediaKind,
} from '@/lib/media/media-display'
import { cn } from '@/lib/utils'

interface MediaFile {
  id: string
  url: string
  name: string
  type: MediaKind
  size: number
  uploadedAt: Date
  uploadedBy: string
  usedInPosts: number
  /** Where it came from: uploaded here, or discovered on a post. */
  source?: 'uploaded' | 'post'
  tags?: string[]
}

type TypeTab = 'all' | 'image' | 'video' | 'document' | 'unused'
type SortKey = 'newest' | 'oldest' | 'largest' | 'name'

const TYPE_TABS: TypeTab[] = ['all', 'image', 'video', 'document', 'unused']
const SORTS: SortKey[] = ['newest', 'oldest', 'largest', 'name']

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

  const params = useParams()
  const workspaceId = params.workspaceId as string

  const { currentWorkspace, scheduledPosts, refreshPosts } = useWorkspace()
  const { socialAccounts } = useSocialAccounts()
  const { user } = useAuth()

  const [mediaFiles, setMediaFiles] = useState<MediaFile[]>([])
  const [loading, setLoading] = useState(true)
  const [uploading, setUploading] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const [query, setQuery] = useState('')
  const [typeTab, setTypeTab] = useState<TypeTab>('all')
  const [sort, setSort] = useState<SortKey>('newest')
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

  const loadMediaFiles = useCallback(async () => {
    try {
      setLoading(true)

      // 1. Uploaded media, from Firestore.
      const token = await user?.getIdToken()
      const response = await fetch(`/api/workspace/${workspaceId}/media`, {
        headers: { Authorization: `Bearer ${token}` },
      })
      const uploadedMediaFiles: MediaFile[] = []

      if (response.ok) {
        const { media } = await response.json()
        media.forEach(
          (m: {
            id: string
            url: string
            name: string
            type: MediaKind
            size?: number
            uploadedAt: string
            uploadedBy: string
            usedInPosts?: number
            tags?: string[]
          }) => {
            uploadedMediaFiles.push({
              id: m.id,
              url: m.url,
              name: m.name,
              type: m.type,
              size: m.size || 0,
              uploadedAt: new Date(m.uploadedAt),
              uploadedBy: m.uploadedBy,
              usedInPosts: m.usedInPosts || 0,
              source: 'uploaded',
              tags: m.tags || [],
            })
          }
        )
      }

      // 2. Media referenced by posts, so usage counts are real.
      const workspacePosts = scheduledPosts.filter((p) => p.workspaceId === workspaceId)
      const mediaUrlsMap = new Map<string, { count: number; post: (typeof scheduledPosts)[0] }>()

      workspacePosts.forEach((post) => {
        post.content?.mediaUrls?.forEach((url) => {
          const existing = mediaUrlsMap.get(url)
          if (existing) existing.count++
          else mediaUrlsMap.set(url, { count: 1, post })
        })
      })

      // 3. Apply those counts to the uploaded files.
      uploadedMediaFiles.forEach((file) => {
        const usage = mediaUrlsMap.get(file.url)
        if (usage) {
          file.usedInPosts = usage.count
          mediaUrlsMap.delete(file.url)
        }
      })

      // 4. Whatever is left is on a post but not in the library.
      const postMediaFiles: MediaFile[] = []
      for (const [url, data] of Array.from(mediaUrlsMap.entries())) {
        try {
          const pathMatch = url.match(/\/o\/(.+?)(\?|$)/)
          const decodedPath = pathMatch ? decodeURIComponent(pathMatch[1]) : ''
          const fileName = (decodedPath.split('/').pop() || 'unknown').split('?')[0]

          postMediaFiles.push({
            id: url,
            url,
            name: fileName,
            type: resolveMediaKind({ name: fileName, url }),
            size: 0,
            uploadedAt: data.post.createdAt || new Date(),
            uploadedBy: data.post.ownerId || data.post.createdBy || 'unknown',
            usedInPosts: data.count,
            source: 'post',
          })
        } catch (error) {
          reportHandledError(error, 'media_page.load')
        }
      }

      setMediaFiles([...uploadedMediaFiles, ...postMediaFiles])
    } catch (error) {
      reportHandledError(error, 'media_page.load_files')
      toast.error(tToasts('loadError'))
    } finally {
      setLoading(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceId, scheduledPosts, user])

  useEffect(() => {
    if (currentWorkspace && scheduledPosts.length >= 0) {
      loadMediaFiles()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentWorkspace, scheduledPosts, workspaceId])

  /** Counts label every tab, so they must come from the search-filtered set. */
  const searched = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return mediaFiles
    return mediaFiles.filter((file) => file.name.toLowerCase().includes(needle))
  }, [mediaFiles, query])

  const counts = useMemo(() => {
    const base: Record<TypeTab, number> = { all: 0, image: 0, video: 0, document: 0, unused: 0 }
    for (const file of searched) {
      base.all += 1
      const kind = resolveMediaKind(file)
      if (kind === 'image' || kind === 'video' || kind === 'document') base[kind] += 1
      if (file.usedInPosts === 0) base.unused += 1
    }
    return base
  }, [searched])

  const filtered = useMemo(() => {
    const matching = searched.filter((file) => {
      if (typeTab === 'all') return true
      if (typeTab === 'unused') return file.usedInPosts === 0
      return resolveMediaKind(file) === typeTab
    })

    const sorted = [...matching]
    sorted.sort((a, b) => {
      switch (sort) {
        case 'oldest':
          return a.uploadedAt.getTime() - b.uploadedAt.getTime()
        case 'largest':
          return b.size - a.size
        case 'name':
          return a.name.localeCompare(b.name)
        default:
          return b.uploadedAt.getTime() - a.uploadedAt.getTime()
      }
    })
    return sorted
  }, [searched, typeTab, sort])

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

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || [])

    // Reset the input so the same file can be selected again
    if (fileInputRef.current) fileInputRef.current.value = ''
    if (files.length === 0) return

    const validFiles = files.filter((file) => {
      const isImage = file.type.startsWith('image/')
      const isVideo = file.type.startsWith('video/')
      const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')
      // PDFs allow up to 100MB (LinkedIn document post limit); images/videos 10MB
      const sizeLimit = isPdf ? 100 * 1024 * 1024 : 10 * 1024 * 1024

      if (!isImage && !isVideo && !isPdf) {
        toast.error(tToasts('invalidFile', { filename: file.name }))
        return false
      }
      if (file.size > sizeLimit) {
        toast.error(tToasts('fileTooLarge', { filename: file.name }))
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

          const token = await user.getIdToken()
          await fetch(`/api/workspace/${workspaceId}/media`, {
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
            }),
          })
        })
      )

      toast.success(tToasts('uploadSuccess'))
      await loadMediaFiles()
    } catch (error) {
      reportHandledError(error, 'media_page.file_select')
      toast.error(tToasts('uploadError'))
    } finally {
      setUploading(false)
    }
  }

  const deleteOne = async (mediaFile: MediaFile) => {
    await StorageService.deletePostMedia(mediaFile.url)
    if (mediaFile.source === 'uploaded') {
      const token = await user?.getIdToken()
      await fetch(`/api/workspace/${workspaceId}/media?mediaId=${mediaFile.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      })
    }
  }

  const handleDeleteSelected = async () => {
    // A file on a post is not deletable: removing it would break the post that
    // renders it. Refused per file rather than for the whole batch, so a mixed
    // selection still deletes what it can.
    const deletable = selectedFiles.filter((file) => file.usedInPosts === 0)
    const blocked = selectedFiles.length - deletable.length

    if (blocked > 0) toast.error(tToasts('cannotDeleteSome', { count: blocked }))
    if (deletable.length === 0) return

    try {
      await Promise.all(deletable.map(deleteOne))
      toast.success(tToasts('deleteSuccess'))
      setSelected(new Set())
      await loadMediaFiles()
    } catch (error) {
      reportHandledError(error, 'media_page.delete')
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
      reportHandledError(error, 'media_page.download')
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
      reportHandledError(error, 'media_page.attach_to_post')
      toast.error(tToasts('attachError'))
    } finally {
      setAttaching(false)
    }
  }

  const openPreview = (file: MediaFile) => {
    setPreviewMediaUrls([file.url])
    setPreviewMediaIndex(0)
  }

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
      <header className="shrink-0 flex flex-wrap items-center justify-between gap-4 px-4 sm:px-8 py-[18px] border-b border-[#D8D3C9]">
        <div className="flex items-center gap-3">
          <h1 className="font-sans font-semibold text-[22px] leading-[1.15] tracking-[-0.015em] text-ink">
            {t('title')}
          </h1>
          {hasAnyMedia && (
            <span className="px-2 py-[5px] bg-band border border-[#D8D3C9] rounded-[3px] font-mono text-[10px] font-semibold tracking-[0.09em] text-ink-muted">
              {countChip}
            </span>
          )}
        </div>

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

          <RaisedButton
            variant="primary"
            onClick={handleUploadClick}
            disabled={uploading}
            className="flex items-center gap-2 px-[17px] py-2.5 font-sans text-[13px] font-semibold"
          >
            <Upload className="w-3.5 h-3.5" />
            {uploading ? t('uploadingShort') : t('uploadMedia')}
          </RaisedButton>
        </div>
      </header>

      {/* Toolbar */}
      {hasAnyMedia && (
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-4 px-4 sm:px-8 py-3.5 border-b border-rule">
          <div className="flex shadow-[0_2px_0_0_theme(colors.lift)] border-[1.5px] border-ink rounded-[4px] overflow-hidden">
            {TYPE_TABS.map((tab, i) => {
              const active = typeTab === tab
              return (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setTypeTab(tab)}
                  aria-pressed={active}
                  className={cn(
                    'flex items-center gap-[7px] px-[14px] py-[9px] font-sans text-[13px] transition-colors',
                    i < TYPE_TABS.length - 1 && 'border-r-[1.5px] border-ink',
                    active
                      ? 'bg-flame-tint text-ink font-semibold'
                      : 'bg-paper text-ink-soft hover:bg-band'
                  )}
                >
                  {t(`typeTabs.${tab}`)}
                  <span
                    className={cn(
                      'font-mono text-[11px] font-semibold tabular-nums',
                      active ? 'text-flame' : 'text-[#8C857D]'
                    )}
                  >
                    {counts[tab]}
                  </span>
                </button>
              )
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-2 w-[220px] max-w-full px-3 py-[9px] bg-paper border-[1.5px] border-[#D8D3C9] rounded-[4px] focus-within:border-ink transition-colors">
              <Search className="w-3.5 h-3.5 shrink-0 text-[#8C857D]" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('searchPlaceholder')}
                aria-label={t('searchPlaceholder')}
                className="w-full bg-transparent font-sans text-[13px] text-ink placeholder:text-ink-muted focus:outline-none"
              />
            </div>

            <div className="relative flex items-center gap-2 px-3 py-[9px] bg-paper border-[1.5px] border-[#D8D3C9] rounded-[4px] focus-within:border-ink transition-colors">
              <ArrowUpDown className="w-[13px] h-[13px] shrink-0 text-[#8C857D]" />
              <select
                value={sort}
                onChange={(e) => setSort(e.target.value as SortKey)}
                aria-label={t('sort.label')}
                className="appearance-none bg-transparent pr-4 font-sans text-[13px] text-ink-soft focus:outline-none cursor-pointer"
              >
                {SORTS.map((key) => (
                  <option key={key} value={key}>
                    {t(`sort.${key}`)}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-3 w-3 h-3 text-[#8C857D]" />
            </div>
          </div>
        </div>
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

      {/* Library */}
      <div className="flex-1 min-h-0 overflow-auto px-4 sm:px-8 pb-8">
        {loading ? (
          <BrandedLoading variant="inline" message={t('loading')} />
        ) : filtered.length === 0 ? (
          <AppEmptyState
            icon={ImageIcon}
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
                      <h2 className="font-mono text-[9px] font-semibold tracking-[0.155em] text-ink">
                        {t(`groups.${key}`)}
                      </h2>
                      <span className="font-mono text-[9px] tracking-[0.09em] text-[#8C857D]">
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
        className="hidden"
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
