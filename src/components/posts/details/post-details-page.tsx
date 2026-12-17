'use client'

import React, { useEffect, useRef, useState } from 'react'
import Image from 'next/image'
import { useRouter } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { toast } from 'sonner'
import {
  ArrowLeft,
  ArrowUpRight,
  BarChart3,
  CalendarClock,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  CircleDashed,
  Copy,
  Ellipsis,
  Hourglass,
  Link2,
  Pencil,
  Repeat2,
  Send,
  Smartphone,
  Sparkles,
  Trash2,
  TriangleAlert,
  Undo2,
  type LucideIcon,
} from 'lucide-react'
import type { ScheduledPost, SocialAccount } from '@/types/database'
import { Link } from '@/i18n/routing'
import { cn, canDeletePost, canEditOrDeletePost } from '@/lib/utils'
import { useAuth } from '@/components/auth/auth-context'
import { reportClientFailure } from '@/lib/client-failure'
import { offerUploadLimitSchedule, uploadLimitEarliest } from '@/components/posts/shared/upload-limit-offer'
import { isPostLimitRefusal, offerPostLimitUpgrade } from '@/components/posts/shared/post-limit-offer'
import { usePostsListHref } from '@/components/posts/shared/posts-view'
import { POSTS_ORIGIN, postOriginHref, postOriginLabelKey, withPostOrigin, type PostOrigin } from '@/lib/posts/post-origin'
import {
  offerTikTokAudience,
  rewordTikTokAudience,
  tiktokAudienceRefusal,
} from '@/components/posts/shared/tiktok-audience-offer'
import { reportHandledError } from '@/lib/error-reporting'
import { flatButtonClass } from '@/components/ui/flat-button'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { PageShell } from '@/components/ui/app-page'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { getPlatformDisplayName, getPlatformLogo } from '@/lib/platform-utils'
import { getPublishedLink } from '@/components/posts/shared/table-utils'
import { isTikTokProcessing } from '@/lib/platforms/tiktok/post-url'
import { accountLabel, accountSubtitle } from '@/lib/platforms/display-handle'
import { translatePlatformError } from '@/lib/error-translations'
import { firstCommentFor } from '@/lib/platforms/common/first-comment'
import { collaboratorsFor } from '@/lib/platforms/instagram/collaborators'
import { aiGeneratedFor } from '@/lib/platforms/instagram/ai-label'
import { replyControlFor } from '@/lib/platforms/threads/reply-control'
import { draftProposal } from '@/lib/posts/draft-proposal'
import { failureKind, usefulAdvice } from '@/lib/posts/failure-kind'
import { postFailureHelpPath } from '@/lib/troubleshooting-links'
import { waitingFor } from '@/lib/posts/our-side-failure'
import { buildMetricCells } from '@/lib/metrics/build-cells'
import { hasUnmeasuredField } from '@/lib/metrics/unmeasured'
import { capabilityVariantFor } from '@/lib/metrics/capabilities'
import { METRICS_MAX_AGE_DAYS, refreshCadence, usesCheckpoints } from '@/lib/metrics/refresh-cadence'
import type { ReachDay } from '@/lib/metrics/post-reach-series'
import { PLATFORM_TEXT_LIMITS, type Platform } from '@/lib/platforms/common/text-validations'
import { weightedLength } from '@/lib/platforms/common/weighted-count'
import { canEditLive } from '@/lib/posts/live-edit-platforms'
import { recurrenceAllowedOn } from '@/lib/posts/recurrence/rule'
import { useWorkspaceAccess } from '@/hooks/use-workspace-access'
import { useFirstCommentLocked } from '@/hooks/use-first-comment-locked'
import { firstCommentSkipped } from '@/components/posts/shared/post-sections'
import { useWorkspaceMemberNames } from '@/hooks/use-workspace-member-names'
import { approvalDate, approvalOf, heldForApproval } from '@/components/posts/shared/approval'
import { ApprovalButtons, ApprovalPanel, useApproveAction, type ApprovalPanelMode } from '@/components/posts/shared/approval-panel'
import { MediaPreviewDialog } from '@/components/posts/dialogs/media-preview-dialog'
import { SchedulePostModal } from '@/components/posts/dialogs/schedule-post-modal'
import { DeletePostConfirmationDialog } from '@/components/posts/dialogs/delete-post-confirmation-dialog'
import { AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogTitle } from '@/components/ui/alert-dialog'
import { RecurrencePanel } from '@/components/posts/recurrence/recurrence-panel'
import { publishTargetOf, usePublishFollower } from '@/components/posts/use-publish-follower'
import { sayAlreadyPublished } from '@/components/posts/shared/already-published-toast'
import { isAlreadyPublishedRefusal } from '@/lib/posts/already-published'
import { usePostDetails } from './use-post-details'
import { PostGoneContext, answersPostGone, usePostGone } from './post-gone'
import { FirstCommentNote } from './first-comment-note'
import {
  ageInDays,
  countdown,
  detailsStatus,
  formatList,
  metricsFor,
  platformError,
  postKind,
  postTitle,
  relativeDay,
  resolvePlatform,
  toDate,
  type DetailsStatus,
} from './post-view'
import { readBatchAnswer, readBatchByVersion, versionLabels, versionsToPublish, versionsToSend } from './version-set'
import { VersionsStrip } from './versions-strip'
import { PerformanceSection } from './performance-section'
import { WhereItDidBest } from './where-it-did-best'
import { SecondNetworkOffer } from './second-network-offer'
import { CommentsPanel } from './comments-panel'
import { Timeline, type TimelineEvent } from './timeline'
import { FailureCard } from './failure-card'
import { SupportNote } from './support-note'
import { PostCard } from './post-card'
import { ReadinessChecklist } from './readiness-checklist'
import { LiveEditPanel } from './live-edit'
import { YouTubeLiveEditPanel } from './youtube-live-edit'
import { YouTubeConsentNote } from './youtube-consent-note'

interface PerformanceData {
  series: ReachDay[]
  usual: number | null
  peers: number
  /** Opening the page read the post from its network just now: reload it. */
  refreshed?: boolean
}

/**
 * The post details page, `/workspace/[workspaceId]/posts/[postId]` (Pencil
 * `o8CNN` published, `OPCda` scheduled, `zRvFQ` failed, `ppNvU` mobile,
 * `PmfnY` the ⋯ menu and delete). It replaced the post details modal: every
 * place that opened the modal links here.
 *
 * `?platform=` opens the page for a platform the post is no longer bound to
 * (the analytics tables, for posts from before the single-account migration).
 * `?from=` is the page it was opened from (`post-origin.ts`): the breadcrumb,
 * the phone's back link and the way out after a delete return there, and
 * Edit and the other versions carry it on.
 */
export function PostDetailsPage({
  workspaceId,
  postId,
  platformOverride,
  origin = POSTS_ORIGIN,
}: {
  workspaceId: string
  postId: string
  platformOverride: string | null
  origin?: PostOrigin
}) {
  const t = useTranslations('posts.details')
  const { state, reload, deleted, gone } = usePostDetails(workspaceId, postId)
  const postsHref = usePostsListHref(workspaceId)

  if (state.kind === 'loading') return <BrandedLoading variant="inline" />
  if (state.kind === 'missing') {
    return (
      <PageShell>
        <div className="flex flex-col items-start gap-3 py-10">
          <p className="font-ibm-plex font-light text-[24px] text-ink">{t('page.missingTitle')}</p>
          <p className="font-sans text-[13.5px] text-ink-soft">{t('page.missingBody')}</p>
          <Link href={postsHref} className={flatButtonClass()}>
            <ArrowLeft className="w-3.5 h-3.5" />
            {t('page.backToPosts')}
          </Link>
        </div>
      </PageShell>
    )
  }
  return (
    <PostGoneContext.Provider value={gone}>
      <PostDetails
        key={state.post.id}
        workspaceId={workspaceId}
        post={state.post}
        accounts={state.accounts}
        versions={state.versions}
        platformOverride={platformOverride}
        origin={origin}
        reload={reload}
        onDeleted={deleted}
      />
    </PostGoneContext.Provider>
  )
}

/** A section title, with an optional mono figure on the right. */
function SectionTitle({ children, meta }: { children: React.ReactNode; meta?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
      <h2 className="font-sans text-[15px] font-semibold text-ink">{children}</h2>
      {meta && <span className="font-mono text-[10.5px] leading-[1.5] uppercase tracking-[0.08em] text-ink-muted">{meta}</span>}
    </div>
  )
}

/**
 * A section that sits open on desktop and folds into one row on a phone
 * (Pencil `ppNvU`: Timeline, Details, Send it again).
 */
function Fold({
  title,
  summary,
  meta,
  className,
  children,
}: {
  title: string
  summary?: string | null
  meta?: React.ReactNode
  className?: string
  children: React.ReactNode
}) {
  const [open, setOpen] = useState(false)
  return (
    <section className={cn('flex flex-col gap-3', className)}>
      <div className="hidden lg:block">
        <SectionTitle meta={meta}>{title}</SectionTitle>
      </div>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="lg:hidden flex items-center gap-3 px-3.5 py-3 bg-white border border-rule rounded-[6px] text-left"
      >
        <span className="font-sans text-[14px] font-medium text-ink">{title}</span>
        <span className="flex-1 min-w-0 text-right font-sans text-[12.5px] text-ink-soft truncate">{summary}</span>
        <ChevronRight className={cn('w-4 h-4 shrink-0 text-ink-muted transition-transform', open && 'rotate-90')} />
      </button>
      <div className={cn(open ? 'block' : 'hidden', 'lg:block')}>{children}</div>
    </section>
  )
}

const STATUS_CHIP: Record<DetailsStatus, { cls: string; icon: LucideIcon; key: string }> = {
  published: { cls: 'bg-[#E6F2E9] text-ok', icon: CircleCheck, key: 'statusPublished' },
  scheduled: { cls: 'bg-band text-ink border border-rule', icon: CalendarClock, key: 'statusScheduled' },
  failed: { cls: 'bg-[#FBEDEA] text-danger', icon: TriangleAlert, key: 'statusFailed' },
  draft: { cls: 'bg-band text-ink-soft border border-rule', icon: CircleDashed, key: 'statusDraft' },
  pending_approval: { cls: 'bg-flame-tint text-flame', icon: Hourglass, key: 'statusPendingApproval' },
  // In the creator's TikTok app, for them to finish there: never "Published".
  waiting_in_app: { cls: 'bg-flame-tint text-flame', icon: Smartphone, key: 'statusInTikTok' },
  unknown: { cls: 'bg-band text-ink-soft border border-rule', icon: CircleDashed, key: 'statusUnknown' },
}

/** A failed post that is really held for a send at a known time (`waitingFor`). */
const WAITING_CHIP = { cls: 'bg-band text-ink border border-rule', icon: Hourglass, key: 'statusWaiting' }

interface Action {
  key: string
  label: string
  icon: LucideIcon
  onClick?: () => void
  href?: string
  primary?: boolean
  danger?: boolean
  disabled?: boolean
}

function PostDetails({
  workspaceId,
  post,
  accounts,
  versions,
  platformOverride,
  origin,
  reload,
  onDeleted,
}: {
  workspaceId: string
  post: ScheduledPost
  accounts: SocialAccount[]
  versions: ScheduledPost[]
  platformOverride: string | null
  origin: PostOrigin
  reload: () => Promise<void>
  /** The post was deleted: refresh the list without reading the post again. */
  onDeleted: () => Promise<void>
}) {
  const router = useRouter()
  const locale = useLocale()
  const { user } = useAuth()
  const postGone = usePostGone()
  const t = useTranslations('posts.details')
  const tp = useTranslations('posts.details.page')
  const tErrors = useTranslations('posts.errors')
  const tDelete = useTranslations('posts.delete')
  const tToasts = useTranslations('toasts.common')
  const tApproval = useTranslations('posts.approval')
  const tAlreadyPublished = useTranslations('posts.alreadyPublished')
  const followPublish = usePublishFollower(workspaceId)
  // The way back: the page this post was opened from (`?from=`), else Posts
  // in the view the list was left in.
  const postsHref = usePostsListHref(workspaceId)
  const backHref = postOriginHref(origin, workspaceId, postsHref)
  const backLabel = tp(postOriginLabelKey(origin))
  const targetOf = (v: ScheduledPost) => publishTargetOf(v, accounts.find((a) => a.id === v.accountId))

  const status = detailsStatus(post)
  const isPending = status === 'pending_approval'
  // The versions Schedule, Reschedule and Move to draft move together: every
  // version in this one's state, this one first (`versionsToSend`).
  const sendSet = versionsToSend(post, versions)
  const { access } = useWorkspaceAccess(isPending)
  const firstCommentLocked = useFirstCommentLocked()
  const memberNames = useWorkspaceMemberNames()
  const [approvalPanel, setApprovalPanel] = useState<ApprovalPanelMode | null>(null)
  const afterDecision = async () => {
    setApprovalPanel(null)
    await reload()
  }
  const { approve, busy: approving } = useApproveAction(afterDecision, () => setApprovalPanel('time'))

  const [previewIndex, setPreviewIndex] = useState<number | null>(null)
  const [showDelete, setShowDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [retrying, setRetrying] = useState(false)
  const [rescheduling, setRescheduling] = useState(false)
  const [busy, setBusy] = useState<'publishNow' | 'unschedule' | null>(null)
  const [confirmPublish, setConfirmPublish] = useState(false)
  const [performance, setPerformance] = useState<PerformanceData | null>(null)
  // One clock for the countdown and "today", ticking each half minute.
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 30_000)
    return () => window.clearInterval(id)
  }, [])
  // Publish now sends every version still to go out, this one first
  // (`versionsToPublish`), named by the tab labels so two Slack accounts read apart.
  const publishSet = versionsToPublish(post, versions, now)
  const labels = versionLabels(versions, accounts)
  const labelOf = (v: ScheduledPost) => labels[v.id] ?? getPlatformDisplayName(v.platform || '')

  const { platform, isBoundPlatform, account } = resolvePlatform(post, accounts, platformOverride)
  const platformName = platform ? getPlatformDisplayName(platform) : ''
  const logo = platform ? getPlatformLogo(platform) : null
  const publishedLink = platform ? getPublishedLink(post, platform, account) : null
  const handle = account ? accountLabel(account) : platformName
  const subtitle = account ? accountSubtitle(account) : null
  const text = post.content.text || ''
  const mediaUrls = post.content.mediaUrls || []
  const kind = postKind(mediaUrls)
  const canEdit = canEditOrDeletePost(post)
  const canDelete = canDeletePost(post)
  const isPublished = status === 'published'

  // Read through a ref so a new `reload` identity never re-runs the request.
  const reloadRef = useRef(reload)
  useEffect(() => {
    reloadRef.current = reload
  }, [reload])
  useEffect(() => {
    if (!isPublished || !isBoundPlatform || !user) return
    let cancelled = false
    ;(async () => {
      try {
        const token = await user.getIdToken()
        const res = await fetch(`/api/posts/${post.id}/performance`, { headers: { Authorization: `Bearer ${token}` } })
        if (!res.ok) {
          // Deleted elsewhere since the list was loaded (#3680).
          if (!cancelled && (await answersPostGone(res))) postGone()
          return
        }
        const data = (await res.json()) as PerformanceData
        if (cancelled) return
        setPerformance(data)
        // The numbers on screen came from the stored post; fetch the fresh ones.
        if (data.refreshed) void reloadRef.current()
      } catch (error) {
        // The card renders without it; only the comparison and the bars are missing.
        reportClientFailure(error, 'post_details.performance')
      }
    })()
    return () => {
      cancelled = true
    }
  }, [isPublished, isBoundPlatform, user, post.id, postGone])

  // ── Formatting ────────────────────────────────────────────────────────────
  const zone = (d: Date) =>
    new Intl.DateTimeFormat(locale, { timeZoneName: 'short' }).formatToParts(d).find((p) => p.type === 'timeZoneName')?.value ?? ''
  const clock = (d: Date) => d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
  /** "today, 12:00 CET" / "Tue 10 Nov, 19:00 CET". */
  const when = (value: unknown) => {
    const d = toDate(value)
    if (!d) return null
    const rel = relativeDay(d, now)
    const day = rel ? tp(`day.${rel}`) : d.toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short' })
    return `${day}, ${clock(d)} ${zone(d)}`.trim()
  }
  /** "Tue 10 Nov 2026, 19:00 CET". */
  const longWhen = (value: unknown) => {
    const d = toDate(value)
    if (!d) return null
    return `${d.toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}, ${clock(d)} ${zone(d)}`.trim()
  }
  /** The timeline's right column: "TUE 10 · 09:12", "TODAY · 14:00". */
  const railStamp = (value: unknown) => {
    const d = toDate(value)
    if (!d) return null
    const rel = relativeDay(d, now)
    const day = rel === 'today' ? tp('day.today') : d.toLocaleDateString(locale, { weekday: 'short', day: 'numeric' })
    return `${day} · ${clock(d)}`
  }

  // ── State-specific reads ──────────────────────────────────────────────────
  const rawError = platform ? platformError(post, platform) : null
  const failKind = rawError ? failureKind(platform, rawError) : null
  // Stored failed, but held: it goes out on its own after YouTube's daily
  // upload reset, or as LinkedIn's one send after its share limit (#3628).
  const waiting = waitingFor(post as { status?: unknown; ourSideFailure?: unknown }, now.getTime())
  const waitingAt = waiting?.until ?? null
  const shareLimitHold = waiting?.kind === 'linkedin_share_limit'
  const errorDetails = rawError ? translatePlatformError(rawError, tErrors) : null
  const firstComment = isBoundPlatform ? firstCommentFor(post.platformMetadata, post.accountId) : undefined
  // Instagram co-authors invited on this post (a Collab post).
  const collaborators = isBoundPlatform && platform === 'instagram' ? collaboratorsFor(post.platformMetadata, post.accountId) : []
  // Instagram's AI info label, set on this post.
  const aiLabel = isBoundPlatform && platform === 'instagram' && aiGeneratedFor(post.platformMetadata, post.accountId)
  const firstCommentState = post.firstCommentStatus
  // Queued on an account whose grant lacks the comment permission: the post
  // goes out, the comment will be refused, so say it now (#3402).
  const firstCommentReconnectHref =
    firstComment && firstCommentSkipped(post, account, firstCommentLocked) ? `/workspace/${workspaceId}/connections` : undefined
  const approval = approvalOf(post)
  const askedNow = approval?.intent?.kind === 'now'
  // A YouTube upload held for its owner's yes is approved on its own page, by any member who may send.
  const canDecide = isPending && !!access?.canDecide && approval?.kind !== 'youtube_consent'
  const proposal = draftProposal({ status, scheduledFor: post.scheduledFor, createdAt: post.createdAt })

  const metricsEntry = metricsFor(post, platform, platformOverride)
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
    }),
  )
  const cadence = refreshCadence(toDate(post.publishedAt), now, {
    unmeasured: hasUnmeasuredField(post),
    checkpoints: usesCheckpoints(platform),
  })
  const synced = toDate(post.metricsUpdatedAt)
  // How old the numbers are, not how often a job runs: "Updated 12 min ago".
  const syncedAgo = (() => {
    if (!synced) return null
    const minutes = Math.floor((now.getTime() - synced.getTime()) / 60_000)
    if (minutes < 1) return tp('updatedJustNow')
    if (minutes < 60) return tp('updatedMinutes', { minutes })
    if (minutes < 24 * 60) return tp('updatedHours', { hours: Math.floor(minutes / 60) })
    return tp('synced', { time: railStamp(synced) ?? '' })
  })()
  // Inside the schedule's window a post is re-read when its page opens
  // (`wantsLiveRead`), so the job's cadence is not what a reader waits for.
  // X keeps its checkpoints, and a post past the window keeps its caption.
  const publishedDate = toDate(post.publishedAt)
  const refreshesOnOpen =
    !!publishedDate &&
    !usesCheckpoints(platform) &&
    now.getTime() - publishedDate.getTime() < METRICS_MAX_AGE_DAYS * 86_400_000
  const cadenceLine = refreshesOnOpen
    ? synced
      ? tp('refreshesOnOpen')
      : tp('firstNumbersSoon')
    : cadence && t(`refreshCadence.${cadence}`)
  const syncedLine = [syncedAgo, cadenceLine].filter(Boolean).join(' · ')

  const limit = PLATFORM_TEXT_LIMITS[platform as Platform] as number | undefined
  const charCount = platform ? weightedLength(platform, text) : text.length

  // ── Actions ───────────────────────────────────────────────────────────────
  // The composer keeps `?from=`, so its breadcrumb reads origin › Post details › Edit post.
  const goEdit = () => router.push(withPostOrigin(`/workspace/${workspaceId}/compose?postId=${post.id}`, origin))
  // The failure card's Reschedule lands on the composer's date picker, as the Posts row's Schedule does.
  const goSchedule = () => router.push(withPostOrigin(`/workspace/${workspaceId}/compose?postId=${post.id}&focus=schedule`, origin))
  // Duplicate and "Post again" are the compose reuse flow: the content loads,
  // the post id is dropped, and what gets saved is a new draft.
  const goReuse = () => router.push(withPostOrigin(`/workspace/${workspaceId}/compose?postId=${post.id}&reuse=true`, origin))
  const goConnections = () => router.push(`/workspace/${workspaceId}/connections`)
  const scheduledDate = toDate(post.scheduledFor)
  const calendarHref = scheduledDate
    ? `/workspace/${workspaceId}/calendar?date=${scheduledDate.getFullYear()}-${String(scheduledDate.getMonth() + 1).padStart(2, '0')}-${String(scheduledDate.getDate()).padStart(2, '0')}`
    : null

  const copyText = async (value: string, done: string) => {
    try {
      await navigator.clipboard.writeText(value)
      toast.success(done)
    } catch (error) {
      // error-reporting: log-only — a browser that refuses the clipboard is told so
      console.warn('[post-details] clipboard refused', error)
      toast.error(tp('copyFailed'))
    }
  }
  const copyLink = () =>
    void copyText(
      isPublished && publishedLink ? publishedLink.url : `${window.location.origin}${window.location.pathname}`,
      tp('linkCopied'),
    )

  /** No TikTok audience chosen: said in the web app's words, with the way to choose it on that version. */
  const offerAudience = (postId: string, message = t('tiktokAudience'), description?: React.ReactNode) =>
    offerTikTokAudience({ message, description, workspaceId: post.workspaceId, postId, label: t('tiktokAudienceAction') })

  const handleRetry = async () => {
    if (!user) return
    setRetrying(true)
    try {
      const token = await user.getIdToken()
      const response = await fetch('/api/posts/retry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ postId: post.id }),
      })
      // error-reporting: log-only — a non-JSON body only loses the message
      const data = (await response.json().catch(() => ({}))) as { error?: string; message?: string }
      const earliest = uploadLimitEarliest(data)
      if (response.ok) {
        toast.success(t('retryQueued'))
        await reload()
      } else if (earliest) {
        offerUploadLimitSchedule({
          postIds: [post.id],
          earliest,
          locale,
          t,
          getToken: () => user.getIdToken(),
          userId: user.uid,
          onScheduled: reload,
        })
      } else if (isPostLimitRefusal(data)) {
        offerPostLimitUpgrade({ message: t('retryQuota'), workspaceId: post.workspaceId, label: t('postLimitUpgrade') })
      } else if (tiktokAudienceRefusal(data, post.id)) {
        offerAudience(post.id)
      } else {
        toast.error(data.message || data.error || t('retryFailed'))
      }
    } catch (error) {
      reportClientFailure(error, 'post_details.retry')
      toast.error(t('retryFailed'))
    } finally {
      setRetrying(false)
    }
  }

  const handlePublishNow = async () => {
    if (!user?.uid) return
    setConfirmPublish(false)
    setBusy('publishNow')
    // Every version still to go out, in one `postIds` call as Schedule sends
    // them: each version is the one-post edit and refused alone (#3353).
    const ids = publishSet.length ? publishSet.map((v) => v.id) : [post.id]
    const many = ids.length > 1
    try {
      // The server picks the time (a minute out on its clock), so a device
      // whose clock runs slow is not refused as scheduling in the past (#3526).
      const token = await user.getIdToken()
      const response = await fetch('/api/posts/update', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(
          many
            ? { postIds: ids, publishNow: true, status: 'scheduled', userId: user.uid }
            : {
                postId: post.id,
                publishNow: true,
                status: post.status === 'draft' ? 'scheduled' : undefined,
                userId: user.uid,
              },
        ),
      })
      // A version refused for its TikTok audience says so in the web app's words.
      const data = rewordTikTokAudience(await response.json(), t('tiktokAudience'))
      const audience = tiktokAudienceRefusal(data, post.id)
      if (many) {
        const answer = readBatchByVersion(data, ids, labels)
        if (answer.held.length > 0) {
          toast.success(tApproval('sentForApproval'), { description: tApproval('sentForApprovalDescription') })
        }
        // Followed to the outcome, which reads the posts again when it lands:
        // the reload below still sees them `scheduled` (#3613).
        if (answer.sentIds.length > 0) {
          followPublish(publishSet.filter((v) => answer.sentIds.includes(v.id)).map(targetOf))
        }
        if (answer.refused.length > 0) {
          // Each refused version with its own reason; the others still went.
          const message = tp('versionsNotPublished', { count: answer.refused.length })
          const description = (
            <>
              {answer.refused.map((r) => (
                <span key={r.label} className="block">
                  {tp('versionRefused', { network: r.label, reason: r.reason || data.error || tToasts('failedPostNow') })}
                </span>
              ))}
            </>
          )
          if (isPostLimitRefusal(data)) {
            offerPostLimitUpgrade({ message, description, workspaceId: post.workspaceId, label: t('postLimitUpgrade') })
          } else if (audience) {
            offerAudience(audience, message, description)
          } else {
            toast.error(message, { description })
          }
        }
        await reload()
      } else if (response.ok && data.success) {
        if (heldForApproval(data)) {
          toast.success(tApproval('sentForApproval'), { description: tApproval('sentForApprovalDescription') })
        } else {
          followPublish([targetOf(post)])
        }
        await reload()
      } else if (isAlreadyPublishedRefusal(data)) {
        // This page was showing a copy from before it went out.
        sayAlreadyPublished(tAlreadyPublished)
        await reload()
      } else if (isPostLimitRefusal(data)) {
        offerPostLimitUpgrade({
          message: data.error || tToasts('failedPostNow'),
          workspaceId: post.workspaceId,
          label: t('postLimitUpgrade'),
        })
      } else if (audience) {
        offerAudience(audience)
      } else {
        toast.error(data.error || tToasts('failedPostNow'))
      }
    } catch (error) {
      reportClientFailure(error, 'post_details.publish_now')
      toast.error(tToasts('failedPostNow'))
    } finally {
      setBusy(null)
    }
  }

  const handleUnschedule = async () => {
    if (!user?.uid) return
    setBusy('unschedule')
    try {
      // Every scheduled version goes back to draft together, as Schedule sent them.
      const ids = sendSet.length ? sendSet.map((v) => v.id) : [post.id]
      const token = await user.getIdToken()
      const response = await fetch('/api/posts/disapprove', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ postIds: ids, userId: user.uid }),
      })
      const data = await response.json()
      const answer = readBatchAnswer(data)
      if (response.ok && data.success) {
        toast.success(ids.length > 1 ? tp('versionsUnscheduled', { count: answer.done }) : tToasts('postUnscheduled'))
        if (answer.failed > 0) toast.error(answer.reason || tToasts('failedUnschedule'))
        await reload()
      } else {
        toast.error(data.error || answer.reason || tToasts('failedUnschedule'))
      }
    } catch (error) {
      reportHandledError(error, 'post_details.unschedule')
      toast.error(tToasts('failedUnschedule'))
    } finally {
      setBusy(null)
    }
  }

  const handleDelete = async (confirm?: { deleteFromPlatforms: string[] }) => {
    if (!user?.uid) return
    setDeleting(true)
    try {
      const token = await user.getIdToken()
      const response = await fetch('/api/posts/delete', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          postId: post.id,
          userId: user.uid,
          deleteFromPlatforms: confirm?.deleteFromPlatforms?.length ? confirm.deleteFromPlatforms : undefined,
        }),
      })
      if (response.ok) {
        toast.success(tDelete('success'))
        setShowDelete(false)
        router.push(backHref)
        await onDeleted()
      } else {
        // error-reporting: log-only — the body of a non-OK response may not be
        // JSON; the empty object feeds the message fallback below
        const data = await response.json().catch(() => ({}))
        toast.error((data as { error?: string })?.error || tDelete('error'))
      }
    } catch (error) {
      reportClientFailure(error, 'post_details.delete')
      toast.error(tDelete('error'))
    } finally {
      setDeleting(false)
    }
  }

  // Reuse copies the post into compose bound to its CURRENT account; from an
  // archived platform's page that would target another network than the one
  // on screen, so it is not offered there.
  const duplicate: Action | null = isBoundPlatform ? { key: 'duplicate', label: t('duplicate'), icon: Copy, onClick: goReuse } : null
  const edit: Action | null = canEdit && isBoundPlatform ? { key: 'edit', label: tp('edit'), icon: Pencil, onClick: goEdit } : null
  const reschedule: Action | null =
    post.status === 'scheduled' || post.status === 'draft'
      ? { key: 'reschedule', label: post.status === 'draft' ? tp('schedule') : t('reschedule'), icon: CalendarDays, onClick: () => setRescheduling(true) }
      : null
  const publishNow: Action = {
    key: 'publishNow',
    label: busy === 'publishNow' ? tp('publishingNow') : tp('publishNow'),
    icon: Send,
    // Several versions confirm first, naming each network that goes out.
    onClick: () => (publishSet.length > 1 ? setConfirmPublish(true) : void handlePublishNow()),
    primary: true,
    disabled: busy !== null,
  }

  let actions: Array<Action | null> = []
  switch (status) {
    case 'published':
      actions = [
        publishedLink
          ? {
              key: 'view',
              label: publishedLink.kind === 'profile' ? t('viewProfileOn', { platform: platformName }) : t('viewOn', { platform: platformName }),
              icon: ArrowUpRight,
              href: publishedLink.url,
            }
          : null,
        duplicate,
        isBoundPlatform ? { key: 'again', label: t('postAgain'), icon: Repeat2, onClick: goReuse, primary: true } : null,
      ]
      break
    case 'scheduled':
      actions = [edit, reschedule, publishNow]
      break
    case 'draft':
      actions = [duplicate, reschedule, edit ? { ...edit, primary: true } : null]
      break
    case 'pending_approval':
      actions = [edit]
      break
    case 'waiting_in_app':
      // Nothing to send again: the video is in their TikTok app.
      actions = [duplicate]
      break
    case 'failed':
      actions = [
        duplicate,
        canDelete ? { key: 'delete', label: t('delete'), icon: Trash2, onClick: () => setShowDelete(true), danger: true } : null,
      ]
      break
    default:
      actions = [duplicate]
  }
  const shown = actions.filter((a): a is Action => a !== null)
  const hasMenu = status !== 'failed'

  const renderAction = (a: Action, extra?: string) => {
    const cls = flatButtonClass(
      a.primary ? 'primary' : 'neutral',
      'sm',
      cn(a.danger && 'text-danger hover:text-danger', extra),
    )
    const body = (
      <>
        {a.key !== 'view' && <a.icon className="w-3.5 h-3.5" />}
        {a.label}
        {a.key === 'view' && <a.icon className="w-3.5 h-3.5" />}
      </>
    )
    return a.href ? (
      <a key={a.key} href={a.href} target="_blank" rel="noopener noreferrer" className={cls}>
        {body}
      </a>
    ) : (
      <button key={a.key} type="button" onClick={a.onClick} disabled={a.disabled} className={cls}>
        {body}
      </button>
    )
  }

  const menu = (
    <DropdownMenu>
      <DropdownMenuTrigger className={flatButtonClass('neutral', 'sm', 'w-8 px-0')} aria-label={tp('more')}>
        <Ellipsis className="w-4 h-4" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        {isBoundPlatform && (
          <DropdownMenuItem onClick={goReuse}>
            <Copy />
            {tp('duplicateAsDraft')}
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onClick={copyLink}>
          <Link2 />
          {tp('copyLink')}
        </DropdownMenuItem>
        {calendarHref && status !== 'draft' && (
          <DropdownMenuItem onClick={() => router.push(calendarHref)}>
            <CalendarDays />
            {tp('showInCalendar')}
          </DropdownMenuItem>
        )}
        {canDelete && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onClick={() => setShowDelete(true)}>
              <Trash2 />
              {tp('deleteEllipsis')}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )

  // ── Header line ───────────────────────────────────────────────────────────
  const title = postTitle(text) || t('untitled')
  const chip = waitingAt ? WAITING_CHIP : STATUS_CHIP[status]
  const whenLine =
    status === 'published' ? tp('whenPublished', { when: when(post.publishedAt || post.scheduledFor) ?? '' })
    : status === 'scheduled' ? tp('whenScheduled', { when: when(post.scheduledFor) ?? '' })
    : waitingAt ? tp('whenWaiting', { when: when(waitingAt) ?? '' })
    : status === 'failed' ? tp('whenFailed', { when: when(post.scheduledFor) ?? '' })
    : status === 'pending_approval' ? (askedNow ? t('whenPendingApprovalNow') : t('whenPendingApproval', { datetime: when(post.scheduledFor) ?? '' }))
    : status === 'draft' ? tp('whenDraft', { when: when(post.createdAt) ?? '' })
    : status === 'waiting_in_app' ? tp('whenInTikTok', { when: when(post.sentToAppAt || post.updatedAt) ?? '' })
    : null
  const madeWith =
    post.createdVia === 'mcp' ? tp('draftedWithAi') : post.createdVia === 'api' ? tp('madeWithApi') : null

  // ── Timeline ──────────────────────────────────────────────────────────────
  const decider = (() => {
    const by = approval?.decidedBy
    if (!by) return null
    if (by === user?.uid) return t('approvalYou')
    if (by.startsWith('client:')) return null
    return memberNames?.[by] ?? null
  })()
  const events: TimelineEvent[] = [
    {
      key: 'created',
      label: post.createdVia === 'mcp' ? t('postedVia') : t('timelineCreated'),
      at: railStamp(post.createdAt),
    },
  ]
  if (approval) {
    events.push({
      key: 'sentForApproval',
      label: t('timelineSentForApproval'),
      at: railStamp(approvalDate(approval.requestedAt)),
      tone: approval.state === 'pending' ? 'active' : 'done',
    })
    if (approval.state === 'approved') {
      events.push({
        key: 'approved',
        label:
          approval.decidedVia === 'client_link'
            ? decider ? t('timelineApprovedViaLink', { name: decider }) : t('timelineApprovedClient')
            : decider ? t('timelineApproved', { name: decider }) : t('timelineApprovedSomeone'),
        at: railStamp(approvalDate(approval.decidedAt)),
      })
    }
    if (approval.state === 'changes_requested') {
      events.push({
        key: 'changesRequested',
        label: approval.note ? t('timelineChangesRequested', { note: approval.note }) : t('timelineChangesRequestedNoNote'),
        at: railStamp(approvalDate(approval.decidedAt)),
        tone: status === 'draft' ? 'active' : 'done',
      })
    }
  }
  if (status === 'draft' && proposal !== 'none') {
    events.push({ key: 'proposed', label: t('timelineProposed'), at: railStamp(post.scheduledFor) })
  }
  if ((status === 'scheduled' || status === 'failed') && post.publishTrigger !== 'now') {
    events.push({ key: 'scheduled', label: t('timelineScheduled'), at: null, tone: status === 'scheduled' ? 'active' : 'done' })
  }
  if (status === 'scheduled' || status === 'pending_approval') {
    events.push({ key: 'goesOut', label: tp('timelineGoesOut', { platform: platformName }), at: askedNow ? null : railStamp(post.scheduledFor), tone: 'future' })
    if (firstComment) events.push({ key: 'firstComment', label: t('firstComment'), at: askedNow ? null : railStamp(post.scheduledFor), tone: 'future' })
  }
  if (status === 'published') {
    events.push({
      key: 'published',
      label: t('timelinePublished'),
      // TikTok took it but is still reviewing it: why there is no link yet.
      ...(platform && isTikTokProcessing(post.platformStatus?.[platform as keyof typeof post.platformStatus])
        ? { sub: t('timelineProcessingOnTikTok') }
        : {}),
      at: railStamp(post.publishedAt || post.scheduledFor),
      tone: 'active',
    })
    if (firstComment && firstCommentState?.status === 'posted') {
      events.push({ key: 'firstComment', label: tp('timelineFirstCommentPosted'), at: railStamp(firstCommentState.at) })
    } else if (firstComment && firstCommentState && firstCommentState.status !== 'posted') {
      events.push({ key: 'firstComment', label: tp('timelineFirstCommentMissed'), sub: firstCommentState.message, at: railStamp(firstCommentState.at), tone: 'failed' })
    }
    if (synced) events.push({ key: 'synced', label: t('timelineSynced'), at: railStamp(synced) })
  }
  if (status === 'waiting_in_app') {
    events.push({ key: 'sentToApp', label: t('timelineSentToApp'), at: railStamp(post.sentToAppAt || post.updatedAt), tone: 'done' })
    events.push({ key: 'finishInApp', label: t('timelineFinishInApp'), at: null, tone: 'active' })
  }
  if (waitingAt) {
    events.push({ key: 'waiting', label: t(shareLimitHold ? 'timelineWaitingShareLimit' : 'timelineWaiting'), at: railStamp(post.updatedAt), tone: 'done' })
    events.push({ key: 'goesOut', label: tp('timelineGoesOut', { platform: platformName }), at: railStamp(waitingAt), tone: 'future' })
  } else if (status === 'failed') {
    events.push({
      key: 'failed',
      label: t('timelineFailed', { platform: platformName }),
      sub: rawError?.statusCode ? t('timelineFailedMetaCode', { code: rawError.statusCode }) : t('timelineFailedMeta'),
      at: railStamp(post.scheduledFor),
      tone: 'failed',
    })
  }

  // ── Details table ─────────────────────────────────────────────────────────
  const kindShort = tp(`kindShort.${kind}`)
  const via = post.createdVia ? tp(`createdVia.${post.createdVia}`) : null
  const created = toDate(post.createdAt)
  const detailRows: Array<{ key: string; label: string; value: React.ReactNode }> = [
    { key: 'account', label: tp('detail.account'), value: handle || '—' },
    { key: 'network', label: tp('detail.network'), value: `${platformName} · ${kindShort}` },
    ...(status === 'published' ? [{ key: 'published', label: tp('detail.published'), value: longWhen(post.publishedAt || post.scheduledFor) }]
      : status === 'scheduled' || (status === 'pending_approval' && !askedNow) ? [{ key: 'scheduled', label: tp('detail.scheduled'), value: longWhen(post.scheduledFor) }]
      : status === 'failed' ? [{ key: 'due', label: tp('detail.wasDue'), value: longWhen(post.scheduledFor) }]
      : status === 'draft' && proposal !== 'none' ? [{ key: 'proposed', label: tp('detail.proposed'), value: longWhen(post.scheduledFor) }]
      : []),
    {
      key: 'created',
      label: tp('detail.created'),
      value: created
        ? [`${created.toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short' })}, ${clock(created)}`, via].filter(Boolean).join(' · ')
        : '—',
    },
    {
      key: 'id',
      label: tp('detail.postId'),
      value: (
        <span className="flex items-center gap-2 min-w-0">
          <span className="font-mono text-[12.5px] truncate">{post.id}</span>
          <button
            type="button"
            onClick={() => void copyText(post.id, tp('idCopied'))}
            aria-label={tp('copyId')}
            className="shrink-0 text-ink-muted hover:text-ink"
          >
            <Copy className="w-3.5 h-3.5" />
          </button>
        </span>
      ),
    },
  ]

  // ── Goes out ──────────────────────────────────────────────────────────────
  const goesOutAt = toDate(post.scheduledFor)
  const left = goesOutAt ? countdown(goesOutAt, now) : null
  const otherScheduled = versions.filter((v) => v.id !== post.id && (detailsStatus(v) === 'scheduled' || detailsStatus(v) === 'pending_approval'))
  const othersLine =
    otherScheduled.length > 0
      ? tp('othersGoOut', {
          count: otherScheduled.length,
          platforms: formatList(locale, otherScheduled.map((v) => labels[v.id] ?? getPlatformDisplayName(v.platform || ''))),
          times: formatList(locale, otherScheduled.map((v) => (toDate(v.scheduledFor) ? clock(toDate(v.scheduledFor)!) : '—'))),
        })
      : null

  const showGoesOut = (status === 'scheduled' || status === 'pending_approval') && !!goesOutAt
  const otherVersionPlatforms = versions.filter((v) => v.id !== post.id).map((v) => v.platform || '').filter(Boolean)

  const firstCommentCard = firstComment && (
    <div className="flex flex-col gap-2.5 px-3.5 py-3 bg-white border border-rule rounded-[6px]">
      <p className="font-sans text-[13.5px] leading-[1.5] text-ink whitespace-pre-wrap break-words">{firstComment}</p>
      <FirstCommentNote state={firstCommentState} published={isPublished} reconnectHref={firstCommentReconnectHref} />
    </div>
  )

  return (
    <PageShell bleed>
      <div className="flex-1 min-h-0 overflow-auto">
        <div className="mx-auto w-full max-w-[1200px] px-4 sm:px-6 md:px-7 pt-4 lg:pt-6 pb-28 lg:pb-12 flex flex-col gap-5 lg:gap-6">
          {/* Mobile top row */}
          <div className="lg:hidden flex items-center justify-between">
            <Link href={backHref} className="flex items-center gap-1 font-sans text-[14px] font-medium text-ink">
              <ChevronLeft className="w-4 h-4" />
              {backLabel}
            </Link>
            {(hasMenu || canDelete) && menu}
          </div>

          {/* Header */}
          <header className="flex flex-col gap-3">
            <nav className="hidden lg:flex items-center gap-2 font-sans text-[13px] text-ink-soft" aria-label={tp('breadcrumb')}>
              <Link href={backHref} className="flex items-center gap-1.5 hover:text-ink">
                <ArrowLeft className="w-3.5 h-3.5" />
                {backLabel}
              </Link>
              <span className="text-ink-muted">/</span>
              <span className="truncate max-w-[480px] text-ink">{title}</span>
            </nav>
            <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3 lg:gap-6">
              <div className="min-w-0 flex flex-col gap-2">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                  <h1 className="font-ibm-plex font-light text-[24px] lg:text-[28px] leading-[1.15] tracking-[-0.01em] text-ink break-words">
                    {title}
                  </h1>
                  <span className={cn('inline-flex items-center gap-1.5 h-6 px-2 rounded-[4px] font-sans text-[12.5px] font-medium', chip.cls)}>
                    <chip.icon className="w-3.5 h-3.5" />
                    {t(chip.key)}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-sans text-[13px] text-ink-soft">
                  <span className="flex items-center gap-1.5 text-ink font-medium">
                    {logo && (
                      <Image src={logo} alt="" width={13} height={13} className="w-[13px] h-[13px] object-contain" />
                    )}
                    {handle || t('noPlatforms')}
                  </span>
                  {platformName && (
                    <>
                      <span className="text-ink-muted">·</span>
                      <span>{tp(`kind.${kind}`, { platform: platformName })}</span>
                    </>
                  )}
                  {whenLine && (
                    <>
                      <span className="text-ink-muted">·</span>
                      <span className={cn(status === 'failed' && !waitingAt && 'text-danger')}>{whenLine}</span>
                    </>
                  )}
                  {madeWith && (
                    <>
                      <span className="text-ink-muted">·</span>
                      <span className="flex items-center gap-1.5">
                        <span className="w-3.5 h-3.5 flex items-center justify-center rounded-[3px] bg-flame-tint">
                          <Sparkles className="w-2.5 h-2.5 text-flame" />
                        </span>
                        {madeWith}
                      </span>
                    </>
                  )}
                </div>
              </div>
              <div className="hidden lg:flex flex-wrap items-center justify-end gap-2 shrink-0">
                {canDecide && (
                  <ApprovalButtons
                    onApprove={() => approve(post)}
                    onRequestChanges={() => setApprovalPanel('changes')}
                    approving={approving === 'approve'}
                  />
                )}
                {shown.map((a) => renderAction(a))}
                {hasMenu && menu}
              </div>
            </div>
          </header>

          {post.platform === 'youtube' && <YouTubeConsentNote post={post} workspaceId={workspaceId} />}

          {canDecide && approvalPanel && (
            <ApprovalPanel
              post={post}
              mode={approvalPanel}
              onClose={() => setApprovalPanel(null)}
              onDecided={afterDecision}
              className="border border-rule rounded-[6px] bg-white"
            />
          )}

          {/* Versions */}
          <div className="hidden lg:block">
            <VersionsStrip workspaceId={workspaceId} origin={origin} current={post} versions={versions} accounts={accounts} variant="tabs" />
          </div>
          <div className="lg:hidden">
            <VersionsStrip workspaceId={workspaceId} origin={origin} current={post} versions={versions} accounts={accounts} variant="chips" />
          </div>

          {/* Body: two columns from lg (the post and what people said on the
              left, when it goes out and how it did in the rail); one,
              ordered by the `order-*` classes, on a phone. */}
          <div className="flex flex-col gap-6 lg:grid lg:grid-cols-[minmax(0,1fr)_384px] lg:items-start lg:gap-7">
            <div className="contents lg:flex lg:flex-col lg:gap-7 lg:min-w-0">
              {failKind && rawError && (
                <div className="order-1 lg:order-none">
                  <FailureCard
                    kind={failKind}
                    waitingUntil={waitingAt ? when(waitingAt) : null}
                    waitingKind={waiting?.kind ?? null}
                    platformName={platformName}
                    advice={usefulAdvice(rawError)}
                    canEdit={canEdit && isBoundPlatform}
                    retrying={retrying}
                    onRetry={() => void handleRetry()}
                    onEdit={goEdit}
                    onReschedule={goSchedule}
                    onReconnect={goConnections}
                    helpHref={platform ? postFailureHelpPath(platform, rawError) : null}
                    technical={[
                      [rawError.statusCode ? `HTTP ${rawError.statusCode}` : null, platformName].filter(Boolean).join(' · '),
                      errorDetails?.errorMessage || rawError.errorMessage,
                    ].filter(Boolean)}
                  />
                </div>
              )}

              <section className="order-2 lg:order-none flex flex-col gap-3">
                <div className="hidden lg:block">
                  <SectionTitle meta={limit ? t('charactersOf', { count: charCount, limit }) : t('charactersCount', { count: charCount })}>
                    {t('postLabel')}
                  </SectionTitle>
                </div>
                <PostCard
                  platform={platform}
                  name={account?.accountHandle?.replace(/^@/, '') || account?.accountName || platformName}
                  subtitle={subtitle}
                  avatarUrl={account?.profileImageUrl ?? null}
                  text={text}
                  mediaUrls={mediaUrls}
                  onOpenMedia={(i) => setPreviewIndex(i)}
                >
                  {(post.content.hashtags?.length || post.content.mentions?.length) ? (
                    <p className="font-sans text-[13px] text-ink-soft break-words">
                      {[...(post.content.hashtags ?? []).map((h) => `#${h}`), ...(post.content.mentions ?? []).map((m) => `@${m}`)].join(' ')}
                    </p>
                  ) : null}
                  {collaborators.length > 0 && (
                    <p className="font-sans text-[13px] text-ink-soft break-words" data-testid="post-collaborators">
                      {t('collaborators', { names: formatList(locale, collaborators.map((c) => `@${c}`)) })}
                    </p>
                  )}
                  {aiLabel && (
                    <p className="font-sans text-[13px] text-ink-soft" data-testid="post-ai-label">
                      {t('instagramAiLabel')}
                    </p>
                  )}
                  {isPublished && isBoundPlatform && canEditLive(platform) && (
                    <LiveEditPanel postId={post.id} platform={platform} platformName={platformName} text={text} user={user} onSaved={reload} />
                  )}
                  {isPublished && isBoundPlatform && platform === 'youtube' && (
                    <YouTubeLiveEditPanel postId={post.id} workspaceId={workspaceId} description={text} user={user} onSaved={reload} />
                  )}
                  {firstComment && (
                    <div className="lg:hidden flex flex-col gap-1.5 pt-3 border-t border-rule">
                      <span className="font-mono text-[10px] uppercase tracking-[0.1em] text-ink-muted">
                        {[t('firstComment'), firstCommentState?.status === 'posted' ? tp('firstCommentPostedShort') : null].filter(Boolean).join(' · ')}
                      </span>
                      <p className="font-sans text-[13px] leading-[1.5] text-ink-soft whitespace-pre-wrap break-words">{firstComment}</p>
                      {firstCommentReconnectHref && (
                        <FirstCommentNote state={firstCommentState} published={isPublished} reconnectHref={firstCommentReconnectHref} />
                      )}
                    </div>
                  )}
                </PostCard>
              </section>

              {firstCommentCard && (
                <section className="order-2 hidden lg:flex lg:order-none flex-col gap-3">
                  <SectionTitle>{t('firstComment')}</SectionTitle>
                  {firstCommentCard}
                </section>
              )}

              {isPublished && (
                <div className="order-4 lg:order-none">
                  <WhereItDidBest workspaceId={workspaceId} current={post} versions={versions} accounts={accounts} />
                </div>
              )}

              {isPublished && isBoundPlatform && platform && (
                <div className="order-5 lg:order-none">
                  <CommentsPanel
                    postId={post.id}
                    platform={platform}
                    platformName={platformName}
                    accountName={account ? accountLabel(account) : null}
                    user={user}
                    onReconnect={goConnections}
                    total={cells.comments.value}
                    openUrl={publishedLink?.kind === 'post' ? publishedLink.url : null}
                    replyControl={platform === 'threads' ? replyControlFor(post.platformMetadata, post.accountId) ?? 'everyone' : null}
                  />
                </div>
              )}

              {rawError && user?.email && (
                <section className="order-[10] lg:order-none flex flex-col gap-3">
                  <SectionTitle>{t('ifItFailsAgain')}</SectionTitle>
                  <div className="flex flex-col gap-3 px-4 py-3.5 bg-white border border-rule rounded-[6px]">
                    <p className="font-sans text-[13px] leading-[1.5] text-ink-soft">{t('ifItFailsAgainBody')}</p>
                    <SupportNote
                      inline
                      name={user.displayName || user.email.split('@')[0]}
                      email={user.email}
                      subject={t('supportSubject', { platform: platformName })}
                      details={t('supportDetails', { postId: post.id, platform: platformName, workspaceId, error: rawError.errorMessage })}
                    />
                  </div>
                </section>
              )}
            </div>

            <div className="contents lg:flex lg:flex-col lg:gap-6 lg:min-w-0">
              {isPublished && (
                <div className="order-3 lg:order-none empty:hidden">
                  <SecondNetworkOffer workspaceId={workspaceId} current={post} versions={versions} user={user} />
                </div>
              )}

              {showGoesOut && goesOutAt && (
                <section className="order-3 lg:order-none flex flex-col gap-3">
                  <SectionTitle>{tp('goesOut')}</SectionTitle>
                  <div className="flex flex-col bg-white border border-rule rounded-[6px] overflow-hidden">
                    <div className="flex flex-col gap-3 px-5 py-4">
                      <div className="flex flex-col gap-1.5 min-w-0">
                        <span className="font-mono text-[10.5px] uppercase tracking-[0.1em] text-ink-muted">
                          {askedNow
                            ? tp('onceApproved')
                            : `${goesOutAt.toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short' })} · ${zone(goesOutAt)}`}
                        </span>
                        {!askedNow && (
                          <span className="flex flex-wrap items-center gap-3">
                            <span className="font-ibm-plex font-light text-[34px] leading-none text-ink tabular-nums">
                              {relativeDay(goesOutAt, now)
                                ? `${tp(`dayTitle.${relativeDay(goesOutAt, now)}`)}, ${clock(goesOutAt)}`
                                : `${goesOutAt.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'short' })}, ${clock(goesOutAt)}`}
                            </span>
                            {left && (
                              <span className="px-1.5 py-0.5 bg-band border border-rule rounded-[3px] font-mono text-[10.5px] uppercase text-ink tabular-nums">
                                {left.days > 0 ? tp('inDays', { days: left.days, hours: left.hours }) : tp('inHours', { hours: left.hours, minutes: left.minutes })}
                              </span>
                            )}
                          </span>
                        )}
                        {othersLine && <span className="font-sans text-[13px] text-ink-soft">{othersLine}</span>}
                      </div>
                      {status === 'scheduled' && (
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button type="button" onClick={() => void handleUnschedule()} disabled={busy !== null} className={flatButtonClass()}>
                            <Undo2 className="w-3.5 h-3.5" />
                            {busy === 'unschedule' ? tp('movingToDraft') : tp('moveToDraft')}
                          </button>
                          <button type="button" onClick={() => setRescheduling(true)} className={flatButtonClass()}>
                            <CalendarDays className="w-3.5 h-3.5" />
                            {t('reschedule')}
                          </button>
                        </div>
                      )}
                    </div>
                    {isBoundPlatform && (
                      <ReadinessChecklist
                        post={post}
                        platform={platform}
                        platformName={platformName}
                        account={account}
                        firstComment={firstComment}
                        user={user}
                        workspaceId={workspaceId}
                      />
                    )}
                  </div>
                </section>
              )}

              {status === 'draft' && (
                <section className="order-3 lg:order-none flex flex-col gap-3">
                  <SectionTitle>{tp('goesOut')}</SectionTitle>
                  <div className="flex flex-col gap-1.5 px-5 py-4 bg-white border border-rule rounded-[6px]">
                    <p className="font-sans text-[13.5px] font-medium text-ink">{tp('draftTitle')}</p>
                    <p className="font-sans text-[13px] leading-[1.55] text-ink-soft">
                      {proposal === 'passed' ? t('proposalPassed') : proposal === 'none' ? tp('draftBody') : tp('draftProposed', { when: longWhen(post.scheduledFor) ?? '' })}
                    </p>
                  </div>
                </section>
              )}

              {isPublished ? (
                <div className="order-4 lg:order-none flex flex-col gap-6">
                  <section className="flex flex-col gap-3">
                    <SectionTitle meta={syncedLine || null}>{t('performance')}</SectionTitle>
                    {metricsEntry ? (
                      <PerformanceSection
                        cells={cells}
                        platformName={platformName}
                        usual={performance?.usual ?? null}
                        peers={performance?.peers ?? 0}
                        series={performance?.series ?? null}
                        age={ageInDays(toDate(post.publishedAt), now)}
                      />
                    ) : (
                      <EmptyCard title={tp('nothingYetTitle')} body={t('metricsComingSoon')} />
                    )}
                  </section>
                </div>
              ) : status !== 'failed' && status !== 'unknown' ? (
                <section className="order-4 lg:order-none flex flex-col gap-3">
                  <SectionTitle>{tp('performanceAndComments')}</SectionTitle>
                  <EmptyCard
                    title={tp('nothingYetTitle')}
                    body={
                      goesOutAt && status !== 'draft' && !askedNow
                        ? tp('nothingYetBody', { time: clock(goesOutAt), platform: platformName })
                        : tp('nothingYetBodyNoTime', { platform: platformName })
                    }
                  />
                </section>
              ) : null}

              <Fold
                className="order-7 lg:order-none"
                title={status === 'failed' && !waitingAt ? t('whatHappened') : t('timeline')}
                summary={whenLine}
              >
                <Timeline events={events} />
              </Fold>

              {isBoundPlatform && status !== 'failed' && recurrenceAllowedOn(platform) && (
                <Fold className="order-9 lg:order-none" title={tp('sendAgain')} summary={tp('sendAgainSummary')}>
                  <div className="px-3.5 py-3.5 bg-white border border-rule rounded-[6px]">
                    <RecurrencePanel postId={post.id} postStatus={String(post.status ?? '')} platform={platform} user={user} />
                  </div>
                </Fold>
              )}

              <Fold
                className="order-8 lg:order-none"
                title={tp('details')}
                summary={created && via ? tp('createdSummary', { via }) : null}
              >
                <dl className="flex flex-col bg-white border border-rule rounded-[6px] overflow-hidden">
                  {detailRows.map((row) => (
                    <div key={row.key} className="flex items-center gap-3 px-3.5 py-2 border-b border-rule last:border-b-0">
                      <dt className="w-[92px] shrink-0 font-mono text-[10px] uppercase tracking-[0.08em] text-ink-muted">{row.label}</dt>
                      <dd className="flex-1 min-w-0 font-sans text-[13px] text-ink truncate">{row.value ?? '—'}</dd>
                    </div>
                  ))}
                </dl>
              </Fold>
            </div>
          </div>
        </div>

        {/* Phone: the two actions that matter, pinned to the bottom. */}
        {(shown.length > 0 || canDecide) && (
          <div className="lg:hidden sticky bottom-0 z-10 flex items-center gap-2 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] bg-paper border-t border-rule">
            {canDecide ? (
              <ApprovalButtons
                className="flex-1 [&>button]:flex-1"
                onApprove={() => approve(post)}
                onRequestChanges={() => setApprovalPanel('changes')}
                approving={approving === 'approve'}
              />
            ) : (
              shown.filter((a) => a.key !== 'view').slice(-2).map((a) => renderAction(a, 'flex-1 h-10'))
            )}
          </div>
        )}
      </div>

      {previewIndex !== null && mediaUrls.length > 0 && (
        <MediaPreviewDialog
          mediaUrls={mediaUrls}
          initialIndex={Math.min(previewIndex, mediaUrls.length - 1)}
          open
          onOpenChange={(o) => !o && setPreviewIndex(null)}
        />
      )}
      <SchedulePostModal post={post} versions={sendSet} open={rescheduling} onOpenChange={setRescheduling} onScheduleComplete={reload} />
      <AlertDialog open={confirmPublish} onOpenChange={setConfirmPublish}>
        <AlertDialogContent className="p-0 gap-0 bg-white border border-rule rounded-[8px] shadow-[0_12px_32px_-12px_rgba(20,18,15,0.25)] sm:max-w-[452px] overflow-hidden">
          <div className="flex flex-col gap-4 px-6 pt-6 pb-5">
            <AlertDialogTitle className="font-ibm-plex font-light text-[22px] leading-tight text-ink">
              {tp('publishVersionsTitle', { count: publishSet.length })}
            </AlertDialogTitle>
            <AlertDialogDescription className="font-sans text-[14px] leading-[1.55] text-ink-soft">
              {tp('publishVersionsBody', { count: publishSet.length, networks: formatList(locale, publishSet.map(labelOf)) })}
            </AlertDialogDescription>
          </div>
          <div className="flex items-center justify-end gap-2 px-6 py-3.5 bg-band border-t border-rule">
            <button type="button" onClick={() => setConfirmPublish(false)} className={flatButtonClass()}>
              {tp('publishVersionsCancel')}
            </button>
            <button type="button" onClick={() => void handlePublishNow()} disabled={busy !== null} className={flatButtonClass('primary', 'sm')}>
              <Send className="w-3.5 h-3.5" />
              {tp('publishNow')}
            </button>
          </div>
        </AlertDialogContent>
      </AlertDialog>
      <DeletePostConfirmationDialog
        open={showDelete}
        onOpenChange={setShowDelete}
        onConfirm={handleDelete}
        isDeleting={deleting}
        post={post}
        otherVersions={otherVersionPlatforms}
      />
    </PageShell>
  )
}

function EmptyCard({ title, body }: { title: string; body: string }) {
  return (
    <div className="flex flex-col gap-1.5 px-5 py-4 bg-white border border-rule rounded-[6px]">
      <span className="flex items-center gap-2 font-sans text-[13.5px] font-medium text-ink">
        <BarChart3 className="w-3.5 h-3.5 text-ink-muted" />
        {title}
      </span>
      <p className="font-sans text-[13px] leading-[1.55] text-ink-soft">{body}</p>
    </div>
  )
}
