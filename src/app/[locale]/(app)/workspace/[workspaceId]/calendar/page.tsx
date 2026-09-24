'use client'

import React, { useMemo, useState, useCallback } from 'react'
import { reportClientFailure } from '@/lib/client-failure';
import { reportHandledError } from '@/lib/error-reporting';
import {
  AlertTriangle,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Globe,
  Plus,
} from 'lucide-react'
import { RaisedButton } from '@/components/ui/raised-button'
import { AppEmptyState } from '@/components/ui/app-surface'
import { FirstRunBanner } from '@/components/onboarding/first-run-guide'
import { toast } from 'sonner'
import Image from 'next/image'
import { PostPreviewModal } from '@/components/posts/dialogs/post-preview-modal'
import { PostHoverPreviewWrapper } from '@/components/posts/previews/post-hover-preview'
import { ScheduledPost } from '@/types/database'
import { useWorkspace } from '@/contexts/workspace-context'
import { useAuth } from '@/components/auth/auth-context'
import { useParams, useRouter } from 'next/navigation'
import { DeletePostConfirmationDialog } from '@/components/posts/dialogs/delete-post-confirmation-dialog'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import { useTranslations, useLocale } from 'next-intl'
import { getPostOverallStatus } from '@/components/posts/shared/table-utils'
import { groupPostsByCampaign } from '@/components/posts/shared/post-groups'
import { getPlatformLogo } from '@/lib/platform-utils'
import { useIsMobile } from '@/hooks/use-mobile'
import { cn } from '@/lib/utils'

type PostStatus = 'scheduled' | 'published' | 'failed'
type CalendarView = 'month' | 'week' | 'list'

const CALENDAR_VIEWS: readonly CalendarView[] = ['month', 'week', 'list'] as const

/**
 * How many cards fit in a month cell before the overflow link.
 *
 * A cell is one sixth of the grid's height, so around 100px on a laptop, and a
 * card carrying a time, a platform and two lines of caption is about 45. Two.
 */
const MONTH_CELL_POSTS = 2

/**
 * Tint, rail and text weight per status.
 *
 * The rail is the whole encoding: flame for something still to happen, quiet
 * grey once it has, danger when it did not. That is the one thing a reader
 * scanning a month wants to know, and it survives being 9px wide.
 */
const CARD_TONE: Record<PostStatus, { bg: string; rail: string; time: string; title: string }> = {
  scheduled: { bg: 'bg-flame-tint', rail: 'border-l-flame', time: 'text-ink', title: 'text-ink' },
  published: { bg: 'bg-band', rail: 'border-l-[#D8D3C9]', time: 'text-ink-muted', title: 'text-ink-soft' },
  failed: { bg: 'bg-[#FBEDED]', rail: 'border-l-danger', time: 'text-ink', title: 'text-ink' },
}

/** The same three states at mobile width, where only a dot fits. */
const DOT_TONE: Record<PostStatus, string> = {
  scheduled: 'bg-flame',
  published: 'bg-[#8C857D]',
  failed: 'bg-danger',
}

/** Local wall-clock "HH:mm". Every time on this page is the reader's own. */
function clockTime(date: Date): string {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

function formatAgendaDay(date: Date, locale: string): string {
  return date.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' })
}

/**
 * "CET · UTC+2".
 *
 * Rendered under `suppressHydrationWarning`: the server resolves its own zone
 * and the reader's browser resolves theirs, and that difference is the whole
 * point of the chip rather than a bug to reconcile.
 */
function resolveTimezoneLabel(locale: string): string {
  const minutes = -new Date().getTimezoneOffset()
  const sign = minutes < 0 ? '-' : '+'
  const hours = Math.floor(Math.abs(minutes) / 60)
  const rest = Math.abs(minutes) % 60
  const offset = `UTC${sign}${hours}${rest ? `:${String(rest).padStart(2, '0')}` : ''}`

  let name: string | undefined
  try {
    name = new Intl.DateTimeFormat(locale, { timeZoneName: 'short' })
      .formatToParts(new Date())
      .find((part) => part.type === 'timeZoneName')?.value
  } catch {
    // error-reporting: log-only — a runtime without the short zone name still
    // gets the offset, which is the half of the chip that carries the meaning.
  }
  return name ? `${name} · ${offset}` : offset
}

/**
 * One scheduled post, in a month cell or an agenda row.
 *
 * Time, platform and outcome on one line; the caption underneath. The pill it
 * replaces put a status dot, a time, a logo and a truncated caption on a
 * single 16px line, which meant the caption — the only part that identifies
 * the post — got about four words.
 */
function EventCard({
  post,
  status,
  platforms,
  campaignCount,
  expanded,
  draggable,
  dimmed,
  clampTitle = true,
  onOpen,
  onDragStart,
  onDragEnd,
}: {
  post: ScheduledPost
  status: PostStatus
  /** Every account this entry covers. One for a plain post, N for a fan-out. */
  platforms?: string[]
  /** Set only for a fan-out, so the card can say how many posts it stands for. */
  campaignCount?: number
  expanded?: boolean
  draggable?: boolean
  dimmed?: boolean
  /** Month cells clamp to two lines; the agenda has the width not to. */
  clampTitle?: boolean
  onOpen: () => void
  onDragStart?: (e: React.DragEvent<HTMLElement>) => void
  onDragEnd?: () => void
}) {
  const t = useTranslations('calendarPage')
  const tone = CARD_TONE[status]
  // Three is what a month cell has room for beside the time; the rest become
  // the count, which is the number that actually matters on a busy day.
  const logos = (platforms ?? []).filter(Boolean).slice(0, 3)
  const caption = post.content?.text?.trim() || ''

  return (
    <button
      type="button"
      draggable={draggable}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onClick={onOpen}
      title={caption || undefined}
      className={cn(
        'w-full flex flex-col gap-1 px-2 py-1.5 rounded-[3px] border-l-2 text-left transition-colors',
        tone.bg,
        tone.rail,
        dimmed ? 'opacity-50 cursor-grabbing' : 'cursor-pointer hover:brightness-[0.98]',
        'focus:outline-none focus-visible:ring-2 focus-visible:ring-flame/40'
      )}
    >
      <span className="w-full flex items-center gap-[7px]">
        <span className={cn('font-mono text-[10px] font-semibold tabular-nums', tone.time)}>
          {clockTime(post.scheduledFor)}
        </span>
        <span className="flex-1 min-w-0 flex items-center gap-1.5">
          {logos.map((p) => {
            const logo = getPlatformLogo(p)
            return logo ? (
              <Image
                key={p}
                src={logo}
                alt={p}
                width={11}
                height={11}
                className="shrink-0 object-contain"
                unoptimized
              />
            ) : null
          })}
          {campaignCount != null && (
            <span className={cn('font-mono text-[9px] font-semibold tabular-nums', tone.time)}>
              &times;{campaignCount}
            </span>
          )}
        </span>
        {campaignCount != null && (
          <ChevronDown
            className={cn('w-[11px] h-[11px] shrink-0 transition-transform', tone.time, expanded && 'rotate-180')}
            aria-hidden
          />
        )}
        {status === 'published' && (
          <Check className="w-[11px] h-[11px] shrink-0 text-flame" aria-label={t('status.published')} />
        )}
        {status === 'failed' && (
          <AlertTriangle className="w-[11px] h-[11px] shrink-0 text-danger" aria-label={t('status.failed')} />
        )}
      </span>
      <span
        className={cn(
          'w-full font-sans text-[11px] leading-[15px] break-words',
          tone.title,
          clampTitle && 'line-clamp-2'
        )}
      >
        {caption || <em className="not-italic text-ink-faint">{t('noCaption')}</em>}
      </span>
    </button>
  )
}

/** Most urgent first — see `campaignStatus`. The calendar never shows drafts. */
const CAMPAIGN_STATUS_ORDER: PostStatus[] = ['failed', 'scheduled', 'published']

export default function WorkspaceCalendar() {
  const {
    scheduledPosts,
    refreshPosts
  } = useWorkspace()
  const params = useParams()
  const router = useRouter()
  const workspaceId = params.workspaceId as string
  const t = useTranslations('calendarPage')
  const locale = useLocale()
  const { user } = useAuth()
  const { socialAccounts } = useSocialAccounts()
  const isMobile = useIsMobile()
  
  const [currentDate, setCurrentDate] = useState(new Date())
  const [viewMode, setViewMode] = useState<CalendarView>('month')

  // Get workspace-specific data and exclude drafts (memoized to prevent infinite loops)
  const allWorkspacePosts = useMemo(() => {
    return scheduledPosts.filter(p => p.workspaceId === workspaceId && p.status !== 'draft')
  }, [scheduledPosts, workspaceId])

  // Single-account model: each post has exactly one bound platform.
  const getPostPlatforms = useCallback((post: ScheduledPost): string[] => {
    if (post.platform) return [post.platform]
    if (post.accountId) {
      const account = socialAccounts.find(acc => acc.id === post.accountId)
      if (account?.platform) return [account.platform]
    }
    return []
  }, [socialAccounts])

  /**
   * Overall status per post, mapped to the three the calendar draws.
   *
   * This used to be the tail of a much longer chain: a status filter, a
   * platform filter, a visible-group set and an "aggregated vs publications"
   * expansion. None of the first three had a control anywhere on the page —
   * each was initialised to "everything" and never written again — and the
   * fourth could not do anything either, because a post binds to exactly one
   * account, so expanding one post per platform expands it into itself. What
   * the expansion did do was rewrite ids as `${id}-${platform}`, which then
   * needed unpicking by splitting on "-" — a rule that quietly corrupts any
   * Firestore id containing one.
   */
  const statusById = useMemo(() => {
    const map = new Map<string, PostStatus>()
    for (const post of allWorkspacePosts) {
      const overall = getPostOverallStatus(post)
      map.set(post.id, overall === 'success' ? 'published' : overall === 'failed' ? 'failed' : 'scheduled')
    }
    return map
  }, [allWorkspacePosts])

  const workspacePosts = allWorkspacePosts

  const [draggedPost, setDraggedPost] = useState<{ postId: string; previewOffset: number; dayIndex?: number } | null>(null)
  const [isDragging, setIsDragging] = useState(false)
  const [dragOverDayIndex, setDragOverDayIndex] = useState<number | null>(null)
  const [optimisticUpdates, setOptimisticUpdates] = useState<Record<string, number>>({})
  const [selectedPostForPreview, setSelectedPostForPreview] = useState<ScheduledPost | null>(null)
  const [postToDelete, setPostToDelete] = useState<ScheduledPost | null>(null)
  const [showDeleteConfirmation, setShowDeleteConfirmation] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)

  // Helper function to handle post preview selection
  const handlePostPreview = useCallback((post: ScheduledPost) => {
    setSelectedPostForPreview(post)
  }, [])

  // Reset local state when workspace changes
  React.useEffect(() => {
    setDraggedPost(null)
    setIsDragging(false)
    setSelectedPostForPreview(null)
    setOptimisticUpdates({})
  }, [workspaceId])

  const monthNames = useMemo(() => ([
    t('months.january'),
    t('months.february'),
    t('months.march'),
    t('months.april'),
    t('months.may'),
    t('months.june'),
    t('months.july'),
    t('months.august'),
    t('months.september'),
    t('months.october'),
    t('months.november'),
    t('months.december')
  ]), [t])

  const daysOfWeek = useMemo(() => ([
    t('daysOfWeek.monday'),
    t('daysOfWeek.tuesday'),
    t('daysOfWeek.wednesday'),
    t('daysOfWeek.thursday'),
    t('daysOfWeek.friday'),
    t('daysOfWeek.saturday'),
    t('daysOfWeek.sunday')
  ]), [t])




  // Get status for a post
  const getPostStatus = useCallback(
    (post: ScheduledPost): PostStatus => statusById.get(post.id) ?? 'scheduled',
    [statusById]
  )

  /**
   * The state a collapsed fan-out reports.
   *
   * The most urgent one any member is in, so one failure out of four is what
   * the card shows. Reporting the majority instead would hide exactly the
   * post that needs someone.
   */
  const campaignStatus = useCallback(
    (posts: ScheduledPost[]): PostStatus =>
      CAMPAIGN_STATUS_ORDER.find((candidate) => posts.some((p) => getPostStatus(p) === candidate)) ??
      'scheduled',
    [getPostStatus]
  )

  // Which fan-outs the reader has opened. Held on the page rather than the
  // cell so a campaign stays open across a month/week/list switch.
  const [expandedCampaigns, setExpandedCampaigns] = useState<Set<string>>(() => new Set())
  const toggleCampaign = useCallback((key: string) => {
    setExpandedCampaigns((open) => {
      const next = new Set(open)
      if (!next.delete(key)) next.add(key)
      return next
    })
  }, [])




  const getDaysInMonth = (date: Date) => {
    const year = date.getFullYear()
    const month = date.getMonth()
    const firstDay = new Date(year, month, 1)
    const lastDay = new Date(year, month + 1, 0)
    const daysInMonth = lastDay.getDate()
    const startingDayOfWeek = firstDay.getDay() === 0 ? 6 : firstDay.getDay() - 1
    const days: { date: number; isCurrentMonth: boolean; fullDate: Date }[] = []

    const prevMonthLastDay = new Date(year, month, 0).getDate()
    for (let i = startingDayOfWeek - 1; i >= 0; i--) {
      days.push({
        date: prevMonthLastDay - i,
        isCurrentMonth: false,
        fullDate: new Date(year, month - 1, prevMonthLastDay - i)
      })
    }

    for (let i = 1; i <= daysInMonth; i++) {
      days.push({
        date: i,
        isCurrentMonth: true,
        fullDate: new Date(year, month, i)
      })
    }

    const remainingDays = 42 - days.length
    for (let i = 1; i <= remainingDays; i++) {
      days.push({
        date: i,
        isCurrentMonth: false,
        fullDate: new Date(year, month + 1, i)
      })
    }

    return days
  }

  const getStartOfWeek = (date: Date) => {
    const d = new Date(date)
    const day = d.getDay() === 0 ? 6 : d.getDay() - 1
    d.setDate(d.getDate() - day)
    d.setHours(0, 0, 0, 0)
    return d
  }

  const getDaysInWeek = useCallback((date: Date) => {
    const start = getStartOfWeek(date)
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(start)
      d.setDate(start.getDate() + i)
      return d
    })
  }, [])

  const getPostsForDate = useCallback((date: Date) => {
    return workspacePosts.filter(post => 
      post.scheduledFor.getDate() === date.getDate() &&
      post.scheduledFor.getMonth() === date.getMonth() &&
      post.scheduledFor.getFullYear() === date.getFullYear()
    )
  }, [workspacePosts])
  

  const goToPrevious = () => {
    if (viewMode === 'week') {
      const d = new Date(currentDate)
      d.setDate(d.getDate() - 7)
      setCurrentDate(d)
    } else {
      setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() - 1, 1))
    }
  }

  const goToNext = () => {
    if (viewMode === 'week') {
      const d = new Date(currentDate)
      d.setDate(d.getDate() + 7)
      setCurrentDate(d)
    } else {
      setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 1))
    }
  }

  const handleDragStart = (e: React.DragEvent<HTMLElement>, postId: string, currentOffset: number, dayIndex?: number) => {
    // Disable drag on mobile
    if (isMobile) {
      e.preventDefault()
      return
    }
    
    e.dataTransfer.setData('application/x-post-id', postId)
    e.dataTransfer.effectAllowed = 'move'
    
    // Create a completely transparent element to hide drag ghost
    const ghost = document.createElement('div')
    ghost.style.position = 'absolute'
    ghost.style.top = '-9999px'
    ghost.style.left = '-9999px'
    ghost.style.width = '1px'
    ghost.style.height = '1px'
    ghost.style.opacity = '0'
    ghost.style.pointerEvents = 'none'
    document.body.appendChild(ghost)
    
    // Set it as drag image with offset far away from cursor
    e.dataTransfer.setDragImage(ghost, -9999, -9999)
    
    // Clean up after render
    requestAnimationFrame(() => {
      if (ghost.parentNode) {
        document.body.removeChild(ghost)
      }
    })
    
    setIsDragging(true)
    if (viewMode === 'week') {
      // Initialize with current position and day index to avoid jump
      setDraggedPost({ postId, previewOffset: currentOffset, dayIndex })
    } else if (viewMode === 'month') {
      // For monthly view, just track that we're dragging
      setDraggedPost({ postId, previewOffset: 0 })
    }
  }

  const handleDragEnd = () => {
    // Clear drag state if user cancels the drag
    setDraggedPost(null)
    setDragOverDayIndex(null)
    // Small delay to prevent click event from firing immediately after drag
    setTimeout(() => setIsDragging(false), 100)
  }

  const handleDragOverDay = (e: React.DragEvent<HTMLDivElement>, dayIndex?: number) => {
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    
    // In month view, track which day cell is being dragged over for visual feedback
    if (viewMode === 'month') {
      const dayIdx = parseInt(e.currentTarget.getAttribute('data-day-index') || '-1')
      if (dayIdx >= 0) {
        setDragOverDayIndex(dayIdx)
      }
    }
    
    // In week view, snap to one of 4 positions per hour and track which day column
    if (viewMode === 'week' && draggedPost && dayIndex !== undefined) {
      const container = e.currentTarget as HTMLDivElement
      const rect = container.getBoundingClientRect()
      const y = e.clientY - rect.top
      const containerHeight = typeof window !== 'undefined' ? window.innerHeight - 160 : 600
      const hourHeight = (containerHeight / 24) * 1.5 // Make hours 50% taller
      const maxHeight = hourHeight * 24 // Total calendar height with multiplier
      
      // Clamp y to valid range (0 to adjusted calendar height)
      const yInGrid = Math.max(0, Math.min(y, maxHeight - 1))
      
      // Determine which hour we're in (0-23)
      const hour = Math.min(23, Math.floor(yInGrid / hourHeight))
      const positionInHour = (yInGrid % hourHeight) / hourHeight
      
      // Determine which slot based on position in hour
      // Use 4 slots: :00, :15, :30, :45
      let slotOffset: number
      if (positionInHour < 0.125) {
        // Top 12.5% of hour -> Slot 1 -> snap to :00
        slotOffset = 0 // 0% = :00
      } else if (positionInHour < 0.375) {
        // 12.5% to 37.5% of hour -> Slot 2 -> snap to :15
        slotOffset = 0.25 // 25% = :15
      } else if (positionInHour < 0.625) {
        // 37.5% to 62.5% of hour -> Slot 3 -> snap to :30
        slotOffset = 0.5 // 50% = :30
      } else {
        // 62.5% to 100% of hour -> Slot 4 -> snap to :45
        slotOffset = 0.75 // 75% = :45
      }
      
      // Calculate snapped position
      const snappedY = hour * hourHeight + (slotOffset * hourHeight)
      setDraggedPost({ ...draggedPost, previewOffset: snappedY, dayIndex })
    }
  }

  const handleDropOnDay = async (e: React.DragEvent<HTMLDivElement>, targetDate: Date) => {
    e.preventDefault()
    e.stopPropagation()

    // Disable drop on mobile
    if (isMobile) {
      return
    }

    // Clear drag over state
    setDragOverDayIndex(null)

    const postId = e.dataTransfer.getData('application/x-post-id')
    if (!postId) {
      setDraggedPost(null)
      return
    }

    const post = workspacePosts.find(p => p.id === postId)
    if (!post) {
      setDraggedPost(null)
      return
    }

    const newDate = new Date(targetDate)
    let finalOffset = 0
    
    if (viewMode === 'week' && draggedPost) {
      const containerHeight = typeof window !== 'undefined' ? window.innerHeight - 160 : 600
      const hourHeight = (containerHeight / 24) * 1.5 // Make hours 50% taller
      const maxHeight = hourHeight * 24 // Total calendar height with multiplier
      
      // Calculate which hour and slot from preview offset
      // Clamp offset to valid range (leave a small margin to avoid edge cases)
      const maxOffset = maxHeight - 1
      const clampedOffset = Math.max(0, Math.min(draggedPost.previewOffset, maxOffset))
      const hourFloat = clampedOffset / hourHeight
      const hour = Math.min(23, Math.floor(hourFloat))
      const positionInHour = hourFloat - hour
      
      // Determine minutes based on slot
      // Use 4 slots: :00, :15, :30, :45
      let minutes: number
      if (positionInHour < 0.125 || Math.abs(positionInHour) < 0.001) {
        // Slot 1 -> snap to :00
        minutes = 0
      } else if (positionInHour < 0.375) {
        // Slot 2 -> snap to :15
        minutes = 15
      } else if (positionInHour < 0.625) {
        // Slot 3 -> snap to :30
        minutes = 30
      } else {
        // Slot 4 -> snap to :45
        minutes = 45
      }
      
      // Ensure hour doesn't exceed 23 and minutes don't exceed 59
      const finalHour = Math.min(23, hour)
      const finalMinutes = Math.min(59, minutes)
      newDate.setHours(finalHour, finalMinutes, 0, 0)
      finalOffset = clampedOffset
    } else {
      // Month view: preserve original time
      const hours = post.scheduledFor.getHours()
      const minutes = post.scheduledFor.getMinutes()
      newDate.setHours(hours, minutes, 0, 0)
    }

    if (newDate <= new Date()) {
      toast.error(t('toasts.cannotReschedulePast'))
      setDraggedPost(null)
      return
    }

    // Store optimistic position before clearing drag state
    setOptimisticUpdates(prev => ({ ...prev, [postId]: finalOffset }))
    
    // Clear drag state
    setDraggedPost(null)

    try {
      if (!user?.uid) {
        toast.error(t('toasts.failedToReschedule') || 'User not authenticated')
        return
      }
      
      const token = await user.getIdToken()
      const res = await fetch('/api/posts/update', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({
          postId,
          scheduledFor: newDate.toISOString(),
          userId: user.uid
        })
      })
      if (!res.ok) {
        // error-reporting: log-only — the body of a non-OK response may not be
        // JSON; the empty object feeds the message fallback below
        const data = await res.json().catch(() => ({}))
        throw new Error((data as { error?: string })?.error || 'Failed to update')
      }
      toast.success(t('toasts.postRescheduled'))
      await refreshPosts()
      // Clear optimistic update after successful refresh
      setOptimisticUpdates(prev => {
        const newUpdates = { ...prev }
        delete newUpdates[postId]
        return newUpdates
      })
    } catch (err) {
      // The user dragged a post to a new slot, it bounced back, and the toast
      // carries whatever the server said — which is nothing when the failure
      // was a network or serialization error.
      reportClientFailure(err, 'calendar.drag_reschedule')
      toast.error((err as Error).message || t('toasts.failedToReschedule'))
      // Clear optimistic update on error
      setOptimisticUpdates(prev => {
        const newUpdates = { ...prev }
        delete newUpdates[postId]
        return newUpdates
      })
    }
  }

  const days = useMemo(() => getDaysInMonth(currentDate), [currentDate])
  const weekDays = useMemo(() => getDaysInWeek(currentDate), [currentDate, getDaysInWeek])
  const today = useMemo(() => {
    const d = new Date()
    d.setHours(0, 0, 0, 0)
    return d
  }, [])

  // Helper function to check if a date is in the past
  const goToToday = () => setCurrentDate(new Date())

  /** The one label the period control shows, whichever view is on. */
  const periodLabel = useMemo(() => {
    if (viewMode === 'week') {
      const start = getStartOfWeek(currentDate)
      const end = new Date(start)
      end.setDate(end.getDate() + 6)
      const day = (d: Date) => d.toLocaleDateString(locale, { day: 'numeric', month: 'short' })
      return `${day(start)} – ${day(end)}`
    }
    return `${monthNames[currentDate.getMonth()]} ${currentDate.getFullYear()}`
  }, [viewMode, currentDate, locale, monthNames])

  const timezoneLabel = useMemo(() => resolveTimezoneLabel(locale), [locale])

  /**
   * The agenda: the same month the period control is on, day by day.
   *
   * Scoped to the month rather than "everything upcoming" so that prev/next
   * still means something in this view — a list that ignored the control would
   * leave two of the three buttons in the header inert.
   */
  const agenda = useMemo(() => {
    const month = currentDate.getMonth()
    const year = currentDate.getFullYear()
    const inMonth = workspacePosts
      .filter((p) => p.scheduledFor.getMonth() === month && p.scheduledFor.getFullYear() === year)
      .sort((a, b) => a.scheduledFor.getTime() - b.scheduledFor.getTime())

    const out: Array<{ key: string; date: Date; posts: ScheduledPost[] }> = []
    for (const post of inMonth) {
      const key = post.scheduledFor.toDateString()
      const last = out[out.length - 1]
      if (last && last.key === key) last.posts.push(post)
      else out.push({ key, date: post.scheduledFor, posts: [post] })
    }
    return out
  }, [workspacePosts, currentDate])

  const isPastDate = useCallback((date: Date) => {
    const dateToCheck = new Date(date)
    dateToCheck.setHours(0, 0, 0, 0)
    return dateToCheck < today
  }, [today])

  return (
    <div className="h-svh flex flex-col bg-[#FDFCF9] text-[#1A1A1A] overflow-hidden">
      {/* Topbar */}
      <header className="shrink-0 flex flex-wrap items-center justify-between gap-3 md:gap-5 px-4 md:px-[26px] py-3 md:py-4 border-b border-[#D8D3C9]">
        <div className="flex flex-wrap items-center gap-3 md:gap-[18px]">
          <h1 className="font-sans font-semibold text-[22px] leading-[1.15] tracking-[-0.015em] text-ink">
            {t('title')}
          </h1>

          {/* One connected control rather than two loose chevrons around a
              label: the period is a position you move through, not three
              unrelated buttons that happen to sit next to each other. */}
          <div className="flex items-stretch border-[1.5px] border-[#D8D3C9] rounded-[4px] overflow-hidden">
            <button
              type="button"
              onClick={goToPrevious}
              aria-label={t('nav.previous')}
              className="w-8 h-8 flex items-center justify-center border-r-[1.5px] border-[#D8D3C9] text-[#8C857D] hover:bg-band hover:text-ink transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-flame/40"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <span className="h-8 px-3 md:px-4 flex items-center justify-center font-sans text-[14px] font-semibold text-ink whitespace-nowrap">
              {periodLabel}
            </span>
            <button
              type="button"
              onClick={goToNext}
              aria-label={t('nav.next')}
              className="w-8 h-8 flex items-center justify-center border-l-[1.5px] border-[#D8D3C9] text-[#8C857D] hover:bg-band hover:text-ink transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-flame/40"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={goToToday}
            className="px-3.5 py-2 bg-paper border-[1.5px] border-[#D8D3C9] rounded-[4px] font-sans text-[13px] font-semibold text-ink-soft hover:border-ink hover:text-ink transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-flame/40"
          >
            {t('today')}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Every time on this page is rendered in the reader's own zone,
              including the ones their AI scheduled from somewhere else. Saying
              which zone that is costs a chip. `suppressHydrationWarning`
              because the server's zone is legitimately not the reader's. */}
          <span
            className="hidden lg:inline-flex items-center gap-[7px] px-2.5 py-[7px] bg-band rounded-[3px]"
            title={t('timezone.title')}
          >
            <Globe className="w-3 h-3 shrink-0 text-[#8C857D]" />
            <span
              suppressHydrationWarning
              className="font-mono text-[10px] font-semibold text-ink-muted whitespace-nowrap"
            >
              {timezoneLabel}
            </span>
          </span>

          <div className="flex shadow-[0_2px_0_0_theme(colors.lift)] border-[1.5px] border-ink rounded-[4px] overflow-hidden">
            {CALENDAR_VIEWS.map((view, i) => (
              <button
                key={view}
                type="button"
                onClick={() => setViewMode(view)}
                aria-pressed={viewMode === view}
                className={cn(
                  'px-3 md:px-3.5 py-2 font-sans text-[13px] transition-colors',
                  i < CALENDAR_VIEWS.length - 1 && 'border-r-[1.5px] border-ink',
                  viewMode === view
                    ? 'bg-flame-tint text-ink font-semibold'
                    : 'bg-paper text-ink-soft hover:bg-band'
                )}
              >
                {t(`viewModes.${view}`)}
              </button>
            ))}
          </div>

          <RaisedButton
            variant="primary"
            onClick={() => router.push(`/workspace/${workspaceId}/compose`)}
            className="flex items-center gap-2 px-4 py-2.5 font-sans text-[13px] font-semibold"
          >
            <Plus className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{t('schedulePost')}</span>
          </RaisedButton>
        </div>
      </header>

      {/* A brand-new workspace says what this page will hold and what is
          still missing. Renders nothing once the workspace has a post. */}
      <FirstRunBanner surface="calendar" />

      {/* Calendar Grid */}
      <div data-testid="workspace-calendar" className="flex-1 flex flex-col min-h-0 overflow-hidden">
        {/* Days header */}
        {viewMode === 'month' ? (
          <div className="shrink-0 grid grid-cols-7 bg-band border-b border-[#D8D3C9]">
            {daysOfWeek.map((day) => (
              <div key={day} className="py-2.5 flex justify-center overflow-hidden">
                <span className="font-mono text-[9px] font-semibold uppercase tracking-[0.145em] text-[#8C857D] truncate">
                  {day}
                </span>
              </div>
            ))}
          </div>
        ) : null}

        {/* Calendar body */}
        {viewMode === 'month' ? (
          <div
            className="flex-1 grid grid-cols-7 min-h-0 overflow-hidden bg-paper"
            style={{ gridTemplateRows: 'repeat(6, 1fr)' }}
          >
            {days.map((day, index) => {
              const posts = getPostsForDate(day.fullDate)
              const isToday = day.fullDate.toDateString() === today.toDateString()
              // A fan-out drops N posts on one day at one identical time. Left
              // flat, a three-account send fills the cell with cards that
              // differ only in a logo and pushes everything else behind
              // "+N more".
              const entries = groupPostsByCampaign(posts)
              const visible = entries.slice(0, MONTH_CELL_POSTS)
              const hidden = entries.length - visible.length
              return (
                <div
                  key={index}
                  data-day-index={index}
                  className={cn(
                    'flex flex-col gap-[5px] overflow-hidden p-1.5 md:pt-2 md:px-[9px] md:pb-[9px]',
                    'border-r border-b border-rule last:border-r-0 transition-colors',
                    !day.isCurrentMonth
                      ? 'bg-band'
                      : isToday
                        ? 'bg-flame-tint'
                        : 'bg-paper hover:bg-band',
                    dragOverDayIndex === index && isDragging && 'ring-2 ring-inset ring-flame bg-flame-tint'
                  )}
                  onDragOver={handleDragOverDay}
                  onDragLeave={(e) => {
                    // Only clear if we're actually leaving the day cell (not just moving to a child element)
                    const rect = e.currentTarget.getBoundingClientRect()
                    const relatedTarget = e.relatedTarget as HTMLElement | null
                    if (!relatedTarget || !e.currentTarget.contains(relatedTarget)) {
                      const x = e.clientX
                      const y = e.clientY
                      if (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) {
                        setDragOverDayIndex(null)
                      }
                    }
                  }}
                  onDrop={(e) => handleDropOnDay(e, day.fullDate)}
                >
                  <div className="shrink-0 flex items-center justify-between gap-1">
                    {isToday ? (
                      <span className="inline-flex items-center gap-1.5 px-1.5 py-[3px] bg-flame rounded-[3px]">
                        <span className="font-mono text-[11px] font-semibold text-white tabular-nums">
                          {day.date}
                        </span>
                        <span className="hidden md:inline font-mono text-[8px] font-semibold tracking-[0.1em] text-white">
                          {t('todayShort')}
                        </span>
                      </span>
                    ) : (
                      <span
                        className={cn(
                          'font-mono text-[12px] font-semibold tabular-nums',
                          day.isCurrentMonth ? 'text-ink-soft' : 'text-[#D8D3C9]'
                        )}
                      >
                        {day.date}
                      </span>
                    )}
                    {posts.length > 0 && (
                      <span className="font-mono text-[10px] font-semibold text-[#8C857D] tabular-nums">
                        {posts.length}
                      </span>
                    )}
                  </div>

                  {/* Under md a cell is ~53px wide (375/7) minus padding, which
                      fits neither a time nor a caption. Mobile gets a row of
                      status dots and the List view; md+ gets the real cards. */}
                  <div className="flex md:hidden flex-wrap gap-1" onClick={(e) => e.stopPropagation()}>
                    {posts.slice(0, 6).map((post) => (
                      <button
                        key={post.id}
                        onClick={() => handlePostPreview(post)}
                        aria-label={post.content?.text?.slice(0, 60) || t('noCaption')}
                        className={cn('h-2 w-2 rounded-full', DOT_TONE[getPostStatus(post)])}
                      />
                    ))}
                  </div>

                  <div className="hidden md:flex flex-col gap-[5px] min-h-0" onClick={(e) => e.stopPropagation()}>
                    {visible.map((entry) =>
                      entry.posts.length > 1 ? (
                        <React.Fragment key={entry.key}>
                          <EventCard
                            post={entry.lead}
                            status={campaignStatus(entry.posts)}
                            platforms={entry.posts.map((p) => getPostPlatforms(p)[0])}
                            campaignCount={entry.posts.length}
                            expanded={expandedCampaigns.has(entry.key)}
                            onOpen={() => toggleCampaign(entry.key)}
                          />
                          {expandedCampaigns.has(entry.key) &&
                            entry.posts.map((post) => (
                              <PostHoverPreviewWrapper key={post.id} post={post} status={getPostStatus(post)}>
                                <div className="pl-2 border-l border-rule">
                                  <EventCard
                                    post={post}
                                    status={getPostStatus(post)}
                                    platforms={[getPostPlatforms(post)[0]]}
                                    draggable={!isMobile}
                                    dimmed={isDragging && !isMobile}
                                    onOpen={() => handlePostPreview(post)}
                                    onDragStart={(e) => handleDragStart(e, post.id, 0)}
                                    onDragEnd={handleDragEnd}
                                  />
                                </div>
                              </PostHoverPreviewWrapper>
                            ))}
                        </React.Fragment>
                      ) : (
                        <PostHoverPreviewWrapper key={entry.key} post={entry.lead} status={getPostStatus(entry.lead)}>
                          <EventCard
                            post={entry.lead}
                            status={getPostStatus(entry.lead)}
                            platforms={[getPostPlatforms(entry.lead)[0]]}
                            draggable={!isMobile}
                            dimmed={isDragging && !isMobile}
                            onOpen={() => handlePostPreview(entry.lead)}
                            onDragStart={(e) => handleDragStart(e, entry.lead.id, 0)}
                            onDragEnd={handleDragEnd}
                          />
                        </PostHoverPreviewWrapper>
                      ),
                    )}
                    {hidden > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          // The old "+N more" opened the fifth post, which is
                          // not what the reader asked for. The week grid is
                          // where a busy day is legible, so go there.
                          setCurrentDate(day.fullDate)
                          setViewMode('week')
                        }}
                        className="self-start font-mono text-[10px] font-semibold text-flame hover:underline"
                      >
                        {t('moreCount', { count: hidden })}
                      </button>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        ) : viewMode === 'list' ? (
          <div className="flex-1 min-h-0 overflow-auto bg-paper">
            {agenda.length === 0 ? (
              <AppEmptyState
                icon={CalendarDays}
                title={t('empty.title')}
                description={t('empty.description', { period: periodLabel })}
              />
            ) : (
              agenda.map(({ key, date, posts }) => (
                <section key={key}>
                  <header className="sticky top-0 z-10 flex items-center justify-between gap-3 px-4 md:px-[26px] py-2 bg-band border-b border-rule">
                    <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-ink">
                      {formatAgendaDay(date, locale)}
                    </span>
                    <span className="font-mono text-[9px] tracking-[0.09em] text-[#8C857D]">
                      {t('postCount', { count: posts.length })}
                    </span>
                  </header>
                  <div className="px-4 md:px-[26px] py-2 flex flex-col gap-1.5">
                    {groupPostsByCampaign(posts).map((entry) =>
                      entry.posts.length > 1 ? (
                        <React.Fragment key={entry.key}>
                          <EventCard
                            post={entry.lead}
                            status={campaignStatus(entry.posts)}
                            platforms={entry.posts.map((p) => getPostPlatforms(p)[0])}
                            campaignCount={entry.posts.length}
                            expanded={expandedCampaigns.has(entry.key)}
                            onOpen={() => toggleCampaign(entry.key)}
                            clampTitle={false}
                          />
                          {expandedCampaigns.has(entry.key) &&
                            entry.posts.map((post) => (
                              <div key={post.id} className="pl-3 border-l border-rule">
                                <EventCard
                                  post={post}
                                  status={getPostStatus(post)}
                                  platforms={[getPostPlatforms(post)[0]]}
                                  onOpen={() => handlePostPreview(post)}
                                  clampTitle={false}
                                />
                              </div>
                            ))}
                        </React.Fragment>
                      ) : (
                        <EventCard
                          key={entry.key}
                          post={entry.lead}
                          status={getPostStatus(entry.lead)}
                          platforms={[getPostPlatforms(entry.lead)[0]]}
                          onOpen={() => handlePostPreview(entry.lead)}
                          clampTitle={false}
                        />
                      ),
                    )}
                  </div>
                </section>
              ))
            )}
          </div>
        ) : (
          <div className="flex-1 min-h-0 overflow-auto bg-[#FDFCF9]">
            <div className="grid grid-cols-8 gap-0 h-full">
              {/* Hour labels column */}
              {(() => {
                const containerHeight = typeof window !== 'undefined' ? window.innerHeight - 160 : 600
                const hourHeight = (containerHeight / 24) * 1.5 // Make hours 50% taller
                const totalHeight = hourHeight * 24
                return (
                  <div className="border-r border-[#E5E2DC] bg-[#FAF7F1] flex flex-col">
                    <div className="h-20 border-b border-[#E5E2DC] shrink-0 bg-[#FDFCF9]/80 sticky top-0 z-10" />
                    <div className="grid grid-rows-24" style={{ height: `${totalHeight}px` }}>
                      {Array.from({ length: 24 }).map((_, hr) => (
                        <div key={hr} className="border-b border-rule px-3 font-sans text-[11px] text-ink-muted flex items-start pt-1.5 font-medium">
                          {hr.toString().padStart(2, '0')}:00
                        </div>
                      ))}
                    </div>
                  </div>
                )
              })()}
              {/* Day columns */}
              {weekDays.map((d, i) => {
                const posts = getPostsForDate(d).sort((a, b) => a.scheduledFor.getTime() - b.scheduledFor.getTime())
                const isToday = d.toDateString() === today.toDateString()
                const isPast = isPastDate(d)
                
                const containerHeight = typeof window !== 'undefined' ? window.innerHeight - 160 : 600
                const hourHeight = (containerHeight / 24) * 1.5 // Make hours 50% taller
                
                // Helper function to determine which 15-minute slot a post belongs to
                const getTimeSlot = (hours: number, minutes: number): { hour: number; slot: 1 | 2 | 3 | 4; slotOffset: number } => {
                  // Determine slot based on minutes
                  // Use 4 slots: :00, :15, :30, :45
                  // Posts are positioned at their actual time, but grouped into slots for stacking
                  let slot: 1 | 2 | 3 | 4
                  const hour = hours
                  
                  // Position at actual time
                  const slotOffset: number = minutes / 60 // Position within the hour (0-1) - actual time position
                  
                  // Determine slot for grouping/stacking
                  if (minutes >= 0 && minutes < 7.5) {
                    // Slot 1: :00 (0 to 7.5 minutes)
                    slot = 1
                  } else if (minutes >= 7.5 && minutes < 22.5) {
                    // Slot 2: :15 (7.5 to 22.5 minutes)
                    slot = 2
                  } else if (minutes >= 22.5 && minutes < 37.5) {
                    // Slot 3: :30 (22.5 to 37.5 minutes)
                    slot = 3
                  } else {
                    // Slot 4: :45 (37.5 to 59 minutes)
                    slot = 4
                  }
                  
                  return { hour, slot, slotOffset }
                }
                
                // Map posts to their time slots
                const postsWithSlots = posts.map((post) => {
                  const hours = post.scheduledFor.getHours()
                  const minutes = post.scheduledFor.getMinutes()
                  const timeSlot = getTimeSlot(hours, minutes)
                  
                  // Calculate base vertical position
                  const hourTop = hours * hourHeight
                  const slotTop = hourTop + (timeSlot.slotOffset * hourHeight)
                  
                  // Round minutes to nearest 15-minute slot for grouping
                  // This ensures posts at 08:00, 08:01, 08:14 all group together
                  let roundedMinutes = minutes
                  if (minutes >= 0 && minutes < 7.5) {
                    roundedMinutes = 0
                  } else if (minutes >= 7.5 && minutes < 22.5) {
                    roundedMinutes = 15
                  } else if (minutes >= 22.5 && minutes < 37.5) {
                    roundedMinutes = 30
                  } else {
                    roundedMinutes = 45
                  }
                  
                  return {
                    post,
                    hours,
                    minutes,
                    timeSlot,
                    slotTop,
                    slotKey: `${timeSlot.hour}-${timeSlot.slot}`, // Unique key for grouping by slot
                    hourKey: `${timeSlot.hour}`, // Key for grouping by hour only
                    exactTimeKey: `${hours}-${roundedMinutes}` // Key for rounded time matching
                  }
                })
                
                // Group posts by hour for horizontal side-by-side layout
                // Posts at the same hour should appear next to each other horizontally
                const groupedByHour = new Map<string, typeof postsWithSlots>()
                postsWithSlots.forEach(item => {
                  const existing = groupedByHour.get(item.hourKey) || []
                  existing.push(item)
                  groupedByHour.set(item.hourKey, existing)
                })
                
                // Sort posts within each hour group by time (minutes) then by post ID for consistency
                groupedByHour.forEach((group) => {
                  group.sort((a, b) => {
                    if (a.minutes !== b.minutes) {
                      return a.minutes - b.minutes
                    }
                    return a.post.id.localeCompare(b.post.id)
                  })
                })
                
                // Calculate final positions for each post
                // For cards: arrange horizontally when multiple posts are at the same hour
                const cardSpacing = 4 // Spacing between side-by-side cards
                
                const postsWithLayout = postsWithSlots.map(item => {
                  const hourGroup = groupedByHour.get(item.hourKey) || []
                  
                  // If dragging this post, use preview offset; if optimistic update exists, use that; otherwise use slot position
                  const isBeingDragged = draggedPost?.postId === item.post.id
                  const hasOptimisticUpdate = item.post.id in optimisticUpdates
                  
                  // Filter out dragged posts when calculating layout for non-dragged posts
                  const nonDraggedHourGroup = hourGroup.filter(g => draggedPost?.postId !== g.post.id)
                  const indexInHour = nonDraggedHourGroup.findIndex(g => g.post.id === item.post.id)
                  const hourGroupSize = nonDraggedHourGroup.length
                  
                  let topOffset: number
                  if (isBeingDragged) {
                    topOffset = draggedPost.previewOffset
                  } else if (hasOptimisticUpdate) {
                    topOffset = optimisticUpdates[item.post.id]
                  } else {
                    // Use the actual time position (slotTop) for vertical positioning
                    topOffset = item.slotTop
                  }
                  
                  // Calculate horizontal offset for side-by-side layout
                  // Only apply horizontal offset if there are multiple posts in the same hour (excluding dragged ones)
                  let leftOffset: number | string = 4 // Default left margin in pixels
                  let cardWidth: string = 'calc(100% - 8px)' // Default full width minus margins
                  
                  if (hourGroupSize > 1 && !isBeingDragged && !hasOptimisticUpdate) {
                    // Calculate width per card: divide available width by number of cards, accounting for spacing
                    // Formula: (100% - 8px - spacing between cards) / number of cards
                    const totalSpacing = (hourGroupSize - 1) * cardSpacing
                    cardWidth = `calc((100% - 8px - ${totalSpacing}px) / ${hourGroupSize})`
                    
                    // Calculate left offset: 4px (left margin) + index * (card width + spacing)
                    // Simplified formula: 4px + index * ((100% - 8px + spacing) / N)
                    leftOffset = `calc(4px + ${indexInHour} * ((100% - 8px + ${cardSpacing}px) / ${hourGroupSize}))`
                  }
                  
                  return {
                    ...item,
                    topOffset,
                    leftOffset,
                    cardWidth,
                    indexInGroup: indexInHour,
                    groupSize: hourGroupSize,
                    isBeingDragged,
                    hasOptimisticUpdate
                  }
                })
                
                return (
                  <div key={i} className={`border-r last:border-r-0 border-[#E5E2DC] relative flex flex-col h-full transition-colors ${
                    isPast
                      ? 'bg-[#FAF7F1]'
                      : isToday
                        ? 'bg-[#FFF6E8]'
                        : 'bg-[#FDFCF9]'
                  }`}>
                    {/* Day header */}
                    <div className={`h-20 border-b border-[#E5E2DC] flex items-center justify-center text-sm font-semibold shrink-0 backdrop-blur-sm ${
                      isPast
                        ? 'bg-[#FAF7F1]/80'
                        : isToday
                          ? 'bg-[#FFF6E8]/80'
                          : 'bg-[#FDFCF9]/80'
                    }`}>
                      <span className={
                        isToday
                          ? 'bg-flame text-ink w-6 h-6 flex items-center justify-center text-xs font-bold'
                          : isPast
                            ? 'text-[#999999]'
                            : 'text-[#1A1A1A]'
                      }>
                        {d.getDate()}
                      </span>
                    </div>
                    {/* Hour grid container */}
                    <div className="relative" style={{ height: `${hourHeight * 24}px` }}>
                      {/* Hour grid lines */}
                      <div className="absolute inset-0 grid grid-rows-24 pointer-events-none">
                        {Array.from({ length: 24 }).map((_, hr) => (
                          <div key={hr} className="border-b border-[#E5E2DC] bg-[#FDFCF9]"/>
                        ))}
                      </div>
                      {/* Posts positioned absolutely by time */}
                      <div 
                        className="absolute inset-0"
                        onDragOver={(e) => {
                          e.preventDefault()
                          e.stopPropagation()
                          handleDragOverDay(e, i)
                        }}
                        onDrop={(e) => {
                          e.preventDefault()
                          e.stopPropagation()
                          handleDropOnDay(e, d)
                        }}
                      >
                        {/* Current time indicator line */}
                        {isToday && (() => {
                          const now = new Date()
                          const heightPx = now.getHours() * hourHeight + (now.getMinutes() / 60) * hourHeight
                          return (
                            <div
                              className="absolute left-0 right-0 pointer-events-none z-30"
                              style={{ top: `${heightPx}px` }}
                            >
                              <div className="h-0.5 bg-[#FF6D1F] w-full" />
                              <div className="absolute -left-1.5 top-1/2 -translate-y-1/2 w-3 h-3 bg-[#FF6D1F] rounded-full border-2 border-[#FDFCF9]" />
                            </div>
                          )
                        })()}

                        {postsWithLayout.map(({ post, topOffset, leftOffset, cardWidth, isBeingDragged, hasOptimisticUpdate }) => {
                          // Hide the post in its original column if it's being dragged to a different column
                          const shouldHideInOriginalColumn = isBeingDragged && draggedPost?.dayIndex !== undefined && draggedPost.dayIndex !== i
                          if (shouldHideInOriginalColumn) {
                            return null
                          }
                          
                          const hours = post.scheduledFor.getHours()
                          const minutes = post.scheduledFor.getMinutes()
                          
                          // Display time: use preview time when dragging or optimistic update, original time otherwise
                          let displayHours = hours
                          let displayMins = minutes
                          if (isBeingDragged || hasOptimisticUpdate) {
                            const containerHeight = typeof window !== 'undefined' ? window.innerHeight - 160 : 600
                            const hourHeight = (containerHeight / 24) * 1.5 // Make hours 50% taller
                            const maxHeight = hourHeight * 24 // Total calendar height with multiplier
                            const clampedOffset = Math.max(0, Math.min(topOffset, maxHeight - 1))
                            const totalMinutes = Math.round((clampedOffset / hourHeight) * 60)
                            displayHours = Math.min(23, Math.floor(totalMinutes / 60))
                            displayMins = totalMinutes % 60
                          }
                          const time = `${displayHours.toString().padStart(2, '0')}:${displayMins.toString().padStart(2, '0')}`
                        
                          const postPlatforms = getPostPlatforms(post)
                          
                          const cardMaxHeight = Math.min(hourHeight * 0.9, 120) // Max height is 90% of hour or 120px
                          
                          return (
                            <div
                              key={post.id}
                              className={`absolute ${
                                isBeingDragged 
                                  ? 'cursor-grabbing z-20 shadow-[0_3px_0_0_theme(colors.lift)]' 
                                  : 'cursor-grab transition-all duration-200 z-10 hover:border-flame'
                              }`}
                              style={{ 
                                top: `${topOffset}px`,
                                left: typeof leftOffset === 'string' ? leftOffset : `${leftOffset}px`,
                                width: cardWidth,
                                maxHeight: `${cardMaxHeight}px`,
                                transform: isBeingDragged ? 'scale(1.05)' : 'none'
                              }}
                            >
                              <button
                                className="bg-paper border border-rule p-2 w-full text-left hover:border-flame transition-colors overflow-hidden select-none"
                                draggable={!isMobile}
                                onDragStart={(e) => {
                                  e.stopPropagation()
                                  handleDragStart(e, post.id, topOffset, i)
                                }}
                                onDragEnd={(e) => {
                                  e.stopPropagation()
                                  handleDragEnd()
                                }}
                                onClick={(e) => {
                                  // Only allow click to open dialog if not dragging
                                  if (!isDragging) {
                                    e.stopPropagation()
                                    handlePostPreview(post)
                                  }
                                }}
                              >
                                {/* Header: Time */}
                                <div className="mb-1.5">
                                  <div className="flex items-center justify-between mb-1">
                                    <span className="font-sans text-[11px] font-semibold text-ink-soft">{time}</span>
                                  </div>
                                  {/* Platform icons */}
                                  <div className="flex items-center gap-1 flex-wrap">
                                      {postPlatforms.map((platform) => {
                                        const platformLogo = getPlatformLogo(platform)
                                        return platformLogo ? (
                                          <div key={platform} className="h-3.5 w-3.5 flex items-center justify-center">
                                            <Image
                                              src={platformLogo}
                                              alt={platform}
                                              width={14}
                                              height={14}
                                              className={`object-contain w-full h-full ${
                                                platform === 'facebook' ? 'p-0' : ''
                                              }`}
                                              unoptimized
                                            />
                                          </div>
                                        ) : null
                                      })}
                                  </div>
                                </div>
                                
                                {/* Text preview */}
                                {post.content?.text && (
                                  <p className="font-sans text-[11px] text-ink-soft line-clamp-2 mb-1 leading-tight">
                                    {post.content.text}
                                  </p>
                                )}
                                
                              </button>
                            </div>
                          )
                        })}

                        {/* Render dragged post preview in target day column */}
                        {draggedPost && draggedPost.dayIndex === i && (() => {
                          const draggedPostData = workspacePosts.find(p => p.id === draggedPost.postId)
                          if (!draggedPostData) return null

                          // Check if this post is already rendered in this column (shouldn't happen, but safety check)
                          const alreadyRendered = posts.some(p => p.id === draggedPost.postId)
                          if (alreadyRendered) return null

                          const postPlatforms = getPostPlatforms(draggedPostData)
                          
                          // Calculate display time from preview offset
                          const containerHeight = typeof window !== 'undefined' ? window.innerHeight - 160 : 600
                          const hourHeight = (containerHeight / 24) * 1.5
                          const maxHeight = hourHeight * 24
                          const clampedOffset = Math.max(0, Math.min(draggedPost.previewOffset, maxHeight - 1))
                          const totalMinutes = Math.round((clampedOffset / hourHeight) * 60)
                          const displayHours = Math.min(23, Math.floor(totalMinutes / 60))
                          const displayMins = totalMinutes % 60
                          const time = `${displayHours.toString().padStart(2, '0')}:${displayMins.toString().padStart(2, '0')}`
                          
                          const cardMaxHeight = Math.min(hourHeight * 0.9, 120)
                          
                          return (
                            <div
                              key={`dragged-${draggedPost.postId}`}
                              className="absolute cursor-grabbing z-20 shadow-[0_3px_0_0_theme(colors.lift)]"
                              style={{ 
                                top: `${draggedPost.previewOffset}px`,
                                left: '4px',
                                width: 'calc(100% - 8px)',
                                maxHeight: `${cardMaxHeight}px`,
                                transform: 'scale(1.05)'
                              }}
                            >
                              <button
                                className="bg-paper border border-rule p-2 w-full text-left hover:border-flame transition-colors overflow-hidden select-none opacity-80"
                                draggable
                                onDragStart={(e) => {
                                  e.stopPropagation()
                                  handleDragStart(e, draggedPost.postId, draggedPost.previewOffset, i)
                                }}
                                onDragEnd={(e) => {
                                  e.stopPropagation()
                                  handleDragEnd()
                                }}
                              >
                                {/* Header: Time */}
                                <div className="mb-1.5">
                                  <div className="flex items-center justify-between mb-1">
                                    <span className="font-sans text-[11px] font-semibold text-ink-soft">{time}</span>
                                  </div>
                                  {/* Platform icons */}
                                  <div className="flex items-center gap-1 flex-wrap">
                                    {postPlatforms.map((platform) => {
                                      const platformLogo = getPlatformLogo(platform)
                                      return platformLogo ? (
                                        <div key={platform} className="h-3.5 w-3.5 flex items-center justify-center">
                                          <Image
                                            src={platformLogo}
                                            alt={platform}
                                            width={14}
                                            height={14}
                                            className={`object-contain w-full h-full ${
                                              platform === 'facebook' ? 'p-0' : ''
                                            }`}
                                            unoptimized
                                          />
                                        </div>
                                      ) : null
                                    })}
                                  </div>
                                </div>
                                
                                {/* Text preview */}
                                {draggedPostData.content?.text && (
                                  <p className="font-sans text-[11px] text-ink-soft line-clamp-2 mb-1 leading-tight">
                                    {draggedPostData.content.text}
                                  </p>
                                )}
                                
                              </button>
                            </div>
                          )
                        })()}
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )}
      </div>

      {/* Aggregated Mode Legend - hidden in monthly view to maximize grid space */}

      {/* Platform Legend - hidden in monthly view to maximize grid space */}

      {/* Post Details Modal */}
      {selectedPostForPreview && (
        <PostPreviewModal
          post={selectedPostForPreview}
          socialAccounts={socialAccounts}
          open={!!selectedPostForPreview}
          onOpenChange={(open) => {
            if (!open) {
              setSelectedPostForPreview(null)
            }
          }}
          onUpdate={async () => { await refreshPosts() }}
        />
      )}

      {/* Delete Confirmation Dialog */}
      <DeletePostConfirmationDialog
        open={showDeleteConfirmation}
        onOpenChange={(open) => {
          setShowDeleteConfirmation(open)
          if (!open) {
            setPostToDelete(null)
          }
        }}
        onConfirm={async (confirm) => {
          if (!postToDelete || !user?.uid) return

          setIsDeleting(true)
          try {
            const token = await user.getIdToken()
            const response = await fetch('/api/posts/delete', {
              method: 'DELETE',
              headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`,
              },
              body: JSON.stringify({
                postId: postToDelete.id,
                userId: user.uid,
                deleteFromPlatforms: confirm?.deleteFromPlatforms?.length ? confirm.deleteFromPlatforms : undefined,
              })
            })

            if (response.ok) {
              await refreshPosts()
              setSelectedPostForPreview(null)
              setPostToDelete(null)
              toast.success(t('toasts.postDeleted'))
            } else {
              toast.error(t('toasts.failedToDelete'))
            }
          } catch (error) {
            reportClientFailure(error, 'calendar_page.delete_post');
            console.error('Error deleting post:', error)
            toast.error(t('toasts.failedToDelete'))
          } finally {
            setIsDeleting(false)
            setShowDeleteConfirmation(false)
          }
        }}
        isDeleting={isDeleting}
        post={postToDelete}
      />
    </div>
  )
}

