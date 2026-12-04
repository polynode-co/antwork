'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { File as FileIcon, Paperclip, Play, SquareCheck, Upload, X } from 'lucide-react'

import { cn } from '@/lib/utils'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { RaisedButton } from '@/components/ui/raised-button'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { MediaCard } from '@/components/media/media-card'
import {
  MediaToolbar,
  filterAndSortMedia,
  type MediaSortKey,
  type MediaTypeTab,
} from '@/components/media/media-toolbar'
import { formatBytes, mediaDisplayUrl, resolveMediaKind } from '@/lib/media/media-display'
import { useMediaLibrary, type LibraryMediaFile } from '@/lib/media/use-media-library'
import { readVideoDurationFromFile } from '@/lib/media/video-duration-probe'
import { checkDurationSeconds } from '@/lib/platforms/common/video-duration-check'
import { MediaFile } from '@/components/ui/media-upload'
import { validateMediaForPlatform, type MediaType } from '@/lib/platforms/client'
import { useMediaPasteDrop } from '@/hooks/use-media-paste-drop'

/**
 * Pick media for a post: the workspace library and a fresh upload, in one view.
 *
 * This used to be two tabs — "Upload from Computer" and "Select from Workspace"
 * — which made the two halves exclusive in the UI while `handleConfirm` has
 * always submitted both together. Picking a library file and dropping a new one
 * in the same visit meant finding a tab you had no reason to think still held a
 * selection. The library is now the view, and uploading is a cell in it.
 *
 * The grid, the cards and the toolbar are the media library page's, imported
 * rather than restyled, so a file looks and reads the same wherever you meet it.
 */

const TYPE_TABS: MediaTypeTab[] = ['all', 'image', 'video', 'document']

interface UploadMediaModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onSelectMedia: (files: MediaFile[]) => void
  workspaceId: string
  selectedPlatforms: string[]
  socialAccounts: Array<{ id: string; platform: string }>
  /**
   * What the post already carries, so a platform's per-post limits count it.
   * Compose passed `[]` here, which let a second video through the picker on a
   * TikTok post that already had its one.
   */
  attachedMediaTypes: MediaType[]
  acceptTypes?: string
}

/**
 * A file chosen from disk but not yet added to the post.
 *
 * Rendered beside the library rather than in a list of its own: it is a
 * selection like any other, and the only thing that distinguishes it is that it
 * has nowhere to be un-selected from except here.
 */
function PendingCard({
  file,
  previewUrl,
  newLabel,
  removeLabel,
  onRemove,
}: {
  file: File
  previewUrl: string
  newLabel: string
  removeLabel: string
  onRemove: () => void
}) {
  const kind = resolveMediaKind({ name: file.name, type: file.type.split('/')[0] })
  const isImage = file.type.startsWith('image/')
  const isVideo = file.type.startsWith('video/')

  return (
    <div className="relative flex flex-col overflow-hidden rounded-[4px] border-2 border-flame bg-paper shadow-[0_2px_0_0_theme(colors.lift)]">
      <div className="relative h-[104px] w-full shrink-0 overflow-hidden border-b border-rule bg-band">
        {isImage ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={previewUrl} alt={file.name} className="h-full w-full object-cover" />
        ) : isVideo ? (
          <>
            <video src={previewUrl} className="h-full w-full object-cover" preload="metadata" muted playsInline />
            <span className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <Play className="h-5 w-5 fill-white text-white drop-shadow" />
            </span>
          </>
        ) : (
          <div className="flex h-full w-full items-center justify-center">
            <FileIcon className="h-7 w-7 text-[#8C857D]" />
          </div>
        )}
        <span className="absolute left-2 top-2 z-[2] rounded-[3px] bg-flame px-[6px] py-[3px] font-mono text-[8px] font-semibold tracking-[0.075em] text-ink">
          {newLabel}
        </span>
        <button
          type="button"
          onClick={onRemove}
          aria-label={removeLabel}
          className="absolute right-2 top-2 z-[2] flex h-[19px] w-[19px] items-center justify-center rounded-[3px] border-[1.5px] border-[#D8D3C9] bg-paper text-[#8C857D] transition-colors hover:border-ink hover:text-ink"
        >
          <X className="h-[11px] w-[11px]" />
        </button>
        {kind !== 'image' && (
          <span className="absolute bottom-2 left-2 z-[3] rounded-[3px] bg-ink px-[7px] py-[3px] font-mono text-[8px] font-semibold text-white">
            {kind === 'video' ? 'MP4' : kind === 'document' ? 'PDF' : 'FILE'}
          </span>
        )}
      </div>
      <div className="flex w-full shrink-0 items-center justify-between gap-2 px-2.5 py-2">
        <span className="truncate font-mono text-[9px] text-ink-muted tabular-nums">
          {formatBytes(file.size) ?? file.name}
        </span>
      </div>
    </div>
  )
}

export function UploadMediaModal({
  open,
  onOpenChange,
  onSelectMedia,
  workspaceId,
  selectedPlatforms,
  socialAccounts,
  attachedMediaTypes,
  acceptTypes,
}: UploadMediaModalProps) {
  const t = useTranslations('mediaSelection')
  const tMedia = useTranslations('media')
  const tCommon = useTranslations('common')

  const {
    files: libraryFiles,
    loading,
    reload: reloadLibrary,
  } = useMediaLibrary(workspaceId, {
    enabled: open,
    scope: 'upload_media_modal',
    onError: () => toast.error(t('errors.loadFailed')),
  })

  /**
   * Files chosen from disk, each with the object URL that previews it.
   *
   * The URL is minted when the file is added rather than during render: a
   * render-time cache has to live in a ref, and reading a ref while rendering
   * is the thing that makes a preview survive into a visit it was never chosen
   * in.
   */
  const [selected, setSelected] = useState<Set<string>>(new Set())
  /**
   * Files staged for upload, with their measured video length.
   *
   * `durationSeconds` is `undefined` while the browser is still decoding and
   * `null` once we know we cannot read it. Only a number ever blocks — see
   * `video-duration-probe.ts`.
   */
  const [uploads, setUploads] = useState<
    Array<{ file: File; url: string; durationSeconds?: number | null }>
  >([])
  const [query, setQuery] = useState('')
  const [typeTab, setTypeTab] = useState<MediaTypeTab>('all')
  const [sort, setSort] = useState<MediaSortKey>('newest')

  /** Intrinsic sizes, learned as thumbnails load — we never stored them. */
  const [dimensions, setDimensions] = useState<Record<string, { width: number; height: number }>>({})

  const fileInputRef = useRef<HTMLInputElement>(null)

  /** Drops one pending file and releases its preview. */
  const removeUpload = useCallback((index: number) => {
    setUploads((prev) => {
      const target = prev[index]
      if (target) URL.revokeObjectURL(target.url)
      return prev.filter((_, i) => i !== index)
    })
  }, [])

  const clearUploads = useCallback(() => {
    setUploads((prev) => {
      prev.forEach(({ url }) => URL.revokeObjectURL(url))
      return []
    })
  }, [])

  /**
   * The library video playing over the grid. Pressing a card selects it, so a
   * video's play mark plays it here instead, inside the dialog: a viewer
   * portalled outside it would count as a click outside and close the picker.
   */
  const [playing, setPlaying] = useState<LibraryMediaFile | null>(null)

  // Reopening starts clean. Carrying a stale selection across a cancel means
  // the next Add silently attaches something chosen in a previous visit.
  useEffect(() => {
    if (!open) {
      setSelected(new Set())
      clearUploads()
      setQuery('')
      setTypeTab('all')
      setPlaying(null)
    }
  }, [open, clearUploads])

  // The previews outlive the modal otherwise, and a video preview is not small.
  useEffect(() => () => clearUploads(), [clearUploads])

  const { counts, visible } = useMemo(
    () =>
      filterAndSortMedia(libraryFiles, {
        query,
        tab: typeTab,
        sort,
        kindOf: (file) => resolveMediaKind(file),
      }),
    [libraryFiles, query, typeTab, sort]
  )

  const addFiles = (incoming: FileList | File[]) => {
    const accepted: File[] = []
    for (const file of Array.from(incoming)) {
      const name = file.name.toLowerCase()
      if (file.type === 'image/svg+xml' || name.endsWith('.svg')) {
        toast.error(t('errors.svgNotAllowed', { fileName: file.name }))
        continue
      }
      if (file.type === 'image/webp' || name.endsWith('.webp')) {
        toast.error(t('errors.webpNotAllowed', { fileName: file.name }))
        continue
      }
      accepted.push(file)
    }
    if (accepted.length > 0) {
      const staged = accepted.map((file) => ({ file, url: URL.createObjectURL(file) }))
      setUploads((prev) => [...prev, ...staged])

      // Measure video length in the background. The object URL is unique per
      // staged file, so it identifies the row even after the list is reordered
      // or another batch is added; a file removed before its decode finishes
      // simply matches nothing.
      for (const entry of staged) {
        if (!entry.file.type.startsWith('video/')) continue
        void readVideoDurationFromFile(entry.file).then((durationSeconds) => {
          setUploads((prev) =>
            prev.map((u) => (u.url === entry.url ? { ...u, durationSeconds } : u))
          )
        })
      }
    }
  }

  // Paste and drop, the hook every media surface shares. While this is open it
  // owns the paste, so an image pasted here is staged in this selection rather
  // than attached to the post behind the modal. A pasted image link is stored
  // server-side, then shows up selected in the library grid.
  const { dragActive, dropHandlers } = useMediaPasteDrop({
    workspaceId,
    enabled: open,
    onFiles: (files) => addFiles(files),
    onIngested: (media) => {
      void reloadLibrary().then(() => {
        setSelected((prev) => new Set(prev).add(media.mediaId))
      })
    },
  })

  const toggle = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const totalSelected = selected.size + uploads.length
  const hasSelection = totalSelected > 0

  /** Bytes of everything chosen. A post-derived file has no recorded size. */
  const selectedBytes = useMemo(() => {
    const fromLibrary = libraryFiles
      .filter((f) => selected.has(f.id))
      .reduce((sum, f) => sum + (f.size || 0), 0)
    return fromLibrary + uploads.reduce((sum, u) => sum + u.file.size, 0)
  }, [libraryFiles, selected, uploads])

  /**
   * Whether the new files clear the accounts this post is going to.
   *
   * Only the uploads can be checked: the validator reads a `File`, and a library
   * item is a URL. It is still worth saying — the size and type limits used to
   * surface only as a toast AFTER pressing Add, by which point the modal had
   * closed on a selection that was partly dropped.
   */
  const platformNames = useMemo(() => {
    const names = new Set<string>()
    selectedPlatforms.forEach((accountId) => {
      const account = socialAccounts.find((acc) => acc.id === accountId)
      if (account?.platform) names.add(account.platform.toLowerCase())
    })
    return Array.from(names)
  }, [selectedPlatforms, socialAccounts])

  const existingForValidation = useMemo<Array<{ type: MediaType }>>(
    () => attachedMediaTypes.map((type) => ({ type })),
    [attachedMediaTypes]
  )

  /**
   * The duration refusal for a video, or null when it is fine or unmeasured.
   *
   * Same "fits any target" shape as `validateMediaForPlatform` above: with two
   * accounts selected, a clip only has to be publishable to one of them. The
   * message names the first platform that refuses it, which is the one the user
   * has to act on.
   *
   * A `durationSeconds` of undefined (still decoding) or null (undecodable)
   * returns null — `checkDurationSeconds` refuses only on a number it read.
   */
  const durationRefusal = useCallback(
    (durationSeconds: number | null | undefined): string | null => {
      if (platformNames.length === 0) return null
      if (typeof durationSeconds !== 'number') return null

      const refusals: string[] = []
      for (const platform of platformNames) {
        const problem = checkDurationSeconds(platform, durationSeconds)
        // Publishable to at least one target is enough.
        if (!problem) return null
        refusals.push(problem)
      }
      return refusals[0] ?? null
    },
    [platformNames]
  )

  const misfitCount = useMemo(() => {
    if (platformNames.length === 0) return 0
    const badUploads = uploads.filter(
      ({ file, durationSeconds }) =>
        !platformNames.some(
          (platform) => validateMediaForPlatform(platform, file, existingForValidation).valid
        ) || durationRefusal(durationSeconds) !== null
    ).length
    // A library video is checked too. Its length was recorded at upload, so
    // this costs nothing and closes the gap that picking an already-uploaded
    // clip used to walk straight through.
    const badLibrary = Array.from(selected).filter((id) => {
      const item = libraryFiles.find((m) => m.id === id)
      return item ? durationRefusal(item.durationSeconds) !== null : false
    }).length
    return badUploads + badLibrary
  }, [
    platformNames,
    uploads,
    existingForValidation,
    durationRefusal,
    selected,
    libraryFiles,
  ])

  const handleConfirm = () => {
    const chosen: MediaFile[] = []
    const rejected: string[] = []
    // Duration refusals are reported verbatim rather than folded into the
    // generic "not valid for these platforms" toast: "this video is 4:23 and
    // YouTube Shorts accepts up to 3:00" tells the user what to do, and a
    // count does not.
    const tooLong: string[] = []

    for (const id of Array.from(selected)) {
      const item = libraryFiles.find((m) => m.id === id)
      if (!item) continue

      const overLength = durationRefusal(item.durationSeconds)
      if (overLength) {
        tooLong.push(overLength)
        continue
      }

      chosen.push({
        file: new File([], item.name),
        preview: item.url,
        type:
          item.type === 'video'
            ? 'video'
            : item.type === 'image'
              ? 'image'
              : item.type === 'document'
                ? 'pdf'
                : 'other',
        firebaseUrl: item.url,
        durationSeconds: item.durationSeconds,
      })
    }

    for (const { file, durationSeconds } of uploads) {
      let type: MediaFile['type'] = 'other'
      if (file.type.startsWith('image/')) type = 'image'
      else if (file.type.startsWith('video/')) type = 'video'
      else if (file.type === 'application/pdf') type = 'pdf'

      const overLength = durationRefusal(durationSeconds)
      if (overLength) {
        tooLong.push(overLength)
        continue
      }

      const fits =
        platformNames.length === 0 ||
        platformNames.some(
          (platform) => validateMediaForPlatform(platform, file, existingForValidation).valid
        )

      // A FRESH object URL, not the one the card is previewing: closing the
      // modal revokes ours, and `compose-canvas` revokes what it is handed once
      // the file reaches Storage. Passing one URL to both owners means whoever
      // finishes first breaks the other's preview.
      if (fits) chosen.push({ file, preview: URL.createObjectURL(file), type, durationSeconds })
      else rejected.push(file.name)
    }

    // One toast per distinct refusal — two clips over the same cap say the same
    // sentence, and repeating it teaches nothing.
    Array.from(new Set(tooLong)).forEach((message) => toast.error(message))

    if (rejected.length === 1) {
      toast.error(t('errors.fileNotValidForPlatforms', { fileName: rejected[0] }))
    } else if (rejected.length > 1) {
      toast.error(t('errors.noValidFilesForPlatforms'))
    }

    if (chosen.length === 0) {
      if (rejected.length === 0 && tooLong.length === 0) toast.error(t('errors.noFilesSelected'))
      return
    }

    onSelectMedia(chosen)
    onOpenChange(false)
  }

  const libraryEmpty = libraryFiles.length === 0
  const noMatches = !libraryEmpty && visible.length === 0

  const grid = (
      <div className="grid grid-cols-2 gap-[14px] sm:grid-cols-3 lg:grid-cols-5">
        {/* The upload affordance is a cell, not a tab. It stays first so the
            answer to "none of these" never requires scrolling to the bottom. */}
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className={cn(
            'flex h-[131px] flex-col items-center justify-center gap-2 rounded-[4px] border-[1.5px] p-[14px] transition-colors',
            dragActive ? 'border-flame bg-flame-tint' : 'border-flame bg-flame-tint hover:bg-[#FFE7D8]'
          )}
        >
          <Upload className="h-5 w-5 shrink-0 text-flame" />
          <span className="w-full text-center font-sans text-[12px] font-semibold text-ink">
            {t('drop.title')}
          </span>
          <span className="w-full text-center font-mono text-[9px] text-ink-muted">
            {t('drop.hint')}
          </span>
        </button>

        {uploads.map(({ file, url }, index) => (
          <PendingCard
            key={`${file.name}-${index}`}
            file={file}
            previewUrl={url}
            newLabel={t('pending')}
            removeLabel={tCommon('remove')}
            onRemove={() => removeUpload(index)}
          />
        ))}

        {visible.map((file: LibraryMediaFile) => (
          <MediaCard
            key={file.id}
            file={file}
            selected={selected.has(file.id)}
            selecting={selected.size > 0}
            measured={dimensions[file.id]}
            usageLabel={file.usedInPosts > 0 ? tMedia('usage', { count: file.usedInPosts }) : tMedia('unused')}
            onOpen={() => toggle(file.id)}
            onToggleSelect={() => toggle(file.id)}
            onPlay={() => setPlaying(file)}
            playLabel={t('playVideo', { name: file.name })}
            onMeasure={(size) =>
              setDimensions((prev) => (prev[file.id] ? prev : { ...prev, [file.id]: size }))
            }
          />
        ))}

        {(libraryEmpty || noMatches) && (
          <p className="col-span-full py-10 text-center font-sans text-[13px] text-ink-muted">
            {libraryEmpty ? t('workspace.emptyState.description') : tMedia('empty.noMatches')}
          </p>
        )}
      </div>
  )

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* `[&>button:last-child]:hidden` drops DialogContent's own floating close
          — the design puts a bordered one in the header, and two would sit on
          top of each other. */}
      <DialogContent
        className={cn(
          'w-[94vw] sm:max-w-[1000px] h-[684px] max-h-[88vh] p-0 gap-0 flex flex-col',
          'bg-paper border-[1.5px] border-ink rounded-[4px]',
          'shadow-[0_6px_0_0_theme(colors.lift)] overflow-hidden',
          '[&>button:last-child]:hidden'
        )}
        onEscapeKeyDown={(event) => {
          // Escape stops the video first; a second one closes the picker.
          if (playing) {
            event.preventDefault()
            setPlaying(null)
          }
        }}
        {...dropHandlers}
      >
        {/* Header */}
        <div className="shrink-0 flex items-center justify-between gap-5 px-[22px] py-[17px] border-b-[1.5px] border-ink">
          <div className="flex flex-col gap-1 min-w-0">
            <span className="font-mono text-[10px] font-semibold tracking-[0.13em] uppercase text-[#8C857D]">
              {t('eyebrow')}
            </span>
            <DialogTitle className="font-ibm-plex text-[20px] font-bold text-ink truncate">
              {t('title')}
            </DialogTitle>
            <DialogDescription className="sr-only">{t('description')}</DialogDescription>
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            <RaisedButton
              onClick={() => fileInputRef.current?.click()}
              className="gap-2 px-[14px] py-[9px] rounded-[4px] font-sans text-[13px] font-semibold"
            >
              <Upload className="w-[13px] h-[13px] shrink-0" />
              {t('uploadFiles')}
            </RaisedButton>
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              aria-label={tCommon('close')}
              className="shrink-0 flex items-center justify-center w-[32px] h-[32px] bg-paper border-[1.5px] border-[#D8D3C9] rounded-[4px] hover:border-ink transition-colors"
            >
              <X className="w-[15px] h-[15px] text-[#8C857D]" />
            </button>
          </div>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept={acceptTypes}
          onChange={(e) => {
            if (e.target.files) addFiles(e.target.files)
            e.target.value = ''
          }}
          // sr-only, not hidden: browser agents look for a file input in the
          // accessibility tree, and display:none removes it from there.
          className="sr-only"
          tabIndex={-1}
          aria-label={t('uploadFiles')}
        />

        {/* Toolbar */}
        <MediaToolbar
          className="shrink-0 px-[22px] py-[13px] border-b border-rule"
          tabs={TYPE_TABS}
          counts={counts}
          activeTab={typeTab}
          onTabChange={setTypeTab}
          query={query}
          onQueryChange={setQuery}
          sort={sort}
          onSortChange={setSort}
          labels={{
            tab: (tab) => tMedia(`typeTabs.${tab}`),
            sort: (key) => tMedia(`sort.${key}`),
            tabsLabel: tMedia('typeTabsLabel'),
            sortLabel: tMedia('sort.label'),
            searchPlaceholder: t('searchPlaceholder'),
          }}
        />

        {/* Grid */}
        <div className="flex-1 min-h-0 overflow-auto px-[22px] pt-[18px] pb-5">
          {loading ? (
            <div className="flex h-full items-center justify-center">
              <BrandedLoading />
            </div>
          ) : (
            grid
          )}
        </div>

        {/* Footer */}
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-4 px-[22px] py-[15px] bg-band border-t-[1.5px] border-ink">
          <div className="flex items-center gap-[9px] min-w-0">
            <SquareCheck
              className={cn('w-[15px] h-[15px] shrink-0', hasSelection ? 'text-flame' : 'text-[#8C857D]')}
            />
            <span className="font-sans text-[13px] font-semibold text-ink whitespace-nowrap">
              {t('summary.count', { count: totalSelected })}
            </span>
            {hasSelection && (
              <span className="font-sans text-[12.5px] text-ink-muted truncate">
                {[
                  formatBytes(selectedBytes),
                  misfitCount > 0
                    ? t('summary.misfit', { count: misfitCount })
                    : uploads.length > 0 && platformNames.length > 0
                      ? t('summary.fits')
                      : null,
                ]
                  .filter(Boolean)
                  .map((part) => `· ${part}`)
                  .join(' ')}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            {hasSelection && (
              <button
                type="button"
                onClick={() => {
                  setSelected(new Set())
                  clearUploads()
                }}
                className="font-sans text-[12.5px] font-semibold text-ink-soft hover:text-ink transition-colors"
              >
                {tMedia('selection.clear')}
              </button>
            )}
            <RaisedButton
              onClick={() => onOpenChange(false)}
              className="px-[17px] py-[11px] rounded-[4px] font-sans text-[13px] font-semibold"
            >
              {tCommon('cancel')}
            </RaisedButton>
            <RaisedButton
              variant="primary"
              onClick={handleConfirm}
              disabled={!hasSelection}
              className="gap-2 px-[18px] py-[11px] rounded-[4px] font-sans text-[13px] font-semibold"
            >
              {t('addFiles', { count: totalSelected })}
              <Paperclip className="w-[14px] h-[14px] shrink-0" />
            </RaisedButton>
          </div>
        </div>

        {playing && (
          <div
            role="region"
            aria-label={playing.name}
            className="absolute inset-0 z-20 flex flex-col bg-[#141311]/95"
            onClick={(event) => {
              if (event.target === event.currentTarget) setPlaying(null)
            }}
          >
            <div className="shrink-0 flex items-center justify-between gap-4 px-[22px] py-[17px]">
              <span className="min-w-0 truncate font-sans text-[13px] font-semibold text-white" title={playing.name}>
                {playing.name}
              </span>
              <button
                type="button"
                autoFocus
                onClick={() => setPlaying(null)}
                aria-label={t('closeVideo')}
                className="shrink-0 flex items-center justify-center w-[32px] h-[32px] rounded-[4px] border-[1.5px] border-white/30 hover:border-white transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-flame"
              >
                <X className="w-[15px] h-[15px] text-white" />
              </button>
            </div>
            <div
              className="flex-1 min-h-0 flex items-center justify-center px-[22px] pb-[22px]"
              onClick={(event) => {
                if (event.target === event.currentTarget) setPlaying(null)
              }}
            >
              <video
                key={playing.id}
                src={mediaDisplayUrl(playing.url)}
                controls
                autoPlay
                playsInline
                className="max-h-full max-w-full rounded-[4px] bg-black"
              />
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
