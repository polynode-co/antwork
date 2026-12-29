'use client'

import React from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { Download, Eye, MoreHorizontal, Pencil, Play, Trash2 } from 'lucide-react'

import { cn } from '@/lib/utils'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { MediaThumbnail, type MediaMeasure } from '@/components/media/media-card'
import {
  formatBytes,
  formatDuration,
  mediaFormatLabel,
  mediaGroupFor,
  resolveMediaKind,
  type MediaFileLike,
} from '@/lib/media/media-display'

export interface MediaTableSection<T extends MediaFileLike> {
  key: string
  /** Null for the one ungrouped section a non-date sort shows. */
  label: string | null
  /** "6 files · 2 unused". */
  meta: string | null
  files: T[]
}

// Checkbox · File · Type · Size · Dimensions · Used in · Added · menu.
const GRID =
  'grid grid-cols-[32px_minmax(220px,1fr)_96px_72px_104px_80px_104px_32px] items-center gap-x-2 px-3'
const HEAD = 'font-mono text-[10.5px] uppercase tracking-[0.08em] text-ink-muted'
const MONO = 'font-mono text-[11.5px] tabular-nums'

function RowCheckbox({ checked, onChange, label }: { checked: boolean; onChange: () => void; label: string }) {
  return (
    <input
      type="checkbox"
      checked={checked}
      onChange={onChange}
      onClick={(e) => e.stopPropagation()}
      aria-label={label}
      className="h-3.5 w-3.5 cursor-pointer rounded-[3px] border-rule-strong accent-flame"
    />
  )
}

/** "Today 11:42", "Tue 10 19:20", "Sat 31 Oct": the date says as much as its age needs. */
function useAddedLabel() {
  const t = useTranslations('media.table')
  const locale = useLocale()
  return (date: Date) => {
    const time = date.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', hour12: false })
    const group = mediaGroupFor(date)
    if (group === 'today') return t('addedToday', { time })
    const day = date
      .toLocaleDateString(locale, group === 'thisWeek' ? { weekday: 'short', day: 'numeric' } : { weekday: 'short', day: 'numeric', month: 'short' })
      .replace(/,/g, '')
    return group === 'thisWeek' ? `${day} ${time}` : day
  }
}

/**
 * The List view (Media v3, gS3UM): a dense ruled table, 36px rows under mono
 * uppercase headers, split by the same date sections as the grid.
 */
export function MediaTable<T extends MediaFileLike>({
  sections,
  selected,
  measured,
  usageLabel,
  shownCount,
  totalCount,
  onShowMore,
  onToggle,
  onToggleAll,
  onOpen,
  onEditDetails,
  onDownload,
  onDelete,
  onMeasure,
}: {
  sections: MediaTableSection<T>[]
  selected: Set<string>
  measured: Record<string, MediaMeasure>
  usageLabel: (file: T) => string
  shownCount: number
  totalCount: number
  onShowMore: () => void
  onToggle: (id: string) => void
  onToggleAll: (ids: string[], select: boolean) => void
  onOpen: (file: T) => void
  /** What opens this file's title, description and time, for a file that has them. */
  onEditDetails?: (file: T) => (() => void) | undefined
  onDownload: (file: T) => void
  onDelete: (file: T) => void
  onMeasure: (id: string, size: MediaMeasure) => void
}) {
  const t = useTranslations('media.table')
  const added = useAddedLabel()
  const shownIds = sections.flatMap((s) => s.files.map((f) => f.id))
  const allSelected = shownIds.length > 0 && shownIds.every((id) => selected.has(id))

  return (
    <div className="overflow-hidden rounded-[6px] border border-rule bg-white">
      <div className="overflow-x-auto">
        <div role="table" className="min-w-[820px]">
          <div role="row" className={cn(GRID, 'h-9 bg-band')}>
            <span role="columnheader" className="flex items-center">
              <RowCheckbox checked={allSelected} onChange={() => onToggleAll(shownIds, !allSelected)} label={t('selectAll')} />
            </span>
            <span role="columnheader" className={HEAD}>{t('file')}</span>
            <span role="columnheader" className={HEAD}>{t('type')}</span>
            <span role="columnheader" className={cn(HEAD, 'text-right')}>{t('size')}</span>
            <span role="columnheader" className={HEAD}>{t('dimensions')}</span>
            <span role="columnheader" className={cn(HEAD, 'text-right')}>{t('usedIn')}</span>
            <span role="columnheader" className={HEAD}>{t('added')}</span>
            <span role="columnheader" aria-hidden />
          </div>

          {sections.map((section) => (
            <div role="rowgroup" key={section.key}>
              {section.label && (
                <div role="row" className="flex h-8 items-center justify-between gap-3 border-t border-rule bg-band px-4">
                  <span role="cell" className="truncate font-mono text-[10.5px] uppercase tracking-[0.1em] text-ink-soft">
                    {section.label}
                  </span>
                  <span role="cell" className="whitespace-nowrap font-mono text-[10.5px] text-ink-muted tabular-nums">
                    {section.meta}
                  </span>
                </div>
              )}
              {section.files.map((file) => {
                const kind = resolveMediaKind(file)
                const isSelected = selected.has(file.id)
                const size = measured[file.id]
                const duration = kind === 'video' ? formatDuration(file.durationSeconds ?? size?.duration) : null
                const used = file.usedInPosts > 0
                const editDetails = onEditDetails?.(file)
                return (
                  <div
                    role="row"
                    key={file.id}
                    onClick={() => onOpen(file)}
                    className={cn(
                      GRID,
                      'h-9 cursor-pointer border-t border-rule font-sans text-[13px] transition-colors',
                      isSelected ? 'bg-flame-tint/60' : 'hover:bg-band/70'
                    )}
                  >
                    <span role="cell" className="flex items-center">
                      <RowCheckbox checked={isSelected} onChange={() => onToggle(file.id)} label={file.name} />
                    </span>
                    <span role="cell" className="flex min-w-0 items-center gap-2.5">
                      <span className="relative h-[22px] w-[22px] shrink-0 overflow-hidden rounded-[3px] border border-rule bg-band">
                        <MediaThumbnail
                          file={file}
                          kind={kind}
                          sizes="22px"
                          showLabel={false}
                          onMeasure={(m) => onMeasure(file.id, m)}
                        />
                        {kind === 'video' && (
                          <span aria-hidden className="absolute inset-0 flex items-center justify-center bg-black/25">
                            <Play className="h-2 w-2 fill-white text-white" />
                          </span>
                        )}
                      </span>
                      <span className="truncate text-ink" title={file.name}>
                        {file.name}
                      </span>
                    </span>
                    <span role="cell" className={cn(MONO, 'truncate text-ink-soft')}>
                      {mediaFormatLabel(file, kind)}
                      {duration && ` · ${duration}`}
                    </span>
                    <span role="cell" className={cn(MONO, 'text-right text-ink')}>
                      {formatBytes(file.size) ?? '-'}
                    </span>
                    <span role="cell" className={cn(MONO, 'text-ink-soft')}>
                      {size ? `${size.width}×${size.height}` : '-'}
                    </span>
                    <span role="cell" className={cn(MONO, 'text-right', used ? 'text-ok' : 'text-ink-muted')}>
                      {usageLabel(file)}
                    </span>
                    <span role="cell" className={cn(MONO, 'whitespace-nowrap text-ink-soft')}>
                      {added(file.uploadedAt)}
                    </span>
                    <span role="cell" className="flex justify-end" onClick={(e) => e.stopPropagation()}>
                      <DropdownMenu>
                        <DropdownMenuTrigger
                          aria-label={t('actions', { name: file.name })}
                          className="inline-flex h-6 w-6 items-center justify-center rounded-[3px] text-ink-warm transition-colors hover:bg-band hover:text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-flame/40"
                        >
                          <MoreHorizontal className="h-3.5 w-3.5" />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onSelect={() => onOpen(file)}>
                            <Eye className="h-3.5 w-3.5" />
                            {t('preview')}
                          </DropdownMenuItem>
                          {editDetails && (
                            <DropdownMenuItem onSelect={editDetails}>
                              <Pencil className="h-3.5 w-3.5" />
                              {t('editDetails')}
                            </DropdownMenuItem>
                          )}
                          <DropdownMenuItem onSelect={() => onDownload(file)}>
                            <Download className="h-3.5 w-3.5" />
                            {t('download')}
                          </DropdownMenuItem>
                          {/* A file on a post cannot be deleted: say why rather
                              than offer a delete the server would refuse. */}
                          <DropdownMenuItem variant="destructive" disabled={used} onSelect={() => onDelete(file)}>
                            <Trash2 className="h-3.5 w-3.5" />
                            {used ? t('deleteBlocked') : t('delete')}
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </span>
                  </div>
                )
              })}
            </div>
          ))}
        </div>
      </div>

      <div className="flex items-center justify-between gap-4 border-t border-rule px-4 py-3">
        <span className="font-sans text-[12.5px] text-ink-muted">
          {t('showing', { shown: shownCount, total: totalCount })}
        </span>
        {totalCount > shownCount && (
          <button
            type="button"
            onClick={onShowMore}
            className="font-sans text-[13px] font-semibold text-ink transition-colors hover:text-flame"
          >
            {t('showMore', { count: totalCount - shownCount })}
          </button>
        )}
      </div>
    </div>
  )
}
