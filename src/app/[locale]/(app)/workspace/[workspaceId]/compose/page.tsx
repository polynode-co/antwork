'use client'

import { isStorageDownloadUrl } from '@/lib/media/storage-origin'
import React, { useState, useEffect, useCallback, useMemo } from 'react'
import { ApiResponseError, apiResponseError, reportClientFailure } from '@/lib/client-failure';
import { isStorageLimitError, showStorageLimitToast } from '@/lib/media/storage-limit-client';
import { reportHandledError } from '@/lib/error-reporting';
import { useParams, useRouter, useSearchParams } from 'next/navigation'
import { useWorkspace } from '@/contexts/workspace-context'
import { useAuth } from '@/components/auth/auth-context'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { MediaFile } from '@/components/ui/media-upload'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import { DatabaseService } from '@/services/database-service'
import { auth as firebaseAuth } from '@/lib/firebase'
import { fitImageForUpload } from '@/lib/media/fit-image-upload'
import { StorageService } from '@/services/storage-service'
import { resolveVideoDurationForUpload } from '@/lib/media/video-duration-probe'
import { whileUploading } from '@/lib/media/upload-leave-guard'
import { accountsMissingRequiredText } from '@/lib/posts/text-requirement'
import { ScheduledPost, UserTag } from '@/types/database'
import { mergeUserTags } from '@/lib/posts/user-tags'
import { toast } from 'sonner'
import { usePublishFollower } from '@/components/posts/use-publish-follower'
import { sayAlreadyPublished } from '@/components/posts/shared/already-published-toast'
import { POST_ALREADY_PUBLISHED } from '@/lib/posts/already-published'
import { showAwaitingSendToast } from '@/components/posts/shared/awaiting-send-toast'
import { offerAutopilotAfterFirstPublish } from '@/components/routines/autopilot-offer-toast'
import { tiktokProfileUrl } from '@/lib/platforms/tiktok/post-url'
import { shortPlatformName } from '@/lib/posts/publish-outcome'
import { ChevronRight, Save, X } from 'lucide-react'
import { ComposePostsSidebar } from '@/components/workspace/compose/compose-posts-sidebar'
import {
  campaignSiblings,
  cloneSources,
  draftsRetiredBySend,
  loadedSetIsScheduled,
  publishNowTime,
  hydrateCampaign,
  planCampaignSave,
  addedTargetsBody,
  storedTextsOf,
  type CampaignEdit,
} from '@/components/workspace/compose/campaign-targets'
import { composerTextOf } from '@/components/workspace/compose/draft-text'
import {
  buildTargetDraftPayload,
  campaignPlatformMetadata,
  mediaForCanvasPush,
} from '@/components/workspace/compose/draft-payload'
import {
  createDraftSaver,
  newDraftRequestId,
  toWireDraft,
  type AwaitingSendNotice,
  type DraftSaveResult,
  type DraftSaverStatus,
} from '@/components/workspace/compose/draft-saver'
import {
  liveReadiness,
  recordAnswer,
  recordSavedReadiness,
  type AnswerBook,
} from '@/components/workspace/compose/server-readiness'
import { createPostChecker } from '@/components/workspace/compose/post-checker'
import { blocksInPlaceSave, saveScheduledEdit } from '@/components/workspace/compose/scheduled-edit'
import { selectionForLoadedPost } from '@/components/workspace/compose/loaded-selection'
import { ComposeCanvas } from '@/components/workspace/compose-canvas'
import { AiDraftingHint } from '@/components/workspace/compose/ai-drafting-hint'
import { accountsForYouTubePage, videoOf, withoutHandedOver } from '@/components/workspace/compose/youtube-handover'
import { youtubeApi } from '@/components/youtube/youtube-api'
import { FailedPostNotice, LoadingPostNotice, WaitingPostNotice } from '@/components/workspace/compose/post-notices'
import { failureAdviceOf, failureHelpOf } from '@/lib/posts/failure-advice'
import { waitingUntil } from '@/lib/posts/our-side-failure'
import { usePostEditor, type GoogleBusinessCtaConfig } from '@/hooks/use-post-editor'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { raisedButtonClass } from '@/components/ui/raised-button'
import { useTranslations } from 'next-intl'
import { activation, trackEvent } from '@/lib/analytics'
import { EVENTS } from '@/lib/events'
import { readComposeFocus, withoutComposeFocus, type ComposeFocus, type ComposeFocusRequest } from '@/lib/compose/compose-focus'
import { accountForTarget, composeTargetFromSearch, withoutComposeTarget } from '@/lib/compose/compose-target'
import type { TikTokPostConfig } from '@/lib/platforms/tiktok/creator-info'
import { flatButtonClass } from '@/components/ui/flat-button'
import { cn } from '@/lib/utils'
import { Link } from '@/i18n/routing'
import { FirstRunBanner } from '@/components/onboarding/first-run-guide'
import { billingHref } from '@/lib/billing/billing-link'
import { POST_ORIGIN_PARAM, parsePostOrigin, postOriginHref, postOriginLabelKey, withPostOrigin } from '@/lib/posts/post-origin'
import { usePostsListHref } from '@/components/posts/shared/posts-view'
import { replacementToOpen, type ReplacementPost } from '@/lib/posts/replaced-posts'
import { holdsUnsavedNewPost, latestUpdatedMs, reuseOpenAction, snapshotPostIds, snapshotRestorableAsNewPost, snapshotStandsInForPost } from '@/lib/compose/local-snapshot'
import { composeDayFromSearch, isPastSchedule, toDateInputValue, withoutComposeDay } from '@/lib/compose/schedule-time'
import { draftSavableTargets, loadedStatusOf, postIdInUrl, readPostStatuses, type LoadedPostStatus, type ServerPostStatuses } from '@/lib/compose/loaded-post'

/**
 * How long a post opened by link waits for the workspace list, which holds its
 * other versions, before it opens on its own.
 */
const VERSIONS_LIST_GRACE_MS = 3000

/** A post's stored document, read straight from the database (`readPostStatuses`). */
async function readStoredPost(postId: string) {
  const snapshot = await DatabaseService.getDoc(`posts/${postId}`)
  return snapshot.exists() ? snapshot.data() : null
}

/** The per-target result array `/api/posts/create` answers with. */
interface CreatePostResponse {
  campaignId?: string
  posts?: Array<{
    accountId: string | null
    platform: string | null
    postId?: string
    status: 'queued' | 'rejected' | 'failed'
    /** Queued for approval (Agency): no task yet, so there is no outcome to watch. */
    pendingApproval?: true
    /** Near-duplicates on the same account from the last 30 days (`findSimilarRecent`). */
    similarRecent?: Array<{ postId: string; status: string; at: string | null; similarity: number }>
  }>
}

/**
 * One `post_created` per post, not per action.
 *
 * `post_scheduled` and `post_published` are emitted by the server, once per
 * post document. If this stayed one event per button press, a fan-out to four
 * accounts would read `1 created -> 4 scheduled -> 4 published` and the funnel
 * would show more scheduled posts than created ones.
 *
 * It also fixes the `platform` property, which used to resolve
 * `selectedPlatforms[0]` and would silently report only the first target.
 */
function emitPostCreated(
  result: CreatePostResponse,
  status: 'scheduled' | 'published',
  mediaCount: number,
) {
  const queued = (result.posts ?? []).filter(p => p.status === 'queued')
  if (queued.length === 0) {
    // No per-target detail to report — still emit, so the funnel's first step
    // never goes missing on a response shape we didn't expect.
    activation.postCreated({ status, via: 'web', platform: 'unknown', media_count: mediaCount })
    return
  }
  for (const post of queued) {
    activation.postCreated({
      status,
      via: 'web',
      platform: post.platform ?? 'unknown',
      media_count: mediaCount,
      campaign_id: result.campaignId ?? null,
      campaign_size: queued.length,
    })
  }
}

/** The account's own name for a result line; falls back to nothing rather than an ID. */
function accountLabel(accountId: string | null, accounts: Array<{ id: string; accountName?: string; accountHandle?: string; platform: string }>): string {
  if (!accountId) return ''
  const account = accounts.find(a => a.id === accountId)
  if (!account) return ''
  return account.accountHandle || account.accountName || account.platform
}

/**
 * Why a save was refused, in the server's words (`invalid_thread`: "X: a link
 * may appear in only one post of a thread"), for the toast under "Failed to
 * save draft". Nothing for a network or unexpected failure, which has no
 * sentence written for the user.
 */
function saveRefusalReason(error: unknown): string | undefined {
  return error instanceof ApiResponseError && error.status < 500 ? error.serverMessage : undefined
}

/**
 * Drops the Calendar's `?date=` once the composer no longer holds that day: the
 * person picked another day or mode, or the composer started over. A reload
 * then keeps what they did instead of opening on that day again.
 */
function dropDayFromUrl() {
  const cleared = withoutComposeDay(window.location.href)
  if (cleared) window.history.replaceState({}, '', cleared)
}

export default function ComposePage() {
  const params = useParams()
  const searchParams = useSearchParams()
  const workspaceId = params.workspaceId as string
  const { user, access } = useAuth()

  const tToasts = useTranslations('compose.toasts')
  const tStorage = useTranslations('media.storage')
  const tOutcome = useTranslations('compose.toasts.outcome')
  const tAlreadyPublished = useTranslations('posts.alreadyPublished')
  const tAutopilotOffer = useTranslations('compose.toasts.autopilotOffer')
  const tSecondNetworkOffer = useTranslations('compose.toasts.secondNetworkOffer')
  const router = useRouter()
  // Follows a Post now to its outcome and reads the posts again when it lands.
  const followPublish = usePublishFollower(workspaceId)
  const tUnsaved = useTranslations('compose.unsavedChanges')
  const tCompose = useTranslations('compose.editor')
  const tActions = useTranslations('compose.actions')
  // `?from=`: the page the post was opened from (`post-origin.ts`). The
  // breadcrumb starts there and its Post details step keeps it, so after a
  // save the way back lands on that page (a Calendar week or month included).
  const origin = parsePostOrigin(searchParams.get(POST_ORIGIN_PARAM))
  const postsHref = usePostsListHref(workspaceId)
  const originHref = postOriginHref(origin, workspaceId, postsHref)
  // Each selected account's verdict from the canvas's checks: an in-place save
  // of a scheduled post refuses to start while one fails (`handleUpdateScheduled`).
  const platformValidationsRef = React.useRef<Record<string, boolean>>({})
  const handlePlatformValidationsChange = useCallback((validations: Record<string, boolean>) => {
    platformValidationsRef.current = validations
  }, [])

  const { currentWorkspace, refreshPosts, scheduledPosts } = useWorkspace()
  const { socialAccounts, loading: accountsLoading } = useSocialAccounts()
  // Sidebar removed - always use expanded layout
  const [showPostsSidebar, setShowPostsSidebar] = useState(false)

  // Get workspace-specific posts (same source as posts page)
  const workspacePosts = scheduledPosts.filter(p => p.workspaceId === workspaceId)

  // Storage key for compose state persistence
  const composeStateKey = `compose-state-${workspaceId}`
  // `updatedAt` (ms) of the saved post the composer's state was loaded from,
  // moved forward by this composer's own saves; stored with the snapshot.
  const baseUpdatedAtRef = React.useRef<number | null>(null)
  // The first autosave after mount or a load records the state as loaded
  // instead of writing it (`savePersistedState`).
  const snapshotBaselinePendingRef = React.useRef(true)
  const lastSnapshotBodyRef = React.useRef<string | null>(null)

  // Load persisted compose state from localStorage
  const loadPersistedState = useCallback(() => {
    if (typeof window === 'undefined') return null
    try {
      const saved = localStorage.getItem(composeStateKey)
      if (saved) {
        const parsed = JSON.parse(saved)
        // Only restore if it's recent (within last 24 hours)
        const savedTime = parsed.timestamp || 0
        const now = Date.now()
        if (now - savedTime < 24 * 60 * 60 * 1000) {
          return parsed
        }
      }
    } catch (error) {
      // error-reporting: log-only — unreadable or malformed persisted state
      // returns null below, which the caller treats as "start a fresh compose".
      console.error('Error loading persisted compose state:', error)
    }
    return null
  }, [composeStateKey])

  // Save compose state to localStorage
  const savePersistedState = useCallback((state: {
    content: string
    mediaFiles: MediaFile[]
    workspaceMediaUrls: string[]
    selectedPlatforms: string[]
    publishMode: 'now' | 'schedule'
    scheduledDate: string
    scheduledTime: string
    pinterestBoardIds?: Record<string, string>
    pinterestPinTitles?: Record<string, string>
    pinterestLinks?: Record<string, string>
    tiktokConfigs?: Record<string, TikTokPostConfig>
    instagramReelConfigs?: Record<string, { postToGrid?: boolean }>
    instagramFacebookPostConfigs?: Record<string, { publishType?: 'timeline' | 'story' | 'reel' }>
    youtubeConfigs?: Record<string, { privacyStatus?: string }>
    slackChannels?: Record<string, { id: string; name: string }>
    firstComments?: Record<string, string>
    threadParts?: Record<string, string[]>
    googleBusinessCtas?: Record<string, GoogleBusinessCtaConfig>
    replyControls?: Record<string, string>
    topicTags?: Record<string, string>
    forkedTexts?: Record<string, string>
    // LinkedIn mention chips. Without these a reload kept the "@Acme" text and
    // lost the URN behind it, so the post went out as plain text.
    userTags?: UserTag[]
  }, identity: { draftId: string | null; postIds: string[] }) => {
    if (typeof window === 'undefined') return
    try {
      // Convert MediaFile objects to a serializable format
      const serializableMediaFiles = state.mediaFiles.map(file => ({
        preview: file.preview,
        firebaseUrl: file.firebaseUrl,
        type: file.type,
        // Don't store File objects, just metadata
        fileName: file.file?.name || '',
        fileSize: file.file?.size || 0,
        fileType: file.file?.type || ''
      }))
      
      const snapshot = {
        ...state,
        mediaFiles: serializableMediaFiles,
        draftId: identity.draftId, // Track which draft this state belongs to, if any
        // Every saved post this state edits; `[]` is a new post never saved,
        // the only kind a New post restores (`snapshotRestorableAsNewPost`).
        postIds: identity.postIds,
        // The saved version this copy was edited on top of (#2990,
        // `snapshotStandsInForPost`).
        baseUpdatedAt: identity.postIds.length > 0 ? baseUpdatedAtRef.current : null,
      }
      const body = JSON.stringify(snapshot)
      // Opening a post or leaving the composer untouched writes nothing: the
      // first state after a load is its baseline, and only a change from what
      // was last written is stamped, so the 24h expiry counts from the last
      // real edit instead of the last visit.
      if (snapshotBaselinePendingRef.current) {
        snapshotBaselinePendingRef.current = false
        lastSnapshotBodyRef.current = body
        return
      }
      if (body === lastSnapshotBodyRef.current) return
      lastSnapshotBodyRef.current = body
      localStorage.setItem(composeStateKey, JSON.stringify({ ...snapshot, timestamp: Date.now() }))
    } catch (error) {
      // error-reporting: log-only — localStorage may be full or blocked; the
      // editor keeps working, it just will not restore after a reload.
      console.error('Error saving persisted compose state:', error)
    }
  }, [composeStateKey])

  // Clear persisted compose state
  const clearPersistedState = useCallback(() => {
    if (typeof window === 'undefined') return
    lastSnapshotBodyRef.current = null
    try {
      localStorage.removeItem(composeStateKey)
    } catch (error) {
      // error-reporting: log-only — clearing a cache that is already unreadable.
      console.error('Error clearing persisted compose state:', error)
    }
  }, [composeStateKey])

  // Type for persisted media file structure
  type PersistedMediaFile = {
    preview?: string
    firebaseUrl?: string
    type: 'image' | 'video' | 'pdf' | 'other'
    fileName?: string
    fileSize?: number
    fileType?: string
  }

  // Initialize state from localStorage or defaults. Only a new post's own
  // snapshot: an opened post restores its copy in `performLoadDraft`, and a
  // copy of an existing post never opens as New post (`snapshotRestorableAsNewPost`).
  const [persistedState] = useState(() => {
    if (typeof window === 'undefined') return null
    if (new URLSearchParams(window.location.search).get('postId')) return null
    const snapshot = loadPersistedState()
    return snapshotRestorableAsNewPost(snapshot) ? snapshot : null
  })
  const [content, _setContent] = useState(persistedState?.content || '')

  const [mediaFiles, setMediaFiles] = useState<MediaFile[]>(() => {
    if (!persistedState?.mediaFiles) return []
    // Reconstruct MediaFile objects from persisted data
    // Note: File objects can't be restored, but preview URLs can be used
    return persistedState.mediaFiles.map((file: PersistedMediaFile) => ({
      file: new File([], file.fileName || 'media', { type: file.fileType }),
      preview: file.preview || file.firebaseUrl,
      type: file.type || 'image',
      firebaseUrl: file.firebaseUrl
    }))
  })
  const [selectedPlatforms, setSelectedPlatforms] = useState<string[]>(persistedState?.selectedPlatforms || [])
  /**
   * Per-account copy, keyed by account ID.
   *
   * The editor holds one shared body; an account only appears here once the
   * user has tailored it away from that body. So the map is both the override
   * and the record of which accounts were deliberately written separately —
   * no extra flag, and nothing new on the post document.
   */
  const [forkedTexts, setForkedTexts] = useState<Record<string, string>>(
    persistedState?.forkedTexts || {}
  )
  // Read inside handleSuccess, which is memoised on the draft rather than on
  // the account list; a ref keeps the result copy naming live accounts without
  // rebuilding the callback on every accounts refresh.
  const socialAccountsRef = React.useRef(socialAccounts)
  socialAccountsRef.current = socialAccounts
  // The day picked on the Calendar (`?date=`, #3693). It wins over a date left
  // from an earlier compose session; that session's time is kept only when it
  // was for this same day (a reload), otherwise the time is the person's to pick.
  const [dayFromCalendar] = useState(() => composeDayFromSearch(searchParams.toString()))
  const [publishMode, setPublishMode] = useState<'now' | 'schedule'>(
    dayFromCalendar ? 'schedule' : persistedState?.publishMode || 'now'
  )
  // The phone preview sheet lives in ComposeCanvas; its button is in this header.
  const [mobilePreviewOpen, setMobilePreviewOpen] = useState(false)
  const [scheduledDate, setScheduledDate] = useState(dayFromCalendar || persistedState?.scheduledDate || '')
  const [scheduledTime, setScheduledTime] = useState(
    !dayFromCalendar || persistedState?.scheduledDate === dayFromCalendar ? persistedState?.scheduledTime || '' : ''
  )
  // Track Firebase URLs from workspace media (managed by ComposeCanvas, not in mediaFiles)
  const [workspaceMediaUrls, setWorkspaceMediaUrls] = useState<string[]>(persistedState?.workspaceMediaUrls || [])
  /**
   * Structured mentions for the whole selection, each naming its platform.
   * Every write scopes them to the target account's platform
   * (`buildTargetDraftPayload` on the client, `createPosts` on the server).
   *
   * The ref moves synchronously: the editor reports a new mention and then the
   * text that contains it in the same tick, and the auto-save that text change
   * triggers must already see the tag.
   */
  const [userTags, setUserTagsState] = useState<UserTag[]>(persistedState?.userTags || [])
  const userTagsRef = React.useRef<UserTag[]>(userTags)
  const setUserTags = useCallback((tags: UserTag[]) => {
    userTagsRef.current = tags
    setUserTagsState(tags)
  }, [])

  // Shared post editor hook (platform configs, brand DNA, AI content, platform tabs)
  const editor = usePostEditor({
    userId: user?.uid,
    socialAccounts,
    initialContent: content,
    initialPlatformConfigs: {
      pinterestBoardIds: persistedState?.pinterestBoardIds || {},
      pinterestPinTitles: persistedState?.pinterestPinTitles || {},
      pinterestLinks: persistedState?.pinterestLinks || {},
      tiktokConfigs: persistedState?.tiktokConfigs || {},
      instagramReelConfigs: persistedState?.instagramReelConfigs || {},
      instagramFacebookPostConfigs: persistedState?.instagramFacebookPostConfigs || {},
      youtubeConfigs: persistedState?.youtubeConfigs || {},
      slackChannels: persistedState?.slackChannels || {},
      firstComments: persistedState?.firstComments || {},
      threadParts: persistedState?.threadParts || {},
      googleBusinessCtas: persistedState?.googleBusinessCtas || {},
      replyControls: persistedState?.replyControls || {},
      topicTags: persistedState?.topicTags || {},
    },
  })

  // Keep compose-page content in sync with editor hook
  // Override setContent to update both local state and editor
  const setContent = useCallback((newContent: string) => {
    _setContent(newContent)
    editor.setContent(newContent)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Sync editor.content -> local content when AI generates content
  useEffect(() => {
    if (editor.content !== content) {
      _setContent(editor.content)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor.content])

  // Destructure commonly used values from editor
  const {
    pinterestBoardIds, handlePinterestBoardChange,
    pinterestPinTitles, handlePinterestPinTitleChange,
    pinterestLinks, handlePinterestLinkChange,
    tiktokConfigs, handleTiktokConfigChange,
    instagramReelConfigs, handleInstagramReelConfigChange,
    instagramFacebookPostConfigs, handleInstagramFacebookPostConfigChange,
    youtubeConfigs, handleYoutubeConfigChange,
    slackChannels, handleSlackChannelChange,
    firstComments, handleFirstCommentChange,
    threadParts, handleThreadPartsChange,
    googleBusinessCtas, handleGoogleBusinessCtaChange,
    replyControls, handleReplyControlChange,
    topicTags, handleTopicTagChange,
    loadPlatformConfigsFromPost, restorePlatformConfigs, buildPlatformMetadata,
  } = editor

  // Track if we've already loaded a post from URL to prevent reloading
  const loadedPostIdRef = React.useRef<string | null>(null)
  // The post the API fallback below last asked for. Each workspace snapshot re-runs
  // the effect while that request is still out, and on 2026-10-21 one iPhone on a
  // dropping connection fired 34 of them in a second, one failure toast each.
  const fetchedPostIdRef = React.useRef<string | null>(null)
  // Store raw platforms from loaded post to re-convert when socialAccounts loads
  const pendingRawPlatformsRef = React.useRef<string[] | null>(null)
  // Same race for the per-account options: `loadPlatformConfigsFromPost` keeps
  // TikTok and X entries only for accounts it can see, so a post opened from a
  // URL before the account list arrives is re-read once it does.
  const pendingConfigPostRef = React.useRef<ScheduledPost | null>(null)
  // `?focus=` from an MCP tool's deep link: which control to open once the
  // post is in the composer (see lib/compose/compose-focus.ts).
  const [focusRequest, setFocusRequest] = useState<ComposeFocusRequest | null>(null)
  // A `?focus=publish` link chose Post now. The draft can load more than once
  // while the workspace settles, and every load would put back the mode it was
  // saved with (Schedule, for a draft with a proposed time), so the choice is
  // held here until the user picks a mode themselves.
  const postNowFromLinkRef = React.useRef(false)
  const focusPlatformRef = React.useRef<string>('unknown')
  // The canvas acted on the focus (or found nothing it could open): drop it
  // from the URL so a reload reopens the post but not the picker, and count
  // the link when something was opened.
  const handleFocusHandled = useCallback((focus: ComposeFocus, opened: boolean) => {
    const cleared = withoutComposeFocus(window.location.href)
    if (cleared) window.history.replaceState({}, '', cleared)
    setFocusRequest(null)
    if (opened) trackEvent(EVENTS.COMPOSE_DEEP_LINK_OPENED, { focus, platform: focusPlatformRef.current })
  }, [])

  // A post opened by link is fetched when it is not in the workspace list yet;
  // without this the composer sat empty, looking like a blank new post.
  const [isLoadingPost, setIsLoadingPost] = useState(false)

  // Load post from URL query parameter if present
  useEffect(() => {
    // The live URL only (`postIdInUrl`): `searchParams` lags a replaceState,
    // and still named a post this page had just sent in place, which then
    // opened again over the cleared composer. It stays a dependency, so a
    // navigation still runs this.
    const { postId: postIdFromUrl, isReuse } = postIdInUrl(window.location.search)

    if (!postIdFromUrl) {
      // Clear ref if no postId in URL
      loadedPostIdRef.current = null
      return
    }

    // Don't reload if we've already loaded this post
    if (loadedPostIdRef.current === postIdFromUrl) return

    // Find the post in workspace posts
    const postToLoad = workspacePosts.find(p => p.id === postIdFromUrl)
    
    const loadPost = (post: ScheduledPost) => {
      // Once per postId, whichever source answers first. On a cold open the
      // workspace list is empty at mount, so the API fallback below goes out,
      // and the list usually lands before it does: the post loaded from the
      // list, then again when the request returned, and that second load took
      // the composer's own fresh snapshot for unsaved edits.
      if (loadedPostIdRef.current === postIdFromUrl) return
      loadedPostIdRef.current = postIdFromUrl

      // `?focus=` stays in the URL until the canvas has acted on it
      // (handleFocusHandled): this page can remount while auth and the
      // workspace settle, and a param stripped on the first mount was lost
      // with that mount's state. A value that means nothing, or one this load
      // will not act on (a reuse, a post that cannot be edited), goes now.
      const focus = readComposeFocus(window.location.search)
      if (focus === 'publish') postNowFromLinkRef.current = true
      const editable = post.status === 'draft' || post.status === 'scheduled' || post.status === 'failed' || post.status === 'pending_approval'
      if (!focus || isReuse || !editable) {
        const cleared = withoutComposeFocus(window.location.href)
        if (cleared) window.history.replaceState({}, '', cleared)
      }
      
      // If reusing, load content from any post status and create a new draft
      if (isReuse) {
        // A new post the user wrote and never saved is asked about, never saved
        // behind their back: that auto-save once wrote a whole copy of the
        // post edited last, and the Duplicate never showed (2026-11-20).
        if (reuseOpenAction({ content, mediaCount: mediaFiles.length, draftId, campaignEdit }) === 'ask') {
          setPendingDraftToLoad(post)
          setIsPendingReuse(true)
          setShowUnsavedChangesDialog(true)
        } else {
          // Load content but don't keep the post ID (will create new draft when saved)
          void performLoadDraft(post, { asClone: true })
          // Remove the postId and reuse params from URL without reloading
          const newUrl = new URL(window.location.href)
          newUrl.searchParams.delete('postId')
          newUrl.searchParams.delete('reuse')
          window.history.replaceState({}, '', newUrl.toString())
        }
      } else {
        // Drafts, scheduled posts and posts held for approval load as they are; a failed one loads
        // editable with what the platform said, so it can be fixed and sent
        // again from the link the agent handed out.
        if (editable) {
          // When navigating via URL (e.g. from chat page "edit post"),
          // skip the unsaved changes dialog — the user's intent is clear.
          // For sidebar clicks, the dialog is handled in handleSelectDraft.
          void performLoadDraft(post).then(() => {
            if (!focus) return
            focusPlatformRef.current = post.platform ?? 'unknown'
            setFocusRequest({ target: focus, id: Date.now() })
          })
        } else {
          toast.error(tToasts('onlyDraftScheduledEditable'))
        }
      }
    }
    
    if (!postToLoad) {
      // Post not found in current workspace posts, try fetching from API
      if (!user?.uid) return
      if (fetchedPostIdRef.current === postIdFromUrl) return
      fetchedPostIdRef.current = postIdFromUrl

      user.getIdToken().then(token => {
        setIsLoadingPost(true)
        fetch(`/api/posts/${postIdFromUrl}?workspaceId=${workspaceId}&userId=${user.uid}`, {
          headers: {
            'Authorization': `Bearer ${token}`,
          },
        })
        .then(async (response) => {
          if (!response.ok) {
            // A draft already sent from here was replaced by new posts
            // (`replacesPostIds`), and links to it (an AI's post card, a
            // bookmark) still carry its id (#2988). Open what it became.
            const body = response.status === 404
              ? await response.json().catch(() => {
                  // error-reporting: log-only — a 404 without a JSON body is a plain not-found.
                  return null
                }) as { code?: string; replacedBy?: ReplacementPost[] } | null
              : null
            const next = body?.code === 'post_replaced' ? replacementToOpen(body.replacedBy ?? []) : null
            if (next?.editable) {
              toast.info(tToasts('postReplacedOpening'))
              const url = new URL(window.location.href)
              url.searchParams.set('postId', next.post.postId)
              router.replace(`${url.pathname}${url.search}`)
            } else if (next) {
              toast.info(tToasts('postAlreadySent'))
              router.replace(`/workspace/${workspaceId}/posts/${next.post.postId}`)
            } else if (response.status === 404) {
              toast.error(tToasts('postNotFound'))
            } else {
              toast.error(tToasts('failedToLoadPost'))
            }
            return
          }
          
          // Check content type before parsing JSON
          const contentType = response.headers.get('content-type')
          if (!contentType || !contentType.includes('application/json')) {
            const text = await response.text()
            console.error('Expected JSON but got:', contentType, text.substring(0, 200))
            toast.error(tToasts('failedToLoadPost'))
            return
          }
          
          const data = await response.json()
          const post = data.post as ScheduledPost
          
          if (post && post.workspaceId === workspaceId) {
            // A post with other versions opens with all of them, and those
            // come from the workspace list. On a cold open this answer can beat
            // the list, and loading it alone selected one account: the other
            // versions were then deleted by the send (2026-11-02). Wait for
            // the list a moment; when it lands first it loads the post (the
            // ref above), and this is a no-op.
            if (post.campaignId) {
              await new Promise(resolve => setTimeout(resolve, VERSIONS_LIST_GRACE_MS))
            }
            loadPost(post)
          } else {
            toast.error(tToasts('postNotFound'))
          }
        })
        .catch(error => {
          reportHandledError(error, 'compose_page.fetch_post')
          toast.error(tToasts('failedToLoadPost'))
        })
        .finally(() => setIsLoadingPost(false))
      })
      return
    }

    loadPost(postToLoad)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, workspacePosts, workspaceId, user?.uid])

  const [isSaving, setIsSaving] = useState(false)
  const [draftId, setDraftId] = useState<string | null>(null)
  // Set when the loaded post belongs to a fan-out campaign, so a save updates
  // those N documents instead of minting a second copy of the campaign.
  // `draftId` still names the clicked one, which is what the sidebar
  // highlights and what the single-account save path updates in place.
  const [campaignEdit, setCampaignEdit] = useState<CampaignEdit | null>(null)
  // Chat reset was previously bumped by the "+ New Post" button (now removed).
  // Loading a different post drives chat reset via its own props.
  const chatResetKey = 0
  const [isPublishing, setIsPublishing] = useState(false)
  // Free/Pro plans: opened when Free's monthly posts are used up.
  // The loaded post's status. A scheduled one is edited in place: its save
  // keeps it scheduled (`saveScheduledEdit`), and only Unschedule unschedules.
  const [loadedPostStatus, setLoadedPostStatus] = useState<LoadedPostStatus | null>(null)
  // What the platform said about a failed post, shown above the editor until
  // the post is saved or sent again.
  const [loadedFailure, setLoadedFailure] = useState<string | null>(null)
  // The troubleshooting section for that failure; only read while the post reads failed.
  const [loadedFailureHelp, setLoadedFailureHelp] = useState<string | null>(null)
  // A failed post that is only waiting for YouTube's daily upload reset
  // (`waitingUntil`): when it goes out. It reads as waiting, not failed.
  const [loadedWaitingAt, setLoadedWaitingAt] = useState<Date | null>(null)
  // In flight while the unschedule request runs, so the banner button says so
  // instead of looking like a click that did nothing.
  const [isUnscheduling, setIsUnscheduling] = useState(false)
  // The post as it was loaded (its account and time), for an in-place save of
  // a scheduled post whose document the workspace list does not hold yet.
  const loadedPostRef = React.useRef<ScheduledPost | null>(null)
  // The account the open single draft's document targets, from its load or
  // its last save: what that document stays when accounts are added.
  const draftAccountIdRef = React.useRef<string | null>(null)
  // When the draft was last written, and a coarse clock to age it against. The
  // status line is the only thing on the page that says the work is safe, so it
  // has to keep moving on its own rather than only after the next save.
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null)
  const [nowTick, setNowTick] = useState(() => Date.now())
  /**
   * Every single-account draft write goes through this queue to
   * `/api/posts/draft`: one save per post in flight, newest state last,
   * retried with backoff (`draft-saver.ts`). `saveStatus` is what the header
   * shows; a save that lands moves the "saved" clock, silent ones included.
   */
  const [saveStatus, setSaveStatus] = useState<DraftSaverStatus>('idle')
  // accountId -> the server's latest answers (draft saves and live checks),
  // each with the state it judged. The validation bar shows the one that
  // applies to the post on screen (`server-readiness.ts`).
  const [serverAnswers, setServerAnswers] = useState<AnswerBook>({})
  const serverAnswersRef = React.useRef(serverAnswers)
  serverAnswersRef.current = serverAnswers
  // A ChatGPT send held for its image went out (or did not) when this save
  // added the image (#3555): say which, and reload the post's new status.
  // Through a ref, so the saver made once below reads this render's state.
  const awaitingSendRef = React.useRef<(notice: AwaitingSendNotice) => void>(() => {})
  awaitingSendRef.current = (notice) => {
    showAwaitingSendToast(notice, tToasts)
    void refreshPosts()
  }
  const [draftSaver] = useState(() => createDraftSaver({
    // The signed-in user at send time, as DatabaseService reads it.
    getToken: async () => {
      const current = firebaseAuth.currentUser
      if (!current) throw new Error('Not signed in')
      return current.getIdToken()
    },
    onStatus: (status) => {
      setSaveStatus(status)
      if (status === 'saved') setLastSavedAt(Date.now())
    },
    onSaved: (req, result) => {
      setServerAnswers(prev => recordSavedReadiness(prev, req, result))
      if (result.awaitingSend) awaitingSendRef.current(result.awaitingSend)
    },
  }))
  // The live check: typing does not save, so the post on screen is sent to
  // the read-only `/api/posts/check` once the user pauses (`post-checker.ts`).
  const [postChecker] = useState(() => createPostChecker({
    getToken: async () => {
      const current = firebaseAuth.currentUser
      if (!current) throw new Error('Not signed in')
      return current.getIdToken()
    },
    onAnswers: (answers) => setServerAnswers(prev =>
      answers.reduce((book, answer) => recordAnswer(book, answer.draft, answer.readiness), prev)),
  }))
  useEffect(() => () => postChecker.cancel(), [postChecker])
  // The id a brand-new draft's first save is created under, minted on that
  // save. Kept until the save succeeds, so a retried or doubled first save
  // lands on the same document instead of making a second draft.
  const newDraftRequestIdRef = React.useRef<string | null>(null)
  // Tracks whether the user actively changed the loaded post (not just visited it)
  const isDirtyRef = React.useRef(false)
  // Posts this composer has sent and is deleting (`handleSuccess`). Callbacks
  // created before the send still hold the old `draftId` (the editor keeps the
  // onChange it mounted with), and the reset that follows a send fires one of
  // them: on 2026-10-21 the autosave wrote to the draft 0.6s after "Post now"
  // had deleted it. A ref is the one thing those stale closures read fresh.
  const retiredPostIdsRef = React.useRef<Set<string>>(new Set())
  // The opened post's status read again from the database (`readPostStatuses`)
  // while that read is in flight: the workspace list it was opened from is
  // not live, and can still call a since-scheduled post a draft. Silent saves
  // wait for it (`draftSavableTargets`); its answer corrects the loaded status,
  // and from then on the composer's own state decides.
  const statusCheckRef = React.useRef<Promise<ServerPostStatuses> | null>(null)

  /**
   * The composer no longer edits a saved post: a send replaced it, or it was
   * deleted. Without this the page kept saying "Edit post · Draft" and "saved
   * just now" over a blank form, on a URL naming a post that is gone.
   * The form itself is cleared by the caller.
   */
  const forgetLoadedPost = useCallback(() => {
    statusCheckRef.current = null
    setDraftId(null)
    setCampaignEdit(null)
    setLoadedPostStatus(null)
    setLoadedFailure(null)
    setLoadedWaitingAt(null)
    setLastSavedAt(null)
    loadedPostRef.current = null
    loadedPostIdRef.current = null
    const url = new URL(window.location.href)
    if (url.searchParams.has('postId')) {
      url.searchParams.delete('postId')
      url.searchParams.delete('reuse')
      window.history.replaceState({}, '', url.toString())
    }
  }, [])

  // State for draft selector
  const [availableDrafts, setAvailableDrafts] = useState<ScheduledPost[]>([])
  const [isLoadingDrafts, setIsLoadingDrafts] = useState(false)
  const [showDraftSelection, setShowDraftSelection] = useState(false)
  
  // State for unsaved changes confirmation dialog
  const [pendingDraftToLoad, setPendingDraftToLoad] = useState<ScheduledPost | null>(null)
  const [showUnsavedChangesDialog, setShowUnsavedChangesDialog] = useState(false)
  const [isPendingReuse, setIsPendingReuse] = useState(false)

  // Memoize draft IDs to detect changes without causing infinite loops
  const draftIdsString = useMemo(() => {
    return workspacePosts
      .filter(post => post.status === 'draft')
      .map(post => post.id)
      .sort()
      .join(',')
  }, [workspacePosts])

  // Load available drafts - use same source as posts page (scheduledPosts from workspace context)
  const loadAvailableDrafts = useCallback(async (forceRefresh = false) => {
    if (!workspaceId) return

    setIsLoadingDrafts(true)
    try {
      let allDrafts: ScheduledPost[] = []
      
      // If force refresh, fetch directly from database to ensure we have latest data
      if (forceRefresh) {
        const draftsFromDb = await DatabaseService.getDraftPostsByWorkspace(workspaceId)
        allDrafts = draftsFromDb
        console.log('Loaded drafts from database (force refresh):', allDrafts.length, allDrafts)
      } else {
        // Use drafts from workspace context (same as posts page)
        allDrafts = workspacePosts.filter(post => post.status === 'draft')
        console.log('Loaded drafts from workspace context:', allDrafts.length, allDrafts)
      }
      
      // Exclude cleared drafts (same logic as posts table - show all workspace drafts)
      const clearedDrafts = JSON.parse(sessionStorage.getItem('clearedDrafts') || '[]')
      console.log('Cleared drafts:', clearedDrafts)
      
      const filteredDrafts = allDrafts
        .filter(draft => !clearedDrafts.includes(draft.id))
      
      console.log('Filtered drafts:', filteredDrafts.length, filteredDrafts)
      setAvailableDrafts(filteredDrafts)
    } catch (error) {
      reportHandledError(error, 'compose.load_drafts')
      toast.error(tToasts('failedToLoadDrafts'))
    } finally {
      setIsLoadingDrafts(false)
    }
  }, [workspaceId, workspacePosts, tToasts])

  // Check if there's unsaved content
  // Content or media of a new post that was never saved. An opened post or
  // multi-account post is saved already, its unsaved edits kept locally.
  const hasUnsavedContent = useCallback(
    () => holdsUnsavedNewPost({ content, mediaCount: mediaFiles.length, draftId, campaignEdit }),
    [content, mediaFiles, draftId, campaignEdit],
  )

  // Convert platform names/IDs to account IDs.
  // (Legacy helper, kept for the URL-load path where raw entries may not be
  // pre-resolved. With the single-account model the input is typically just
  // [accountId] already.)
  const convertPlatformsToAccountIds = useCallback((platforms: string[]): string[] => {
    if (!platforms || platforms.length === 0) return []
    
    const supportedPlatforms = ['x', 'linkedin', 'facebook', 'threads', 'youtube', 'instagram', 'tiktok', 'pinterest', 'bluesky', 'discord', 'mastodon', 'telegram', 'google_business', 'slack']
    const accountIds: string[] = []
    const usedAccountIds = new Set<string>()
    
    for (const platformOrId of platforms) {
      // Check if it's already an account ID
      const accountById = socialAccounts.find(a => a.id === platformOrId && a.isActive)
      if (accountById && !usedAccountIds.has(accountById.id)) {
        accountIds.push(accountById.id)
        usedAccountIds.add(accountById.id)
        continue
      }
      
      // Otherwise, check if it's a platform name
      if (supportedPlatforms.includes(platformOrId)) {
        // Find ALL active accounts for this platform to preserve original target platforms
        const accountsForPlatform = socialAccounts.filter(a => 
          a.platform === platformOrId && a.isActive && !usedAccountIds.has(a.id)
        )
        accountsForPlatform.forEach(account => {
          accountIds.push(account.id)
          usedAccountIds.add(account.id)
        })
      }
    }
    
    return accountIds
  }, [socialAccounts])

  // Re-read the loaded post's options once the accounts they belong to are known.
  useEffect(() => {
    if (pendingConfigPostRef.current && socialAccounts.length > 0) {
      loadPlatformConfigsFromPost(pendingConfigPostRef.current)
      pendingConfigPostRef.current = null
    }
  }, [socialAccounts, loadPlatformConfigsFromPost])

  // Re-convert pending platforms when socialAccounts loads (handles race condition)
  useEffect(() => {
    if (pendingRawPlatformsRef.current && socialAccounts.length > 0) {
      const rawPlatforms = pendingRawPlatformsRef.current
      const accountIds = convertPlatformsToAccountIds(rawPlatforms)
      if (accountIds.length > 0) {
        console.log('Re-converted pending platforms after socialAccounts loaded:', accountIds)
        setSelectedPlatforms(accountIds)
        pendingRawPlatformsRef.current = null
      }
    }
  }, [socialAccounts, convertPlatformsToAccountIds])

  // Select a loaded post's accounts. Before the account list has arrived none
  // of them resolve, so they wait in `pendingRawPlatformsRef` for the effect
  // above, and no snapshot is written meanwhile (see the autosave effect).
  const selectLoadedAccounts = useCallback((rawPlatforms: string[]) => {
    const accountIds = convertPlatformsToAccountIds(rawPlatforms)
    setSelectedPlatforms(accountIds)
    pendingRawPlatformsRef.current = accountIds.length === 0 && rawPlatforms.length > 0
      ? rawPlatforms
      : null
  }, [convertPlatformsToAccountIds])

  // `?accountId=&platform=` (an email's "new post" button): a new post with
  // that account selected, once this workspace's accounts are known. A post
  // already started here is left as it is.
  useEffect(() => {
    const target = composeTargetFromSearch(window.location.search)
    if (!target) return
    const here = socialAccounts.filter(a => a.workspaceId === workspaceId && a.isActive)
    if (here.length === 0) return
    const accountId = accountForTarget(target, here)
    const started = selectedPlatforms.length > 0 || Boolean(content.trim()) || mediaFiles.length > 0
    if (accountId && !started) setSelectedPlatforms([accountId])
    const cleared = withoutComposeTarget(window.location.href)
    if (cleared) window.history.replaceState({}, '', cleared)
  }, [socialAccounts, workspaceId, selectedPlatforms, content, mediaFiles])

  // Actually load the draft (internal function)
  // `asClone` is the Reuse path: the content comes from an existing post, but
  // what lands in the composer is a NEW draft. Without it the composer took the
  // SOURCE post's status, so reusing a scheduled post opened read-only with an
  // Unschedule button that did nothing — the handler needs a draft id, and a
  // clone has none yet.
  const performLoadDraft = useCallback(async (
    draftPost: ScheduledPost,
    options?: { asClone?: boolean }
  ) => {
    const asClone = options?.asClone ?? false
    try {
      console.log('performLoadDraft called with post:', draftPost.id, 'accountId:', draftPost.accountId)
      
      // The local snapshot stands in for the saved post only while nothing
      // else has written the post since the snapshot's base (#2990): an MCP
      // attach, an API edit or another tab wins over a copy taken before it.
      // A clone starts from the post as saved, never from composer state left
      // behind by a visit to the original — that state carries the original's
      // schedule, which the clone must not inherit either.
      const persistedState = loadPersistedState()
      // A post with other versions is as new as its newest version.
      const versionsOf = draftPost.status === 'failed' ? [] : campaignSiblings(draftPost, workspacePosts)
      const postUpdatedMs = latestUpdatedMs([draftPost, ...versionsOf].map(post => post.updatedAt))
      snapshotBaselinePendingRef.current = true
      const hasUnsavedChanges = !asClone && snapshotStandsInForPost(persistedState, draftPost.id, postUpdatedMs)
      baseUpdatedAtRef.current = asClone
        ? null
        : hasUnsavedChanges ? persistedState.baseUpdatedAt : (Number.isFinite(postUpdatedMs) ? postUpdatedMs : null)

      // If localStorage has edits made on top of this saved version, use them
      if (hasUnsavedChanges && persistedState) {
        console.log('Found unsaved changes in localStorage, preserving them')
        setContent(persistedState.content || composerTextOf(draftPost))
        
        // Restore media files from localStorage
        if (persistedState.mediaFiles && persistedState.mediaFiles.length > 0) {
          setMediaFiles(persistedState.mediaFiles.map((file: PersistedMediaFile) => ({
            file: new File([], file.fileName || 'media', { type: file.fileType }),
            preview: file.preview || file.firebaseUrl,
            type: file.type || 'image',
            firebaseUrl: file.firebaseUrl
          })))
        } else {
          setMediaFiles([])
        }
        
        setWorkspaceMediaUrls(persistedState.workspaceMediaUrls || [])
        setForkedTexts(persistedState.forkedTexts || {})
        setPublishMode(postNowFromLinkRef.current ? 'now' : (persistedState.publishMode || 'now'))
        setScheduledDate(persistedState.scheduledDate || '')
        setScheduledTime(persistedState.scheduledTime || '')
        // The options and mentions travel with the unsaved copy: they were
        // edited in the same session and saved to the same snapshot.
        restorePlatformConfigs(persistedState)
        setUserTags(persistedState.userTags || [])
        pendingConfigPostRef.current = null
        // The unsaved copy replaces the text, never the identity of what is
        // being edited: this is still the same campaign's documents.
        const resumed = draftPost.status === 'failed' ? [] : campaignSiblings(draftPost, workspacePosts)
        const resumedCampaign = resumed.length > 1 ? hydrateCampaign(draftPost, resumed) : null
        setCampaignEdit(!asClone && resumedCampaign ? resumedCampaign.edit : null)
        // The copy's selection, unless it is empty: that is a snapshot taken
        // before the accounts loaded (`selectionForLoadedPost`), and the
        // post's own accounts stand.
        selectLoadedAccounts(selectionForLoadedPost(
          persistedState.selectedPlatforms,
          resumedCampaign
            ? resumedCampaign.accountIds
            : (draftPost.accountId ? [draftPost.accountId] : []),
        ))
      } else {
        // A post carrying a `campaignId` is one target of a fan-out, and the
        // composer is where that fan-out was expressed: reopen the whole set,
        // not the one document that was clicked. Anything else loses the other
        // targets AND their per-account copy, and a save would then write the
        // campaign a second time.
        // A failed target opens on its own: `campaignSiblings` leaves failed
        // posts out, so folding it into its draft siblings would edit those
        // instead of the post the user came to fix.
        // A Duplicate copies every version, whatever became of each: the
        // copy is a new post, so nothing already out is rewritten.
        const siblings = asClone
          ? cloneSources(draftPost, workspacePosts)
          : draftPost.status === 'failed' ? [] : campaignSiblings(draftPost, workspacePosts)
        const campaign = siblings.length > 1
          ? hydrateCampaign(draftPost, siblings)
          : null

        // `composerTextOf` folds a draft's stored `hashtags` into the copy, the
        // composer's only place for them; without it a publish from here lost them.
        // A Reuse for another account (`reuse=<accountId>`, the second-network
        // offer, #3626) takes the shared copy to that account alone.
        const reuseFor = asClone ? postIdInUrl(window.location.search).reuseFor : null
        setContent(campaign ? campaign.content : composerTextOf(draftPost))
        setForkedTexts(campaign && !reuseFor ? campaign.forkedTexts : {})
        setCampaignEdit(campaign && !asClone ? campaign.edit : null)

        // Per-account options (TikTok privacy, YouTube title, Pinterest board,
        // ...). Each campaign target stored only its own entry, so
        // the set is gathered back from every sibling under its account.
        const configSource: ScheduledPost = campaign
          ? { ...draftPost, platformMetadata: campaignPlatformMetadata(siblings) }
          : draftPost
        loadPlatformConfigsFromPost(configSource)
        pendingConfigPostRef.current = socialAccounts.length === 0 ? configSource : null

        // Mentions likewise: each target kept only its own platform's tags.
        setUserTags(campaign
          ? mergeUserTags(siblings.map(sibling => sibling.content?.userTags))
          : (draftPost.content?.userTags ?? []))

        // Each document binds to exactly one accountId; the campaign is the
        // union of its targets.
        selectLoadedAccounts(reuseFor
          ? [reuseFor]
          : campaign
            ? campaign.accountIds
            : (draftPost.accountId ? [draftPost.accountId] : []))

        // Load media URLs if they exist
        // All media URLs in saved drafts should be Firebase URLs (blob URLs should have been uploaded when draft was saved)
        if (draftPost.content?.mediaUrls && draftPost.content.mediaUrls.length > 0) {
          // Filter to only Firebase URLs (http/https) - ignore any blob URLs as they shouldn't exist in saved drafts
          const firebaseUrls = draftPost.content.mediaUrls.filter(url => 
            url.startsWith('http') || url.startsWith('https')
          )
          
          // All media URLs go to workspaceMediaUrls (single source of truth)
          // ComposeCanvas will sync these via draftPostForCanvas and handle them uniformly
          setWorkspaceMediaUrls(firebaseUrls)
          setMediaFiles([]) // No blob URLs in saved drafts
        } else {
          setMediaFiles([])
          setWorkspaceMediaUrls([])
        }
        
        // A clone does not inherit the original's slot: reusing a post scheduled
        // for last Tuesday would arm the composer with a time already past.
        // A draft's or failed post's time already past is no plan any more
        // (a draft saved with no date is stamped a minute out): it opens in
        // Post now with no date, not armed with a time the button refuses.
        const loadedAt = draftPost.scheduledFor ? new Date(draftPost.scheduledFor) : null
        const stalePlan = loadedAt !== null && (draftPost.status === 'draft' || draftPost.status === 'failed')
          && !(loadedAt.getTime() > Date.now())
        if (!asClone && draftPost.scheduledFor && !stalePlan) {
          const date = new Date(draftPost.scheduledFor)
          setScheduledDate(toDateInputValue(date))
          const hours = date.getHours().toString().padStart(2, '0')
          const minutes = date.getMinutes().toString().padStart(2, '0')
          setScheduledTime(`${hours}:${minutes}`)
          setPublishMode(postNowFromLinkRef.current ? 'now' : 'schedule')
        } else {
          setPublishMode('now')
          setScheduledDate('')
          setScheduledTime('')
        }

        // Clear persisted state when loading a saved draft (only if not using localStorage content)
        clearPersistedState()
      }
      
      // The post and its versions came from the workspace list, which is not
      // live: one scheduled since still reads as a draft there. Read them
      // again; silent saves wait for the answer (`autosaveExisting`), and a
      // status that moved corrects the composer and the list.
      if (asClone) {
        statusCheckRef.current = null
      } else {
        const listed = [draftPost, ...versionsOf]
        const check = readPostStatuses(listed.map(post => post.id), readStoredPost)
        statusCheckRef.current = check
        void check.then(statuses => {
          if (statusCheckRef.current !== check) return
          statusCheckRef.current = null
          const moved = listed.some(post => statuses.has(post.id) && statuses.get(post.id) !== post.status)
          if (!moved) return
          const fresh = statuses.get(draftPost.id)
          if (fresh === 'draft' || fresh === 'scheduled' || fresh === 'failed' || fresh === 'pending_approval') {
            setLoadedPostStatus(loadedStatusOf({ status: fresh }))
            if (fresh !== draftPost.status) {
              setLoadedFailure(null)
              setLoadedFailureHelp(null)
              setLoadedWaitingAt(null)
            }
          }
          void refreshPosts()
        })
      }
      setDraftId(asClone ? null : draftPost.id)
      loadedPostRef.current = asClone ? null : draftPost
      draftAccountIdRef.current = asClone ? null : (draftPost.accountId ?? null)
      // A post held for approval (Agency) says so: saving an edit to it asks
      // for a new approval, which the reviewer needs to see coming.
      // A clone is a New post until it is saved (`loadedStatusOf`).
      const loadedStatus = loadedStatusOf(draftPost, { asClone })
      setLoadedPostStatus(loadedStatus)
      setLoadedFailure(loadedStatus === 'failed' ? failureAdviceOf(draftPost) : null)
      setLoadedFailureHelp(loadedStatus === 'failed' ? failureHelpOf(draftPost) : null)
      setLoadedWaitingAt(loadedStatus === 'failed' ? waitingUntil(draftPost as { status?: unknown; ourSideFailure?: unknown }) : null)
      setShowDraftSelection(false)
      isDirtyRef.current = false
    } catch (error) {
      reportHandledError(error, 'compose.load_post')
      toast.error(tToasts('failedToLoadPost'))
    }
  }, [setContent, setSelectedPlatforms, setDraftId, setMediaFiles, setScheduledDate, setScheduledTime, setPublishMode, setWorkspaceMediaUrls, setForkedTexts, setUserTags, clearPersistedState, selectLoadedAccounts, loadPersistedState, loadPlatformConfigsFromPost, restorePlatformConfigs, socialAccounts.length, workspacePosts, refreshPosts, tToasts])

  // Helper function to upload media files to Firebase Storage
  const uploadMediaFiles = useCallback(async (files: MediaFile[]): Promise<string[]> => {
    if (!user?.uid || !workspaceId) {
      throw new Error('User or workspace not available')
    }

    // Filter out files that are already uploaded (have Firebase URLs)
    const filesToUpload = files.filter(file => {
      // If preview is a Firebase URL, it's already uploaded
      return !isStorageDownloadUrl(file.preview ?? '')
    })

    if (filesToUpload.length === 0) {
      // All files already have Firebase URLs
      return files
        .map(file => file.preview)
        .filter((url): url is string => !!url && url.startsWith('http'))
    }

    // Upload new files to workspace media storage
    const uploadPromises = filesToUpload.map(async (mediaFile) => {
      // Upload to workspace media storage; a photo over the image cap as a
      // smaller copy (`fit-image-upload.ts`).
      const file = await fitImageForUpload(mediaFile.file)
      const url = await StorageService.uploadWorkspaceMedia(workspaceId, file)
      
      // Determine file type
      let fileType: 'image' | 'video' | 'other' = 'other'
      if (mediaFile.file.type.startsWith('image/')) {
        fileType = 'image'
      } else if (mediaFile.file.type.startsWith('video/')) {
        fileType = 'video'
      }
      
      // Save metadata to Firestore media collection. The picker usually
      // measured the video already, so this is a lookup rather than a decode.
      const durationSeconds = await resolveVideoDurationForUpload(
        mediaFile.file,
        mediaFile.durationSeconds
      )
      const token = await user.getIdToken()
      const registered = await fetch(`/api/workspace/${workspaceId}/media`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({
          url,
          name: file.name,
          type: fileType,
          size: file.size,
          userId: user.uid,
          tags: ['compose'], // Tag media from compose page
          durationSeconds,
        })
      })
      if (!registered.ok) {
        const refusal = await apiResponseError(registered, 'Failed to save media to the library')
        // Only the storage limit refuses a file here that the caller cannot
        // still use: it is not in the library, so it leaves the bucket too.
        if (isStorageLimitError(refusal)) {
          await StorageService.deleteFile(url)
          throw refusal
        }
      }

      return url
    })

    let newUrls: string[]
    try {
      // The browser asks before a reload or close until every file is in
      // the library: leaving mid-upload loses it (#3745).
      newUrls = await whileUploading(() => Promise.all(uploadPromises))
    } catch (error) {
      // The plan's media storage is full: say so with the plan link here,
      // whatever the calling flow then toasts about the save itself.
      if (isStorageLimitError(error)) showStorageLimitToast(error, tStorage)
      throw error
    }
    
    // Combine existing Firebase URLs with newly uploaded ones
    const existingUrls = files
      .filter(file => isStorageDownloadUrl(file.preview ?? ''))
      .map(file => file.preview!)
    
    return [...existingUrls, ...newUrls]
  }, [user, workspaceId, tStorage])

  // Load a specific draft (with unsaved changes check)
  const loadDraft = useCallback(async (draftPost: ScheduledPost) => {
    // Check if there's unsaved content
    if (hasUnsavedContent()) {
      // Show confirmation dialog
      setPendingDraftToLoad(draftPost)
      setShowUnsavedChangesDialog(true)
      return
    }
    
    // No unsaved content, proceed with loading
    await performLoadDraft(draftPost)
  }, [hasUnsavedContent, performLoadDraft])


  // Handle discard and load
  const handleDiscardAndLoadDraft = useCallback(async () => {
    if (!pendingDraftToLoad) return
    
    // Clear persisted state
    clearPersistedState()
    
    // Load the draft
    await performLoadDraft(pendingDraftToLoad, { asClone: isPendingReuse })
    
    if (isPendingReuse) {
      setIsPendingReuse(false)
      // Remove the postId and reuse params from URL without reloading
      const newUrl = new URL(window.location.href)
      newUrl.searchParams.delete('postId')
      newUrl.searchParams.delete('reuse')
      window.history.replaceState({}, '', newUrl.toString())
    }
    
    setShowUnsavedChangesDialog(false)
    setPendingDraftToLoad(null)
  }, [pendingDraftToLoad, isPendingReuse, clearPersistedState, performLoadDraft])

  // Auto-save compose state to localStorage whenever it changes
  // Always save to localStorage to preserve AI changes and unsaved edits, even if there's a draftId
  useEffect(() => {
    // Debounce the save
    const timeoutId = setTimeout(() => {
      // A post whose accounts wait for the account list is half loaded: its
      // empty selection is not the user's, and a snapshot of it would win the
      // next load as "unsaved edits". The selection landing re-runs this.
      if (pendingRawPlatformsRef.current) return
      savePersistedState({
        content,
        mediaFiles,
        workspaceMediaUrls,
        selectedPlatforms,
        publishMode,
        scheduledDate,
        scheduledTime,
        pinterestBoardIds,
        pinterestPinTitles,
        pinterestLinks,
        tiktokConfigs,
        instagramReelConfigs,
        instagramFacebookPostConfigs,
        youtubeConfigs,
        slackChannels,
        firstComments,
        threadParts,
        googleBusinessCtas,
        replyControls,
        topicTags,
        forkedTexts,
        userTags,
      }, { draftId, postIds: snapshotPostIds(draftId, campaignEdit ? Object.values(campaignEdit.postIdByAccount) : []) })
    }, 500) // Save after 500ms of no changes

    return () => clearTimeout(timeoutId)
  }, [content, mediaFiles, workspaceMediaUrls, selectedPlatforms, publishMode, scheduledDate, scheduledTime, pinterestBoardIds, pinterestPinTitles, pinterestLinks, tiktokConfigs, instagramReelConfigs, instagramFacebookPostConfigs, youtubeConfigs, slackChannels, firstComments, threadParts, googleBusinessCtas, replyControls, topicTags, forkedTexts, userTags, draftId, campaignEdit, savePersistedState])

  // Load drafts when component mounts or when draft IDs change (using string to avoid infinite loops)
  useEffect(() => {
    loadAvailableDrafts()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceId, draftIdsString]) // Only depend on draftIdsString, not loadAvailableDrafts to avoid loops

  // Build all workspace posts for the sidebar (drafts + scheduled)
  const allWorkspacePosts = useMemo(() => {
    return workspacePosts.filter(p => p.status === 'draft' || p.status === 'scheduled')
  }, [workspacePosts])

  /**
   * The silent auto-save: write the composer's state over the documents it was
   * loaded from, each with the same per-target payload the Save draft button
   * writes (`buildTargetDraftPayload`): its own account, its own fork, its own
   * options and its own platform's mentions.
   *
   * It only ever UPDATES. These run without the user asking (on every edit the
   * canvas pushes, and on a sidebar switch), so they never mint or delete a
   * document: an account newly added to the selection stays in the local
   * snapshot until an explicit save creates its post.
   *
   * For a campaign that means every target that already has a document — this
   * used to write the shared text and the FIRST selected account onto the one
   * clicked document, rebinding it to someone else's account. A target that is
   * not a draft is skipped: a draft save writes `status: 'draft'`, which on a
   * scheduled sibling would unschedule it (the route refuses a scheduled post).
   *
   * Each target goes through the draft saver, so a burst of edits sends only
   * the newest state per post, and a network failure is retried in the
   * background. Callers need not await it.
   */
  const autosaveExisting = useCallback(async ({ text, mediaUrls, scheduledFor }: {
    text: string
    mediaUrls: string[]
    scheduledFor: Date
  }): Promise<DraftSaveResult[]> => {
    if (!user?.uid || !workspaceId) return []
    const targets: { accountId: string | undefined; postId: string }[] = campaignEdit
      ? planCampaignSave(campaignEdit, selectedPlatforms).update.filter(target => {
          const status = workspacePosts.find(p => p.id === target.postId)?.status
          return status === undefined || status === 'draft'
        })
      // A scheduled post is saved only by its explicit Save or Update, in
      // place (`saveScheduledEdit`): a draft save would unschedule it.
      : (draftId && loadedPostStatus !== 'scheduled' ? [{ accountId: selectedPlatforms[0], postId: draftId }] : [])
    let live = targets.filter(target => !retiredPostIdsRef.current.has(target.postId))
    // Just opened from the workspace list: only what the database still holds
    // as a draft is saved as one (a scheduled post answered `post_not_draft`).
    const statusCheck = statusCheckRef.current
    if (statusCheck && live.length > 0) live = draftSavableTargets(live, await statusCheck)
    if (live.length === 0) return []

    const platformMetadata = buildPlatformMetadata(selectedPlatforms)
    // A post deleted under the composer (MCP, another tab) answers `gone` and
    // is not written. Silent saves have nothing to tell the user about a draft
    // that no longer exists; a refusal is the route's verdict, not a defect.
    const results = await Promise.all(live.map(target =>
      draftSaver.save({
        kind: 'update',
        postId: target.postId,
        draft: toWireDraft(buildTargetDraftPayload({
          accountId: target.accountId,
          text,
          // Forks only exist across several targets; a single draft writes the
          // shared body, as the explicit save does.
          forkedTexts: campaignEdit ? forkedTexts : undefined,
          mediaUrls,
          scheduledFor,
          platformMetadata,
          userTags: userTagsRef.current,
          socialAccounts,
        })),
      })
    ))
    // Our own write moves the snapshot's base: the saved post now holds these
    // edits, so its newer `updatedAt` is not somebody else's change (#2990).
    if (results.some(result => result.ok)) baseUpdatedAtRef.current = Date.now()
    for (const result of results) {
      if (!result.ok && result.reason === 'unavailable') {
        // Kept by the saver and resent when the browser is back online; the
        // header says "not saved" until then.
        reportClientFailure(result.error, 'compose.autosave')
      }
    }
    return results
  }, [user?.uid, workspaceId, campaignEdit, selectedPlatforms, workspacePosts, draftId, loadedPostStatus, buildPlatformMetadata, forkedTexts, socialAccounts, draftSaver])

  // Handle post selection from the sidebar — auto-saves current content silently
  const handleSidebarPostSelect = useCallback(async (postId: string) => {
    const post = workspacePosts.find(p => p.id === postId)
    if (!post) return

    // Auto-save existing draft before switching (only if user made active changes, and not a scheduled post)
    if (draftId && isDirtyRef.current && loadedPostStatus !== 'scheduled' && user?.uid && workspaceId) {
      try {
        // Collect current media URLs (Firebase URLs only — blob URLs would need uploading)
        const currentMediaUrls = [
          ...workspaceMediaUrls,
          ...mediaFiles.map(f => f.firebaseUrl).filter((url): url is string => !!url)
        ]

        // Not awaited: the payload is built now, from the state being left,
        // and the saver sends it while the next post loads. The sidebar
        // refreshes once it lands.
        void autosaveExisting({
          text: content,
          mediaUrls: currentMediaUrls,
          scheduledFor: publishMode === 'schedule' && scheduledDate && scheduledTime
            ? new Date(`${scheduledDate}T${scheduledTime}:00`)
            : new Date(Date.now() + 60000),
        }).then((results) => {
          if (results.some(r => r.ok)) refreshPosts()
        })
        clearPersistedState()
      } catch (error) {
        // Reported, and silent by design — which is exactly why nothing else
        // would surface it. The user switches drafts and the one they left
        // loses its unsaved edits.
        reportClientFailure(error, 'compose.autosave_before_switch')
      }
    }

    // Load the selected post directly — sidebar navigation is seamless, no confirmation dialog
    await performLoadDraft(post)
  }, [workspacePosts, user?.uid, workspaceId, content, mediaFiles, workspaceMediaUrls, draftId, loadedPostStatus, publishMode, scheduledDate, scheduledTime, autosaveExisting, clearPersistedState, refreshPosts, performLoadDraft])

  // Clone a post as a new draft
  const handleClonePost = useCallback(async (postId: string) => {
    if (!user?.uid || !workspaceId) return
    const post = workspacePosts.find(p => p.id === postId)
    if (!post) return

    try {
      // A copy of the post as stored: its whole content (hashtags and tags
      // included) and every account's options.
      const result = await draftSaver.save({
        kind: 'create',
        workspaceId,
        requestId: newDraftRequestId(),
        draft: {
          content: { mediaUrls: [], ...post.content, text: post.content?.text ?? '' },
          ...(post.accountId ? { accountId: post.accountId } : {}),
          scheduledFor: new Date(Date.now() + 60000).toISOString(),
          ...(post.platformMetadata ? { platformMetadata: post.platformMetadata as Record<string, unknown> } : {}),
        },
      }, { interactive: true })
      if (!result.ok) throw result.error
      const newId = result.postId
      await refreshPosts()
      toast.success(tToasts('draftSavedSuccessfully'))
      // Load the cloned draft
      const clonedPost = { ...post, id: newId, status: 'draft' as const }
      await performLoadDraft(clonedPost)
    } catch (error) {
      reportClientFailure(error, 'compose.clone_post');
      toast.error(tToasts('saveDraftError'))
    }
  }, [user?.uid, workspaceId, workspacePosts, refreshPosts, tToasts, performLoadDraft, draftSaver])

  // Delete a post
  const handleDeletePost = useCallback(async (postId: string) => {
    try {
      await DatabaseService.deleteScheduledPost(postId)
      await refreshPosts()
      // If the deleted post was currently loaded, clear the editor. A campaign
      // target counts as loaded too: its document is gone, so the map the save
      // would write back through no longer describes anything.
      const wasLoaded = draftId === postId
        || Object.values(campaignEdit?.postIdByAccount ?? {}).includes(postId)
      if (wasLoaded) {
        setContent('')
        setForkedTexts({})
        setMediaFiles([])
        setWorkspaceMediaUrls([])
        pendingRawPlatformsRef.current = null
        setSelectedPlatforms([])
        setUserTags([])
        forgetLoadedPost()
        editor.resetAllState()
        clearPersistedState()
      }
      toast.success(tToasts('postDeleted'))
    } catch (error) {
      // error-reporting: log-only — a preview that cannot render falls back to a
      // placeholder
      console.error('Error deleting post:', error)
      toast.error(tToasts('deletePostError'))
    }
  }, [draftId, campaignEdit, refreshPosts, tToasts, editor, clearPersistedState, setContent, setForkedTexts, setMediaFiles, setWorkspaceMediaUrls, setSelectedPlatforms, setUserTags, forgetLoadedPost])

  // Unschedule a scheduled post (revert to draft so it becomes editable).
  //
  // Goes through /api/posts/disapprove rather than writing status straight to
  // Firestore. The queued Cloud Task is the reason: the client cannot touch
  // `cloudTaskName` (the rules guard it), so a direct write left the task alive
  // and pointing at this post. It no-ops while the post is a draft, but the
  // moment the user re-scheduled, the *old* task fired at the *old* time and
  // published early. The server path cancels the task and clears the field,
  // which is what the posts table has always done.
  //
  // Only this explicit action unschedules: opening, editing or saving a
  // scheduled post keeps it scheduled. Every version of the post goes back to
  // draft together, since they are one post.
  const handleUnschedule = useCallback(async () => {
    if (!draftId || !user?.uid) return
    const postIds = campaignEdit
      ? Array.from(new Set(Object.values(campaignEdit.postIdByAccount)))
          .filter(id => (workspacePosts.find(p => p.id === id)?.status ?? 'scheduled') === 'scheduled')
      : [draftId]
    if (postIds.length === 0) return
    setIsUnscheduling(true)
    try {
      const token = await user.getIdToken()
      const response = await fetch('/api/posts/disapprove', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ postIds, userId: user.uid }),
      })
      // error-reporting: log-only — a non-JSON error body still leaves the
      // status check below to report the failure to the user
      const data = await response.json().catch(() => ({}))
      if (!response.ok || !data.success) {
        toast.error(data.error || tToasts('unscheduleError'))
        return
      }
      statusCheckRef.current = null
      setLoadedPostStatus('draft')
      await refreshPosts()
      toast.success(tToasts('postUnscheduled'))
    } catch (error) {
      reportHandledError(error, 'compose.unschedule_post');
      toast.error(tToasts('unscheduleError'))
    } finally {
      setIsUnscheduling(false)
    }
  }, [draftId, campaignEdit, workspacePosts, user, refreshPosts, tToasts])

  /**
   * Write an edited campaign back over the documents it was loaded from.
   *
   * Updates run before creates and deletes so that a failure part-way through
   * leaves every surviving target carrying the new copy, rather than a campaign
   * half of which was never touched. Each call throws on the first failure; the
   * caller reports it.
   */
  const applyCampaignEdit = useCallback(async (args: {
    edit: CampaignEdit
    accountIds: string[]
    text: string
    texts: Record<string, string>
    mediaUrls: string[]
    scheduledFor: Date
    platformMetadata: Record<string, Record<string, unknown>>
    userTags: UserTag[]
    /** postId -> the stored copy of a loaded post, so an added account never inherits a removed one's. */
    storedTexts: Record<string, string>
  }) => {
    if (!user?.uid) throw new Error('Not signed in')
    const token = await user.getIdToken()
    const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }
    const plan = planCampaignSave(args.edit, args.accountIds)

    for (const target of plan.update) {
      const payload = buildTargetDraftPayload({
        accountId: target.accountId,
        text: args.text,
        forkedTexts: args.texts,
        mediaUrls: args.mediaUrls,
        scheduledFor: args.scheduledFor,
        platformMetadata: args.platformMetadata,
        userTags: args.userTags,
        socialAccounts: socialAccountsRef.current,
      })
      const response = await fetch('/api/posts/update', {
        method: 'PUT',
        headers,
        body: JSON.stringify({
          postId: target.postId,
          userId: user.uid,
          ...payload,
          scheduledFor: payload.scheduledFor.toISOString(),
          // A campaign that has shrunk to a single target is no longer a
          // campaign: the create route refuses to mint an id for one post for
          // the same reason, so the survivor should not keep carrying one.
          campaignId: args.accountIds.length > 1 ? args.edit.campaignId : null,
        }),
      })
      if (!response.ok) {
        throw await apiResponseError(response, 'Failed to update campaign post')
      }
    }

    // The campaign as it stands after this save, so a second save updates the
    // documents this one just wrote instead of creating another copy.
    const nextPostIdByAccount: Record<string, string> = {}
    for (const target of plan.update) {
      nextPostIdByAccount[target.accountId] = target.postId
    }

    if (plan.create.length > 0) {
      const added = plan.create
      // Each added account's own copy and options, never a removed account's
      // or another platform's (`addedTargetsBody`).
      const body = addedTargetsBody({
        added,
        kept: plan.update.map(target => target.accountId),
        text: args.text,
        texts: args.texts,
        removedTexts: plan.remove
          .map(target => args.storedTexts[target.postId])
          .filter((text): text is string => typeof text === 'string'),
        platformMetadata: args.platformMetadata,
      })
      const response = await fetch('/api/posts/create', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          userId: user.uid,
          workspaceId,
          // `createPosts` keeps each new target's own platform's tags.
          content: {
            text: args.text,
            mediaUrls: args.mediaUrls,
            ...(args.userTags.length > 0 && { userTags: args.userTags }),
          },
          accountIds: added,
          // Joining the campaign that is already open, not starting one.
          campaignId: args.edit.campaignId,
          texts: body.texts,
          scheduledFor: args.scheduledFor.toISOString(),
          status: 'draft',
          ...(Object.keys(body.platformMetadata).length > 0 && {
            platformMetadata: body.platformMetadata,
          }),
        }),
      })
      if (!response.ok) {
        throw await apiResponseError(response, 'Failed to add campaign targets')
      }
      const created = await response.json() as {
        posts?: { accountId: string | null; postId?: string }[]
      }
      for (const post of created.posts ?? []) {
        if (post.accountId && post.postId) nextPostIdByAccount[post.accountId] = post.postId
      }
    }

    // An account removed from the picker takes its document with it. The
    // composer's selection is the whole truth about who the campaign targets,
    // so leaving the document behind would keep publishing to an account the
    // user just took off the list.
    for (const target of plan.remove) {
      const response = await fetch('/api/posts/delete', {
        method: 'DELETE',
        headers,
        body: JSON.stringify({ postId: target.postId, userId: user.uid }),
      })
      if (!response.ok) {
        throw await apiResponseError(response, 'Failed to drop campaign target')
      }
    }

    return {
      campaignId: args.edit.campaignId,
      postIdByAccount: nextPostIdByAccount,
    } satisfies CampaignEdit
  }, [user, workspaceId])

  /**
   * Write the composer's current state as draft(s): the one place every draft
   * save decides between updating a campaign, creating a fan-out, and writing a
   * single document. Explicit Save draft and save-before-switching both use it,
   * so neither drops the per-account options, forks or mentions the other keeps.
   */
  const persistDraft = useCallback(async ({ mediaUrls, scheduledFor }: {
    mediaUrls: string[]
    scheduledFor: Date
  }): Promise<{ savedDraftId: string | null }> => {
    if (!user?.uid || !workspaceId) throw new Error('Not signed in')

    // Build platformMetadata from platform-specific configs.
    const platformMetadata = buildPlatformMetadata(selectedPlatforms)
    const tags = userTagsRef.current

    // A saved single draft that gained accounts becomes a post with a version
    // per account around its own document: it keeps its id as its account's
    // version and only the added accounts are created. Creating them all
    // left the original beside an identical new version (2026-11-20).
    const grownDraftAccount = !campaignEdit && draftId && selectedPlatforms.length > 1
      ? draftAccountIdRef.current ?? workspacePosts.find(p => p.id === draftId)?.accountId ?? null
      : null
    const edit: CampaignEdit | null = campaignEdit
      ?? (grownDraftAccount && draftId
        ? { campaignId: crypto.randomUUID(), postIdByAccount: { [grownDraftAccount]: draftId } }
        : null)

    if (edit && selectedPlatforms.length > 0) {
      // Editing a campaign that already exists: write back over its own
      // documents. Creating here instead would leave the originals in place
      // and the user with the campaign twice.
      const next = await applyCampaignEdit({
        edit,
        accountIds: selectedPlatforms,
        text: content,
        texts: forkedTexts,
        mediaUrls,
        scheduledFor,
        platformMetadata,
        userTags: tags,
        storedTexts: storedTextsOf(edit, workspacePosts),
      })

      // The saved versions now hold this state (#2990, `snapshotStandsInForPost`).
      baseUpdatedAtRef.current = Date.now()
      if (selectedPlatforms.length > 1) {
        // Still the post that was opened, as after a load: the Update path,
        // the breadcrumb and the snapshot all name it.
        const ids = Object.values(next.postIdByAccount)
        const stayOn = draftId && ids.includes(draftId) ? draftId : (ids[0] ?? null)
        setCampaignEdit(next)
        setDraftId(stayOn)
        return { savedDraftId: stayOn }
      }
      // Down to one target: it is an ordinary single-account draft again,
      // and `applyCampaignEdit` has already cleared its `campaignId`.
      setCampaignEdit(null)
      const savedDraftId = next.postIdByAccount[selectedPlatforms[0]] ?? null
      draftAccountIdRef.current = savedDraftId ? selectedPlatforms[0] : null
      setDraftId(savedDraftId)
      return { savedDraftId }
    }

    if (!edit && selectedPlatforms.length > 1) {
      // A fan-out draft is N draft documents sharing a campaign, so it goes
      // through the same route the send does rather than the client write —
      // that route mints the campaign, applies each account's own copy, and
      // is the only place that knows how to do it once.
      //
      // It always creates: there is no "update these N drafts in place",
      // because `draftId` names one document and the set does not have one.
      // An edit of an existing campaign takes the branch above instead.
      const token = await user.getIdToken()
      const response = await fetch('/api/posts/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          userId: user.uid,
          workspaceId,
          content: {
            text: content,
            mediaUrls,
            ...(tags.length > 0 && { userTags: tags }),
          },
          accountIds: selectedPlatforms,
          ...(Object.keys(forkedTexts).length > 0 && { texts: forkedTexts }),
          scheduledFor: scheduledFor.toISOString(),
          status: 'draft',
          ...(Object.keys(platformMetadata).length > 0 && { platformMetadata }),
        }),
      })
      if (!response.ok) throw await apiResponseError(response, 'Failed to save drafts')
      // Stay on what was saved, as a single-account save does: the versions
      // just created are the post being edited now.
      const created = await response.json().catch(() => {
        // error-reporting: log-only — the drafts were saved; without the ids the composer starts over.
        return null
      }) as CreatePostResponse | null
      const postIdByAccount: Record<string, string> = {}
      for (const post of created?.posts ?? []) {
        if (post.status === 'queued' && post.accountId && post.postId) postIdByAccount[post.accountId] = post.postId
      }
      const ids = Object.values(postIdByAccount)
      if (ids.length > 1 && created?.campaignId) {
        baseUpdatedAtRef.current = Date.now()
        setCampaignEdit({ campaignId: created.campaignId, postIdByAccount })
        setDraftId(ids[0])
        return { savedDraftId: ids[0] }
      }
      setDraftId(null)
      return { savedDraftId: null }
    }

    // Single-account: picker holds one account ID, and the draft is one
    // document that can be updated in place. Its body is the shared text, as
    // the editor shows it with no account tabs.
    const draft = toWireDraft(buildTargetDraftPayload({
      accountId: selectedPlatforms[0],
      text: content,
      mediaUrls,
      scheduledFor,
      platformMetadata,
      userTags: tags,
      socialAccounts,
    }))
    // Update the existing draft if we have one, otherwise create one under
    // this new draft's request id, so a retry finds the same document.
    const requestId = newDraftRequestIdRef.current ?? newDraftRequestId()
    newDraftRequestIdRef.current = requestId
    const result = await draftSaver.save(
      draftId
        ? { kind: 'update', postId: draftId, draft }
        : { kind: 'create', workspaceId, requestId, draft },
      { interactive: true },
    )
    // A vanished draft (404), a refusal or the network: the route's verdict
    // or no verdict, so the caller's classifier counts it rather than filing it.
    if (!result.ok) throw result.error
    if (!draftId) newDraftRequestIdRef.current = null
    draftAccountIdRef.current = selectedPlatforms[0] ?? null
    // The saved post now holds this state (#2990, `snapshotStandsInForPost`).
    baseUpdatedAtRef.current = Date.now()
    setDraftId(result.postId)
    return { savedDraftId: result.postId }
  }, [user, workspaceId, buildPlatformMetadata, selectedPlatforms, campaignEdit, applyCampaignEdit, content, forkedTexts, draftId, socialAccounts, draftSaver, workspacePosts])

  // Handle save and load
  const handleSaveAndLoadDraft = useCallback(async () => {
    if (!pendingDraftToLoad) return
    
    setIsSaving(true)
    try {
      // Save current content as draft first
      if (!user?.uid || !workspaceId) {
        toast.error(tToasts('mustBeLoggedInToSave'))
        setIsSaving(false)
        return
      }
      
      // Upload media files if any are attached
      let finalMediaUrls: string[] = []
      if (mediaFiles.length > 0) {
        try {
          finalMediaUrls = await uploadMediaFiles(mediaFiles)
        } catch (error) {
          reportHandledError(error, 'compose.schedule_media_upload');
          toast.error(tToasts('failedToUploadMedia'))
          setIsSaving(false)
          return
        }
      }

      // Library media picked into the post lives in `workspaceMediaUrls`, not
      // `mediaFiles`; this save used to upload the latter and drop the former.
      finalMediaUrls = Array.from(new Set([
        ...workspaceMediaUrls.filter(url => url.startsWith('http')),
        ...finalMediaUrls,
      ]))

      let scheduledFor: Date | undefined
      if (publishMode === 'schedule' && scheduledDate && scheduledTime) {
        scheduledFor = new Date(`${scheduledDate}T${scheduledTime}:00`)
      } else {
        scheduledFor = new Date()
        scheduledFor.setMinutes(scheduledFor.getMinutes() + 1)
      }

      // Same write as the Save draft button: every selected account, its
      // options and its mentions, not just the first account's text.
      await persistDraft({ mediaUrls: finalMediaUrls, scheduledFor })
      
      // Clear persisted state
      clearPersistedState()
      
      // Now load the requested draft
      await performLoadDraft(pendingDraftToLoad, { asClone: isPendingReuse })
      
      // The clone's own id and status are set by performLoadDraft; what is
      // left here is the URL, which still names the post being reused.
      if (isPendingReuse) {
        setIsPendingReuse(false)
        // Remove the postId and reuse params from URL without reloading
        const newUrl = new URL(window.location.href)
        newUrl.searchParams.delete('postId')
        newUrl.searchParams.delete('reuse')
        window.history.replaceState({}, '', newUrl.toString())
      }
      
      setShowUnsavedChangesDialog(false)
      setPendingDraftToLoad(null)
      toast.success(tToasts('contentSavedAndDraftLoaded'))
    } catch (error) {
      reportHandledError(error, 'compose.save_draft_before_switch')
      toast.error(tToasts('failedToSaveDraft'), { description: saveRefusalReason(error) })
    } finally {
      setIsSaving(false)
    }
  }, [pendingDraftToLoad, user?.uid, workspaceId, mediaFiles, workspaceMediaUrls, publishMode, scheduledDate, scheduledTime, uploadMediaFiles, persistDraft, clearPersistedState, performLoadDraft, isPendingReuse, tToasts])

  // Manual save draft function
  const handleSaveDraft = async () => {
    if (!user?.uid || !workspaceId) {
      toast.error(tToasts('mustBeLoggedInToSave'))
      return
    }
    
    // Don't save if there's no content
    if (!content.trim()) {
      toast.error(tToasts('pleaseEnterContent'))
      return
    }

    // Schedule and publish already refuse an empty picker; save has to as well
    // now that it can be editing a campaign, where "no accounts selected" would
    // otherwise read as "drop every target" and delete the whole thing.
    if (selectedPlatforms.length === 0) {
      toast.error(tToasts('selectAtLeastOnePlatform'))
      return
    }

    // A scheduled post's Save keeps it scheduled: written in place, at the
    // composer's time when one is set. Unschedule is its own action.
    if (loadedPostStatus === 'scheduled' && draftId) {
      await handleUpdateScheduled({ useComposerTime: true })
      return
    }

    setIsSaving(true)
    
    try {
      // Use currentMediaUrls from draftPostForCanvas as the single source of truth
      // This includes all media (workspace media + local uploads) synced from ComposeCanvas
      const currentMediaUrls = draftPostForCanvas?.content?.mediaUrls || []
      
      // Upload media files if any are attached
      let finalMediaUrls: string[] = []
      
      if (currentMediaUrls.length > 0) {
        // Separate blob URLs (need uploading) from Firebase URLs (already uploaded)
        const blobUrls = currentMediaUrls.filter(url => url.startsWith('blob:'))
        const firebaseUrls = currentMediaUrls.filter(url => url.startsWith('http') || url.startsWith('https'))
        
        // Upload blob URLs if any (temporary local uploads that need to be uploaded)
        if (blobUrls.length > 0) {
          try {
            // Convert blob URLs to MediaFile objects for upload
            const blobFiles: MediaFile[] = await Promise.all(
              blobUrls.map(async (blobUrl) => {
                const response = await fetch(blobUrl)
                const blob = await response.blob()
                const file = new File([blob], `media-${Date.now()}.${blob.type.split('/')[1] || 'png'}`, { type: blob.type })
                return {
                  file,
                  preview: blobUrl,
                  type: blob.type.startsWith('video/') ? 'video' : blob.type.startsWith('image/') ? 'image' : 'other',
                  firebaseUrl: undefined
                }
              })
            )
            
            const uploadedUrls = await uploadMediaFiles(blobFiles)
            finalMediaUrls = [...firebaseUrls, ...uploadedUrls]
          } catch (error) {
            reportHandledError(error, 'compose.save_draft_media_upload');
            toast.error(tToasts('failedToUploadMedia'))
            setIsSaving(false)
            return
          }
        } else {
          // All URLs are already Firebase URLs (workspace media or previously uploaded)
          finalMediaUrls = firebaseUrls
        }
      }

      let scheduledFor: Date | undefined
      if (publishMode === 'schedule' && scheduledDate && scheduledTime) {
        scheduledFor = new Date(`${scheduledDate}T${scheduledTime}:00`)
      } else {
        // For 'now' mode, set a default future time
        scheduledFor = new Date()
        scheduledFor.setMinutes(scheduledFor.getMinutes() + 1)
      }

      // An edit of an existing campaign keeps naming its documents after the
      // save (`persistDraft` sets the new `campaignEdit`), so it can stay open
      // like a single post. Only a brand-new fan-out has nothing to point at.
      const keepsCampaign = campaignEdit !== null && selectedPlatforms.length > 1
      const { savedDraftId } = await persistDraft({ mediaUrls: finalMediaUrls, scheduledFor })
      
      // Remove from cleared drafts list if it was there (user saved again after clearing)
      try {
        const clearedDrafts = JSON.parse(sessionStorage.getItem('clearedDrafts') || '[]')
        const updatedClearedDrafts = clearedDrafts.filter(
          (cleared: string) => cleared !== savedDraftId
        )
        sessionStorage.setItem('clearedDrafts', JSON.stringify(updatedClearedDrafts))
      } catch (error) {
        // error-reporting: log-only — sessionStorage bookkeeping for which
        // drafts were dismissed; a stale entry only re-shows one draft.
        console.error('Error updating cleared drafts:', error)
      }
      
      // Refresh workspace posts to get latest data from DB
      await refreshPosts()
      
      // Refresh available drafts list - force refresh from DB to ensure we have latest data
      // This avoids race condition where workspacePosts might not be updated yet
      await loadAvailableDrafts(true)
      
      if (savedDraftId || keepsCampaign) {
        // Stay on the post. Saving used to clear the composer, so someone
        // reviewing a draft their AI wrote was thrown out of it by the act of
        // keeping it, and had to find it again to schedule it.
        // A draft save writes `status: 'draft'`, which is what a saved
        // failed post now is.
        isDirtyRef.current = false
        statusCheckRef.current = null
        setLoadedPostStatus('draft')
        setLoadedFailure(null)
        setLoadedWaitingAt(null)
        if (savedDraftId) {
          loadedPostIdRef.current = savedDraftId
          const url = new URL(window.location.href)
          if (url.searchParams.get('postId') !== savedDraftId) {
            url.searchParams.set('postId', savedDraftId)
            window.history.replaceState({}, '', url.toString())
          }
        }
      } else {
        // A new fan-out has no single document to stay on: start over.
        setContent('')
        setForkedTexts({})
        setMediaFiles([])
        setWorkspaceMediaUrls([])
        pendingRawPlatformsRef.current = null
        setSelectedPlatforms([])
        setUserTags([])
        setPublishMode('now')
        setScheduledDate('')
        setScheduledTime('')
        dropDayFromUrl()
        setDraftId(null)
        setCampaignEdit(null)
        editor.resetAllState()
        clearPersistedState()
      }

      activation.postCreated({
        status: 'draft',
        via: 'web',
        platform: socialAccounts.find(a => a.id === selectedPlatforms[0])?.platform ?? 'unknown',
      })

      setLastSavedAt(Date.now())
      toast.success(tToasts('draftSavedSuccessfully'))
    } catch (error) {
      reportClientFailure(error, 'compose.save_draft');
      toast.error(tToasts('failedToSaveDraft'), { description: saveRefusalReason(error) })
    } finally {
      setIsSaving(false)
    }
  }

  // The loaded post, or a version of it, is scheduled: Schedule and Post now
  // write over those documents in place (`handleUpdateScheduled`) instead of
  // creating fresh copies, so a send never repeats a post still scheduled.
  const editsScheduledSet = loadedSetIsScheduled(loadedPostStatus, campaignEdit, workspacePosts)

  // Clear draft after successful post
  // The posts a fresh send replaces: a loaded failed post or one held for
  // approval (a saved draft and a scheduled post are sent in place, under
  // their own ids, and replace nothing).
  // Sent with the create so its near-duplicate hint skips them and an AI
  // asking for a deleted draft hears where it went; no posting guard reads it.
  const replacedDraftIds = useMemo(
    () => campaignEdit
      ? Array.from(new Set(Object.values(campaignEdit.postIdByAccount)))
      : (draftId ? [draftId] : []),
    [campaignEdit, draftId],
  )

  /**
   * With the YouTube page on, a YouTube version is handed to that page for its
   * own approval, and the send goes on with the other accounts. Runs first and
   * throws when it cannot be handed over, so nothing is sent and nothing typed
   * is lost. A version without a video stays in the send, which refuses it alone.
   */
  const handOverToYouTube = useCallback(async (
    mediaUrls: string[],
    at: Date | null,
    scheduledIn: string[] = [],
  ): Promise<{ accountIds: string[]; rest: string[]; text: string; texts: Record<string, string>; open: () => void }> => {
    const nothing = { accountIds: [], rest: selectedPlatforms, text: content, texts: forkedTexts, open: () => {} }
    const accountIds = accountsForYouTubePage({ enabled: access.youtubePage, accountIds: selectedPlatforms, accounts: socialAccounts, scheduledIn })
    const video = videoOf(mediaUrls)
    if (!user || !accountIds.length || !video) return nothing
    const [accountId, another] = accountIds
    if (another) throw new ApiResponseError(tToasts('youtube.oneChannel'), 400)
    const answer = await youtubeApi<{ fileId: string }>(user, workspaceId, '/prepare', {
      method: 'POST',
      body: {
        accountId,
        url: video,
        text: forkedTexts[accountId] ?? content,
        config: editor.buildPlatformMetadata([accountId])[accountId] ?? {},
        at: at?.toISOString() ?? null,
        replaces: campaignEdit ? Object.values(campaignEdit.postIdByAccount) : draftId ? [draftId] : [],
      },
    })
    if (!answer.ok) {
      const known = ['already_approved', 'already_on_youtube', 'channel_not_connected', 'outside_library']
      throw new ApiResponseError(tToasts(`youtube.${known.includes(answer.code) ? answer.code : 'other'}`), 400, undefined, answer.code)
    }
    const rest = selectedPlatforms.filter((id) => id !== accountId)
    // One account left sends the shared text, so its own copy becomes it.
    const alone = rest.length === 1
    return {
      accountIds,
      rest,
      text: alone ? (forkedTexts[rest[0]] ?? content) : content,
      texts: alone ? {} : Object.fromEntries(Object.entries(forkedTexts).filter(([id]) => id !== accountId)),
      open: () => router.push(`/workspace/${workspaceId}/youtube?video=${answer.fileId}`),
    }
  }, [access.youtubePage, selectedPlatforms, content, forkedTexts, socialAccounts, user, workspaceId, campaignEdit, draftId, editor, router, tToasts])

  const handleSuccess = useCallback(async (
    isScheduled: boolean = false,
    result?: CreatePostResponse,
    // The send wrote over the loaded documents (a scheduled post published in
    // place): nothing was replaced, so nothing is deleted.
    // `handedOver`: accounts whose version went to the YouTube page, so their drafts go.
    { inPlace = false, handedOver = [] }: { inPlace?: boolean; handedOver?: string[] } = {},
  ) => {
    // The same hint MCP and the API give: this copy reads nearly like another
    // recent post on the account. Informational; the post is already saved.
    const similar = (result?.posts ?? []).flatMap((p) => p.similarRecent ?? [])
    if (similar.length > 0) toast.warning(tToasts('similarRecent', { count: similar.length }))
    // A fresh send (a never-saved post, a loaded failed or held post) creates
    // new documents, so whatever was loaded is now a leftover. For a campaign that is every one of its drafts, not
    // just the one `draftId` names — deleting only that one leaves the other
    // targets sitting in the list as drafts of a post that already went out.
    // Read before the form state below is cleared.
    const goesOutAt = isScheduled && scheduledDate && scheduledTime
      ? new Date(`${scheduledDate}T${scheduledTime}`)
      : null
    // For a campaign, only the targets that went out: the send's per-target
    // result names them, and without one (an older response) the selection
    // that was sent does. A target left out or rejected keeps its draft.
    const sentAccountIds = result?.posts
      ? result.posts
          .filter((p) => p.status === 'queued' && p.accountId)
          .map((p) => p.accountId as string)
      : selectedPlatforms
    const savedVersions: CampaignEdit | null = campaignEdit
      ?? (draftId ? { campaignId: '', postIdByAccount: { [draftAccountIdRef.current ?? loadedPostRef.current?.accountId ?? '']: draftId } } : null)
    const sourceIds = inPlace
      ? (savedVersions ? draftsRetiredBySend(savedVersions, handedOver) : [])
      : campaignEdit
        ? draftsRetiredBySend(campaignEdit, [...sentAccountIds, ...handedOver])
        : (draftId ? [draftId] : [])
    if (inPlace) {
      statusCheckRef.current = null
      setDraftId(null)
      setCampaignEdit(null)
      setLoadedPostStatus(null)
      loadedPostRef.current = null
    }

    // Before the first await, so an autosave racing the delete skips them.
    for (const id of sourceIds) retiredPostIdsRef.current.add(id)

    if (sourceIds.length > 0) {
      try {
        for (const id of sourceIds) {
          await DatabaseService.deleteScheduledPost(id)
        }

        // Remove from cleared drafts list if it was there
        try {
          const clearedDrafts = JSON.parse(sessionStorage.getItem('clearedDrafts') || '[]')
          const updatedClearedDrafts = clearedDrafts.filter(
            (id: string) => !sourceIds.includes(id)
          )
          sessionStorage.setItem('clearedDrafts', JSON.stringify(updatedClearedDrafts))
        } catch (error) {
          // error-reporting: log-only — same sessionStorage bookkeeping as above.
          console.error('Error updating cleared drafts:', error)
        }

        setDraftId(null)
        setCampaignEdit(null)
      } catch (error) {
        // Reported: the draft the user discarded is still there on reload, and
        // nothing told them the delete failed.
        // `deleteScheduledPost` goes through /api/posts/delete and throws an
        // `ApiResponseError` for its refusals; only our own failures file.
        reportClientFailure(error, 'compose.delete_draft')
      }
    }
    
    // Clear persisted state after successful post
    clearPersistedState()
    
    // Clear all form state
    setContent('')
    setMediaFiles([])
    setWorkspaceMediaUrls([])
    pendingRawPlatformsRef.current = null
    setSelectedPlatforms([])
    setForkedTexts({})
    setUserTags([])
    setPublishMode('now')
    setScheduledDate('')
    setScheduledTime('')
    dropDayFromUrl()
    editor.resetAllState()
    // What was loaded went out as new posts: this is a fresh composer now.
    forgetLoadedPost()

    // Refresh posts to get latest data
    await refreshPosts()

    // What actually happened, per account.
    //
    // Publishing is asynchronous — every post goes out through a Cloud Task,
    // "post now" included — so the request can only report what was accepted
    // and which accounts the server refused. For "post now" the outcome toast
    // then follows the queued posts until the worker reports (see
    // `watchPublishOutcomes`); a scheduled post's outcome is hours away and
    // lands in the posts list.
    const posts = result?.posts ?? []
    const accepted = posts.filter(p => p.status === 'queued')
    const rejected = posts.filter(p => p.status !== 'queued')
    const accounts = socialAccountsRef.current

    // A workspace that requires approval holds every send: those posts wait
    // for a yes, with no task, so there is no publish to follow.
    const awaitingApproval = accepted.filter(p => p.pendingApproval)
    const queued = accepted.filter(p => !p.pendingApproval)
    if (awaitingApproval.length > 0) {
      toast.success(tOutcome('sentForApproval'), {
        description: tOutcome('sentForApprovalDescription', { count: awaitingApproval.length }),
        duration: 8000,
        action: { label: tOutcome('viewPosts'), onClick: () => router.push(`/workspace/${workspaceId}/posts`) },
      })
      if (queued.length === 0 && rejected.length === 0) return
    }

    if (rejected.length > 0) {
      const named = rejected
        .map(p => accountLabel(p.accountId, accounts))
        .filter(Boolean)
        .join(', ')
      toast.warning(
        tToasts(isScheduled ? 'campaignScheduledPartial' : 'campaignQueuedPartial', {
          count: accepted.length,
          total: posts.length,
        }),
        { description: tOutcome('notSentTo', { accounts: named }), duration: 12000 }
      )
    }

    if (!isScheduled) {
      // The list read above still has these as `scheduled`; the follower
      // reads it again when they land (#3613).
      followPublish(
        queued
          .filter(p => p.postId)
          .map(p => {
            const account = accounts.find(a => a.id === p.accountId)
            const platform = p.platform ?? account?.platform ?? ''
            return {
              postId: p.postId!,
              platform,
              account: accountLabel(p.accountId, accounts),
              profileUrl: platform === 'tiktok' ? tiktokProfileUrl(account?.accountHandle) : null,
            }
          }),
        {
          onLive: (postIds) => {
            const current = user
            if (!current) return
            void offerAutopilotAfterFirstPublish({
              workspaceId,
              postIds,
              getToken: () => current.getIdToken(),
              t: tAutopilotOffer,
              tSecond: tSecondNetworkOffer,
              navigate: (path) => router.push(path),
              platformName: shortPlatformName,
            })
          },
        }
      )
      return
    }

    if (rejected.length > 0 || queued.length === 0) return
    const first = queued[0]
    const when = goesOutAt && !Number.isNaN(goesOutAt.getTime())
      ? goesOutAt.toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
      : null
    toast.success(
      queued.length > 1 ? tToasts('campaignScheduled', { count: queued.length }) : tOutcome('scheduled'),
      {
        description: when
          ? queued.length > 1
            ? tOutcome('scheduledManyDescription', { when })
            : tOutcome('scheduledDescription', {
                when,
                platform: shortPlatformName(first.platform ?? ''),
                account: accountLabel(first.accountId, accounts) || shortPlatformName(first.platform ?? ''),
              })
          : null,
        duration: 8000,
        action: { label: tOutcome('viewCalendar'), onClick: () => router.push(`/workspace/${workspaceId}/calendar`) },
      }
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftId, campaignEdit, selectedPlatforms, clearPersistedState, refreshPosts, tToasts, tOutcome, scheduledDate, scheduledTime, workspaceId, router, followPublish, forgetLoadedPost])


  // The effect that used to live here stripped TikTok and YouTube from the
  // selection whenever `composeMode` was "posts", which was its default and,
  // once the mode toggle was removed, its permanent value. It only ran on
  // mount and when the account list loaded, so a TikTok target restored from
  // localStorage was silently dropped. Both the mode and the two lists it
  // partitioned are gone.

  // Get workspace-specific posts for ComposeCanvas
  const workspacePostsForCanvas = scheduledPosts.filter(p => p.workspaceId === workspaceId)
  
  // Create draft post for ComposeCanvas if we have content
  // NOTE: This hook must be called before any early returns to maintain hook order
  const draftPostForCanvas: ScheduledPost | null = React.useMemo(() => {
    // Always create a draft post for compose mode, even if empty, so user can start typing
    // Include blob URLs from mediaFiles (local uploads) and Firebase URLs from workspaceMediaUrls (workspace media)
    const blobUrls = mediaFiles
      .map(file => file.preview)
      .filter((url): url is string => !!url && url.startsWith('blob:'))

    // Combine blob URLs with workspace media Firebase URLs
    const previewMediaUrls = [...workspaceMediaUrls, ...blobUrls]

    // Calculate scheduled date
    let scheduledFor = new Date()
    if (publishMode === 'schedule' && scheduledDate && scheduledTime) {
      scheduledFor = new Date(`${scheduledDate}T${scheduledTime}:00`)
    } else {
      // For 'now' mode, set a default future time
      scheduledFor = new Date()
      scheduledFor.setMinutes(scheduledFor.getMinutes() + 1)
    }

    return {
      id: draftId || 'draft-preview',
      workspaceId,
      ownerId: user?.uid || '',
      createdBy: user?.uid || '',
      updatedBy: user?.uid || '',
      createdAt: new Date(),
      updatedAt: new Date(),
      content: {
        text: content,
        mediaUrls: previewMediaUrls, // Include both HTTP and blob URLs
        hashtags: [],
        mentions: [],
        userTags,
      },
      accountId: selectedPlatforms[0],
      scheduledFor,
      status: 'draft' as const,
      platformStatus: {}
    }
  }, [content, mediaFiles, workspaceMediaUrls, selectedPlatforms, userTags, draftId, workspaceId, user?.uid, publishMode, scheduledDate, scheduledTime])

  /**
   * Every selected account's post as the composer would send it now: the
   * same payload the draft save writes (`buildTargetDraftPayload`, forks only
   * across several targets, as the saves do), time excluded. Null while a
   * file is still uploading: its URL is not in the payload yet, so a verdict
   * would say the media is missing.
   */
  const checkTargets = useMemo(() => {
    if (mediaFiles.some(f => !f.firebaseUrl)) return null
    const platformMetadata = buildPlatformMetadata(selectedPlatforms)
    const mediaUrls = [
      ...workspaceMediaUrls,
      ...mediaFiles.map(f => f.firebaseUrl).filter((url): url is string => !!url),
    ]
    const forks = campaignEdit || selectedPlatforms.length > 1 ? forkedTexts : undefined
    return selectedPlatforms.map(accountId => ({
      accountId,
      draft: toWireDraft(buildTargetDraftPayload({
        accountId,
        text: content,
        forkedTexts: forks,
        mediaUrls,
        // Not part of the comparison.
        scheduledFor: new Date(0),
        platformMetadata,
        userTags,
        socialAccounts,
      })),
    }))
  }, [campaignEdit, selectedPlatforms, buildPlatformMetadata, workspaceMediaUrls, mediaFiles, content, forkedTexts, userTags, socialAccounts])

  /**
   * accountId -> the server's newest answer that applies to that account's
   * post as it is now: exactly (`textCurrent`), or with only its text moved,
   * in which case the bar uses the verdicts that do not read the text
   * (`server-readiness.ts`).
   */
  const serverReadiness = useMemo(
    () => (checkTargets && checkTargets.length > 0 ? liveReadiness(serverAnswers, checkTargets) : undefined),
    [serverAnswers, checkTargets],
  )

  // Ask the engine about the post on screen, ~600 ms after the last change.
  // Not for a state the page already has an exact answer for (a save just
  // answered it), not while a file uploads.
  useEffect(() => {
    if (!workspaceId || !checkTargets || checkTargets.length === 0) {
      postChecker.cancel()
      return
    }
    // Asked now and again when the debounce ends: a save that lands in
    // between (the silent save after a media change) answers this state.
    const answered = () => {
      const live = liveReadiness(serverAnswersRef.current, checkTargets)
      return checkTargets.every(target => live[target.accountId]?.textCurrent)
    }
    postChecker.request(workspaceId, checkTargets, { answered })
  }, [workspaceId, checkTargets, postChecker])

  // Handle draft update callback
  const handleDraftUpdate = React.useCallback(async (updates: Partial<ScheduledPost>) => {
    if (!user?.uid || !workspaceId) return

    isDirtyRef.current = true

    // Track if content was updated (for auto-save)
    let contentUpdated = false
    let updatedContent = content

    // Update local state based on updates
    if (updates.content?.text !== undefined) {
      setContent(updates.content.text)
      updatedContent = updates.content.text
      contentUpdated = true
    }
    // The account selection now arrives through `onAccountsChange`, which
    // carries the whole list. This path only ever spoke for one account, so
    // honouring it here would collapse a multi-account selection back to the
    // first every time the canvas persisted a draft.

    if (updates.scheduledFor) {
      const date = new Date(updates.scheduledFor)
      setScheduledDate(toDateInputValue(date))
      const hours = date.getHours().toString().padStart(2, '0')
      const minutes = date.getMinutes().toString().padStart(2, '0')
      setScheduledTime(`${hours}:${minutes}`)
    }
    if (updates.content?.mediaUrls) {
      const mediaUrls = updates.content!.mediaUrls!
      contentUpdated = true
      
      // Separate blob URLs (temporary local uploads) from Firebase URLs (uploaded media)
      const blobUrls = mediaUrls.filter(url => url.startsWith('blob:'))
      const firebaseUrls = mediaUrls.filter(url => !url.startsWith('blob:') && (url.startsWith('http') || url.startsWith('https')))
      
      // All Firebase URLs go to workspaceMediaUrls (single source of truth)
      // ComposeCanvas manages these via keptMediaUrls and syncs them back
      setWorkspaceMediaUrls(firebaseUrls)
      
      // Only track blob URLs in mediaFiles temporarily (they should be uploaded immediately)
      // These are temporary local uploads that haven't been uploaded yet
      setMediaFiles((currentMediaFiles) => {
        const blobUrlsSet = new Set(blobUrls)
        
        // Track existing blob URLs to avoid duplicates
        const existingBlobPreviews = new Set(
          currentMediaFiles
            .filter(f => f.preview?.startsWith('blob:'))
            .map(f => f.preview!)
        )
        
        // Keep existing blob files
        const existingBlobFiles = currentMediaFiles.filter(f => f.preview && blobUrlsSet.has(f.preview))
        
        // Add new blob URLs (temporary local uploads only)
        const newBlobUrls = blobUrls.filter(url => !existingBlobPreviews.has(url))
        const newBlobFiles: MediaFile[] = newBlobUrls.map((url) => ({
          file: new File([], url.split('/').pop() || 'media'),
          preview: url,
          type: url.includes('video') ? 'video' : 'image',
          firebaseUrl: undefined
        }))
        
        // Keep only blob URLs (temporary), Firebase URLs are in workspaceMediaUrls
        return [...existingBlobFiles, ...newBlobFiles]
      })
    }

    // Auto-save to database if content was updated and there's a draftId
    // This ensures AI-applied changes are persisted when user navigates away
    if (contentUpdated && draftId && !retiredPostIdsRef.current.has(draftId)) {
      try {
        // The push's own media list when it changed media: the state set above
        // is not in `draftPostForCanvas` until the next render, and reading
        // that sent the old list (`mediaForCanvasPush`).
        const currentMediaUrls = mediaForCanvasPush(updates, draftPostForCanvas?.content?.mediaUrls || [])
        
        // Separate blob URLs (need uploading) from Firebase URLs (already uploaded)
        const blobUrls = currentMediaUrls.filter(url => url.startsWith('blob:'))
        const firebaseUrls = currentMediaUrls.filter(url => url.startsWith('http') || url.startsWith('https'))
        
        let finalMediaUrls: string[] = firebaseUrls
        
        // Upload blob URLs if any
        if (blobUrls.length > 0) {
          try {
            const blobFiles: MediaFile[] = await Promise.all(
              blobUrls.map(async (blobUrl) => {
                const response = await fetch(blobUrl)
                const blob = await response.blob()
                const file = new File([blob], `media-${Date.now()}.${blob.type.split('/')[1] || 'png'}`, { type: blob.type })
                return {
                  file,
                  preview: blobUrl,
                  type: blob.type.startsWith('video/') ? 'video' : blob.type.startsWith('image/') ? 'image' : 'other',
                  firebaseUrl: undefined
                }
              })
            )
            
            const uploadedUrls = await uploadMediaFiles(blobFiles)
            finalMediaUrls = [...firebaseUrls, ...uploadedUrls]
          } catch (error) {
            reportHandledError(error, 'compose.autosave_media_upload');
            // Continue with Firebase URLs only
          }
        }

        // Save to database. A burst of canvas pushes coalesces in the saver:
        // only the newest state per post is sent.
        const results = await autosaveExisting({
          text: updatedContent,
          mediaUrls: finalMediaUrls,
          scheduledFor: publishMode === 'schedule' && scheduledDate && scheduledTime
            ? new Date(`${scheduledDate}T${scheduledTime}:00`)
            : new Date(Date.now() + 60000),
        })

        // Refresh workspace posts to get latest data
        if (results.some(r => r.ok)) await refreshPosts()
      } catch (error) {
        // Reported precisely BECAUSE it is silent: the comment below is right
        // that we do not interrupt the user, which is also why nothing else
        // would ever surface this. Their AI-generated edit lives only in local
        // state and dies with the tab.
        reportClientFailure(error, 'compose.autosave_after_ai_update')
      }
    }
  }, [user?.uid, workspaceId, setContent, setScheduledDate, setScheduledTime, draftId, content, publishMode, scheduledDate, scheduledTime, uploadMediaFiles, draftPostForCanvas, autosaveExisting, refreshPosts])

  /**
   * Save the edit of a scheduled post in place: Save and Update (the send
   * button in schedule mode) on a post that is already scheduled.
   *
   * The same documents are written over (`saveScheduledEdit`), so they keep
   * their ids, their campaign and their status; a moved time moves the Cloud
   * Task. Until 2026-11-19 this needed Unschedule first, and the send then
   * created every version again and deleted the old ones. The composer stays
   * on the post afterwards.
   *
   * `publishNow`: "Post now" on a scheduled post. The same in-place save, at a
   * minute out on the server's clock (each request says `publishNow`, as the
   * post's page publishes, so a slow device clock is not refused as past), so the edit
   * and the new time go in one request per document and the documents that
   * were scheduled are the ones that publish, under their own ids. Until
   * 2026-11-19 it created fresh copies and deleted the scheduled ones.
   *
   * `sendDraft`: Schedule or Post now on a saved draft (Iker, 2026-11-20: a
   * draft keeps its post id when it is sent). The same in-place save
   * (`saveScheduledEdit` with `draftSend`, planned by `planDraftSend`): each
   * draft goes draft -> scheduled through `updatePost`, which runs every check
   * a fresh schedule does, a refused version fails alone, and an account taken
   * out of the send keeps its draft. Until then the send created fresh posts
   * and deleted the drafts, so their links and an AI's ids died with them.
   */
  const handleUpdateScheduled = useCallback(async ({ useComposerTime, publishNow = false, sendDraft = false }: { useComposerTime: boolean; publishNow?: boolean; sendDraft?: boolean }) => {
    if (!user?.uid || !workspaceId || !draftId) return
    if (selectedPlatforms.length === 0) {
      toast.error(tToasts('selectAtLeastOnePlatform'))
      return
    }
    // Every version is written in turn and the first refusal stops the save,
    // so one failing version would leave the ones before it saved and the
    // rest not (a version could keep its text without its media). Nothing is
    // written until each one passes. A draft send is different: a refused
    // version fails alone and stays a draft (`draftSend`).
    if (!sendDraft && blocksInPlaceSave(selectedPlatforms, platformValidationsRef.current)) {
      toast.error(tActions('disabledReasons.everyVersionValid'))
      return
    }
    const wanted = publishNow
      ? publishNowTime()
      : useComposerTime && (publishMode === 'schedule' || sendDraft) && scheduledDate && scheduledTime
        ? new Date(`${scheduledDate}T${scheduledTime}:00`)
        : null
    if (!publishNow && wanted && wanted <= new Date()) {
      toast.error(tToasts('scheduleTimePassed'))
      return
    }

    const setBusy = publishNow ? setIsPublishing : setIsSaving
    setBusy(true)
    try {
      const currentMediaUrls = draftPostForCanvas?.content?.mediaUrls || []
      const blobUrls = currentMediaUrls.filter(url => url.startsWith('blob:'))
      let mediaUrls = currentMediaUrls.filter(url => url.startsWith('http'))
      if (blobUrls.length > 0) {
        const blobFiles: MediaFile[] = await Promise.all(blobUrls.map(async (blobUrl) => {
          const blob = await (await fetch(blobUrl)).blob()
          const file = new File([blob], `media-${Date.now()}.${blob.type.split('/')[1] || 'png'}`, { type: blob.type })
          return { file, preview: blobUrl, type: blob.type.startsWith('video/') ? 'video' : 'image' }
        }))
        mediaUrls = [...mediaUrls, ...(await uploadMediaFiles(blobFiles))]
      }

      const loaded = loadedPostRef.current
      const edit: CampaignEdit = campaignEdit ?? {
        campaignId: '',
        // The account the draft was last saved to, which a Save may have moved.
        postIdByAccount: { [draftAccountIdRef.current ?? loaded?.accountId ?? selectedPlatforms[0]]: draftId },
      }
      const stored: Record<string, { status?: string; scheduledFor?: Date | string | null; text?: string }> = {}
      for (const postId of Object.values(edit.postIdByAccount)) {
        const post = workspacePosts.find(p => p.id === postId) ?? (loaded?.id === postId ? loaded : undefined)
        if (post) stored[postId] = { status: post.status, scheduledFor: post.scheduledFor as Date | string | undefined, text: composerTextOf(post) }
        // A version the list has not caught up with is one of the drafts
        // being sent, so it is scheduled with them (`scheduledEditTiming`).
        else if (sendDraft) stored[postId] = { status: 'draft' }
      }
      const loadedAt = loaded?.scheduledFor ? new Date(loaded.scheduledFor) : null

      // Versions already scheduled are saved in place, YouTube included.
      const handed = await handOverToYouTube(mediaUrls, publishNow ? null : (wanted ?? loadedAt), sendDraft ? [] : Object.keys(edit.postIdByAccount))
      if (sendDraft && handed.rest.length === 0) {
        await handleSuccess(true, { posts: [] }, { inPlace: true, handedOver: handed.accountIds })
        handed.open()
        return
      }

      const result = await saveScheduledEdit({
        edit: sendDraft ? (withoutHandedOver(edit, handed.accountIds) ?? { campaignId: '', postIdByAccount: {} }) : edit,
        accountIds: handed.rest,
        text: handed.text,
        texts: handed.texts,
        mediaUrls,
        platformMetadata: editor.buildPlatformMetadata(handed.rest),
        userTags: userTagsRef.current,
        socialAccounts: socialAccountsRef.current,
        stored,
        wanted,
        fallback: loadedAt && !Number.isNaN(loadedAt.getTime()) ? loadedAt : null,
        userId: user.uid,
        workspaceId,
        token: await user.getIdToken(),
        fetch: (input, init) => fetch(input, init),
        mintCampaignId: () => crypto.randomUUID(),
        draftSend: sendDraft,
        publishNow,
      })

      if (sendDraft) {
        // Answered like the fresh send it replaces (`handleSuccess`): the
        // composer clears, the outcome is followed for Post now, a refused
        // version is named, and nothing is deleted: these drafts are the posts.
        const accounts = socialAccountsRef.current
        const platformOf = (accountId: string) => accounts.find(a => a.id === accountId)?.platform ?? null
        const sent: CreatePostResponse = {
          campaignId: result.edit.campaignId || undefined,
          posts: [
            ...result.updated.map(p => ({
              accountId: p.accountId,
              platform: platformOf(p.accountId),
              postId: p.postId,
              status: 'queued' as const,
              ...(p.pendingApproval ? { pendingApproval: true as const } : {}),
            })),
            ...result.rejected.map(p => ({
              accountId: p.accountId,
              platform: platformOf(p.accountId),
              ...(p.postId ? { postId: p.postId } : {}),
              status: 'rejected' as const,
            })),
            ...(result.created as NonNullable<CreatePostResponse['posts']>),
          ],
        }
        // `post_created` per version sent, as the fresh send emitted, so the
        // funnel reads the same; `post_scheduled` is the server's.
        emitPostCreated(sent, publishNow ? 'published' : 'scheduled', mediaUrls.length)
        const url = new URL(window.location.href)
        url.searchParams.delete('postId')
        window.history.replaceState({}, '', url.toString())
        await handleSuccess(!publishNow, sent, { inPlace: true, handedOver: handed.accountIds })
        handed.open()
        return
      }

      if (publishNow) {
        // Followed and cleared like any Post now (`handleSuccess`), except
        // that nothing is deleted: these are the documents that go out.
        const accounts = socialAccountsRef.current
        const sent: CreatePostResponse = {
          campaignId: result.edit.campaignId || undefined,
          posts: [
            ...result.updated.map(p => ({
              accountId: p.accountId,
              platform: accounts.find(a => a.id === p.accountId)?.platform ?? null,
              postId: p.postId,
              status: 'queued' as const,
              ...(p.pendingApproval ? { pendingApproval: true as const } : {}),
            })),
            ...(result.created as NonNullable<CreatePostResponse['posts']>),
          ],
        }
        if (result.created.length > 0) {
          emitPostCreated({ campaignId: sent.campaignId, posts: result.created as CreatePostResponse['posts'] }, 'published', mediaUrls.length)
        }
        const url = new URL(window.location.href)
        url.searchParams.delete('postId')
        window.history.replaceState({}, '', url.toString())
        await handleSuccess(false, sent, { inPlace: true })
        handed.open()
        return
      }

      const ids = Object.values(result.edit.postIdByAccount)
      const many = ids.length > 1
      setCampaignEdit(many ? result.edit : null)
      const stayOn = ids.includes(draftId) ? draftId : (ids[0] ?? null)
      setDraftId(stayOn)
      if (loaded && wanted) loadedPostRef.current = { ...loaded, scheduledFor: wanted }
      if (stayOn && stayOn !== draftId) {
        loadedPostIdRef.current = stayOn
        const url = new URL(window.location.href)
        url.searchParams.set('postId', stayOn)
        window.history.replaceState({}, '', url.toString())
      }
      if (result.created.length > 0) {
        emitPostCreated({ campaignId: result.edit.campaignId || undefined, posts: result.created as CreatePostResponse['posts'] }, 'scheduled', mediaUrls.length)
      }
      isDirtyRef.current = false
      baseUpdatedAtRef.current = Date.now()
      clearPersistedState()
      setLastSavedAt(Date.now())
      // Said as soon as the save landed, not after the list refresh: on a
      // big workspace that wait read as no answer at all.
      toast.success(tToasts('scheduledPostUpdated', { count: Math.max(ids.length, 1) }))
      await refreshPosts()
      handed.open()
    } catch (error) {
      if (sendDraft && publishNow) reportClientFailure(error, 'compose.publish_draft_in_place')
      else if (sendDraft) reportClientFailure(error, 'compose.schedule_draft_in_place')
      else if (publishNow) reportClientFailure(error, 'compose.publish_now_in_place')
      else reportClientFailure(error, 'compose.update_scheduled')
      // The post went out while this copy of it was open: say so, read the
      // posts again, and point at its page, which shows it published (#3613).
      if ((error as { code?: unknown } | null)?.code === POST_ALREADY_PUBLISHED) {
        const publishedId = draftId
        sayAlreadyPublished(
          tAlreadyPublished,
          publishedId ? () => router.push(`/workspace/${workspaceId}/posts/${publishedId}`) : undefined
        )
        void refreshPosts()
        return
      }
      if (error instanceof ApiResponseError && error.code === 'post_quota_exceeded') {
        router.push(billingHref({ plan: 'builder', reason: 'post_limit', workspaceId }))
      }
      toast.error(publishNow ? tOutcome('sendFailed') : sendDraft ? tOutcome('scheduleFailed') : tToasts('scheduledPostUpdateFailed'), {
        description: error instanceof Error ? error.message : undefined,
        duration: 12000,
      })
    } finally {
      setBusy(false)
    }
  }, [user, workspaceId, draftId, selectedPlatforms, publishMode, scheduledDate, scheduledTime, draftPostForCanvas, uploadMediaFiles, campaignEdit, workspacePosts, content, forkedTexts, editor, clearPersistedState, refreshPosts, handleSuccess, handOverToYouTube, tToasts, tActions, tOutcome, tAlreadyPublished, router])

  // Handle post now action
  const handlePostNow = useCallback(async () => {
    if (!user?.uid || !workspaceId) {
      toast.error(tToasts('mustBeLoggedInToPost'))
      return
    }

    // Text is required per platform; TikTok and stories need none.
    if (accountsMissingRequiredText({
      selectedAccountIds: selectedPlatforms || [],
      accounts: socialAccounts,
      sharedText: content,
      forkedTexts,
      publishTypes: instagramFacebookPostConfigs,
      hasMedia: mediaFiles.length > 0,
    }).length > 0) {
      toast.error(tToasts('postTextRequired'))
      return
    }

    // Use selectedPlatforms directly (contains account IDs) - save account IDs, not platform names
    if (!selectedPlatforms || selectedPlatforms.length === 0) {
      toast.error(tToasts('selectAtLeastOnePlatform'))
      return
    }

    // Already scheduled: publish those same documents, edits included, rather
    // than fresh copies of them (`handleUpdateScheduled`).
    if (editsScheduledSet && draftId) {
      await handleUpdateScheduled({ useComposerTime: false, publishNow: true })
      return
    }

    // A saved draft goes out as itself, under its own id (`planDraftSend`).
    // Only a never-saved post is created here; a loaded failed post or one
    // held for approval still sends as a fresh copy.
    if (draftId && loadedPostStatus === 'draft') {
      await handleUpdateScheduled({ useComposerTime: false, publishNow: true, sendDraft: true })
      return
    }

    setIsPublishing(true)
    try {
      // Use currentMediaUrls from draftPostForCanvas as the single source of truth
      // This includes all media (workspace media + local uploads) synced from ComposeCanvas
      const currentMediaUrls = draftPostForCanvas?.content?.mediaUrls || []
      let finalMediaUrls: string[] = []
      
      if (currentMediaUrls.length > 0) {
        // Separate blob URLs (need uploading) from Firebase URLs (already uploaded)
        const blobUrls = currentMediaUrls.filter(url => url.startsWith('blob:'))
        const firebaseUrls = currentMediaUrls.filter(url => url.startsWith('http') || url.startsWith('https'))
        
        // Upload blob URLs if any (temporary local uploads that need to be uploaded)
        if (blobUrls.length > 0) {
          // Convert blob URLs to MediaFile objects for upload
          const blobFiles: MediaFile[] = await Promise.all(
            blobUrls.map(async (blobUrl) => {
              const response = await fetch(blobUrl)
              const blob = await response.blob()
              const file = new File([blob], `media-${Date.now()}.${blob.type.split('/')[1] || 'png'}`, { type: blob.type })
              return {
                file,
                preview: blobUrl,
                type: blob.type.startsWith('video/') ? 'video' : 'image'
              }
            })
          )
          const uploadedUrls = await uploadMediaFiles(blobFiles)
          finalMediaUrls = [...firebaseUrls, ...uploadedUrls]
        } else {
          // All URLs are already Firebase URLs (workspace media or previously uploaded)
          finalMediaUrls = firebaseUrls
        }
      }
      
      console.log('Media collection for publish:', {
        currentMediaUrlsCount: currentMediaUrls.length,
        currentMediaUrls,
        finalMediaUrlsCount: finalMediaUrls.length,
        finalMediaUrls
      })

      // Create post to publish immediately
      const scheduledFor = new Date()

      // Log media URLs for debugging
      console.log('Creating post with media URLs:', {
        finalMediaUrlsCount: finalMediaUrls.length,
        finalMediaUrls: finalMediaUrls,
        currentMediaUrlsCount: currentMediaUrls.length
      })

      const handed = await handOverToYouTube(finalMediaUrls, null)
      if (handed.rest.length === 0) {
        await handleSuccess(true, { posts: [] }, { handedOver: handed.accountIds })
        handed.open()
        return
      }

      // Build platformMetadata from platform-specific configs
      const platformMetadata = editor.buildPlatformMetadata(handed.rest)

      // Call API endpoint to create post and Cloud Tasks
      // Pass account IDs directly, not platform names
      const token = await user.getIdToken()
      const response = await fetch('/api/posts/create', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({
          userId: user.uid,
          workspaceId,
            content: {
            text: handed.text,
            ...(finalMediaUrls.length > 0 && { mediaUrls: finalMediaUrls }),
            // Scoped per target by `createPosts`: only LinkedIn posts keep them.
            ...(userTags.length > 0 && { userTags }),
          },
          accountIds: handed.rest,
          ...(Object.keys(handed.texts).length > 0 && { texts: handed.texts }),
          scheduledFor: scheduledFor.toISOString(),
          status: 'scheduled',
          publishNow: true, // Execute Cloud Task immediately
          ...(Object.keys(platformMetadata).length > 0 && { platformMetadata }),
          ...(replacedDraftIds.length > 0 && { replacesPostIds: replacedDraftIds }),
        })
      })

      if (!response.ok) {
        try {
          const contentType = response.headers.get('content-type')
          if (contentType && contentType.includes('application/json')) {
            const errorData = await response.json()
            throw new ApiResponseError(
              errorData.error || errorData.details || 'Failed to create post',
              response.status,
              undefined,
              errorData.code,
            )
          } else {
            await response.text()
            throw new ApiResponseError(
              `Failed to create post: ${response.status} ${response.statusText}`,
              response.status,
            )
          }
        } catch (error) {
          if (error instanceof Error) throw error
          throw new Error('Failed to create post')
        }
      }

      const contentType = response.headers.get('content-type')
      if (!contentType || !contentType.includes('application/json')) {
        const text = await response.text()
        console.error('Expected JSON but got:', contentType, text.substring(0, 200))
        throw new Error('Invalid response format from server')
      }

      const result = await response.json()
      if (!result.success) {
        // Every target was refused: the server's verdict, not a defect here.
        throw new ApiResponseError(result.error || 'Failed to create post', response.status, undefined, result.code)
      }

      // Only `post_created` here. "Post now" queues a Cloud Task exactly like a
      // scheduled post does — nothing has actually been published at this
      // point, and firing post_published from the browser meant the event
      // recorded an intent to publish rather than a publish, while every
      // genuinely scheduled post produced no event at all. The publish worker
      // (src/app/api/posts/publish/[platform]/route.ts) owns it now.
      emitPostCreated(result, 'published', finalMediaUrls.length)

      await handleSuccess(false, result, { handedOver: handed.accountIds })
      handed.open()
    } catch (error) {
      // Only reports when the failure is ours. A 429 plan limit, a 400 from any
      // of the create route's ten validation branches, or "Please reconnect"
      // are all outcomes the server already decided about.
      reportClientFailure(error, 'compose.publish_now')
      // Free's monthly posts are used up: the draft is saved, and Pro is the answer.
      if (error instanceof ApiResponseError && error.code === 'post_quota_exceeded') {
        router.push(billingHref({ plan: 'builder', reason: 'post_limit', workspaceId }))
      }
      const errorMessage = error instanceof Error ? error.message : 'Unknown error'
      const platformNames = selectedPlatforms.map(accountId => {
        const account = socialAccounts.find(a => a.id === accountId)
        return account?.platform || 'x'
      })
      console.error('Post error details:', { errorMessage, platformNames, content: content.substring(0, 50) })
      toast.error(tOutcome('sendFailed'), { description: errorMessage, duration: 12000 })
    } finally {
      setIsPublishing(false)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, workspaceId, content, selectedPlatforms, replacedDraftIds, editsScheduledSet, draftId, loadedPostStatus, handleUpdateScheduled, uploadMediaFiles, handleSuccess, handOverToYouTube, draftPostForCanvas, socialAccounts, tToasts, pinterestBoardIds, pinterestPinTitles, pinterestLinks, tiktokConfigs, youtubeConfigs, instagramReelConfigs, instagramFacebookPostConfigs, forkedTexts, userTags, mediaFiles.length])

  // One send at a time. Each call creates fresh post documents, so a second
  // tap while the first request is in flight is a second post, not a retry:
  // on 2026-10-16 three taps on the mobile schedule sheet (its button stays
  // enabled until the request returns) scheduled the same reel three times,
  // and all three went out. A ref, not state, because the taps land before
  // React re-renders anything disabled.
  const sendInFlightRef = React.useRef(false)
  const sendOnce = useCallback(async (send: () => Promise<void>) => {
    if (sendInFlightRef.current) return
    sendInFlightRef.current = true
    try {
      await send()
    } finally {
      sendInFlightRef.current = false
    }
  }, [])

  // Handle schedule action
  const handleSchedule = useCallback(async () => {
    if (!user?.uid || !workspaceId) {
      toast.error(tToasts('mustBeLoggedInToSchedule'))
      return
    }

    // Text is required per platform; TikTok and stories need none.
    if (accountsMissingRequiredText({
      selectedAccountIds: selectedPlatforms || [],
      accounts: socialAccounts,
      sharedText: content,
      forkedTexts,
      publishTypes: instagramFacebookPostConfigs,
      hasMedia: mediaFiles.length > 0,
    }).length > 0) {
      toast.error(tToasts('postTextRequired'))
      return
    }

    // Use selectedPlatforms directly (contains account IDs) - save account IDs, not platform names
    if (!selectedPlatforms || selectedPlatforms.length === 0) {
      toast.error(tToasts('selectAtLeastOnePlatform'))
      return
    }

    if (!scheduledDate || !scheduledTime) {
      toast.error(tToasts('selectDateAndTime'))
      return
    }

    // The button is already disabled for a past time; this covers the minute
    // that passes between choosing it and pressing, without a round trip the
    // server can only refuse.
    if (isPastSchedule(scheduledDate, scheduledTime)) {
      toast.error(tToasts('scheduleTimePassed'))
      return
    }

    // Already scheduled (the post or a version of it): Update writes over its
    // own documents and keeps them scheduled, instead of sending fresh copies.
    if (editsScheduledSet && draftId) {
      await handleUpdateScheduled({ useComposerTime: true })
      return
    }

    // A saved draft is scheduled as itself, under its own id (`planDraftSend`).
    if (draftId && loadedPostStatus === 'draft') {
      await handleUpdateScheduled({ useComposerTime: true, sendDraft: true })
      return
    }

    setIsSaving(true)
    try {
      // Use currentMediaUrls from draftPostForCanvas as the single source of truth
      // This includes all media (workspace media + local uploads) synced from ComposeCanvas
      const currentMediaUrls = draftPostForCanvas?.content?.mediaUrls || []
      let finalMediaUrls: string[] = []
      
      if (currentMediaUrls.length > 0) {
        // Separate blob URLs (need uploading) from Firebase URLs (already uploaded)
        const blobUrls = currentMediaUrls.filter(url => url.startsWith('blob:'))
        const firebaseUrls = currentMediaUrls.filter(url => url.startsWith('http') || url.startsWith('https'))
        
        // Upload blob URLs if any (temporary local uploads that need to be uploaded)
        if (blobUrls.length > 0) {
          // Convert blob URLs to MediaFile objects for upload
          const blobFiles: MediaFile[] = await Promise.all(
            blobUrls.map(async (blobUrl) => {
              const response = await fetch(blobUrl)
              const blob = await response.blob()
              const file = new File([blob], `media-${Date.now()}.${blob.type.split('/')[1] || 'png'}`, { type: blob.type })
              return {
                file,
                preview: blobUrl,
                type: blob.type.startsWith('video/') ? 'video' : 'image'
              }
            })
          )
          const uploadedUrls = await uploadMediaFiles(blobFiles)
          finalMediaUrls = [...firebaseUrls, ...uploadedUrls]
        } else {
          // All URLs are already Firebase URLs (workspace media or previously uploaded)
          finalMediaUrls = firebaseUrls
        }
      }

      // Create scheduled post
      const scheduledFor = new Date(`${scheduledDate}T${scheduledTime}:00`)

      const handed = await handOverToYouTube(finalMediaUrls, scheduledFor)
      if (handed.rest.length === 0) {
        await handleSuccess(true, { posts: [] }, { handedOver: handed.accountIds })
        handed.open()
        return
      }

      // Build platformMetadata from platform-specific configs
      const platformMetadata = editor.buildPlatformMetadata(handed.rest)

      // Call API endpoint to create post and Cloud Tasks
      // Pass account IDs directly, not platform names
      const token = await user.getIdToken()
      const response = await fetch('/api/posts/create', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({
          userId: user.uid,
          workspaceId,
            content: {
            text: handed.text,
            mediaUrls: finalMediaUrls,
            ...(userTags.length > 0 && { userTags }),
          },
          accountIds: handed.rest,
          ...(Object.keys(handed.texts).length > 0 && { texts: handed.texts }),
          scheduledFor: scheduledFor.toISOString(),
          status: 'scheduled',
          ...(Object.keys(platformMetadata).length > 0 && { platformMetadata }),
          ...(replacedDraftIds.length > 0 && { replacesPostIds: replacedDraftIds }),
        })
      })

      if (!response.ok) {
        try {
          const contentType = response.headers.get('content-type')
          if (contentType && contentType.includes('application/json')) {
            const errorData = await response.json()

            // Check if this is a token validation error with specific accounts
            if (errorData.failedAccounts && Array.isArray(errorData.failedAccounts) && errorData.failedAccounts.length > 0) {
              const platformNames = errorData.failedAccounts
                .map((acc: { platform: string; accountName: string }) => 
                  `${acc.accountName} (${acc.platform.charAt(0).toUpperCase() + acc.platform.slice(1)})`
                )
                .join(', ')
              
              // An expired token is a product outcome, not a defect — AGENTS.md
              // names it by example. `ApiResponseError` is what keeps the catch
              // below from filing an `$exception` for it.
              const errorWithPlatforms = new ApiResponseError(
                `Please reconnect: ${platformNames}`,
                response.status,
                undefined,
                errorData.code,
              )
              // Store the structured data for potential future use
              ;(errorWithPlatforms as Error & { failedAccounts?: unknown }).failedAccounts = errorData.failedAccounts
              throw errorWithPlatforms
            }
            
            throw new ApiResponseError(
              errorData.error || errorData.details || 'Failed to schedule post',
              response.status,
              undefined,
              errorData.code,
            )
          } else {
            await response.text()
            throw new ApiResponseError(
              `Failed to schedule post: ${response.status} ${response.statusText}`,
              response.status,
            )
          }
        } catch (error) {
          if (error instanceof Error) throw error
          throw new Error('Failed to schedule post')
        }
      }

      const contentType = response.headers.get('content-type')
      if (!contentType || !contentType.includes('application/json')) {
        const text = await response.text()
        console.error('Expected JSON but got:', contentType, text.substring(0, 200))
        throw new Error('Invalid response format from server')
      }

      const result = await response.json()
      if (!result.success) {
        // Every target was refused: the server's verdict, not a defect here.
        throw new ApiResponseError(result.error || 'Failed to schedule post', response.status, undefined, result.code)
      }

      emitPostCreated(result, 'scheduled', finalMediaUrls.length)

      await handleSuccess(true, result, { handedOver: handed.accountIds })
      handed.open()
    } catch (error) {
      reportClientFailure(error, 'compose.schedule')
      if (error instanceof ApiResponseError && error.code === 'post_quota_exceeded') {
        router.push(billingHref({ plan: 'builder', reason: 'post_limit', workspaceId }))
      }
      const errorMessage = error instanceof Error ? error.message : 'Unknown error'
      const platformNames = selectedPlatforms.map(accountId => {
        const account = socialAccounts.find(a => a.id === accountId)
        return account?.platform || 'x'
      })
      console.error('Schedule error details:', { errorMessage, platformNames, scheduledDate, scheduledTime })
      toast.error(tOutcome('scheduleFailed'), { description: errorMessage, duration: 12000 })
    } finally {
      setIsSaving(false)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, workspaceId, content, selectedPlatforms, replacedDraftIds, scheduledDate, scheduledTime, editsScheduledSet, draftId, loadedPostStatus, handleUpdateScheduled, uploadMediaFiles, handleSuccess, handOverToYouTube, draftPostForCanvas, socialAccounts, tToasts, pinterestBoardIds, pinterestPinTitles, pinterestLinks, tiktokConfigs, youtubeConfigs, instagramReelConfigs, instagramFacebookPostConfigs, forkedTexts, userTags, mediaFiles.length])

  const guardedSchedule = useCallback(() => sendOnce(handleSchedule), [sendOnce, handleSchedule])
  const guardedPostNow = useCallback(() => sendOnce(handlePostNow), [sendOnce, handlePostNow])

  // Only runs once a save exists: with nothing to age this would be a timer
  // re-rendering the editor every half minute for no visible change.
  useEffect(() => {
    if (lastSavedAt === null) return
    const id = setInterval(() => setNowTick(Date.now()), 30_000)
    return () => clearInterval(id)
  }, [lastSavedAt])

  const savedLabel = useMemo(() => {
    // A save in the background, or one that has not reached the server yet,
    // says so: "saved 2 min ago" would claim the newest edit is safe.
    if (saveStatus === 'saving') return tCompose('savingStatus')
    if (saveStatus === 'retrying') return tCompose('saveRetrying')
    if (saveStatus === 'failed') return tCompose('saveFailed')
    if (lastSavedAt === null) return null
    const mins = Math.floor((nowTick - lastSavedAt) / 60_000)
    return mins < 1 ? tCompose('savedJustNow') : tCompose('savedMinutesAgo', { count: mins })
  }, [saveStatus, lastSavedAt, nowTick, tCompose])

  // A save that ran out of retries goes again as soon as the browser is back
  // online, and closing the tab with one pending asks first. The composer's
  // state and local snapshot hold the text meanwhile.
  useEffect(() => {
    const onOnline = () => draftSaver.retryFailed()
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!draftSaver.hasUnsaved()) return
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('online', onOnline)
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => {
      window.removeEventListener('online', onOnline)
      window.removeEventListener('beforeunload', onBeforeUnload)
    }
  }, [draftSaver])

  // A selection the user made replaces whatever a loaded post was still
  // waiting to resolve, so a post whose account is gone does not hold
  // snapshots back for the rest of the visit.
  const handleAccountsChange = useCallback((accountIds: string[]) => {
    pendingRawPlatformsRef.current = null
    setSelectedPlatforms(accountIds)
  }, [])

  // Wrappers that mark the post as dirty when the user actively changes sidebar settings
  const dirtySetPublishMode = useCallback((mode: 'now' | 'schedule') => {
    isDirtyRef.current = true
    // The user's own pick wins over the one a publish link made.
    if (mode === 'schedule') postNowFromLinkRef.current = false
    dropDayFromUrl()
    setPublishMode(mode)
  }, [])
  const dirtySetScheduledDate = useCallback((date: string) => { isDirtyRef.current = true; dropDayFromUrl(); setScheduledDate(date) }, [])
  const dirtySetScheduledTime = useCallback((time: string) => { isDirtyRef.current = true; setScheduledTime(time) }, [])
  const handleUserTagsChange = useCallback((tags: UserTag[]) => { isDirtyRef.current = true; setUserTags(tags) }, [setUserTags])

  // What of this send goes to the YouTube page first: all of it, a version of it, or nothing.
  const forYouTubePage = editsScheduledSet
    ? []
    : accountsForYouTubePage({ enabled: access.youtubePage, accountIds: selectedPlatforms, accounts: socialAccounts })
  const youtubeReview = !forYouTubePage.length ? null : forYouTubePage.length === selectedPlatforms.length ? 'only' : 'some'

  // "Edit post" once the post exists (opened, or saved once); "New post" before.
  const isEditingPost = loadedPostStatus !== null

  // Early return check must come AFTER all hooks are called
  if (!currentWorkspace) {
    return (
      <div className="flex items-center justify-center h-full">
        <BrandedLoading />
      </div>
    )
  }

  return (
    <div className="flex-1 min-w-0 flex flex-col bg-paper overflow-hidden relative">
      {/* Compose posts sidebar */}
      {showPostsSidebar && (
        <ComposePostsSidebar
          posts={allWorkspacePosts}
          selectedPostId={draftId}
          onPostSelect={handleSidebarPostSelect}
          socialAccounts={socialAccounts}
          selectedPostPlatforms={selectedPlatforms}
          onClose={() => setShowPostsSidebar(false)}
          onClonePost={handleClonePost}
          onDeletePost={handleDeletePost}
          currentPostContent={content}
        />
      )}

      {/* Left sidebar removed — drafts accessed from Posts page */}

      <div className="flex-1 min-h-0 min-w-0 overflow-hidden relative">
          <ComposeCanvas
              // The top bar (bWrAL): where you are, whether it is saved, Save
              // draft, and the send the canvas hands in. The phone keeps the
              // title, Save draft and the way out (qOP2H).
              topbar={(sendButton) => (
                  <header className="flex items-center gap-3 h-[52px] px-4 sm:px-6 border-b border-rule bg-paper">
                    <nav aria-label={tCompose('breadcrumbLabel')} className="hidden md:flex items-center gap-2 min-w-0 font-sans text-[13px]">
                      <Link href={originHref} className="text-ink-muted hover:text-ink">
                        {tCompose(postOriginLabelKey(origin))}
                      </Link>
                      <ChevronRight className="w-3.5 h-3.5 text-ink-muted shrink-0" aria-hidden />
                      {/* Editing comes from a post's details page, so that page is
                          the step back: Calendar (or wherever the post was
                          opened from) > Post details > Edit post. */}
                      {isEditingPost && draftId ? (
                        <>
                          <Link href={withPostOrigin(`/workspace/${workspaceId}/posts/${draftId}`, origin)} className="text-ink-muted hover:text-ink whitespace-nowrap">
                            {tCompose('breadcrumbPostDetails')}
                          </Link>
                          <ChevronRight className="w-3.5 h-3.5 text-ink-muted shrink-0" aria-hidden />
                        </>
                      ) : null}
                      <span className="text-ink truncate">{isEditingPost ? tCompose('editPostTitle') : tCompose('newPostTitle')}</span>
                    </nav>
                    <h1 className="md:hidden font-ibm-plex text-[20px] font-light text-ink truncate">
                      {isEditingPost ? tCompose('editPostTitle') : tCompose('newPostTitle')}
                    </h1>
                    <div className="ml-auto flex items-center gap-2 shrink-0">
                      {savedLabel ? (
                        <span className="hidden sm:inline font-mono text-[11px] text-ink-muted whitespace-nowrap" role="status">
                          {savedLabel}
                        </span>
                      ) : null}
                      {/* A scheduled post's Save and Update do the same write
                          (handleUpdateScheduled at the composer's time), so
                          with Update on screen Save is only a second button
                          for it. It stays on the phone, whose bar has no
                          Update, and in Post now mode, where it is the one way
                          to keep edits without sending. */}
                      {sendButton && loadedPostStatus === 'scheduled' && publishMode === 'schedule' ? null : (
                        <button
                          type="button"
                          onClick={handleSaveDraft}
                          disabled={isSaving || !content.trim()}
                          className={flatButtonClass('neutral')}
                        >
                          {isSaving ? tCompose('saving') : loadedPostStatus === 'scheduled' ? tCompose('saveChanges') : tCompose('saveDraft')}
                        </button>
                      )}
                      {sendButton}
                      {/* Phone only: the tab bar steps aside on Compose, so
                          this is the way back out. */}
                      <button
                        type="button"
                        onClick={() => (isEditingPost && draftId
                          ? window.location.assign(withPostOrigin(`/workspace/${workspaceId}/posts/${draftId}`, origin))
                          : window.history.length > 1 ? window.history.back() : window.location.assign(`/workspace/${workspaceId}/home`))}
                        aria-label={tCompose('close')}
                        className="md:hidden -mr-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-[6px] text-ink hover:bg-band"
                      >
                        <X className="h-5 w-5" />
                      </button>
                    </div>
                  </header>
              )}
              heading={
                <>
                {/* A new workspace with nothing to post to hears why here,
                    before it writes a post it cannot save. */}
                <FirstRunBanner surface="compose" />
                <div className="hidden md:flex flex-col gap-1.5">
                  <div className="flex items-center gap-3 min-w-0">
                    <h1 className="font-ibm-plex font-light text-[26px] leading-[1.15] tracking-[-0.01em] text-ink truncate">
                      {isEditingPost ? tCompose('editPostTitle') : tCompose('newPostTitle')}
                    </h1>
                    <span
                      className={cn(
                        'inline-flex shrink-0 items-center gap-1.5 h-5 px-1.5 rounded-[4px] border font-mono text-[10.5px]',
                        loadedPostStatus === 'pending_approval' ? 'border-flame/30 bg-flame-tint text-flame' : 'border-rule text-ink-soft'
                      )}
                    >
                      <span
                        className={cn(
                          'w-1.5 h-1.5 rounded-full shrink-0',
                          loadedPostStatus === 'scheduled' ? 'bg-info'
                            : loadedPostStatus === 'pending_approval' ? 'bg-flame'
                            : loadedPostStatus === 'failed' && loadedWaitingAt ? 'bg-ink'
                            : loadedPostStatus === 'failed' ? 'bg-danger'
                            : 'bg-ink-muted'
                        )}
                      />
                      {loadedPostStatus === 'scheduled' ? tCompose('statusScheduled')
                        : loadedPostStatus === 'pending_approval' ? tCompose('statusPendingApproval')
                        : loadedPostStatus === 'failed' && loadedWaitingAt ? tCompose('statusWaiting')
                        : loadedPostStatus === 'failed' ? tCompose('statusFailed')
                        : tCompose('statusDraft')}
                    </span>
                  </div>
                </div>
                </>
              }
              workspaceId={workspaceId}
              reviewPosts={workspacePostsForCanvas}
              scheduledPosts={workspacePostsForCanvas}
              socialAccounts={socialAccounts}
              accountsLoading={accountsLoading}
              currentView="post"
              selectedPostId={draftPostForCanvas.id}
              onPostSelect={() => {}}
              onViewChange={() => {}}
              user={user}
              draftPost={draftPostForCanvas}
              onDraftUpdate={handleDraftUpdate}
              serverReadiness={serverReadiness}
              forkedTexts={forkedTexts}
              onPlatformTextsChange={setForkedTexts}
              onAccountsChange={handleAccountsChange}
              selectedAccountIds={selectedPlatforms}
              onUserTagsChange={handleUserTagsChange}
              // Compose page specific props
              mode="compose"
              availableDrafts={availableDrafts}
              isLoadingDrafts={isLoadingDrafts}
              onLoadDraft={loadDraft}
              onHideDraftSelection={() => {
                setShowDraftSelection(false)
              }}
              showDraftSelection={showDraftSelection}
              isSavingDraft={isSaving}
              mobilePreviewOpen={mobilePreviewOpen}
              onMobilePreviewOpenChange={setMobilePreviewOpen}
              onPostNow={guardedPostNow}
              isPosting={isPublishing}
              onSchedule={guardedSchedule}
              publishMode={publishMode}
              scheduledDate={scheduledDate}
              scheduledTime={scheduledTime}
              onPublishModeChange={dirtySetPublishMode}
              onScheduledDateChange={dirtySetScheduledDate}
              onScheduledTimeChange={dirtySetScheduledTime}
              pinterestBoardIds={pinterestBoardIds}
              onPinterestBoardChange={handlePinterestBoardChange}
              pinterestPinTitles={pinterestPinTitles}
              pinterestLinks={pinterestLinks}
              onPinterestPinTitleChange={handlePinterestPinTitleChange}
              onPinterestLinkChange={handlePinterestLinkChange}
              tiktokConfigs={tiktokConfigs}
              onTiktokConfigChange={handleTiktokConfigChange}
              instagramReelConfigs={instagramReelConfigs}
              onInstagramReelConfigChange={handleInstagramReelConfigChange}
              instagramFacebookPostConfigs={instagramFacebookPostConfigs}
              onInstagramFacebookPostConfigChange={handleInstagramFacebookPostConfigChange}
              youtubeConfigs={youtubeConfigs}
              onYoutubeConfigChange={handleYoutubeConfigChange}
              slackChannels={slackChannels}
              onSlackChannelChange={handleSlackChannelChange}
              firstComments={firstComments}
              onFirstCommentChange={handleFirstCommentChange}
              threadParts={threadParts}
              onThreadPartsChange={handleThreadPartsChange}
              replyControls={replyControls}
              onReplyControlChange={handleReplyControlChange}
              topicTags={topicTags}
              onTopicTagChange={handleTopicTagChange}
              googleBusinessCtas={googleBusinessCtas}
              onGoogleBusinessCtaChange={handleGoogleBusinessCtaChange}
              isScheduledPost={loadedPostStatus === 'scheduled'}
              savesVersionsTogether={Boolean(draftId) && (editsScheduledSet || loadedPostStatus === 'scheduled')}
              onPlatformValidationsChange={handlePlatformValidationsChange}
              // Only while the box is blank: that is the moment someone who
              // came for AI-written posts is looking for the button that is
              // not here. Once they are typing, they know what this page is.
              editorNotice={
                isLoadingPost ? <LoadingPostNotice />
                  : loadedPostStatus === 'failed' && loadedWaitingAt ? <WaitingPostNotice at={loadedWaitingAt} />
                  : loadedPostStatus === 'failed' ? <FailedPostNotice advice={loadedFailure} helpHref={loadedFailureHelp} />
                  : !content.trim() ? <AiDraftingHint workspaceId={workspaceId} />
                  : null
              }
              youtubeReview={youtubeReview}
              onUnschedule={handleUnschedule}
              isUnscheduling={isUnscheduling}
              chatResetKey={chatResetKey}
              focusRequest={focusRequest}
              onFocusHandled={handleFocusHandled}
            />
      </div>

      {/* Unsaved Changes Confirmation Dialog */}
      <AlertDialog open={showUnsavedChangesDialog} onOpenChange={setShowUnsavedChangesDialog}>
        <AlertDialogContent className="max-w-xl w-[calc(100%-2rem)] sm:max-w-xl">
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2.5">
              <Save className="h-[18px] w-[18px] shrink-0 text-flame" />
              <span>{tUnsaved('title')}</span>
            </AlertDialogTitle>
            <AlertDialogDescription>
              {tUnsaved('description')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {/* Three ways out, so the order is set explicitly: on a phone the
              primary sits on top, on a wide footer it sits on the right. */}
          <AlertDialogFooter className="flex-col sm:flex-row sm:justify-end">
            <AlertDialogCancel
              disabled={isSaving}
              className="w-full sm:w-auto order-3 sm:order-1 justify-center"
              onClick={() => {
                setShowUnsavedChangesDialog(false)
                setPendingDraftToLoad(null)
                if (isPendingReuse) {
                  // Staying on what was there: the Duplicate link is spent.
                  setIsPendingReuse(false)
                  const url = new URL(window.location.href)
                  url.searchParams.delete('postId')
                  url.searchParams.delete('reuse')
                  window.history.replaceState({}, '', url.toString())
                }
              }}
            >
              {tUnsaved('cancel')}
            </AlertDialogCancel>
            <button
              type="button"
              onClick={handleDiscardAndLoadDraft}
              disabled={isSaving}
              className={raisedButtonClass(
                'neutral',
                'sm',
                'w-full sm:w-auto order-2 justify-center whitespace-normal sm:whitespace-nowrap'
              )}
            >
              {tUnsaved('discardAndLoad')}
            </button>
            <button
              type="button"
              onClick={handleSaveAndLoadDraft}
              disabled={isSaving}
              className={raisedButtonClass(
                'primary',
                'sm',
                'w-full sm:w-auto order-1 sm:order-3 justify-center whitespace-normal sm:whitespace-nowrap'
              )}
            >
              {isSaving ? tUnsaved('saving') : tUnsaved('saveAndLoad')}
            </button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

    </div>
  )
}