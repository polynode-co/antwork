'use client'

import React from 'react'
import { useParams, useRouter } from 'next/navigation'
import { useWorkspace } from '@/contexts/workspace-context'
import { useAuth } from '@/components/auth/auth-context'
import { 
  ArrowLeft, 
  Calendar,
  CheckCircle2,
  Clock,
  CheckCheck,
  Loader2,
  XCircle,
  FileText,
  ChevronLeft,
  ChevronRight,
  Sun,
  Moon,
  Users,
  Calendar as CalendarIcon
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { ScheduledPost, Campaign, SocialAccount, BrandDNA } from '@/types/database'
import { DatabaseService } from '@/services/database-service'
import { PostPreviewDialog } from '@/components/posts/post-preview-dialog'
import { Textarea } from '@/components/ui/textarea'
import { renderBoldText, canEditOrDeletePost as canEditOrDeletePostUtil, cn } from '@/lib/utils'
import { getImageUrl } from '@/lib/image-utils'
import { PostHoverPreviewWrapper } from '@/components/posts/post-hover-preview'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { MultiPlatformPreview } from '@/components/posts/multi-platform-preview'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { MediaPreviewDialog } from '@/components/posts/media-preview-dialog'
import { FixedActionButton } from '@/components/ui/fixed-action-button'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import { ConnectedSocialAccount } from '@/components/socials/connected-social-account'
import { XPreview, LinkedInPreview, FacebookPreview, ThreadsPreview, RedditPreview, InstagramPreview, YouTubePreview, PinterestPreview, TikTokPreview } from '@/components/posts/platform-previews'
import { MobilePhoneFrame } from '@/components/posts/platform-previews/mobile-phone-frame'
import { MediaFile } from '@/components/ui/media-upload'
import { StorageService } from '@/services/storage-service'
import { 
  getPlatformSpecs,
  isMediaRequired,
  getRequiredMediaTypes,
  detectMediaTypeFromPath
} from '@/lib/platforms/client'
import Image from 'next/image'
import { Image as ImageIcon, X as XIcon,   Play, Plus, Upload, Send, Check, Eye, CheckCircle } from 'lucide-react'
import { CampaignPostsSidebar } from '@/components/workspace/campaign-posts-sidebar'
import { MediaSelectionDialog } from '@/components/forms/posts/media-selection-dialog'
import { Calendar as CalendarComponent } from '@/components/ui/calendar'
import { BulkActionConfirmationDialog } from '@/components/ui/bulk-action-confirmation-dialog'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  DragEndEvent,
} from '@dnd-kit/core'
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  horizontalListSortingStrategy,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { GripVertical } from 'lucide-react'

// Types for text suggestions
type TextChunkType = 'unchanged' | 'added' | 'removed'
type TextChunk = {
  type: TextChunkType
  text: string
  id: string
  accepted?: boolean
}

// Helper function to add spacing between chunks if needed
// Preserves paragraph breaks (newlines) and adds spaces after punctuation
// Only adds spacing if it's missing - doesn't duplicate existing spacing
function addSpacingBetweenChunks(prevText: string, nextText: string): string {
  if (!prevText || !nextText) return ''
  
  const prevEnd = prevText.trimEnd()
  const nextStart = nextText.trimStart()
  
  // Check if previous already ends with whitespace (including newlines)
  const prevEndsWithWhitespace = /\s$/.test(prevText)
  // Check if next already starts with whitespace (including newlines)
  const nextStartsWithWhitespace = /^\s/.test(nextText)
  
  // If either side already has whitespace, don't add any (to avoid duplication)
  if (prevEndsWithWhitespace || nextStartsWithWhitespace) {
    return ''
  }
  
  // If previous ends with punctuation (.!?) and next doesn't start with space, add space
  const endsWithPunctuation = /[.!?]$/.test(prevEnd)
  if (endsWithPunctuation) {
    return ' '
  }
  
  // If previous ends with a word character and next starts with a word character, add space
  if (/\w$/.test(prevEnd) && /^\w/.test(nextStart)) {
    return ' '
  }
  
  return ''
}

// Diff utility function to compare original and refined text using sentence-based comparison
// Preserves spacing and paragraph breaks
function createTextDiff(original: string, refined: string): TextChunk[] {
  const chunks: TextChunk[] = []
  let chunkId = 0
  
  // Split into sentences while preserving delimiters (spaces, newlines, punctuation)
  // This regex captures: sentence content, punctuation + following whitespace/newlines
  const sentenceRegex = /([.!?][\s\n]*|\n+)/g
  
  // Split and keep delimiters by using capturing groups
  const splitWithDelimiters = (text: string): Array<{ content: string; delimiter: string }> => {
    const parts: Array<{ content: string; delimiter: string }> = []
    let lastIndex = 0
    let match
    
    // Reset regex
    sentenceRegex.lastIndex = 0
    
    while ((match = sentenceRegex.exec(text)) !== null) {
      // Content before the delimiter
      const content = text.substring(lastIndex, match.index)
      // The delimiter (punctuation + whitespace/newlines)
      const delimiter = match[0]
      
      if (content || delimiter) {
        parts.push({ content, delimiter })
      }
      lastIndex = sentenceRegex.lastIndex
    }
    
    // Add remaining text
    if (lastIndex < text.length) {
      parts.push({ content: text.substring(lastIndex), delimiter: '' })
    }
    
    return parts
  }
  
  const originalParts = splitWithDelimiters(original)
  const refinedParts = splitWithDelimiters(refined)
  
  // Create maps for faster lookup (normalize content for comparison)
  const origMap = new Map<string, number[]>()
  originalParts.forEach((part, idx) => {
    const normalized = part.content.trim().toLowerCase()
    if (normalized && !origMap.has(normalized)) {
      origMap.set(normalized, [])
    }
    if (normalized) {
      origMap.get(normalized)!.push(idx)
    }
  })
  
  let origIdx = 0
  let refIdx = 0
  
  while (origIdx < originalParts.length || refIdx < refinedParts.length) {
    if (origIdx >= originalParts.length) {
      // Only refined parts remain
      const remaining = refinedParts.slice(refIdx)
      const remainingText = remaining.map(p => p.content + p.delimiter).join('')
      if (remainingText.trim()) {
        chunks.push({ type: 'added', text: remainingText, id: `chunk-${chunkId++}` })
      }
      break
    }
    
    if (refIdx >= refinedParts.length) {
      // Only original parts remain (should be removed)
      const remaining = originalParts.slice(origIdx)
      const remainingText = remaining.map(p => p.content + p.delimiter).join('')
      if (remainingText.trim()) {
        chunks.push({ type: 'removed', text: remainingText, id: `chunk-${chunkId++}` })
      }
      break
    }
    
    const origPart = originalParts[origIdx]
    const refPart = refinedParts[refIdx]
    const normalizedOrig = origPart.content.trim().toLowerCase()
    const normalizedRef = refPart.content.trim().toLowerCase()
    
    // Build full text with delimiter for each part
    const origText = origPart.content + origPart.delimiter
    const refText = refPart.content + refPart.delimiter
    
    if (normalizedOrig === normalizedRef && normalizedOrig) {
      // Exact match - preserve original text with its spacing
      chunks.push({ type: 'unchanged', text: origText, id: `chunk-${chunkId++}` })
      origIdx++
      refIdx++
    } else {
      // Look for the refined content in remaining original parts
      const origPositions = origMap.get(normalizedRef)
      const foundInOrig = normalizedRef && origPositions && origPositions.some(pos => pos > origIdx)
      
      if (foundInOrig) {
        // Original part was removed - preserve its delimiter/spacing
        chunks.push({ type: 'removed', text: origText, id: `chunk-${chunkId++}` })
        origIdx++
      } else {
        // Check if original content appears later in refined
        const refMap = new Map<string, number[]>()
        refinedParts.forEach((part, idx) => {
          const normalized = part.content.trim().toLowerCase()
          if (normalized && !refMap.has(normalized)) {
            refMap.set(normalized, [])
          }
          if (normalized) {
            refMap.get(normalized)!.push(idx)
          }
        })
        const refPositions = normalizedOrig ? refMap.get(normalizedOrig) : undefined
        const foundInRef = normalizedOrig && refPositions && refPositions.some(pos => pos > refIdx)
        
        if (foundInRef) {
          // New part was added - preserve its delimiter/spacing
          chunks.push({ type: 'added', text: refText, id: `chunk-${chunkId++}` })
          refIdx++
        } else {
          // Part was modified - show as removed + added, preserving delimiters
          chunks.push({ type: 'removed', text: origText, id: `chunk-${chunkId++}` })
          chunks.push({ type: 'added', text: refText, id: `chunk-${chunkId++}` })
          origIdx++
          refIdx++
        }
      }
    }
  }
  
  // Merge adjacent chunks of the same type, preserving spacing
  // Since chunks already include their delimiters, we just concatenate them
  const merged: TextChunk[] = []
  for (let i = 0; i < chunks.length; i++) {
    const current = chunks[i]
    const last = merged[merged.length - 1]
    
    if (last && last.type === current.type && current.type !== 'unchanged') {
      // Merge with previous chunk of same type
      // Chunks already include delimiters, so just concatenate
      // Only add spacing if there's a gap (no whitespace on either side)
      let spacing = ''
      if (!/\s$/.test(last.text) && !/^\s/.test(current.text)) {
        spacing = addSpacingBetweenChunks(last.text, current.text)
      }
      last.text = last.text + spacing + current.text
    } else {
      merged.push({ ...current })
    }
  }
  
  return merged
}

// Small monthly calendar showing expected publish dates
function ScheduleOverviewCalendar({ posts, campaigns, campaignId, className = '', onOpenPost }: { posts: ScheduledPost[]; campaigns: Campaign[]; campaignId: string; className?: string; onOpenPost: (post: ScheduledPost) => void }) {
  const firstDate = posts[0]?.scheduledFor ?? new Date()
  const [monthDate, setMonthDate] = React.useState(new Date(firstDate.getFullYear(), firstDate.getMonth(), 1))

  const goPrev = () => setMonthDate(new Date(monthDate.getFullYear(), monthDate.getMonth() - 1, 1))
  const goNext = () => setMonthDate(new Date(monthDate.getFullYear(), monthDate.getMonth() + 1, 1))

  // Color palette for campaigns (gold for current campaign, then other colors)
  const campaignColors = React.useMemo(() => {
    const colors = ['bg-palette-gold', 'bg-blue-400', 'bg-green-400', 'bg-purple-400', 'bg-pink-400', 'bg-orange-400', 'bg-indigo-400', 'bg-teal-400']
    const map = new Map<string, string>()
    
    // Always assign gold to current campaign
    map.set(campaignId, colors[0])
    
    // Assign other colors to remaining campaigns
    const otherCampaigns = campaigns.filter(c => c.id !== campaignId)
    otherCampaigns.forEach((campaign, index) => {
      map.set(campaign.id, colors[(index + 1) % colors.length])
    })
    
    return map
  }, [campaigns, campaignId])

  const daysInMonth = new Date(monthDate.getFullYear(), monthDate.getMonth() + 1, 0).getDate()
  const firstWeekday = new Date(monthDate.getFullYear(), monthDate.getMonth(), 1).getDay()

  const postsByDay = React.useMemo(() => {
    const map = new Map<string, ScheduledPost[]>()
    posts.forEach(p => {
      const d = new Date(p.scheduledFor)
      const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`
      const prev = map.get(key) || []
      prev.push(p)
      map.set(key, prev)
    })
    return map
  }, [posts])

  const isSameDay = (a: Date, y: number, m: number, d: number) => a.getFullYear() === y && a.getMonth() === m && a.getDate() === d
  const today = new Date()

  const monthLabel = monthDate.toLocaleString('en-US', { month: 'long', year: 'numeric' })
  const weeks: Array<Array<{ day?: number }>> = []
  let currentWeek: Array<{ day?: number }> = []
  for (let i = 0; i < firstWeekday; i++) currentWeek.push({})
  for (let d = 1; d <= daysInMonth; d++) {
    currentWeek.push({ day: d })
    if (currentWeek.length === 7) { weeks.push(currentWeek); currentWeek = [] }
  }
  if (currentWeek.length) { while (currentWeek.length < 7) currentWeek.push({}); weeks.push(currentWeek) }

  // Get campaigns that have posts in the date range
  const campaignsWithPosts = React.useMemo(() => {
    const campaignIds = new Set(posts.map(p => p.campaignId).filter(Boolean))
    const result = campaigns.filter(c => campaignIds.has(c.id))
    // Add current campaign if it has posts or if we're viewing it
    if (!result.find(c => c.id === campaignId) && campaigns.find(c => c.id === campaignId)) {
      result.unshift(campaigns.find(c => c.id === campaignId)!)
    }
    // Check if there are posts without campaign
    const hasNoCampaignPosts = posts.some(p => !p.campaignId)
    
    return { campaigns: result, hasNoCampaignPosts }
  }, [posts, campaigns, campaignId])

  return (
    <Card className={`border-none bg-white shadow-none ${className}`}>
      <CardHeader className="py-3 bg-white">
        <CardTitle className="text-base text-palette-navy flex items-center justify-between">
          <button aria-label="Previous month" onClick={goPrev} className="p-1 rounded hover:bg-gray-100 border border-gray-200">
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span>{monthLabel}</span>
          <button aria-label="Next month" onClick={goNext} className="p-1 rounded hover:bg-gray-100 border border-gray-200">
            <ChevronRight className="h-4 w-4" />
          </button>
        </CardTitle>
      </CardHeader>
      <CardContent className="pt-0 pb-4 bg-white">
        <div className="w-full overflow-hidden bg-white">
          <div className="grid grid-cols-7 text-xs text-gray-600 mb-2 bg-white">
            {['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map(d => (
              <div key={d} className="text-center py-1 font-medium min-w-0">{d}</div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-0 border-t border-gray-300 w-full bg-white">
            {weeks.map((week, wi) => (
              <React.Fragment key={wi}>
                {week.map((cell, ci) => {
                  const y = monthDate.getFullYear(); const m = monthDate.getMonth();
                  const key = cell.day ? `${y}-${m}-${cell.day}` : `${y}-${m}-x-${wi}-${ci}`
                  const dayPosts = cell.day ? (postsByDay.get(key) || []) : []
                  const isToday = cell.day ? isSameDay(today, y, m, cell.day) : false
                  const rightBorder = ci === 6 ? '' : 'border-r'
                  return (
                    <div
                      key={key}
                      className={`h-16 border-b ${rightBorder} border-gray-300 bg-white flex flex-col p-2 min-w-0 ${isToday ? 'ring-1 ring-palette-gold' : ''}`}
                    >
                      <div className="text-xs text-gray-700 font-medium leading-none mb-1.5">{cell.day || ''}</div>
                      {dayPosts.length > 0 ? (
                        <div className="flex items-center justify-start gap-1 flex-wrap mt-auto pt-0.5">
                          {dayPosts.slice(0, 8).map(p => {
                            const postColor = p.campaignId ? (campaignColors.get(p.campaignId) || 'bg-gray-400') : 'bg-gray-400'
                            const postCampaign = campaigns.find(c => c.id === p.campaignId)
                            return (
                              <PostHoverPreviewWrapper
                                key={p.id}
                                post={p}
                                campaignName={postCampaign?.name}
                              >
                                <button
                                  onClick={() => onOpenPost(p)}
                                  title={p.content?.text?.slice(0, 60) || 'Post'}
                                  className={`h-2.5 w-2.5 rounded-full shadow ${postColor} hover:ring-2 hover:ring-palette-gold transition flex-shrink-0`}
                                />
                              </PostHoverPreviewWrapper>
                            )
                          })}
                          {dayPosts.length > 8 && (
                            <span className="text-[10px] text-gray-600 ml-1 flex-shrink-0">+{dayPosts.length - 8}</span>
                          )}
                        </div>
                      ) : null}
                    </div>
                  )
                })}
              </React.Fragment>
            ))}
          </div>
        </div>
        
        {/* Legend */}
        {campaignsWithPosts.campaigns.length > 0 || campaignsWithPosts.hasNoCampaignPosts ? (
          <div className="flex items-center gap-4 flex-wrap mt-4 pt-4 border-t border-gray-200">
            {campaignsWithPosts.campaigns.map(campaign => (
              <div key={campaign.id} className="flex items-center gap-1.5">
                <div className={`h-2.5 w-2.5 rounded-full shadow ${campaignColors.get(campaign.id) || 'bg-gray-400'}`} />
                <span className="text-xs text-gray-700 font-medium">{campaign.name}</span>
              </div>
            ))}
            {campaignsWithPosts.hasNoCampaignPosts && (
              <div className="flex items-center gap-1.5">
                <div className="h-2.5 w-2.5 rounded-full shadow bg-gray-400" />
                <span className="text-xs text-gray-700 font-medium">No Campaign</span>
              </div>
            )}
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}

// Sortable Media Item Component
function SortableMediaItem({ 
  url, 
  index, 
  isEditing = false,
  onRemove,
  onClick,
  isImageRefinementMode = false,
  isSelectedForRefinement = false,
  onSelectForRefinement
}: { 
  url: string
  index: number
  isEditing?: boolean
  onRemove?: () => void
  onClick?: () => void
  isImageRefinementMode?: boolean
  isSelectedForRefinement?: boolean
  onSelectForRefinement?: () => void
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: url })

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  }

  const pathMatch = url.match(/\/o\/(.+?)(\?|$)/) || url.match(/storage\.googleapis\.com\/(.+?)(\?|$)/)
  const path = pathMatch ? decodeURIComponent(pathMatch[1]) : url
  const isImage = /\.(jpg|jpeg|png|gif|webp|bmp|svg)$/i.test(path) || 
                 /\.(jpg|jpeg|png|gif|webp|bmp|svg)$/i.test(url) || 
                 url.includes('image') ||
                 url.includes('generated-image')
  const isVideo = /\.(mp4|mov|avi|wmv|flv|webm|mkv|m4v|3gp)$/i.test(path) || 
                 /\.(mp4|mov|avi|wmv|flv|webm|mkv|m4v|3gp)$/i.test(url) || 
                 url.includes('video')
  
  const imageUrl = isImage ? (getImageUrl(url) || url) : url

  console.log('SortableMediaItem render:', {
    url: url.substring(0, 50),
    isImage,
    isImageRefinementMode,
    isSelectedForRefinement,
    hasOnSelectForRefinement: !!onSelectForRefinement
  })

  return (
    <div ref={setNodeRef} style={style} className="relative group overflow-visible">
      <div 
        className={cn(
          "w-24 h-24 rounded-lg border bg-gray-50 overflow-visible flex items-center justify-center relative transition-all duration-200",
          isImageRefinementMode && isImage && isSelectedForRefinement
            ? "border-2 border-palette-gold shadow-md ring-2 ring-palette-gold/20 bg-palette-gold/5"
            : isImageRefinementMode && isImage
            ? "border-2 border-gray-300 hover:border-gray-400 hover:bg-gray-100"
            : "border border-gray-300",
          isImage && (onClick || (isImageRefinementMode && onSelectForRefinement)) ? "cursor-pointer" : ""
        )}
        onClick={(e) => {
          if (isImageRefinementMode && isImage && onSelectForRefinement) {
            e.preventDefault()
            e.stopPropagation()
            console.log('Image refinement button clicked', { url, isImageRefinementMode, isImage, onSelectForRefinement: !!onSelectForRefinement })
            onSelectForRefinement()
          } else if (isImage && onClick && !(e.target as HTMLElement).closest('[data-drag-handle]')) {
            e.preventDefault()
            e.stopPropagation()
            onClick()
          }
        }}
      >
        {/* Drag handle - always visible when isEditing is true, even if post has review decision */}
        {isEditing && !isImageRefinementMode && (
          <div
            {...attributes}
            {...listeners}
            data-drag-handle
            className="absolute top-0 left-0 z-20 w-6 h-6 bg-gray-800/70 hover:bg-gray-800 flex items-center justify-center cursor-grab active:cursor-grabbing rounded-br-lg pointer-events-auto"
            title="Drag to reorder"
            style={{ touchAction: 'none' }}
            onClick={(e) => {
              e.stopPropagation()
            }}
          >
            <GripVertical className="h-3 w-3 text-white" />
          </div>
        )}
        
        {isImage ? (
          <>
            <Image
              src={imageUrl}
              alt={`Media ${index + 1}`}
              width={96}
              height={96}
              className="object-cover w-full h-full pointer-events-none rounded-lg"
              unoptimized
              onError={(e) => {
                const target = e.target as HTMLImageElement
                target.style.display = 'none'
                const parent = target.parentElement
                if (parent) {
                  parent.innerHTML = `
                    <div class="flex flex-col items-center justify-center p-2">
                      <svg class="h-8 w-8 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                      </svg>
                      <span class="text-xs text-gray-500 mt-1">Image</span>
                    </div>
                  `
                }
              }}
            />
            {isImageRefinementMode && isSelectedForRefinement && (
              <div className="absolute inset-0 bg-palette-gold/20 flex items-center justify-center pointer-events-none z-20 rounded-lg">
                <div className="bg-palette-gold rounded-full p-1.5">
                  <Check className="w-4 h-4 text-white" />
                </div>
              </div>
            )}
          </>
        ) : isVideo ? (
          <div className="relative w-full h-full" onClick={onClick}>
            <video
              src={url}
              className="w-full h-full object-cover rounded-lg"
              preload="metadata"
              muted
              playsInline
            />
            <div className="absolute inset-0 flex items-center justify-center bg-black/20 rounded-lg">
              <div className="bg-black/50 rounded-full p-2">
                <Play className="w-6 h-6 text-white fill-white" />
              </div>
            </div>
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center p-2">
            <FileText className="h-8 w-8 text-gray-400" />
            <span className="text-xs text-gray-500 mt-1">File</span>
          </div>
        )}
      </div>
      {isEditing && onRemove && (
        <button
          onClick={(e) => {
            e.stopPropagation()
            onRemove()
          }}
          className="absolute -top-2 -right-2 w-5 h-5 bg-red-500 text-white rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity text-xs z-10"
          title="Remove media"
        >
          <XIcon className="h-3 w-3" />
        </button>
      )}
    </div>
  )
}

export default function CampaignReviewPage() {
  const params = useParams()
  const router = useRouter()
  const workspaceId = params.workspaceId as string
  const campaignId = params.campaignId as string
  
  const { campaigns, scheduledPosts, refreshPosts, refreshData, currentWorkspace, campaignsLoading } = useWorkspace()
  const { user } = useAuth()
  const { socialAccounts } = useSocialAccounts()
  
  const [selectedPosts, setSelectedPosts] = React.useState<Set<string>>(new Set())
  // Track review decisions: 'approve', 'draft', or 'discard'
  const [reviewDecisions, setReviewDecisions] = React.useState<Map<string, 'approve' | 'draft' | 'discard'>>(new Map())
  const [isFinishingReview, setIsFinishingReview] = React.useState(false)
  
  // Storage key for persisting review decisions
  const storageKey = `review-decisions-${campaignId}`
  const [editingPost, setEditingPost] = React.useState<ScheduledPost | null>(null)
  const [editContent, setEditContent] = React.useState('')
  const [editDate, setEditDate] = React.useState('')
  const [editTime, setEditTime] = React.useState('')
  const [isAutoSaving, setIsAutoSaving] = React.useState(false)
  const [, setIsSaved] = React.useState(false)
  const autosaveTimeoutRef = React.useRef<NodeJS.Timeout | null>(null)
  const lastSavedStateRef = React.useRef<string>('')
  const [, setIsAutoSavingDecisions] = React.useState(false)
  const [, setIsDecisionsSaved] = React.useState(false)
  const decisionsAutosaveTimeoutRef = React.useRef<NodeJS.Timeout | null>(null)
  const lastSavedDecisionsRef = React.useRef<string>('')
  const isUploadingMediaRef = React.useRef(false)
  const isSavingMediaRef = React.useRef(false)
  const [keptMediaUrls, setKeptMediaUrls] = React.useState<string[]>([])
  const [newMediaFiles, setNewMediaFiles] = React.useState<MediaFile[]>([])
  const [editPlatforms, setEditPlatforms] = React.useState<string[]>([])
  const [bulkActionDialog, setBulkActionDialog] = React.useState<{ open: boolean; action: 'approve' | 'discard'; count: number }>({ open: false, action: 'approve', count: 0 })
  const [showAvailablePlatforms, setShowAvailablePlatforms] = React.useState(false)
  const [selectedAvailablePlatforms, setSelectedAvailablePlatforms] = React.useState<string[]>([])
  // Track selected platform for viewing platform-specific text (key: postId, value: platform name)
  const [selectedPlatformForView, setSelectedPlatformForView] = React.useState<Map<string, string>>(new Map())
  const [selectedPostForPreview, setSelectedPostForPreview] = React.useState<ScheduledPost | null>(null)
  const [previewPost, setPreviewPost] = React.useState<ScheduledPost | null>(null)
  const [selectedMediaUrls, setSelectedMediaUrls] = React.useState<string[] | null>(null)
  const [selectedMediaIndex, setSelectedMediaIndex] = React.useState<number>(0)
  const [mediaSelectionDialogOpen, setMediaSelectionDialogOpen] = React.useState(false)
  const [plan, setPlan] = React.useState<{
    posts?: Array<{
      scheduledFor: string;
      suggestedTime?: string;
      postStructure?: string | string[];
      theme?: string | string[];
      primaryPurpose?: string | string[];
      toneOfVoice?: string | string[];
      length?: string;
      format?: string | string[];
      targetAudience?: string | string[];
      includeHashtags?: boolean;
    }>;
  } | null>(null)
  
  // Preview mode state
  const previewMode = false // true = Preview All, false = Review All
  const [previewTheme, setPreviewTheme] = React.useState<'light' | 'dark'>('light')
  const [previewVisible, setPreviewVisible] = React.useState(true) // true = preview visible, false = preview hidden
  const [selectedPostId, setSelectedPostId] = React.useState<string | null>(null) // null = calendar, string = post ID
  const [aiPrompts, setAiPrompts] = React.useState<Map<string, string>>(new Map()) // Post ID -> AI prompt
  const [isGeneratingAI, setIsGeneratingAI] = React.useState<Map<string, boolean>>(new Map()) // Post ID -> is generating
  const [refinementModes, setRefinementModes] = React.useState<Map<string, 'text' | 'image'>>(new Map()) // Post ID -> refinement mode
  const [selectedImageForRefinement, setSelectedImageForRefinement] = React.useState<Map<string, { original: string, refined?: string }>>(new Map()) // Post ID -> { original image URL, optional refined image URL }
  const [textSuggestions, setTextSuggestions] = React.useState<Map<string, { original: string, refined: string, chunks: TextChunk[], platformKey?: string }>>(new Map()) // Post ID -> text suggestions with diff chunks
  const [currentView, setCurrentView] = React.useState<'summary' | 'calendar' | 'post'>('calendar')
  
  // Convert Map to serializable format to force React to track changes
  const textSuggestionsSerialized = React.useMemo(() => {
    return JSON.stringify(Array.from(textSuggestions.entries()).map(([id, data]) => ({
      id,
      chunks: data.chunks.map(c => ({ id: c.id, type: c.type, accepted: c.accepted }))
    })))
  }, [textSuggestions])

  
  // Drag and drop sensors
  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 8,
      },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  )

  // Handle drag end for media reordering
  const handleMediaDragEnd = React.useCallback((event: DragEndEvent, mediaUrls: string[], setMediaUrls: (urls: string[]) => void) => {
    const { active, over } = event

    if (over && active.id !== over.id) {
      const oldIndex = mediaUrls.indexOf(active.id as string)
      const newIndex = mediaUrls.indexOf(over.id as string)

      if (oldIndex !== -1 && newIndex !== -1) {
        const newOrder = arrayMove(mediaUrls, oldIndex, newIndex)
        setMediaUrls(newOrder)
      }
    }
  }, [])
  
  const campaign = campaigns.find(c => c.id === campaignId)
  
  // Track if plan fetch is in progress to prevent duplicate calls (React StrictMode)
  const planFetchControllerRef = React.useRef<AbortController | null>(null)
  const fetchingCampaignIdRef = React.useRef<string | null>(null)
  
  // Fetch plan to get post specifications
  React.useEffect(() => {
    if (!campaignId) return
    
    // Wait for campaigns to load before making decision
    if (campaignsLoading) return
    
    // Prevent duplicate calls for the same campaignId (handles React StrictMode double-invoke)
    // Check this early, before any early returns, to prevent StrictMode from causing duplicate calls
    if (fetchingCampaignIdRef.current === campaignId) {
      return
    }
    
    // Skip fetching plan if review is already completed or plan is approved
    // The plan API returns 403 when planApprovedAt is set, and we have fallback
    // data stored directly on posts, so this fetch is unnecessary in those cases
    if (campaign?.reviewCompletedAt || (campaign && campaign.status !== 'in_review')) {
      // Mark as "handled" to prevent StrictMode from retrying
      fetchingCampaignIdRef.current = campaignId
      return
    }
    
    // If campaign doesn't exist yet (still loading or not found), don't fetch
    // But mark as handled to prevent StrictMode from retrying
    if (!campaign) {
      fetchingCampaignIdRef.current = campaignId
      return
    }
    
    // Cancel any pending request for a different campaignId
    if (planFetchControllerRef.current) {
      planFetchControllerRef.current.abort()
    }
    
    // Mark this campaignId as being fetched
    fetchingCampaignIdRef.current = campaignId
    
    const fetchPlan = async () => {
      // Create new AbortController for this request
      const abortController = new AbortController()
      planFetchControllerRef.current = abortController
      
      try {
        const response = await fetch(`/api/campaigns/${campaignId}/plan`, {
          signal: abortController.signal
        })
        
        // Check if request was aborted
        if (abortController.signal.aborted) return
        
        if (response.ok) {
          const data = await response.json()
          if (data.plan && data.plan.posts) {
            setPlan(data.plan)
          }
        }
        // Silently handle errors - plan might not exist yet or might be approved
      } catch (error) {
        // Ignore abort errors
        if (error instanceof Error && error.name === 'AbortError') {
          return
        }
        console.error('Error fetching plan:', error)
      } finally {
        // Clear controller ref only if this was the current request
        if (planFetchControllerRef.current === abortController) {
          planFetchControllerRef.current = null
        }
        // Don't clear fetchingCampaignIdRef here - keep it set to prevent duplicate calls
        // It will be cleared when campaignId changes (in cleanup)
      }
    }
    
    fetchPlan()
    
    // Cleanup: abort request if component unmounts or campaignId changes
    return () => {
      // Only abort and clear refs if campaignId is actually changing (not just StrictMode cleanup)
      if (fetchingCampaignIdRef.current !== campaignId) {
        if (planFetchControllerRef.current) {
          planFetchControllerRef.current.abort()
          planFetchControllerRef.current = null
        }
        fetchingCampaignIdRef.current = null
      }
    }
  }, [campaignId, campaign, campaignsLoading])
  
  // Helper function to get account for a platform or account ID
  const getAccountForPlatform = (platformOrId: string) => {
    // First check if it's an account ID
    const accountById = socialAccounts.find(account => account.id === platformOrId && account.isActive)
    if (accountById) {
      return accountById
    }
    // Otherwise, treat it as a platform name
    return socialAccounts.find(account => account.platform === platformOrId && account.isActive)
  }

  // Helper function to render a single mobile preview with platform switching
  const renderSingleMobilePreview = (post: ScheduledPost) => {
    // Get the currently selected account/platform from selectedPlatformForView (used by "View text for:" selector)
    const selectedValue = selectedPlatformForView.get(post.id)
    
    let account: SocialAccount | null = null
    
    if (selectedValue) {
      // Check if it's an account ID or platform name
      const accountById = socialAccounts.find(acc => acc.id === selectedValue && acc.isActive)
      if (accountById) {
        account = accountById
      } else {
        // It might be a platform name, find first active account for that platform
        const platformAccounts = socialAccounts.filter(acc => 
          acc.platform.toLowerCase() === selectedValue.toLowerCase() && acc.isActive
        )
        // Also check if any account in post.platforms matches this platform
        const postAccount = post.platforms
          .map(platformOrId => socialAccounts.find(acc => 
            (acc.id === platformOrId || acc.platform === platformOrId) && 
            acc.isActive &&
            acc.platform.toLowerCase() === selectedValue.toLowerCase()
          ))
          .find(acc => acc !== undefined)
        account = postAccount || platformAccounts[0] || null
      }
    }
    
    // If no selection, default to first account in post.platforms
    if (!account) {
      const firstAccountId = post.platforms.find(platformOrId => {
        return socialAccounts.some(acc => acc.id === platformOrId && acc.isActive)
      })
      account = getAccountForPlatform(firstAccountId || post.platforms[0]) || null
    }
    
    if (!account) {
      return (
        <div className="text-sm text-gray-500 p-4 bg-gray-50 rounded-lg border border-gray-200">
          No active account found
        </div>
      )
    }

    // Create media types mapping for preview
    const mediaTypesMap = new Map<string, 'image' | 'video' | 'pdf' | 'other'>()
    if (post.content?.mediaUrls) {
      post.content.mediaUrls.forEach(url => {
        // Determine media type from URL/file extension
        const pathMatch = url.match(/\/o\/(.+?)(\?|$)/)
        const path = pathMatch ? decodeURIComponent(pathMatch[1]) : url
        
        let mediaType: 'image' | 'video' | 'pdf' | 'other' = 'other'
        
        if (/\.(jpg|jpeg|png|gif|webp|bmp|svg)$/i.test(path)) {
          mediaType = 'image'
        } else if (/\.(mp4|mov|avi|wmv|flv|webm|mkv|m4v|3gp)$/i.test(path)) {
          mediaType = 'video'
        } else if (/\.pdf$/i.test(path)) {
          mediaType = 'pdf'
        } else {
          const urlLower = url.toLowerCase()
          if (/\.(jpg|jpeg|png|gif|webp|bmp|svg)$/i.test(urlLower)) {
            mediaType = 'image'
          } else if (/\.(mp4|mov|avi|wmv|flv|webm|mkv|m4v|3gp)$/i.test(urlLower)) {
            mediaType = 'video'
          } else if (/\.pdf$/i.test(urlLower)) {
            mediaType = 'pdf'
          }
        }
        
        mediaTypesMap.set(url, mediaType)
      })
    }

    const handleToggleTheme = () => {
      setPreviewTheme(prev => prev === 'light' ? 'dark' : 'light')
    }

    // Instagram preview includes its own MobilePhoneFrame, so render it separately
    if (account.platform === 'instagram') {
      return (
        <InstagramPreview
          post={post}
          account={account}
          mediaTypes={mediaTypesMap}
          theme={previewTheme}
          selectedAccounts={[]}
          onPlatformChange={() => {}}
          toggleTheme={handleToggleTheme}
        />
      )
    }

    const renderContent = () => {
      const platform = account.platform
      switch (platform) {
        case 'x':
          return <XPreview post={post} account={account} mediaTypes={mediaTypesMap} theme={previewTheme} />
        case 'linkedin':
          return <LinkedInPreview post={post} account={account} mediaTypes={mediaTypesMap} theme={previewTheme} />
        case 'facebook':
          return <FacebookPreview post={post} account={account} mediaTypes={mediaTypesMap} theme={previewTheme} />
        case 'threads':
          return <ThreadsPreview post={post} account={account} mediaTypes={mediaTypesMap} theme={previewTheme} />
        case 'reddit':
          return <RedditPreview post={post} account={account} mediaTypes={mediaTypesMap} theme={previewTheme} />
        case 'youtube':
          return <YouTubePreview post={post} account={account} mediaTypes={mediaTypesMap} theme={previewTheme} />
        case 'pinterest':
          return <PinterestPreview post={post} account={account} mediaTypes={mediaTypesMap} theme={previewTheme} />
        case 'tiktok':
          return <TikTokPreview post={post} account={account} mediaTypes={mediaTypesMap} theme={previewTheme} />
        default:
          // All supported platforms should have dedicated previews
          console.warn(`No preview component found for platform: ${platform}`)
          return <div className="p-4 text-center text-gray-500">Preview not available for this platform</div>
      }
    }

    return (
      <MobilePhoneFrame
        currentAccount={account}
        selectedAccounts={[]}
        hideSidebar={true}
        hideThemeToggle={true}
        theme={previewTheme}
        toggleTheme={handleToggleTheme}
        onPlatformChange={() => {}}
      >
        {renderContent()}
      </MobilePhoneFrame>
    )
  }


  // Helper function to match a post to a plan entry
  // Helper function to get the text to display for a post (platform-specific if available)
  const getPostText = React.useCallback((post: ScheduledPost): string => {
    const selectedValue = selectedPlatformForView.get(post.id)
    
    // If an account/platform is selected
    if (selectedValue) {
      // Check if it's an account ID or platform key
      const account = socialAccounts.find(acc => acc.id === selectedValue)
      const platformKey = account ? account.platform.toLowerCase() : selectedValue.toLowerCase()
      
      // If post has platform-specific texts, try to get the text for this platform
      if (post.platformTexts && Object.keys(post.platformTexts).length > 0) {
        if (post.platformTexts[platformKey]) {
          return post.platformTexts[platformKey]
        }
        // If selected account doesn't have platform-specific text, return base post text
        return post.content.text
      }
      // If no platform-specific texts exist, return base post text
      return post.content.text
    }
    
    // If post has platform-specific texts but no selection, return first platform's text
    if (post.platformTexts && Object.keys(post.platformTexts).length > 0) {
      const firstPlatform = Object.keys(post.platformTexts)[0]
      return post.platformTexts[firstPlatform] || post.content.text
    }
    
    // Fallback to default text
    return post.content.text
  }, [selectedPlatformForView, socialAccounts])

  const getPostPlanDetails = (post: ScheduledPost) => {
    // First, try to get plan details from the fetched plan
    if (plan && plan.posts && plan.posts.length > 0) {
      // Match by scheduled date/time (within 2 hours tolerance)
      const postDate = new Date(post.scheduledFor)
      const postTime = postDate.getHours() * 60 + postDate.getMinutes()
      
      const matchedPlanPost = plan.posts.find((planPost: {
        scheduledFor: string;
        suggestedTime?: string;
        postStructure?: string | string[];
        theme?: string | string[];
        primaryPurpose?: string | string[];
        toneOfVoice?: string | string[];
        length?: string;
        format?: string | string[];
        targetAudience?: string | string[];
        includeHashtags?: boolean;
      }) => {
        const planDate = new Date(planPost.scheduledFor)
        if (planPost.suggestedTime) {
          const [hours, minutes] = planPost.suggestedTime.split(':')
          planDate.setHours(parseInt(hours || '9'), parseInt(minutes || '0'), 0, 0)
        }
        const planTime = planDate.getHours() * 60 + planDate.getMinutes()
        
        // Match if same date and time is within 2 hours (more flexible matching)
        const sameDate = planDate.toDateString() === postDate.toDateString()
        const timeDiff = Math.abs(planTime - postTime)
        return sameDate && timeDiff <= 120 // 2 hours tolerance
      })
      
      if (matchedPlanPost) {
        return matchedPlanPost
      }
    }
    
    // Fallback: Check if post has plan data stored directly (from when it was generated)
    // This handles cases where plan might not be available but post has the metadata
    if (post.primaryPurpose || post.postStructure || post.theme || post.toneOfVoice) {
      return {
        primaryPurpose: post.primaryPurpose ? (typeof post.primaryPurpose === 'string' ? [post.primaryPurpose] : [post.primaryPurpose]) : undefined,
        postStructure: post.postStructure ? (typeof post.postStructure === 'string' ? [post.postStructure] : [post.postStructure]) : undefined,
        theme: post.theme ? (typeof post.theme === 'string' ? [post.theme] : [post.theme]) : undefined,
        toneOfVoice: post.toneOfVoice ? (typeof post.toneOfVoice === 'string' ? [post.toneOfVoice] : [post.toneOfVoice]) : undefined,
      }
    }
    
    return null
  }
  
  // Check if review has already been completed - redirect if so (without toast)
  React.useEffect(() => {
    if (campaign && campaign.reviewCompletedAt) {
      router.push(`/workspace/${workspaceId}/campaigns/${campaignId}`)
    }
  }, [campaign, campaignId, workspaceId, router])
  
  // Show both draft and scheduled posts (drafts are pending, scheduled are approved)
  const reviewPosts = React.useMemo(() => {
    return scheduledPosts
      .filter(post => post.campaignId === campaignId && (post.status === 'draft' || post.status === 'scheduled'))
      .sort((a, b) => a.scheduledFor.getTime() - b.scheduledFor.getTime())
  }, [scheduledPosts, campaignId])
  
  const draftPosts = React.useMemo(() => {
    return reviewPosts.filter(post => post.status === 'draft')
  }, [reviewPosts])

  // Memoize post IDs to use as stable dependency
  const reviewPostIds = React.useMemo(() => {
    return reviewPosts.map(post => post.id).join(',')
  }, [reviewPosts])

  // Track last processed post IDs to prevent re-initialization
  const lastProcessedPostIdsRef = React.useRef<string>('')

  // Initialize platform selection for posts with platform-specific text
  // Also persist to localStorage and restore on load
  const platformSelectionStorageKey = `platform-selection-${campaignId}`
  
  React.useEffect(() => {
    if (reviewPosts.length === 0) return
    
    // Skip if we've already processed these exact posts
    if (lastProcessedPostIdsRef.current === reviewPostIds) return
    
    // Mark these posts as processed
    lastProcessedPostIdsRef.current = reviewPostIds
    
    // Try to restore from localStorage first
    try {
      const stored = localStorage.getItem(platformSelectionStorageKey)
      if (stored) {
        const storedMap = new Map<string, string>(JSON.parse(stored))
        // Validate stored selections against current posts
        const validStoredMap = new Map<string, string>()
        storedMap.forEach((platform, postId) => {
          const post = reviewPosts.find(p => p.id === postId)
          if (post && post.platformTexts && post.platformTexts[platform]) {
            validStoredMap.set(postId, platform)
          }
        })
        
        if (validStoredMap.size > 0) {
          setSelectedPlatformForView(validStoredMap)
          return // Don't override with defaults if we have valid stored data
        }
      }
    } catch (error) {
      console.warn('Failed to restore platform selection from localStorage:', error)
    }
    
    // Set defaults for posts with platform-specific text
    setSelectedPlatformForView(prev => {
      const newMap = new Map(prev)
      let updated = false
      
      reviewPosts.forEach(post => {
        if (post.platformTexts && Object.keys(post.platformTexts).length > 0) {
          // Only set if not already set
          if (!newMap.has(post.id)) {
            const firstPlatform = Object.keys(post.platformTexts)[0]
            newMap.set(post.id, firstPlatform)
            updated = true
          }
        }
      })
      
      return updated ? newMap : prev
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reviewPostIds, platformSelectionStorageKey]) // reviewPosts accessed via closure, ref prevents re-runs
  
  // Persist platform selection changes to localStorage
  React.useEffect(() => {
    if (selectedPlatformForView.size === 0) return
    
    try {
      const serialized = JSON.stringify(Array.from(selectedPlatformForView.entries()))
      localStorage.setItem(platformSelectionStorageKey, serialized)
    } catch (error) {
      console.warn('Failed to persist platform selection to localStorage:', error)
    }
  }, [selectedPlatformForView, platformSelectionStorageKey])

  // Helper function to process base64 image into MediaFile
  const processBase64Image = React.useCallback((base64Data: string, mimeType: string): MediaFile => {
    // Clean base64 string (remove data URL prefix if present and trim whitespace)
    let cleanedBase64 = base64Data.trim()
    if (cleanedBase64.includes(',')) {
      cleanedBase64 = cleanedBase64.split(',')[1].trim()
    }
    
    // Validate base64 string
    if (!cleanedBase64 || cleanedBase64.length === 0) {
      throw new Error('Empty base64 data')
    }
    
    // Convert base64 to blob
    const byteCharacters = atob(cleanedBase64)
    const byteNumbers = new Array(byteCharacters.length)
    for (let i = 0; i < byteCharacters.length; i++) {
      byteNumbers[i] = byteCharacters.charCodeAt(i)
    }
    const byteArray = new Uint8Array(byteNumbers)
    const blob = new Blob([byteArray], { type: mimeType || 'image/png' })
    
    // Validate blob
    if (blob.size === 0) {
      throw new Error('Generated blob is empty')
    }
    
    // Create a File object
    const fileName = `ai-generated-${Date.now()}.png`
    const file = new File([blob], fileName, { type: mimeType || 'image/png' })
    
    // Create preview URL
    const preview = URL.createObjectURL(blob)
    
    return {
      file,
      preview,
      type: 'image',
    }
  }, [])

  // Helper function to convert image URL to base64 (matches composer implementation)
  const imageUrlToBase64 = React.useCallback(async (imageUrl: string): Promise<string> => {
    try {
      // Helper function to convert blob to base64
      const blobToBase64 = (blob: Blob): Promise<string> => {
        return new Promise((resolve, reject) => {
          const reader = new FileReader()
          reader.onloadend = () => {
            if (!reader.result || typeof reader.result !== 'string') {
              reject(new Error('FileReader returned invalid result'))
              return
            }
            const base64String = reader.result
            // Remove data URL prefix
            const base64 = base64String.includes(',') ? base64String.split(',')[1] : base64String
            if (!base64 || base64.length === 0) {
              reject(new Error('Empty base64 string after processing'))
              return
            }
            resolve(base64)
          }
          reader.onerror = (error) => {
            reject(new Error(`FileReader error: ${error}`))
          }
          reader.readAsDataURL(blob)
        })
      }

      // If it's a blob URL, fetch it directly
      if (imageUrl.startsWith('blob:')) {
        const response = await fetch(imageUrl)
        if (!response.ok) {
          throw new Error(`Failed to fetch blob URL: ${response.statusText}`)
        }
        const blob = await response.blob()
        return await blobToBase64(blob)
      }

      // If it's a Firebase Storage URL, use proxy endpoint
      if (imageUrl.includes('firebasestorage.googleapis.com')) {
        const proxyUrl = `/api/image/proxy?url=${encodeURIComponent(imageUrl)}`
        const response = await fetch(proxyUrl)
        if (!response.ok) {
          throw new Error(`Failed to fetch image via proxy: ${response.statusText}`)
        }
        const blob = await response.blob()
        return await blobToBase64(blob)
      }

      // For other URLs, try direct fetch
      const response = await fetch(imageUrl)
      if (!response.ok) {
        throw new Error(`Failed to fetch image: ${response.statusText}`)
      }
      const blob = await response.blob()
      return await blobToBase64(blob)
    } catch (error) {
      throw new Error(`Failed to convert image to base64: ${error instanceof Error ? error.message : 'Unknown error'}`)
    }
  }, [])

  // Handle AI prompt submission
  const handleAIPrompt = React.useCallback(async (postId: string, prompt: string) => {
    if (!prompt.trim() || !currentWorkspace || !user?.uid) {
      return
    }

    const post = reviewPosts.find(p => p.id === postId)
    if (!post) {
      toast.error('Post not found')
      return
    }

    setIsGeneratingAI(prev => {
      const newMap = new Map(prev)
      newMap.set(postId, true)
      return newMap
    })

    try {
      // Get brand DNA to get brand name
      let brandDna: BrandDNA | null = null
      try {
        const brandDnaDoc = await DatabaseService.getDoc(
          `brand_dna/${currentWorkspace.id}`
        )
        
        if (brandDnaDoc.exists()) {
          brandDna = brandDnaDoc.data() as BrandDNA
        } else {
          // Fallback to workspace name if brand DNA doesn't exist
          brandDna = {
            workspaceId: currentWorkspace.id,
            brandIdentity: {
              brandName: currentWorkspace.name || 'Brand'
            },
            targetAudience: {},
            contentGuidelines: {}
          }
        }
      } catch (error) {
        console.error('Error loading brand DNA:', error)
        // Fallback to workspace name
        brandDna = {
          workspaceId: currentWorkspace.id,
          brandIdentity: {
            brandName: currentWorkspace.name || 'Brand'
          },
          targetAudience: {},
          contentGuidelines: {}
        }
      }

      const brandName = brandDna?.brandIdentity?.brandName || currentWorkspace.name || 'Brand'

      if (!brandName) {
        throw new Error('Brand name not found')
      }

      const postText = getPostText(post)
      const isRefinement = postText.trim().length > 0
      const hasExistingMedia = post.content.mediaUrls && post.content.mediaUrls.length > 0
      const hasExistingImages = hasExistingMedia && post.content.mediaUrls!.some(url => {
        const urlLower = url.toLowerCase()
        return urlLower.includes('.jpg') || urlLower.includes('.jpeg') || urlLower.includes('.png') || urlLower.includes('.webp') || urlLower.includes('image')
      })

      // Get refinement mode for this post (default to 'text' if not set)
      const refinementMode = refinementModes.get(postId) || 'text'
      
      // Determine what to refine/generate based on refinement mode
      const effectiveRefinementMode = isRefinement && !hasExistingImages ? 'text' : refinementMode
      const refineText = isRefinement && effectiveRefinementMode === 'text'
      const refineImage = isRefinement && hasExistingImages && effectiveRefinementMode === 'image'
      const generateNewImage = !isRefinement

      let refinedText = postText
      let newMediaFile: MediaFile | undefined

      // Refine or generate text
      if (refineText || !isRefinement) {
        const response = await fetch('/api/posts/generate', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            workspaceId: currentWorkspace.id,
            brandName: brandName,
            campaign: {
              name: campaign?.name || 'General Content',
              description: campaign?.description || '',
            },
            existingContent: isRefinement ? postText : undefined,
            refinementPrompt: isRefinement ? prompt : undefined,
            format: generateNewImage ? ['Text+Image'] : ['Text-only'],
          })
        })

        if (!response.ok) {
          const errorData = await response.json()
          throw new Error(errorData.error || errorData.details || 'Failed to process AI request')
        }

        const result = await response.json()

        if (result.success && result.content) {
          refinedText = result.content

          // Handle generated image if present (for new content generation)
          if (result.image?.base64Data && generateNewImage) {
            try {
              newMediaFile = processBase64Image(result.image.base64Data, result.image.mimeType || 'image/png')
            } catch (imageError) {
              console.error('Error processing generated image:', imageError)
              toast.error(`Failed to process generated image: ${imageError instanceof Error ? imageError.message : 'Unknown error'}`)
            }
          }
        } else {
          throw new Error('No content generated')
        }
      }

      // Refine existing image separately if needed (only image, not text)
      if (refineImage && !refineText && hasExistingImages && post.content.mediaUrls) {
        try {
          // Get selected image URL or fallback to first image
          const imageSelection = selectedImageForRefinement.get(postId)
          const selectedImageUrl = imageSelection?.original
          const imageUrlToRefine = selectedImageUrl || post.content.mediaUrls.find(url => {
            const urlLower = url.toLowerCase()
            return urlLower.includes('.jpg') || urlLower.includes('.jpeg') || urlLower.includes('.png') || urlLower.includes('.webp') || urlLower.includes('image')
          })

          if (imageUrlToRefine) {
            // Convert existing image to base64
            let existingImageBase64: string | undefined
            let existingImageMimeType = 'image/png'

            try {
              existingImageBase64 = await imageUrlToBase64(imageUrlToRefine)
              // Determine mime type from URL
              if (imageUrlToRefine.includes('.jpg') || imageUrlToRefine.includes('.jpeg')) {
                existingImageMimeType = 'image/jpeg'
              } else if (imageUrlToRefine.includes('.png')) {
                existingImageMimeType = 'image/png'
              } else if (imageUrlToRefine.includes('.webp')) {
                existingImageMimeType = 'image/webp'
              }
            } catch (error) {
              console.error('Error converting image to base64:', error)
              toast.error(`Failed to process existing image: ${error instanceof Error ? error.message : 'Unknown error'}. Refining without image reference.`)
            }

            // Call image refinement API
            const imageResponse = await fetch('/api/posts/generate-image', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                workspaceId: currentWorkspace.id,
                brandName: brandName,
                postText: refinedText, // Use refined text
                refinementPrompt: prompt,
                existingImageBase64,
                existingImageMimeType,
              })
            })

            if (!imageResponse.ok) {
              const errorData = await imageResponse.json()
              throw new Error(errorData.error || errorData.details || 'Failed to refine image')
            }

            const imageResult = await imageResponse.json()

            if (imageResult.success && imageResult.image?.base64Data) {
              try {
                newMediaFile = processBase64Image(imageResult.image.base64Data, imageResult.image.mimeType || 'image/png')
              } catch (imageError) {
                console.error('Error processing refined image:', imageError)
                throw new Error(`Failed to process refined image: ${imageError instanceof Error ? imageError.message : 'Unknown error'}`)
              }
            } else {
              throw new Error('No image generated')
            }
          }
        } catch (error) {
          console.error('Error refining image:', error)
          // Continue with text update even if image refinement fails
          toast.error(`Image refinement failed: ${error instanceof Error ? error.message : 'Unknown error'}. Text has been updated.`)
        }
      }

      // Upload new media file if generated/refined
      let finalMediaUrls = post.content.mediaUrls || []
      if (newMediaFile) {
        try {
          // Upload the new media file
          const uploadedUrl = await StorageService.uploadWorkspaceMedia(workspaceId, newMediaFile.file)
          
          // Determine file type
          let fileType: 'image' | 'video' | 'other' = 'other'
          if (newMediaFile.file.type.startsWith('image/')) {
            fileType = 'image'
          } else if (newMediaFile.file.type.startsWith('video/')) {
            fileType = 'video'
          }
          
          // Save metadata to Firestore media collection
          await fetch(`/api/workspace/${workspaceId}/media`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              url: uploadedUrl,
              name: newMediaFile.file.name,
              type: fileType,
              size: newMediaFile.file.size,
              userId: user.uid,
              tags: ['campaign-review', 'ai-generated']
            })
          })

          // For image refinement: Store refined image in state and add to keptMediaUrls if editing
          // Don't replace original - let user accept/discard via UI
          if (refineImage && finalMediaUrls.length > 0) {
            const imageSelection = selectedImageForRefinement.get(postId)
            const selectedImageUrl = imageSelection?.original
            
            // Store refined image in state (don't replace original yet)
            if (imageSelection) {
              const newSelection = new Map(selectedImageForRefinement)
              newSelection.set(postId, { ...imageSelection, refined: uploadedUrl })
              setSelectedImageForRefinement(newSelection)
            }
            
            // If editing this post, add refined image to keptMediaUrls right after the selected image
            if (editingPost?.id === postId) {
              setKeptMediaUrls(prev => {
                const selectedIndex = selectedImageUrl ? prev.indexOf(selectedImageUrl) : -1
                if (selectedIndex >= 0) {
                  // Insert right after the selected image
                  const newUrls = [...prev]
                  newUrls.splice(selectedIndex + 1, 0, uploadedUrl)
                  return newUrls
                } else {
                  // Fallback: append if selected image not found
                  return [...prev, uploadedUrl]
                }
              })
            }
            
            // Don't update finalMediaUrls - keep original, refined will be shown in UI
            // User will accept/discard via buttons
          } else {
            // Not refining image - add new image normally
            finalMediaUrls = [uploadedUrl, ...finalMediaUrls.filter(url => {
              // Keep non-image URLs when adding new image
              const urlLower = url.toLowerCase()
              return !urlLower.includes('.jpg') && !urlLower.includes('.jpeg') && !urlLower.includes('.png') && !urlLower.includes('.webp') && !urlLower.includes('image')
            })]
          }

          // Clean up preview URL
          if (newMediaFile.preview?.startsWith('blob:')) {
            URL.revokeObjectURL(newMediaFile.preview)
          }
        } catch (uploadError) {
          console.error('Error uploading media file:', uploadError)
          toast.error(`Failed to upload image: ${uploadError instanceof Error ? uploadError.message : 'Unknown error'}. Text has been updated.`)
        }
      }

      // For image-only refinement: Don't save immediately - let user accept/discard first
      // For text refinement: Store suggestions instead of saving immediately
      if (refineImage && !refineText && newMediaFile) {
        // Image-only refinement - don't save yet, just show UI
        setAiPrompts(prev => {
          const newMap = new Map(prev)
          newMap.delete(postId)
          return newMap
        })
        toast.success('Refined image generated! Review and accept or discard it.')
      } else if (refineText) {
        // Text refinement - store suggestions for inline review
        // Get the text for the currently selected platform
        const postTextForRefinement = getPostText(post)
        const chunks = createTextDiff(postTextForRefinement, refinedText)
        
        // Get the selected platform to scope suggestions to that platform only
        const selectedValue = selectedPlatformForView.get(postId)
        const account = selectedValue ? socialAccounts.find(acc => acc.id === selectedValue) : null
        const platformKey = account ? account.platform.toLowerCase() : (selectedValue ? selectedValue.toLowerCase() : null)
        
        const suggestionsData = {
          original: postTextForRefinement,
          refined: refinedText,
          chunks,
          platformKey: platformKey || undefined // Store which platform this suggestion is for
        }
        
        setTextSuggestions(prev => {
          const newMap = new Map(prev)
          newMap.set(postId, suggestionsData)
          return newMap
        })
        
        // Auto-save suggestions to Firestore
        try {
          await fetch('/api/posts/update', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              postId: post.id,
              textSuggestions: suggestionsData,
              userId: user.uid
            })
          })
        } catch (error) {
          console.error('Error saving text suggestions:', error)
          // Don't show error to user, suggestions are still in local state
        }
        
        // Update editContent to show suggestions if post is being edited
        if (editingPost?.id === postId) {
          setEditContent(refinedText) // Show refined text in textarea
        }
        
        setAiPrompts(prev => {
          const newMap = new Map(prev)
          newMap.delete(postId)
          return newMap
        })
        
        // If there are media changes, save those immediately
        if (finalMediaUrls.length > 0 && JSON.stringify(finalMediaUrls) !== JSON.stringify(post.content.mediaUrls || [])) {
          const postTextForUpdate = getPostText(post)
          
          // If post has platform-specific texts, update only the selected platform's text
          let platformTexts: Record<string, string> | undefined
          if (post.platformTexts && Object.keys(post.platformTexts).length > 0 && platformKey) {
            platformTexts = { ...post.platformTexts }
            platformTexts[platformKey] = postTextForUpdate // Keep original text for this platform
          }
          
          const updateResponse = await fetch('/api/posts/update', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              postId: post.id,
              content: {
                text: post.content.text, // Keep base text unchanged
                mediaUrls: finalMediaUrls
              },
              scheduledFor: post.scheduledFor.toISOString(),
              platforms: post.platforms,
              platformTexts: platformTexts, // Update platform-specific text if applicable
              userId: user.uid
            })
          })
          
          if (updateResponse.ok) {
            await refreshPosts()
          }
        }
        
        toast.success('Text suggestions generated! Review and accept or reject changes.')
      } else {
        // New content generation (not refinement) - save immediately
        const updateResponse = await fetch('/api/posts/update', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            postId: post.id,
            content: {
              text: refinedText,
              ...(finalMediaUrls.length > 0 && { mediaUrls: finalMediaUrls })
            },
            scheduledFor: post.scheduledFor.toISOString(),
            platforms: post.platforms,
            userId: user.uid
          })
        })

        if (updateResponse.ok) {
          await refreshPosts()
          setAiPrompts(prev => {
            const newMap = new Map(prev)
            newMap.delete(postId)
            return newMap
          })
          
          // Clear refinement mode after successful completion
          setRefinementModes(prev => {
            const newModes = new Map(prev)
            newModes.delete(postId)
            return newModes
          })
          
          if (newMediaFile) {
            toast.success('Content and image generated successfully!')
          } else {
            toast.success('Post content updated with AI refinement!')
          }
        } else {
          throw new Error('Failed to update post')
        }
      }
    } catch (error) {
      console.error('Error processing AI request:', error)
      toast.error(`Failed to process AI request: ${error instanceof Error ? error.message : 'Unknown error'}`)
    } finally {
      setIsGeneratingAI(prev => {
        const newMap = new Map(prev)
        newMap.set(postId, false)
        return newMap
      })
    }
  }, [currentWorkspace, user?.uid, workspaceId, campaign, reviewPosts, refreshPosts, processBase64Image, imageUrlToBase64, editingPost?.id, refinementModes, selectedImageForRefinement, getPostText, selectedPlatformForView, socialAccounts])

  // Debug: Log when refinementModes changes
  React.useEffect(() => {
    console.log('Refinement modes changed:', Array.from(refinementModes.entries()))
  }, [refinementModes])

  // Debug: Log when isGeneratingAI changes
  React.useEffect(() => {
    console.log('🔍 isGeneratingAI changed:', Array.from(isGeneratingAI.entries()))
  }, [isGeneratingAI])

  // Auto-select first image when entering image refinement mode
  React.useEffect(() => {
    reviewPosts.forEach(post => {
      if (refinementModes.get(post.id) === 'image') {
        console.log('Auto-selecting image for post in refinement mode', { postId: post.id })
        // Check if image is already selected for this post
        setSelectedImageForRefinement(prev => {
          if (prev.get(post.id)) {
            return prev // Already has selection, don't change
          }
          
          // No selection, find first image and set it - check keptMediaUrls if editing
          const mediaUrlsToCheck = editingPost?.id === post.id && keptMediaUrls.length > 0 
            ? keptMediaUrls 
            : post.content.mediaUrls || []
          
          if (mediaUrlsToCheck.length > 0) {
            const firstImageUrl = mediaUrlsToCheck.find(url => {
              const pathMatch = url.match(/\/o\/(.+?)(\?|$)/) || url.match(/storage\.googleapis\.com\/(.+?)(\?|$)/)
              const path = pathMatch ? decodeURIComponent(pathMatch[1]) : url
              return /\.(jpg|jpeg|png|gif|webp|bmp|svg)$/i.test(path) || 
                     /\.(jpg|jpeg|png|gif|webp|bmp|svg)$/i.test(url) || 
                     url.includes('image') ||
                     url.includes('generated-image')
            })
            if (firstImageUrl) {
              const newMap = new Map(prev)
              newMap.set(post.id, { original: firstImageUrl })
              console.log('Auto-selected image in useEffect', { postId: post.id, imageUrl: firstImageUrl.substring(0, 50) })
              return newMap
            }
          }
          return prev
        })
      }
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refinementModes, reviewPostIds, editingPost?.id, keptMediaUrls.length]) // Use stable reviewPostIds instead of reviewPosts.length

  // Initialize selection to first post if available, otherwise calendar
  React.useEffect(() => {
    if (selectedPostId === null && reviewPosts.length > 0) {
      setSelectedPostId(reviewPosts[0].id)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reviewPostIds]) // Use stable post IDs instead of length
  
  // Calculate pending decisions count and unresolved posts
  const pendingDecisionsCount = reviewDecisions.size
  const unresolvedPosts = draftPosts.filter(post => !reviewDecisions.has(post.id))
  const allPostsResolved = draftPosts.length > 0 && unresolvedPosts.length === 0

  // Track if we've loaded initial decisions to prevent overwriting user changes
  const hasLoadedInitialDecisions = React.useRef(false)
  
  // Load saved review decisions from localStorage after posts are loaded
  React.useEffect(() => {
    // Only load once on initial mount when posts are available
    if (draftPosts.length > 0 && !hasLoadedInitialDecisions.current && reviewDecisions.size === 0) {
      try {
        const saved = localStorage.getItem(storageKey)
        if (saved) {
          const parsed = JSON.parse(saved) as Record<string, 'approve' | 'draft' | 'discard'>
          const decisionsMap = new Map<string, 'approve' | 'draft' | 'discard'>()
          // Only load decisions for posts that still exist
          const draftPostIds = new Set(draftPosts.map(p => p.id))
          Object.entries(parsed).forEach(([postId, decision]) => {
            if (draftPostIds.has(postId)) {
              decisionsMap.set(postId, decision)
            }
          })
          if (decisionsMap.size > 0) {
            setReviewDecisions(decisionsMap)
            // Initialize the saved state reference to prevent showing "saving" on load
            lastSavedDecisionsRef.current = saved
            setIsDecisionsSaved(true)
            // Clear saved indicator after a brief moment
            setTimeout(() => {
              setIsDecisionsSaved(false)
            }, 1000)
          }
          hasLoadedInitialDecisions.current = true
        }
      } catch (error) {
        console.error('Error loading saved review decisions:', error)
      }
    }
    // Reset the flag if all posts are resolved and review is complete
    if (draftPosts.length === 0) {
      hasLoadedInitialDecisions.current = false
    }
  }, [storageKey, draftPosts, reviewDecisions.size])

  // Autosave review decisions to localStorage with debouncing and visual feedback
  React.useEffect(() => {
    // Clear any existing timeout
    if (decisionsAutosaveTimeoutRef.current) {
      clearTimeout(decisionsAutosaveTimeoutRef.current)
    }

    // Serialize current decisions for comparison
    const currentDecisionsString = reviewDecisions.size > 0
      ? JSON.stringify(Object.fromEntries(reviewDecisions))
      : ''

    // Skip if nothing changed
    if (currentDecisionsString === lastSavedDecisionsRef.current) {
      return
    }

    // Set saving state
    setIsAutoSavingDecisions(true)
    setIsDecisionsSaved(false)

    // Debounce the save operation
    decisionsAutosaveTimeoutRef.current = setTimeout(() => {
      try {
        if (reviewDecisions.size > 0) {
          const serializable = Object.fromEntries(reviewDecisions)
          localStorage.setItem(storageKey, JSON.stringify(serializable))
          lastSavedDecisionsRef.current = currentDecisionsString
        } else {
          // Remove from localStorage if no decisions
          localStorage.removeItem(storageKey)
          lastSavedDecisionsRef.current = ''
        }
        
        setIsAutoSavingDecisions(false)
        setIsDecisionsSaved(true)
        
        // Clear saved indicator after 2 seconds
        setTimeout(() => {
          setIsDecisionsSaved(false)
        }, 2000)
      } catch (error) {
        console.error('Error saving review decisions:', error)
        setIsAutoSavingDecisions(false)
        setIsDecisionsSaved(false)
      }
    }, 500) // 500ms debounce

    // Cleanup function
    return () => {
      if (decisionsAutosaveTimeoutRef.current) {
        clearTimeout(decisionsAutosaveTimeoutRef.current)
      }
    }
  }, [reviewDecisions, storageKey])

  // Refresh posts on mount to get latest draft posts
  React.useEffect(() => {
    refreshPosts()
  }, [refreshPosts])

  // Track if we're loading suggestions from DB to prevent auto-save during load
  const isLoadingSuggestionsRef = React.useRef(false)
  // Track posts that are transitioning (processing last chunk) to keep overlay visible
  const transitioningPostsRef = React.useRef<Set<string>>(new Set())
  // Track posts that have had their suggestions explicitly removed (to prevent reloading)
  const removedSuggestionsRef = React.useRef<Set<string>>(new Set())
  // Track posts that are currently applying changes to prevent useEffect from overwriting
  const applyingChangesRef = React.useRef<Set<string>>(new Set())
  // Track the saved text for posts that just had changes applied (postId -> savedText)
  const appliedChangesTextRef = React.useRef<Map<string, string>>(new Map())

  // Load text suggestions from posts when they're fetched (only if not already in state)
  React.useEffect(() => {
    isLoadingSuggestionsRef.current = true
    
    setTextSuggestions(prev => {
      const suggestionsMap = new Map(prev)
      let hasNewSuggestions = false
      
      reviewPosts.forEach(post => {
        // Check if post has textSuggestions field (from Firestore)
        const postWithSuggestions = post as ScheduledPost & { textSuggestions?: { original: string, refined: string, chunks: TextChunk[] } }
        
        // If post was marked as removed but no longer has textSuggestions in data, clear the flag
        if (removedSuggestionsRef.current.has(post.id) && !postWithSuggestions.textSuggestions) {
          removedSuggestionsRef.current.delete(post.id)
          return
        }
        
        // Skip posts that have had their suggestions explicitly removed (and still have them in data)
        if (removedSuggestionsRef.current.has(post.id)) {
          return
        }
        
        if (postWithSuggestions.textSuggestions) {
          // Only load if we don't already have suggestions for this post (preserve user changes)
          if (!suggestionsMap.has(post.id)) {
            suggestionsMap.set(post.id, postWithSuggestions.textSuggestions)
            hasNewSuggestions = true
          }
        }
      })
      
      // Only return new map if we actually have new suggestions
      return hasNewSuggestions ? suggestionsMap : prev
    })
    
    // Reset loading flag after a short delay to allow state update to complete
    setTimeout(() => {
      isLoadingSuggestionsRef.current = false
    }, 100)
  }, [reviewPosts])

  // Auto-save text suggestions when they change (debounced, but not during load)
  React.useEffect(() => {
    if (!user?.uid || textSuggestions.size === 0 || isLoadingSuggestionsRef.current) return

    const timeoutId = setTimeout(async () => {
      // Save each post's suggestions
      Array.from(textSuggestions.entries()).forEach(async ([postId, suggestions]) => {
        try {
          await fetch('/api/posts/update', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              postId,
              textSuggestions: suggestions,
              userId: user.uid
            })
          })
          // Don't call refreshPosts() here to avoid infinite loop
        } catch (error) {
          console.error(`Error auto-saving suggestions for post ${postId}:`, error)
        }
      })
    }, 1000) // Debounce by 1 second

    return () => clearTimeout(timeoutId)
  }, [textSuggestions, user?.uid])

  // Get the currently selected post
  const selectedPost = selectedPostId ? reviewPosts.find(p => p.id === selectedPostId) : null

  // Create stable dependency for review decisions
  // Convert Map to serializable format for stable comparison
  const reviewDecisionsSerialized = React.useMemo(() => {
    return JSON.stringify(Array.from(reviewDecisions.entries()).sort())
  }, [reviewDecisions])

  // Use the utility function to check if a post can be edited or deleted
  const canEditOrDeletePost = React.useCallback((post: ScheduledPost): boolean => {
    return canEditOrDeletePostUtil(post)
  }, [])

  // Build editable text from chunks (unchanged + all added chunks, excluding removed)
  // This is what should be displayed and editable in the textarea
  const buildEditableText = React.useCallback((postId: string) => {
    const suggestions = textSuggestions.get(postId)
    if (!suggestions) return null

    // Rebuild text from chunks, including all added chunks (both accepted and pending)
    // This matches what's displayed visually (proposed + accepted + unchanged, but not removed)
    // Chunks already include delimiters (spacing/newlines), so we just concatenate them
    let editableText = ''
    for (let i = 0; i < suggestions.chunks.length; i++) {
      const chunk = suggestions.chunks[i]
      if (chunk.type === 'unchanged') {
        // Only add spacing if there's a gap (no whitespace on either side)
        if (i > 0 && editableText && !/\s$/.test(editableText) && !/^\s/.test(chunk.text)) {
          editableText += addSpacingBetweenChunks(editableText, chunk.text)
        }
        editableText += chunk.text
      } else if (chunk.type === 'added') {
        // Include all added chunks (both accepted and pending) - this is what user sees and edits
        // Only add spacing if there's a gap (no whitespace on either side)
        if (i > 0 && editableText && !/\s$/.test(editableText) && !/^\s/.test(chunk.text)) {
          editableText += addSpacingBetweenChunks(editableText, chunk.text)
        }
        editableText += chunk.text
      }
      // Removed chunks are always excluded - they're shown visually but not editable
    }
    return editableText
  }, [textSuggestions])

  // Helper function to check if image media is present
  const hasImageMedia = React.useCallback((keptUrls: string[], newFiles: MediaFile[]): boolean => {
    const hasImages = keptUrls.some(url => {
      // Extract path before query parameters for Firebase Storage URLs
      const urlWithoutQuery = url.split('?')[0]
      const type = detectMediaTypeFromPath(urlWithoutQuery)
      // Also check if URL contains image extension anywhere (for Firebase Storage URLs)
      const hasImageExtension = /\.(jpg|jpeg|png|gif|webp|bmp|svg)(\?|$)/i.test(url)
      return type === 'image' || type === 'gif' || hasImageExtension
    }) || newFiles.some(file => {
      return file.file.type.startsWith('image/')
    })
    
    return hasImages
  }, [])

  // Helper function to check if video media is present
  const hasVideoMedia = React.useCallback((keptUrls: string[], newFiles: MediaFile[]): boolean => {
    const hasVideos = keptUrls.some(url => {
      // Extract path before query parameters for Firebase Storage URLs
      const urlWithoutQuery = url.split('?')[0]
      const type = detectMediaTypeFromPath(urlWithoutQuery)
      // Also check if URL contains video extension anywhere (for Firebase Storage URLs)
      const hasVideoExtension = /\.(mp4|mov|avi|wmv|flv|webm|mkv|m4v|3gp)(\?|$)/i.test(url)
      return type === 'video' || hasVideoExtension
    }) || newFiles.some(file => {
      return file.file.type.startsWith('video/')
    })
    
    return hasVideos
  }, [])

  // Check if a platform can be selected based on media requirements
  const canSelectPlatform = React.useCallback((platform: string, keptUrls: string[], newFiles: MediaFile[]): { canSelect: boolean; reason?: string } => {
    const specs = getPlatformSpecs(platform)
    if (!specs) {
      return { canSelect: true } // Unknown platform, allow selection
    }

    const requiredTypes = getRequiredMediaTypes(platform)
    if (requiredTypes.length === 0) {
      return { canSelect: true } // No media required
    }

    // Check what media we have
    const hasImage = hasImageMedia(keptUrls, newFiles)
    const hasVideo = hasVideoMedia(keptUrls, newFiles)

    // Pinterest requires image OR video (both types are marked as required, meaning either is acceptable)
    if (platform === 'pinterest') {
      if (!hasImage && !hasVideo) {
        return {
          canSelect: false,
          reason: `${specs.displayName} requires an image or video to be attached`
        }
      }
    }

    // Instagram requires image OR video (both types are marked as required, meaning either is acceptable)
    if (platform === 'instagram') {
      if (!hasImage && !hasVideo) {
        return {
          canSelect: false,
          reason: `${specs.displayName} requires an image or video to be attached`
        }
      }
    }

    // TikTok requires video only
    if (platform === 'tiktok') {
      if (!hasVideo) {
        return {
          canSelect: false,
          reason: `${specs.displayName} requires a video to be attached`
        }
      }
    }

    // YouTube requires video only
    if (platform === 'youtube') {
      if (!hasVideo) {
        return {
          canSelect: false,
          reason: `${specs.displayName} requires a video to be attached`
        }
      }
    }

    return { canSelect: true }
  }, [hasImageMedia, hasVideoMedia])

  // Autosave function with debouncing
  const autoSave = React.useCallback(async () => {
    if (!editingPost || !user?.uid || !workspaceId) return

    // Create a state snapshot for comparison
    // Note: keptMediaUrls order matters, so don't sort it
    const currentState = JSON.stringify({
      content: editContent,
      date: editDate,
      time: editTime,
      platforms: editPlatforms.sort(),
      keptMediaUrls: keptMediaUrls, // Preserve order for media URLs
      newMediaFilesCount: newMediaFiles.length
    })

    // Skip if nothing changed
    if (currentState === lastSavedStateRef.current) {
      return
    }

    // Track that we're saving (including media changes)
    const hasMediaChanges = newMediaFiles.length > 0 || 
      JSON.stringify(keptMediaUrls) !== JSON.stringify((editingPost.content.mediaUrls || []))
    if (hasMediaChanges) {
      isSavingMediaRef.current = true
    }

    setIsAutoSaving(true)
    try {
      // Validate character limit
      if (editContent.length > 3000) {
        // Don't show error toast for autosave, just skip
        setIsAutoSaving(false)
        return
      }
      
      // Validate at least one platform is selected
      if (editPlatforms.length === 0) {
        // Don't show error toast for autosave, just skip
        setIsAutoSaving(false)
        return
      }

      // Validate platforms that require media have media attached
      const allMediaUrls = [...keptMediaUrls]
      const allMediaFiles = [...newMediaFiles]
      
      for (const platformOrId of editPlatforms) {
        const account = socialAccounts.find(acc => acc.id === platformOrId || acc.platform === platformOrId)
        if (!account) continue
        
        const validation = canSelectPlatform(account.platform, allMediaUrls, allMediaFiles)
        if (!validation.canSelect) {
          // Don't show error toast for autosave, just skip
          setIsAutoSaving(false)
          return
        }
      }
      
      // Combine date and time
      const scheduledDateTime = new Date(`${editDate}T${editTime}`)
      
      if (scheduledDateTime <= new Date()) {
        // Don't show error toast for autosave, just skip
        setIsAutoSaving(false)
        return
      }

      // Upload new media files if any
      let newMediaUrls: string[] = []
      
      if (newMediaFiles.length > 0) {
        isUploadingMediaRef.current = true
        try {
          const uploadPromises = newMediaFiles.map(async (mediaFile) => {
            const url = await StorageService.uploadWorkspaceMedia(workspaceId, mediaFile.file)
            
            // Determine file type
            let fileType: 'image' | 'video' | 'other' = 'other'
            if (mediaFile.file.type.startsWith('image/')) {
              fileType = 'image'
            } else if (mediaFile.file.type.startsWith('video/')) {
              fileType = 'video'
            }
            
            // Save metadata to Firestore media collection
            await fetch(`/api/workspace/${workspaceId}/media`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                url,
                name: mediaFile.file.name,
                type: fileType,
                size: mediaFile.file.size,
                userId: user.uid,
                tags: ['campaign-review']
              })
            })
            
            return url
          })
          newMediaUrls = await Promise.all(uploadPromises)
          
          // Clean up preview URLs before clearing newMediaFiles
          newMediaFiles.forEach(file => {
            if (file.preview) {
              URL.revokeObjectURL(file.preview)
            }
          })
          setNewMediaFiles([])
          
          // Log for debugging
          console.log('Uploaded media files:', newMediaUrls.length)
        } catch (error) {
          console.error('Error uploading media files:', error)
          isUploadingMediaRef.current = false
          setIsAutoSaving(false)
          return
        } finally {
          isUploadingMediaRef.current = false
        }
      }
      
      // Calculate final media URLs by combining current keptMediaUrls with newly uploaded URLs
      // Use the current keptMediaUrls from closure, which should be up-to-date since
      // it's in the dependency array and autoSave is recreated when it changes
      const finalKeptMediaUrls = [...keptMediaUrls, ...newMediaUrls]
      
      // Update state with final URLs before making API call
      // This ensures the state is consistent when refreshPosts() is called
      setKeptMediaUrls(finalKeptMediaUrls)
      
      // Use final media URLs (includes newly uploaded if any)
      const mediaUrls = finalKeptMediaUrls

      // Build content object - always include mediaUrls array (even if empty)
      const content: ScheduledPost['content'] = {
        text: editContent.trim(),
        mediaUrls: mediaUrls // Always include mediaUrls array
      }

      // If post has platform-specific texts, update the text for the currently selected platform
      let platformTexts: Record<string, string> | undefined
      if (editingPost.platformTexts && Object.keys(editingPost.platformTexts).length > 0) {
        const selectedValue = selectedPlatformForView.get(editingPost.id)
        if (selectedValue) {
          // Check if it's an account ID or platform key
          const account = socialAccounts.find(acc => acc.id === selectedValue)
          const platformKey = account ? account.platform.toLowerCase() : selectedValue.toLowerCase()
          platformTexts = { ...editingPost.platformTexts }
          platformTexts[platformKey] = editContent.trim()
        }
      }

      // Log content to verify mediaUrls are included
      console.log('Saving post with mediaUrls:', mediaUrls.length, 'Content mediaUrls:', content.mediaUrls?.length || 0, 'URLs:', content.mediaUrls)

      const response = await fetch('/api/posts/update', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          postId: editingPost.id,
          content,
          scheduledFor: scheduledDateTime.toISOString(),
          platforms: editPlatforms,
          platformTexts: platformTexts,
          userId: user.uid
        })
      })

      if (response.ok) {
        // Update last saved state
        // Note: keptMediaUrls order matters, so don't sort it
        lastSavedStateRef.current = JSON.stringify({
          content: editContent,
          date: editDate,
          time: editTime,
          platforms: editPlatforms.sort(),
          keptMediaUrls: finalKeptMediaUrls, // Preserve order for media URLs
          newMediaFilesCount: 0
        })
        
        // Ensure keptMediaUrls state is updated before refreshing to prevent race condition
        // This ensures the effect doesn't reset keptMediaUrls to old values
        setKeptMediaUrls(finalKeptMediaUrls)
        
        await refreshPosts()
        
        // Clear upload and save flags after successful save and refresh
        isUploadingMediaRef.current = false
        isSavingMediaRef.current = false
        
        setIsSaved(true)
      } else {
        const data = await response.json()
        console.error('Autosave failed:', data.error)
        setIsSaved(false)
        // Clear upload and save flags on failure
        isUploadingMediaRef.current = false
        isSavingMediaRef.current = false
      }
    } catch (error) {
      console.error('Error autosaving post:', error)
      setIsSaved(false)
      // Clear upload and save flags on error
      isUploadingMediaRef.current = false
      isSavingMediaRef.current = false
    } finally {
      setIsAutoSaving(false)
    }
  }, [editingPost, editContent, editDate, editTime, editPlatforms, keptMediaUrls, newMediaFiles, user?.uid, workspaceId, refreshPosts, selectedPlatformForView, socialAccounts, canSelectPlatform])

  // Immediate save function for media changes - takes explicit values to avoid closure issues
  const saveMediaChanges = React.useCallback(async (
    updatedKeptMediaUrls: string[],
    updatedNewMediaFiles: MediaFile[]
  ) => {
    console.log('saveMediaChanges called with:', {
      keptUrls: updatedKeptMediaUrls.length,
      newFiles: updatedNewMediaFiles.length,
      editingPost: !!editingPost,
      userId: !!user?.uid,
      workspaceId: !!workspaceId
    })
    
    if (!editingPost || !user?.uid || !workspaceId) {
      console.log('saveMediaChanges: Early return - missing requirements')
      return
    }

    isSavingMediaRef.current = true
    setIsAutoSaving(true)
    
    try {
      console.log('saveMediaChanges: Starting validation checks')
      
      // Validate at least one platform is selected
      if (editPlatforms.length === 0) {
        console.log('saveMediaChanges: Early return - no platforms selected')
        setIsAutoSaving(false)
        isSavingMediaRef.current = false
        return
      }
      console.log('saveMediaChanges: Platforms check passed:', editPlatforms.length)

      // Validate platforms that require media have media attached
      const allMediaUrls = [...updatedKeptMediaUrls]
      const allMediaFiles = [...updatedNewMediaFiles]
      console.log('saveMediaChanges: Validating platforms with media - URLs:', allMediaUrls.length, 'Files:', allMediaFiles.length)
      
      for (const platformOrId of editPlatforms) {
        const account = socialAccounts.find(acc => acc.id === platformOrId || acc.platform === platformOrId)
        if (!account) continue
        
        const validation = canSelectPlatform(account.platform, allMediaUrls, allMediaFiles)
        if (!validation.canSelect) {
          console.log('saveMediaChanges: Early return - platform validation failed:', account.platform, validation.reason)
          setIsAutoSaving(false)
          isSavingMediaRef.current = false
          return
        }
      }
      console.log('saveMediaChanges: Platform validation passed')
      
      // Combine date and time
      const scheduledDateTime = new Date(`${editDate}T${editTime}`)
      console.log('saveMediaChanges: Scheduled datetime:', scheduledDateTime.toISOString(), 'Current:', new Date().toISOString())
      
      if (scheduledDateTime <= new Date()) {
        console.log('saveMediaChanges: Early return - scheduled time is in the past')
        setIsAutoSaving(false)
        isSavingMediaRef.current = false
        return
      }
      console.log('saveMediaChanges: Date/time validation passed')

      // Upload new media files if any
      let newMediaUrls: string[] = []
      
      if (updatedNewMediaFiles.length > 0) {
        isUploadingMediaRef.current = true
        try {
          const uploadPromises = updatedNewMediaFiles.map(async (mediaFile) => {
            const url = await StorageService.uploadWorkspaceMedia(workspaceId, mediaFile.file)
            
            // Determine file type
            let fileType: 'image' | 'video' | 'other' = 'other'
            if (mediaFile.file.type.startsWith('image/')) {
              fileType = 'image'
            } else if (mediaFile.file.type.startsWith('video/')) {
              fileType = 'video'
            }
            
            // Save metadata to Firestore media collection
            await fetch(`/api/workspace/${workspaceId}/media`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                url,
                name: mediaFile.file.name,
                type: fileType,
                size: mediaFile.file.size,
                userId: user.uid,
                tags: ['campaign-review']
              })
            })
            
            return url
          })
          newMediaUrls = await Promise.all(uploadPromises)
          
          // Clean up preview URLs
          updatedNewMediaFiles.forEach(file => {
            if (file.preview) {
              URL.revokeObjectURL(file.preview)
            }
          })
          
          console.log('Uploaded media files:', newMediaUrls.length)
        } catch (error) {
          console.error('Error uploading media files:', error)
          isUploadingMediaRef.current = false
          setIsAutoSaving(false)
          isSavingMediaRef.current = false
          return
        } finally {
          isUploadingMediaRef.current = false
        }
      }
      
      // Calculate final media URLs
      const finalKeptMediaUrls = [...updatedKeptMediaUrls, ...newMediaUrls]
      
      // Update state
      setKeptMediaUrls(finalKeptMediaUrls)
      if (updatedNewMediaFiles.length > 0) {
        setNewMediaFiles([])
      }
      
      // Build content object
      const content: ScheduledPost['content'] = {
        text: editContent.trim(),
        mediaUrls: finalKeptMediaUrls
      }

      // Handle platform-specific texts
      let platformTexts: Record<string, string> | undefined
      if (editingPost.platformTexts && Object.keys(editingPost.platformTexts).length > 0) {
        const selectedValue = selectedPlatformForView.get(editingPost.id)
        if (selectedValue) {
          const account = socialAccounts.find(acc => acc.id === selectedValue)
          const platformKey = account ? account.platform.toLowerCase() : selectedValue.toLowerCase()
          platformTexts = { ...editingPost.platformTexts }
          platformTexts[platformKey] = editContent.trim()
        }
      }

      console.log('saveMediaChanges: About to save post with mediaUrls:', finalKeptMediaUrls.length, 'URLs:', finalKeptMediaUrls)
      console.log('saveMediaChanges: Post ID:', editingPost.id, 'Content:', JSON.stringify(content))

      const response = await fetch('/api/posts/update', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          postId: editingPost.id,
          content,
          scheduledFor: scheduledDateTime.toISOString(),
          platforms: editPlatforms,
          platformTexts: platformTexts,
          userId: user.uid
        })
      })

      console.log('saveMediaChanges: API response status:', response.status, response.statusText)
      
      if (response.ok) {
        console.log('saveMediaChanges: Save successful!')
        // Update last saved state
        lastSavedStateRef.current = JSON.stringify({
          content: editContent,
          date: editDate,
          time: editTime,
          platforms: editPlatforms.sort(),
          keptMediaUrls: finalKeptMediaUrls,
          newMediaFilesCount: 0
        })
        
        console.log('saveMediaChanges: Refreshing posts...')
        await refreshPosts()
        console.log('saveMediaChanges: Posts refreshed')
        
        // Clear flags after successful save
        isUploadingMediaRef.current = false
        isSavingMediaRef.current = false
        
        setIsSaved(true)
        console.log('saveMediaChanges: Complete - media saved successfully')
      } else {
        const data = await response.json()
        console.error('saveMediaChanges: Save failed - status:', response.status, 'error:', data.error, 'data:', data)
        setIsSaved(false)
        isUploadingMediaRef.current = false
        isSavingMediaRef.current = false
      }
    } catch (error) {
      console.error('Error saving media changes:', error)
      setIsSaved(false)
      isUploadingMediaRef.current = false
      isSavingMediaRef.current = false
    } finally {
      setIsAutoSaving(false)
    }
  }, [editingPost, editContent, editDate, editTime, editPlatforms, user?.uid, workspaceId, refreshPosts, selectedPlatformForView, socialAccounts, canSelectPlatform])

  // Handle date/time update from chips (when not in full edit mode)
  const handleDateTimeUpdate = React.useCallback(async (postId: string, newDate?: string, newTime?: string) => {
    const post = reviewPosts.find(p => p.id === postId)
    if (!post || !user?.uid) return

    const currentDate = new Date(post.scheduledFor)
    // Use new value if provided, otherwise use current post value
    const dateStr = newDate !== undefined ? newDate : currentDate.toISOString().split('T')[0]
    const timeStr = newTime !== undefined ? newTime : currentDate.toTimeString().slice(0, 5)

    // Combine date and time
    const scheduledDateTime = new Date(`${dateStr}T${timeStr}`)
    
    if (isNaN(scheduledDateTime.getTime())) {
      return // Invalid date, don't update
    }
    
    if (scheduledDateTime <= new Date()) {
      toast.error('Scheduled date/time must be in the future')
      return
    }

    try {
      const response = await fetch('/api/posts/update', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          postId: post.id,
          content: post.content,
          scheduledFor: scheduledDateTime.toISOString(),
          platforms: post.platforms,
          userId: user.uid
        })
      })

      if (response.ok) {
        await refreshPosts()
        toast.success('Schedule updated')
      } else {
        const data = await response.json()
        toast.error(data.error || 'Failed to update schedule')
      }
    } catch (error) {
      console.error('Error updating schedule:', error)
      toast.error('Failed to update schedule')
    }
  }, [reviewPosts, user?.uid, refreshPosts])

  // Autosave effect with debouncing
  React.useEffect(() => {
    if (!editingPost) {
      lastSavedStateRef.current = ''
      setIsSaved(false)
      return
    }

    // Clear saved state when content changes (user is editing)
    setIsSaved(false)

    // Clear existing timeout
    if (autosaveTimeoutRef.current) {
      clearTimeout(autosaveTimeoutRef.current)
    }

    // Set new timeout for autosave (1 second debounce)
    autosaveTimeoutRef.current = setTimeout(() => {
      autoSave()
    }, 1000)

    // Cleanup
    return () => {
      if (autosaveTimeoutRef.current) {
        clearTimeout(autosaveTimeoutRef.current)
      }
    }
  }, [editingPost, editContent, editDate, editTime, editPlatforms, keptMediaUrls, newMediaFiles.length, autoSave])

  // Auto-initialize editing when a post is selected
  React.useEffect(() => {
    // Clear editing if current editing post has a decision
    if (editingPost && reviewDecisions.has(editingPost.id)) {
      setEditingPost(null)
      return
    }
    
    if (selectedPost && canEditOrDeletePost(selectedPost)) {
      // Check if post has a review decision - if so, don't allow editing
      const hasDecision = reviewDecisions.has(selectedPost.id)
      
      if (hasDecision) {
        // Don't initialize editing if post has a decision
        return
      }
      
      // Only initialize if not already editing this post
      if (editingPost?.id !== selectedPost.id) {
        setEditingPost(selectedPost)
        
        // Always initialize platform selection to first social account when navigating to a post
        // Reset to first account whenever we navigate to a different post
        // Find the first active account from the post's platforms
        let firstAccount: SocialAccount | null = null
        
        // Try to find first account by ID first
        for (const platformOrId of selectedPost.platforms) {
          const accountById = socialAccounts.find(acc => acc.id === platformOrId && acc.isActive)
          if (accountById) {
            firstAccount = accountById
            break
          }
        }
        
        // If no account found by ID, try to find by platform name
        if (!firstAccount) {
          for (const platformOrId of selectedPost.platforms) {
            const accountsForPlatform = socialAccounts.filter(acc => acc.platform === platformOrId && acc.isActive)
            if (accountsForPlatform.length > 0) {
              firstAccount = accountsForPlatform[0]
              break
            }
          }
        }
        
        // Set the first account as selected, or first platform if no accounts found
        const defaultSelection = firstAccount?.id || selectedPost.platforms[0] || null
        if (defaultSelection) {
          setSelectedPlatformForView(prev => {
            const newMap = new Map(prev)
            newMap.set(selectedPost.id, defaultSelection)
            return newMap
          })
        }
        
        // Check if there are text suggestions - if so, use editable text (includes proposed changes)
        // Otherwise use platform-specific text if available, or default text
        // But don't overwrite if we're currently applying changes to this post
        if (!applyingChangesRef.current.has(selectedPost.id)) {
          const editableText = buildEditableText(selectedPost.id)
          const postText = getPostText(selectedPost)
          // If we just applied changes, use the saved text instead
          const appliedText = appliedChangesTextRef.current.get(selectedPost.id)
          const textToSet = appliedText || editableText || postText
          setEditContent(textToSet)
        }
        setKeptMediaUrls(selectedPost.content.mediaUrls || [])
        setNewMediaFiles([])
        setIsSaved(false)
        
        // Normalize platforms: convert platform names to account IDs
        const normalizedPlatforms: string[] = []
        const accountIdSet = new Set<string>()
        
        selectedPost.platforms.forEach(platformOrId => {
          const accountById = socialAccounts.find(account => account.id === platformOrId && account.isActive)
          if (accountById) {
            if (!accountIdSet.has(accountById.id)) {
              normalizedPlatforms.push(accountById.id)
              accountIdSet.add(accountById.id)
            }
          } else {
            const accountsForPlatform = socialAccounts.filter(account => account.platform === platformOrId && account.isActive)
            accountsForPlatform.forEach(account => {
              if (!accountIdSet.has(account.id)) {
                normalizedPlatforms.push(account.id)
                accountIdSet.add(account.id)
              }
            })
          }
        })
        
        setEditPlatforms(normalizedPlatforms)
        setShowAvailablePlatforms(false)
        setSelectedAvailablePlatforms([])
        
        const date = new Date(selectedPost.scheduledFor)
        // Format date in local timezone to avoid timezone issues
        const year = date.getFullYear()
        const month = String(date.getMonth() + 1).padStart(2, '0')
        const day = String(date.getDate()).padStart(2, '0')
        const dateStr = `${year}-${month}-${day}`
        const timeStr = date.toTimeString().slice(0, 5)
        
        setEditDate(dateStr)
        setEditTime(timeStr)
      } else if (editingPost?.id === selectedPost.id) {
        // Same post ID but data might have changed (e.g., after autosave refresh)
        // Only update if mediaUrls actually changed to prevent unnecessary re-renders
        // This helps preserve image prerender state
        // Note: Compare arrays preserving order to detect reordering
        const currentMediaUrls = keptMediaUrls.join(',')
        const refreshedMediaUrls = (selectedPost.content.mediaUrls || []).join(',')

        // Only sync if URLs changed (including order changes) and no local uploads are pending
        // Don't reset if we have more URLs locally (indicating we just uploaded new files)
        // Don't reset if we're currently uploading or saving media
        const refreshedUrlsArray = (selectedPost.content.mediaUrls || [])
        const hasMoreLocalUrls = keptMediaUrls.length > refreshedUrlsArray.length
        
        if (currentMediaUrls !== refreshedMediaUrls && newMediaFiles.length === 0 && !hasMoreLocalUrls && !isUploadingMediaRef.current && !isSavingMediaRef.current) {
          // Update keptMediaUrls without updating editingPost to minimize re-renders
          // Only update editingPost if other fields changed significantly
          setKeptMediaUrls(selectedPost.content.mediaUrls || [])
          
          // Only update editingPost if content text changed (not just mediaUrls)
          // But don't overwrite if we're currently applying changes to this post
          if (!applyingChangesRef.current.has(selectedPost.id)) {
            const postText = getPostText(selectedPost)
            // If we just applied changes, use the saved text instead of the post text
            // This prevents the useEffect from overwriting our applied changes
            const appliedText = appliedChangesTextRef.current.get(selectedPost.id)
            
            // Always prefer applied text if it exists, even if it matches postText
            // This ensures we don't lose applied changes during the transition
            if (appliedText) {
              // We have saved text from applied changes, use it
              if (editContent !== appliedText) {
                setEditingPost(selectedPost)
                setEditContent(appliedText)
              }
              // Don't clear appliedText here - let it be cleared after sync completes
            } else {
              // No applied text, use post text as normal
              const textToCompare = postText
              if (editContent !== textToCompare) {
                setEditingPost(selectedPost)
                setEditContent(textToCompare)
              }
            }
          } else {
            // We're applying changes, ensure editContent matches saved text
            const appliedText = appliedChangesTextRef.current.get(selectedPost.id)
            if (appliedText && editContent !== appliedText) {
              setEditContent(appliedText)
            }
          }
        }
      }
    } else if (!selectedPost) {
      // Clear editing when no post is selected
      setEditingPost(null)
      setIsSaved(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedPost?.id, selectedPost?.content.mediaUrls, socialAccounts.length, reviewDecisionsSerialized])

  // Helper function to consolidate adjacent unchanged chunks
  const consolidateChunks = React.useCallback((chunks: TextChunk[]): TextChunk[] => {
    const consolidated: TextChunk[] = []
    for (let i = 0; i < chunks.length; i++) {
      const current = chunks[i]
      const last = consolidated[consolidated.length - 1]
      
      // Merge adjacent unchanged chunks by creating a new merged chunk
      if (last && last.type === 'unchanged' && current.type === 'unchanged') {
        // Chunks already include delimiters, so just concatenate
        // Only add spacing if there's a gap (no whitespace on either side)
        let spacing = ''
        if (!/\s$/.test(last.text) && !/^\s/.test(current.text)) {
          spacing = addSpacingBetweenChunks(last.text, current.text)
        }
        // Replace the last chunk with a merged version
        consolidated[consolidated.length - 1] = {
          ...last,
          text: last.text + spacing + current.text
        }
      } else {
        consolidated.push({ ...current })
      }
    }
    return consolidated
  }, [])

  // Helper function to rebuild text from chunks (matches buildEditableText logic)
  // Chunks already include their delimiters (spacing/newlines), so we just concatenate them
  const rebuildTextFromChunks = React.useCallback((chunks: Array<{ type: string; text: string; accepted?: boolean }>) => {
    let rebuiltText = ''
    for (let i = 0; i < chunks.length; i++) {
      const chunk = chunks[i]
      if (chunk.type === 'unchanged') {
        // Chunks already include delimiters, so just concatenate
        // Only add spacing if there's a gap (no whitespace on either side)
        if (i > 0 && rebuiltText && !/\s$/.test(rebuiltText) && !/^\s/.test(chunk.text)) {
          rebuiltText += addSpacingBetweenChunks(rebuiltText, chunk.text)
        }
        rebuiltText += chunk.text
      } else if (chunk.type === 'added') {
        // Include all added chunks (both accepted and pending)
        // Chunks already include delimiters, so just concatenate
        // Only add spacing if there's a gap (no whitespace on either side)
        if (i > 0 && rebuiltText && !/\s$/.test(rebuiltText) && !/^\s/.test(chunk.text)) {
          rebuiltText += addSpacingBetweenChunks(rebuiltText, chunk.text)
        }
        rebuiltText += chunk.text
      }
      // Removed chunks are always excluded
    }
    return rebuiltText
  }, [])

  // Sync editContent when text suggestions are first loaded for the current editing post
  // Accept/discard handlers handle syncing after chunk updates
  React.useEffect(() => {
    if (!editingPost) return
    
    const editableText = buildEditableText(editingPost.id)
    if (editableText !== null && editableText !== '') {
      const originalText = getPostText(editingPost)
      // Only sync if editContent matches original (suggestions just loaded)
      // This ensures we don't overwrite user edits or interfere with accept/discard operations
      if (editContent === originalText) {
        setEditContent(editableText)
      }
    }
  }, [editingPost?.id, textSuggestionsSerialized, buildEditableText]) // eslint-disable-line react-hooks/exhaustive-deps

  // Sync editContent when platform selection changes for viewing platform-specific text
  React.useEffect(() => {
    if (!editingPost || !editingPost.platformTexts) return
    
    const selectedValue = selectedPlatformForView.get(editingPost.id)
    if (selectedValue) {
      // Check if it's an account ID or platform key
      const account = socialAccounts.find(acc => acc.id === selectedValue)
      const platformKey = account ? account.platform.toLowerCase() : selectedValue.toLowerCase()
      if (editingPost.platformTexts[platformKey]) {
        const platformText = editingPost.platformTexts[platformKey]
        
        // Always update to platform-specific text when platform selection changes
        // This allows users to switch between platform texts while editing
        setEditContent(platformText)
      }
    }
  }, [selectedPlatformForView, editingPost?.id, editingPost?.platformTexts, buildEditableText]) // eslint-disable-line react-hooks/exhaustive-deps

  // Sync editContent after applying changes and refresh completes
  // This ensures the textarea shows the correct text from the refreshed post
  React.useEffect(() => {
    if (!editingPost) return
    
    // Check if we just applied changes to this post
    const appliedText = appliedChangesTextRef.current.get(editingPost.id)
    if (appliedText && !applyingChangesRef.current.has(editingPost.id)) {
      // Changes have been applied and flag cleared, sync with refreshed post
      const refreshedPost = reviewPosts.find(p => p.id === editingPost.id)
      if (refreshedPost) {
        const refreshedText = getPostText(refreshedPost)
        // Update to match the refreshed post text
        setEditingPost(refreshedPost)
        setEditContent(refreshedText)
        // Clear the stored text
        appliedChangesTextRef.current.delete(editingPost.id)
      }
    }
  }, [reviewPosts, editingPost?.id, getPostText]) // eslint-disable-line react-hooks/exhaustive-deps

  // Check if a post has a review decision
  const getPostReviewDecision = (postId: string): 'approve' | 'draft' | 'discard' | null => {
    return reviewDecisions.get(postId) || null
  }
  
  // Check if a post is marked for approval
  const isPostMarkedForApproval = (postId: string) => {
    return reviewDecisions.get(postId) === 'approve'
  }
  
  // Check if a post is marked to save as draft
  const isPostMarkedAsDraft = (postId: string) => {
    return reviewDecisions.get(postId) === 'draft'
  }
  
  // Check if a post is marked for discard
  const isPostMarkedForDiscard = (postId: string) => {
    return reviewDecisions.get(postId) === 'discard'
  }

  const handleMarkPostForApproval = (postId: string) => {
    const newDecisions = new Map(reviewDecisions)
    newDecisions.set(postId, 'approve')
    setReviewDecisions(newDecisions)
    
    // Clear editing if this post is being edited
    if (editingPost?.id === postId) {
      setEditingPost(null)
    }
    
    // Remove from selected
    const newSelected = new Set(selectedPosts)
    newSelected.delete(postId)
    setSelectedPosts(newSelected)
  }

  const handleMarkPostAsDraft = (postId: string) => {
    const newDecisions = new Map(reviewDecisions)
    newDecisions.set(postId, 'draft')
    setReviewDecisions(newDecisions)
    
    // Clear editing if this post is being edited
    if (editingPost?.id === postId) {
      setEditingPost(null)
    }
    
    // Remove from selected
    const newSelected = new Set(selectedPosts)
    newSelected.delete(postId)
    setSelectedPosts(newSelected)
  }

  const handleMarkPostForDiscard = (postId: string) => {
    // Clear editing if this post is being edited
    if (editingPost?.id === postId) {
      setEditingPost(null)
    }
    
    // Remove from selected
    const newSelected = new Set(selectedPosts)
    newSelected.delete(postId)
    setSelectedPosts(newSelected)
    
    // Mark as discarded in review decisions
    const newDecisions = new Map(reviewDecisions)
    newDecisions.set(postId, 'discard')
    setReviewDecisions(newDecisions)
    
    // Keep the post selected/visible - don't navigate away
    // The post will remain visible with the discarded indicator
    
    toast.success('Post marked as discarded')
  }

  const handleClearDecision = (postId: string) => {
    const newDecisions = new Map(reviewDecisions)
    newDecisions.delete(postId)
    setReviewDecisions(newDecisions)
  }

  // Bulk operations
  const handleApproveAll = () => {
    const pendingPosts = reviewPosts.filter(post => !reviewDecisions.has(post.id))
    if (pendingPosts.length === 0) {
      toast.info('No pending posts to approve')
      return
    }
    
    setBulkActionDialog({ open: true, action: 'approve', count: pendingPosts.length })
  }

  const confirmApproveAll = () => {
    const pendingPosts = reviewPosts.filter(post => !reviewDecisions.has(post.id))
    
    const newDecisions = new Map(reviewDecisions)
    pendingPosts.forEach(post => {
      newDecisions.set(post.id, 'approve')
    })
    setReviewDecisions(newDecisions)
    
    // Clear selected post if it was approved
    if (selectedPostId && pendingPosts.some(p => p.id === selectedPostId)) {
      setSelectedPostId(null)
    }
    
    toast.success(`Approved ${pendingPosts.length} ${pendingPosts.length === 1 ? 'post' : 'posts'}`)
    setBulkActionDialog({ open: false, action: 'approve', count: 0 })
  }

  const handleDiscardAll = () => {
    const pendingPosts = reviewPosts.filter(post => !reviewDecisions.has(post.id))
    if (pendingPosts.length === 0) {
      toast.info('No pending posts to discard')
      return
    }
    
    setBulkActionDialog({ open: true, action: 'discard', count: pendingPosts.length })
  }

  const confirmDiscardAll = () => {
    const pendingPosts = reviewPosts.filter(post => !reviewDecisions.has(post.id))

    // Clear editing if current post is being discarded
    if (editingPost && pendingPosts.some(p => p.id === editingPost.id)) {
      setEditingPost(null)
    }
    
    // Keep the selected post visible even if it's being discarded
    // Don't navigate away - the post will remain visible with the discarded indicator
    
    // Remove from selected posts
    const newSelected = new Set(selectedPosts)
    pendingPosts.forEach(post => newSelected.delete(post.id))
    setSelectedPosts(newSelected)
    
    // Mark all pending posts as discarded
    const newDecisions = new Map(reviewDecisions)
    pendingPosts.forEach(post => {
      newDecisions.set(post.id, 'discard')
    })
    setReviewDecisions(newDecisions)
    
    toast.success(`Marked ${pendingPosts.length} ${pendingPosts.length === 1 ? 'post' : 'posts'} as discarded`)
    setBulkActionDialog({ open: false, action: 'discard', count: 0 })
  }

  // Calculate pending posts count
  const pendingPostsCount = React.useMemo(() => {
    return reviewPosts.filter(post => !reviewDecisions.has(post.id)).length
  }, [reviewPosts, reviewDecisions])

  // Calculate total publications (sum of platforms across all posts)
  const totalPublications = React.useMemo(() => {
    return reviewPosts.reduce((total, post) => {
      return total + (post.platforms?.length || 0)
    }, 0)
  }, [reviewPosts])

  // Calculate metrics for summary scorecards
  const summaryMetrics = React.useMemo(() => {
    const totalPosts = reviewPosts.length
    const approvedPosts = reviewPosts.filter(post => reviewDecisions.get(post.id) === 'approve' || post.status === 'scheduled').length
    const draftPostsCount = draftPosts.length
    const discardedPosts = reviewPosts.filter(post => reviewDecisions.get(post.id) === 'discard').length
    const pendingReview = reviewPosts.filter(post => !reviewDecisions.has(post.id) && post.status === 'draft').length
    
    // Platform distribution
    const platformCounts = new Map<string, number>()
    reviewPosts.forEach(post => {
      post.platforms?.forEach(platformOrId => {
        const account = socialAccounts.find(acc => acc.id === platformOrId || acc.platform === platformOrId)
        const platformName = account?.platform || platformOrId
        platformCounts.set(platformName, (platformCounts.get(platformName) || 0) + 1)
      })
    })
    
    // Date range
    const dates = reviewPosts.map(post => post.scheduledFor.getTime())
    const minDate = dates.length > 0 ? new Date(Math.min(...dates)) : null
    const maxDate = dates.length > 0 ? new Date(Math.max(...dates)) : null
    
    // Calculate days span
    const daysSpan = minDate && maxDate 
      ? Math.ceil((maxDate.getTime() - minDate.getTime()) / (1000 * 60 * 60 * 24)) + 1
      : 0
    
    // Posts with media
    const postsWithMedia = reviewPosts.filter(post => post.content?.mediaUrls && post.content.mediaUrls.length > 0).length
    
    return {
      totalPosts,
      approvedPosts,
      draftPostsCount,
      discardedPosts,
      pendingReview,
      platformCounts: Array.from(platformCounts.entries()).map(([platform, count]) => ({ platform, count })),
      dateRange: { minDate, maxDate, daysSpan },
      postsWithMedia,
      completionRate: totalPosts > 0 ? Math.round((approvedPosts / totalPosts) * 100) : 0
    }
  }, [reviewPosts, reviewDecisions, draftPosts.length, socialAccounts])

  // Add empty draft post
  const handleAddPost = async () => {
    if (!user || !campaign) return

    try {
      // Calculate date to add post at the end of the list
      // Use the last post's date + 1 day, or campaign end date + 1 day, or tomorrow
      let defaultDate: Date
      if (reviewPosts.length > 0) {
        // Get the last post's date and add 1 day
        const lastPost = reviewPosts[reviewPosts.length - 1]
        defaultDate = new Date(lastPost.scheduledFor)
        defaultDate.setDate(defaultDate.getDate() + 1)
        defaultDate.setHours(9, 0, 0, 0)
      } else if (campaign.endDate) {
        // Use campaign end date + 1 day
        defaultDate = new Date(campaign.endDate)
        defaultDate.setDate(defaultDate.getDate() + 1)
        defaultDate.setHours(9, 0, 0, 0)
      } else {
        // Fallback to tomorrow
        defaultDate = new Date(Date.now() + 24 * 60 * 60 * 1000)
        defaultDate.setHours(9, 0, 0, 0)
      }

      const response = await fetch('/api/posts/create', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          userId: user.uid,
          workspaceId,
          campaignId,
          content: { text: '' },
          scheduledFor: defaultDate.toISOString(),
          platforms: [], // No platforms selected
          status: 'draft',
        }),
      })

      if (!response.ok) {
        const errorData = await response.json()
        toast.error(errorData.error || 'Failed to create post')
        return
      }

      const data = await response.json()
      
      // Refresh posts to show the new post in the sidebar
      await refreshPosts()
      
      // Select the newly created post
      setSelectedPostId(data.postId)
      
      toast.success('New post added')
    } catch (error) {
      console.error('Error adding post:', error)
      toast.error('Failed to add post')
    }
  }





  // Helper function to check if two posts have similar content
  const arePostsSimilar = (post1: ScheduledPost, post2: ScheduledPost): boolean => {
    const text1 = (post1.content?.text || '').trim().toLowerCase()
    const text2 = (post2.content?.text || '').trim().toLowerCase()
    
    // If both are empty, consider them similar
    if (!text1 && !text2) return true
    
    // If one is empty and the other isn't, they're not similar
    if (!text1 || !text2) return false
    
    // Calculate similarity using simple word overlap
    const words1 = new Set(text1.split(/\s+/).filter(w => w.length > 2))
    const words2 = new Set(text2.split(/\s+/).filter(w => w.length > 2))
    
    if (words1.size === 0 || words2.size === 0) return false
    
    // Count overlapping words
    let overlap = 0
    words1.forEach(word => {
      if (words2.has(word)) overlap++
    })
    
    // Consider similar if more than 70% of words overlap
    const similarity = overlap / Math.min(words1.size, words2.size)
    return similarity > 0.7
  }

  const handleFinishReview = async () => {
    if (reviewDecisions.size === 0) {
      toast.error('No review decisions to process')
      return
    }

    // Auto-discard similar posts for approved posts that don't have discarded counterparts
    const autoDiscardedPosts = new Set<string>()
    
    // For each approved post, find similar posts without decisions and delete them
    const deletePromises: Promise<void>[] = []
    
    reviewDecisions.forEach((decision, approvedPostId) => {
      if (decision === 'approve') {
        const approvedPost = reviewPosts.find(p => p.id === approvedPostId)
        if (!approvedPost) return
        
        // Find similar posts that don't have a decision
        reviewPosts.forEach(post => {
          // Skip if already has a decision or is the same post
          if (post.id === approvedPostId || reviewDecisions.has(post.id)) return
          
          // Check if posts are similar
          if (arePostsSimilar(approvedPost, post)) {
            // Auto-discard (delete) similar posts that don't have a decision
            autoDiscardedPosts.add(post.id)
            deletePromises.push(
              fetch('/api/posts/delete', {
                method: 'DELETE',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ postId: post.id, userId: user?.uid })
              }).then(response => {
                if (!response.ok) {
                  console.error(`Failed to auto-discard post ${post.id}`)
                }
              }).catch(error => {
                console.error(`Error auto-discarding post ${post.id}:`, error)
              })
            )
          }
        })
      }
    })
    
    // Delete auto-discarded posts
    if (deletePromises.length > 0) {
      await Promise.all(deletePromises)
      await refreshPosts()
      toast.info(`Automatically discarded and removed ${autoDiscardedPosts.size} similar post${autoDiscardedPosts.size === 1 ? '' : 's'}`)
      
      // After auto-discarding, refresh the component state
      // The reviewPosts will be updated on next render, so we'll check again after a brief delay
      await new Promise(resolve => setTimeout(resolve, 300))
    }
    
    // Check unresolved posts (after refresh, reviewPosts should be updated)
    // Filter out posts that were auto-discarded
    const currentReviewPosts = scheduledPosts
      .filter(post => post.campaignId === campaignId && (post.status === 'draft' || post.status === 'scheduled'))
      .sort((a, b) => a.scheduledFor.getTime() - b.scheduledFor.getTime())
    
    const unresolvedPosts = currentReviewPosts.filter(post => 
      !reviewDecisions.has(post.id) && !autoDiscardedPosts.has(post.id)
    )

    if (unresolvedPosts.length > 0) {
      toast.error(`Please resolve all posts before finishing review. ${unresolvedPosts.length} post${unresolvedPosts.length === 1 ? '' : 's'} still need${unresolvedPosts.length === 1 ? 's' : ''} a decision.`)
      return
    }

    // Validate media requirements for posts being approved
    // Use currentReviewPosts which is computed from the latest scheduledPosts
    const mediaValidationErrors: string[] = []

    reviewDecisions.forEach((decision, postId) => {
      if (decision === 'approve') {
        const post = currentReviewPosts.find(p => p.id === postId)
        if (post) {
          // Validate media requirements for each platform
          if (!post.platforms || post.platforms.length === 0) {
            return // Skip if no platforms
          }

          const mediaUrls = post.content?.mediaUrls || []
          const hasMedia = mediaUrls.length > 0

          // Check each platform for media requirements
          for (const platform of post.platforms) {
            if (!platform) continue

            const platformLower = platform.toLowerCase().trim()
            
            // Check if platform requires media
            if (isMediaRequired(platformLower)) {
              const requiredTypes = getRequiredMediaTypes(platformLower)
              const specs = getPlatformSpecs(platformLower)
              
              if (!specs) continue // Skip if platform not found in specs

              if (!hasMedia) {
                // No media at all - check if any type is required
                const displayName = specs.displayName
                const requiredTypesStr = requiredTypes.length > 0 
                  ? requiredTypes.join(' or ')
                  : 'media'
                mediaValidationErrors.push(
                  `Post scheduled for ${new Date(post.scheduledFor).toLocaleDateString()} requires ${requiredTypesStr} for ${displayName}, but no media is attached.`
                )
                continue
              }

              // Check if media type matches requirements
              let hasRequiredMediaType = false
              
              if (requiredTypes.includes('video')) {
                // Platform requires video - check if any media URL is a video
                hasRequiredMediaType = mediaUrls.some(url => {
                  const mediaType = detectMediaTypeFromPath(url)
                  return mediaType === 'video'
                })
              } else if (requiredTypes.includes('image')) {
                // Platform requires image - check if any media URL is an image
                // Note: video can also satisfy image requirement for some platforms
                hasRequiredMediaType = mediaUrls.some(url => {
                  const mediaType = detectMediaTypeFromPath(url)
                  return mediaType === 'image' || mediaType === 'video'
                })
              } else {
                // Platform requires some media but we don't know which type
                hasRequiredMediaType = true // If we have any media, it should be fine
              }

              if (!hasRequiredMediaType) {
                const displayName = specs.displayName
                const requiredTypesStr = requiredTypes.length > 0 
                  ? requiredTypes.join(' or ')
                  : 'media'
                mediaValidationErrors.push(
                  `Post scheduled for ${new Date(post.scheduledFor).toLocaleDateString()} requires ${requiredTypesStr} for ${displayName}, but the attached media does not match this requirement.`
                )
              }
            }
          }
        }
      }
    })

    // If there are media validation errors, show them and prevent approval
    if (mediaValidationErrors.length > 0) {
      toast.error(
        `Cannot approve posts: ${mediaValidationErrors.length} post${mediaValidationErrors.length === 1 ? '' : 's'} missing required media. ${mediaValidationErrors[0]}`
      )
      return
    }

    setIsFinishingReview(true)
    try {
      // Group posts by decision type
      const toApprove: string[] = []
      const toKeepAsDraft: string[] = []
      const toDiscard: string[] = []

      reviewDecisions.forEach((decision, postId) => {
        if (decision === 'approve') {
          toApprove.push(postId)
        } else if (decision === 'draft') {
          toKeepAsDraft.push(postId)
        } else if (decision === 'discard') {
          toDiscard.push(postId)
        }
      })

      const response = await fetch('/api/posts/finish-review', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          toApprove,
          toKeepAsDraft,
          toDiscard,
          userId: user?.uid
        })
      })

      const data = await response.json()

      if (response.ok && data.success) {
        // Clear saved decisions from localStorage
        localStorage.removeItem(storageKey)
        
        // Reset the initial load flag so new decisions can be loaded if needed
        hasLoadedInitialDecisions.current = false
        
        // Refresh posts and campaigns to show updated status
        await refreshPosts()
        await refreshData()
        
        // Show success message
        toast.success(data.message || 'Review completed successfully')
        
        // Redirect to campaign overview page
        router.push(`/workspace/${workspaceId}/campaigns/${campaignId}`)
      } else {
        toast.error(data.error || 'Failed to finish review')
      }
    } catch (error) {
      console.error('Error finishing review:', error)
      toast.error('Failed to finish review')
    } finally {
      setIsFinishingReview(false)
    }
  }


  // Handle sidebar post selection
  const handlePostSelect = (postId: string | null) => {
    setSelectedPostId(postId)
    if (postId) {
      setCurrentView('post')
    }
  }

  // Handle calendar selection
  const handleCalendarSelect = () => {
    setSelectedPostId(null)
    setCurrentView('calendar')
  }

  // Handle view change from sidebar
  const handleViewChange = (view: 'summary' | 'calendar' | 'post') => {
    setCurrentView(view)
    if (view === 'calendar') {
      setSelectedPostId(null)
    }
  }

  // Early returns - must come AFTER all hooks to prevent hook count mismatch
  if (!campaign || !currentWorkspace) {
    return (
      <div className="flex items-center justify-center h-full">
        <BrandedLoading />
      </div>
    )
  }

  // If review is already completed, show loading while redirecting
  if (campaign.reviewCompletedAt) {
    return (
      <div className="flex items-center justify-center h-full">
        <BrandedLoading />
      </div>
    )
  }

  if (reviewPosts.length === 0) {
    return (
      <div className="flex-1 overflow-auto bg-palette-cream">
        <div className="max-w-7xl mx-auto p-6 md:p-8">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => router.push(`/workspace/${workspaceId}/campaigns/${campaignId}`)}
            className="mb-4 text-palette-navy hover:bg-palette-gold/10"
          >
            <ArrowLeft className="h-4 w-4 mr-2" />
            Back to Campaign
          </Button>

          <Card className="border-gray-300 bg-white">
            <CardContent className="flex flex-col items-center justify-center py-12">
              <div className="w-16 h-16 bg-green-50 rounded-full flex items-center justify-center mb-4">
                <CheckCircle2 className="h-8 w-8 text-green-600" />
              </div>
              <h3 className="text-lg font-semibold text-palette-navy mb-2">
                No posts to review
              </h3>
              <p className="text-palette-navy/60 text-sm text-center max-w-sm mb-6">
                There are no draft or scheduled posts for this campaign yet.
              </p>
              <Button 
                className="bg-palette-gold hover:bg-palette-gold/90 text-palette-navy"
                onClick={() => router.push(`/workspace/${workspaceId}/campaigns/${campaignId}`)}
              >
                View Campaign
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
    )
  }

  return (
    <div className="flex-1 overflow-hidden bg-palette-cream flex flex-col md:flex-row h-full">
      {/* Sidebar - Always visible */}
      <div className="w-full md:w-[320px] flex-shrink-0 h-full overflow-hidden">
        <CampaignPostsSidebar
          posts={reviewPosts}
          selectedPostId={selectedPostId}
          onPostSelect={handlePostSelect}
          onCalendarSelect={handleCalendarSelect}
          showCalendar={true}
          reviewDecisions={reviewDecisions}
          title="Review & Approve"
          subtitle={`${campaign?.name || 'Campaign'} • ${reviewPosts.length} posts`}
          totalDraftPosts={draftPosts.length}
          onBack={() => router.push(`/workspace/${workspaceId}/campaigns/${campaignId}`)}
          backLabel="Back to Campaign"
          onApproveAll={handleApproveAll}
          onDiscardAll={handleDiscardAll}
          pendingPostsCount={pendingPostsCount}
          onAddPost={handleAddPost}
          showNavigation={true}
          currentView={currentView}
          onViewChange={handleViewChange}
          totalPublications={totalPublications}
        />
      </div>

      {/* Main Content */}
      <div className="flex-1 overflow-auto h-full">
      <div className="max-w-7xl mx-auto p-6 md:p-8">
        {/* Summary View */}
        {currentView === 'summary' && (
          <div className="space-y-6">
              {/* High-Level Scorecards */}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                {/* Total Posts */}
                <Card className="bg-white border border-gray-300">
                  <CardContent className="p-6">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-sm text-gray-600 mb-1">Total Posts</p>
                        <p className="text-3xl font-bold text-palette-navy">{summaryMetrics.totalPosts}</p>
                      </div>
                      <div className="p-3 bg-blue-100 rounded-lg">
                        <FileText className="h-6 w-6 text-blue-600" />
                      </div>
                    </div>
                  </CardContent>
                </Card>

                {/* Approved Posts */}
                <Card className="bg-white border border-gray-300">
                  <CardContent className="p-6">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-sm text-gray-600 mb-1">Approved</p>
                        <p className="text-3xl font-bold text-green-600">{summaryMetrics.approvedPosts}</p>
                        <p className="text-xs text-gray-500 mt-1">{summaryMetrics.completionRate}% complete</p>
                      </div>
                      <div className="p-3 bg-green-100 rounded-lg">
                        <CheckCircle2 className="h-6 w-6 text-green-600" />
                      </div>
                    </div>
                  </CardContent>
                </Card>

                {/* Pending Review */}
                <Card className="bg-white border border-gray-300">
                  <CardContent className="p-6">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-sm text-gray-600 mb-1">Pending Review</p>
                        <p className="text-3xl font-bold text-amber-600">{summaryMetrics.pendingReview}</p>
                        <p className="text-xs text-gray-500 mt-1">{summaryMetrics.draftPostsCount} drafts</p>
                      </div>
                      <div className="p-3 bg-amber-100 rounded-lg">
                        <Clock className="h-6 w-6 text-amber-600" />
                      </div>
                    </div>
                  </CardContent>
                </Card>

                {/* Discarded Posts */}
                <Card className="bg-white border border-gray-300">
                  <CardContent className="p-6">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-sm text-gray-600 mb-1">Discarded</p>
                        <p className="text-3xl font-bold text-red-600">{summaryMetrics.discardedPosts}</p>
                      </div>
                      <div className="p-3 bg-red-100 rounded-lg">
                        <XCircle className="h-6 w-6 text-red-600" />
                      </div>
                    </div>
                  </CardContent>
                </Card>
              </div>

              {/* Additional Metrics Row */}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {/* Date Range */}
                <Card className="bg-white border border-gray-300">
                  <CardContent className="p-6">
                    <div className="flex items-center justify-between mb-4">
                      <div className="flex items-center gap-2">
                        <CalendarIcon className="h-5 w-5 text-gray-600" />
                        <p className="text-sm font-semibold text-gray-700">Date Range</p>
                      </div>
                    </div>
                    {summaryMetrics.dateRange.minDate && summaryMetrics.dateRange.maxDate ? (
                      <div>
                        <p className="text-lg font-bold text-palette-navy">
                          {summaryMetrics.dateRange.minDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} - {summaryMetrics.dateRange.maxDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                        </p>
                        <p className="text-sm text-gray-500 mt-1">{summaryMetrics.dateRange.daysSpan} day{summaryMetrics.dateRange.daysSpan !== 1 ? 's' : ''}</p>
                      </div>
                    ) : (
                      <p className="text-sm text-gray-500">No dates scheduled</p>
                    )}
                  </CardContent>
                </Card>

                {/* Posts with Media */}
                <Card className="bg-white border border-gray-300">
                  <CardContent className="p-6">
                    <div className="flex items-center justify-between mb-4">
                      <div className="flex items-center gap-2">
                        <ImageIcon className="h-5 w-5 text-gray-600" />
                        <p className="text-sm font-semibold text-gray-700">Posts with Media</p>
                      </div>
                    </div>
                    <p className="text-3xl font-bold text-palette-navy">{summaryMetrics.postsWithMedia}</p>
                    <p className="text-sm text-gray-500 mt-1">
                      {summaryMetrics.totalPosts > 0 
                        ? Math.round((summaryMetrics.postsWithMedia / summaryMetrics.totalPosts) * 100) 
                        : 0}% of total
                    </p>
                  </CardContent>
                </Card>

                {/* Platform Distribution */}
                <Card className="bg-white border border-gray-300">
                  <CardContent className="p-6">
                    <div className="flex items-center justify-between mb-4">
                      <div className="flex items-center gap-2">
                        <Users className="h-5 w-5 text-gray-600" />
                        <p className="text-sm font-semibold text-gray-700">Platforms</p>
                      </div>
                    </div>
                    {summaryMetrics.platformCounts.length > 0 ? (
                      <div className="space-y-2">
                        {summaryMetrics.platformCounts.slice(0, 3).map(({ platform, count }) => (
                          <div key={platform} className="flex items-center justify-between">
                            <span className="text-sm text-gray-600 capitalize">{platform}</span>
                            <span className="text-sm font-semibold text-palette-navy">{count}</span>
                          </div>
                        ))}
                        {summaryMetrics.platformCounts.length > 3 && (
                          <p className="text-xs text-gray-500 mt-2">
                            +{summaryMetrics.platformCounts.length - 3} more platform{summaryMetrics.platformCounts.length - 3 !== 1 ? 's' : ''}
                          </p>
                        )}
                      </div>
                    ) : (
                      <p className="text-sm text-gray-500">No platforms assigned</p>
                    )}
                  </CardContent>
                </Card>
              </div>

              {/* Campaign Info */}
              {campaign && (
                <Card className="bg-white border border-gray-300">
                  <CardHeader>
                    <CardTitle className="text-lg font-semibold text-palette-navy">Campaign Details</CardTitle>
                  </CardHeader>
                  <CardContent className="pt-0">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <p className="text-sm text-gray-600 mb-1">Campaign Name</p>
                        <p className="text-base font-medium text-palette-navy">{campaign.name}</p>
                      </div>
                      {campaign.description && (
                        <div>
                          <p className="text-sm text-gray-600 mb-1">Description</p>
                          <p className="text-base text-gray-700">{campaign.description}</p>
                        </div>
                      )}
                      {campaign.startDate && (
                        <div>
                          <p className="text-sm text-gray-600 mb-1">Start Date</p>
                          <p className="text-base text-gray-700">
                            {new Date(campaign.startDate).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}
                          </p>
                        </div>
                      )}
                      {campaign.endDate && (
                        <div>
                          <p className="text-sm text-gray-600 mb-1">End Date</p>
                          <p className="text-base text-gray-700">
                            {new Date(campaign.endDate).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}
                          </p>
                        </div>
                      )}
                    </div>
                  </CardContent>
                </Card>
              )}
            </div>
        )}

        {/* Calendar or Post View */}
        {(currentView === 'calendar' || currentView === 'post') && (
          <>
            {/* Show Calendar or Selected Post */}
        {selectedPostId === null ? (
          /* Calendar View */
          <div className="mb-6 w-full">
            <ScheduleOverviewCalendar 
              posts={scheduledPosts} 
              campaigns={campaigns}
              campaignId={campaignId}
              onOpenPost={(p) => {
                setSelectedPostForPreview(p)
                // Also select the post in sidebar
                const postIndex = reviewPosts.findIndex(post => post.id === p.id)
                if (postIndex >= 0) {
                  handlePostSelect(p.id)
                }
              }}
              className="mt-6 mb-6" 
            />
          </div>
        ) : selectedPost ? (
          /* Single Post View */
          <div className="mb-6 -mr-6 md:-mr-8 lg:-mr-12">
            {(() => {
              const post = selectedPost
            const decision = getPostReviewDecision(post.id)
            const isMarkedForApproval = isPostMarkedForApproval(post.id)
            const isMarkedAsDraft = isPostMarkedAsDraft(post.id)
            const isMarkedForDiscard = isPostMarkedForDiscard(post.id)
            
            // When in preview mode, show just the previews without card wrapper
            if (previewMode) {
              return (
                  <div className="relative min-h-[600px]">
                  <div className="flex justify-center">
                    {renderSingleMobilePreview(post)}
                  </div>
                  </div>
              )
            }
            
            // Default: Two-column layout with post card on left and preview on right
            return (
              <div className={`flex gap-8 items-end ${previewVisible ? 'justify-between' : ''}`}>
                {/* Left Column: Post Card */}
                <div className={`transition-all duration-300 -ml-16 md:-ml-24 relative ${
                  previewVisible
                    ? 'flex-1 min-w-0 flex-shrink-0 max-w-4xl'
                    : 'flex-1 min-w-0 w-full'
                }`}>
                  {/* Toggle Button - Only right chevron to hide/show preview */}
                  {previewVisible ? (
                    <div className="hidden lg:flex items-center justify-center absolute right-0 top-1/2 -translate-y-1/2 translate-x-1/2 z-20">
                      <div className="relative h-10 w-10 rounded-full bg-white border-gray-300 shadow-lg overflow-hidden">
                        <button
                          onClick={() => setPreviewVisible(false)}
                          className="w-full h-full hover:bg-gray-50 transition-colors flex items-center justify-center"
                          aria-label="Hide preview"
                          title="Hide preview"
                        >
                          <ChevronRight className="h-5 w-5 text-gray-700" />
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="hidden lg:flex items-center justify-center absolute right-0 top-1/2 -translate-y-1/2 translate-x-1/2 z-20">
                      <div className="relative h-10 w-10 rounded-full bg-white border-gray-300 shadow-lg overflow-hidden">
                        <button
                          onClick={() => setPreviewVisible(true)}
                          className="w-full h-full hover:bg-gray-50 transition-colors flex items-center justify-center"
                          aria-label="Show preview"
                          title="Show preview"
                        >
                          <ChevronLeft className="h-5 w-5 text-gray-700" />
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="transition-all relative flex flex-col">
                <div className="py-4">
                  <div className="flex items-start gap-4">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2 mb-3">
                        <div className="flex items-center gap-2">
                          {/* Date - Show calendar dropdown when editing, otherwise show chip */}
                          {editingPost?.id === post.id ? (
                            <Popover>
                              <PopoverTrigger asChild>
                                <Button
                                  variant="outline"
                                  className="flex items-center gap-2 text-sm font-semibold rounded-lg px-4 py-2 h-auto border-2 bg-white text-palette-navy border-gray-300 hover:bg-gray-50 hover:border-gray-400 hover:shadow-sm"
                                >
                                  <Calendar className="h-4 w-4 text-gray-600" />
                                  <span>
                                    {editDate ? new Date(editDate).toLocaleDateString('en-US', { 
                                      weekday: 'short',
                                      month: 'short', 
                                      day: 'numeric',
                                      year: 'numeric'
                                    }) : 'Select date'}
                                  </span>
                                </Button>
                              </PopoverTrigger>
                              <PopoverContent className="w-auto p-0 bg-white border border-gray-200" align="start">
                                <CalendarComponent
                                  mode="single"
                                  selected={editDate ? new Date(editDate + 'T00:00:00') : undefined}
                                  onSelect={(date) => {
                                    if (date) {
                                      // Format date in local timezone to avoid timezone issues
                                      const year = date.getFullYear()
                                      const month = String(date.getMonth() + 1).padStart(2, '0')
                                      const day = String(date.getDate()).padStart(2, '0')
                                      const dateStr = `${year}-${month}-${day}`
                                      setEditDate(dateStr)
                                    }
                                  }}
                                  disabled={(date) => {
                                    const today = new Date()
                                    today.setHours(0, 0, 0, 0)
                                    const compareDate = new Date(date)
                                    compareDate.setHours(0, 0, 0, 0)
                                    return compareDate < today
                                  }}
                                  initialFocus
                                  className="rounded-md border-0 bg-white"
                                />
                              </PopoverContent>
                            </Popover>
                          ) : (
                            <Popover>
                              <PopoverTrigger asChild>
                                <Button
                                  variant="outline"
                                  className="flex items-center gap-2 text-sm rounded-lg px-3 py-1.5 h-auto bg-white text-gray-700 border border-gray-200 shadow-sm hover:shadow-md transition-shadow"
                                >
                                  <Calendar className="h-4 w-4 text-gray-500" />
                                  <span className="font-medium">
                                    {post.scheduledFor.toLocaleDateString('en-US', { 
                                      weekday: 'short',
                                      month: 'short', 
                                      day: 'numeric',
                                      year: 'numeric'
                                    })}
                                  </span>
                                </Button>
                              </PopoverTrigger>
                              <PopoverContent className="w-auto p-0 bg-white border border-gray-200" align="start">
                                <CalendarComponent
                                  mode="single"
                                  selected={new Date(post.scheduledFor)}
                                  onSelect={(date) => {
                                    if (date) {
                                      const currentTime = new Date(post.scheduledFor).toTimeString().slice(0, 5)
                                      // Format date in local timezone to avoid timezone issues
                                      const year = date.getFullYear()
                                      const month = String(date.getMonth() + 1).padStart(2, '0')
                                      const day = String(date.getDate()).padStart(2, '0')
                                      const dateStr = `${year}-${month}-${day}`
                                      handleDateTimeUpdate(post.id, dateStr, currentTime)
                                    }
                                  }}
                                  disabled={(date) => {
                                    const today = new Date()
                                    today.setHours(0, 0, 0, 0)
                                    const compareDate = new Date(date)
                                    compareDate.setHours(0, 0, 0, 0)
                                    return compareDate < today
                                  }}
                                  initialFocus
                                  className="rounded-md border-0 bg-white"
                                />
                              </PopoverContent>
                            </Popover>
                          )}

                          {/* Time - Show select dropdown when editing, otherwise show chip */}
                          {editingPost?.id === post.id ? (
                            <Select
                              value={editTime}
                              onValueChange={(value) => setEditTime(value)}
                            >
                              <SelectTrigger className="flex items-center gap-2 text-sm font-semibold rounded-lg px-4 py-2 h-auto border-2 bg-white text-palette-navy border-gray-300 hover:bg-gray-50 hover:border-gray-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 transition-all">
                                <Clock className="h-4 w-4 text-gray-600" />
                                <SelectValue placeholder="Select time" />
                              </SelectTrigger>
                              <SelectContent className="max-h-[300px]">
                                {Array.from({ length: 24 }, (_, hour) => 
                                  Array.from({ length: 4 }, (_, quarter) => {
                                    const minutes = quarter * 15
                                    const timeValue = `${hour.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}`
                                    const displayTime = new Date(`2000-01-01T${timeValue}`).toLocaleTimeString('en-US', { 
                                      hour: '2-digit', 
                                      minute: '2-digit',
                                      hour12: true
                                    })
                                    return (
                                      <SelectItem key={timeValue} value={timeValue}>
                                        {displayTime}
                                      </SelectItem>
                                    )
                                  })
                                )}
                              </SelectContent>
                            </Select>
                          ) : (
                            <Select
                              value={new Date(post.scheduledFor).toTimeString().slice(0, 5)}
                              onValueChange={(value) => {
                                if (value) {
                                  const currentDate = new Date(post.scheduledFor).toISOString().split('T')[0]
                                  handleDateTimeUpdate(post.id, currentDate, value)
                                }
                              }}
                            >
                              <SelectTrigger className="flex items-center gap-2 text-sm rounded-lg px-3 py-1.5 h-auto bg-white text-gray-700 border border-gray-200 shadow-sm hover:shadow-md transition-shadow">
                                <Clock className="h-4 w-4 text-gray-500" />
                                <SelectValue className="font-medium" />
                              </SelectTrigger>
                              <SelectContent className="max-h-[300px]">
                                {Array.from({ length: 24 }, (_, hour) => 
                                  Array.from({ length: 4 }, (_, quarter) => {
                                    const minutes = quarter * 15
                                    const timeValue = `${hour.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}`
                                    const displayTime = new Date(`2000-01-01T${timeValue}`).toLocaleTimeString('en-US', { 
                                      hour: '2-digit', 
                                      minute: '2-digit',
                                      hour12: true
                                    })
                                    return (
                                      <SelectItem key={timeValue} value={timeValue}>
                                        {displayTime}
                                      </SelectItem>
                                    )
                                  })
                                )}
                              </SelectContent>
                            </Select>
                          )}
                        </div>

                        {/* Action bars - aligned to right */}
                        <div className="flex items-center gap-2">
                          {/* Decision status and Clear button */}
                          {decision && (
                            <div className="flex items-center gap-2 px-3 py-1.5 rounded-full text-sm font-medium">
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => handleClearDecision(post.id)}
                                className="h-6 px-2 text-xs hover:bg-gray-200"
                              >
                                Clear
                              </Button>
                              {isMarkedForApproval && (
                                <span className="text-green-700 bg-green-100 px-2 py-1 rounded-full">
                                  ✓ Marked for Approval
                                </span>
                              )}
                              {isMarkedAsDraft && (
                                <span className="text-blue-700 bg-blue-100 px-2 py-1 rounded-full">
                                  📝 Save as Draft
                                </span>
                              )}
                              {isMarkedForDiscard && (
                                <span className="text-red-700 bg-red-100 px-2 py-1 rounded-full">
                                  🗑️ Marked for Discard
                                </span>
                              )}
                            </div>
                          )}
                          
                          {/* Decision buttons - only show when no decision has been made */}
                          <TooltipProvider delayDuration={300}>
                            {!decision && (
                              <>
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <Button
                                      size="icon"
                                      onClick={() => handleMarkPostForDiscard(post.id)}
                                      className={`h-9 w-9 ${
                                        isMarkedForDiscard 
                                          ? 'bg-red-700 hover:bg-red-800' 
                                          : 'bg-red-600 hover:bg-red-700'
                                      } text-white`}
                                    >
                                      <XCircle className="h-5 w-5" />
                                    </Button>
                                  </TooltipTrigger>
                                  <TooltipContent className="bg-gray-800 text-white">
                                    <p>Discard</p>
                                  </TooltipContent>
                                </Tooltip>
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <Button
                                      size="icon"
                                      onClick={() => handleMarkPostAsDraft(post.id)}
                                      className={`h-9 w-9 ${
                                        isMarkedAsDraft 
                                          ? 'bg-blue-700 hover:bg-blue-800' 
                                          : 'bg-blue-600 hover:bg-blue-700'
                                      } text-white`}
                                    >
                                      <FileText className="h-5 w-5" />
                                    </Button>
                                  </TooltipTrigger>
                                  <TooltipContent className="bg-gray-800 text-white">
                                    <p>Save as draft</p>
                                  </TooltipContent>
                                </Tooltip>
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <Button
                                      size="icon"
                                      onClick={() => handleMarkPostForApproval(post.id)}
                                      className={`h-9 w-9 ${
                                        isMarkedForApproval 
                                          ? 'bg-green-700 hover:bg-green-800' 
                                          : 'bg-green-600 hover:bg-green-700'
                                      } text-white`}
                                    >
                                      <CheckCircle2 className="h-5 w-5" />
                                    </Button>
                                  </TooltipTrigger>
                                  <TooltipContent className="bg-gray-800 text-white">
                                    <p>Approve</p>
                                  </TooltipContent>
                                </Tooltip>
                              </>
                            )}
                            {/* Theme toggle - always visible */}
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <Button
                                  size="icon"
                                  onClick={() => setPreviewTheme(prev => prev === 'light' ? 'dark' : 'light')}
                                  className="h-9 w-9 bg-gray-600 hover:bg-gray-700 text-white"
                                >
                                  {previewTheme === 'light' ? (
                                    <Moon className="h-5 w-5" />
                                  ) : (
                                    <Sun className="h-5 w-5" />
                                  )}
                                </Button>
                              </TooltipTrigger>
                              <TooltipContent className="bg-gray-800 text-white">
                                <p>{previewTheme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}</p>
                              </TooltipContent>
                            </Tooltip>
                          </TooltipProvider>
                        </div>
                      </div>
                      
                      {/* Plan Specifications Labels - Below Date/Time */}
                      {(() => {
                        const planDetails = getPostPlanDetails(post)
                        if (!planDetails) return null
                        
                          const labels: string[] = []
                          if (planDetails.primaryPurpose) {
                            const purpose = Array.isArray(planDetails.primaryPurpose) ? planDetails.primaryPurpose[0] : planDetails.primaryPurpose
                            if (purpose) labels.push(purpose)
                          }
                          if (planDetails.postStructure) {
                            const structure = Array.isArray(planDetails.postStructure) ? planDetails.postStructure[0] : planDetails.postStructure
                            if (structure) labels.push(structure)
                          }
                          if (planDetails.theme) {
                            const theme = Array.isArray(planDetails.theme) ? planDetails.theme[0] : planDetails.theme
                            if (theme) labels.push(theme)
                          }
                          if (planDetails.toneOfVoice) {
                            const tone = Array.isArray(planDetails.toneOfVoice) ? planDetails.toneOfVoice[0] : planDetails.toneOfVoice
                            if (tone) labels.push(tone)
                          }
                          
                          if (labels.length === 0) return null
                        
                        return (
                          <div className="flex flex-wrap gap-2 mb-3">
                              {labels.map((label, idx) => (
                                <span
                                  key={idx}
                                  className="text-xs px-3 py-1 rounded-lg bg-gradient-to-br from-palette-gold/15 to-palette-gold/10 text-palette-navy border border-palette-gold/30 shadow-sm hover:shadow-md transition-shadow font-medium"
                                >
                                  {label}
                                    </span>
                              ))}
                          </div>
                        )
                      })()}
                      
                      {/* Platform Selection - Above Post Text Box */}
                      <div className="mb-3">
                        {editingPost?.id === post.id ? (
                          <div className="space-y-3">
                            {/* Platform editing controls */}
                            <div className="flex flex-wrap gap-2 items-center justify-between">
                              <div className="flex flex-wrap gap-2 items-center">
                                {(() => {
                                  // Group accounts by platform
                                  const accountsByPlatform = new Map<string, Array<{ account: SocialAccount, platformOrId: string }>>()
                                  
                                  editPlatforms.forEach((platformOrId) => {
                                    const account = socialAccounts.find(acc => acc.id === platformOrId || acc.platform === platformOrId)
                                    if (!account) return
                                    
                                    const platformKey = account.platform.toLowerCase()
                                    if (!accountsByPlatform.has(platformKey)) {
                                      accountsByPlatform.set(platformKey, [])
                                    }
                                    accountsByPlatform.get(platformKey)!.push({ account, platformOrId })
                                  })
                                  
                                  // Check if post has platform-specific texts
                                  const hasPlatformTexts = post.platformTexts && Object.keys(post.platformTexts).length > 0
                                  const platformNames = hasPlatformTexts ? Object.keys(post.platformTexts || {}) : []
                                  const selectedValue = selectedPlatformForView.get(post.id)
                                  
                                  // Get default selection (first account, prioritizing those with text)
                                  let defaultSelection: string | null = null
                                  const allAccountsList = Array.from(accountsByPlatform.values()).flat()
                                  if (hasPlatformTexts && platformNames.length > 0) {
                                    const firstAccountWithText = allAccountsList
                                      .find(({ account }) => platformNames.includes(account.platform.toLowerCase()))
                                    defaultSelection = firstAccountWithText?.account.id || null
                                  }
                                  // If no account with text, use first account
                                  if (!defaultSelection && allAccountsList.length > 0) {
                                    defaultSelection = allAccountsList[0].account.id
                                  }
                                  
                                  return Array.from(accountsByPlatform.entries()).map(([platformKey, accounts]) => (
                                    <div key={platformKey} className="flex items-center gap-1">
                                      {accounts.map(({ account, platformOrId }) => {
                                        const hasTextForPlatform = hasPlatformTexts && platformNames.includes(platformKey)
                                        const isSelectedForView = selectedValue === account.id || 
                                          (!selectedValue && account.id === defaultSelection)
                                        
                                        return (
                                          <div key={account.id} className="relative group">
                                            <button
                                              type="button"
                                              onClick={(e) => {
                                                e.preventDefault()
                                                e.stopPropagation()
                                                // Allow selection for all accounts (will show base text if no platform-specific text)
                                                setSelectedPlatformForView(prev => {
                                                  const newMap = new Map(prev)
                                                  newMap.set(post.id, account.id)
                                                  return newMap
                                                })
                                              }}
                                              className={cn(
                                                "relative transition-all rounded-lg p-1 cursor-pointer",
                                                isSelectedForView
                                                  ? "ring-2 ring-palette-gold shadow-md scale-105 bg-palette-gold/10"
                                                  : "opacity-70 hover:opacity-100"
                                              )}
                                              title={hasTextForPlatform 
                                                ? `View ${account.platform} optimized text for ${account.accountName || account.platform}` 
                                                : `View base post text for ${account.accountName || account.platform}`}
                                            >
                                              <div style={{ pointerEvents: 'none' }}>
                                                <ConnectedSocialAccount
                                                  account={account}
                                                  size="sm"
                                                  showConnectedDate={false}
                                                  hideAccountInfo={true}
                                                  selectable={false}
                                                />
                                              </div>
                                            </button>
                                            <button
                                              onClick={(e) => {
                                                e.preventDefault()
                                                e.stopPropagation()
                                                setEditPlatforms(prev => prev.filter(p => p !== platformOrId && p !== account.platform))
                                              }}
                                              className="absolute -top-1 -right-1 w-4 h-4 bg-red-500 text-white rounded-full flex items-center justify-center text-xs opacity-0 group-hover:opacity-100 transition-opacity z-10"
                                              title="Remove platform"
                                            >
                                              ×
                                            </button>
                                          </div>
                                        )
                                      })}
                                    </div>
                                  ))
                                })()}
                              
                            {/* Show available platforms when toggled */}
                              {showAvailablePlatforms && (() => {
                                const availableAccounts = socialAccounts.filter(account => {
                                  if (editPlatforms.includes(account.id)) {
                                    return false
                                  }
                                  if (editPlatforms.includes(account.platform)) {
                                    return false
                                  }
                                  return true
                                })
                                
                                if (availableAccounts.length === 0) {
                                  return null
                                }
                                
                                return (
                                  <TooltipProvider key={`platform-tooltips-${editingPost?.id || 'none'}`}>
                                    {availableAccounts.map((account) => {
                                      const isSelected = editPlatforms.includes(account.id) || selectedAvailablePlatforms.includes(account.id)
                                      const validation = canSelectPlatform(account.platform, keptMediaUrls, newMediaFiles)
                                      const isDisabled = !validation.canSelect && !isSelected
                                      
                                      return (
                                        <Tooltip key={account.id}>
                                          <TooltipTrigger asChild>
                                            <button
                                              onClick={() => {
                                                if (isSelected) {
                                                  setEditPlatforms(prev => prev.filter(p => p !== account.id && p !== account.platform))
                                                  setSelectedAvailablePlatforms(prev => prev.filter(p => p !== account.id))
                                                } else {
                                                  // Check validation before adding
                                                  const checkValidation = canSelectPlatform(account.platform, keptMediaUrls, newMediaFiles)
                                                  if (!checkValidation.canSelect) {
                                                    toast.error(checkValidation.reason || `Cannot select ${account.platform}`)
                                                    return
                                                  }
                                                  setEditPlatforms(prev => {
                                                    const filtered = prev.filter(p => p !== account.platform)
                                                    return [...filtered, account.id]
                                                  })
                                                  setSelectedAvailablePlatforms(prev => [...prev, account.id])
                                                }
                                              }}
                                              disabled={isDisabled}
                                              className={`relative transition-opacity ${
                                                isSelected 
                                                  ? 'opacity-100 ring-2 ring-palette-gold' 
                                                  : isDisabled
                                                  ? 'opacity-30 cursor-not-allowed'
                                                  : 'opacity-50 hover:opacity-75'
                                              }`}
                                              title={isDisabled ? validation.reason : `${isSelected ? 'Remove' : 'Add'} ${account.accountName || account.platform}`}
                                            >
                                              <ConnectedSocialAccount
                                                account={account}
                                                size="sm"
                                                showConnectedDate={false}
                                                hideAccountInfo={true}
                                                selectable={false}
                                              />
                                            </button>
                                          </TooltipTrigger>
                                          {isDisabled && validation.reason && (
                                            <TooltipContent>
                                              <p>{validation.reason}</p>
                                            </TooltipContent>
                                          )}
                                        </Tooltip>
                                      )
                                    })}
                                  </TooltipProvider>
                                )
                              })()}
                              
                            {/* Add Platform Button */}
                              {!showAvailablePlatforms && (() => {
                                const availableAccounts = socialAccounts.filter(account => {
                                  if (editPlatforms.includes(account.id)) {
                                    return false
                                  }
                                  if (editPlatforms.includes(account.platform)) {
                                    return false
                                  }
                                  return true
                                })
                                
                                if (availableAccounts.length === 0) return null
                                
                                return (
                                  <button
                                    onClick={() => {
                                      setShowAvailablePlatforms(true)
                                      setSelectedAvailablePlatforms([])
                                    }}
                                    className="w-12 h-12 rounded-full border-2 border-gray-300 hover:border-palette-gold bg-white hover:bg-gray-50 flex items-center justify-center transition-colors cursor-pointer"
                                    title="Add platform"
                                  >
                                    <Plus className="h-5 w-5 text-gray-600" />
                                  </button>
                                )
                              })()}
                            </div>
                              
                            {/* Close Button - Rightmost - Only visible when + button is clicked */}
                            {showAvailablePlatforms && (
                              <button
                                onClick={() => {
                                  setShowAvailablePlatforms(false)
                                  setSelectedAvailablePlatforms([])
                                }}
                                className="w-12 h-12 rounded-full border-2 border-gray-300 hover:border-palette-gold bg-white hover:bg-gray-50 flex items-center justify-center transition-colors cursor-pointer shrink-0"
                                title="Close platform selection"
                              >
                                <XIcon className="h-5 w-5 text-gray-600" />
                              </button>
                            )}
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-center gap-2 justify-between">
                            {/* Platform selector for viewing platform-specific text */}
                            {(() => {
                              // Get all accounts for this post's platforms
                              const accountMap = new Map<string, SocialAccount>()
                              
                              post.platforms.forEach(platformOrId => {
                                const accountById = socialAccounts.find(account => account.id === platformOrId && account.isActive)
                                if (accountById) {
                                  accountMap.set(accountById.id, accountById)
                                } else {
                                  const accountsForPlatform = socialAccounts.filter(account => account.platform === platformOrId && account.isActive)
                                  accountsForPlatform.forEach(account => {
                                    accountMap.set(account.id, account)
                                  })
                                }
                              })
                              
                              const allAccounts = Array.from(accountMap.values())
                              
                              // Check if post has platform-specific texts
                              const hasPlatformTexts = post.platformTexts && Object.keys(post.platformTexts).length > 0
                              const platformNames = hasPlatformTexts ? Object.keys(post.platformTexts || {}) : []
                              
                              // Group ALL accounts by platform (not just those with platform-specific text)
                              const accountsByPlatform = new Map<string, SocialAccount[]>()
                              allAccounts.forEach(account => {
                                const platformKey = account.platform.toLowerCase()
                                if (!accountsByPlatform.has(platformKey)) {
                                  accountsByPlatform.set(platformKey, [])
                                }
                                accountsByPlatform.get(platformKey)!.push(account)
                              })
                              
                              // Get default selection (first account, prioritizing those with text)
                              let defaultSelection: string | null = null
                              if (hasPlatformTexts && platformNames.length > 0) {
                                const firstAccountWithText = allAccounts.find(account => 
                                  platformNames.includes(account.platform.toLowerCase())
                                )
                                defaultSelection = firstAccountWithText?.id || null
                              }
                              // If no account with text, use first account
                              if (!defaultSelection && allAccounts.length > 0) {
                                defaultSelection = allAccounts[0].id
                              }
                              const selectedValue = selectedPlatformForView.get(post.id)
                              
                              if (allAccounts.length > 0) {
                                // Show ALL accounts grouped by platform, each individually selectable
                                return (
                                  <div className="flex items-center gap-3 flex-wrap">
                                    {Array.from(accountsByPlatform.entries()).map(([platformKey, accounts]) => {
                                      const hasTextForPlatform = hasPlatformTexts && platformNames.includes(platformKey)
                                      
                                      return (
                                        <div key={platformKey} className="flex items-center gap-1">
                                          {accounts.map((account) => {
                                            const isSelected = selectedValue === account.id || (!selectedValue && account.id === defaultSelection)
                                            
                                            return (
                                              <button
                                                key={account.id}
                                                type="button"
                                                onClick={(e) => {
                                                  e.preventDefault()
                                                  e.stopPropagation()
                                                  setSelectedPlatformForView(prev => {
                                                    const newMap = new Map(prev)
                                                    newMap.set(post.id, account.id)
                                                    return newMap
                                                  })
                                                }}
                                                className={cn(
                                                  "relative transition-all rounded-lg p-1 cursor-pointer",
                                                  isSelected 
                                                    ? "ring-2 ring-palette-gold shadow-md scale-105 bg-palette-gold/10" 
                                                    : "opacity-70 hover:opacity-100"
                                                )}
                                                title={hasTextForPlatform 
                                                  ? `View ${account.platform} optimized text for ${account.accountName || account.platform}` 
                                                  : `View base post text for ${account.accountName || account.platform}`}
                                              >
                                                <div style={{ pointerEvents: 'none' }}>
                                                  <ConnectedSocialAccount
                                                    account={account}
                                                    size="sm"
                                                    showConnectedDate={false}
                                                    hideAccountInfo={true}
                                                    selectable={false}
                                                  />
                                                </div>
                                              </button>
                                            )
                                          })}
                                        </div>
                                      )
                                    })}
                                    {/* Show platform names that don't have accounts */}
                                    {platformNames.filter(p => !accountsByPlatform.has(p)).map((platformName) => {
                                      const isSelected = selectedValue === platformName
                                      return (
                                        <button
                                          key={platformName}
                                          type="button"
                                          onClick={(e) => {
                                            e.preventDefault()
                                            e.stopPropagation()
                                            setSelectedPlatformForView(prev => {
                                              const newMap = new Map(prev)
                                              newMap.set(post.id, platformName)
                                              return newMap
                                            })
                                          }}
                                          className={cn(
                                            "relative transition-all rounded-lg border-2 px-3 py-1.5 cursor-pointer",
                                            isSelected 
                                              ? "ring-2 ring-palette-gold border-palette-gold bg-palette-gold/10 shadow-md" 
                                              : "border-gray-300 bg-white hover:border-palette-gold/50 hover:bg-gray-50 opacity-70 hover:opacity-100"
                                          )}
                                          title={`View ${platformName} optimized text`}
                                        >
                                          <span className="text-sm font-medium text-gray-700 capitalize pointer-events-none">
                                            {platformName}
                                          </span>
                                        </button>
                                      )
                                    })}
                                  </div>
                                )
                              } else {
                                // Show all accounts as selectable (will show base post text)
                                const defaultSelection = allAccounts.length > 0 ? allAccounts[0].id : null
                                const selectedValue = selectedPlatformForView.get(post.id)
                                
                                // Group accounts by platform
                                const accountsByPlatform = new Map<string, SocialAccount[]>()
                                allAccounts.forEach(account => {
                                  const platformKey = account.platform.toLowerCase()
                                  if (!accountsByPlatform.has(platformKey)) {
                                    accountsByPlatform.set(platformKey, [])
                                  }
                                  accountsByPlatform.get(platformKey)!.push(account)
                                })
                                
                                return (
                                  <div className="flex items-center gap-3 flex-wrap">
                                    {Array.from(accountsByPlatform.entries()).map(([platformKey, accounts]) => (
                                      <div key={platformKey} className="flex items-center gap-1">
                                        {accounts.map((account) => {
                                          const isSelected = selectedValue === account.id || (!selectedValue && account.id === defaultSelection)
                                          
                                          return (
                                            <button
                                              key={account.id}
                                              type="button"
                                              onClick={(e) => {
                                                e.preventDefault()
                                                e.stopPropagation()
                                                setSelectedPlatformForView(prev => {
                                                  const newMap = new Map(prev)
                                                  newMap.set(post.id, account.id)
                                                  return newMap
                                                })
                                              }}
                                              className={cn(
                                                "relative transition-all rounded-lg p-1 cursor-pointer",
                                                isSelected 
                                                  ? "ring-2 ring-palette-gold shadow-md scale-105 bg-palette-gold/10" 
                                                  : "opacity-70 hover:opacity-100"
                                              )}
                                              title={`View base post text for ${account.accountName || account.platform}`}
                                            >
                                              <div style={{ pointerEvents: 'none' }}>
                                                <ConnectedSocialAccount
                                                  account={account}
                                                  size="sm"
                                                  showConnectedDate={false}
                                                  hideAccountInfo={true}
                                                  selectable={false}
                                                />
                                              </div>
                                            </button>
                                          )
                                        })}
                                      </div>
                                    ))}
                                  </div>
                                )
                              }
                            })()}
                          </div>
                        )}
                      </div>
                      
                        {/* Post Content */}
                          {editingPost?.id === post.id ? (
                            <>
                              <div className="mb-3 border border-gray-300 bg-gray-100 rounded-lg p-4 pr-0 relative" key={`text-content-${post.id}-${JSON.stringify(Array.from(isGeneratingAI.entries()))}-${refinementModes.get(post.id) || 'none'}`}>
                                {(() => {
                                  const isGenerating = isGeneratingAI.get(post.id) || false
                                  const refinementMode = refinementModes.get(post.id)
                                  const postTextForRefinement = getPostText(post)
                                  const hasExistingText = postTextForRefinement.trim().length > 0
                                  // Show skeleton when generating and refining text (not image refinement)
                                  const isRefiningText = isGenerating && hasExistingText && refinementMode !== 'image'
                                  
                                  if (isRefiningText) {
                                    return (
                                      <div className="post-textarea-scrollbar min-h-[350px] max-h-[350px] overflow-y-auto pr-6 space-y-3 py-2">
                                        <div className="h-4 w-full bg-gray-300 rounded animate-pulse" />
                                        <div className="h-4 w-full bg-gray-300 rounded animate-pulse" />
                                        <div className="h-4 w-5/6 bg-gray-300 rounded animate-pulse" />
                                        <div className="h-4 w-full bg-gray-300 rounded animate-pulse" />
                                        <div className="h-4 w-4/5 bg-gray-300 rounded animate-pulse" />
                                        <div className="h-4 w-full bg-gray-300 rounded animate-pulse" />
                                        <div className="h-4 w-3/4 bg-gray-300 rounded animate-pulse" />
                                        <div className="h-4 w-full bg-gray-300 rounded animate-pulse" />
                                        <div className="h-4 w-5/6 bg-gray-300 rounded animate-pulse" />
                                        <div className="h-4 w-full bg-gray-300 rounded animate-pulse" />
                                        <div className="h-4 w-4/5 bg-gray-300 rounded animate-pulse" />
                                        <div className="h-4 w-full bg-gray-300 rounded animate-pulse" />
                                        <div className="h-4 w-3/4 bg-gray-300 rounded animate-pulse" />
                                        <div className="h-4 w-full bg-gray-300 rounded animate-pulse" />
                                        <div className="h-4 w-5/6 bg-gray-300 rounded animate-pulse" />
                                      </div>
                                    )
                                  }
                                  
                                  // Check if there are text suggestions to show inline
                                  const suggestions = textSuggestions.get(post.id)
                                  
                                  // Check if suggestions are for the currently selected platform
                                  const selectedValue = selectedPlatformForView.get(post.id)
                                  const account = selectedValue ? socialAccounts.find(acc => acc.id === selectedValue) : null
                                  const currentPlatformKey = account ? account.platform.toLowerCase() : (selectedValue ? selectedValue.toLowerCase() : null)
                                  
                                  // Only show suggestions if they match the current platform (or if no platformKey was stored, show for backward compatibility)
                                  const suggestionsMatchPlatform = !suggestions?.platformKey || suggestions.platformKey === currentPlatformKey
                                  
                                  // Only show overlay textarea if there are pending (unaccepted) changes
                                  // OR if the post is transitioning (processing last chunk) to prevent button disappearing
                                  const hasPendingChanges = suggestions && suggestions.chunks.some(c => 
                                    c.type === 'added' && c.accepted !== true
                                  )
                                  const isTransitioning = transitioningPostsRef.current.has(post.id)
                                  // Force React to track changes by using serialized Map state
                                  const suggestionsKey = `${post.id}-${textSuggestionsSerialized}`
                                  // Show overlay if there are pending changes OR if transitioning (to keep buttons visible)
                                  // AND suggestions match the current platform
                                  if (suggestions && suggestions.chunks.length > 0 && suggestionsMatchPlatform && (hasPendingChanges || isTransitioning)) {
                                    return (
                                      <>
                                        <div className="post-textarea-scrollbar min-h-[350px] max-h-[350px] overflow-y-auto pr-6 py-2 relative" key={`suggestions-${post.id}-${suggestionsKey}`}>
                                          {/* Suggestions display - shows highlights and buttons */}
                                          {/* Display layer has pointer-events-none so textarea can capture text clicks, but buttons have pointer-events-auto */}
                                          <div className="text-palette-navy text-base md:text-sm whitespace-pre-wrap leading-relaxed relative z-0 pointer-events-none" key={`chunks-${suggestionsKey}`}>
                                          {suggestions.chunks.map((chunk) => {
                                            if (chunk.type === 'unchanged') {
                                              return <span key={`${chunk.id}-${chunk.type}`} className="relative z-0 pointer-events-none">{chunk.text}</span>
                                            } else if (chunk.type === 'added') {
                                              const isAccepted = chunk.accepted === true
                                              return (
                                                <span
                                                  key={`${chunk.id}-${chunk.type}-${isAccepted}`}
                                                  className={cn(
                                                    "relative inline-block z-0 pointer-events-none",
                                                    isAccepted ? "" : "px-1 py-0.5 rounded bg-green-100"
                                                  )}
                                                >
                                                  <span className="relative z-0 pointer-events-none">{chunk.text}</span>
                                                  {!isAccepted && (
                                                    <span 
                                                      className="ml-1 inline-flex gap-1"
                                                      style={{ 
                                                        position: 'relative', 
                                                        zIndex: 30, 
                                                        pointerEvents: 'auto',
                                                        isolation: 'isolate' // Create new stacking context
                                                      }}
                                                    >
                                                      <button
                                                        type="button"
                                                        onMouseDown={(e) => {
                                                          // Ensure button receives mouse events
                                                          e.stopPropagation()
                                                          e.preventDefault()
                                                        }}
                                                        onClick={async (e) => {
                                                          e.stopPropagation()
                                                          e.preventDefault()
                                                          if (e.nativeEvent) {
                                                            e.nativeEvent.stopImmediatePropagation()
                                                          }
                                                          console.log('✅ Accept button clicked for chunk:', chunk.id)
                                                          setTextSuggestions(prev => {
                                                            // Create a completely new Map instance from scratch
                                                            const newMap = new Map()
                                                            const current = prev.get(post.id)
                                                            if (!current) {
                                                              // Copy all other entries
                                                              prev.forEach((value, key) => {
                                                                if (key !== post.id) {
                                                                  newMap.set(key, value)
                                                                }
                                                              })
                                                              return newMap
                                                            }
                                                            
                                                            const chunkIndex = current.chunks.findIndex(c => c.id === chunk.id)
                                                            if (chunkIndex === -1) {
                                                              // Copy all entries including this one
                                                              prev.forEach((value, key) => {
                                                                newMap.set(key, value)
                                                              })
                                                              return newMap
                                                            }
                                                            
                                                            console.log('📝 Before accept - chunks:', current.chunks.map(c => ({ id: c.id, type: c.type })))
                                                            
                                                            let updatedChunks: typeof current.chunks
                                                            
                                                            // When accepting an added chunk:
                                                            // 1. Remove the immediately preceding removed chunk if it exists (red strikethrough disappears)
                                                            // 2. Convert the added chunk to unchanged (green highlight removed, becomes normal text)
                                                            if (chunkIndex > 0 && current.chunks[chunkIndex - 1].type === 'removed') {
                                                              // Remove the preceding removed chunk (red strikethrough) and convert added to unchanged
                                                              updatedChunks = current.chunks
                                                                .map((c, idx) => {
                                                                  // Skip the removed chunk (it will be filtered out)
                                                                  if (idx === chunkIndex - 1) {
                                                                    return null // Mark for removal
                                                                  }
                                                                  // Convert the added chunk to unchanged (removes green highlight)
                                                                  if (c.id === chunk.id) {
                                                                    return { ...c, type: 'unchanged' as const, accepted: undefined }
                                                                  }
                                                                  return { ...c } // Create new object reference
                                                                })
                                                                .filter((c): c is NonNullable<typeof c> => c !== null) // Remove null entries
                                                            } else {
                                                              // No preceding removed chunk, just convert added to unchanged (removes green highlight)
                                                              updatedChunks = current.chunks.map(c => {
                                                                if (c.id === chunk.id) {
                                                                  return { ...c, type: 'unchanged' as const, accepted: undefined }
                                                                }
                                                                return { ...c } // Create new object reference
                                                              })
                                                            }
                                                            
                                                            // Consolidate adjacent unchanged chunks after accept
                                                            updatedChunks = consolidateChunks(updatedChunks)
                                                            
                                                            console.log('📝 After accept - chunks:', updatedChunks.map(c => ({ id: c.id, type: c.type })))
                                                            
                                                            // Check if all changes are now accepted (no more pending added chunks)
                                                            const allAccepted = !updatedChunks.some(c => 
                                                              c.type === 'added' && c.accepted !== true
                                                            )
                                                            
                                                            // Rebuild editable text using shared helper function
                                                            const rebuiltEditableText = rebuildTextFromChunks(updatedChunks)
                                                            
                                                            // Copy all other entries first
                                                            prev.forEach((value, key) => {
                                                              if (key !== post.id) {
                                                                newMap.set(key, value)
                                                              }
                                                            })
                                                            
                                                            // Always update the suggestions with the new chunks first
                                                            // This ensures the state update completes before we potentially remove suggestions
                                                            const updatedSuggestions = { 
                                                              original: current.original,
                                                              refined: current.refined,
                                                              chunks: updatedChunks 
                                                            }
                                                            newMap.set(post.id, updatedSuggestions)
                                                            console.log('✅ Updated suggestions set for post:', post.id, 'chunks:', updatedChunks.length)
                                                            
                                                            // Auto-save suggestions (or deletion if all accepted)
                                                            if (user?.uid) {
                                                              // If all accepted, also update the post text for the selected platform
                                                              const updatePayload: {
                                                                postId: string;
                                                                userId: string;
                                                                content?: { text: string; mediaUrls?: string[] };
                                                                scheduledFor?: string;
                                                                platforms?: string[];
                                                                textSuggestions?: object | null;
                                                                platformTexts?: Record<string, string>;
                                                              } = {
                                                                postId: post.id,
                                                                userId: user.uid
                                                              }
                                                              
                                                              if (allAccepted) {
                                                                // Mark that we're applying changes to prevent useEffect from overwriting
                                                                applyingChangesRef.current.add(post.id)
                                                                // Store the saved text
                                                                appliedChangesTextRef.current.set(post.id, rebuiltEditableText.trim())
                                                                
                                                                // Get the selected platform to update only that platform's text
                                                                const selectedValue = selectedPlatformForView.get(post.id)
                                                                const account = selectedValue ? socialAccounts.find(acc => acc.id === selectedValue) : null
                                                                const platformKey = account ? account.platform.toLowerCase() : (selectedValue ? selectedValue.toLowerCase() : null)
                                                                
                                                                // If post has platform-specific texts, update only the selected platform
                                                                if (post.platformTexts && Object.keys(post.platformTexts).length > 0 && platformKey) {
                                                                  const updatedPlatformTexts = { ...post.platformTexts }
                                                                  updatedPlatformTexts[platformKey] = rebuiltEditableText.trim()
                                                                  updatePayload.platformTexts = updatedPlatformTexts
                                                                  // Keep base text unchanged
                                                                  updatePayload.content = { text: post.content.text }
                                                                } else {
                                                                  // No platform-specific texts, update base text
                                                                  updatePayload.content = { text: rebuiltEditableText.trim() }
                                                                }
                                                                
                                                                updatePayload.textSuggestions = null
                                                              } else {
                                                                updatePayload.textSuggestions = { ...current, chunks: updatedChunks }
                                                              }
                                                              
                                                              // Await the save and refresh posts if successful
                                                              fetch('/api/posts/update', {
                                                                method: 'PUT',
                                                                headers: { 'Content-Type': 'application/json' },
                                                                body: JSON.stringify(updatePayload)
                                                              })
                                                              .then(async (response) => {
                                                                if (response.ok) {
                                                                  if (allAccepted) {
                                                                    // Set flags BEFORE refresh to prevent useEffect from resetting editContent
                                                                    applyingChangesRef.current.add(post.id)
                                                                    appliedChangesTextRef.current.set(post.id, rebuiltEditableText.trim())
                                                                    // Update editContent immediately with the saved text
                                                                    setEditContent(rebuiltEditableText.trim())
                                                                  }
                                                                  // Refresh posts to get updated data from server
                                                                  await refreshPosts()
                                                                  if (allAccepted) {
                                                                    // Wait for React to re-render with refreshed data before removing suggestions
                                                                    // Use requestAnimationFrame to wait for the next render cycle
                                                                    requestAnimationFrame(() => {
                                                                      setTimeout(() => {
                                                                        // Verify the refreshed post has the correct text before removing suggestions
                                                                        const refreshedPost = reviewPosts.find(p => p.id === post.id)
                                                                        if (refreshedPost) {
                                                                          const refreshedText = getPostText(refreshedPost)
                                                                          // If refreshed text matches our saved text, it's safe to remove suggestions
                                                                          // Otherwise, keep suggestions until refresh completes properly
                                                                          if (refreshedText === rebuiltEditableText.trim() || refreshedText !== current.original) {
                                                                            // Refresh completed successfully, proceed with removing suggestions
                                                                            // This will happen in the setTimeout below
                                                                          }
                                                                        }
                                                                      }, 100)
                                                                    })
                                                                    toast.success('Changes saved successfully!')
                                                                  }
                                                                } else {
                                                                  const errorData = await response.json().catch(() => ({ error: 'Failed to save changes' }))
                                                                  console.error('Error saving suggestions:', errorData)
                                                                  toast.error(errorData.error || 'Failed to save changes')
                                                                  if (allAccepted) {
                                                                    applyingChangesRef.current.delete(post.id)
                                                                    appliedChangesTextRef.current.delete(post.id)
                                                                  }
                                                                }
                                                              })
                                                              .catch(error => {
                                                                console.error('Error auto-saving suggestions:', error)
                                                                toast.error('Failed to save changes')
                                                                if (allAccepted) {
                                                                  applyingChangesRef.current.delete(post.id)
                                                                  appliedChangesTextRef.current.delete(post.id)
                                                                }
                                                              })
                                                            }
                                                            
                                                            console.log('📦 Returning new Map with', newMap.size, 'entries (prev had', prev.size, ')')
                                                            // Ensure we return a completely new Map instance that React will detect
                                                            const finalMap = new Map(newMap)
                                                            
                                                            // If all changes are accepted, mark as transitioning to keep overlay visible
                                                            if (allAccepted) {
                                                              transitioningPostsRef.current.add(post.id)
                                                            }
                                                            
                                                            // Sync editContent after state update completes
                                                            setTimeout(() => {
                                                              setEditContent(rebuiltEditableText)
                                                              
                                                              // If all changes are accepted, remove suggestions after UI has updated
                                                              // This prevents the component from switching modes mid-operation
                                                              if (allAccepted) {
                                                                // Ensure applying flag is set before removing suggestions
                                                                // This prevents useEffect from resetting editContent when component switches modes
                                                                if (!applyingChangesRef.current.has(post.id)) {
                                                                  applyingChangesRef.current.add(post.id)
                                                                  appliedChangesTextRef.current.set(post.id, rebuiltEditableText.trim())
                                                                }
                                                                
                                                                setTimeout(() => {
                                                                  console.log('✅ All changes accepted, removing suggestions after UI update')
                                                                  // Get the saved text before removing suggestions
                                                                  const savedText = appliedChangesTextRef.current.get(post.id) || rebuiltEditableText.trim()
                                                                  
                                                                  // CRITICAL: Update editingPost with the new text BEFORE removing suggestions
                                                                  // This ensures that when the useEffect runs after suggestions are removed,
                                                                  // it sees the correct text in editingPost and doesn't reset editContent
                                                                  const refreshedPost = reviewPosts.find(p => p.id === post.id)
                                                                  if (refreshedPost && editingPost?.id === post.id) {
                                                                    // Create an updated version of the post with the new text
                                                                    const selectedValue = selectedPlatformForView.get(post.id)
                                                                    const account = selectedValue ? socialAccounts.find(acc => acc.id === selectedValue) : null
                                                                    const platformKey = account ? account.platform.toLowerCase() : (selectedValue ? selectedValue.toLowerCase() : null)
                                                                    
                                                                    const updatedPost = { ...refreshedPost }
                                                                    if (platformKey && updatedPost.platformTexts) {
                                                                      updatedPost.platformTexts = {
                                                                        ...updatedPost.platformTexts,
                                                                        [platformKey]: savedText
                                                                      }
                                                                    } else {
                                                                      updatedPost.content = {
                                                                        ...updatedPost.content,
                                                                        text: savedText
                                                                      }
                                                                    }
                                                                    setEditingPost(updatedPost)
                                                                  }
                                                                  
                                                                  // Ensure editContent is set to saved text BEFORE removing suggestions
                                                                  setEditContent(savedText)
                                                                  
                                                                  // Clear transitioning flag
                                                                  transitioningPostsRef.current.delete(post.id)
                                                                  // Mark as removed to prevent reloading from post data
                                                                  removedSuggestionsRef.current.add(post.id)
                                                                  
                                                                  // Remove suggestions - this will trigger useEffect, but editingPost and editContent are already set correctly
                                                                  setTextSuggestions(prev => {
                                                                    const newMap = new Map(prev)
                                                                    newMap.delete(post.id)
                                                                    return newMap
                                                                  })
                                                                  
                                                                  // Keep flags set for a while to prevent useEffect from overriding
                                                                  // Clear the applying flag after refresh has completed and useEffect has run
                                                                  setTimeout(() => {
                                                                    applyingChangesRef.current.delete(post.id)
                                                                    setTimeout(() => {
                                                                      appliedChangesTextRef.current.delete(post.id)
                                                                    }, 300)
                                                                  }, 1000) // Longer delay to ensure refresh completes and useEffect runs
                                                                }, 500) // Increased delay to ensure refresh has completed
                                                              }
                                                            }, 0)
                                                            
                                                            return finalMap
                                                          })
                                                        }}
                                                        className="text-xs px-1.5 py-0.5 bg-green-600 text-white rounded hover:bg-green-700"
                                                        title="Accept"
                                                        style={{ position: 'relative', zIndex: 30, pointerEvents: 'auto' }}
                                                      >
                                                        ✓
                                                      </button>
                                                      <button
                                                        type="button"
                                                        onMouseDown={(e) => {
                                                          // Ensure button receives mouse events
                                                          e.stopPropagation()
                                                          e.preventDefault()
                                                        }}
                                                        onClick={(e) => {
                                                          // Stop event propagation to prevent textarea from capturing
                                                          e.stopPropagation()
                                                          e.preventDefault()
                                                          if (e.nativeEvent) {
                                                            e.nativeEvent.stopImmediatePropagation()
                                                          }
                                                          
                                                          console.log('❌ Discard button clicked for chunk:', chunk.id)
                                                          // Handle the discard logic
                                                          setTextSuggestions(prev => {
                                                            // Create a completely new Map instance from scratch
                                                            const newMap = new Map()
                                                            const current = prev.get(post.id)
                                                            if (!current) {
                                                              // Copy all other entries
                                                              prev.forEach((value, key) => {
                                                                if (key !== post.id) {
                                                                  newMap.set(key, value)
                                                                }
                                                              })
                                                              return newMap
                                                            }
                                                            
                                                            const chunkIndex = current.chunks.findIndex(c => c.id === chunk.id)
                                                            if (chunkIndex === -1) {
                                                              // Copy all entries including this one
                                                              prev.forEach((value, key) => {
                                                                newMap.set(key, value)
                                                              })
                                                              return newMap
                                                            }
                                                            
                                                            console.log('📝 Before discard - chunks:', current.chunks.map(c => ({ id: c.id, type: c.type })))
                                                            
                                                            let updatedChunks: typeof current.chunks
                                                            
                                                            // When discarding an added chunk:
                                                            // 1. Remove the added chunk completely (green highlight disappears)
                                                            // 2. Convert the immediately preceding removed chunk to unchanged (red strikethrough becomes normal text, no highlight)
                                                            //    This restores the original text that was proposed for removal
                                                            if (chunkIndex > 0 && current.chunks[chunkIndex - 1].type === 'removed') {
                                                              // Convert the preceding removed chunk to unchanged and remove the added chunk
                                                              // This restores the removed text back into the document as normal text
                                                              updatedChunks = current.chunks
                                                                .map((c, idx) => {
                                                                  // Convert the immediately preceding removed chunk to unchanged
                                                                  // This restores the text that was proposed for disposal back into the document
                                                                  if (idx === chunkIndex - 1) {
                                                                    return { 
                                                                      ...c, 
                                                                      type: 'unchanged' as const,
                                                                      accepted: undefined // Clear any accepted status since it's now unchanged
                                                                    }
                                                                  }
                                                                  // Skip the added chunk being discarded (it will be filtered out)
                                                                  if (c.id === chunk.id) {
                                                                    return null // Mark for removal
                                                                  }
                                                                  return { ...c } // Create new object reference
                                                                })
                                                                .filter((c): c is NonNullable<typeof c> => c !== null) // Remove null entries
                                                            } else {
                                                              // No preceding removed chunk, just remove the added chunk
                                                              updatedChunks = current.chunks
                                                                .filter(c => c.id !== chunk.id)
                                                                .map(c => ({ ...c })) // Create new object references
                                                            }
                                                            
                                                            // Consolidate adjacent unchanged chunks after discard
                                                            // This merges the restored removed chunk with any adjacent unchanged chunks
                                                            updatedChunks = consolidateChunks(updatedChunks)
                                                            
                                                            console.log('📝 After discard - chunks:', updatedChunks.map(c => ({ id: c.id, type: c.type })))
                                                            
                                                            // Check if all changes are now accepted (after discarding this one)
                                                            const allAccepted = !updatedChunks.some(c => 
                                                              c.type === 'added' && c.accepted !== true
                                                            )
                                                            
                                                            // Rebuild editable text using shared helper function
                                                            const rebuiltEditableText = rebuildTextFromChunks(updatedChunks)
                                                            
                                                            // Copy all other entries first
                                                            prev.forEach((value, key) => {
                                                              if (key !== post.id) {
                                                                newMap.set(key, value)
                                                              }
                                                            })
                                                            
                                                            // Always update the suggestions with the new chunks first
                                                            // This ensures the state update completes before we potentially remove suggestions
                                                            const updatedSuggestions = { 
                                                              original: current.original,
                                                              refined: current.refined,
                                                              chunks: updatedChunks 
                                                            }
                                                            newMap.set(post.id, updatedSuggestions)
                                                            console.log('✅ Updated suggestions set for post:', post.id, 'chunks:', updatedChunks.length)
                                                            
                                                            // Auto-save suggestions (or deletion if all accepted)
                                                            if (user?.uid) {
                                                              fetch('/api/posts/update', {
                                                                method: 'PUT',
                                                                headers: { 'Content-Type': 'application/json' },
                                                                body: JSON.stringify({
                                                                  postId: post.id,
                                                                  ...(allAccepted ? { textSuggestions: null } : { textSuggestions: { ...current, chunks: updatedChunks } }),
                                                                    userId: user.uid
                                                                })
                                                              }).catch(error => {
                                                                console.error('Error auto-saving suggestions:', error)
                                                              })
                                                            }
                                                            
                                                            console.log('📦 Returning new Map with', newMap.size, 'entries (prev had', prev.size, ')')
                                                            // Ensure we return a completely new Map instance that React will detect
                                                            const finalMap = new Map(newMap)
                                                            
                                                            // If all changes are accepted, mark as transitioning to keep overlay visible
                                                            if (allAccepted) {
                                                              transitioningPostsRef.current.add(post.id)
                                                            }
                                                            
                                                            // Sync editContent after state update completes
                                                            setTimeout(() => {
                                                              setEditContent(rebuiltEditableText)
                                                              
                                                              // If all changes are accepted, remove suggestions after UI has updated
                                                              // This prevents the component from switching modes mid-operation
                                                              if (allAccepted) {
                                                                setTimeout(() => {
                                                                  console.log('✅ All changes accepted, removing suggestions after UI update')
                                                                  // Clear transitioning flag
                                                                  transitioningPostsRef.current.delete(post.id)
                                                                  // Mark as removed to prevent reloading from post data
                                                                  removedSuggestionsRef.current.add(post.id)
                                                                  setTextSuggestions(prev => {
                                                                    const newMap = new Map(prev)
                                                                    newMap.delete(post.id)
                                                                    return newMap
                                                                  })
                                                                }, 150) // Small delay to ensure UI has updated and button click completes
                                                              }
                                                            }, 0)
                                                            
                                                            return finalMap
                                                          })
                                                        }}
                                                        className="text-xs px-1.5 py-0.5 bg-red-600 text-white rounded hover:bg-red-700"
                                                        title="Reject"
                                                        style={{ position: 'relative', zIndex: 30, pointerEvents: 'auto', cursor: 'pointer' }}
                                                      >
                                                        ✕
                                                      </button>
                                                    </span>
                                                  )}
                                                </span>
                                              )
                                            } else if (chunk.type === 'removed') {
                                              return (
                                                <span
                                                  key={`${chunk.id}-${chunk.type}`}
                                                  className="relative inline-block px-1 py-0.5 rounded line-through bg-red-100 pointer-events-none"
                                                  style={{ pointerEvents: 'none' }}
                                                >
                                                  {chunk.text}
                                                </span>
                                              )
                                            }
                                            return null
                                          })}
                                          </div>
                                          {/* Editable textarea overlay - transparent but captures input */}
                                          {/* Use editContent which is synced with editable text (proposed + accepted + unchanged, excluding removed) */}
                                          {/* Textarea wrapper enables pointer events only when clicking on text, not buttons */}
                                          <div
                                            className="absolute inset-0 z-10"
                                            style={{ pointerEvents: 'none' }}
                                            onPointerDown={(e) => {
                                              // Check what element is actually under the pointer
                                              const elementUnderPoint = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement
                                              
                                              // If clicking on a button, don't do anything - let button handle it
                                              if (elementUnderPoint && (elementUnderPoint.tagName === 'BUTTON' || elementUnderPoint.closest('button'))) {
                                                // Don't interfere with button clicks at all
                                                e.stopPropagation()
                                                return
                                              }
                                              
                                              // Otherwise, enable pointer events on textarea and focus it
                                              const textarea = e.currentTarget.querySelector('textarea') as HTMLTextAreaElement
                                              if (textarea) {
                                                textarea.style.pointerEvents = 'auto'
                                                textarea.focus()
                                                // Re-dispatch the event to the textarea
                                                const clickEvent = new MouseEvent('mousedown', {
                                                  bubbles: true,
                                                  cancelable: true,
                                                  clientX: e.clientX,
                                                  clientY: e.clientY
                                                })
                                                textarea.dispatchEvent(clickEvent)
                                              }
                                            }}
                                            onClick={(e) => {
                                              // Also handle click events to ensure buttons work
                                              const elementUnderPoint = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement
                                              if (elementUnderPoint && (elementUnderPoint.tagName === 'BUTTON' || elementUnderPoint.closest('button'))) {
                                                e.stopPropagation()
                                                return
                                              }
                                            }}
                                          >
                                            <Textarea
                                              value={editContent}
                                              onChange={(e) => {
                                                const newValue = e.target.value
                                                if (newValue.length <= 3000) {
                                                  setEditContent(newValue)
                                                }
                                              }}
                                              maxLength={3000}
                                              className="w-full h-full border-0 bg-transparent text-transparent text-base md:text-sm whitespace-pre-wrap resize-none p-0 pr-6 focus-visible:ring-0 focus-visible:ring-offset-0 caret-palette-navy"
                                              placeholder="Post content..."
                                              style={{ caretColor: '#1e293b', pointerEvents: 'none' }}
                                              onBlur={(e) => {
                                                // Disable pointer events when blurring to allow button clicks again
                                                e.currentTarget.style.pointerEvents = 'none'
                                              }}
                                            />
                                          </div>
                                        </div>
                                        {hasPendingChanges && (
                                          <div className="mt-2 flex gap-2">
                                            <Button
                                              onClick={async () => {
                                                const current = textSuggestions.get(post.id)
                                                if (!current) return
                                                
                                                // Build final text by accepting all pending chunks
                                                let finalText = ''
                                                for (let i = 0; i < current.chunks.length; i++) {
                                                  const chunk = current.chunks[i]
                                                  if (chunk.type === 'unchanged') {
                                                    // Only add spacing if there's a gap (no whitespace on either side)
                                                    if (i > 0 && finalText && !/\s$/.test(finalText) && !/^\s/.test(chunk.text)) {
                                                      finalText += addSpacingBetweenChunks(finalText, chunk.text)
                                                    }
                                                    finalText += chunk.text
                                                  } else if (chunk.type === 'added') {
                                                    // Accept all added chunks (including pending ones)
                                                    // Only add spacing if there's a gap (no whitespace on either side)
                                                    if (i > 0 && finalText && !/\s$/.test(finalText) && !/^\s/.test(chunk.text)) {
                                                      finalText += addSpacingBetweenChunks(finalText, chunk.text)
                                                    }
                                                    finalText += chunk.text
                                                  }
                                                  // Removed chunks are always excluded
                                                }
                                                
                                                // Update editContent immediately to show the applied changes
                                                // Use trimmed version to match what will be saved
                                                setEditContent(finalText.trim())
                                                
                                                // Get the selected platform to update only that platform's text
                                                const selectedValue = selectedPlatformForView.get(post.id)
                                                const account = selectedValue ? socialAccounts.find(acc => acc.id === selectedValue) : null
                                                const platformKey = account ? account.platform.toLowerCase() : (selectedValue ? selectedValue.toLowerCase() : null)
                                                
                                                // Build update payload
                                                const updatePayload: {
                                                  postId: string;
                                                  userId?: string;
                                                  content?: { text: string; mediaUrls?: string[] };
                                                  scheduledFor?: string;
                                                  platforms?: string[];
                                                  textSuggestions?: object | null;
                                                  platformTexts?: Record<string, string>;
                                                } = {
                                                  postId: post.id,
                                                  scheduledFor: post.scheduledFor.toISOString(),
                                                  platforms: post.platforms,
                                                  textSuggestions: null,
                                                  userId: user?.uid
                                                }
                                                
                                                // If post has platform-specific texts, update only the selected platform
                                                if (post.platformTexts && Object.keys(post.platformTexts).length > 0 && platformKey) {
                                                  const updatedPlatformTexts = { ...post.platformTexts }
                                                  updatedPlatformTexts[platformKey] = finalText.trim()
                                                  updatePayload.platformTexts = updatedPlatformTexts
                                                  // Keep base text unchanged
                                                  updatePayload.content = { 
                                                    text: post.content.text,
                                                    ...(post.content.mediaUrls && post.content.mediaUrls.length > 0 && { mediaUrls: post.content.mediaUrls })
                                                  }
                                                } else {
                                                  // No platform-specific texts, update base text
                                                  updatePayload.content = {
                                                    text: finalText.trim(),
                                                    ...(post.content.mediaUrls && post.content.mediaUrls.length > 0 && { mediaUrls: post.content.mediaUrls })
                                                  }
                                                }
                                                
                                                // Mark that we're applying changes to prevent useEffect from overwriting
                                                applyingChangesRef.current.add(post.id)
                                                
                                                // Save the changes
                                                const updateResponse = await fetch('/api/posts/update', {
                                                  method: 'PUT',
                                                  headers: { 'Content-Type': 'application/json' },
                                                  body: JSON.stringify(updatePayload)
                                                })
                                                
                                                if (updateResponse.ok) {
                                                  // Update editContent immediately with the saved text
                                                  const savedText = finalText.trim()
                                                  setEditContent(savedText)
                                                  
                                                  // Store the saved text so we can verify it matches after refresh
                                                  applyingChangesRef.current.add(post.id)
                                                  appliedChangesTextRef.current.set(post.id, savedText)
                                                  
                                                  await refreshPosts()
                                                  
                                                  // CRITICAL: Update editingPost with the new text BEFORE removing suggestions
                                                  // This ensures that when the useEffect runs after suggestions are removed,
                                                  // it sees the correct text in editingPost and doesn't reset editContent
                                                  setTimeout(() => {
                                                    const refreshedPost = reviewPosts.find(p => p.id === post.id)
                                                    if (refreshedPost && editingPost?.id === post.id) {
                                                      // Create an updated version of the post with the new text
                                                      const selectedValue = selectedPlatformForView.get(post.id)
                                                      const account = selectedValue ? socialAccounts.find(acc => acc.id === selectedValue) : null
                                                      const platformKey = account ? account.platform.toLowerCase() : (selectedValue ? selectedValue.toLowerCase() : null)
                                                      
                                                      const updatedPost = { ...refreshedPost }
                                                      if (platformKey && updatedPost.platformTexts) {
                                                        updatedPost.platformTexts = {
                                                          ...updatedPost.platformTexts,
                                                          [platformKey]: savedText
                                                        }
                                                      } else {
                                                        updatedPost.content = {
                                                          ...updatedPost.content,
                                                          text: savedText
                                                        }
                                                      }
                                                      setEditingPost(updatedPost)
                                                    }
                                                    
                                                    // Now remove suggestions - editingPost and editContent are already set correctly
                                                    setTextSuggestions(prev => {
                                                      const newMap = new Map(prev)
                                                      newMap.delete(post.id)
                                                      return newMap
                                                    })
                                                    
                                                    // Clear the applying flag after a delay
                                                    setTimeout(() => {
                                                      applyingChangesRef.current.delete(post.id)
                                                      setTimeout(() => {
                                                        appliedChangesTextRef.current.delete(post.id)
                                                      }, 300)
                                                    }, 500)
                                                  }, 200)
                                                  
                                                  toast.success('Changes applied successfully!')
                                                } else {
                                                  const errorData = await updateResponse.json().catch(() => ({ error: 'Failed to apply changes' }))
                                                  toast.error(errorData.error || 'Failed to apply changes')
                                                  // Clear the applying flag on error
                                                  applyingChangesRef.current.delete(post.id)
                                                  appliedChangesTextRef.current.delete(post.id)
                                                }
                                              }}
                                              className="text-sm px-3 py-1 bg-green-600 hover:bg-green-700 text-white"
                                            >
                                              Apply All Changes
                                            </Button>
                                            <Button
                                              onClick={async () => {
                                                const suggestions = textSuggestions.get(post.id)
                                                // Get original text for the currently selected platform
                                                const originalText = suggestions?.original || getPostText(post)
                                                
                                                // Mark as removed to prevent reloading from database
                                                removedSuggestionsRef.current.add(post.id)
                                                
                                                // Clear suggestions from state immediately
                                                setTextSuggestions(prev => {
                                                  const newMap = new Map(prev)
                                                  newMap.delete(post.id)
                                                  return newMap
                                                })
                                                setEditContent(originalText)
                                                
                                                // Get the selected platform to update only that platform's text
                                                const selectedValue = selectedPlatformForView.get(post.id)
                                                const account = selectedValue ? socialAccounts.find(acc => acc.id === selectedValue) : null
                                                const platformKey = account ? account.platform.toLowerCase() : (selectedValue ? selectedValue.toLowerCase() : null)
                                                
                                                // Build update payload
                                                const updatePayload: {
                                                  postId: string;
                                                  userId?: string;
                                                  content?: { text: string; mediaUrls?: string[] };
                                                  scheduledFor?: string;
                                                  platforms?: string[];
                                                  textSuggestions?: object | null;
                                                  platformTexts?: Record<string, string>;
                                                } = {
                                                  postId: post.id,
                                                  scheduledFor: post.scheduledFor.toISOString(),
                                                  platforms: post.platforms,
                                                  textSuggestions: null,
                                                  userId: user?.uid
                                                }
                                                
                                                // If post has platform-specific texts, update only the selected platform
                                                if (post.platformTexts && Object.keys(post.platformTexts).length > 0 && platformKey) {
                                                  const updatedPlatformTexts = { ...post.platformTexts }
                                                  updatedPlatformTexts[platformKey] = originalText.trim()
                                                  updatePayload.platformTexts = updatedPlatformTexts
                                                  // Keep base text unchanged
                                                  updatePayload.content = { 
                                                    text: post.content.text,
                                                    ...(post.content.mediaUrls && post.content.mediaUrls.length > 0 && { mediaUrls: post.content.mediaUrls })
                                                  }
                                                } else {
                                                  // No platform-specific texts, update base text
                                                  updatePayload.content = {
                                                    text: originalText.trim(),
                                                    ...(post.content.mediaUrls && post.content.mediaUrls.length > 0 && { mediaUrls: post.content.mediaUrls })
                                                  }
                                                }
                                                
                                                // Save to database to persist the discard
                                                const updateResponse = await fetch('/api/posts/update', {
                                                  method: 'PUT',
                                                  headers: { 'Content-Type': 'application/json' },
                                                  body: JSON.stringify(updatePayload)
                                                })
                                                
                                                if (updateResponse.ok) {
                                                  await refreshPosts()
                                                  toast.success('All changes discarded')
                                                } else {
                                                  toast.error('Failed to discard changes')
                                                  // Revert the removed flag if save failed
                                                  removedSuggestionsRef.current.delete(post.id)
                                                }
                                              }}
                                              className="text-sm px-3 py-1 bg-gray-500 hover:bg-gray-600 text-white"
                                            >
                                              Discard All
                                            </Button>
                                          </div>
                                        )}
                                      </>
                                    )
                                  }
                                  
                                  return (
                                    <Textarea
                                      value={editContent}
                                      onChange={(e) => {
                                        const newValue = e.target.value
                                        if (newValue.length <= 3000) {
                                          setEditContent(newValue)
                                        }
                                      }}
                                      maxLength={3000}
                                      className="post-textarea-scrollbar border-0 bg-transparent text-palette-navy text-base md:text-sm whitespace-pre-wrap resize-none min-h-[350px] max-h-[350px] overflow-y-auto p-0 pr-6 focus-visible:ring-0 focus-visible:ring-offset-0"
                                      placeholder="Post content..."
                                    />
                                  )
                                })()}
                                <div className="absolute bottom-0 right-0 text-sm text-gray-600 pr-1 bg-gray-100 px-1">
                                  <span className={editContent.length > 3000 ? 'text-red-600' : ''}>
                                    {editContent.length} / 3000
                                  </span>
                                </div>
                              </div>
                            </>
                          ) : (
                            <>
                              <div 
                                key={`post-text-${post.id}-${selectedPlatformForView.get(post.id) || 'default'}`}
                                className="mb-3 border border-gray-300 bg-gray-100 rounded-lg p-4 pr-0 relative"
                              >
                                <div className="post-textarea-scrollbar min-h-[350px] max-h-[350px] overflow-y-auto pr-6">
                                  <p className="text-palette-navy text-base md:text-sm whitespace-pre-wrap leading-relaxed">
                                    {renderBoldText(getPostText(post))}
                                  </p>
                                </div>
                                <div className="absolute bottom-0 right-0 text-sm text-gray-600 pr-1 bg-gray-100 px-1">
                                  <span className={getPostText(post).length > 3000 ? 'text-red-600' : ''}>
                                    {getPostText(post).length} / 3000
                                  </span>
                                </div>
                              </div>
                              
                              {/* Media Display - Only show when editing or no decision made */}
                              {post.content.mediaUrls && post.content.mediaUrls.length > 0 && !decision && (() => {
                                // Force React to track isGeneratingAI changes by converting Map to string
                                const generatingKey = JSON.stringify(Array.from(isGeneratingAI.entries()))
                                return (
                                  <div 
                                    key={`media-${post.id}-${refinementModes.get(post.id) || 'none'}-${generatingKey}`}
                                    className="mb-3 flex flex-wrap gap-2 overflow-visible"
                                    style={{ paddingTop: '8px', paddingRight: '8px' }}
                                  >
                                  {editingPost?.id === post.id && keptMediaUrls.length > 0 ? (
                                    // Show sortable media when editing this post (uses keptMediaUrls)
                                    (() => {
                                      const currentRefinementMode = refinementModes.get(post.id)
                                      const isImageRefinementMode = currentRefinementMode === 'image'
                                      const imageSelection = selectedImageForRefinement.get(post.id)
                                      const selectedImageUrl = imageSelection?.original
                                      const refinedImageUrl = imageSelection?.refined
                                      
                                      // Debug: Log refinement mode state
                                      console.log('🔍 Media display check:', {
                                        postId: post.id,
                                        isEditing: editingPost?.id === post.id,
                                        keptMediaUrlsCount: keptMediaUrls.length,
                                        currentRefinementMode,
                                        refinementModeCheck: refinementModes.get(post.id),
                                        isImageRefinementMode,
                                        refinementModesMap: Array.from(refinementModes.entries()),
                                        refinementModesSize: refinementModes.size,
                                        allRefinementModes: JSON.stringify(Array.from(refinementModes.entries()))
                                      })
                                      
                                      // Force check refinement mode directly from state - do this FIRST before any other logic
                                      const directRefinementModeCheck = refinementModes.get(post.id) === 'image'
                                      const finalRefinementModeCheck = isImageRefinementMode || directRefinementModeCheck
                                      
                                      console.log('🔍 Direct refinement mode check:', {
                                        postId: post.id,
                                        isImageRefinementMode,
                                        directCheck: directRefinementModeCheck,
                                        finalCheck: finalRefinementModeCheck,
                                        modeValue: refinementModes.get(post.id),
                                        refinementModesEntries: Array.from(refinementModes.entries())
                                      })
                                      
                                      // When in image refinement mode, don't use DndContext to avoid blocking clicks
                                      // MUST check this FIRST before any DndContext rendering
                                      if (finalRefinementModeCheck) {
                                        const generatingState = isGeneratingAI.get(post.id)
                                        console.log('✅ Rendering in image refinement mode - drag and drop DISABLED', {
                                          postId: post.id,
                                          refinementMode: currentRefinementMode,
                                          isImageRefinementMode,
                                          directRefinementModeCheck,
                                          finalRefinementModeCheck,
                                          keptMediaUrlsCount: keptMediaUrls.length,
                                          refinementModesState: Array.from(refinementModes.entries()),
                                          isGeneratingAI: generatingState,
                                          isGeneratingAIEntries: Array.from(isGeneratingAI.entries()),
                                          selectedImageUrl: selectedImageUrl?.substring(0, 50)
                                        })
                                        
                                        // Filter to only images, excluding refined image (it will be rendered separately)
                                        const imageUrls = keptMediaUrls.filter(url => {
                                          // Exclude refined image from the main array - it will be rendered separately
                                          if (refinedImageUrl && url === refinedImageUrl) {
                                            return false
                                          }
                                          const pathMatch = url.match(/\/o\/(.+?)(\?|$)/) || url.match(/storage\.googleapis\.com\/(.+?)(\?|$)/)
                                          const path = pathMatch ? decodeURIComponent(pathMatch[1]) : url
                                          return /\.(jpg|jpeg|png|gif|webp|bmp|svg)$/i.test(path) || 
                                                 /\.(jpg|jpeg|png|gif|webp|bmp|svg)$/i.test(url) || 
                                                 url.includes('image') ||
                                                 url.includes('generated-image')
                                        })
                                        
                                        // Debug: Log immediately after filter
                                        console.log('🔍 After filter - imageUrls count:', imageUrls.length, 'keptMediaUrls:', keptMediaUrls.length)
                                        
                                        if (imageUrls.length === 0) {
                                          console.log('🔍 No images - returning early')
                                          return (
                                            <div className="text-sm text-gray-500">
                                              No images available for refinement
                                            </div>
                                          )
                                        }
                                        
                                        // Debug: Log before mapping to see what we're working with
                                        const currentIsGenerating = isGeneratingAI.get(post.id) || false
                                        console.log('🔍 Before mapping images - ALWAYS LOG:', {
                                          postId: post.id,
                                          imageUrlsCount: imageUrls.length,
                                          selectedImageUrl: selectedImageUrl?.substring(0, 50),
                                          selectedImageInArray: selectedImageUrl ? imageUrls.includes(selectedImageUrl) : false,
                                          isGeneratingAI: currentIsGenerating,
                                          isGeneratingAIEntries: Array.from(isGeneratingAI.entries()),
                                          refinedImageUrl: refinedImageUrl?.substring(0, 50),
                                          isImageRefinementMode
                                        })
                                        
                                        return (
                                          <div 
                                            className="flex flex-wrap gap-2 overflow-visible" 
                                            data-refinement-mode="image"
                                            style={{ touchAction: 'pan-y', paddingTop: '8px', paddingRight: '8px' }}
                                            onDragStart={(e) => {
                                              e.preventDefault()
                                              e.stopPropagation()
                                              return false
                                            }}
                                            onDragOver={(e) => {
                                              e.preventDefault()
                                              e.stopPropagation()
                                              return false
                                            }}
                                            onDrop={(e) => {
                                              e.preventDefault()
                                              e.stopPropagation()
                                              return false
                                            }}
                                          >
                                            {imageUrls.map((url, index) => {
                                              const isSelectedForRefinement = url === selectedImageUrl
                                              const imageUrl = getImageUrl(url) || url
                                              // Get generating state directly from Map for reactivity
                                              const isGenerating = isGeneratingAI.get(post.id) || false
                                              
                                              // Debug: Log for every image in the map
                                              if (index === 0 || isSelectedForRefinement) {
                                                console.log('🔍 Mapping image:', {
                                                  index,
                                                  url: url.substring(0, 50),
                                                  isSelectedForRefinement,
                                                  selectedImageUrl: selectedImageUrl?.substring(0, 50),
                                                  isGeneratingAI: isGenerating
                                                })
                                              }
                                              
                                              return (
                                                <div key={url} className="relative group overflow-visible">
                                                  <div
                                                    role="button"
                                                    tabIndex={0}
                                                    data-refinement-image="true"
                                                    draggable={false}
                                                    className={cn(
                                                      "w-24 h-24 rounded-lg border bg-gray-50 overflow-hidden flex items-center justify-center transition-all duration-200 focus:outline-none focus:ring-2 focus:ring-palette-gold/50 cursor-pointer",
                                                      isSelectedForRefinement
                                                        ? "border-2 border-palette-gold shadow-md ring-2 ring-palette-gold/20 bg-palette-gold/5"
                                                        : "border-2 border-gray-300 hover:border-gray-400 hover:bg-gray-100"
                                                    )}
                                                    onDragStart={(e) => {
                                                      console.log('Drag start prevented on refinement image')
                                                      e.preventDefault()
                                                      e.stopPropagation()
                                                      return false
                                                    }}
                                                    onDrag={(e) => {
                                                      e.preventDefault()
                                                      e.stopPropagation()
                                                      return false
                                                    }}
                                                    onDragEnd={(e) => {
                                                      e.preventDefault()
                                                      e.stopPropagation()
                                                      return false
                                                    }}
                                                    onMouseDown={(e) => {
                                                      // Prevent drag initiation
                                                      e.preventDefault()
                                                      e.stopPropagation()
                                                    }}
                                                    onPointerDown={(e) => {
                                                      e.preventDefault()
                                                      e.stopPropagation()
                                                    }}
                                                    onTouchStart={(e) => {
                                                      e.preventDefault()
                                                      e.stopPropagation()
                                                    }}
                                                    onKeyDown={(e) => {
                                                      if (e.key === 'Enter' || e.key === ' ') {
                                                        e.preventDefault()
                                                        const newSelection = new Map(selectedImageForRefinement)
                                                        const existing = selectedImageForRefinement.get(post.id)
                                                        newSelection.set(post.id, { original: url, refined: existing?.refined })
                                                        setSelectedImageForRefinement(newSelection)
                                                      }
                                                    }}
                                                    onClick={(e) => {
                                                      e.preventDefault()
                                                      e.stopPropagation()
                                                      console.log('✅ Image clicked in refinement mode', { 
                                                        postId: post.id, 
                                                        url: url.substring(0, 50),
                                                        eventType: e.type,
                                                        target: e.target,
                                                        currentTarget: e.currentTarget
                                                      })
                                                      const newSelection = new Map(selectedImageForRefinement)
                                                      const existing = selectedImageForRefinement.get(post.id)
                                                      newSelection.set(post.id, { original: url, refined: existing?.refined })
                                                      setSelectedImageForRefinement(newSelection)
                                                    }}
                                                    style={{ 
                                                      touchAction: 'manipulation',
                                                      userSelect: 'none',
                                                      WebkitUserSelect: 'none',
                                                      WebkitTouchCallout: 'none'
                                                    }}
                                                  >
                                                    <Image
                                                      src={imageUrl}
                                                      alt={`Media ${index + 1}`}
                                                      width={96}
                                                      height={96}
                                                      className="object-cover w-full h-full pointer-events-none"
                                                      unoptimized
                                                      draggable={false}
                                                    />
                                                    {/* Preview icon button */}
                                                    <button
                                                      type="button"
                                                      className="absolute top-1 left-1 w-6 h-6 rounded-full bg-black/60 hover:bg-black/80 flex items-center justify-center z-30 transition-colors"
                                                      onClick={(e) => {
                                                        e.preventDefault()
                                                        e.stopPropagation()
                                                        setSelectedMediaUrls(imageUrls)
                                                        setSelectedMediaIndex(index)
                                                      }}
                                                      title="Preview image"
                                                    >
                                                      <Eye className="w-3.5 h-3.5 text-white" />
                                                    </button>
                                                    {isSelectedForRefinement && (
                                                      <div className="absolute inset-0 bg-palette-gold/20 flex items-center justify-center pointer-events-none z-20">
                                                        <div className="bg-palette-gold rounded-full p-1.5">
                                                          <Check className="w-4 h-4 text-white" />
                                                        </div>
                                                      </div>
                                                    )}
                                                  </div>
                                                  {/* Discard/Remove button - positioned relative to wrapper */}
                                                  <button
                                                    type="button"
                                                    className="absolute -top-2 -right-2 w-5 h-5 bg-red-500 text-white rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity text-xs z-10"
                                                    onClick={async (e) => {
                                                      e.preventDefault()
                                                      e.stopPropagation()
                                                      
                                                      // Remove image from keptMediaUrls
                                                      let updatedUrls: string[] = []
                                                      setKeptMediaUrls(prev => {
                                                        updatedUrls = prev.filter(u => u !== url)
                                                        return updatedUrls
                                                      })
                                                      
                                                      // If this is the selected image for refinement, clear selection
                                                      setSelectedImageForRefinement(prev => {
                                                        const imageSelection = prev.get(post.id)
                                                        if (imageSelection?.original === url) {
                                                          const newSelection = new Map(prev)
                                                          newSelection.delete(post.id)
                                                          return newSelection
                                                        }
                                                        // If this is the refined image, also clear it
                                                        if (imageSelection?.refined === url) {
                                                          const newSelection = new Map(prev)
                                                          const current = prev.get(post.id)
                                                          if (current) {
                                                            newSelection.set(post.id, { original: current.original })
                                                          }
                                                          return newSelection
                                                        }
                                                        return prev
                                                      })
                                                      
                                                      // Update post if editing
                                                      if (editingPost?.id === post.id) {
                                                        const postToUpdate = reviewPosts.find(p => p.id === post.id)
                                                        if (postToUpdate && user) {
                                                          await fetch('/api/posts/update', {
                                                            method: 'PUT',
                                                            headers: { 'Content-Type': 'application/json' },
                                                            body: JSON.stringify({
                                                              postId: post.id,
                                                              content: {
                                                                text: postToUpdate.content.text,
                                                                mediaUrls: updatedUrls
                                                              },
                                                              scheduledFor: postToUpdate.scheduledFor.toISOString(),
                                                              platforms: postToUpdate.platforms,
                                                              userId: user.uid
                                                            })
                                                          })
                                                          await refreshPosts()
                                                        }
                                                      }
                                                    }}
                                                    title="Remove image"
                                                  >
                                                    <XIcon className="h-3 w-3" />
                                                  </button>
                                                  
                                                  {/* Show refined image right after selected image (only when not generating a new refinement) */}
                                                  {isSelectedForRefinement && refinedImageUrl && !currentIsGenerating && isImageRefinementMode && (
                                                    <div className="relative w-24 h-24 rounded-lg border-2 border-green-500 shadow-lg bg-gray-50 overflow-visible">
                                                      <div className="relative w-full h-full overflow-hidden rounded-lg">
                                                        <Image
                                                          src={getImageUrl(refinedImageUrl) || refinedImageUrl}
                                                          alt="Refined image"
                                                          width={96}
                                                          height={96}
                                                          className="object-cover w-full h-full"
                                                          unoptimized
                                                        />
                                                        {/* Badge indicating this is a refined version */}
                                                        <div className="absolute top-1 left-1 bg-green-500 text-white text-xs px-1.5 py-0.5 rounded font-medium">
                                                          New
                                                        </div>
                                                      </div>
                                                      {/* Accept/Discard buttons */}
                                                      <div className="absolute -top-2 -right-2 flex gap-1 z-50">
                                                        <button
                                                          type="button"
                                                          onClick={async () => {
                                                            // Accept: Replace original with refined
                                                            const originalIndex = keptMediaUrls.indexOf(selectedImageUrl)
                                                            if (originalIndex >= 0) {
                                                              const updatedUrls = [...keptMediaUrls]
                                                              updatedUrls[originalIndex] = refinedImageUrl
                                                              setKeptMediaUrls(updatedUrls)
                                                              
                                                              // Remove refined from list if it was added
                                                              const refinedIndex = updatedUrls.indexOf(refinedImageUrl, originalIndex + 1)
                                                              if (refinedIndex >= 0) {
                                                                updatedUrls.splice(refinedIndex, 1)
                                                                setKeptMediaUrls(updatedUrls)
                                                              }
                                                              
                                                              // Save to post
                                                              const postToUpdate = reviewPosts.find(p => p.id === post.id)
                                                              if (postToUpdate) {
                                                                const finalMediaUrls = editingPost?.id === post.id 
                                                                  ? updatedUrls 
                                                                  : (postToUpdate.content.mediaUrls || [])
                                                                if (originalIndex < finalMediaUrls.length) {
                                                                  finalMediaUrls[originalIndex] = refinedImageUrl
                                                                }
                                                                
                                                                if (user) {
                                                                  await fetch('/api/posts/update', {
                                                                    method: 'PUT',
                                                                    headers: { 'Content-Type': 'application/json' },
                                                                    body: JSON.stringify({
                                                                      postId: post.id,
                                                                      content: {
                                                                        text: postToUpdate.content.text,
                                                                        mediaUrls: finalMediaUrls
                                                                      },
                                                                      scheduledFor: postToUpdate.scheduledFor.toISOString(),
                                                                      platforms: postToUpdate.platforms,
                                                                      userId: user.uid
                                                                    })
                                                                  })
                                                                }
                                                                await refreshPosts()
                                                              }
                                                            }
                                                            
                                                            // Update state
                                                            const newSelection = new Map(selectedImageForRefinement)
                                                            const current = selectedImageForRefinement.get(post.id)
                                                            if (current) {
                                                              newSelection.set(post.id, { original: refinedImageUrl })
                                                            }
                                                            setSelectedImageForRefinement(newSelection)
                                                          }}
                                                          className="w-6 h-6 bg-green-600 hover:bg-green-700 text-white rounded-full flex items-center justify-center shadow-lg transition-colors"
                                                          title="Accept refined image"
                                                        >
                                                          <CheckCircle className="w-4 h-4" />
                                                        </button>
                                                        <button
                                                          type="button"
                                                          onClick={() => {
                                                            // Discard: Remove refined image from keptMediaUrls and state
                                                            setKeptMediaUrls(prev => prev.filter(url => url !== refinedImageUrl))
                                                            const newSelection = new Map(selectedImageForRefinement)
                                                            const current = selectedImageForRefinement.get(post.id)
                                                            if (current) {
                                                              newSelection.set(post.id, { original: current.original })
                                                            }
                                                            setSelectedImageForRefinement(newSelection)
                                                          }}
                                                          className="w-6 h-6 bg-red-600 hover:bg-red-700 text-white rounded-full flex items-center justify-center shadow-lg transition-colors"
                                                          title="Discard refined image"
                                                        >
                                                          <XCircle className="w-4 h-4" />
                                                        </button>
                                                      </div>
                                                    </div>
                                                  )}
                                                </div>
                                              )
                                            })}
                                            
                                          </div>
                                        )
                                      }
                                      
                                      // Normal editing mode with drag and drop enabled
                                      // IMPORTANT: Double-check we're NOT in refinement mode before rendering DndContext
                                      const doubleCheckRefinementMode = refinementModes.get(post.id) === 'image'
                                      
                                      console.log('🔍 About to check if should use DndContext:', {
                                        postId: post.id,
                                        doubleCheckRefinementMode,
                                        finalRefinementModeCheck,
                                        refinementMode: refinementModes.get(post.id),
                                        willUseDndContext: !doubleCheckRefinementMode
                                      })
                                      
                                      if (doubleCheckRefinementMode) {
                                        console.error('❌ ERROR: Should not reach DndContext path when in refinement mode! Rendering refinement UI instead.', {
                                          postId: post.id,
                                          refinementMode: refinementModes.get(post.id)
                                        })
                                        // Fallback: render refinement mode UI
                                        const imageUrls = keptMediaUrls.filter(url => {
                                          const pathMatch = url.match(/\/o\/(.+?)(\?|$)/) || url.match(/storage\.googleapis\.com\/(.+?)(\?|$)/)
                                          const path = pathMatch ? decodeURIComponent(pathMatch[1]) : url
                                          return /\.(jpg|jpeg|png|gif|webp|bmp|svg)$/i.test(path) || 
                                                 /\.(jpg|jpeg|png|gif|webp|bmp|svg)$/i.test(url) || 
                                                 url.includes('image') ||
                                                 url.includes('generated-image')
                                        })
                                        return (
                                          <div className="flex flex-wrap gap-2">
                                            {imageUrls.map((url) => {
                                              const isSelected = url === selectedImageUrl
                                              return (
                                                <div
                                                  key={url}
                                                  role="button"
                                                  onClick={() => {
                                                    const newSelection = new Map(selectedImageForRefinement)
                                                    const existing = selectedImageForRefinement.get(post.id)
                                                    newSelection.set(post.id, { original: url, refined: existing?.refined })
                                                    setSelectedImageForRefinement(newSelection)
                                                  }}
                                                  className={cn(
                                                    "relative w-24 h-24 rounded-lg border-2 cursor-pointer",
                                                    isSelected ? "border-palette-gold" : "border-gray-300"
                                                  )}
                                                >
                                                  <Image
                                                    src={getImageUrl(url) || url}
                                                    alt="Media"
                                                    width={96}
                                                    height={96}
                                                    className="object-cover w-full h-full"
                                                    unoptimized
                                                    draggable={false}
                                                  />
                                                </div>
                                              )
                                            })}
                                          </div>
                                        )
                                      }
                                      
                                      console.log('✅ Using DndContext (normal editing mode, NOT in refinement mode)', {
                                        postId: post.id,
                                        refinementMode: refinementModes.get(post.id)
                                      })
                                      
                                      return (
                                        <DndContext
                                          sensors={sensors}
                                          collisionDetection={closestCenter}
                                          onDragEnd={(event) => handleMediaDragEnd(event, keptMediaUrls, setKeptMediaUrls)}
                                        >
                                          <SortableContext items={keptMediaUrls} strategy={horizontalListSortingStrategy}>
                                            {keptMediaUrls.map((url, index) => {
                                              return (
                                                <SortableMediaItem
                                                  key={url}
                                                  url={url}
                                                  index={index}
                                                  isEditing={true}
                                                  isImageRefinementMode={false}
                                                  onClick={() => {
                                                    const clickedIndex = keptMediaUrls.indexOf(url)
                                                    setSelectedMediaUrls(keptMediaUrls)
                                                    setSelectedMediaIndex(clickedIndex >= 0 ? clickedIndex : 0)
                                                  }}
                                                  onRemove={() => {
                                                    setKeptMediaUrls(prev => prev.filter((_, i) => i !== index))
                                                  }}
                                                />
                                              )
                                            })}
                                          </SortableContext>
                                        </DndContext>
                                      )
                                    })()
                                  ) : (
                                    // Show non-sortable media when not editing (read-only view)
                                    post.content.mediaUrls.map((url, index) => {
                                        const pathMatch = url.match(/\/o\/(.+?)(\?|$)/) || url.match(/storage\.googleapis\.com\/(.+?)(\?|$)/)
                                        const path = pathMatch ? decodeURIComponent(pathMatch[1]) : url
                                        const isImage = /\.(jpg|jpeg|png|gif|webp|bmp|svg)$/i.test(path) || 
                                                       /\.(jpg|jpeg|png|gif|webp|bmp|svg)$/i.test(url) || 
                                                       url.includes('image') ||
                                                       url.includes('generated-image')
                                        const isVideo = /\.(mp4|mov|avi|wmv|flv|webm|mkv|m4v|3gp)$/i.test(path) || 
                                                       /\.(mp4|mov|avi|wmv|flv|webm|mkv|m4v|3gp)$/i.test(url) || 
                                                       url.includes('video')
                                        
                                        const imageUrl = isImage ? (getImageUrl(url) || url) : url
                                        
                                        return (
                                          <div key={url} className="relative">
                                            <div 
                                              className="w-24 h-24 rounded-lg border border-gray-300 bg-gray-50 overflow-hidden flex items-center justify-center cursor-pointer hover:opacity-80 transition-opacity"
                                              onClick={() => {
                                                // Open media preview
                                                const clickedIndex = post.content.mediaUrls!.indexOf(url)
                                                setSelectedMediaUrls(post.content.mediaUrls!)
                                                setSelectedMediaIndex(clickedIndex >= 0 ? clickedIndex : 0)
                                              }}
                                            >
                                              {isImage ? (
                                                <Image
                                                  src={imageUrl}
                                                  alt={`Media ${index + 1}`}
                                                  width={96}
                                                  height={96}
                                                  className="object-cover w-full h-full"
                                                  unoptimized
                                                  onError={(e) => {
                                                    const target = e.target as HTMLImageElement
                                                    target.style.display = 'none'
                                                    const parent = target.parentElement
                                                    if (parent) {
                                                      parent.innerHTML = `
                                                        <div class="flex flex-col items-center justify-center p-2">
                                                          <svg class="h-8 w-8 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                                            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                                                          </svg>
                                                          <span class="text-xs text-gray-500 mt-1">Image</span>
                                                        </div>
                                                      `
                                                    }
                                                  }}
                                                />
                                              ) : isVideo ? (
                                                <div className="relative w-full h-full group cursor-pointer" onClick={(e) => {
                                                  e.stopPropagation()
                                                  const clickedIndex = post.content.mediaUrls!.indexOf(url)
                                                  setSelectedMediaUrls(post.content.mediaUrls!)
                                                  setSelectedMediaIndex(clickedIndex >= 0 ? clickedIndex : 0)
                                                }}>
                                                  <video
                                                    src={url}
                                                    className="w-full h-full object-cover"
                                                    preload="metadata"
                                                    muted
                                                    playsInline
                                                  />
                                                  <div className="play-icon-overlay absolute inset-0 flex items-center justify-center bg-black/20 group-hover:bg-black/30 transition-colors">
                                                    <div className="bg-black/50 rounded-full p-2">
                                                      <Play className="w-6 h-6 text-white fill-white" />
                                                    </div>
                                                  </div>
                                                </div>
                                              ) : (
                                                <div className="flex flex-col items-center justify-center p-2">
                                                  <FileText className="h-8 w-8 text-gray-400" />
                                                  <span className="text-xs text-gray-500 mt-1">File</span>
                                                </div>
                                              )}
                                            </div>
                                          </div>
                                        )
                                      })
                                  )}
                                </div>
                                )
                              })()}
                        </>
                      )}
                    </div>
                  </div>
                </div>
              </div>
              
              {/* Media Management - Always visible when post is selected */}
              {selectedPostId === post.id && (() => {
                const decision = getPostReviewDecision(post.id)
                const hasDecision = !!decision
                
                return (
                  <div className="-mt-2 mb-1">
                    <div className="flex gap-2 items-center overflow-x-auto scrollbar-thin scrollbar-thumb-gray-300 scrollbar-track-transparent" style={{ scrollbarWidth: 'thin' }}>
                      {/* Use keptMediaUrls if editing, otherwise use post.content.mediaUrls */}
                      {(() => {
                        const currentMediaUrls = editingPost?.id === post.id && keptMediaUrls.length > 0
                          ? keptMediaUrls
                          : (post.content.mediaUrls || [])
                      
                      // Check if we're in image refinement mode for this post
                      const currentRefinementMode = refinementModes.get(post.id)
                      const isImageRefinementMode = currentRefinementMode === 'image'
                      const imageSelection = selectedImageForRefinement.get(post.id)
                      const selectedImageUrl = imageSelection?.original
                      
                      // If in image refinement mode, render selectable buttons
                      if (isImageRefinementMode && currentMediaUrls.length > 0) {
                        const imageUrls = currentMediaUrls.filter(url => {
                          const pathMatch = url.match(/\/o\/(.+?)(\?|$)/) || url.match(/storage\.googleapis\.com\/(.+?)(\?|$)/)
                          const path = pathMatch ? decodeURIComponent(pathMatch[1]) : url
                          return /\.(jpg|jpeg|png|gif|webp|bmp|svg)$/i.test(path) || 
                                 /\.(jpg|jpeg|png|gif|webp|bmp|svg)$/i.test(url) || 
                                 url.includes('image') ||
                                 url.includes('generated-image')
                        })
                        
                        return (
                          <div className="flex gap-2 items-center flex-shrink-0">
                            {imageUrls.map((url, index) => {
                              const isSelected = url === selectedImageUrl
                              return (
                                <div
                                  key={url}
                                  role="button"
                                  tabIndex={0}
                                  draggable={false}
                                  className={cn(
                                    "relative group w-24 h-24 rounded-lg border-2 cursor-pointer overflow-visible",
                                    isSelected ? "border-palette-gold bg-palette-gold/5" : "border-gray-300"
                                  )}
                                  onClick={(e) => {
                                    e.preventDefault()
                                    e.stopPropagation()
                                    const newSelection = new Map(selectedImageForRefinement)
                                    const existing = selectedImageForRefinement.get(post.id)
                                    newSelection.set(post.id, { original: url, refined: existing?.refined })
                                    setSelectedImageForRefinement(newSelection)
                                  }}
                                  onDragStart={(e) => e.preventDefault()}
                                  style={{ touchAction: 'manipulation' }}
                                >
                                  <Image
                                    src={getImageUrl(url) || url}
                                    alt={`Media ${index + 1}`}
                                    width={96}
                                    height={96}
                                    className="object-cover w-full h-full pointer-events-none"
                                    unoptimized
                                    draggable={false}
                                  />
                                  <button
                                    type="button"
                                    className="absolute top-1 left-1 w-6 h-6 rounded-full bg-black/60 hover:bg-black/80 flex items-center justify-center z-30 transition-colors"
                                    onClick={(e) => {
                                      e.preventDefault()
                                      e.stopPropagation()
                                      setSelectedMediaUrls(imageUrls)
                                      setSelectedMediaIndex(index)
                                    }}
                                    title="Preview image"
                                  >
                                    <Eye className="w-3.5 h-3.5 text-white" />
                                  </button>
                                  {editingPost?.id === post.id && (
                                    <button
                                      type="button"
                                      className="absolute -top-2 -right-2 w-5 h-5 bg-red-500 text-white rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity text-xs z-10"
                                      onClick={async (e) => {
                                        e.preventDefault()
                                        e.stopPropagation()
                                        
                                        if (editingPost?.id === post.id) {
                                          let updatedUrls: string[] = []
                                          setKeptMediaUrls(prev => {
                                            updatedUrls = prev.filter(u => u !== url)
                                            return updatedUrls
                                          })
                                          
                                          // Update post
                                          const postToUpdate = reviewPosts.find(p => p.id === post.id)
                                          if (postToUpdate && user) {
                                            await fetch('/api/posts/update', {
                                              method: 'PUT',
                                              headers: { 'Content-Type': 'application/json' },
                                              body: JSON.stringify({
                                                postId: post.id,
                                                content: {
                                                  text: postToUpdate.content.text,
                                                  mediaUrls: updatedUrls
                                                },
                                                scheduledFor: postToUpdate.scheduledFor.toISOString(),
                                                platforms: postToUpdate.platforms,
                                                userId: user.uid
                                              })
                                            })
                                            await refreshPosts()
                                          }
                                        }
                                      }}
                                      title="Remove image"
                                    >
                                      <XIcon className="h-3 w-3" />
                                    </button>
                                  )}
                                  {isSelected && (
                                    <div className="absolute inset-0 bg-palette-gold/20 flex items-center justify-center pointer-events-none z-20">
                                      <div className="bg-palette-gold rounded-full p-1.5">
                                        <Check className="w-4 h-4 text-white" />
                                      </div>
                                    </div>
                                  )}
                                </div>
                              )
                            })}
                          </div>
                        )
                      }
                      
                      // Normal mode - show media with drag and drop if editing
                      if (editingPost?.id === post.id && currentMediaUrls.length > 0) {
                        return (
                          <div className="flex gap-2 items-center flex-shrink-0 overflow-visible">
                            <DndContext
                              sensors={sensors}
                              collisionDetection={closestCenter}
                              onDragEnd={(event) => handleMediaDragEnd(event, keptMediaUrls, setKeptMediaUrls)}
                            >
                              <SortableContext items={keptMediaUrls} strategy={horizontalListSortingStrategy}>
                                {keptMediaUrls.map((url, index) => (
                                  <SortableMediaItem
                                    key={url}
                                    url={url}
                                    index={index}
                                    isEditing={true}
                                    isImageRefinementMode={false}
                                    onClick={() => {
                                      const clickedIndex = keptMediaUrls.indexOf(url)
                                      setSelectedMediaUrls(keptMediaUrls)
                                      setSelectedMediaIndex(clickedIndex >= 0 ? clickedIndex : 0)
                                    }}
                                    onRemove={() => {
                                      setKeptMediaUrls(prev => prev.filter((_, i) => i !== index))
                                    }}
                                  />
                                ))}
                              </SortableContext>
                            </DndContext>
                            {/* New Media Files - render inline with images for consistent spacing */}
                            {newMediaFiles.map((file, index) => (
                              <div key={`new-${index}`} className="relative group">
                                <div className="w-24 h-24 rounded-lg border border-gray-300 bg-gray-50 overflow-hidden">
                                  {file.preview ? (
                                    <Image
                                      src={file.preview}
                                      alt={`New media ${index + 1}`}
                                      width={96}
                                      height={96}
                                      className="object-cover w-full h-full"
                                      unoptimized
                                    />
                                  ) : (
                                    <div className="flex items-center justify-center h-full">
                                      <ImageIcon className="h-8 w-8 text-gray-400" />
                                    </div>
                                  )}
                                </div>
                                <button
                                  onClick={() => {
                                    if (file.preview) {
                                      URL.revokeObjectURL(file.preview)
                                    }
                                    setNewMediaFiles(prev => prev.filter((_, i) => i !== index))
                                  }}
                                  className="absolute -top-2 -right-2 w-6 h-6 bg-red-500 text-white rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
                                  disabled={isAutoSaving && newMediaFiles.length > 0}
                                >
                                  <XIcon className="h-4 w-4" />
                                </button>
                              </div>
                            ))}
                          </div>
                        )
                      }
                      
                      // Non-editing mode - show read-only media
                      if (currentMediaUrls.length > 0) {
                        return (
                          <div className="flex gap-2 items-center flex-shrink-0">
                            {currentMediaUrls.map((url, index) => {
                              const pathMatch = url.match(/\/o\/(.+?)(\?|$)/) || url.match(/storage\.googleapis\.com\/(.+?)(\?|$)/)
                              const path = pathMatch ? decodeURIComponent(pathMatch[1]) : url
                              const isImage = /\.(jpg|jpeg|png|gif|webp|bmp|svg)$/i.test(path) || 
                                             /\.(jpg|jpeg|png|gif|webp|bmp|svg)$/i.test(url) || 
                                             url.includes('image') ||
                                             url.includes('generated-image')
                              const isVideo = /\.(mp4|mov|avi|wmv|flv|webm|mkv|m4v|3gp)$/i.test(path) || 
                                              /\.(mp4|mov|avi|wmv|flv|webm|mkv|m4v|3gp)$/i.test(url) || 
                                              url.includes('video')
                              const imageUrl = isImage ? (getImageUrl(url) || url) : url
                              
                              return (
                                <div key={url} className="relative">
                                  <div 
                                    className="w-24 h-24 rounded-lg border border-gray-300 bg-gray-50 overflow-hidden flex items-center justify-center cursor-pointer hover:opacity-80 transition-opacity"
                                    onClick={() => {
                                      const clickedIndex = currentMediaUrls.indexOf(url)
                                      setSelectedMediaUrls(currentMediaUrls)
                                      setSelectedMediaIndex(clickedIndex >= 0 ? clickedIndex : 0)
                                    }}
                                  >
                                    {isImage ? (
                                      <Image
                                        src={imageUrl}
                                        alt={`Media ${index + 1}`}
                                        width={96}
                                        height={96}
                                        className="object-cover w-full h-full"
                                        unoptimized
                                      />
                                    ) : isVideo ? (
                                      <div className="relative w-full h-full group cursor-pointer">
                                        <video
                                          src={url}
                                          className="w-full h-full object-cover"
                                          preload="metadata"
                                          muted
                                          playsInline
                                        />
                                        <div className="play-icon-overlay absolute inset-0 flex items-center justify-center bg-black/20 group-hover:bg-black/30 transition-colors">
                                          <div className="bg-black/50 rounded-full p-2">
                                            <Play className="w-6 h-6 text-white fill-white" />
                                          </div>
                                        </div>
                                      </div>
                                    ) : (
                                      <div className="flex flex-col items-center justify-center p-2">
                                        <FileText className="h-8 w-8 text-gray-400" />
                                        <span className="text-xs text-gray-500 mt-1">File</span>
                                      </div>
                                    )}
                                  </div>
                                </div>
                              )
                            })}
                          </div>
                        )
                      }
                      
                      // Show newMediaFiles in a separate container only when there are no existing images
                      if (editingPost?.id === post.id && currentMediaUrls.length === 0 && newMediaFiles.length > 0) {
                        return (
                          <div className="flex gap-2 items-center flex-shrink-0">
                            {newMediaFiles.map((file, index) => (
                              <div key={`new-${index}`} className="relative group">
                                <div className="w-24 h-24 rounded-lg border border-gray-300 bg-gray-50 overflow-hidden">
                                  {file.preview ? (
                                    <Image
                                      src={file.preview}
                                      alt={`New media ${index + 1}`}
                                      width={96}
                                      height={96}
                                      className="object-cover w-full h-full"
                                      unoptimized
                                    />
                                  ) : (
                                    <div className="flex items-center justify-center h-full">
                                      <ImageIcon className="h-8 w-8 text-gray-400" />
                                    </div>
                                  )}
                                </div>
                                <button
                                  onClick={() => {
                                    if (file.preview) {
                                      URL.revokeObjectURL(file.preview)
                                    }
                                    setNewMediaFiles(prev => prev.filter((_, i) => i !== index))
                                  }}
                                  className="absolute -top-2 -right-2 w-6 h-6 bg-red-500 text-white rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
                                  disabled={isAutoSaving && newMediaFiles.length > 0}
                                >
                                  <XIcon className="h-4 w-4" />
                                </button>
                              </div>
                            ))}
                          </div>
                        )
                      }
                      
                      return null
                    })()}
                    
                    {/* Upload Button - Always visible when post is selected */}
                    <button
                      onClick={() => {
                        // Initialize editing if not already editing
                        if (editingPost?.id !== post.id) {
                          setEditingPost(post)
                          setEditContent(post.content.text || '')
                          setEditDate(post.scheduledFor.toISOString().split('T')[0])
                          const hours = post.scheduledFor.getHours().toString().padStart(2, '0')
                          const minutes = post.scheduledFor.getMinutes().toString().padStart(2, '0')
                          setEditTime(`${hours}:${minutes}`)
                          setEditPlatforms(post.platforms || [])
                          setKeptMediaUrls(post.content.mediaUrls || [])
                        }
                        setMediaSelectionDialogOpen(true)
                      }}
                      className={cn(
                        "w-24 h-24 rounded-lg border-2 border-dashed transition-all duration-200 flex items-center justify-center group flex-shrink-0",
                        hasDecision
                          ? "border-gray-200 bg-gray-100 cursor-not-allowed"
                          : "border-gray-300 bg-gray-50 hover:border-purple-400 hover:bg-purple-50"
                      )}
                      aria-label="Add media"
                      disabled={hasDecision || (isAutoSaving && newMediaFiles.length > 0)}
                    >
                      <Upload className={cn(
                        "w-6 h-6 transition-colors",
                        hasDecision ? "text-gray-300" : "text-gray-400 group-hover:text-purple-500"
                      )} />
                    </button>
                  </div>
                </div>
                )
              })()}
              
              {/* AI Prompt Input Component */}
              <div className="mt-6">
                <div className="flex flex-col gap-3">
                  {/* Refinement Mode Selector - Show when there's existing content and post is selected */}
                  {post.content.text.trim() && selectedPostId === post.id && (
                    <div className="flex items-center gap-2 text-xs text-gray-600">
                      <span className="font-medium">Refine:</span>
                      <div className="flex gap-1">
                        <button
                          onClick={() => {
                            const newModes = new Map(refinementModes)
                            newModes.set(post.id, 'text')
                            setRefinementModes(newModes)
                            
                            // Clear image selection when switching to text mode
                            if (selectedImageForRefinement.has(post.id)) {
                              const newSelection = new Map(selectedImageForRefinement)
                              newSelection.delete(post.id)
                              setSelectedImageForRefinement(newSelection)
                            }
                          }}
                          className={cn(
                            "px-2.5 py-1 rounded-md transition-colors duration-200",
                            (refinementModes.get(post.id) || 'text') === 'text'
                              ? "bg-purple-100 text-purple-700 font-medium"
                              : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                          )}
                          disabled={isGeneratingAI.get(post.id) || false}
                        >
                          Text
                        </button>
                        {post.content.mediaUrls && post.content.mediaUrls.some(url => {
                          const urlLower = url.toLowerCase()
                          return urlLower.includes('.jpg') || urlLower.includes('.jpeg') || urlLower.includes('.png') || urlLower.includes('.webp') || urlLower.includes('image')
                        }) && (
                          <>
                        <button
                          onClick={() => {
                            console.log('Image refinement button clicked', { postId: post.id, currentMode: refinementModes.get(post.id) })
                            const newModes = new Map(refinementModes)
                            newModes.set(post.id, 'image')
                            setRefinementModes(newModes)
                            console.log('Refinement mode set to image', { postId: post.id, newModes: Array.from(newModes.entries()) })
                            
                            // Auto-select first image if none selected - use keptMediaUrls if editing, otherwise post.content.mediaUrls
                            const mediaUrlsToCheck = editingPost?.id === post.id && keptMediaUrls.length > 0 
                              ? keptMediaUrls 
                              : post.content.mediaUrls || []
                            
                            if (!selectedImageForRefinement.get(post.id) && mediaUrlsToCheck.length > 0) {
                              const firstImageUrl = mediaUrlsToCheck.find(url => {
                                const pathMatch = url.match(/\/o\/(.+?)(\?|$)/) || url.match(/storage\.googleapis\.com\/(.+?)(\?|$)/)
                                const path = pathMatch ? decodeURIComponent(pathMatch[1]) : url
                                return /\.(jpg|jpeg|png|gif|webp|bmp|svg)$/i.test(path) || 
                                       /\.(jpg|jpeg|png|gif|webp|bmp|svg)$/i.test(url) || 
                                       url.includes('image') ||
                                       url.includes('generated-image')
                              })
                              if (firstImageUrl) {
                                const newSelection = new Map(selectedImageForRefinement)
                                newSelection.set(post.id, { original: firstImageUrl })
                                setSelectedImageForRefinement(newSelection)
                                console.log('Auto-selected first image', { postId: post.id, imageUrl: firstImageUrl.substring(0, 50) })
                              }
                            }
                          }}
                          className={cn(
                            "px-2.5 py-1 rounded-md transition-colors duration-200",
                            refinementModes.get(post.id) === 'image'
                              ? "bg-purple-100 text-purple-700 font-medium"
                              : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                          )}
                          disabled={isGeneratingAI.get(post.id) || false}
                        >
                          Image
                        </button>
                          </>
                        )}
                      </div>
                    </div>
                  )}
                  
                  <div className="relative group">
                    {/* Block overlay when not in editing mode */}
                    {editingPost?.id !== post.id && (
                      <div className="absolute inset-0 bg-white/90 backdrop-blur-sm rounded-lg z-10 flex items-center justify-center border-2 border-gray-200 overflow-hidden">
                        {/* Diagonal cross lines pattern */}
                        <div className="absolute inset-0 opacity-20">
                          <div className="absolute inset-0" style={{
                            backgroundImage: `repeating-linear-gradient(
                              45deg,
                              transparent,
                              transparent 10px,
                              rgba(156, 163, 175, 0.3) 10px,
                              rgba(156, 163, 175, 0.3) 11px
                            ),
                            repeating-linear-gradient(
                              -45deg,
                              transparent,
                              transparent 10px,
                              rgba(156, 163, 175, 0.3) 10px,
                              rgba(156, 163, 175, 0.3) 11px
                            )`
                          }} />
                        </div>
                        <div className="text-sm text-gray-600 font-medium relative z-10">
                          AI refinement is only available when editing the post.
                        </div>
                      </div>
                    )}
                    {/* Block overlay when in image refinement mode and no image is selected */}
                    {editingPost?.id === post.id && refinementModes.get(post.id) === 'image' && !selectedImageForRefinement.get(post.id)?.original && (
                      <div className="absolute inset-0 bg-white/90 backdrop-blur-sm rounded-lg z-10 flex items-center justify-center border-2 border-gray-200">
                        <div className="text-sm text-gray-600 font-medium">
                          Click an image above to select it for refinement
                        </div>
                      </div>
                    )}
                    
                    <div className="absolute inset-0 bg-gradient-to-r from-palette-gold/5 via-transparent to-transparent rounded-lg opacity-0 group-hover:opacity-100 transition-opacity duration-200 pointer-events-none" />
                    <Textarea
                      placeholder="Enter a prompt to refine or regenerate this post content..."
                      value={aiPrompts.get(post.id) || ''}
                      onChange={(e) => {
                        const newPrompts = new Map(aiPrompts)
                        newPrompts.set(post.id, e.target.value)
                        setAiPrompts(newPrompts)
                      }}
                      onKeyDown={(e) => {
                        // Submit on Enter (without Shift), prevent default newline
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault()
                          const prompt = aiPrompts.get(post.id) || ''
                          if (prompt.trim() && !isGeneratingAI.get(post.id)) {
                            handleAIPrompt(post.id, prompt)
                          }
                        }
                      }}
                      className="min-h-[100px] resize-none border-2 border-gray-200 pr-14 bg-gray-100 focus:bg-gray-50 focus:border-palette-gold/60 rounded-xl shadow-md hover:shadow-lg focus:shadow-xl transition-all duration-300 placeholder:text-gray-400 placeholder:font-normal text-gray-900 focus:ring-4 focus:ring-palette-gold/15 focus:ring-offset-0 backdrop-blur-sm"
                      disabled={editingPost?.id !== post.id || isGeneratingAI.get(post.id) || false || (refinementModes.get(post.id) === 'image' && !selectedImageForRefinement.get(post.id)?.original)}
                    />
                    <Button
                      onClick={() => {
                        const prompt = aiPrompts.get(post.id) || ''
                        if (prompt.trim()) {
                          handleAIPrompt(post.id, prompt)
                        }
                      }}
                      disabled={editingPost?.id !== post.id || !aiPrompts.get(post.id)?.trim() || isGeneratingAI.get(post.id) || false || (refinementModes.get(post.id) === 'image' && !selectedImageForRefinement.get(post.id))}
                      className="group absolute right-3 bottom-3 h-10 w-10 rounded-full bg-gradient-to-br from-palette-gold via-palette-gold to-amber-600 hover:from-palette-gold/95 hover:via-palette-gold/95 hover:to-amber-600/95 text-white border-0 p-0 flex items-center justify-center shadow-lg hover:shadow-xl hover:shadow-palette-gold/30 disabled:opacity-50 disabled:cursor-not-allowed transition-all duration-300 hover:scale-110 active:scale-100 ring-2 ring-palette-gold/20 hover:ring-palette-gold/40"
                    >
                      {isGeneratingAI.get(post.id) ? (
                        <Loader2 className="h-4 w-4 animate-spin text-white" />
                      ) : (
                        <Send className="h-4 w-4 text-white transition-transform duration-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                      )}
                    </Button>
                  </div>
                </div>
              </div>
                </div>
                
                {/* Right Column: Mobile Preview */}
                {previewVisible && (
                  <div className="hidden lg:block flex-shrink-0 sticky top-0 transition-all duration-300 ml-8">
                    <div className="flex justify-end">
                      {renderSingleMobilePreview(post)}
                    </div>
                  </div>
                )}
              </div>
              )
            })()}
            </div>
        ) : null}
      {/* Edit dialog removed in favor of inline editing */}

      {/* Hide native picker icons so chips keep a single left icon */}
      <style jsx global>{`
        .hide-picker::-webkit-calendar-picker-indicator { display: none; }
        .hide-picker::-webkit-inner-spin-button { display: none; }
        .hide-picker::-webkit-clear-button { display: none; }
        .hide-picker { -moz-appearance: textfield; }
        
        /* Custom scrollbar styling for post text areas */
        .post-textarea-scrollbar {
          scrollbar-width: thin;
          scrollbar-color: rgba(156, 163, 175, 0.5) transparent;
          padding-right: 0 !important;
        }
        
        .post-textarea-scrollbar::-webkit-scrollbar {
          width: 4px;
        }
        
        .post-textarea-scrollbar::-webkit-scrollbar-track {
          background: transparent;
        }
        
        .post-textarea-scrollbar::-webkit-scrollbar-thumb {
          background-color: rgba(156, 163, 175, 0.5);
          border-radius: 2px;
        }
        
        .post-textarea-scrollbar::-webkit-scrollbar-thumb:hover {
          background-color: rgba(156, 163, 175, 0.7);
        }
      `}</style>

      {/* Multi-Platform Preview Dialog */}
      {previewPost && (
        <Dialog open={!!previewPost} onOpenChange={(open) => !open && setPreviewPost(null)}>
          <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto bg-white">
            <DialogHeader>
              <DialogTitle className="text-2xl font-bold text-palette-navy">
                Post Preview - All Platforms
              </DialogTitle>
            </DialogHeader>
            <div className="mt-4">
              <MultiPlatformPreview
                post={previewPost}
                userName={user?.displayName || user?.email || 'User'}
                userHandle={user?.email?.split('@')[0] || 'username'}
                userAvatar={user?.photoURL || undefined}
              />
            </div>
          </DialogContent>
        </Dialog>
      )}

      {/* Media Preview Dialog */}
      {selectedMediaUrls && selectedMediaUrls.length > 0 && (
        <MediaPreviewDialog
          mediaUrls={selectedMediaUrls}
          initialIndex={selectedMediaIndex}
          open={!!selectedMediaUrls}
          onOpenChange={(open) => !open && setSelectedMediaUrls(null)}
        />
      )}

      {/* Media Selection Dialog */}
      {currentWorkspace && (
        <MediaSelectionDialog
          open={mediaSelectionDialogOpen}
          onOpenChange={setMediaSelectionDialogOpen}
          onSelectMedia={(newFiles) => {
            // Separate files that already have Firebase URLs (from gallery) vs new uploads
            const existingMediaUrls: string[] = []
            const filesToUpload: MediaFile[] = []
            
            newFiles.forEach(file => {
              // If file has firebaseUrl, it's from the gallery - add URL directly to keptMediaUrls
              if (file.firebaseUrl) {
                // Check if URL is already in keptMediaUrls to prevent duplicates
                if (!keptMediaUrls.includes(file.firebaseUrl)) {
                  existingMediaUrls.push(file.firebaseUrl)
                }
              } else {
                // New file to upload
                filesToUpload.push(file)
              }
            })
            
            // Check for mixing violations with all media (kept + existing + new)
            const allMediaUrls = [...keptMediaUrls, ...existingMediaUrls]
            const allMediaFiles = [...newMediaFiles, ...filesToUpload]
            const hasImages = allMediaUrls.some(url => /\.(jpg|jpeg|png|gif|webp|bmp|svg)$/i.test(url) || url.includes('image')) ||
                             allMediaFiles.some(f => f.type === 'image')
            const hasVideos = allMediaUrls.some(url => /\.(mp4|mov|avi|wmv|flv|webm|mkv|m4v|3gp)$/i.test(url) || url.includes('video')) ||
                             allMediaFiles.some(f => f.type === 'video')

            const selectedPlatformNames = new Set<string>()
            editPlatforms.forEach(accountId => {
              const account = socialAccounts.find(acc => acc.id === accountId)
              if (account?.platform) {
                selectedPlatformNames.add(account.platform.toLowerCase())
              }
            })

            let hasMixingViolation = false
            selectedPlatformNames.forEach(platform => {
              const specs = getPlatformSpecs(platform)
              if (specs && hasImages && hasVideos && !specs.canMixImageAndVideo) {
                toast.error(`${specs.displayName} does not allow mixing images and videos in the same post.`)
                hasMixingViolation = true
              }
            })

            if (!hasMixingViolation) {
              // Calculate updated values
              const updatedKeptMediaUrls = existingMediaUrls.length > 0 
                ? [...keptMediaUrls, ...existingMediaUrls]
                : keptMediaUrls
              const updatedNewMediaFiles = filesToUpload.length > 0
                ? [...newMediaFiles, ...filesToUpload]
                : newMediaFiles
              
              console.log('Media selected - existing URLs:', existingMediaUrls.length, 'new files:', filesToUpload.length)
              console.log('Updated keptMediaUrls:', updatedKeptMediaUrls.length, 'updated newMediaFiles:', updatedNewMediaFiles.length)
              
              // Update state
              if (existingMediaUrls.length > 0) {
                setKeptMediaUrls(updatedKeptMediaUrls)
              }
              if (filesToUpload.length > 0) {
                setNewMediaFiles(updatedNewMediaFiles)
              }
              
              // Trigger immediate save with explicit values to avoid closure issues
              // This ensures media is saved before user navigates away
              if (editingPost && (existingMediaUrls.length > 0 || filesToUpload.length > 0)) {
                console.log('Triggering immediate save for media changes')
                // Clear any pending autosave timeout
                if (autosaveTimeoutRef.current) {
                  clearTimeout(autosaveTimeoutRef.current)
                  autosaveTimeoutRef.current = null
                }
                // Save immediately with the updated values
                saveMediaChanges(updatedKeptMediaUrls, updatedNewMediaFiles).catch(error => {
                  console.error('Error in saveMediaChanges:', error)
                })
              } else {
                console.log('Not saving - no editingPost or no media changes')
              }
            }
          }}
          workspaceId={currentWorkspace.id}
          selectedPlatforms={editPlatforms}
          socialAccounts={socialAccounts}
          existingMediaFiles={newMediaFiles}
          acceptTypes={(() => {
            const selectedPlatformNames = new Set<string>()
            editPlatforms.forEach(accountId => {
              const account = socialAccounts.find(acc => acc.id === accountId)
              if (account?.platform) {
                selectedPlatformNames.add(account.platform.toLowerCase())
              }
            })

            const acceptTypes = new Set<string>()
            selectedPlatformNames.forEach(platform => {
              const specs = getPlatformSpecs(platform)
              if (specs) {
                Object.values(specs.mediaTypes).forEach(typeSpec => {
                  if (typeSpec) {
                    typeSpec.mimeTypes.forEach(mime => {
                      if (mime !== 'image/svg+xml' && mime !== 'image/webp') {
                        acceptTypes.add(mime)
                      }
                    })
                  }
                })
              }
            })

            if (acceptTypes.size === 0) {
              return 'image/jpeg,image/jpg,image/png,image/gif,image/avif,image/apng,video/*'
            } else {
              const filteredTypes = Array.from(acceptTypes).filter(type => type !== 'image/svg+xml' && type !== 'image/webp')
              if (filteredTypes.includes('image/*')) {
                filteredTypes.splice(filteredTypes.indexOf('image/*'), 1)
                filteredTypes.push('image/jpeg', 'image/jpg', 'image/png', 'image/gif', 'image/avif', 'image/apng')
              }
              return filteredTypes.join(',')
            }
          })()}
        />
      )}

      {/* Post Preview Dialog (for full edit mode) */}
      {selectedPostForPreview && (
        <PostPreviewDialog
          post={selectedPostForPreview}
          campaign={campaign}
          open={!!selectedPostForPreview}
          onOpenChange={(open) => !open && setSelectedPostForPreview(null)}
          onUpdate={async () => {
            await refreshPosts()
          }}
          onDelete={async () => {
            if (!selectedPostForPreview) return
            if (!canEditOrDeletePost(selectedPostForPreview)) {
              toast.error('Cannot delete posts that have been published or failed')
              return
            }
            // Don't allow deletion from preview in review mode
            toast.info('Please approve or edit posts from the review screen')
          }}
        />
      )}

            {/* Fixed Finish Review Button - Bottom Right */}
            {allPostsResolved && draftPosts.length > 0 && (
              <FixedActionButton
                onClick={handleFinishReview}
                disabled={isFinishingReview}
                loading={isFinishingReview}
                icon={<CheckCheck className="h-6 w-6" />}
                title="Finish review and process all decisions"
                className="bg-gradient-to-r from-green-600 to-green-700 hover:from-green-700 hover:to-green-800 text-white"
              >
                {isFinishingReview ? 'Processing...' : `Finish Review (${pendingDecisionsCount} decision${pendingDecisionsCount === 1 ? '' : 's'})`}
              </FixedActionButton>
            )}

            {/* Bulk Action Confirmation Dialog */}
            <BulkActionConfirmationDialog
              open={bulkActionDialog.open}
              onOpenChange={(open) => setBulkActionDialog({ ...bulkActionDialog, open })}
              onConfirm={bulkActionDialog.action === 'approve' ? confirmApproveAll : confirmDiscardAll}
              action={bulkActionDialog.action}
              count={bulkActionDialog.count}
            />
          </>
        )}
        </div>
      </div>
    </div>
  )
}


