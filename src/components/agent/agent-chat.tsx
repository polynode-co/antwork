'use client'

import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react'
import { useTranslations } from 'next-intl'
import { ArrowUp, Trash2, Loader2, Pencil, BarChart3, Target, Palette, Lightbulb, X, Plus, ImagePlus, Check, Globe, FileText, Share2, Settings, PenTool, RefreshCw, Search, Download, Sparkles, Calendar, Send, ExternalLink, Clock, type LucideIcon } from 'lucide-react'
import Markdown from 'react-markdown'
import { useRouter } from 'next/navigation'
import { useLocale } from 'next-intl'
import { Accordion, AccordionItem, AccordionTrigger, AccordionContent } from '@/components/ui/accordion'
import { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider } from '@/components/ui/tooltip'
import { useWorkspace } from '@/contexts/workspace-context'
import { useAuth } from '@/components/auth/auth-context'
import { MediaSelectionDialog } from '@/components/forms/posts/media-selection-dialog'
import type { MediaFile } from '@/components/ui/media-upload'
import { StorageService } from '@/services/storage-service'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import { PlanPreviewCard, type ContentPlanData } from '@/components/agent/plan-preview-card'

// AntHead is imported from shared component
import { AntHead } from '@/components/ui/ant-head'

const draftPlatformIcon = (platform: string): { icon: string; isImage: boolean; bgColor: string } => {
  switch (platform.toLowerCase()) {
    case 'linkedin': return { icon: 'in', isImage: false, bgColor: 'bg-[#0A66C2]' }
    case 'x': return { icon: '𝕏', isImage: false, bgColor: 'bg-black' }
    case 'facebook': return { icon: 'f', isImage: false, bgColor: 'bg-[#1877F2]' }
    case 'threads': return { icon: '/threads-logo.webp', isImage: true, bgColor: 'bg-black' }
    case 'youtube': return { icon: '/youtube-logo.svg', isImage: true, bgColor: 'bg-white' }
    case 'instagram': return { icon: '/instagram-logo.png', isImage: true, bgColor: 'bg-gradient-to-br from-[#833AB4] via-[#FD1D1D] to-[#F77737]' }
    case 'tiktok': return { icon: '/tiktok-logo.svg', isImage: true, bgColor: 'bg-white' }
    case 'pinterest': return { icon: '/pinterest-logo.svg', isImage: true, bgColor: 'bg-white' }
    case 'bluesky': return { icon: '🦋', isImage: false, bgColor: 'bg-[#0085FF]' }
    default: return { icon: '?', isImage: false, bgColor: 'bg-gray-500' }
  }
}

function DraftPostCard({ draft, onSave, onEdit, onPlatformsChange, connectedPlatforms, onApplyToEditor, onDiscard, compact, isRefinement, hideActions }: {
  draft: NonNullable<Message['draftPost']>
  onSave?: (action: 'draft' | 'schedule' | 'publish_now', scheduledFor?: string, activeText?: string) => void
  onEdit?: () => void
  onPlatformsChange?: (platforms: string[]) => void
  connectedPlatforms: { platform: string; label: string }[]
  onApplyToEditor?: (activeText?: string) => void
  onDiscard?: () => void
  compact?: boolean
  isRefinement?: boolean
  hideActions?: boolean
}) {
  const t = useTranslations('agent')
  const [showSchedulePicker, setShowSchedulePicker] = useState(false)
  const [scheduleDate, setScheduleDate] = useState('')
  const [scheduleTime, setScheduleTime] = useState('')
  const [selectedVersionIndex, setSelectedVersionIndex] = useState(0)

  // The text of the currently selected version (or primary text if no versions)
  const activeText = draft.versions && draft.versions.length > 1
    ? draft.versions[selectedVersionIndex]?.text || draft.text
    : draft.text

  const platformLabels: Record<string, string> = {
    linkedin: 'LinkedIn',
    x: 'X',
    instagram: 'Instagram',
    facebook: 'Facebook',
    tiktok: 'TikTok',
    youtube: 'YouTube',
    threads: 'Threads',
    bluesky: 'Bluesky',
  }

  const isSaved = draft.status === 'saved'
  const isSaving = draft.status === 'saving'
  const isApplied = draft.status === 'applied'
  const savedAction = draft.savedAction || draft.action || 'draft'

  // Initialize schedule picker from agent-suggested date
  useEffect(() => {
    if (draft.scheduledFor) {
      const d = new Date(draft.scheduledFor)
      setScheduleDate(d.toISOString().slice(0, 10))
      setScheduleTime(d.toTimeString().slice(0, 5))
    } else {
      const tomorrow = new Date()
      tomorrow.setDate(tomorrow.getDate() + 1)
      setScheduleDate(tomorrow.toISOString().slice(0, 10))
      setScheduleTime('10:00')
    }
  }, [draft.scheduledFor])

  // Build the list of all platforms to show as toggleable chips
  const allPlatforms = useMemo(() => {
    const set = new Set<string>(draft.platforms)
    connectedPlatforms.forEach((cp) => set.add(cp.platform))
    return Array.from(set)
  }, [draft.platforms, connectedPlatforms])

  const togglePlatform = (platform: string) => {
    if (isSaved || isSaving || isApplied) return
    const isSelected = draft.platforms.includes(platform)
    const newPlatforms = isSelected
      ? draft.platforms.filter((p) => p !== platform)
      : [...draft.platforms, platform]
    onPlatformsChange?.(newPlatforms)
  }

  // Status badge
  const statusBadge = () => {
    if (isApplied) {
      return (
        <span className="flex items-center gap-1 text-xs px-2 py-0.5 rounded-full bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400 font-medium">
          <Check className="h-3 w-3" />
          {t('applied')}
        </span>
      )
    }
    if (isSaved) {
      const label =
        savedAction === 'schedule' ? t('scheduled') :
        savedAction === 'publish_now' ? t('posted') :
        t('draftSaved')
      return (
        <span className="flex items-center gap-1 text-xs px-2 py-0.5 rounded-full bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400 font-medium">
          <Check className="h-3 w-3" />
          {label}
        </span>
      )
    }
    return (
      <span className="text-xs px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400 font-medium">
        {t('draftPreview')}
      </span>
    )
  }

  const noPlatformsSelected = draft.platforms.length === 0
  // Check if any of the selected platforms are actually connected
  const connectedPlatformNames = new Set(connectedPlatforms.map((cp) => cp.platform))
  const hasConnectedSelectedPlatform = draft.platforms.some((p) => connectedPlatformNames.has(p))
  const canPublish = !noPlatformsSelected && hasConnectedSelectedPlatform

  const handleScheduleConfirm = () => {
    if (!scheduleDate || !scheduleTime) return
    const [hours, minutes] = scheduleTime.split(':').map(Number)
    const d = new Date(scheduleDate)
    d.setHours(hours, minutes, 0, 0)
    onSave?.('schedule', d.toISOString(), activeText)
  }

  return (
    <div className="my-4 rounded-2xl border border-gray-200/60 dark:border-gray-700/60 bg-white dark:bg-[#1e1e1e] overflow-hidden">
      {/* Header: title + goal + hashtags + status badge */}
      <div className="flex items-center justify-between px-5 py-3 border-b border-gray-100 dark:border-gray-800 gap-2">
        <div className="flex items-center gap-2 flex-wrap min-w-0">
          <div className="w-6 h-6 rounded-full bg-palette-orange/10 flex items-center justify-center flex-shrink-0">
            <Pencil className="h-3 w-3 text-palette-orange" />
          </div>
          <span className="text-sm font-medium text-gray-700 dark:text-gray-300 flex-shrink-0">
            {t('draftCreated')}
          </span>
          {draft.hashtags.map((h) => (
            <span
              key={h}
              className="text-[11px] text-gray-400 dark:text-gray-500"
            >
              #{h}
            </span>
          ))}
        </div>
        <div className="flex-shrink-0">
          {statusBadge()}
        </div>
      </div>

      {/* Version selector — shown when multiple versions exist */}
      {draft.versions && draft.versions.length > 1 && !isSaved && !isApplied && (
        <div className="px-5 pt-3 pb-0 flex items-center gap-1.5 flex-wrap">
          {draft.versions.map((v, i) => (
            <button
              key={i}
              type="button"
              onClick={() => setSelectedVersionIndex(i)}
              className={`text-[11px] px-2.5 py-1 rounded-full font-medium transition-all ${
                selectedVersionIndex === i
                  ? 'bg-gray-900 dark:bg-gray-100 text-white dark:text-gray-900'
                  : 'bg-gray-100 dark:bg-gray-800 text-gray-500 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-700'
              }`}
            >
              {v.label || `Version ${i + 1}`}
            </button>
          ))}
        </div>
      )}

      {/* Post content — shows selected version text */}
      <div className="px-5 py-4">
        <p className="text-[15px] leading-[1.7] text-gray-900 dark:text-gray-100 whitespace-pre-wrap">
          {activeText}
        </p>
      </div>

      {/* Toggleable platform icons — only show when user has connected platforms and not in editor mode */}
      {!onApplyToEditor && connectedPlatforms.length > 0 && allPlatforms.length > 0 && (
        <div className="px-5 pb-4 flex flex-wrap items-center gap-2">
          {allPlatforms.map((p) => {
            const isSelected = draft.platforms.includes(p)
            const pIcon = draftPlatformIcon(p)
            return (
              <button
                key={p}
                type="button"
                onClick={() => togglePlatform(p)}
                disabled={isSaved || isSaving}
                title={platformLabels[p] || p}
                className={`relative w-7 h-7 rounded-full flex items-center justify-center text-[11px] font-bold transition-all ${
                  isSelected
                    ? `${pIcon.bgColor} text-white ring-2 ring-offset-1 ring-offset-white dark:ring-offset-[#1e1e1e] ring-gray-300 dark:ring-gray-600`
                    : 'bg-gray-200 dark:bg-gray-700 text-gray-400 dark:text-gray-500 opacity-40'
                } ${!isSaved && !isSaving ? 'cursor-pointer hover:opacity-90' : 'cursor-default'}`}
              >
                {pIcon.isImage ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={pIcon.icon} alt={platformLabels[p] || p} width={14} height={14} className="object-contain" />
                ) : (
                  <span className="leading-none">{pIcon.icon}</span>
                )}
              </button>
            )
          })}
        </div>
      )}

      {/* Inline schedule picker */}
      {showSchedulePicker && !isSaved && !isApplied && !hideActions && (
        <div className="mx-5 mb-4 p-3 rounded-xl bg-blue-50/50 dark:bg-blue-900/10 border border-blue-200/60 dark:border-blue-800/40">
          <div className="flex items-center gap-3 flex-wrap">
            <div className="flex items-center gap-2">
              <Calendar className="h-3.5 w-3.5 text-blue-500" />
              <input
                type="date"
                value={scheduleDate}
                onChange={(e) => setScheduleDate(e.target.value)}
                min={new Date().toISOString().slice(0, 10)}
                className="text-sm px-2 py-1 rounded-lg border border-blue-200 dark:border-blue-800 bg-white dark:bg-[#1e1e1e] text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-1 focus:ring-blue-400"
              />
            </div>
            <div className="flex items-center gap-2">
              <Clock className="h-3.5 w-3.5 text-blue-500" />
              <input
                type="time"
                value={scheduleTime}
                onChange={(e) => setScheduleTime(e.target.value)}
                className="text-sm px-2 py-1 rounded-lg border border-blue-200 dark:border-blue-800 bg-white dark:bg-[#1e1e1e] text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-1 focus:ring-blue-400"
              />
            </div>
            <button
              onClick={handleScheduleConfirm}
              disabled={isSaving || !canPublish || !scheduleDate || !scheduleTime}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-medium hover:bg-blue-700 disabled:opacity-50 transition-colors"
            >
              {isSaving ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Check className="h-3 w-3" />
              )}
              {isSaving ? t('scheduling') : t('schedule')}
            </button>
            <button
              onClick={() => setShowSchedulePicker(false)}
              className="p-1 rounded-lg text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 transition-colors"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Action buttons — uniform style, ordered by logical flow */}
      {!isSaved && !isApplied && !hideActions && !showSchedulePicker && (
        <div className="flex items-center gap-2 px-5 pb-4 flex-wrap">
          {/* Apply to Editor — compact sidebar mode */}
          {onApplyToEditor && (
            <button
              onClick={() => onApplyToEditor?.(activeText)}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-palette-orange text-white text-[13px] font-medium hover:bg-palette-orange/90 transition-colors"
            >
              <Pencil className="h-3.5 w-3.5" />
              {isRefinement ? t('applyAllChanges') : t('applyToEditor')}
            </button>
          )}
          {!compact && (
            <>
              {/* Edit in Compose — primary action: user refines before committing */}
              <button
                onClick={onEdit}
                disabled={isSaving}
                className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-palette-orange text-white text-[13px] font-medium hover:bg-palette-orange/90 disabled:opacity-50 transition-colors"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                {t('editDraft')}
              </button>
            </>
          )}
          {/* Save Draft — hidden in editor mode */}
          {!onApplyToEditor && (
            <button
              onClick={() => onSave?.('draft', undefined, activeText)}
              disabled={isSaving || noPlatformsSelected}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 text-[13px] font-medium hover:bg-gray-50 dark:hover:bg-gray-800 disabled:opacity-50 transition-colors"
            >
              {isSaving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Pencil className="h-3.5 w-3.5" />
              )}
              {isSaving ? t('savingDraft') : t('saveDraft')}
            </button>
          )}
          {/* Discard Changes — only shown for refinements in compact/sidebar mode */}
          {onDiscard && isRefinement && (
            <button
              onClick={onDiscard}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-red-200 dark:border-red-800/50 text-red-600 dark:text-red-400 text-[13px] font-medium hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors"
            >
              <X className="h-3.5 w-3.5" />
              {t('discardChanges')}
            </button>
          )}
          {!compact && (
            <>
              {/* Schedule — requires connected platforms */}
              <TooltipProvider delayDuration={200}>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span className={!canPublish ? 'cursor-not-allowed' : ''}>
                      <button
                        onClick={() => setShowSchedulePicker(true)}
                        disabled={isSaving || !canPublish}
                        className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 text-[13px] font-medium hover:bg-gray-50 dark:hover:bg-gray-800 disabled:opacity-50 disabled:pointer-events-none transition-colors"
                      >
                        <Calendar className="h-3.5 w-3.5" />
                        {t('schedule')}
                      </button>
                    </span>
                  </TooltipTrigger>
                  {!canPublish && (
                    <TooltipContent side="bottom">
                      {t('connectPlatformFirst')}
                    </TooltipContent>
                  )}
                </Tooltip>
              </TooltipProvider>
              {/* Post Now — requires connected platforms */}
              <TooltipProvider delayDuration={200}>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span className={!canPublish ? 'cursor-not-allowed' : ''}>
                      <button
                        onClick={() => onSave?.('publish_now', undefined, activeText)}
                        disabled={isSaving || !canPublish}
                        className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 text-[13px] font-medium hover:bg-gray-50 dark:hover:bg-gray-800 disabled:opacity-50 disabled:pointer-events-none transition-colors"
                      >
                        <Send className="h-3.5 w-3.5" />
                        {t('postNow')}
                      </button>
                    </span>
                  </TooltipTrigger>
                  {!canPublish && (
                    <TooltipContent side="bottom">
                      {t('connectPlatformFirst')}
                    </TooltipContent>
                  )}
                </Tooltip>
              </TooltipProvider>
            </>
          )}
        </div>
      )}

      {/* Saved state: show edit link */}
      {isSaved && draft.savedPostId && (
        <div className="flex items-center gap-2 px-5 pb-4">
          <button
            onClick={onEdit}
            className="flex items-center gap-1.5 text-sm text-palette-orange hover:text-palette-orange/80 font-medium transition-colors"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            {t('editDraft')}
          </button>
        </div>
      )}
    </div>
  )
}

function ImagePreviewCard({ image, onSave, onRegenerate, onAddToPost }: {
  image: NonNullable<Message['imagePreview']>
  onSave?: () => void
  onRegenerate?: () => void
  onAddToPost?: () => void
}) {
  const t = useTranslations('agent')
  const [addedToPost, setAddedToPost] = useState(false)
  const [pendingAddToPost, setPendingAddToPost] = useState(false)
  const addedToPostRef = useRef(false)
  const onAddToPostRef = useRef(onAddToPost)
  onAddToPostRef.current = onAddToPost

  const isSaved = image.status === 'saved'
  const isSaving = image.status === 'saving'

  // Auto-add to post after save completes (when triggered from unsaved state)
  useEffect(() => {
    if (pendingAddToPost && isSaved && image.savedUrl && !addedToPostRef.current) {
      addedToPostRef.current = true
      onAddToPostRef.current?.()
      setAddedToPost(true)
      setPendingAddToPost(false)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingAddToPost, isSaved, image.savedUrl])

  return (
    <div className="my-4">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={isSaved && image.savedUrl ? image.savedUrl : image.url ? image.url : `data:${image.mimeType};base64,${image.base64Data}`}
        alt="Generated image"
        className="w-full max-w-md rounded-2xl"
      />

      {/* Action buttons */}
      <div className="flex items-center gap-3 mt-3 flex-wrap">
        {isSaved ? (
          <>
            <span className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-full bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400 font-medium">
              <Check className="h-3 w-3" />
              {t('imageSaved')}
            </span>
            {onAddToPost && image.savedUrl && !addedToPost && !addedToPostRef.current && (
              <button
                onClick={() => {
                  if (addedToPostRef.current) return
                  addedToPostRef.current = true
                  onAddToPost()
                  setAddedToPost(true)
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-palette-orange text-white text-xs font-medium hover:bg-palette-orange/90 transition-colors"
              >
                <Plus className="h-3 w-3" />
                {t('addToPost')}
              </button>
            )}
            {addedToPost && (
              <span className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-full bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400 font-medium">
                <Check className="h-3 w-3" />
                {t('addedToPost')}
              </span>
            )}
          </>
        ) : (
          <>
            {onAddToPost && !addedToPost ? (
              <button
                onClick={() => {
                  // Save first, then auto-add to post via effect
                  setPendingAddToPost(true)
                  onSave?.()
                }}
                disabled={isSaving}
                className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-palette-orange text-white text-sm font-medium hover:bg-palette-orange/90 disabled:opacity-50 transition-colors"
              >
                {isSaving ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    {t('savingImage')}
                  </>
                ) : (
                  <>
                    <Plus className="h-3.5 w-3.5" />
                    {t('addToPost')}
                  </>
                )}
              </button>
            ) : (
              <button
                onClick={onSave}
                disabled={isSaving}
                className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-palette-orange text-white text-sm font-medium hover:bg-palette-orange/90 disabled:opacity-50 transition-colors"
              >
                {isSaving ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    {t('savingImage')}
                  </>
                ) : (
                  <>
                    <Download className="h-3.5 w-3.5" />
                    {t('saveToMedia')}
                  </>
                )}
              </button>
            )}
            <button
              onClick={onRegenerate}
              disabled={isSaving}
              className="text-sm text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 font-medium transition-colors"
            >
              {t('regenerateImage')}
            </button>
          </>
        )}
      </div>
    </div>
  )
}

function ImageGeneratingSkeleton() {
  return (
    <div className="my-4 w-full max-w-md">
      <style>{`
        @keyframes img-shimmer {
          0% { transform: translateX(-100%); }
          100% { transform: translateX(100%); }
        }
      `}</style>
      <div className="relative rounded-2xl bg-gray-100 dark:bg-gray-800 overflow-hidden" style={{ paddingBottom: '100%' }}>
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3">
          <Sparkles className="h-8 w-8 text-gray-300 dark:text-gray-600 animate-pulse" />
          <span className="text-sm text-gray-400 dark:text-gray-500 font-medium animate-pulse">
            Generating image...
          </span>
        </div>
        <div
          className="absolute inset-0 bg-gradient-to-r from-transparent via-white/20 dark:via-white/5 to-transparent"
          style={{ animation: 'img-shimmer 2s ease-in-out infinite' }}
        />
      </div>
    </div>
  )
}

/**
 * StreamingMarkdown — reveals text word-by-word with a smooth domino effect.
 * When `targetText` grows (new chunks arrive), the new words animate in.
 * Once streaming is done, the full text is shown immediately on re-renders.
 */
function StreamingMarkdown({
  targetText,
  isLatest,
  markdownComponents,
  compact = false,
}: {
  targetText: string
  isLatest: boolean
  markdownComponents: Record<string, React.ComponentType<Record<string, unknown>>>
  compact?: boolean
}) {
  const [displayedText, setDisplayedText] = useState('')
  const revealRef = useRef<number | null>(null)
  const targetRef = useRef(targetText)
  const displayedRef = useRef('')

  // Keep target in sync
  targetRef.current = targetText

  useEffect(() => {
    // If not the latest message, show full text immediately
    if (!isLatest) {
      setDisplayedText(targetText)
      displayedRef.current = targetText
      return
    }

    // If we're already caught up or ahead, nothing to animate
    if (displayedRef.current.length >= targetRef.current.length) return

    // Already animating — the loop will pick up the new target
    if (revealRef.current) return

    const WORDS_PER_FRAME = 3
    const INTERVAL_MS = 20

    const reveal = () => {
      const target = targetRef.current
      const current = displayedRef.current

      if (current.length >= target.length) {
        revealRef.current = null
        return
      }

      // Advance by N words from current position
      let nextPos = current.length
      let wordsAdded = 0
      while (nextPos < target.length && wordsAdded < WORDS_PER_FRAME) {
        // Skip to next word boundary
        while (nextPos < target.length && target[nextPos] !== ' ' && target[nextPos] !== '\n') {
          nextPos++
        }
        // Skip whitespace after word
        while (nextPos < target.length && (target[nextPos] === ' ' || target[nextPos] === '\n')) {
          nextPos++
        }
        wordsAdded++
      }

      const newDisplayed = target.slice(0, nextPos)
      displayedRef.current = newDisplayed
      setDisplayedText(newDisplayed)

      if (nextPos < target.length) {
        revealRef.current = window.setTimeout(reveal, INTERVAL_MS)
      } else {
        revealRef.current = null
      }
    }

    revealRef.current = window.setTimeout(reveal, INTERVAL_MS)

    return () => {
      if (revealRef.current) {
        clearTimeout(revealRef.current)
        revealRef.current = null
      }
    }
  }, [targetText, isLatest])

  // On unmount, clean up
  useEffect(() => {
    return () => {
      if (revealRef.current) {
        clearTimeout(revealRef.current)
        revealRef.current = null
      }
    }
  }, [])

  const textToRender = isLatest ? displayedText : targetText

  if (!textToRender) return null

  return (
    <div className={`${compact ? 'text-sm' : 'text-[15px]'} leading-[1.75] text-gray-900 dark:text-gray-100`}>
      <Markdown components={markdownComponents}>
        {textToRender}
      </Markdown>
    </div>
  )
}

interface ImagePreviewData {
  base64Data?: string
  url?: string
  mimeType: string
  status: 'preview' | 'saving' | 'saved'
  savedUrl?: string
}

export interface Message {
  id: string
  role: 'user' | 'assistant'
  content: string
  toolCalls?: string[]
  draftPost?: {
    text: string
    platforms: string[]
    hashtags: string[]
    goal: string | null
    status: 'preview' | 'saving' | 'saved' | 'applied'
    action?: 'draft' | 'schedule' | 'publish_now'
    scheduledFor?: string
    savedPostId?: string
    savedAction?: 'draft' | 'schedule' | 'publish_now'
    versions?: Array<{ label: string; text: string }>
  }
  imagePreview?: ImagePreviewData
  contentPlan?: ContentPlanData
  attachments?: Array<{ url: string; name: string; mimeType: string }>
}

function getGreetingKey(): 'goodMorning' | 'goodAfternoon' | 'goodEvening' {
  const hour = new Date().getHours()
  if (hour < 12) return 'goodMorning'
  if (hour < 18) return 'goodAfternoon'
  return 'goodEvening'
}

interface AgentChatProps {
  compact?: boolean
  storageKeySuffix?: string
  onDraftCreated?: (text: string, platforms: string[], hashtags: string[]) => void
  onRefinement?: (text: string) => void
  onDiscardChanges?: () => void
  currentEditorContent?: string
  activePlatformName?: string
  onImageGenerated?: (url: string) => void
  allChunksResolved?: boolean
  conversationId?: string | null
  externalMessages?: Message[]
  onMessagesChange?: (messages: Message[]) => void
  onFirstUserMessage?: (content: string) => void
  isReadOnly?: boolean
  /** Backend ADK session ID — restored from Firestore on resume */
  initialAgentSessionId?: string | null
  /** Called when the backend returns a new/updated session ID */
  onAgentSessionIdChange?: (sessionId: string) => void
}

export function AgentChat({ compact = false, storageKeySuffix, onDraftCreated, onRefinement, onDiscardChanges, currentEditorContent, activePlatformName, onImageGenerated, allChunksResolved = false, conversationId, externalMessages, onMessagesChange, onFirstUserMessage, isReadOnly = false, initialAgentSessionId, onAgentSessionIdChange }: AgentChatProps = {}) { // eslint-disable-line @typescript-eslint/no-unused-vars
  const t = useTranslations('agent')
  const router = useRouter()
  const locale = useLocale()
  const { currentWorkspace, refreshPosts } = useWorkspace()
  const pendingRefreshRef = useRef(false)
  const { user } = useAuth()
  const { socialAccounts } = useSocialAccounts()
  const suffix = storageKeySuffix || ''
  const storageKey = currentWorkspace?.id ? `agent-chat:${currentWorkspace.id}${suffix ? `:${suffix}` : ''}` : null
  const hydratedKeyRef = useRef<string | null>(null)

  const isControlled = externalMessages !== undefined && onMessagesChange !== undefined
  const [internalMessages, setInternalMessages] = useState<Message[]>([])
  const messages = isControlled ? externalMessages : internalMessages
  // Ref tracks the latest messages for controlled mode so rapid streaming
  // updates (before React re-renders) each see the previous update's result.
  const controlledMessagesRef = useRef<Message[]>(externalMessages || [])
  if (isControlled) controlledMessagesRef.current = externalMessages
  const onMessagesChangeRef = useRef(onMessagesChange)
  onMessagesChangeRef.current = onMessagesChange
  const setMessages: React.Dispatch<React.SetStateAction<Message[]>> = useCallback((action: React.SetStateAction<Message[]>) => {
    if (isControlled) {
      const current = controlledMessagesRef.current
      const next = typeof action === 'function' ? action(current) : action
      controlledMessagesRef.current = next
      onMessagesChangeRef.current!(next)
    } else {
      setInternalMessages(action)
    }
  }, [isControlled])
  const [input, setInput] = useState('')
  const [isStreaming, setIsStreaming] = useState(false)
  const [agentSessionId, setAgentSessionId] = useState<string | null>(initialAgentSessionId ?? null)
  const [activeToolCall, setActiveToolCall] = useState<string | null>(null)
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)

  const firstName = useMemo(() => {
    const name = user?.displayName || ''
    return name.split(' ')[0] || ''
  }, [user?.displayName])

  const connectedPlatforms = useMemo(() => {
    const platformLabels: Record<string, string> = {
      linkedin: 'LinkedIn', x: 'X', instagram: 'Instagram', facebook: 'Facebook',
      tiktok: 'TikTok', youtube: 'YouTube', threads: 'Threads', bluesky: 'Bluesky',
    }
    const seen = new Set<string>()
    return socialAccounts
      .filter((a) => {
        if (seen.has(a.platform)) return false
        seen.add(a.platform)
        return true
      })
      .map((a) => ({ platform: a.platform, label: platformLabels[a.platform] || a.platform }))
  }, [socialAccounts])

  // Load messages from localStorage when storageKey becomes available or changes
  useEffect(() => {
    if (isControlled) return
    if (!storageKey || storageKey === hydratedKeyRef.current) return
    hydratedKeyRef.current = storageKey
    try {
      const saved = localStorage.getItem(storageKey)
      setMessages(saved ? JSON.parse(saved) : [])
    } catch {
      setMessages([])
    }
  }, [storageKey, isControlled, setMessages])

  // Sync backend session ID from prop (e.g., when switching conversations)
  useEffect(() => {
    setAgentSessionId(initialAgentSessionId ?? null)
  }, [initialAgentSessionId, conversationId])

  // Persist messages to localStorage (only after hydration)
  // Strip base64Data from image previews to avoid exceeding localStorage quota
  useEffect(() => {
    if (isControlled) return
    if (!storageKey || hydratedKeyRef.current !== storageKey) return
    if (messages.length === 0) {
      localStorage.removeItem(storageKey)
    } else {
      const toStore = messages.map((m) => {
        if (m.imagePreview?.base64Data) {
          return { ...m, imagePreview: { ...m.imagePreview, base64Data: undefined } }
        }
        return m
      })
      localStorage.setItem(storageKey, JSON.stringify(toStore))
    }
  }, [messages, storageKey, isControlled])

  const scrollToBottom = useCallback(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [])

  useEffect(() => {
    scrollToBottom()
  }, [messages, scrollToBottom])

  // Scroll to bottom on mount (e.g. when switching to AI tab)
  // Uses instant scroll (not smooth) and double-rAF to wait for full layout
  useEffect(() => {
    let cancelled = false
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (!cancelled) messagesEndRef.current?.scrollIntoView({ behavior: 'instant' })
      })
    })
    return () => { cancelled = true }
  }, [])

  // Refresh posts when user leaves the agent page (if a draft was created)
  useEffect(() => {
    return () => {
      if (pendingRefreshRef.current) {
        pendingRefreshRef.current = false
        refreshPosts()
      }
    }
  }, [refreshPosts])

  const [openCategory, setOpenCategory] = useState<string | null>(null)
  const [showAttachMenu, setShowAttachMenu] = useState(false)
  const attachMenuRef = useRef<HTMLDivElement>(null)
  const [mediaDialogOpen, setMediaDialogOpen] = useState(false)
  const [attachedFiles, setAttachedFiles] = useState<MediaFile[]>([])

  // Close attach menu on outside click
  useEffect(() => {
    if (!showAttachMenu) return
    const handleClick = (e: MouseEvent) => {
      if (attachMenuRef.current && !attachMenuRef.current.contains(e.target as Node)) {
        setShowAttachMenu(false)
      }
    }
    document.addEventListener('mousedown', handleClick)
    return () => document.removeEventListener('mousedown', handleClick)
  }, [showAttachMenu])

  const categories = useMemo(() => [
    {
      id: 'create',
      label: t('categories.create'),
      icon: Pencil,
      prompts: [
        t('prompts.draftPost'),
        t('prompts.writeThread'),
        t('prompts.createCaptions'),
        t('prompts.writeVideoScript'),
        t('prompts.craftCTA'),
      ],
    },
    {
      id: 'analyze',
      label: t('categories.analyze'),
      icon: BarChart3,
      prompts: [
        t('prompts.analyzePosts'),
        t('prompts.postPerformance'),
        t('prompts.contentAudit'),
        t('prompts.bestPostingTimes'),
        t('prompts.platformBreakdown'),
      ],
    },
    {
      id: 'strategy',
      label: t('categories.strategy'),
      icon: Target,
      prompts: [
        t('prompts.contentCalendar'),
        t('prompts.growthTactics'),
        t('prompts.audienceInsights'),
        t('prompts.competitorIdeas'),
        t('prompts.repurposeContent'),
      ],
    },
    {
      id: 'brand',
      label: t('categories.brand'),
      icon: Palette,
      prompts: [
        t('prompts.brandVoice'),
        t('prompts.toneCheck'),
        t('prompts.brandGuidelines'),
        t('prompts.messagingPillars'),
        t('prompts.elevatorPitch'),
      ],
    },
    {
      id: 'inspire',
      label: t('categories.inspire'),
      icon: Lightbulb,
      prompts: [
        t('prompts.contentIdeas'),
        t('prompts.hookIdeas'),
        t('prompts.trendingTopics'),
        t('prompts.engagementPrompts'),
        t('prompts.storytellingAngles'),
      ],
    },
  ], [t])

  const sendMessage = async (content: string) => {
    if ((!content.trim() && attachedFiles.length === 0) || isStreaming || !currentWorkspace?.id) return

    // Convert attached files to base64 (local) or URL references (workspace media) for sending to API
    const fileAttachments: Array<{ base64?: string; url?: string; mimeType: string; name: string }> = []
    const attachmentPreviews: Array<{ url: string; name: string; mimeType: string }> = []
    for (const af of attachedFiles) {
      try {
        // Determine mime type from file or extension
        const ext = af.file.name.split('.').pop()?.toLowerCase() || ''
        const extMimeMap: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml' }
        const mimeType = af.file.type || extMimeMap[ext] || 'image/png'

        if (af.firebaseUrl) {
          // Workspace media — send URL, server will fetch the data
          fileAttachments.push({ url: af.firebaseUrl, mimeType, name: af.file.name })
          attachmentPreviews.push({ url: af.firebaseUrl, name: af.file.name, mimeType })
        } else if (af.file.size > 0) {
          // Local file upload — read and convert to base64
          const arrayBuffer = await af.file.arrayBuffer()
          const base64 = btoa(
            new Uint8Array(arrayBuffer).reduce((data, byte) => data + String.fromCharCode(byte), '')
          )
          fileAttachments.push({ base64, mimeType, name: af.file.name })
          attachmentPreviews.push({ url: af.preview, name: af.file.name, mimeType })
        }
      } catch {
        // Skip files that fail to read
      }
    }

    const userMessage: Message = {
      id: Date.now().toString(),
      role: 'user',
      content: content.trim(),
      ...(attachmentPreviews.length > 0 ? { attachments: attachmentPreviews } : {}),
    }

    if (messages.length === 0 && onFirstUserMessage) {
      onFirstUserMessage(content.trim())
    }

    const newMessages = [...messages, userMessage]
    setMessages(newMessages)
    setInput('')
    setAttachedFiles([])
    setIsStreaming(true)
    setActiveToolCall(null)

    // Create assistant message placeholder
    const assistantId = (Date.now() + 1).toString()
    setMessages((prev) => [
      ...prev,
      { id: assistantId, role: 'assistant', content: '', toolCalls: [] },
    ])

    try {
      const token = await user?.getIdToken()
      const response = await fetch('/api/ai/agent/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          workspaceId: currentWorkspace.id,
          messages: newMessages.map((m) => {
            let content = m.content
            // Include draft post text in conversation history so the agent
            // has context of previously created drafts for follow-up requests
            if (m.draftPost?.text) {
              const draftContext = `[Draft post created for ${m.draftPost.platforms.join(', ') || 'social media'}]\n${m.draftPost.text}`
              content = content ? `${content}\n\n${draftContext}` : draftContext
            }
            if (m.contentPlan) {
              const planStatus = m.contentPlan.status
              const planSummary = m.contentPlan.plan.map((p) => `${p.date} ${p.time}: ${p.topic} (${p.goal})`).join('; ')
              const planContext = `[Content plan ${planStatus}: ${m.contentPlan.days} days, ${m.contentPlan.plan.length} posts — ${planSummary}]`
              content = content ? `${content}\n\n${planContext}` : planContext
            }
            return { role: m.role, content }
          }),
          language: document.documentElement.lang || 'en',
          ...(agentSessionId ? { sessionId: agentSessionId } : {}),
          ...(compact && currentEditorContent ? { currentEditorContent } : {}),
          ...(compact && activePlatformName ? { activePlatformName } : {}),
          ...(fileAttachments.length > 0 ? { attachments: fileAttachments } : {}),
          // Pass last generated image for iterative refinement
          ...(() => {
            // Find the last assistant message with an image preview (search from newest)
            for (let i = newMessages.length - 1; i >= 0; i--) {
              const msg = newMessages[i]
              if (msg.imagePreview) {
                if (msg.imagePreview.base64Data) {
                  return { lastGeneratedImage: { base64: msg.imagePreview.base64Data, mimeType: msg.imagePreview.mimeType } }
                }
                const imageUrl = msg.imagePreview.savedUrl || msg.imagePreview.url
                if (imageUrl) {
                  return { lastGeneratedImage: { url: imageUrl, mimeType: msg.imagePreview.mimeType } }
                }
              }
            }
            return {}
          })(),
        }),
      })

      if (!response.ok) {
        throw new Error(`Request failed: ${response.status}`)
      }

      const reader = response.body?.getReader()
      if (!reader) throw new Error('No response body')

      const decoder = new TextDecoder()
      let buffer = ''

      while (true) {
        const { done, value } = await reader.read()
        if (done) break

        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split('\n')
        buffer = lines.pop() || ''

        for (const line of lines) {
          if (!line.startsWith('data: ')) continue
          const jsonStr = line.slice(6).trim()
          if (!jsonStr) continue

          try {
            const data = JSON.parse(jsonStr)

            if (data.error) {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId
                    ? { ...m, content: m.content + `\n\nError: ${data.error}` }
                    : m
                )
              )
              break
            }

            if (data.toolCall) {
              setActiveToolCall(data.toolName)
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId
                    ? {
                        ...m,
                        toolCalls: [...(m.toolCalls || []), data.toolName],
                      }
                    : m
                )
              )
              continue
            }

            if (data.draftPreview) {
              const draft = data.draft
              const draftText = draft.text || ''
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId
                    ? {
                        ...m,
                        draftPost: {
                          text: draftText,
                          platforms: draft.platforms || [],
                          hashtags: draft.hashtags || [],
                          goal: draft.goal || null,
                          status: 'preview' as const,
                          action: draft.action || 'draft',
                          scheduledFor: draft.scheduledFor || undefined,
                          versions: draft.versions || undefined,
                        },
                      }
                    : m
                )
              )
              // Auto-show diff chunks in editor when refining existing content
              // Skip auto-refinement when versions exist — let the user pick first
              const hasVersions = draft.versions && draft.versions.length > 1
              if (currentEditorContent && onRefinement && draftText && !hasVersions) {
                onRefinement(draftText)
              }
              continue
            }

            if (data.planPreview) {
              const planData = data.plan
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId
                    ? {
                        ...m,
                        contentPlan: {
                          days: planData.days || 7,
                          startDate: planData.startDate || new Date().toISOString(),
                          theme: planData.theme || undefined,
                          platforms: planData.platforms || [],
                          plan: (planData.plan || []).map((item: { date?: string; time?: string; topic?: string; postFocus?: string; goal?: string; voice?: string; platforms?: string[] }) => ({
                            date: item.date || '',
                            time: item.time || '',
                            topic: item.topic || '',
                            postFocus: item.postFocus || '',
                            goal: item.goal || '',
                            voice: item.voice || '',
                            platforms: item.platforms || [],
                            enabled: true,
                          })),
                          status: 'preview' as const,
                        },
                      }
                    : m
                )
              )
              continue
            }

            if (data.imagePreview) {
              const img = data.image
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId
                    ? {
                        ...m,
                        imagePreview: {
                          base64Data: img.base64Data || undefined,
                          url: img.url || undefined,
                          mimeType: img.mimeType,
                          status: 'preview' as const,
                        },
                      }
                    : m
                )
              )
              continue
            }

            if (data.text) {
              setActiveToolCall(null)
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId
                    ? { ...m, content: m.content + data.text }
                    : m
                )
              )
            }

            if (data.done) {
              setActiveToolCall(null)
              // Capture the backend session ID for multi-turn persistence
              if (data.sessionId) {
                setAgentSessionId(data.sessionId)
                onAgentSessionIdChange?.(data.sessionId)
              }
            }
          } catch {
            // Skip malformed JSON
          }
        }
      }
    } catch (error) {
      console.error('Agent chat error:', error)
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? {
                ...m,
                content:
                  error instanceof Error
                    ? error.message
                    : 'Something went wrong.',
              }
            : m
        )
      )
    } finally {
      setIsStreaming(false)
      setActiveToolCall(null)
    }
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      sendMessage(input)
    }
  }

  const handlePaste = (e: React.ClipboardEvent) => {
    const items = e.clipboardData?.items
    if (!items) return
    const imageFiles: MediaFile[] = []
    for (let i = 0; i < items.length; i++) {
      const item = items[i]
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile()
        if (file) {
          const ext = file.type.split('/')[1] || 'png'
          const name = `pasted-image-${Date.now()}.${ext}`
          const namedFile = new File([file], name, { type: file.type })
          imageFiles.push({
            file: namedFile,
            preview: URL.createObjectURL(file),
            type: 'image',
          })
        }
      }
    }
    if (imageFiles.length > 0) {
      e.preventDefault()
      setAttachedFiles((prev) => [...prev, ...imageFiles])
    }
  }

  const clearChat = () => {
    setMessages([])
    setInput('')
  }

  const savePost = async (messageId: string, action: 'draft' | 'schedule' | 'publish_now', scheduledForOverride?: string, selectedText?: string) => {
    const msg = messages.find((m) => m.id === messageId)
    if (!msg?.draftPost || msg.draftPost.status !== 'preview' || !currentWorkspace?.id || !user?.uid) return

    // Set status to saving
    setMessages((prev) =>
      prev.map((m) =>
        m.id === messageId && m.draftPost
          ? { ...m, draftPost: { ...m.draftPost, status: 'saving' as const } }
          : m
      )
    )

    try {
      const token = await user?.getIdToken()

      let status: string
      let scheduledFor: string
      let publishNow = false

      if (action === 'schedule') {
        status = 'scheduled'
        scheduledFor = scheduledForOverride || msg.draftPost.scheduledFor || new Date().toISOString()
      } else if (action === 'publish_now') {
        status = 'scheduled'
        scheduledFor = new Date().toISOString()
        publishNow = true
      } else {
        status = 'draft'
        scheduledFor = new Date().toISOString()
      }

      const res = await fetch('/api/posts/create', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          userId: user.uid,
          workspaceId: currentWorkspace.id,
          content: {
            text: selectedText || msg.draftPost.text,
            hashtags: msg.draftPost.hashtags || [],
          },
          platforms: msg.draftPost.platforms || [],
          scheduledFor,
          status,
          ...(publishNow ? { publishNow: true } : {}),
          ...(msg.draftPost.goal ? { goal: msg.draftPost.goal } : {}),
        }),
      })

      if (!res.ok) throw new Error('Failed to save post')

      const data = await res.json()
      const savedPostId = data?.postId || data?.id || ''

      setMessages((prev) =>
        prev.map((m) =>
          m.id === messageId && m.draftPost
            ? { ...m, draftPost: { ...m.draftPost, status: 'saved' as const, savedPostId, savedAction: action } }
            : m
        )
      )
      pendingRefreshRef.current = true
    } catch (error) {
      console.error('Failed to save post:', error)
      // Revert to preview status
      setMessages((prev) =>
        prev.map((m) =>
          m.id === messageId && m.draftPost
            ? { ...m, draftPost: { ...m.draftPost, status: 'preview' as const } }
            : m
        )
      )
    }
  }

  const handlePlatformsChange = (messageId: string, platforms: string[]) => {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === messageId && m.draftPost
          ? { ...m, draftPost: { ...m.draftPost, platforms } }
          : m
      )
    )
  }

  const handleEdit = async (messageId: string) => {
    const msg = messages.find((m) => m.id === messageId)
    if (!msg?.draftPost || !currentWorkspace?.id) return

    // If already saved, navigate to compose with the saved post ID
    if (msg.draftPost.savedPostId) {
      router.push(`/${locale}/workspace/${currentWorkspace.id}/compose?postId=${msg.draftPost.savedPostId}`)
      return
    }

    // Otherwise save as draft first, then navigate
    if (msg.draftPost.status !== 'preview' || !user?.uid) return

    setMessages((prev) =>
      prev.map((m) =>
        m.id === messageId && m.draftPost
          ? { ...m, draftPost: { ...m.draftPost, status: 'saving' as const } }
          : m
      )
    )

    try {
      const token = await user?.getIdToken()
      const res = await fetch('/api/posts/create', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          userId: user.uid,
          workspaceId: currentWorkspace.id,
          content: {
            text: msg.draftPost.text,
            hashtags: msg.draftPost.hashtags || [],
          },
          platforms: msg.draftPost.platforms || [],
          scheduledFor: new Date().toISOString(),
          status: 'draft',
          ...(msg.draftPost.goal ? { goal: msg.draftPost.goal } : {}),
        }),
      })

      if (!res.ok) throw new Error('Failed to save draft')

      const data = await res.json()
      const savedPostId = data?.postId || data?.id || ''

      setMessages((prev) =>
        prev.map((m) =>
          m.id === messageId && m.draftPost
            ? { ...m, draftPost: { ...m.draftPost, status: 'saved' as const, savedPostId, savedAction: 'draft' as const } }
            : m
        )
      )
      pendingRefreshRef.current = true

      if (savedPostId) {
        router.push(`/${locale}/workspace/${currentWorkspace.id}/compose?postId=${savedPostId}`)
      }
    } catch (error) {
      console.error('Failed to save draft for editing:', error)
      setMessages((prev) =>
        prev.map((m) =>
          m.id === messageId && m.draftPost
            ? { ...m, draftPost: { ...m.draftPost, status: 'preview' as const } }
            : m
        )
      )
    }
  }


  const saveImage = async (messageId: string) => {
    const msg = messages.find((m) => m.id === messageId)
    if (!msg?.imagePreview || msg.imagePreview.status !== 'preview' || !currentWorkspace?.id || !user?.uid) return

    // Set status to saving
    setMessages((prev) =>
      prev.map((m) =>
        m.id === messageId && m.imagePreview
          ? { ...m, imagePreview: { ...m.imagePreview, status: 'saving' as const } }
          : m
      )
    )

    try {
      let savedUrl: string

      if (msg.imagePreview.url) {
        // Image already in Storage but no Firestore doc — create one via media API
        savedUrl = msg.imagePreview.url
      } else {
        // Convert base64 to File and upload
        const byteString = atob(msg.imagePreview.base64Data!)
        const ab = new ArrayBuffer(byteString.length)
        const ia = new Uint8Array(ab)
        for (let i = 0; i < byteString.length; i++) {
          ia[i] = byteString.charCodeAt(i)
        }
        const ext = msg.imagePreview.mimeType.split('/')[1] || 'png'
        const blob = new Blob([ab], { type: msg.imagePreview.mimeType })
        const file = new File([blob], `ai-generated-${Date.now()}.${ext}`, { type: msg.imagePreview.mimeType })

        const path = `workspaces/${currentWorkspace.id}/media/${file.name}`
        savedUrl = await StorageService.uploadFile(file, path)
      }

      // Create Firestore media document via the media API
      const token = await user?.getIdToken()
      const fileName = savedUrl.split('/').pop() || `ai-generated-${Date.now()}.png`
      await fetch(`/api/workspace/${currentWorkspace.id}/media`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          url: savedUrl,
          name: fileName,
          type: 'image',
          size: 0,
          tags: ['ai-generated'],
        }),
      })

      setMessages((prev) =>
        prev.map((m) =>
          m.id === messageId && m.imagePreview
            ? { ...m, imagePreview: { ...m.imagePreview, status: 'saved' as const, savedUrl } }
            : m
        )
      )

      // In compact mode, auto-add to post after saving
      if (onImageGenerated && savedUrl) {
        onImageGenerated(savedUrl)
      }
    } catch (error) {
      console.error('Failed to save image:', error)
      setMessages((prev) =>
        prev.map((m) =>
          m.id === messageId && m.imagePreview
            ? { ...m, imagePreview: { ...m.imagePreview, status: 'preview' as const } }
            : m
        )
      )
    }
  }

  const handleRegenerate = () => {
    setInput('Regenerate this image with changes: ')
    inputRef.current?.focus()
  }

  const acceptPlan = (messageId: string) => {
    const msg = messages.find((m) => m.id === messageId)
    if (!msg?.contentPlan || msg.contentPlan.status !== 'preview') return

    const enabledItems = msg.contentPlan.plan.filter((p) => p.enabled)
    if (enabledItems.length === 0) return

    // Set status to executing
    setMessages((prev) =>
      prev.map((m) =>
        m.id === messageId && m.contentPlan
          ? { ...m, contentPlan: { ...m.contentPlan, status: 'executing' as const } }
          : m
      )
    )

    // Build a structured approval message for the agent
    const planJson = JSON.stringify(enabledItems.map((item) => ({
      date: item.date,
      time: item.time,
      topic: item.topic,
      postFocus: item.postFocus,
      goal: item.goal,
      voice: item.voice,
      platforms: item.platforms,
    })))

    const approvalMessage = `I approve the content plan. Please execute it with these ${enabledItems.length} posts: ${planJson}`
    sendMessage(approvalMessage)

    // Mark as executed after sending (the agent will call executeContentPlan)
    // We set it after a delay to let the agent process
    setTimeout(() => {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === messageId && m.contentPlan
            ? { ...m, contentPlan: { ...m.contentPlan, status: 'executed' as const, createdCount: enabledItems.length } }
            : m
        )
      )
      pendingRefreshRef.current = true
    }, 2000)
  }

  const rejectPlan = (messageId: string) => {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === messageId && m.contentPlan
          ? { ...m, contentPlan: { ...m.contentPlan, status: 'rejected' as const } }
          : m
      )
    )
  }

  const togglePlanPost = (messageId: string, index: number, enabled: boolean) => {
    setMessages((prev) =>
      prev.map((m) => {
        if (m.id !== messageId || !m.contentPlan) return m
        const newPlan = [...m.contentPlan.plan]
        newPlan[index] = { ...newPlan[index], enabled }
        return { ...m, contentPlan: { ...m.contentPlan, plan: newPlan } }
      })
    )
  }

  const getToolCallInfo = (toolName: string): { label: string; icon: LucideIcon } => {
    // Map supports both Python snake_case (from ADK agent) and legacy camelCase names
    const map: Record<string, { label: string; icon: LucideIcon }> = {
      // Python ADK tool names (snake_case)
      get_brand_dna: { label: t('fetchingBrandDNA'), icon: Palette },
      get_posts: { label: t('fetchingPosts'), icon: FileText },
      get_social_accounts: { label: t('fetchingSocialAccounts'), icon: Share2 },
      get_post_stats: { label: t('fetchingPostStats'), icon: BarChart3 },
      get_workspace_settings_tool: { label: t('fetchingSettings'), icon: Settings },
      create_draft_post_tool: { label: t('creatingDraftPost'), icon: PenTool },
      update_post_tool: { label: t('updatingPost'), icon: RefreshCw },
      delete_post_tool: { label: t('deletingPost'), icon: Trash2 },
      create_content_plan_tool: { label: t('creatingContentPlan'), icon: Calendar },
      execute_content_plan_tool: { label: t('executingContentPlan'), icon: Calendar },
      get_voice_profiles: { label: t('fetchingVoiceProfiles'), icon: Palette },
      // Sub-agent names (used via AgentTool)
      planContent: { label: t('creatingContentPlan'), icon: Calendar },
      searchWeb: { label: t('searchingWeb'), icon: Search },
      generateImage: { label: t('generatingImage'), icon: ImagePlus },
      // Legacy camelCase (kept for compatibility)
      getBrandDNA: { label: t('fetchingBrandDNA'), icon: Palette },
      getPosts: { label: t('fetchingPosts'), icon: FileText },
      getSocialAccounts: { label: t('fetchingSocialAccounts'), icon: Share2 },
      getPostStats: { label: t('fetchingPostStats'), icon: BarChart3 },
      getWorkspaceSettings: { label: t('fetchingSettings'), icon: Settings },
      createDraftPost: { label: t('creatingDraftPost'), icon: PenTool },
      updatePost: { label: t('updatingPost'), icon: RefreshCw },
      deletePost: { label: t('deletingPost'), icon: Trash2 },
      createContentPlan: { label: t('creatingContentPlan'), icon: Calendar },
      executeContentPlan: { label: t('executingContentPlan'), icon: Calendar },
      getVoiceProfiles: { label: t('fetchingVoiceProfiles'), icon: Palette },
    }
    return map[toolName] || { label: t('thinking'), icon: Globe }
  }

  const isEmpty = messages.length === 0

  // Last assistant message ID — only this one gets the streaming animation
  const lastAssistantMessageId = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === 'assistant') return messages[i].id
    }
    return null
  }, [messages])

  // Memoized markdown components to avoid re-creating on every render
  const mdComponents = useMemo(() => ({
    p: ({ children }: Record<string, unknown>) => <p className="my-3">{children as React.ReactNode}</p>,
    strong: ({ children }: Record<string, unknown>) => <strong className="font-semibold">{children as React.ReactNode}</strong>,
    ul: ({ children }: Record<string, unknown>) => <ul className="my-3 ml-6 list-disc space-y-1.5">{children as React.ReactNode}</ul>,
    ol: ({ children }: Record<string, unknown>) => <ol className="my-3 ml-6 list-decimal space-y-1.5">{children as React.ReactNode}</ol>,
    li: ({ children }: Record<string, unknown>) => <li className="pl-1">{children as React.ReactNode}</li>,
    h1: ({ children }: Record<string, unknown>) => <h1 className="text-xl font-bold mt-6 mb-2">{children as React.ReactNode}</h1>,
    h2: ({ children }: Record<string, unknown>) => <h2 className="text-lg font-bold mt-6 mb-2">{children as React.ReactNode}</h2>,
    h3: ({ children }: Record<string, unknown>) => <h3 className="text-base font-semibold mt-5 mb-2">{children as React.ReactNode}</h3>,
    hr: () => <hr className="my-5 border-gray-200 dark:border-gray-700" />,
    code: ({ children }: Record<string, unknown>) => <code className="bg-gray-100 dark:bg-[#333] px-1.5 py-0.5 rounded text-[14px] font-mono text-rose-300">{children as React.ReactNode}</code>,
    a: ({ href, children }: Record<string, unknown>) => <a href={href as string} target="_blank" rel="noopener noreferrer" className="underline decoration-gray-400 hover:decoration-gray-600 dark:decoration-gray-500 dark:hover:decoration-gray-300 underline-offset-2">{children as React.ReactNode}</a>,
  }), [])

  // Shared input component
  const renderInput = (variant: 'empty' | 'conversation') => {
    const isEmptyState = variant === 'empty'
    const inputPadding = compact ? 'px-3' : 'px-5'
    const inputPt = compact ? 'pt-3' : 'pt-4'
    const borderRadius = compact ? 'rounded-2xl' : 'rounded-3xl'
    return (
      <div className={isEmptyState && !compact ? 'w-full max-w-2xl mx-auto' : 'w-full'}>
        <div className={`relative ${borderRadius} border transition-colors ${
          isEmptyState
            ? 'border-gray-200/60 dark:border-palette-cream/10 bg-gray-50/80 dark:bg-[#2a2a2a] shadow-sm'
            : 'border-gray-200/60 dark:border-palette-cream/10 bg-gray-50/80 dark:bg-[#2a2a2a]'
        } ${isReadOnly ? 'cursor-not-allowed opacity-60' : ''}`}>
          {/* Attached file previews */}
          {attachedFiles.length > 0 && (
            <div className={`flex flex-wrap gap-2 ${inputPadding} ${inputPt}`}>
              {attachedFiles.map((file, i) => (
                <div key={i} className="relative group">
                  {file.type === 'image' ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={file.preview}
                      alt={file.file.name}
                      className="w-16 h-16 rounded-lg object-cover border border-gray-200 dark:border-gray-700"
                    />
                  ) : (
                    <div className="w-16 h-16 rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-100 dark:bg-gray-800 flex items-center justify-center">
                      <span className="text-[10px] text-gray-500 dark:text-gray-400 font-medium uppercase">
                        {file.file.name.split('.').pop()}
                      </span>
                    </div>
                  )}
                  <button
                    onClick={() => setAttachedFiles((prev) => prev.filter((_, idx) => idx !== i))}
                    className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-gray-800 dark:bg-gray-600 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
          {/* Textarea - full width, aligned left */}
          <div className={`${inputPadding} ${inputPt}`}>
            <textarea
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              onPaste={handlePaste}
              placeholder={t('placeholder')}
              disabled={isStreaming || isReadOnly}
              rows={compact ? 1 : 2}
              className={`w-full resize-none bg-transparent text-[15px] leading-[1.75] text-gray-900 dark:text-gray-100 placeholder:text-gray-400 dark:placeholder:text-gray-500 focus:outline-none ${compact ? 'max-h-24' : 'max-h-40'} overflow-y-auto`}
              style={{ minHeight: compact ? '36px' : '52px' }}
              onInput={(e) => {
                const target = e.target as HTMLTextAreaElement
                target.style.height = 'auto'
                target.style.height = `${Math.min(target.scrollHeight, compact ? 96 : 160)}px`
              }}
            />
          </div>
          {/* Bottom row: + button left, send button right */}
          <div className={`flex items-center justify-between ${compact ? 'px-2 pb-2' : 'px-3 pb-3'} pt-1`}>
            {/* + attach button */}
            <div className="relative" ref={attachMenuRef}>
              <button
                type="button"
                onClick={() => !isReadOnly && setShowAttachMenu((v) => !v)}
                disabled={isReadOnly}
                className={`w-8 h-8 rounded-lg flex items-center justify-center text-gray-400 dark:text-gray-500 transition-colors ${isReadOnly ? 'cursor-not-allowed opacity-50' : 'hover:text-gray-600 dark:hover:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700'}`}
              >
                <Plus className="h-5 w-5" />
              </button>
              {showAttachMenu && (
                <div className={`absolute left-0 w-56 rounded-xl border border-gray-200/60 dark:border-gray-700/60 bg-white dark:bg-[#2a2a2a] shadow-lg z-20 overflow-hidden ${
                  isEmptyState ? 'top-full mt-2' : 'bottom-full mb-2'
                }`}>
                  <button
                    onClick={() => {
                      setShowAttachMenu(false)
                      setMediaDialogOpen(true)
                    }}
                    className="w-full flex items-center gap-3 px-4 py-3 text-sm text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-[#333] transition-colors"
                  >
                    <ImagePlus className="h-4 w-4" />
                    {t('addFilesOrPhotos')}
                  </button>
                </div>
              )}
            </div>
            <button
              onClick={() => sendMessage(input)}
              disabled={(!input.trim() && attachedFiles.length === 0) || isStreaming || isReadOnly}
              className={`flex-shrink-0 ${compact ? 'w-8 h-8 rounded-lg' : 'w-9 h-9 rounded-xl'} bg-palette-orange text-white flex items-center justify-center disabled:opacity-30 disabled:cursor-not-allowed hover:bg-palette-orange/90 transition-colors`}
            >
              {isStreaming ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ArrowUp className={`${compact ? 'h-4 w-4' : 'h-5 w-5'} stroke-[2.5]`} />
              )}
            </button>
          </div>
        </div>
      </div>
    )
  }

  // Render messages list (shared between compact and full)
  const lastDraftMessageId = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].draftPost) return messages[i].id
    }
    return null
  }, [messages])

  const renderMessages = () => (
    <div className={`flex-1 overflow-y-auto ${compact ? 'compose-sidebar-scrollbar' : 'agent-chat-scrollbar'}`}>
      <div className={`${compact ? 'px-3 pt-4 pb-4 space-y-4' : 'max-w-4xl mx-auto px-4 pt-10 pb-6 space-y-8'}`}>
        {messages.map((message) => (
          <div key={message.id}>
            {message.role === 'user' ? (
              <div className="flex flex-col items-end gap-1.5">
                {message.attachments && message.attachments.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 justify-end max-w-[85%]">
                    {message.attachments.map((att, i) => (
                      att.mimeType.startsWith('image/') ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          key={i}
                          src={att.url.startsWith('http') ? `/api/image/proxy?url=${encodeURIComponent(att.url)}` : att.url}
                          alt={att.name}
                          className="w-20 h-20 rounded-xl object-cover"
                        />
                      ) : (
                        <div key={i} className="w-20 h-20 rounded-xl bg-gray-100 dark:bg-[#2a2a2a] border border-gray-200 dark:border-gray-700 flex items-center justify-center">
                          <span className="text-[10px] text-gray-500 dark:text-gray-400 font-medium uppercase">
                            {att.name.split('.').pop()}
                          </span>
                        </div>
                      )
                    ))}
                  </div>
                )}
                <div className={`max-w-[85%] bg-palette-orange text-white rounded-2xl rounded-br-md ${compact ? 'px-3 py-2' : 'px-5 py-3'}`}>
                  <div className={`whitespace-pre-wrap ${compact ? 'text-sm' : 'text-[15px]'} leading-relaxed`}>
                    {message.content}
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex gap-2 items-start">
                <div className="flex-shrink-0 mt-0.5">
                  <AntHead size={compact ? 'sm' : 'md'} />
                </div>
                <div className="flex-1 min-w-0">
                {/* Tool activity — unified display for streaming + completed states */}
                {(() => {
                  const isActiveMessage = isStreaming && message.id === lastAssistantMessageId
                  const hasToolCalls = message.toolCalls && message.toolCalls.length > 0
                  const hasContent = !!(message.content || message.draftPost || message.imagePreview || message.contentPlan)

                  // During streaming with no content yet: show ant + thinking bubble
                  if (isActiveMessage && !hasContent && !hasToolCalls) {
                    return (
                      <div className="mb-3">
                        <div className={`bg-gray-100 dark:bg-[#2a2a2a] ${compact ? 'rounded-lg p-3' : 'rounded-xl p-4'}`}>
                          <div className={`flex items-center gap-2 ${compact ? 'text-xs' : 'text-sm'} text-gray-500 dark:text-gray-400`}>
                            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-palette-orange" />
                            <span>{t('thinking')}</span>
                          </div>
                        </div>
                      </div>
                    )
                  }

                  if (!hasToolCalls) return null

                  // Deduplicate consecutive identical tool calls
                  const uniqueTools: string[] = []
                  for (const tool of message.toolCalls!) {
                    if (uniqueTools[uniqueTools.length - 1] !== tool) {
                      uniqueTools.push(tool)
                    }
                  }

                  // Build tool step rows
                  const toolRows = uniqueTools.map((tool, i) => {
                    const { label } = getToolCallInfo(tool)
                    const displayLabel = label.replace(/\.{3}$/, '')
                    const isLast = i === uniqueTools.length - 1
                    const isActive = isActiveMessage && isLast

                    return (
                      <div key={`${tool}-${i}`} className={`flex items-center gap-2 ${compact ? 'text-xs' : 'text-sm'}`}>
                        {isActive ? (
                          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-palette-orange" />
                        ) : (
                          <Check className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                        )}
                        <span className={isActive ? 'text-gray-300 dark:text-gray-200' : 'text-gray-400 dark:text-gray-500'}>
                          {isActive ? label : displayLabel}
                        </span>
                      </div>
                    )
                  })

                  // During streaming: ant + tool steps inside bubble
                  if (isActiveMessage) {
                    return (
                      <div className="mb-3">
                        <div className={`bg-gray-100 dark:bg-[#2a2a2a] ${compact ? 'rounded-lg p-3' : 'rounded-xl p-4'}`}>
                          <div className="space-y-1.5">
                            {toolRows}
                            <div className="flex gap-1 pt-1">
                              <span className="w-1 h-1 rounded-full bg-palette-orange animate-pulse" />
                              <span className="w-1 h-1 rounded-full bg-palette-orange/50 animate-pulse [animation-delay:150ms]" />
                              <span className="w-1 h-1 rounded-full bg-palette-orange/25 animate-pulse [animation-delay:300ms]" />
                            </div>
                          </div>
                        </div>
                      </div>
                    )
                  }

                  // After streaming: collapsible summary in bubble
                  return (
                    <Accordion type="single" collapsible className="mb-3">
                      <AccordionItem value="tools" className="border-0">
                        <AccordionTrigger className={`py-1.5 ${compact ? 'text-xs' : 'text-sm'} text-gray-400 dark:text-gray-500 hover:no-underline font-normal`}>
                          <span>{t('toolCallSummary', { count: uniqueTools.length })}</span>
                        </AccordionTrigger>
                        <AccordionContent className="pb-2">
                          <div className={`bg-gray-100 dark:bg-[#2a2a2a] ${compact ? 'rounded-lg p-3' : 'rounded-xl p-4'}`}>
                            <div className="space-y-1.5">
                              {toolRows}
                            </div>
                          </div>
                        </AccordionContent>
                      </AccordionItem>
                    </Accordion>
                  )
                })()}
                {/* Assistant text */}
                {message.content ? (
                  <StreamingMarkdown
                    targetText={message.content}
                    isLatest={isStreaming && message.id === lastAssistantMessageId}
                    markdownComponents={mdComponents}
                    compact={compact}
                  />
                ) : null}
                {isStreaming && message.id === lastAssistantMessageId && activeToolCall === 'generateImage' && !message.imagePreview && (
                  <ImageGeneratingSkeleton />
                )}
                {message.draftPost && (
                  <DraftPostCard
                    draft={message.draftPost}
                    onSave={(action, scheduledFor, activeText) => savePost(message.id, action, scheduledFor, activeText)}
                    onEdit={() => handleEdit(message.id)}
                    onPlatformsChange={(platforms) => handlePlatformsChange(message.id, platforms)}
                    connectedPlatforms={connectedPlatforms}
                    onApplyToEditor={(onDraftCreated || onRefinement) ? (selectedText) => {
                      const draft = message.draftPost!
                      const textToApply = selectedText || draft.text
                      // When refining existing content, show inline diff
                      if (currentEditorContent && onRefinement) {
                        onRefinement(textToApply)
                      } else if (onDraftCreated) {
                        onDraftCreated(textToApply, draft.platforms, draft.hashtags)
                      }
                      // Mark as applied and commit the selected version text
                      setMessages((prev) =>
                        prev.map((m) =>
                          m.id === message.id && m.draftPost
                            ? { ...m, draftPost: { ...m.draftPost, text: textToApply, status: 'applied' as const } }
                            : m
                        )
                      )
                    } : undefined}
                    onDiscard={onDiscardChanges}
                    compact={compact}
                    isRefinement={!!currentEditorContent && !!onRefinement}
                    hideActions={message.id !== lastDraftMessageId || allChunksResolved}
                  />
                )}
                {message.contentPlan && (
                  <PlanPreviewCard
                    plan={message.contentPlan}
                    onAccept={() => acceptPlan(message.id)}
                    onReject={() => rejectPlan(message.id)}
                    onTogglePost={(index, enabled) => togglePlanPost(message.id, index, enabled)}
                  />
                )}
                {message.imagePreview && (
                  <ImagePreviewCard
                    image={message.imagePreview}
                    onSave={() => saveImage(message.id)}
                    onRegenerate={handleRegenerate}
                    onAddToPost={onImageGenerated ? () => {
                      const img = message.imagePreview!
                      const url = img.savedUrl || img.url
                      if (url) onImageGenerated(url)
                    } : undefined}
                  />
                )}
              </div>
              </div>
            )}
          </div>
        ))}
        <div ref={messagesEndRef} />
      </div>
    </div>
  )

  return (
    <div className="flex flex-col h-full min-h-0 bg-white dark:bg-background">
      {isEmpty ? (
        compact ? (
          /* ─── Compact empty state: welcome bubble + quick actions + input ─── */
          <div className="flex-1 flex flex-col h-full">
            <div className="flex-1 overflow-y-auto px-4 pt-4 pb-2 compose-sidebar-scrollbar">
              {/* AI Welcome message */}
              <div className="flex gap-2 items-start">
                <div className="flex-shrink-0 mt-0.5">
                  <AntHead size={compact ? 'sm' : 'md'} />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="bg-gray-100 dark:bg-[#2a2a2a] rounded-tl-none rounded-tr-xl rounded-br-xl rounded-bl-xl p-3">
                    <p className="text-[13px] text-gray-700 dark:text-gray-300 leading-relaxed mb-3">
                      {t('compactGreeting')}
                    </p>
                    <div className="space-y-1.5">
                      {[
                        { icon: PenTool, label: t('quickActions.writePost'), prompt: t('prompts.draftPost') },
                        { icon: RefreshCw, label: t('quickActions.improveText'), prompt: t('prompts.craftCTA') },
                        { icon: ImagePlus, label: t('quickActions.generateImage'), prompt: t('prompts.contentIdeas') },
                        { icon: Globe, label: t('quickActions.translate'), prompt: t('prompts.repurposeContent') },
                      ].map((action, i) => (
                        <button
                          key={i}
                          onClick={() => sendMessage(action.prompt)}
                          disabled={isStreaming || isReadOnly}
                          className="flex items-center gap-2 w-full px-2.5 py-2 rounded-lg border border-gray-200/60 dark:border-gray-600/50 hover:bg-gray-50 dark:hover:bg-[#333] transition-colors text-left disabled:opacity-50"
                        >
                          <action.icon className="h-3.5 w-3.5 text-palette-orange flex-shrink-0" />
                          <span className="text-xs text-gray-600 dark:text-gray-400">{action.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
            {/* Input pinned at bottom */}
            <div className="flex-shrink-0 px-3 py-3 border-t border-gray-200 dark:border-palette-cream/10">
              {renderInput('empty')}
            </div>
          </div>
        ) : (
          /* ─── Full empty state: centered greeting + input + prompts ─── */
          <div className="flex-1 flex flex-col items-center justify-center px-4 min-h-[calc(100svh-4rem)]">
            {/* Greeting */}
            <div className="flex items-center gap-3 mb-8">
              <AntHead size="lg" hoverAnimate />
              <h1 className="text-3xl sm:text-4xl font-light text-gray-800 dark:text-gray-100 tracking-tight font-serif">
                {t(getGreetingKey(), { name: firstName })}
              </h1>
            </div>

            {/* Input */}
            {renderInput('empty')}

            {/* Category chips & dropdown */}
            <div className="relative mt-5 max-w-2xl w-full">
              {/* Chips row */}
              <div className="flex flex-wrap justify-center gap-2">
                {categories.map((cat) => {
                  const Icon = cat.icon
                  const isOpen = openCategory === cat.id
                  return (
                    <button
                      key={cat.id}
                      onClick={() => setOpenCategory(isOpen ? null : cat.id)}
                      className={`flex items-center gap-2 px-4 py-2 rounded-full border text-sm transition-colors ${
                        isOpen
                          ? 'border-palette-orange/40 bg-palette-orange/5 dark:bg-palette-orange/10 text-palette-orange'
                          : 'border-gray-200/80 dark:border-gray-700/60 bg-white/60 dark:bg-[#2a2a2a]/60 hover:bg-gray-100 dark:hover:bg-[#333] text-gray-600 dark:text-gray-300'
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                      {cat.label}
                    </button>
                  )
                })}
              </div>

              {/* Dropdown panel */}
              {openCategory && (() => {
                const cat = categories.find((c) => c.id === openCategory)
                if (!cat) return null
                const Icon = cat.icon
                return (
                  <div className="absolute left-0 right-0 mt-3 mx-auto max-w-xl rounded-2xl border border-gray-200/60 dark:border-gray-700/60 bg-white dark:bg-[#2a2a2a] shadow-lg z-10 overflow-hidden">
                    {/* Header */}
                    <div className="flex items-center justify-between px-5 pt-4 pb-2">
                      <div className="flex items-center gap-2 text-sm font-medium text-gray-700 dark:text-gray-200">
                        <Icon className="h-4 w-4" />
                        {cat.label}
                      </div>
                      <button
                        onClick={() => setOpenCategory(null)}
                        className="p-1 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-400 dark:text-gray-500 transition-colors"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                    {/* Prompt list */}
                    <div className="px-2 pb-2">
                      {cat.prompts.map((prompt, i) => (
                        <button
                          key={i}
                          onClick={() => {
                            setOpenCategory(null)
                            sendMessage(prompt)
                          }}
                          className="w-full text-left px-3 py-3 text-sm text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-[#333] rounded-lg transition-colors border-b border-gray-100 dark:border-gray-700/40 last:border-0"
                        >
                          {prompt}
                        </button>
                      ))}
                    </div>
                  </div>
                )
              })()}
            </div>
          </div>
        )
      ) : (
        /* ─── Conversation view ─── */
        <>
          {/* Top bar: message count + new chat */}
          {!isControlled && (
            <div className={`flex items-center justify-between border-b border-gray-200 dark:border-palette-cream/10 ${compact ? 'px-3 py-1.5' : 'px-4 py-2'}`}>
              <div className="flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                <span className={`${compact ? 'text-[11px]' : 'text-xs'} text-gray-400 dark:text-gray-500`}>
                  {messages.length} {messages.length === 1 ? t('message') : t('messages')}
                </span>
              </div>
              <button
                onClick={clearChat}
                className={`flex items-center gap-1.5 ${compact ? 'px-2 py-1' : 'px-2.5 py-1'} rounded text-gray-400 dark:text-gray-500 hover:text-gray-600 dark:hover:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors`}
              >
                <RefreshCw className={`${compact ? 'h-3 w-3' : 'h-3.5 w-3.5'}`} />
                <span className={`${compact ? 'text-[11px]' : 'text-xs'}`}>{t('newChat')}</span>
              </button>
            </div>
          )}

          {/* Messages */}
          {renderMessages()}

          {/* Bottom input */}
          <div className={`${compact ? 'w-full px-3 py-3' : 'max-w-4xl mx-auto w-full px-4 py-4'}`}>
            {renderInput('conversation')}
          </div>
        </>
      )}
      {/* Media selection dialog */}
      {currentWorkspace?.id && (
        <MediaSelectionDialog
          open={mediaDialogOpen}
          onOpenChange={setMediaDialogOpen}
          onSelectMedia={(files) => {
            setAttachedFiles((prev) => [...prev, ...files])
          }}
          workspaceId={currentWorkspace.id}
          selectedPlatforms={[]}
          socialAccounts={[]}
          existingMediaFiles={attachedFiles}
          acceptTypes="image/jpeg,image/jpg,image/png,image/gif,image/avif,image/apng,video/*"
        />
      )}
    </div>
  )
}
