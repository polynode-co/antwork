'use client'

import React, { useMemo, useState, useCallback, useEffect } from 'react'
import { reportClientFailure } from '@/lib/client-failure';
import { reportHandledError } from '@/lib/error-reporting';
import {
  AlertTriangle,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Plus,
  RefreshCw,
} from 'lucide-react'
import { RaisedButton } from '@/components/ui/raised-button'
import { AppEmptyState, agentPanelClass } from '@/components/ui/app-surface'
import { PageHeader, PageShell, segmentInGroup } from '@/components/ui/app-page'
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
import { heldForApproval } from '@/components/posts/shared/approval'
import { groupPostsByCampaign } from '@/components/posts/shared/post-groups'
import { getPlatformLogo } from '@/lib/platform-utils'
import { useIsMobile } from '@/hooks/use-mobile'
import { cn } from '@/lib/utils'
import { COLUMN_HEAD, FIELD_LABEL, GROUP_LABEL, META_TEXT } from '@/components/ui/text-styles'

type PostStatus = 'scheduled' | 'published' | 'failed' | 'pending_approval' | 'unknown'
type CalendarView = 'month' | 'week' | 'list'

const CALENDAR_VIEWS: readonly CalendarView[] = ['month', 'week', 'list'] as const

/**
 * How many chips fit in a month cell before the overflow link.
 *
 * A cell is one sixth of the grid's height, so around 100px on a laptop. A
 * month chip is one line, logo, time and caption, about 22px with its gap.
 * Three, under the date.
 */
const MONTH_CELL_POSTS = 3

/**
 * Fill and text weight per status, the same three swatches the legend shows.
 *
 * Band fill for something still to happen, a ruled white chip once it has,
 * the danger tint when it did not. Square-ish and flat, like the landing's
 * product-shot table: a month holds dozens of these.
 */
const CARD_TONE: Record<PostStatus, { bg: string; time: string; title: string }> = {
  scheduled: { bg: 'bg-[#EAF1FD] border-[#EAF1FD]', time: 'text-info', title: 'text-ink' },
  published: { bg: 'bg-[#EEF6F0] border-[#EEF6F0]', time: 'text-ok', title: 'text-ink-soft' },
  failed: { bg: 'bg-[#FBEDED] border-[#FBEDED]', time: 'text-ink', title: 'text-ink' },
  // Held for approval (Agency): drawn where it would go, in the colour that
  // asks for someone, because nothing goes out until they answer.
  pending_approval: { bg: 'bg-flame-tint border-flame/40', time: 'text-flame', title: 'text-ink' },
  // A status the app cannot place: quiet and dashed, never passed off as scheduled.
  unknown: { bg: 'bg-white border-dashed border-[#C9C2B7]', time: 'text-ink-muted', title: 'text-ink-muted' },
}

/** The same three states at mobile width, where only a dot fits. */
const DOT_TONE: Record<PostStatus, string> = {
  scheduled: 'bg-info',
  published: 'bg-ok',
  failed: 'bg-danger',
  pending_approval: 'bg-white border-2 border-flame',
  unknown: 'bg-[#C9C2B7]',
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
  titleLines = 2,
  compact = false,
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
  /** How many caption lines a clamped card shows. The week board has the
   *  height for four; a month cell does not. */
  titleLines?: 2 | 4
  /** The month grid's one-line chip: logo, time and caption side by side. */
  compact?: boolean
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

  const logoMarks = logos.map((p) => {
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
  })

  if (compact) {
    return (
      <button
        type="button"
        draggable={draggable}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        onClick={onOpen}
        title={caption || undefined}
        className={cn(
          'w-full flex items-center gap-1.5 px-1.5 py-[3px] rounded-[2px] border text-left transition-colors',
          tone.bg,
          dimmed ? 'opacity-50 cursor-grabbing' : 'cursor-pointer hover:border-ink/30',
          'focus:outline-none focus-visible:ring-2 focus-visible:ring-flame/40'
        )}
      >
        {logoMarks}
        <span className={cn('shrink-0 font-mono text-[10px] font-medium tabular-nums', tone.time)}>
          {clockTime(post.scheduledFor)}
        </span>
        {campaignCount != null && (
          <span className={cn('shrink-0 font-mono text-[9px] font-semibold tabular-nums', tone.time)}>
            &times;{campaignCount}
          </span>
        )}
        <span className={cn('flex-1 min-w-0 truncate font-sans text-[11px] leading-[15px]', tone.title)}>
          {caption || <em className="not-italic text-ink-faint">{t('noCaption')}</em>}
        </span>
        {campaignCount != null && (
          <ChevronDown
            className={cn('w-[10px] h-[10px] shrink-0 transition-transform', tone.time, expanded && 'rotate-180')}
            aria-hidden
          />
        )}
        {status === 'published' && (
          <Check className="w-[10px] h-[10px] shrink-0 text-ok" aria-label={t('status.published')} />
        )}
        {status === 'failed' && (
          <AlertTriangle className="w-[10px] h-[10px] shrink-0 text-danger" aria-label={t('status.failed')} />
        )}
      </button>
    )
  }

  return (
    <button
      type="button"
      draggable={draggable}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onClick={onOpen}
      title={caption || undefined}
      className={cn(
        'w-full flex flex-col gap-1 px-2 py-1.5 rounded-[2px] border text-left transition-colors',
        tone.bg,
        dimmed ? 'opacity-50 cursor-grabbing' : 'cursor-pointer hover:border-ink/30',
        'focus:outline-none focus-visible:ring-2 focus-visible:ring-flame/40'
      )}
    >
      <span className="w-full flex items-center gap-[7px]">
        <span className={cn('font-mono text-[10px] font-semibold tabular-nums', tone.time)}>
          {clockTime(post.scheduledFor)}
        </span>
        <span className="flex-1 min-w-0 flex items-center gap-1.5">
          {logoMarks}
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
          <Check className="w-[11px] h-[11px] shrink-0 text-ok" aria-label={t('status.published')} />
        )}
        {status === 'failed' && (
          <AlertTriangle className="w-[11px] h-[11px] shrink-0 text-danger" aria-label={t('status.failed')} />
        )}
      </span>
      <span
        className={cn(
          'w-full font-sans text-[11px] leading-[15px] break-words',
          tone.title,
          clampTitle && (titleLines === 4 ? 'line-clamp-4' : 'line-clamp-2')
        )}
      >
        {caption || <em className="not-italic text-ink-faint">{t('noCaption')}</em>}
      </span>
    </button>
  )
}

/** Most urgent first — see `campaignStatus`. The calendar never shows drafts. */
const CAMPAIGN_STATUS_ORDER: PostStatus[] = ['failed', 'unknown', 'pending_approval', 'scheduled', 'published']

export default function WorkspaceCalendar() {
  const {
    scheduledPosts,
    refreshPosts,
    currentWorkspace,
  } = useWorkspace()
  const params = useParams()
  const router = useRouter()
  const workspaceId = params.workspaceId as string
  const t = useTranslations('calendarPage')
  const tApproval = useTranslations('posts.approval')
  const locale = useLocale()
  const { user } = useAuth()
  const { socialAccounts } = useSocialAccounts()
  const isMobile = useIsMobile()
  
  const [currentDate, setCurrentDate] = useState(new Date())
  // The same refresh the Posts page has: re-reads the workspace's posts, so a
  // post an AI scheduled elsewhere shows without reloading the page.
  const [isRefreshing, setIsRefreshing] = useState(false)
  const handleRefresh = async () => {
    setIsRefreshing(true)
    try {
      await refreshPosts()
    } catch (error) {
      // Reported: the spinner stops and the calendar is unchanged, with no toast.
      reportHandledError(error, 'calendar_page.refresh')
    } finally {
      setIsRefreshing(false)
    }
  }
  const [viewMode, setViewMode] = useState<CalendarView>('month')
  // A month grid is unreadable at phone width (each cell ~50px), so a phone
  // opens on the list. Read once on mount: a later switch is the user's.
  useEffect(() => {
    if (window.matchMedia('(max-width: 767px)').matches) setViewMode('list')
  }, [])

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
      map.set(
        post.id,
        overall === 'success' ? 'published'
        : overall === 'failed' || overall === 'pending_approval' || overall === 'unknown' ? overall
        : 'scheduled'
      )
    }
    return map
  }, [allWorkspacePosts])

  const workspacePosts = allWorkspacePosts

  const [isDragging, setIsDragging] = useState(false)
  const [dragOverDayIndex, setDragOverDayIndex] = useState<number | null>(null)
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
    setIsDragging(false)
    setSelectedPostForPreview(null)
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




  const hasPendingApproval = useMemo(
    () =>
      currentWorkspace?.settings?.requireApproval === true ||
      allWorkspacePosts.some((post) => post.status === 'pending_approval'),
    [allWorkspacePosts, currentWorkspace?.settings?.requireApproval]
  )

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

  const handleDragStart = (e: React.DragEvent<HTMLElement>, postId: string) => {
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
  }

  const handleDragEnd = () => {
    // Clear drag state if user cancels the drag
    setDragOverDayIndex(null)
    // Small delay to prevent click event from firing immediately after drag
    setTimeout(() => setIsDragging(false), 100)
  }

  const handleDragOverDay = (e: React.DragEvent<HTMLElement>) => {
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    // Month cells and week columns both carry their index, so the target
    // highlight works the same in either view.
    const dayIdx = parseInt(e.currentTarget.getAttribute('data-day-index') || '-1')
    if (dayIdx >= 0) setDragOverDayIndex(dayIdx)
  }

  const handleDropOnDay = async (e: React.DragEvent<HTMLElement>, targetDate: Date) => {
    e.preventDefault()
    e.stopPropagation()

    // Disable drop on mobile
    if (isMobile) {
      return
    }

    // Clear drag over state
    setDragOverDayIndex(null)

    const postId = e.dataTransfer.getData('application/x-post-id')
    if (!postId) return

    const post = workspacePosts.find(p => p.id === postId)
    if (!post) return

    // A drop moves the post to another day and keeps its time. Changing the
    // time itself happens in the post's editor.
    const newDate = new Date(targetDate)
    newDate.setHours(post.scheduledFor.getHours(), post.scheduledFor.getMinutes(), 0, 0)

    if (newDate <= new Date()) {
      toast.error(t('toasts.cannotReschedulePast'))
      return
    }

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
      // A workspace with approvals on holds the moved post for a yes again.
      // error-reporting: log-only — an unreadable success body only loses which toast to show
      const saved = await res.json().catch(() => null)
      if (heldForApproval(saved)) {
        toast.success(tApproval('sentForApproval'), { description: tApproval('sentForApprovalDescription') })
      } else {
        toast.success(t('toasts.postRescheduled'))
      }
      await refreshPosts()
    } catch (err) {
      // The user dragged a post to a new slot, it bounced back, and the toast
      // carries whatever the server said — which is nothing when the failure
      // was a network or serialization error.
      reportClientFailure(err, 'calendar.drag_reschedule')
      toast.error((err as Error).message || t('toasts.failedToReschedule'))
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

  /** The posts inside the period the header names, for its one-line summary. */
  const periodSummary = useMemo(() => {
    const inPeriod =
      viewMode === 'week'
        ? weekDays.flatMap((d) => getPostsForDate(d))
        : workspacePosts.filter(
            (p) =>
              p.scheduledFor.getMonth() === currentDate.getMonth() &&
              p.scheduledFor.getFullYear() === currentDate.getFullYear()
          )
    const accounts = new Set(inPeriod.map((p) => p.accountId || getPostPlatforms(p)[0] || p.id))
    return { posts: inPeriod.length, accounts: accounts.size }
  }, [viewMode, weekDays, getPostsForDate, workspacePosts, currentDate, getPostPlatforms])

  /**
   * The days left in the real current week, today included, with nothing on
   * them. Counted from the posts this page already holds, so the bar and the
   * marked cells only ever say what the grid itself shows. Empty for a
   * workspace with no posts at all: the first-run banner speaks for that one.
   */
  const gapDays = useMemo(() => {
    if (workspacePosts.length === 0) return []
    return getDaysInWeek(today).filter((d) => d >= today && getPostsForDate(d).length === 0)
  }, [workspacePosts, getDaysInWeek, today, getPostsForDate])
  const gapKeys = useMemo(() => new Set(gapDays.map((d) => d.toDateString())), [gapDays])

  const openCompose = useCallback(
    () => router.push(`/workspace/${workspaceId}/compose`),
    [router, workspaceId]
  )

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

  /**
   * One day's posts as cards, a fan-out folded into one expandable entry.
   * Shared by the month cells, which cap how many show, and the week board,
   * which shows every one, so the two views cannot drift apart.
   */
  const renderEntries = (
    entries: ReturnType<typeof groupPostsByCampaign>,
    titleLines: 2 | 4 = 2,
    compact = false,
  ) =>
    entries.map((entry) =>
      entry.posts.length > 1 ? (
        <React.Fragment key={entry.key}>
          <EventCard
            post={entry.lead}
            status={campaignStatus(entry.posts)}
            platforms={entry.posts.map((p) => getPostPlatforms(p)[0])}
            campaignCount={entry.posts.length}
            expanded={expandedCampaigns.has(entry.key)}
            titleLines={titleLines}
            compact={compact}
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
                    titleLines={titleLines}
                    compact={compact}
                    onOpen={() => handlePostPreview(post)}
                    onDragStart={(e) => handleDragStart(e, post.id)}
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
            titleLines={titleLines}
            compact={compact}
            onOpen={() => handlePostPreview(entry.lead)}
            onDragStart={(e) => handleDragStart(e, entry.lead.id)}
            onDragEnd={handleDragEnd}
          />
        </PostHoverPreviewWrapper>
      ),
    )

  /** Clear the drop highlight only when the pointer really leaves the target,
   *  not when it crosses onto one of its own cards. */
  const handleDragLeaveDay = (e: React.DragEvent<HTMLElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    const relatedTarget = e.relatedTarget as HTMLElement | null
    if (!relatedTarget || !e.currentTarget.contains(relatedTarget)) {
      const x = e.clientX
      const y = e.clientY
      if (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) {
        setDragOverDayIndex(null)
      }
    }
  }

  const weekStart = getStartOfWeek(currentDate)
  const pageTitle =
    viewMode === 'week'
      ? `${t('weekOf')} ${weekStart.toLocaleDateString(locale, { day: 'numeric', month: 'long' })}`
      : monthNames[currentDate.getMonth()]

  // The cells a reader can fill: an empty day left in this week, marked so
  // the gap shows before it is counted. Opens compose; nothing is drafted for
  // them.
  const fillDayButton = (date: Date) => (
    <button
      type="button"
      onClick={openCompose}
      aria-label={t('gaps.fillDay', { day: formatAgendaDay(date, locale) })}
      className="flex-1 min-h-[28px] w-full flex items-center justify-center rounded-[2px] border border-dashed border-flame/70 font-sans text-[12px] font-medium text-flame hover:bg-flame-tint transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-flame/40"
    >
      {t('gaps.fillShort')}
    </button>
  )

  return (
    <PageShell bleed>
      <div className="shrink-0 px-4 sm:px-6 md:px-10 pt-6 md:pt-8">
        <PageHeader look="landing"
          eyebrow={t('eyebrow', { period: periodLabel })}
          title={pageTitle}
          description={
            <>
              {periodSummary.posts > 0
                ? t('summary', {
                    count: periodSummary.posts,
                    period: periodLabel,
                    accounts: periodSummary.accounts,
                  })
                : t('summaryEmpty', { period: periodLabel })}{' '}
              {/* Every time on this page is rendered in the reader's own zone,
                  including the ones their AI scheduled from somewhere else.
                  `suppressHydrationWarning` because the server's zone is
                  legitimately not the reader's. */}
              <span suppressHydrationWarning title={t('timezone.title')}>
                {t('timezone.lede', { zone: timezoneLabel })}
              </span>
            </>
          }
          actions={
            <>
              {/* Icon only, raised like the Posts page's refresh beside its actions. */}
              <RaisedButton
                onClick={handleRefresh}
                disabled={isRefreshing}
                aria-label={t('refresh')}
                title={t('refresh')}
                className="flex h-10 cursor-pointer items-center justify-center px-3"
              >
                <RefreshCw className={cn('w-3.5 h-3.5', isRefreshing && 'animate-spin')} />
              </RaisedButton>
              <div className="flex" role="group" aria-label={t('viewModes.label')}>
                {CALENDAR_VIEWS.map((view, i) => (
                  <button
                    key={view}
                    type="button"
                    onClick={() => setViewMode(view)}
                    aria-pressed={viewMode === view}
                    className={segmentInGroup(
                      viewMode === view,
                      i,
                      cn(
                        'h-10 px-2.5 md:px-3.5 font-mono text-[11px] uppercase tracking-[0.12em]',
                        i === 0 && 'rounded-l-[4px]',
                        i === CALENDAR_VIEWS.length - 1 && 'rounded-r-[4px]'
                      )
                    )}
                  >
                    {t(`viewModes.${view}`)}
                  </button>
                ))}
              </div>

              {/* One connected control rather than two loose chevrons: the
                  period is a position you move through. Today drops out under
                  sm so the row still fits a phone. */}
              <div className="flex items-stretch border border-rule rounded-[4px] bg-paper overflow-hidden">
                <button
                  type="button"
                  onClick={goToPrevious}
                  aria-label={t('nav.previous')}
                  className="w-10 h-10 flex items-center justify-center text-ink-soft hover:bg-band hover:text-ink transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-flame/40"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={goToToday}
                  className="hidden sm:flex items-center h-10 px-3 border-x border-rule font-sans text-[13px] font-medium text-ink-soft hover:bg-band hover:text-ink transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-flame/40"
                >
                  {t('today')}
                </button>
                <button
                  type="button"
                  onClick={goToNext}
                  aria-label={t('nav.next')}
                  className="w-10 h-10 flex items-center justify-center border-l border-rule sm:border-l-0 text-ink-soft hover:bg-band hover:text-ink transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-flame/40"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              <RaisedButton
                variant="primary"
                onClick={openCompose}
                aria-label={t('schedulePost')}
                className="flex items-center gap-2 px-3 sm:px-4 py-2.5 font-sans text-[13px] font-semibold"
              >
                <Plus className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{t('schedulePost')}</span>
              </RaisedButton>
            </>
          }
        />
      </div>

      {/* A brand-new workspace says what this page will hold and what is
          still missing. Renders nothing once the workspace has a post. */}
      <FirstRunBanner surface="calendar" />

      <div className="flex-1 min-h-0 flex flex-col gap-4 px-4 sm:px-6 md:px-10 pt-5 pb-6">
        {/* The page's one dark surface: the gaps left in this week, read off
            the grid. It points at compose; nothing here drafts anything. */}
        {gapDays.length > 0 && (
          <div
            data-testid="calendar-gaps"
            className={agentPanelClass('shrink-0 flex flex-wrap items-center gap-x-4 gap-y-1.5 px-4 py-3')}
          >
            <span className="flex items-start gap-2.5 min-w-0 flex-1 font-sans text-[13px] leading-[1.5]">
              <span className="mt-[3px] w-2.5 h-2.5 shrink-0 bg-flame rounded-[1px]" aria-hidden />
              <span>
                {t('gaps.summary', {
                  count: gapDays.length,
                  days: gapDays
                    .map((d) => d.toLocaleDateString(locale, { weekday: 'short', day: 'numeric' }))
                    .join(', '),
                })}
              </span>
            </span>
            <button
              type="button"
              onClick={openCompose}
              className="shrink-0 text-[12px] text-flame hover:underline focus:outline-none focus-visible:underline"
            >
              {'\u203A'} {t('gaps.cta')}
            </button>
          </div>
        )}

      {/* Calendar Grid */}
      <div
        data-testid="workspace-calendar"
        className="flex-1 flex flex-col min-h-0 overflow-hidden bg-white border border-rule rounded-[4px]"
      >
        {/* Days header */}
        {viewMode === 'month' ? (
          <div className="shrink-0 grid grid-cols-7 bg-band border-b border-rule">
            {daysOfWeek.map((day) => (
              <div key={day} className="px-1.5 md:px-3 py-2.5 border-r border-rule last:border-r-0 overflow-hidden">
                <span className={cn(COLUMN_HEAD, 'truncate')}>
                  {day}
                </span>
              </div>
            ))}
          </div>
        ) : null}

        {/* Calendar body */}
        {viewMode === 'month' ? (
          <div
            className="flex-1 grid grid-cols-7 min-h-0 overflow-hidden"
            style={{ gridTemplateRows: 'repeat(6, 1fr)' }}
          >
            {days.map((day, index) => {
              const posts = getPostsForDate(day.fullDate)
              const isToday = day.fullDate.toDateString() === today.toDateString()
              const isGap = gapKeys.has(day.fullDate.toDateString())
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
                    'flex flex-col gap-1 overflow-hidden p-1.5 md:p-2',
                    // Rules on the right and bottom; the last column and row
                    // lean on the frame's own border instead of doubling it.
                    'border-rule transition-colors',
                    index % 7 !== 6 && 'border-r',
                    index < 35 && 'border-b',
                    !day.isCurrentMonth
                      ? 'bg-band/50'
                      : isToday
                        ? 'bg-flame-tint'
                        : 'bg-white hover:bg-band/50',
                    dragOverDayIndex === index && isDragging && 'ring-2 ring-inset ring-flame bg-flame-tint'
                  )}
                  onDragOver={handleDragOverDay}
                  onDragLeave={handleDragLeaveDay}
                  onDrop={(e) => handleDropOnDay(e, day.fullDate)}
                >
                  <div className="shrink-0 flex items-center justify-between gap-1">
                    <span
                      className={cn(
                        'font-mono text-[12px] tabular-nums',
                        isToday
                          ? 'text-flame font-semibold'
                          : day.isCurrentMonth
                            ? 'text-ink'
                            : 'text-[#C9C2B7]'
                      )}
                    >
                      {day.date}
                    </span>
                    <span className="flex items-center gap-1.5">
                      {posts.length > 0 && (
                        <span className="font-mono text-[10px] text-[#8C857D] tabular-nums">
                          {posts.length}
                        </span>
                      )}
                      {isToday && (
                        <span className="hidden md:inline font-sans text-[11px] font-semibold text-flame">
                          {t('todayShort')}
                        </span>
                      )}
                    </span>
                  </div>

                  {/* Under md a cell is ~53px wide (375/7) minus padding, which
                      fits neither a time nor a caption. Mobile gets a row of
                      status dots and the List view; md+ gets the real chips. */}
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

                  <div className="hidden md:flex flex-1 flex-col gap-1 min-h-0" onClick={(e) => e.stopPropagation()}>
                    {renderEntries(visible, 2, true)}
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
                    {isGap && fillDayButton(day.fullDate)}
                  </div>
                </div>
              )
            })}
          </div>
        ) : viewMode === 'list' ? (
          <div className="flex-1 min-h-0 overflow-auto">
            {agenda.length === 0 ? (
              <AppEmptyState
                icon={CalendarDays}
                title={t('empty.title')}
                description={t('empty.description', { period: periodLabel })}
              />
            ) : (
              agenda.map(({ key, date, posts }) => (
                <section key={key}>
                  <header className="sticky top-0 z-10 flex items-center justify-between gap-3 px-4 py-2 bg-band border-y border-rule -mt-px">
                    <span className={GROUP_LABEL}>
                      {formatAgendaDay(date, locale)}
                    </span>
                    <span className={META_TEXT}>
                      {t('postCount', { count: posts.length })}
                    </span>
                  </header>
                  <div className="px-4 py-2.5 flex flex-col gap-1.5">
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
          /* The week as seven days of cards rather than a 24-hour grid. The
             grid spent most of the screen on empty hours, squeezed posts that
             shared an hour into slivers, and showed a bare date number per
             column. Here every day says what it is, how many posts it holds and
             what they are, and an empty day says so, so gaps show at a glance.
             Under md the days stack, because seven columns do not fit a phone. */
          <div className="flex-1 min-h-0 overflow-auto">
            <div className="grid grid-cols-1 md:grid-cols-7 md:min-h-full">
              {weekDays.map((d, i) => {
                const posts = getPostsForDate(d).sort((a, b) => a.scheduledFor.getTime() - b.scheduledFor.getTime())
                const isToday = d.toDateString() === today.toDateString()
                const isPast = isPastDate(d)
                const tone = isToday ? 'bg-flame-tint' : isPast ? 'bg-band/50' : 'bg-white'
                return (
                  <section
                    key={i}
                    data-day-index={i}
                    data-testid="calendar-week-day"
                    className={cn(
                      'flex flex-col min-w-0 border-b md:border-b-0 md:border-r md:last:border-r-0 border-rule transition-colors',
                      tone,
                      dragOverDayIndex === i && isDragging && 'ring-2 ring-inset ring-flame bg-flame-tint'
                    )}
                    onDragOver={handleDragOverDay}
                    onDragLeave={handleDragLeaveDay}
                    onDrop={(e) => handleDropOnDay(e, d)}
                  >
                    <header className={cn('md:sticky md:top-0 z-10 flex items-baseline justify-between gap-2 px-3 py-2.5 border-b border-rule', isToday ? tone : 'bg-band')}>
                      <span className="flex items-baseline gap-1.5 min-w-0">
                        <span className={FIELD_LABEL}>
                          {daysOfWeek[i]}
                        </span>
                        <span
                          className={cn(
                            'font-mono text-[15px] font-semibold tabular-nums',
                            isToday ? 'text-flame' : isPast ? 'text-ink-faint' : 'text-ink'
                          )}
                        >
                          {d.getDate()}
                        </span>
                        {isToday && (
                          <span className="font-sans text-[11px] font-semibold text-flame">
                            {t('todayShort')}
                          </span>
                        )}
                      </span>
                      {posts.length > 0 && (
                        <span className={cn(META_TEXT, 'whitespace-nowrap')}>
                          {t('postCount', { count: posts.length })}
                        </span>
                      )}
                    </header>
                    <div className="flex-1 flex flex-col gap-[5px] p-2" onClick={(e) => e.stopPropagation()}>
                      {posts.length === 0 ? (
                        gapKeys.has(d.toDateString()) ? (
                          <div className="flex min-h-[64px]">{fillDayButton(d)}</div>
                        ) : (
                          <span className="px-1 py-1.5 font-sans text-[12px] text-ink-faint">{t('weekEmpty')}</span>
                        )
                      ) : (
                        renderEntries(groupPostsByCampaign(posts), 4)
                      )}
                    </div>
                  </section>
                )
              })}
            </div>
          </div>
        )}
      </div>

        {/* The swatches the grid uses, so a chip's fill reads without hovering.
            The list view writes its states out, so it goes without. */}
        {viewMode !== 'list' && (
          <ul
            aria-label={t('legend.label')}
            className="hidden md:flex shrink-0 flex-wrap items-center gap-x-5 gap-y-2 font-sans text-[12px] text-ink-soft"
          >
            <li className="flex items-center gap-2">
              <span className="w-3 h-3 rounded-[2px] bg-[#EAF1FD] border border-info/40" aria-hidden />
              {t('status.scheduled')}
            </li>
            <li className="flex items-center gap-2">
              <span className="w-3 h-3 rounded-[2px] bg-[#EEF6F0] border border-ok/40" aria-hidden />
              {t('status.published')}
            </li>
            <li className="flex items-center gap-2">
              <span className="w-3 h-3 rounded-[2px] bg-[#FBEDED]" aria-hidden />
              {t('status.failed')}
            </li>
            {/* Only where approvals are in play: a workspace that never held a
                post has no use for the swatch. */}
            {hasPendingApproval && (
              <li className="flex items-center gap-2">
                <span className="w-3 h-3 rounded-[2px] bg-flame-tint border border-flame/40" aria-hidden />
                {t('status.pending_approval')}
              </li>
            )}
            {gapDays.length > 0 && (
              <li className="flex items-center gap-2">
                <span className="w-3 h-3 rounded-[2px] border border-dashed border-flame" aria-hidden />
                {t('legend.empty')}
              </li>
            )}
          </ul>
        )}
      </div>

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
    </PageShell>
  )
}

