'use client'

import React, { useState, useMemo, useEffect } from 'react'
import Image from 'next/image'
import { reportClientFailure } from '@/lib/client-failure';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'
import { ScheduledPost, SocialAccount, PlatformError } from '@/types/database'
import { ChevronRight, Copy, ExternalLink, FileText, ImageOff, Pencil, Play, Repeat2, Trash2, X } from 'lucide-react'
import {
  getPostPlatformAccounts,
  getPublishedLink,
  getPostOverallStatus,
  isPdfUrl,
  isVideoUrl,
} from '@/components/posts/shared/table-utils'
import { seekToPosterFrame } from '@/lib/media/media-display'
import { getImageUrl } from '@/lib/image-utils'
import { refreshCadence, usesCheckpoints } from '@/lib/metrics/refresh-cadence'
import { getPlatformLogo, getPlatformDisplayName, platformLogoNeedsInvert } from '@/lib/platform-utils'
import { MediaPreviewDialog } from './media-preview-dialog'
import { DeletePostConfirmationDialog } from '@/components/posts/dialogs/delete-post-confirmation-dialog'
import { canDeletePost, canEditOrDeletePost } from '@/lib/utils'
import { useRouter } from 'next/navigation'
import { useParams } from 'next/navigation'
import { toast } from 'sonner'
import { useAuth } from '@/components/auth/auth-context'
import { useTranslations, useLocale } from 'next-intl'
import { translatePlatformError } from '@/lib/error-translations'
import { firstCommentFor } from '@/lib/platforms/common/first-comment'
import { draftProposal } from '@/lib/posts/draft-proposal'
import { failureKind, usefulAdvice } from '@/lib/posts/failure-kind'
import { buildMetricCells } from '@/lib/metrics/build-cells'
import { hasUnmeasuredField } from '@/lib/metrics/unmeasured'
import { capabilityVariantFor } from '@/lib/metrics/capabilities'
import type { ReachDay } from '@/lib/metrics/post-reach-series'
import { PLATFORM_TEXT_LIMITS, type Platform } from '@/lib/platforms/common/text-validations'
import { accountLabel, accountSubtitle } from '@/lib/platforms/display-handle'
import { weightedLength } from '@/lib/platforms/common/weighted-count'
import { FailureBanner, primaryButtonClass, secondaryButtonClass } from './post-details/failure-banner'
import { PerformanceBand } from './post-details/performance-band'
import { ReachChart } from './post-details/reach-chart'
import { Timeline, type TimelineEvent } from './post-details/timeline'
import { SupportNote } from './post-details/support-note'
import { CommentsPanel } from './post-details/comments-panel'
import { LiveEditPanel } from './post-details/live-edit'
import { YouTubeLiveEditPanel } from './post-details/youtube-live-edit'
import { canEditLive } from '@/lib/posts/live-edit-platforms'
import { RecurrencePanel } from '@/components/posts/recurrence/recurrence-panel'
import { recurrenceAllowedOn } from '@/lib/posts/recurrence/rule'
import { FIELD_LABEL, META_TEXT } from '@/components/ui/text-styles'
import { useWorkspaceAccess } from '@/hooks/use-workspace-access'
import { useWorkspaceMemberNames } from '@/hooks/use-workspace-member-names'
import { approvalDate, approvalOf } from '@/components/posts/shared/approval'
import {
  ApprovalButtons,
  ApprovalPanel,
  useApproveAction,
  type ApprovalPanelMode,
} from '@/components/posts/shared/approval-panel'


interface PostPreviewModalProps {
  post: ScheduledPost | null
  socialAccounts?: SocialAccount[]
  open: boolean
  onOpenChange: (open: boolean) => void
  onUpdate?: () => void | Promise<void>
  /**
   * Show the modal for THIS platform rather than the post's bound account.
   *
   * Set by surfaces that list one row per platform — the analytics table — so a
   * post carrying metrics for a platform it is no longer bound to opens as the
   * row the reader clicked. Omit it everywhere else and the bound account wins,
   * which is what every other caller wants.
   */
  platform?: string
}

/**
 * Coerce whatever shape a timestamp arrives in, or give up honestly.
 *
 * Returns NULL when it cannot read the value. It used to return `new Date()` on
 * both the missing and the unrecognised branch, which meant the Performance
 * card's "Synced" line and the "Metrics synced" timeline row rendered the moment
 * the modal was opened — every post looked freshly synced, always, and the
 * clock moved every time you reopened it.
 *
 * The unrecognised shape was real and specific: a Firestore Admin timestamp that
 * has been through JSON serialisation arrives as `{_seconds, _nanoseconds}`. The
 * underscore is the whole bug — `'seconds' in timestamp` is false, so it fell to
 * the default. `database-service.ts` and two API routes already handle `_seconds`;
 * this helper was the copy that did not.
 *
 * Never reintroduce a `new Date()` fallback here. A missing timestamp must render
 * as absent, not as now: "we have no reading" and "we read it this second" are
 * opposite facts, and defaulting to now asserts the more reassuring one.
 */
const toDate = (
  timestamp:
    | Date
    | string
    | { toDate: () => Date; seconds?: number }
    | { seconds: number }
    | { _seconds: number }
    | null
    | undefined
): Date | null => {
  if (!timestamp) return null
  if (timestamp instanceof Date) return Number.isNaN(timestamp.getTime()) ? null : timestamp
  if (typeof timestamp === 'string') {
    const parsed = new Date(timestamp)
    return Number.isNaN(parsed.getTime()) ? null : parsed
  }
  if (typeof timestamp === 'object' && 'toDate' in timestamp && typeof timestamp.toDate === 'function') {
    return timestamp.toDate()
  }
  if (typeof timestamp === 'object' && 'seconds' in timestamp && typeof timestamp.seconds === 'number') {
    return new Date(timestamp.seconds * 1000)
  }
  // The JSON-serialised Admin SDK shape. See the note above.
  if (typeof timestamp === 'object' && '_seconds' in timestamp && typeof timestamp._seconds === 'number') {
    return new Date(timestamp._seconds * 1000)
  }
  return null
}

/** A section label — the same one the compose panels and settings use. */
function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <span className={FIELD_LABEL}>
      {children}
    </span>
  )
}

/** The figure opposite a section label: a count, a sync time. */
function SectionMeta({ children }: { children: React.ReactNode }) {
  return (
    <span className={META_TEXT}>
      {children}
    </span>
  )
}


interface PerformanceData {
  series: ReachDay[]
  usual: number | null
  peers: number
}

export function PostPreviewModal({
  post,
  socialAccounts = [],
  open,
  onOpenChange,
  onUpdate,
  platform: platformOverride,
}: PostPreviewModalProps) {
  const router = useRouter()
  const params = useParams()
  const workspaceId = params.workspaceId as string
  const locale = useLocale()
  const { user } = useAuth()
  const t = useTranslations('posts.errors')
  const tDetails = useTranslations('posts.details')
  const tDelete = useTranslations('posts.delete')
  const isPending = post?.status === 'pending_approval'
  // Only asked for a held post: everywhere else the modal has nothing to decide.
  const { access } = useWorkspaceAccess(open && isPending)
  const memberNames = useWorkspaceMemberNames()
  const [approvalPanel, setApprovalPanel] = useState<ApprovalPanelMode | null>(null)
  const afterDecision = async () => {
    setApprovalPanel(null)
    onOpenChange(false)
    if (onUpdate) await onUpdate()
  }
  const { approve, busy: approving } = useApproveAction(afterDecision, () => setApprovalPanel('time'))
  const [avatarFailed, setAvatarFailed] = useState(false)
  const [previewMedia, setPreviewMedia] = useState<{ urls: string[]; initialIndex: number } | null>(null)
  const [showDeleteConfirmation, setShowDeleteConfirmation] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  const [isRetrying, setIsRetrying] = useState(false)
  const [showTechnical, setShowTechnical] = useState(false)
  // Media that failed to load, by URL, so the tile can say so instead of
  // collapsing to an empty box.
  const [failedMedia, setFailedMedia] = useState<Set<string>>(() => new Set())
  const markMediaFailed = (url: string) => setFailedMedia((prev) => (prev.has(url) ? prev : new Set(prev).add(url)))
  // Keyed by post so a reopened modal never shows the previous post's series
  // while the new one loads.
  const [loadedPerformance, setLoadedPerformance] = useState<{ postId: string; data: PerformanceData } | null>(null)
  const performance = loadedPerformance && loadedPerformance.postId === post?.id ? loadedPerformance.data : null

  const canEdit = post ? canEditOrDeletePost(post) : false
  const canDelete = post ? canDeletePost(post) : false

  const platformAccounts = useMemo(() => {
    if (!post) return []
    return getPostPlatformAccounts(post, socialAccounts)
  }, [post, socialAccounts])

  const computedStatus = useMemo(() => {
    if (!post) return 'unknown'
    const overall = getPostOverallStatus(post)
    return overall === 'success' ? 'published' : overall
  }, [post])

  // The day-by-day series and the account's usual reach. Only for the post's
  // bound platform: the route reads that platform's snapshots, and an archived
  // platform's row has no account to compare against.
  const isPublished = computedStatus === 'published'
  const showsBoundPlatform = !platformOverride || platformOverride === post?.platform
  useEffect(() => {
    if (!open || !post?.id || !isPublished || !showsBoundPlatform || !user) return
    let cancelled = false
    ;(async () => {
      try {
        const token = await user.getIdToken()
        const res = await fetch(`/api/posts/${post.id}/performance`, { headers: { Authorization: `Bearer ${token}` } })
        if (!res.ok) return
        const data = (await res.json()) as PerformanceData
        if (!cancelled) setLoadedPerformance({ postId: post.id, data })
      } catch (error) {
        // The band and chart render without it; only the comparison and the
        // day-by-day bars are missing.
        reportClientFailure(error, 'post_preview_modal.performance')
      }
    })()
    return () => {
      cancelled = true
    }
  }, [open, post?.id, isPublished, showsBoundPlatform, user])

  const handleEdit = () => {
    if (!post || !canEdit) return
    onOpenChange(false)
    router.push(`/workspace/${workspaceId}/compose?postId=${post.id}`)
  }

  /**
   * Both "Duplicate" and "Post again" land here. The compose page already has
   * a reuse flow (`?reuse=true`): it loads the content and drops the post id,
   * so what gets saved is a new draft rather than an edit of this one.
   */
  const handleReuse = () => {
    if (!post) return
    onOpenChange(false)
    router.push(`/workspace/${workspaceId}/compose?postId=${post.id}&reuse=true`)
  }

  const handleReconnect = () => {
    onOpenChange(false)
    router.push(`/workspace/${workspaceId}/connections`)
  }

  const handleRetry = async () => {
    if (!post || !user) return
    setIsRetrying(true)
    try {
      const token = await user.getIdToken()
      const response = await fetch('/api/posts/retry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ postId: post.id }),
      })
      // error-reporting: log-only — a non-JSON body only loses the message
      const data = (await response.json().catch(() => ({}))) as { error?: string; message?: string }
      if (response.ok) {
        toast.success(tDetails('retryQueued'))
        onOpenChange(false)
        if (onUpdate) await onUpdate()
      } else if (response.status === 429) {
        toast.error(tDetails('retryQuota'))
      } else {
        toast.error(data.message || data.error || tDetails('retryFailed'))
      }
    } catch (error) {
      reportClientFailure(error, 'post_preview_modal.retry')
      toast.error(tDetails('retryFailed'))
    } finally {
      setIsRetrying(false)
    }
  }

  const handleDelete = async (confirm?: { deleteFromPlatforms: string[] }) => {
    if (!post || !user?.uid) return
    setIsDeleting(true)
    try {
      const token = await user.getIdToken()
      const response = await fetch('/api/posts/delete', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
        body: JSON.stringify({
          postId: post.id,
          userId: user.uid,
          deleteFromPlatforms: confirm?.deleteFromPlatforms?.length ? confirm.deleteFromPlatforms : undefined,
        }),
      })
      if (response.ok) {
        toast.success(tDelete('success'))
        onOpenChange(false)
        if (onUpdate) await onUpdate()
      } else {
        // error-reporting: log-only — the body of a non-OK response may not be
        // JSON; the empty object feeds the message fallback below
        const data = await response.json().catch(() => ({}))
        toast.error((data as { error?: string })?.error || tDelete('error'))
      }
    } catch (error) {
      reportClientFailure(error, 'post_preview_modal.delete')
      toast.error(tDelete('error'))
    } finally {
      setIsDeleting(false)
      setShowDeleteConfirmation(false)
    }
  }

  const contentText = post?.content.text || ''

  if (!post) return null

  /**
   * Which platform this modal is about.
   *
   * Normally the post's one bound account. But a caller can open the modal FOR
   * A SPECIFIC PLATFORM, and the analytics table has to: posts published before
   * the single-account migration still carry `platformMetrics` for platforms
   * they are no longer bound to, so the table legitimately shows one row per
   * set of metrics. Clicking the LinkedIn row of a post now bound to X used to
   * open an X post — different handle, different link, different numbers, no
   * explanation.
   */
  const platform = platformOverride || platformAccounts[0]?.platform || post.platform || ''
  /**
   * Only the bound platform has a connected account. For an archived one there
   * is no handle and no published URL, and the header already degrades to the
   * platform name when `account` is null.
   */
  const isBoundPlatform = !platformOverride || platformOverride === (platformAccounts[0]?.platform || post.platform)
  const account = isBoundPlatform ? platformAccounts[0]?.account || null : null
  const platformName = platform ? getPlatformDisplayName(platform) : ''
  const platformLogo = platform ? getPlatformLogo(platform) : null
  const publishedLink = platform ? getPublishedLink(post, platform, account) : null
  // The header names the account as "@handle", or by name when it has none (a
  // Business Profile location); the line under its name is the subtitle.
  const handle = account ? accountLabel(account) : null
  const subtitle = account ? accountSubtitle(account) : null

  const boundStatus = platform
    ? post.platformStatus?.[platform as keyof typeof post.platformStatus]
    : undefined
  const rawError =
    typeof boundStatus === 'object' && boundStatus !== null && 'status' in boundStatus && boundStatus.status === 'failed'
      ? (boundStatus as PlatformError)
      : null
  const errorDetails = rawError ? translatePlatformError(rawError, t) : null
  const kind = rawError ? failureKind(platform, rawError) : null

  // The first comment Antwork posts once the post is live, and how that went.
  // A skip or failure carries its own message (English, like platform errors).
  const firstComment = isBoundPlatform ? firstCommentFor(post.platformMetadata, post.accountId) : undefined
  const firstCommentState = post.firstCommentStatus
  const firstCommentNote = !firstComment
    ? null
    : firstCommentState?.status === 'posted'
      ? tDetails('firstCommentPosted')
      : firstCommentState?.message
        ? firstCommentState.message
        : post.status === 'published' ? null : tDetails('firstCommentPending')

  const handleMediaClick = (e: React.MouseEvent, mediaUrls: string[], clickedIndex: number) => {
    e.stopPropagation()
    if (mediaUrls && mediaUrls.length > 0) {
      setPreviewMedia({ urls: mediaUrls, initialIndex: Math.min(clickedIndex, mediaUrls.length - 1) })
    }
  }

  const dateLocale = locale === 'es' ? 'es-ES' : 'en-US'
  // Both return null rather than a placeholder date when the value is unreadable.
  // Every call site already guards on the underlying field, so a null here means
  // the field was present but malformed — render nothing rather than a number
  // that looks like a real reading.
  const stamp = (value: Parameters<typeof toDate>[0]) => {
    const d = toDate(value)
    if (!d) return null
    const date = d.toLocaleDateString(dateLocale, { day: 'numeric', month: 'short', year: 'numeric' })
    const time = d.toLocaleTimeString(dateLocale, { hour: '2-digit', minute: '2-digit' })
    return `${date} · ${time}`
  }
  const longStamp = (value: Parameters<typeof toDate>[0]) => {
    const d = toDate(value)
    if (!d) return null
    const date = d.toLocaleDateString(dateLocale, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
    const time = d.toLocaleTimeString(dateLocale, { hour: '2-digit', minute: '2-digit', timeZoneName: 'short' })
    return `${date} · ${time}`
  }

  // Rendered only when the stored value actually parses. `metricsUpdatedAt`
  // being present is not enough — it arrives JSON-serialised from the API as
  // `{_seconds}`, and reading it wrongly is what used to print the current time.
  const syncedStamp = stamp(post.metricsUpdatedAt)

  // What the reader can expect next, from the cron's own age ladder.
  const cadence = refreshCadence(toDate(post.publishedAt), new Date(), {
    unmeasured: hasUnmeasuredField(post),
    checkpoints: usesCheckpoints(platform),
  })

  // The dialog's accessible name is the post's first line, the hook the user wrote.
  const title = contentText.split('\n').map(l => l.trim()).find(Boolean) || tDetails('untitled')

  const statusKey = (
    {
      failed: 'statusNotPublished',
      published: 'statusPublished',
      scheduled: 'statusScheduled',
      draft: 'statusDraft',
      pending_approval: 'statusPendingApproval',
      unknown: 'statusUnknown',
    } as const
  )[computedStatus]
  const statusChipStyle =
    computedStatus === 'published' ? 'bg-[#E6F2E9] border-ok text-ok'
    : computedStatus === 'failed' ? 'bg-[#FBEDEA] border-[#F0CFC9] text-danger'
    : computedStatus === 'scheduled' ? 'bg-[#EAF1FD] border-info/40 text-info'
    : computedStatus === 'pending_approval' ? 'bg-flame-tint border-flame/40 text-flame'
    : 'bg-paper border-[#D8D3C9] text-ink-muted'
  const statusDotStyle =
    computedStatus === 'published' ? 'bg-ok'
    : computedStatus === 'failed' ? 'bg-danger'
    : computedStatus === 'scheduled' ? 'bg-info'
    : computedStatus === 'pending_approval' ? 'bg-flame'
    : 'bg-[#8C857D]'

  // The approval, read once for the header line and the timeline.
  const approval = approvalOf(post)
  const askedNow = approval?.intent?.kind === 'now'
  const canDecide = computedStatus === 'pending_approval' && !!access?.canDecide

  // Resolve the date first, then build the sentence — `longStamp` can return
  // null, and a "Published <invented date>" line is worse than no line.
  const whenKey =
    computedStatus === 'published' ? 'whenPublished'
    : computedStatus === 'failed' ? 'whenFailed'
    : computedStatus === 'draft' ? 'whenDraft'
    : computedStatus === 'pending_approval' ? 'whenPendingApproval'
    : 'whenScheduled'
  const whenDatetime = longStamp(
    computedStatus === 'published' ? post.publishedAt || post.scheduledFor
    : computedStatus === 'draft' ? post.createdAt
    : post.scheduledFor
  )
  const whenLine =
    computedStatus === 'pending_approval' && askedNow ? tDetails('whenPendingApprovalNow')
    : computedStatus === 'unknown' ? null
    : whenDatetime ? tDetails(whenKey, { datetime: whenDatetime })
    : null
  // A draft's date is a proposal at most — never "Scheduled". See draftProposal.
  const proposal = draftProposal({ status: computedStatus, scheduledFor: post.scheduledFor, createdAt: post.createdAt })

  // Metrics live under the platform being shown. The `Object.values(...)[0]`
  // fallback applies ONLY when no platform was asked for — with an explicit
  // one, showing another platform's numbers under its name is the bug this
  // modal had.
  const metricsEntry = platformOverride
    ? post.platformMetrics?.[platformOverride as keyof typeof post.platformMetrics]
    : (platform ? post.platformMetrics?.[platform as keyof typeof post.platformMetrics] : undefined) ||
      Object.values(post.platformMetrics || {})[0]
  // Cells, not raw counters: a field the platform cannot report is dropped, a
  // carried-forward read is marked stale, and nothing unmeasured reads as 0.
  const cells = buildMetricCells(
    platform,
    metricsEntry,
    capabilityVariantFor(platform, account ?? undefined, {
      impressions: metricsEntry?.metrics?.impressions,
      reach: metricsEntry?.metrics?.reach,
      watchTimeSeconds: metricsEntry?.metrics?.watchTimeSeconds,
      comments: metricsEntry?.metrics?.comments,
      basis: metricsEntry?.basis,
      degradedFields: metricsEntry?.degradedFields,
    })
  )
  const basisLabel = tDetails(`basis.${cells.impressions.basis ?? 'impressions'}`)
  const hasSeries = !!performance?.series.some((d) => d.value !== null)

  const limit = PLATFORM_TEXT_LIMITS[platform as Platform]
  const charCount = platform ? weightedLength(platform, contentText) : contentText.length

  const mediaUrls = post.content.mediaUrls || []

  // Who answered an approval: "you", a teammate's first name, or the client link.
  const decider = (() => {
    const by = approval?.decidedBy
    if (!by) return null
    if (by === user?.uid) return tDetails('approvalYou')
    if (by.startsWith('client:')) return null
    return memberNames?.[by] ?? null
  })()
  const approvalEvents: TimelineEvent[] = !approval
    ? []
    : [
        {
          key: 'sentForApproval',
          label: tDetails('timelineSentForApproval'),
          meta: stamp(approvalDate(approval.requestedAt)),
          tone: approval.state === 'pending' ? ('active' as const) : ('done' as const),
        },
        ...(approval.state === 'approved'
          ? [{
              key: 'approved',
              label:
                approval.decidedVia === 'client_link'
                  ? decider ? tDetails('timelineApprovedViaLink', { name: decider }) : tDetails('timelineApprovedClient')
                  : decider ? tDetails('timelineApproved', { name: decider }) : tDetails('timelineApprovedSomeone'),
              meta: stamp(approvalDate(approval.decidedAt)),
            }]
          : []),
        ...(approval.state === 'changes_requested'
          ? [{
              key: 'changesRequested',
              label: approval.note
                ? tDetails('timelineChangesRequested', { note: approval.note })
                : tDetails('timelineChangesRequestedNoNote'),
              meta: stamp(approvalDate(approval.decidedAt)),
              tone: computedStatus === 'draft' ? ('active' as const) : ('done' as const),
            }]
          : []),
      ]

  const timelineEvents: TimelineEvent[] = [
    { key: 'created', label: post.createdVia === 'mcp' ? tDetails('postedVia') : tDetails('timelineCreated'), meta: stamp(post.createdAt) },
    ...approvalEvents,
    ...(computedStatus === 'pending_approval' || computedStatus === 'unknown'
      ? []
      : computedStatus === 'draft'
      ? proposal !== 'none'
        ? [{ key: 'proposed', label: tDetails('timelineProposed'), meta: stamp(post.scheduledFor) }]
        : []
      : [{ key: 'scheduled', label: tDetails('timelineScheduled'), meta: stamp(post.scheduledFor), tone: computedStatus === 'scheduled' ? 'active' as const : 'done' as const }]),
    ...(computedStatus === 'published'
      ? [{ key: 'published', label: tDetails('timelinePublished'), meta: stamp(post.publishedAt || post.scheduledFor), tone: 'active' as const }]
      : []),
    ...(computedStatus === 'failed'
      ? [{
          key: 'failed',
          label: tDetails('timelineFailed', { platform: platformName }),
          meta: rawError?.statusCode ? tDetails('timelineFailedMetaCode', { code: rawError.statusCode }) : tDetails('timelineFailedMeta'),
          tone: 'failed' as const,
        }]
      : []),
    ...(computedStatus === 'published' && syncedStamp ? [{ key: 'synced', label: tDetails('timelineSynced'), meta: syncedStamp }] : []),
  ]


  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className={cn(
          // A column: the top bar and the footer stay put and only the body
          // scrolls, so Retry / Post again / Delete are always one tap away.
          'flex flex-col overflow-hidden p-0 gap-0 bg-paper',
          // Phone: the whole screen, no frame. `dvh` so the footer clears the
          // mobile browser's toolbar instead of sitting under it.
          'max-sm:inset-0 max-sm:translate-x-0 max-sm:translate-y-0 max-sm:w-full max-sm:max-w-none max-sm:h-[100dvh] max-sm:rounded-none max-sm:border-0',
          // From `sm`: the framed card, as designed.
          'sm:w-[940px] sm:max-w-[min(940px,calc(100vw-2rem))] sm:max-h-[90vh] sm:border-[1.5px] sm:border-ink sm:rounded-[6px] sm:shadow-[0_6px_0_0_theme(colors.lift)]',
          // DialogContent always appends its own close button. The design puts
          // one in the top bar instead, so the built-in is hidden.
          '[&>button]:hidden'
        )}
      >
        <DialogTitle className="sr-only">{title}</DialogTitle>
        <DialogDescription className="sr-only">{tDetails('title')}</DialogDescription>

        {/* Top bar — who, what state, when */}
        <div className="shrink-0 flex items-center gap-3 sm:gap-3.5 pl-4 pr-3 sm:pl-6 sm:pr-5 py-3 sm:py-4">
          <span className="w-[38px] h-[38px] shrink-0 flex items-center justify-center overflow-hidden bg-paper border border-[#D8D3C9] rounded-full">
            {account?.profileImageUrl && !avatarFailed ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={account.profileImageUrl}
                alt=""
                className="w-full h-full object-cover"
                referrerPolicy="no-referrer"
                onError={() => setAvatarFailed(true)}
              />
            ) : platformLogo ? (
              <Image
                src={platformLogo}
                alt=""
                width={15}
                height={15}
                className={cn('w-[15px] h-[15px] object-contain', platformLogoNeedsInvert(platform) && 'brightness-0')}
              />
            ) : (
              <span className="font-mono text-[11px] font-semibold text-ink-muted">
                {(account?.accountName || platform || '?').charAt(0).toUpperCase()}
              </span>
            )}
          </span>
          <div className="flex-1 min-w-0 flex flex-col gap-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-ibm-plex text-[15px] font-semibold text-ink truncate">
                {handle || platformName || tDetails('noPlatforms')}
              </span>
              <span className={cn('shrink-0 flex items-center gap-[5px] px-[7px] py-[3px] border rounded-[3px]', statusChipStyle)}>
                <span className={cn('w-1.5 h-1.5 rounded-full', statusDotStyle)} />
                <span className="font-sans text-[11.5px] font-semibold">{tDetails(statusKey)}</span>
              </span>
            </div>
            {whenLine && <span className="font-mono text-[11px] text-ink-muted truncate">{whenLine}</span>}
          </div>
          {publishedLink && (
            <a
              href={publishedLink.url}
              title={publishedLink.kind === 'profile' ? tDetails('profileLinkHint', { platform: platformName }) : undefined}
              target="_blank"
              rel="noopener noreferrer"
              className="shrink-0 hidden sm:flex items-center gap-1.5 px-3 py-[7px] bg-paper border-[1.5px] border-ink rounded-[4px] font-sans text-[12.5px] font-semibold text-ink hover:bg-band transition-colors"
            >
              {publishedLink.kind === 'profile'
                ? tDetails('viewProfileOn', { platform: platformName })
                : tDetails('viewOn', { platform: platformName })}
              <ExternalLink className="w-[13px] h-[13px]" />
            </a>
          )}
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            aria-label={tDetails('close')}
            className="w-8 h-8 shrink-0 flex items-center justify-center bg-paper border border-[#D8D3C9] rounded-[4px] text-[#8C857D] hover:border-ink hover:text-ink transition-colors"
          >
            <X className="w-[15px] h-[15px]" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto">
          {/* The one thing to know about this post, full width */}
          {kind && (
            <div className="border-t-[1.5px] border-[#F0CFC9]">
              <FailureBanner
                kind={kind}
                platformName={platformName}
                advice={rawError ? usefulAdvice(rawError) : null}
                canEdit={canEdit && isBoundPlatform}
                retrying={isRetrying}
                onRetry={handleRetry}
                onEdit={handleEdit}
                onReconnect={handleReconnect}
              />
            </div>
          )}
          {isPublished && (
            <div className="border-t-[1.5px] border-ink">
              <PerformanceBand
                cells={cells}
                platformName={platformName}
                usual={performance?.usual ?? null}
                peers={performance?.peers ?? 0}
              />
            </div>
          )}
          {!kind && !isPublished && <div className="border-t-[1.5px] border-ink" />}

          {/* Body */}
          <div className="flex flex-col lg:flex-row gap-7 px-4 sm:px-6 pt-5 sm:pt-6 pb-[26px]">
            {/* Left: the post as it reads on the platform */}
            <div className="flex-1 min-w-0 flex flex-col gap-2.5">
              <div className="flex items-center justify-between gap-3">
                <SectionLabel>{tDetails('postLabel')}</SectionLabel>
                <SectionMeta>
                  {limit ? tDetails('charactersOf', { count: charCount, limit }) : tDetails('charactersCount', { count: charCount })}
                </SectionMeta>
              </div>
              <div className="flex flex-col gap-3 p-[18px] bg-paper border border-[#D8D3C9] rounded-[6px]">
                <div className="flex items-center gap-2.5">
                  <span className="w-9 h-9 shrink-0 flex items-center justify-center overflow-hidden bg-ink rounded-full">
                    {account?.profileImageUrl && !avatarFailed ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={account.profileImageUrl} alt="" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                    ) : (
                      <span className="font-ibm-plex text-[13px] font-semibold text-white">
                        {(account?.accountName || platformName || '?').charAt(0).toUpperCase()}
                      </span>
                    )}
                  </span>
                  <span className="flex-1 min-w-0 flex flex-col">
                    <span className="font-sans text-[13.5px] font-semibold text-ink truncate">{account?.accountName || platformName}</span>
                    {subtitle && <span className="font-sans text-[12.5px] text-ink-muted truncate">{subtitle}</span>}
                  </span>
                  {platformLogo && (
                    <Image
                      src={platformLogo}
                      alt={platformName}
                      width={16}
                      height={16}
                      className={cn('w-4 h-4 object-contain opacity-60', platformLogoNeedsInvert(platform) && 'brightness-0')}
                    />
                  )}
                </div>

                <p className="font-sans text-[14px] leading-[1.5] text-ink whitespace-pre-wrap break-words">{contentText}</p>
                {isPublished && isBoundPlatform && canEditLive(platform) && (
                  <LiveEditPanel
                    postId={post.id}
                    platform={platform}
                    platformName={platformName}
                    text={contentText}
                    user={user}
                    onSaved={async () => {
                      if (onUpdate) await onUpdate()
                    }}
                  />
                )}
                {isPublished && isBoundPlatform && platform === 'youtube' && (
                  <YouTubeLiveEditPanel
                    postId={post.id}
                    description={contentText}
                    user={user}
                    onSaved={async () => {
                      if (onUpdate) await onUpdate()
                    }}
                  />
                )}
                {firstComment && (
                  <div className="flex flex-col gap-2 px-[18px] py-3.5 bg-band border border-rule rounded-[6px]">
                    <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.09em] text-ink-muted">
                      {tDetails('firstComment')}
                    </span>
                    <p className="font-sans text-[13px] leading-[1.5] text-ink whitespace-pre-wrap break-words">{firstComment}</p>
                    {firstCommentNote && (
                      <p className={cn('font-sans text-[11.5px] leading-4', firstCommentState?.status === 'failed' ? 'text-danger' : 'text-ink-muted')}>
                        {firstCommentNote}
                      </p>
                    )}
                  </div>
                )}
                {isBoundPlatform && post.status !== 'failed' && recurrenceAllowedOn(platform) && (
                  <RecurrencePanel postId={post.id} postStatus={String(post.status ?? '')} platform={platform} user={user} />
                )}

                {((post.content.hashtags && post.content.hashtags.length > 0) ||
                  (post.content.mentions && post.content.mentions.length > 0)) && (
                  <div className="flex flex-wrap gap-1.5">
                    {post.content.hashtags?.map((tag, idx) => (
                      <span key={`tag-${idx}`} className="px-2 py-0.5 bg-band border border-rule rounded-[3px] font-mono text-[10.5px] text-ink-soft">
                        #{tag}
                      </span>
                    ))}
                    {post.content.mentions?.map((mention, idx) => (
                      <span key={`mention-${idx}`} className="px-2 py-0.5 bg-flame-tint border border-[#F7D6C1] rounded-[3px] font-mono text-[10.5px] text-flame">
                        @{mention}
                      </span>
                    ))}
                  </div>
                )}

                {mediaUrls.length > 0 && (
                  <div className={cn('grid gap-1.5 overflow-hidden rounded-[6px]', mediaUrls.length === 1 ? 'grid-cols-1' : 'grid-cols-2')}>
                    {mediaUrls.map((url, idx) => {
                      // The shared helpers unwrap a Firebase object path, the
                      // image proxy and a query string before reading the
                      // extension. This used to test the raw URL with `$`, so a
                      // Firebase video (`….mp4?alt=media&token=…`) failed the
                      // video test, fell into "any firebasestorage URL is an
                      // image", and was hidden by the <img> error handler.
                      const isVideo = isVideoUrl(url)
                      const isPdf = !isVideo && isPdfUrl(url)
                      const failed = failedMedia.has(url)
                      const imageUrl = getImageUrl(url) || url

                      return (
                        <button
                          key={idx}
                          type="button"
                          onClick={(e) => handleMediaClick(e, mediaUrls, idx)}
                          aria-label={tDetails('viewMedia', { index: idx + 1 })}
                          className={cn(
                            'relative flex items-center justify-center overflow-hidden bg-band border border-[#D8D3C9] rounded-[6px] hover:border-ink transition-colors',
                            mediaUrls.length === 1 ? 'max-h-[320px]' : 'aspect-[4/3]'
                          )}
                        >
                          {failed || isPdf ? (
                            <span className="flex flex-col items-center gap-1.5 px-4 py-8 text-center">
                              {isPdf ? <FileText className="w-5 h-5 text-[#8C857D]" /> : <ImageOff className="w-5 h-5 text-[#8C857D]" />}
                              <span className={META_TEXT}>
                                {isPdf ? tDetails('mediaPdf') : isVideo ? tDetails('mediaVideoUnavailable') : tDetails('mediaUnavailable')}
                              </span>
                            </span>
                          ) : isVideo ? (
                            <>
                              <video
                                src={imageUrl}
                                className="w-full h-full object-cover"
                                muted
                                playsInline
                                preload="metadata"
                                onLoadedMetadata={seekToPosterFrame}
                                onError={() => markMediaFailed(url)}
                              />
                              <span className="absolute inset-0 flex items-center justify-center bg-black/20">
                                <span className="w-9 h-9 flex items-center justify-center bg-paper/95 rounded-full">
                                  <Play className="w-4 h-4 text-ink ml-0.5" />
                                </span>
                              </span>
                            </>
                          ) : (
                            // Anything that is neither a video nor a PDF is tried
                            // as an image, extension or not: plenty of CDN links
                            // carry none. A load failure says so on the tile.
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={imageUrl}
                              alt=""
                              className="w-full h-full object-cover"
                              onError={() => markMediaFailed(url)}
                            />
                          )}
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Right: how it went over time, and what happened when */}
            <div className="w-full lg:w-[300px] shrink-0 flex flex-col gap-[22px]">
              {isPublished && hasSeries && performance && <ReachChart days={performance.series} basisLabel={basisLabel} />}
              {isPublished && (syncedStamp || cadence) && (
                <p className="-mt-3 font-sans text-[11.5px] leading-[1.45] text-ink-muted">
                  {[syncedStamp && tDetails('syncedAt', { time: syncedStamp }), cadence && tDetails(`refreshCadence.${cadence}`)].filter(Boolean).join(' · ')}
                </p>
              )}
              {isPublished && !metricsEntry && (
                <p className="font-sans text-[11.5px] leading-4 text-ink-muted">{tDetails('metricsComingSoon')}</p>
              )}

              <div className="flex flex-col gap-3">
                <SectionLabel>{computedStatus === 'failed' ? tDetails('whatHappened') : tDetails('timeline')}</SectionLabel>
                <Timeline events={timelineEvents} />
                {proposal === 'passed' && (
                  <p className="font-sans text-[12px] leading-[1.5] text-danger">{tDetails('proposalPassed')}</p>
                )}
              </div>

              {isPublished && showsBoundPlatform && platform && (
                <>
                  <div className="w-full h-px bg-rule" />
                  <CommentsPanel
                    key={post.id}
                    postId={post.id}
                    platform={platform}
                    platformName={platformName}
                    accountName={account?.accountName ?? null}
                    user={user}
                    onReconnect={handleReconnect}
                  />
                </>
              )}

              {rawError && (
                <>
                  <div className="w-full h-px bg-rule" />
                  <div className="flex flex-col gap-2.5">
                    <SectionLabel>{tDetails('ifItFailsAgain')}</SectionLabel>
                    <p className="font-sans text-[12.5px] leading-[1.5] text-ink-soft">{tDetails('ifItFailsAgainBody')}</p>
                    {user?.email && (
                      <SupportNote
                        name={user.displayName || user.email.split('@')[0]}
                        email={user.email}
                        subject={tDetails('supportSubject', { platform: platformName })}
                        details={tDetails('supportDetails', {
                          postId: post.id,
                          platform: platformName,
                          workspaceId,
                          error: rawError.errorMessage,
                        })}
                      />
                    )}
                  </div>
                  <div className="flex flex-col bg-band border border-rule rounded-[4px]">
                    <button
                      type="button"
                      onClick={() => setShowTechnical((v) => !v)}
                      aria-expanded={showTechnical}
                      className="flex items-center gap-2 px-3 py-2.5 text-left"
                    >
                      <ChevronRight className={cn('w-[13px] h-[13px] text-ink-muted transition-transform', showTechnical && 'rotate-90')} />
                      <span className="flex-1 font-sans text-[12px] text-ink-muted">{tDetails('technicalDetails')}</span>
                      <span className="font-mono text-[10.5px] text-ink-muted">
                        {platformName}{rawError.statusCode ? ` ${rawError.statusCode}` : ''}
                      </span>
                    </button>
                    {showTechnical && (
                      <p className="px-3 pb-3 font-mono text-[11px] leading-[1.5] text-ink-soft break-words">
                        {errorDetails?.errorMessage || rawError.errorMessage}
                      </p>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>

        {/* The note, or the choice for a time that passed, right above the
            buttons that opened it. */}
        {canDecide && approvalPanel && (
          <ApprovalPanel
            post={post}
            mode={approvalPanel}
            onClose={() => setApprovalPanel(null)}
            onDecided={afterDecision}
            className="shrink-0 border-t-[1.5px] border-t-ink"
          />
        )}

        {/* Footer */}
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-3 px-4 sm:px-6 py-3 sm:py-3.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:pb-3.5 bg-band border-t-[1.5px] border-ink">
          <div className="flex items-center">
            {canDelete && (
              <button
                type="button"
                onClick={() => setShowDeleteConfirmation(true)}
                disabled={isDeleting}
                className="flex items-center gap-1.5 px-1 py-2 font-sans text-[12.5px] font-semibold text-danger hover:underline underline-offset-2 disabled:opacity-50"
              >
                <Trash2 className="w-[13px] h-[13px]" />
                {tDetails('delete')}
              </button>
            )}
          </div>
          {/* Duplicate and "Post again" are the same act — the compose reuse
              flow — so only one of them is ever on screen. An editable post
              gets Edit beside Duplicate; a published one is edited in place
              (its text, where the platform allows it, above), and reusing it
              IS posting it again. A failed post's Edit lives in its
              banner, so the footer offers only Duplicate. */}
          <div className="flex flex-wrap items-center justify-end gap-[9px]">
            {/* A held post's first question is the reviewer's answer. */}
            {canDecide && (
              <ApprovalButtons
                onApprove={() => approve(post)}
                onRequestChanges={() => setApprovalPanel('changes')}
                approving={approving === 'approve'}
              />
            )}
            {/* Reuse copies the post into compose bound to its CURRENT account.
                From an archived platform's row that would silently target a
                different network than the one on screen, so the action is not
                offered there. */}
            {!isBoundPlatform ? null : canEdit ? (
              <>
                <button type="button" onClick={handleReuse} className={secondaryButtonClass}>
                  <Copy className="w-[13px] h-[13px]" />
                  {tDetails('duplicate')}
                </button>
                {!kind && (
                  <button type="button" onClick={handleEdit} className={canDecide ? secondaryButtonClass : primaryButtonClass}>
                    <Pencil className="w-[13px] h-[13px]" />
                    {tDetails('editPost')}
                  </button>
                )}
              </>
            ) : (
              <button type="button" onClick={handleReuse} className={primaryButtonClass}>
                <Repeat2 className="w-[13px] h-[13px]" />
                {tDetails('postAgain')}
              </button>
            )}
          </div>
        </div>
      </DialogContent>

      {/* Media Preview Dialog */}
      {previewMedia && (
        <MediaPreviewDialog
          mediaUrls={previewMedia.urls}
          initialIndex={previewMedia.initialIndex}
          open={!!previewMedia}
          onOpenChange={(o) => !o && setPreviewMedia(null)}
        />
      )}

      {/* Delete Confirmation Dialog */}
      <DeletePostConfirmationDialog
        open={showDeleteConfirmation}
        onOpenChange={setShowDeleteConfirmation}
        onConfirm={handleDelete}
        isDeleting={isDeleting}
        post={post}
      />
    </Dialog>
  )
}
