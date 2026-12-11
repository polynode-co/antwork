'use client'

import React, { useMemo, useState, useCallback, useEffect, useSyncExternalStore } from 'react'
import { reportClientFailure } from '@/lib/client-failure';
import { reportHandledError } from '@/lib/error-reporting';
import { CalendarDays } from 'lucide-react'
import { AppEmptyState } from '@/components/ui/app-surface'
import { PageShell } from '@/components/ui/app-page'
import { FirstRunBanner } from '@/components/onboarding/first-run-guide'
import { toast } from 'sonner'
import { PostHoverPreviewWrapper } from '@/components/posts/previews/post-hover-preview'
import { ScheduledPost } from '@/types/database'
import { useWorkspace } from '@/contexts/workspace-context'
import { useAuth } from '@/components/auth/auth-context'
import { useParams, useRouter } from 'next/navigation'
import { DeletePostConfirmationDialog } from '@/components/posts/dialogs/delete-post-confirmation-dialog'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import { useTranslations, useLocale } from 'next-intl'
import { heldForApproval } from '@/components/posts/shared/approval'
import { COMPOSE_DAY_PARAM, toDateInputValue } from '@/lib/compose/schedule-time'
import { withPostOrigin, type PostOrigin } from '@/lib/posts/post-origin'
import { isPostLimitRefusal, offerPostLimitUpgrade } from '@/components/posts/shared/post-limit-offer'
import { offerTikTokAudience, tiktokAudienceRefusal } from '@/components/posts/shared/tiktok-audience-offer'
import { groupPostsByCampaign } from '@/components/posts/shared/post-groups'
import {
  calendarPosts,
  calendarStatus,
  campaignStatusOf,
  moveRequestBody,
  movedTo,
} from '@/components/calendar/calendar-posts'
import {
  browserStorage,
  countByStatus,
  legendStatuses,
  readHiddenStatuses,
  statusFilterKey,
  storedFilterRaw,
  toggleStatus,
  visiblePosts,
  writeHiddenStatuses,
  type FilterableStatus,
} from '@/components/calendar/calendar-status'
import { useIsMobile } from '@/hooks/use-mobile'
import { reconnectBlockedPosts } from '@/lib/support/broken-accounts'
import { cn } from '@/lib/utils'
import {
  DropHint,
  EntryCard,
  FillDayButton,
  ListRow,
  PeriodNav,
  RefreshButton,
  StatusDot,
  StatusLegend,
  TodayPill,
  VersionLine,
  ViewSwitch,
  clockTime,
  isBlankDayClick,
  type CalendarView,
  type PostStatus,
} from '@/components/calendar/calendar-v3'

/**
 * How many entries fit in a month cell before "+N more". An entry is two
 * lines (time, logos and status; then the caption), so a cell holds two.
 */
const MONTH_CELL_POSTS = 2

/** Uppercase mono column heads and day labels, as the Posts v3 table heads. */
const HEAD = 'font-mono text-[10.5px] uppercase tracking-[0.08em]'

/** Who re-reads the legend filter: this tab after a click, other tabs on `storage`. */
const statusFilterListeners = new Set<() => void>()
function subscribeStatusFilter(listener: () => void): () => void {
  statusFilterListeners.add(listener)
  window.addEventListener('storage', listener)
  return () => {
    statusFilterListeners.delete(listener)
    window.removeEventListener('storage', listener)
  }
}
function notifyStatusFilter(): void {
  for (const listener of statusFilterListeners) listener()
}

/** One day's posts, earliest first. */
function postsOn(posts: ScheduledPost[], date: Date): ScheduledPost[] {
  return posts
    .filter(post =>
      post.scheduledFor.getDate() === date.getDate() &&
      post.scheduledFor.getMonth() === date.getMonth() &&
      post.scheduledFor.getFullYear() === date.getFullYear()
    )
    .sort((a, b) => a.scheduledFor.getTime() - b.scheduledFor.getTime())
}

function formatAgendaDay(date: Date, locale: string): string {
  return date.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' })
}

type DayEntries = ReturnType<typeof groupPostsByCampaign>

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
  const tDetails = useTranslations('posts.details')
  const locale = useLocale()
  const { user } = useAuth()
  // Every account, the ones that need reconnecting included: their scheduled
  // posts carry the red "Reconnect" badge (#3274).
  const { allAccounts: socialAccounts } = useSocialAccounts()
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
  // `?date=YYYY-MM-DD` (a post's "Show in Calendar", the way back from a post)
  // opens on that day's month and week, and `?view=` on that view. Without a
  // view a phone opens on the list: a month grid is unreadable at phone width
  // (each cell ~50px). Read once on mount from `window.location`, as the posts
  // page reads its filters, so the page needs no Suspense boundary.
  const [urlRead, setUrlRead] = useState(false)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const view = params.get('view')
    if (view === 'month' || view === 'week' || view === 'list') setViewMode(view)
    else if (window.matchMedia('(max-width: 767px)').matches) setViewMode('list')
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(params.get('date') ?? '')
    if (match) {
      const day = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
      if (!Number.isNaN(day.getTime())) setCurrentDate(day)
    }
    setUrlRead(true)
  }, [])
  // The view and day shown stay in the URL, so a reload and the browser's
  // Back from a post land on the same week or month.
  useEffect(() => {
    if (!urlRead) return
    const url = new URL(window.location.href)
    url.searchParams.set('date', toDateInputValue(currentDate))
    url.searchParams.set('view', viewMode)
    if (url.href !== window.location.href) window.history.replaceState(window.history.state, '', url.href)
  }, [urlRead, currentDate, viewMode])

  // The workspace's posts, drafts only with a tentative date somebody chose
  // (`onCalendar`): planning a week needs no scheduling, and an undated draft
  // is never given a guessed day. Memoized to prevent infinite loops.
  const workspacePosts = useMemo(
    () => calendarPosts(scheduledPosts, workspaceId),
    [scheduledPosts, workspaceId]
  )

  // Single-account model: each post has exactly one bound platform.
  const getPostPlatform = useCallback((post: ScheduledPost): string => {
    if (post.platform) return post.platform
    if (post.accountId) {
      const account = socialAccounts.find(acc => acc.id === post.accountId)
      if (account?.platform) return account.platform
    }
    return ''
  }, [socialAccounts])

  /** Scheduled posts that fail at their time unless their account is reconnected. */
  const reconnectIds = useMemo(
    () => new Set(reconnectBlockedPosts(workspacePosts, socialAccounts).map((p) => p.id)),
    [workspacePosts, socialAccounts]
  )
  const needsReconnect = (posts: ScheduledPost[]) => posts.some((p) => reconnectIds.has(p.id))

  /** Overall status per post, mapped to the ones the calendar draws. */
  const statusById = useMemo(() => {
    const map = new Map<string, PostStatus>()
    for (const post of workspacePosts) map.set(post.id, calendarStatus(post))
    return map
  }, [workspacePosts])

  // The post being dragged: dimmed where it was, and its time shown where it
  // would land. A drop keeps the time; only the editor changes it.
  const [draggingPost, setDraggingPost] = useState<ScheduledPost | null>(null)
  const [dragOverDayIndex, setDragOverDayIndex] = useState<number | null>(null)
  const [postToDelete, setPostToDelete] = useState<ScheduledPost | null>(null)
  const [showDeleteConfirmation, setShowDeleteConfirmation] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)

  // The calendar as it is on screen, so a post's breadcrumb and Back return
  // to this view and day (`?from=`).
  const origin = useMemo<PostOrigin>(
    () => ({ page: 'calendar', view: viewMode, day: toDateInputValue(currentDate) }),
    [viewMode, currentDate]
  )

  // A post, draft included, opens its details page, as a Posts row does:
  // its preview, status and actions first; Edit is one click from there.
  const handlePostPreview = useCallback(
    (post: ScheduledPost) => router.push(withPostOrigin(`/workspace/${workspaceId}/posts/${post.id}`, origin)),
    [router, workspaceId, origin]
  )

  // Reset local state when workspace changes
  React.useEffect(() => {
    setDraggingPost(null)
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
      workspacePosts.some((post) => post.status === 'pending_approval'),
    [workspacePosts, currentWorkspace?.settings?.requireApproval]
  )

  const getPostStatus = useCallback(
    (post: ScheduledPost): PostStatus => statusById.get(post.id) ?? 'scheduled',
    [statusById]
  )

  // The legend's status filter: drafts off until the reader turns them on,
  // the choice kept per user in this browser. A view filter only; nothing is
  // fetched or written differently. Read through useSyncExternalStore, so the
  // server renders the defaults and the browser the stored choice without a
  // hydration mismatch.
  const filterKey = statusFilterKey(user?.uid)
  const storedFilter = useSyncExternalStore(
    subscribeStatusFilter,
    () => storedFilterRaw(filterKey),
    () => null
  )
  const hiddenStatuses = useMemo(
    () => readHiddenStatuses({ getItem: () => storedFilter }, filterKey),
    [storedFilter, filterKey]
  )
  const handleToggleStatus = useCallback(
    (status: FilterableStatus) => {
      writeHiddenStatuses(browserStorage(), filterKey, toggleStatus(hiddenStatuses, status))
      notifyStatusFilter()
    },
    [filterKey, hiddenStatuses]
  )

  /** The posts the grid draws: the workspace's, minus the statuses toggled off. */
  const shownPosts = useMemo(
    () => visiblePosts(workspacePosts, getPostStatus, hiddenStatuses),
    [workspacePosts, getPostStatus, hiddenStatuses]
  )

  /**
   * The state a collapsed post with several versions reports.
   *
   * The most urgent one any version is in, so one failure out of four is what
   * the entry shows. Reporting the majority instead would hide exactly the
   * version that needs someone.
   */
  const campaignStatus = useCallback(
    (posts: ScheduledPost[]): PostStatus => campaignStatusOf(posts.map(getPostStatus)),
    [getPostStatus]
  )

  // Which posts with versions the reader has opened. Held on the page rather
  // than the cell so one stays open across a month/week/list switch.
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

  /** A day's posts as the grid draws them, filtered by the legend. */
  const getPostsForDate = useCallback((date: Date) => postsOn(shownPosts, date), [shownPosts])
  /** Everything on a day, hidden statuses included: an empty-looking day with a hidden draft is not a gap. */
  const getAllPostsForDate = useCallback((date: Date) => postsOn(workspacePosts, date), [workspacePosts])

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

  const handleDragStart = (e: React.DragEvent<HTMLElement>, post: ScheduledPost) => {
    // Disable drag on mobile
    if (isMobile) {
      e.preventDefault()
      return
    }

    e.dataTransfer.setData('application/x-post-id', post.id)
    e.dataTransfer.effectAllowed = 'move'

    // A transparent drag image: the target day shows where the post lands.
    const ghost = document.createElement('div')
    ghost.style.position = 'absolute'
    ghost.style.top = '-9999px'
    ghost.style.left = '-9999px'
    ghost.style.width = '1px'
    ghost.style.height = '1px'
    ghost.style.opacity = '0'
    ghost.style.pointerEvents = 'none'
    document.body.appendChild(ghost)
    e.dataTransfer.setDragImage(ghost, -9999, -9999)
    requestAnimationFrame(() => {
      if (ghost.parentNode) {
        document.body.removeChild(ghost)
      }
    })

    setDraggingPost(post)
  }

  const handleDragEnd = () => {
    // Clear drag state if user cancels the drag
    setDragOverDayIndex(null)
    // Small delay to prevent click event from firing immediately after drag
    setTimeout(() => setDraggingPost(null), 100)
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

    setDragOverDayIndex(null)

    const postId = e.dataTransfer.getData('application/x-post-id')
    if (!postId) return

    const post = workspacePosts.find(p => p.id === postId)
    if (!post) return

    // A drop moves the post to another day and keeps its time. A draft's
    // move changes only its tentative date: the body carries no status, so it
    // stays a draft.
    const newDate = movedTo(post, targetDate)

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
        body: JSON.stringify(moveRequestBody(postId, newDate, user.uid))
      })
      if (!res.ok) {
        // error-reporting: log-only — the body of a non-OK response may not be
        // JSON; the empty object feeds the message fallback below
        const data = await res.json().catch(() => ({}))
        // The monthly post limit is an outcome, answered with the composer's billing link.
        if (isPostLimitRefusal(data)) {
          offerPostLimitUpgrade({
            message: (data as { error?: string }).error || t('toasts.failedToReschedule'),
            workspaceId: post.workspaceId,
            label: tDetails('postLimitUpgrade'),
          })
          return
        }
        // No TikTok audience chosen: the way to choose it, in the web app's words.
        if (tiktokAudienceRefusal(data, postId)) {
          offerTikTokAudience({
            message: tDetails('tiktokAudience'),
            workspaceId: post.workspaceId,
            postId,
            label: tDetails('tiktokAudienceAction'),
          })
          return
        }
        throw new Error((data as { error?: string })?.error || 'Failed to update')
      }
      // A workspace with approvals on holds the moved post for a yes again.
      // error-reporting: log-only — an unreadable success body only loses which toast to show
      const saved = await res.json().catch(() => null)
      if (post.status === 'draft') {
        toast.success(t('toasts.draftMoved'))
      } else if (heldForApproval(saved)) {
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

  const days = useMemo(() => getDaysInMonth(currentDate), [currentDate])
  const weekDays = useMemo(() => getDaysInWeek(currentDate), [currentDate, getDaysInWeek])
  const today = useMemo(() => {
    const d = new Date()
    d.setHours(0, 0, 0, 0)
    return d
  }, [])

  const goToToday = () => setCurrentDate(new Date())

  /** The one label the period control shows, whichever view is on. */
  const periodLabel = useMemo(() => {
    if (viewMode === 'week') {
      const start = getStartOfWeek(currentDate)
      const end = new Date(start)
      end.setDate(end.getDate() + 6)
      const from = start.toLocaleDateString(locale, { day: 'numeric', month: 'short' })
      const to = end.toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' })
      return `${from} – ${to}`
    }
    return `${monthNames[currentDate.getMonth()]} ${currentDate.getFullYear()}`
  }, [viewMode, currentDate, locale, monthNames])

  // The reader's zone by name ("Europe/Madrid"). Rendered under
  // `suppressHydrationWarning`: the server resolves its own zone and the
  // browser the reader's, and that difference is the point, not a bug.
  const timezone = useMemo(() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || ''
    } catch {
      // error-reporting: log-only — a runtime without a zone name drops the clause
      return ''
    }
  }, [])

  /** Every post inside the period the header names, hidden statuses included. */
  const periodPosts = useMemo(
    () =>
      viewMode === 'week'
        ? weekDays.flatMap((d) => getAllPostsForDate(d))
        : workspacePosts.filter(
            (p) =>
              p.scheduledFor.getMonth() === currentDate.getMonth() &&
              p.scheduledFor.getFullYear() === currentDate.getFullYear()
          ),
    [viewMode, weekDays, getAllPostsForDate, workspacePosts, currentDate]
  )

  /** The legend's per-status counts for the period, shown or not. */
  const statusCounts = useMemo(() => countByStatus(periodPosts, getPostStatus), [periodPosts, getPostStatus])

  /** The one-line summary counts what the grid shows. */
  const periodSummary = useMemo(() => {
    const inPeriod = visiblePosts(periodPosts, getPostStatus, hiddenStatuses)
    const accounts = new Set(inPeriod.map((p) => p.accountId || getPostPlatform(p) || p.id))
    return { posts: inPeriod.length, accounts: accounts.size }
  }, [periodPosts, getPostStatus, hiddenStatuses, getPostPlatform])

  /**
   * The days left in the real current week, today included, with nothing on
   * them. Counted from the posts this page already holds, so the banner and
   * the marked cells only ever say what the grid itself shows. Empty for a
   * workspace with no posts at all: the first-run banner speaks for that one.
   */
  const gapDays = useMemo(() => {
    if (workspacePosts.length === 0) return []
    return getDaysInWeek(today).filter((d) => d >= today && getAllPostsForDate(d).length === 0)
  }, [workspacePosts, getDaysInWeek, today, getAllPostsForDate])
  const gapKeys = useMemo(() => new Set(gapDays.map((d) => d.toDateString())), [gapDays])

  // "+ post" on an empty day: the composer opens on that day, time left to
  // the person (`composeDayFromSearch`), so a draft saved there shows on it.
  const openComposeOn = useCallback(
    (day: Date) =>
      router.push(withPostOrigin(`/workspace/${workspaceId}/compose?${COMPOSE_DAY_PARAM}=${toDateInputValue(day)}`, origin)),
    [router, workspaceId, origin]
  )

  /**
   * The agenda: the same month the period control is on, day by day.
   *
   * Scoped to the month rather than "everything upcoming" so that prev/next
   * still means something in this view.
   */
  const agenda = useMemo(() => {
    const month = currentDate.getMonth()
    const year = currentDate.getFullYear()
    const inMonth = shownPosts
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
  }, [shownPosts, currentDate])

  const isPastDate = useCallback((date: Date) => {
    const dateToCheck = new Date(date)
    dateToCheck.setHours(0, 0, 0, 0)
    return dateToCheck < today
  }, [today])

  const isDragging = draggingPost !== null && !isMobile
  const shortDay = (d: Date) => d.toLocaleDateString(locale, { weekday: 'short', day: 'numeric' })

  /** The drop target's hint, on a day the post can still move to. */
  const dropHintFor = (index: number, date: Date) =>
    isDragging && dragOverDayIndex === index && !isPastDate(date) && draggingPost ? (
      <DropHint day={shortDay(date)} time={clockTime(draggingPost.scheduledFor)} />
    ) : null

  /**
   * One day's posts, a post with versions folded into one expandable entry.
   * Shared by the month cells, which cap how many show, and the week board,
   * which shows every one, so the two views cannot drift apart.
   */
  const renderEntries = (entries: DayEntries, variant: 'month' | 'card') =>
    entries.map((entry) =>
      entry.posts.length > 1 ? (
        <React.Fragment key={entry.key}>
          <EntryCard
            variant={variant}
            post={entry.lead}
            status={campaignStatus(entry.posts)}
            platforms={entry.posts.map((p) => getPostPlatform(p))}
            count={entry.posts.length}
            expanded={expandedCampaigns.has(entry.key)}
            reconnect={needsReconnect(entry.posts)}
            onOpen={() => toggleCampaign(entry.key)}
          />
          {expandedCampaigns.has(entry.key) && (
            <div className="flex flex-col gap-1 pl-1.5 border-l border-rule ml-1">
              {entry.posts.map((post) => (
                <PostHoverPreviewWrapper key={post.id} post={post} status={getPostStatus(post)}>
                  <VersionLine
                    post={post}
                    status={getPostStatus(post)}
                    platform={getPostPlatform(post)}
                    draggable={!isMobile}
                    dimmed={isDragging && draggingPost?.id === post.id}
                    reconnect={reconnectIds.has(post.id)}
                    onOpen={() => handlePostPreview(post)}
                    onDragStart={(e) => handleDragStart(e, post)}
                    onDragEnd={handleDragEnd}
                  />
                </PostHoverPreviewWrapper>
              ))}
            </div>
          )}
        </React.Fragment>
      ) : (
        <PostHoverPreviewWrapper key={entry.key} post={entry.lead} status={getPostStatus(entry.lead)}>
          <EntryCard
            variant={variant}
            post={entry.lead}
            status={getPostStatus(entry.lead)}
            platforms={[getPostPlatform(entry.lead)]}
            draggable={!isMobile}
            dimmed={isDragging && draggingPost?.id === entry.lead.id}
            reconnect={reconnectIds.has(entry.lead.id)}
            onOpen={() => handlePostPreview(entry.lead)}
            onDragStart={(e) => handleDragStart(e, entry.lead)}
            onDragEnd={handleDragEnd}
          />
        </PostHoverPreviewWrapper>
      ),
    )

  /** The one legend: a switch per status, with the period's count beside it. */
  const statusLegend = (showEmpty: boolean, className?: string) => (
    <StatusLegend
      statuses={legendStatuses(hasPendingApproval)}
      hidden={hiddenStatuses}
      counts={statusCounts}
      onToggle={handleToggleStatus}
      showEmpty={showEmpty}
      className={className}
    />
  )

  const fillDayLabel = (date: Date) => t('gaps.fillDay', { day: formatAgendaDay(date, locale) })
  const pad = 'px-4 sm:px-6 md:px-7'

  const subtitle = [
    periodSummary.posts > 0
      ? t('summary', { count: periodSummary.posts, period: periodLabel, accounts: periodSummary.accounts })
      : t('summaryEmpty', { period: periodLabel }),
    timezone ? t('timezone.lede', { zone: timezone }) : null,
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <PageShell bleed>
      <div className="flex-1 min-h-0 overflow-auto">
        {/* Header: the title, what the period holds and in which zone, and
            the view switch. New post lives in the sidebar (and the phone's
            tab bar), so the page adds no second orange button. */}
        <header className={cn(pad, 'pt-6 md:pt-8 flex flex-wrap items-start justify-between gap-4')}>
          <div className="min-w-0 flex flex-col gap-1">
            <h1 className="font-ibm-plex font-light text-[24px] leading-[1.15] tracking-[-0.01em] text-ink">
              {t('title')}
            </h1>
            {/* Every time on this page is the reader's own, including the
                ones their AI scheduled from somewhere else. */}
            <p className="font-sans text-[13px] text-ink-soft" suppressHydrationWarning title={t('timezone.title')}>
              {subtitle}
            </p>
          </div>
          <ViewSwitch value={viewMode} onChange={setViewMode} className="hidden md:inline-flex" />
        </header>

        <div className={cn(pad, 'pt-4 md:pt-5 pb-8 flex flex-col gap-4')}>
          {/* Phone: the switch and the arrows share a row, the period under them. */}
          <div className="md:hidden flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <ViewSwitch value={viewMode} onChange={setViewMode} />
              <div className="flex items-center gap-2">
                <RefreshButton onClick={handleRefresh} refreshing={isRefreshing} iconOnly />
                <PeriodNav onPrevious={goToPrevious} onNext={goToNext} />
              </div>
            </div>
            <h2 className="font-ibm-plex font-light text-[20px] leading-[1.2] text-ink">{periodLabel}</h2>
            {statusLegend(false, '-mx-2')}
          </div>

          {/* A brand-new workspace says what this page will hold and what is
              still missing. Renders nothing once the workspace has a post. */}
          <FirstRunBanner surface="calendar" className="rounded-[6px] border" />

          {/* Desktop toolbar: ‹ Today ›, the period, the legend, Refresh. */}
          <div className="hidden md:flex flex-wrap items-center gap-x-4 gap-y-2">
            <PeriodNav onPrevious={goToPrevious} onToday={goToToday} onNext={goToNext} />
            <h2 className="font-ibm-plex font-light text-[20px] leading-[1.2] text-ink">{periodLabel}</h2>
            <div className="flex-1" />
            {statusLegend(viewMode !== 'list' && gapDays.length > 0)}
            <RefreshButton onClick={handleRefresh} refreshing={isRefreshing} />
          </div>

          {viewMode === 'month' ? (
            <>
              {/* Desktop month: two entries a cell, then "+N more". */}
              <div
                data-testid="workspace-calendar"
                className="hidden md:block bg-white border border-rule rounded-[6px] overflow-hidden"
              >
                <div className="grid grid-cols-7 bg-band border-b border-rule">
                  {daysOfWeek.map((day) => (
                    <div key={day} className={cn(HEAD, 'px-2.5 py-2 text-ink-muted border-r border-rule last:border-r-0 truncate')}>
                      {day}
                    </div>
                  ))}
                </div>
                <div className="grid grid-cols-7" style={{ gridAutoRows: 'minmax(124px, auto)' }}>
                  {days.map((day, index) => {
                    const posts = getPostsForDate(day.fullDate)
                    const isToday = day.fullDate.toDateString() === today.toDateString()
                    const isGap = gapKeys.has(day.fullDate.toDateString())
                    const isTarget = isDragging && dragOverDayIndex === index
                    // The blank of a day still ahead opens the composer on
                    // it, as "+ post" does; a past day stays inert.
                    const canCompose = !isPastDate(day.fullDate)
                    // A post sent to several accounts lands as N posts at one
                    // time; folded, it is one entry with its versions inside.
                    const entries = groupPostsByCampaign(posts)
                    const visible = entries.slice(0, MONTH_CELL_POSTS)
                    const hidden = entries.length - visible.length
                    return (
                      <div
                        key={index}
                        data-day-index={index}
                        className={cn(
                          'flex flex-col gap-1 min-w-0 p-1.5 border-rule transition-colors',
                          index % 7 !== 6 && 'border-r',
                          index < 35 && 'border-b',
                          !day.isCurrentMonth ? 'bg-band/60' : 'bg-white',
                          isTarget && 'bg-flame-tint/60 ring-1 ring-inset ring-flame',
                          canCompose && !isDragging && 'cursor-pointer',
                          canCompose && !isDragging && (day.isCurrentMonth ? 'hover:bg-band/40' : 'hover:bg-band'),
                        )}
                        onClick={
                          canCompose
                            ? (e) => {
                                if (isBlankDayClick(e.target, e.currentTarget)) openComposeOn(day.fullDate)
                              }
                            : undefined
                        }
                        onDragOver={handleDragOverDay}
                        onDragLeave={handleDragLeaveDay}
                        onDrop={(e) => handleDropOnDay(e, day.fullDate)}
                      >
                        <div className="flex items-center justify-between gap-1 px-1 pt-0.5">
                          {isToday ? (
                            <span className="flex items-center gap-1.5">
                              <TodayPill>{day.date}</TodayPill>
                              <span className="font-sans text-[12px] font-medium text-flame">{t('todayShort')}</span>
                            </span>
                          ) : (
                            <span
                              className={cn(
                                'font-sans text-[12px] tabular-nums',
                                day.isCurrentMonth ? 'text-ink' : 'text-ink-faint',
                              )}
                            >
                              {day.date === 1
                                ? day.fullDate.toLocaleDateString(locale, { day: 'numeric', month: 'short' })
                                : day.date}
                            </span>
                          )}
                          {posts.length > 0 && (
                            <span className="font-mono text-[10.5px] text-ink-muted tabular-nums">{posts.length}</span>
                          )}
                        </div>
                        {dropHintFor(index, day.fullDate)}
                        {isGap && <FillDayButton label={fillDayLabel(day.fullDate)} onClick={() => openComposeOn(day.fullDate)} />}
                        {renderEntries(visible, 'month')}
                        {hidden > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              // The week board is where a busy day is legible.
                              setCurrentDate(day.fullDate)
                              setViewMode('week')
                            }}
                            className="self-start px-1.5 font-mono text-[10.5px] text-ink-muted hover:text-ink hover:underline"
                          >
                            {t('moreCount', { count: hidden })}
                          </button>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>

              {/* Phone month: a cell is ~50px wide, so a dot per post. */}
              <div className="md:hidden flex flex-col gap-3">
                <div className="bg-white border border-rule rounded-[6px] overflow-hidden">
                  <div className="grid grid-cols-7 bg-band border-b border-rule">
                    {daysOfWeek.map((day) => (
                      <div key={day} className={cn(HEAD, 'py-1.5 text-center text-ink-muted')}>
                        {day.charAt(0)}
                      </div>
                    ))}
                  </div>
                  <div className="grid grid-cols-7">
                    {days.map((day, index) => {
                      const posts = getPostsForDate(day.fullDate)
                      const isToday = day.fullDate.toDateString() === today.toDateString()
                      return (
                        <div
                          key={index}
                          className={cn(
                            'min-h-[52px] flex flex-col gap-1.5 p-1.5 border-rule',
                            index % 7 !== 6 && 'border-r',
                            index < 35 && 'border-b',
                            day.isCurrentMonth ? 'bg-white' : 'bg-band/60',
                          )}
                        >
                          {isToday ? (
                            <span className="self-start"><TodayPill>{day.date}</TodayPill></span>
                          ) : (
                            <span className={cn('font-sans text-[12px] tabular-nums', day.isCurrentMonth ? 'text-ink' : 'text-ink-faint')}>
                              {day.date}
                            </span>
                          )}
                          <div className="flex flex-wrap gap-1">
                            {posts.slice(0, 6).map((post) => (
                              <StatusDot
                                key={post.id}
                                status={getPostStatus(post)}
                                label={post.content?.text?.slice(0, 60) || t('noCaption')}
                                onClick={() => handlePostPreview(post)}
                              />
                            ))}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
                <p className="font-sans text-[12px] text-ink-muted">{t('mobileMonthHint')}</p>
              </div>
            </>
          ) : viewMode === 'list' ? (
            <div data-testid="workspace-calendar" className="-mx-4 sm:mx-0 bg-white border-y sm:border border-rule sm:rounded-[6px] overflow-hidden">
              {agenda.length === 0 ? (
                <AppEmptyState
                  icon={CalendarDays}
                  title={t('empty.title')}
                  description={t('empty.description', { period: periodLabel })}
                />
              ) : (
                agenda.map(({ key, date, posts }) => {
                  const isToday = date.toDateString() === today.toDateString()
                  const label = date.toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short' })
                  return (
                    <section key={key}>
                      <header
                        className={cn(
                          HEAD,
                          'sticky top-0 z-10 flex items-center justify-between gap-3 px-4 py-2 bg-band border-b border-rule',
                        )}
                      >
                        <span className={isToday ? 'text-flame' : 'text-ink-muted'}>
                          {isToday ? `${t('todayShort')} · ${label}` : label}
                        </span>
                        <span className="normal-case tracking-normal text-ink-muted">
                          {t('postCount', { count: posts.length })}
                        </span>
                      </header>
                      <div className="border-b border-rule">
                        {groupPostsByCampaign(posts).map((entry) =>
                          entry.posts.length > 1 ? (
                            <React.Fragment key={entry.key}>
                              <ListRow
                                post={entry.lead}
                                status={campaignStatus(entry.posts)}
                                platforms={entry.posts.map((p) => getPostPlatform(p))}
                                count={entry.posts.length}
                                expanded={expandedCampaigns.has(entry.key)}
                                reconnect={needsReconnect(entry.posts)}
                                onOpen={() => toggleCampaign(entry.key)}
                              />
                              {expandedCampaigns.has(entry.key) &&
                                entry.posts.map((post) => (
                                  <ListRow
                                    key={post.id}
                                    nested
                                    post={post}
                                    status={getPostStatus(post)}
                                    platforms={[getPostPlatform(post)]}
                                    reconnect={reconnectIds.has(post.id)}
                                    onOpen={() => handlePostPreview(post)}
                                  />
                                ))}
                            </React.Fragment>
                          ) : (
                            <ListRow
                              key={entry.key}
                              post={entry.lead}
                              status={getPostStatus(entry.lead)}
                              platforms={[getPostPlatform(entry.lead)]}
                              reconnect={reconnectIds.has(entry.lead.id)}
                              onOpen={() => handlePostPreview(entry.lead)}
                            />
                          ),
                        )}
                      </div>
                    </section>
                  )
                })
              )}
            </div>
          ) : (
            /* The week as seven days of cards rather than a 24-hour grid:
               every day says what it holds, and an empty one says so. Under md
               the days stack, because seven columns do not fit a phone. */
            <div
              data-testid="workspace-calendar"
              className="bg-white border border-rule rounded-[6px] overflow-hidden grid grid-cols-1 md:grid-cols-7 md:min-h-[480px]"
            >
              {weekDays.map((d, i) => {
                const posts = getPostsForDate(d)
                const isToday = d.toDateString() === today.toDateString()
                const isPast = isPastDate(d)
                const isTarget = isDragging && dragOverDayIndex === i
                return (
                  <section
                    key={i}
                    data-day-index={i}
                    data-testid="calendar-week-day"
                    className={cn(
                      'flex flex-col min-w-0 border-b md:border-b-0 md:border-r md:last:border-r-0 border-rule transition-colors',
                      isTarget && 'bg-flame-tint/60 ring-1 ring-inset ring-flame',
                    )}
                    onDragOver={handleDragOverDay}
                    onDragLeave={handleDragLeaveDay}
                    onDrop={(e) => handleDropOnDay(e, d)}
                  >
                    <header
                      className={cn(
                        'flex items-center justify-between gap-2 px-2.5 py-2 border-b border-rule',
                        isTarget ? 'bg-transparent' : 'bg-band',
                      )}
                    >
                      <span className="flex items-center gap-1.5 min-w-0">
                        <span className={cn(HEAD, isToday || isTarget ? 'text-flame' : 'text-ink-muted')}>
                          {daysOfWeek[i]}
                        </span>
                        {isToday ? (
                          <TodayPill>{d.getDate()}</TodayPill>
                        ) : (
                          <span className={cn('font-mono text-[12px] font-medium tabular-nums', isPast ? 'text-ink-faint' : 'text-ink')}>
                            {d.getDate()}
                          </span>
                        )}
                      </span>
                      {posts.length > 0 && (
                        <span className="font-mono text-[10.5px] text-ink-muted whitespace-nowrap">
                          {t('postCount', { count: posts.length })}
                        </span>
                      )}
                    </header>
                    <div className={cn('flex-1 flex flex-col gap-1.5 p-1.5', isPast && 'opacity-70')}>
                      {dropHintFor(i, d)}
                      {posts.length === 0 ? (
                        gapKeys.has(d.toDateString()) ? (
                          <FillDayButton label={fillDayLabel(d)} onClick={() => openComposeOn(d)} tall />
                        ) : (
                          !isTarget && (
                            <span className="px-1 py-1.5 font-sans text-[12px] text-ink-faint">{t('weekEmpty')}</span>
                          )
                        )
                      ) : (
                        renderEntries(groupPostsByCampaign(posts), 'card')
                      )}
                    </div>
                  </section>
                )
              })}
            </div>
          )}
        </div>
      </div>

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
