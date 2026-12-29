'use client'

import React from 'react'
import type { SlackChannelChoice } from '@/components/workspace/compose/slack-channel-field'
import type { YouTubePostConfig as YoutubeConfig } from '@/lib/platforms/youtube/config'
import { reportHandledError } from '@/lib/error-reporting';
import { reportClientFailure } from '@/lib/client-failure'
import { FileText, Clock, Paperclip, Pencil, Users } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useLocale, useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { Card, CardContent } from '@/components/ui/card'
import { ScheduledPost, SocialAccount, UserTag } from '@/types/database'
import { MediaFile } from '@/components/ui/media-upload'
import { UploadMediaModal } from '@/components/posts/dialogs/upload-media-modal'
import { useMediaPasteDrop } from '@/hooks/use-media-paste-drop'
import { MediaPreviewDialog } from '@/components/posts/dialogs/media-preview-dialog'
import { PostContentEditor } from './compose/post-content-editor'
import { ComposeCounters, ReadinessList, useComposeValidation } from './compose/validation-bar'
import { YouTubeReviewNotice } from './compose/post-notices'
import { ComposeSendButton } from './compose/compose-send-button'
import { blocksInPlaceSave } from './compose/scheduled-edit'
import { MediaSources } from './compose/media-sources'
import { flatButtonClass } from '@/components/ui/flat-button'
import { MediaCarousel } from './compose/media-carousel'
import { ComposeSidebar } from './compose/compose-sidebar'
import type { OptionsField, OptionsFocus } from './compose/options-field'
import { useEdgeResize } from '@/hooks/use-edge-resize'
import { ComposeActions } from './compose/compose-actions'
import { MobileAddMediaSheet, MobileBlockedAlert, MobileComposeBar, MobilePreviewRow, MobilePreviewSheet, MobileScheduleSheet, blockedTargets, useMobileSendBlock } from '@/components/workspace/compose/mobile-compose'
import { readVideoDurationFromFile } from '@/lib/media/video-duration-probe'
import { ComposeAccountPicker, ComposeAccountPickerPlaceholder, ComposeCopyTabs } from './compose/compose-account-picker'
import { DraftSelectionDialog } from './compose/draft-selection-dialog'
import { Drawer, DrawerContent, DrawerTitle } from '@/components/ui/drawer'
import { useIsMobile } from '@/hooks/use-mobile'
import { composeFocusAction, type ComposeFocus, type ComposeFocusRequest } from '@/lib/compose/compose-focus'
import { suggestedTimes as suggestTimes, suggestedTimesFromBest } from '@/lib/compose/suggested-times'
import { useBestTimes } from '@/hooks/use-best-times'
import { toDateInputValue } from '@/lib/compose/schedule-time'
import {
  getPlatformSpecs,
  getRequiredMediaTypes,
  detectMediaTypeFromPath
} from '@/lib/platforms/client'
import {
  validateTextForPlatform,
  PLATFORM_TEXT_LIMITS,
  Platform
} from '@/lib/platforms/common/text-validations'
import { StorageService } from '@/services/storage-service'
import { resolveVideoDurationForUpload } from '@/lib/media/video-duration-probe'
import { uploadAndRegisterComposeMedia, composeMediaTypeFor, uploadFailureDetail, tooLargeLimitBytes, isTypeRefusal, type ComposeUploadStage } from '@/lib/media/compose-upload'
import { formatUploadCap } from '@/lib/media/upload-limits'
import { placeInPickOrder, settleInTurns } from '@/lib/media/upload-queue'
import { browserUploadPauseGate, hiddenPagesSuspendUploads, untilPageVisible } from '@/lib/media/upload-pause'
import { attachedMediaTypes } from '@/lib/media/attached-media'
import { isStorageLimitError, showStorageLimitToast } from '@/lib/media/storage-limit-client'
import { isUnreadableFileError } from '@/lib/media/readable-file'
import type { TikTokPostConfig } from '@/lib/platforms/tiktok/creator-info'
import type { LiveReadiness } from './compose/server-readiness'
import { PostReplies } from './compose/post-replies'
import { accountsWithReplies } from '@/lib/compose/post-replies'
import type { GoogleBusinessCtaConfig, InstagramReelConfig } from '@/hooks/use-post-editor'

// Stable default values to prevent infinite re-render loops.
// Using `prop = {}` in destructuring creates a new object reference every render,
// which cascades through useMemo/useEffect dependency arrays.
/** localStorage key for the compose rail's collapsed state. */
const COMPOSE_RAIL_KEY = 'antwork:compose-rail'

const EMPTY_OBJECT = {} as Record<string, never>
const EMPTY_RECORD_STRING = {} as Record<string, string>
const EMPTY_TIKTOK_CONFIGS = {} as Record<string, TikTokPostConfig>
const EMPTY_REEL_CONFIGS = {} as Record<string, InstagramReelConfig>
const EMPTY_POST_CONFIGS = {} as Record<string, { publishType?: 'timeline' | 'story' | 'reel' }>
const EMPTY_YOUTUBE_CONFIGS = {} as Record<string, { privacyStatus?: string }>

/**
 * What the media picker offers. Must stay consistent with what
 * `isMediaTypeSupported` will actually let through, or the picker advertises
 * formats that are refused the moment they are chosen — which is what it did
 * with AVIF and APNG.
 *
 * WEBP and AVIF are offered because no platform takes them natively but sharp
 * decodes both and `adaptImageForPlatform` converts them on the way out. APNG
 * is deliberately absent: sharp reads it as a static PNG, so accepting it
 * would silently drop the animation.
 */
const COMPOSE_ACCEPT_TYPES =
  'image/jpeg,image/jpg,image/png,image/gif,image/webp,image/avif,video/*,application/pdf'
const EMPTY_FORKED_TEXTS: Record<string, string> = {}
const EMPTY_USER_TAGS: UserTag[] = []

interface ComposeCanvasProps {
  workspaceId: string
  reviewPosts: ScheduledPost[]
  scheduledPosts: ScheduledPost[]
  socialAccounts: SocialAccount[]
  /** The first read of the accounts is still out: `socialAccounts` is empty for that reason, not because there are none. */
  accountsLoading?: boolean
  currentView: 'summary' | 'calendar' | 'post'
  selectedPostId: string | null
  onPostSelect: (postId: string | null) => void
  onViewChange: (view: 'summary' | 'calendar' | 'post') => void
  user: { uid: string } | null
  // For compose page - pass the current draft post
  draftPost?: ScheduledPost | null
  onDraftUpdate?: (updates: Partial<ScheduledPost>) => Promise<void>
  /**
   * accountId -> the server's newest answer that applies to the post on
   * screen (the live check or a draft save, `server-readiness.ts`): the draft
   * phase, which the validation bar shows in place of its own checks, and the
   * send verdict, its only source for empty text, the Pinterest board,
   * TikTok's rules and the daily cap.
   */
  serverReadiness?: Record<string, LiveReadiness>
  // Compose page specific props
  mode?: 'compose' | 'review'
  availableDrafts?: ScheduledPost[]
  isLoadingDrafts?: boolean
  onLoadDraft?: (draft: ScheduledPost) => Promise<void>
  onHideDraftSelection?: () => void
  showDraftSelection?: boolean
  isSavingDraft?: boolean
  onPostNow?: () => Promise<void>
  isPosting?: boolean
  onSchedule?: () => Promise<void>
  publishMode?: 'now' | 'schedule'
  scheduledDate?: string
  scheduledTime?: string
  onPublishModeChange?: (mode: 'now' | 'schedule') => void
  onScheduledDateChange?: (date: string) => void
  onScheduledTimeChange?: (time: string) => void
  // Review mode props
  reviewDecision?: 'approve' | 'draft' | 'discard' | null
  onApprove?: () => void
  onMarkAsDraft?: () => void
  onDiscard?: () => void
  onClearDecision?: () => void
  // Pinterest board selection props
  pinterestBoardIds?: Record<string, string>
  onPinterestBoardChange?: (accountId: string, boardId: string) => void
  // Pinterest pin title props
  pinterestPinTitles?: Record<string, string>
  pinterestLinks?: Record<string, string>
  onPinterestPinTitleChange?: (accountId: string, pinTitle: string) => void
  onPinterestLinkChange?: (accountId: string, link: string) => void
  // TikTok configuration props
  tiktokConfigs?: Record<string, TikTokPostConfig>
  onTiktokConfigChange?: (accountId: string, config: TikTokPostConfig) => void
  // Instagram Reel configuration props
  instagramReelConfigs?: Record<string, InstagramReelConfig>
  onInstagramReelConfigChange?: (accountId: string, config: InstagramReelConfig) => void
  // Instagram/Facebook Post configuration props
  instagramFacebookPostConfigs?: Record<string, { publishType?: 'timeline' | 'story' | 'reel' }>
  onInstagramFacebookPostConfigChange?: (accountId: string, config: { publishType?: 'timeline' | 'story' | 'reel' }) => void
  // YouTube configuration props
  youtubeConfigs?: Record<string, YoutubeConfig>
  onYoutubeConfigChange?: (accountId: string, config: YoutubeConfig) => void
  /** Slack: the channel each Slack post goes to (unset = the account's default). */
  slackChannels?: Record<string, SlackChannelChoice>
  onSlackChannelChange?: (accountId: string, channel: SlackChannelChoice) => void
  // The first comment, per account (every platform that takes one)
  firstComments?: Record<string, string>
  onFirstCommentChange?: (accountId: string, text: string) => void
  /** X: the replies after the post, published as a thread. */
  threadParts?: Record<string, string[]>
  onThreadPartsChange?: (accountId: string, parts: string[]) => void
  /** Threads: who can reply, per account (unset is everyone). */
  replyControls?: Record<string, string>
  onReplyControlChange?: (accountId: string, value: string) => void
  /** Threads: the post's topic, per account (unset is none). */
  topicTags?: Record<string, string>
  onTopicTagChange?: (accountId: string, value: string) => void
  /** Google Business Profile: the post's button, per account. */
  googleBusinessCtas?: Record<string, GoogleBusinessCtaConfig>
  onGoogleBusinessCtaChange?: (accountId: string, config: GoogleBusinessCtaConfig) => void
  /**
   * Per-account copy, keyed by account ID.
   *
   * Absent key = that account uses the shared body. The map only ever holds
   * the accounts the user actually tailored, which is also how the send tells
   * "one post on three networks" from "three posts".
   */
  forkedTexts?: Record<string, string>
  onPlatformTextsChange?: (texts: Record<string, string>) => void
  /** The full account selection, whenever it changes. */
  onAccountsChange?: (accountIds: string[]) => void
  /**
   * Compose: the page's account selection, which the picker shows. A post with
   * a version per network loads as several accounts, and `draftPost.accountId`
   * names only the first, so the picker cannot be fed from the draft alone.
   */
  selectedAccountIds?: string[]
  /**
   * Mention tags, whenever they change. When given, the parent owns them and
   * `draftPost.content.userTags` is the value shown: the compose page persists
   * and reloads them, which local state here never could.
   */
  onUserTagsChange?: (tags: UserTag[]) => void
  // Content change callback (used by review page to sync autosave)
  onContentChange?: (content: string) => void
  // Validation change callback (used by review page to track validation state)
  onValidationChange?: (isValid: boolean) => void
  // Rendered inside the editor card, above the text. The compose page uses it
  // for the "your AI drafts here, not this box" hint while the draft is empty.
  editorNotice?: React.ReactNode
  /** Phone preview sheet, opened from the page header's Preview button. */
  mobilePreviewOpen?: boolean
  onMobilePreviewOpenChange?: (open: boolean) => void
  // Platform change callback (used by review page to sync platform selection for autosave)
  onPlatformsChange?: (platforms: string[]) => void
  // Platforms passed from parent (used in review mode to sync with parent state)
  platforms?: string[]
  // The compose page has a scheduled post open: editable, saved in place
  // (it stays scheduled), with Unschedule as its own action.
  isScheduledPost?: boolean
  /**
   * The send writes over the loaded versions in place and all of them go
   * (a scheduled post, or a set with a scheduled version): it is blocked
   * while any selected version fails its checks.
   */
  savesVersionsTogether?: boolean
  /** Each selected account's verdict, as the account cards show it. */
  onPlatformValidationsChange?: (validations: Record<string, boolean>) => void
  onUnschedule?: () => void
  // True while the unschedule request is in flight
  isUnscheduling?: boolean
  // Incremented to force AI chat reset (e.g. on "New Post")
  chatResetKey?: number
  /** `?focus=` from a deep link: the control to open once the post is loaded. */
  focusRequest?: ComposeFocusRequest | null
  /**
   * The page's top bar, given the send button to place in it (desktop). It
   * is drawn here because the button reads this canvas's checks.
   */
  /** The YouTube version is approved on its own page: all of this post, or one of its versions. */
  youtubeReview?: 'only' | 'some' | null
  topbar?: (sendButton: React.ReactNode) => React.ReactNode  // 52px tall: the rail is pinned under it
  /** The title block at the head of the editor column. */
  heading?: React.ReactNode
  /** Called once per request, with whether anything was opened for it. */
  onFocusHandled?: (focus: ComposeFocus, opened: boolean) => void
}

const EMPTY_VALIDATIONS: Record<string, boolean> = {}

/** The account's own name, for the notice under the tabs. */
function accountLabelFor(accountId: string | null, accounts: SocialAccount[]): string {
  if (!accountId) return ''
  const account = accounts.find((a) => a.id === accountId)
  return account?.accountHandle || account?.accountName || account?.platform || ''
}

/**
 * What the box you are typing in actually does, said in a sentence.
 *
 * The tabs show the structure; this says the consequence, which is the part
 * people get wrong — that editing an account's tab stops it following the
 * shared text, and that it can be put back.
 */
function EditorScopeNotice({
  activeAccount,
  isForked,
  accountLabel,
  sharedCount,
  onRelink,
}: {
  activeAccount: string | null
  isForked: boolean
  accountLabel: string
  sharedCount: number
  onRelink: () => void
}) {
  const t = useTranslations('compose.editor')

  if (activeAccount === null) {
    return (
      <p className="flex items-start gap-2 px-4 pt-3 font-sans text-[12.5px] leading-[18px] text-ink-muted">
        <Users className="w-3.5 h-3.5 mt-0.5 shrink-0" aria-hidden />
        {t('scopeShared', { count: sharedCount })}
      </p>
    )
  }

  // An account still on the shared text needs no line: the tab already says
  // it is open, and typing is how a separate version starts (Iker, 2026-11-17:
  // "redundant"). Once it has its own copy, say so, with the way back.
  if (!isForked) return null

  return (
    <p className="flex flex-wrap items-start gap-x-2 gap-y-1 px-4 pt-3 font-sans text-[12.5px] leading-[18px] text-ink-muted">
      <Pencil className="w-3.5 h-3.5 mt-0.5 shrink-0" aria-hidden />
      <span>{t('scopeTailored', { account: accountLabel })}</span>
      <button
        type="button"
        onClick={onRelink}
        className="font-sans text-[12.5px] font-semibold text-flame hover:underline"
      >
        {t('useSharedText')}
      </button>
    </p>
  )
}


export function ComposeCanvas({
  workspaceId,
  reviewPosts,
  scheduledPosts,
  socialAccounts,
  accountsLoading = false,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  currentView: _currentView,
  selectedPostId,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  onPostSelect: _onPostSelect,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  onViewChange: _onViewChange,
  user,
  draftPost,
  onDraftUpdate,
  serverReadiness,
  mode = 'review',
  availableDrafts = [],
  isLoadingDrafts = false,
  onLoadDraft,
  onHideDraftSelection,
  showDraftSelection = false,
  isSavingDraft = false,
  onPostNow: onPostNowProp,
  isPosting = false,
  onSchedule: onScheduleProp,
  publishMode = 'now',
  scheduledDate = '',
  scheduledTime = '',
  onPublishModeChange,
  onScheduledDateChange,
  onScheduledTimeChange,
  // Review mode props
  reviewDecision,
  onApprove,
  onMarkAsDraft,
  onDiscard,
  onClearDecision,
  // Pinterest board selection props
  pinterestBoardIds = EMPTY_OBJECT,
  onPinterestBoardChange,
  // Pinterest pin title props
  pinterestPinTitles = EMPTY_RECORD_STRING,
  pinterestLinks = EMPTY_RECORD_STRING,
  onPinterestPinTitleChange,
  onPinterestLinkChange,
  // TikTok configuration props
  tiktokConfigs = EMPTY_TIKTOK_CONFIGS,
  onTiktokConfigChange,
  // Instagram Reel configuration props
  instagramReelConfigs = EMPTY_REEL_CONFIGS,
  onInstagramReelConfigChange,
  // Instagram/Facebook Post configuration props
  instagramFacebookPostConfigs = EMPTY_POST_CONFIGS,
  onInstagramFacebookPostConfigChange,
  // YouTube configuration props
  youtubeConfigs = EMPTY_YOUTUBE_CONFIGS,
  youtubeReview = null,
  onYoutubeConfigChange,
  slackChannels,
  onSlackChannelChange,
  firstComments,
  onFirstCommentChange,
  threadParts,
  onThreadPartsChange,
  replyControls,
  onReplyControlChange,
  topicTags,
  onTopicTagChange,
  googleBusinessCtas,
  onGoogleBusinessCtaChange,
  forkedTexts = EMPTY_FORKED_TEXTS,
  onPlatformTextsChange,
  onAccountsChange,
  selectedAccountIds,
  onUserTagsChange,
  onContentChange,
  onValidationChange,
  onPlatformsChange,
  platforms: platformsProp,
  isScheduledPost = false,
  savesVersionsTogether = false,
  onPlatformValidationsChange,
  editorNotice,
  mobilePreviewOpen,
  onMobilePreviewOpenChange,
  onUnschedule,
  isUnscheduling = false,
  focusRequest,
  onFocusHandled,
  topbar,
  heading,
}: ComposeCanvasProps) {
  const tMedia = useTranslations('compose.editor.media')
  const locale = useLocale()
  const tStorage = useTranslations('media.storage')


  // Derive read-only state from review decision or forced (scheduled posts)
  const isReadOnly = reviewDecision != null
  
  // Use draftPost if provided, otherwise use selectedPostId to find post
  const post = draftPost || (selectedPostId ? reviewPosts.find(p => p.id === selectedPostId) : null)
  
  // In compose mode, use draftPost or create a default post
  const displayPost = React.useMemo(() => {
    return mode === 'compose' 
      ? (draftPost || {
          id: 'draft-preview',
          workspaceId,
          ownerId: user?.uid || '',
          createdBy: user?.uid || '',
          updatedBy: user?.uid || '',
          createdAt: new Date(),
          updatedAt: new Date(),
          content: { text: '', mediaUrls: [], hashtags: [], mentions: [] },
          platforms: [],
          scheduledFor: new Date(),
          status: 'draft' as const,
          platformStatus: {}
        } as ScheduledPost)
      : post
  }, [mode, draftPost, post, workspaceId, user?.uid])
  
  // State management
  const [editingPost, setEditingPost] = React.useState<ScheduledPost | null>(displayPost || null)
  const [editContent, setEditContent] = React.useState(displayPost?.content?.text || '')
  const [editDate, setEditDate] = React.useState(displayPost ? toDateInputValue(displayPost.scheduledFor) : '')
  const [editTime, setEditTime] = React.useState(displayPost ? `${displayPost.scheduledFor.getHours().toString().padStart(2, '0')}:${displayPost.scheduledFor.getMinutes().toString().padStart(2, '0')}` : '09:00')
  const [previewTheme, setPreviewTheme] = React.useState<'light' | 'dark'>('light')
  // Collapsed or not is kept per browser: someone who hides the rail to write
  // wants it hidden on the next post too.
  const [composeSidebarCollapsed, setComposeSidebarCollapsedState] = React.useState(
    () => typeof window !== 'undefined' && window.localStorage.getItem(COMPOSE_RAIL_KEY) === 'collapsed'
  )
  const setComposeSidebarCollapsed = React.useCallback((next: boolean | ((prev: boolean) => boolean)) => {
    setComposeSidebarCollapsedState(prev => {
      const value = typeof next === 'function' ? next(prev) : next
      try {
        window.localStorage.setItem(COMPOSE_RAIL_KEY, value ? 'collapsed' : 'open')
      } catch {
        // error-reporting: log-only — private mode or full storage; the rail still toggles, it just is not remembered.
      }
      return value
    })
  }, [])
  // Drag the rail's left edge to resize it; past half the minimum it collapses.
  const composeRail = useEdgeResize({
    side: 'right',
    storageKey: 'antwork:compose-rail-width',
    initial: 448,
    min: 360,
    max: 760,
    collapsed: composeSidebarCollapsed,
    onCollapse: () => setComposeSidebarCollapsed(true),
    onExpand: () => setComposeSidebarCollapsed(false),
  })
  // Each selected TikTok creator's video-length cap, from TikTok's creator
  // info. The sidebar learns it; the validation bar enforces it.
  const [tiktokMaxDurations, setTiktokMaxDurations] = React.useState<Record<string, number>>({})
  const handleTiktokMaxDuration = React.useCallback((accountId: string, maxSec: number | null) => {
    setTiktokMaxDurations(prev => {
      if (maxSec === null) {
        if (!(accountId in prev)) return prev
        const next = { ...prev }
        delete next[accountId]
        return next
      }
      return prev[accountId] === maxSec ? prev : { ...prev, [accountId]: maxSec }
    })
  }, [])
  const [mobileDrawerOpen, setMobileDrawerOpen] = React.useState(false)
  const isMobileDevice = useIsMobile()
  // Bumped when the already-on "When to publish" segment is pressed; the
  // top bar's send button flashes on each bump (#3413).
  const [sendCue, setSendCue] = React.useState(0)
  const cueSendButton = React.useCallback(() => setSendCue((n) => n + 1), [])
  const [localUserTags, setLocalUserTags] = React.useState<UserTag[]>(displayPost?.content?.userTags || [])
  // Controlled by the parent when it handles changes; otherwise local.
  const userTagsControlled = mode === 'compose' && !!onUserTagsChange
  const editUserTags = userTagsControlled
    ? (draftPost?.content?.userTags ?? EMPTY_USER_TAGS)
    : localUserTags
  // Moves synchronously on a change: the editor reports a new mention and then
  // the text containing it in the same tick, and that text change reads this.
  const editUserTagsRef = React.useRef(editUserTags)
  editUserTagsRef.current = editUserTags
  const setEditUserTags = React.useCallback((tags: UserTag[]) => {
    editUserTagsRef.current = tags
    if (userTagsControlled) onUserTagsChange?.(tags)
    else setLocalUserTags(tags)
  }, [userTagsControlled, onUserTagsChange])
  // Tags set from the options panel (Instagram people tags) come with no text
  // edit to carry them into the saved draft, so they save on their own.
  const setEditUserTagsAndSave = React.useCallback((tags: UserTag[]) => {
    setEditUserTags(tags)
    if (!userTagsControlled && draftPost) {
      void onDraftUpdateRef.current?.({ content: { ...draftPost.content, userTags: tags } })
    }
  }, [setEditUserTags, userTagsControlled, draftPost])
  const [selectedPlatformForView, setSelectedPlatformForView] = React.useState<Map<string, string>>(new Map())
  // Single-account: the picker holds a 0-or-1-element array. In review mode,
  // prefer the platforms prop from parent (review page is source of truth);
  // otherwise pull from displayPost.accountId.
  const initialPlatforms = React.useMemo<string[]>(() => {
    if (mode === 'review' && platformsProp) return platformsProp
    return displayPost?.accountId ? [displayPost.accountId] : []
  }, [mode, platformsProp, displayPost?.accountId])
  // In compose mode, we need local state. In review mode, we use the prop from review page.
  const [editPlatformsLocal, setEditPlatformsLocal] = React.useState<string[]>(initialPlatforms)

  // In review mode, use platformsProp directly (review page is source of truth)
  // In compose mode, use local state
  const editPlatforms = (mode === 'review' && platformsProp) ? platformsProp : editPlatformsLocal

  // Keep a ref to avoid stale closure in setEditPlatforms
  const editPlatformsRefLocal = React.useRef(editPlatforms)
  editPlatformsRefLocal.current = editPlatforms

  // Wrapper to update platforms - in review mode, only call onPlatformsChange
  // In compose mode, update local state
  // Uses ref for editPlatforms to keep callback identity stable
  const setEditPlatforms = React.useCallback((value: string[] | ((prev: string[]) => string[])) => {
    // Resolved HERE, against the ref, in both modes — never handed to React as
    // an updater function. React may call an updater during render (it re-runs
    // them on re-render, and twice under StrictMode), so anything a caller puts
    // inside one runs during render too. That is how a `setEditPlatforms(prev =>
    // { ...; onDraftUpdate(...) })` in the add and remove handlers ended up
    // calling setState on ComposePage mid-render:
    //
    //   Cannot update a component (`ComposePage`) while rendering a different
    //   component (`ComposeCanvas`)
    //
    // Resolving eagerly means the value is computed exactly once, at the call,
    // and the handlers keep their side effects outside the state update where
    // they belong.
    const newValue = typeof value === 'function' ? value(editPlatformsRefLocal.current) : value
    // Update the ref immediately so subsequent calls in the same synchronous
    // loop (e.g. multiple onPlatformRemove calls during section switching) see
    // the correct value. Now maintained in BOTH modes, not just review — the
    // compose branch used to leave it stale until the next render.
    editPlatformsRefLocal.current = newValue

    if (mode === 'review' && onPlatformsChange) {
      onPlatformsChange(newValue)
    } else {
      setEditPlatformsLocal(newValue)
    }
  }, [mode, onPlatformsChange])

  const [keptMediaUrls, setKeptMediaUrls] = React.useState<string[]>(displayPost?.content?.mediaUrls || [])
  // Refs to access current values in useEffect without causing dependency issues
  const keptMediaUrlsRef = React.useRef(keptMediaUrls)

  // Sync editPlatformsLocal when initialPlatforms changes (only for compose mode)
  //
  // Unless the selection already leads with that account. Selecting several
  // from an empty selection binds the draft to the first of them, and that
  // binding arriving back here reset the selection to it alone: Select all
  // selected one account.
  React.useEffect(() => {
    if (mode !== 'review') {
      setEditPlatformsLocal(prev =>
        initialPlatforms.length === 1 && prev[0] === initialPlatforms[0] ? prev : initialPlatforms
      )
    }
  }, [initialPlatforms, mode])

  // Compose: the picker follows the page's selection. Every change made here
  // reaches the page through `onAccountsChange`, so this only moves the picker
  // when the page chose: a loaded post with a version per network selects all
  // of its accounts, where the draft's `accountId` (the effect above) names one.
  // Without it the picker showed one account while the page held all of them,
  // and the next pick replaced the page's selection with that one, so a save
  // dropped the other versions (2026-11-17).
  const selectedAccountIdsRef = React.useRef(selectedAccountIds)
  selectedAccountIdsRef.current = selectedAccountIds
  const selectedAccountsKey = selectedAccountIds?.join(',')
  React.useEffect(() => {
    if (mode !== 'compose' || selectedAccountsKey === undefined) return
    const ids = selectedAccountsKey ? selectedAccountsKey.split(',') : []
    if (ids.join(',') !== editPlatformsRefLocal.current.join(',')) {
      editPlatformsRefLocal.current = ids
      setEditPlatformsLocal(ids)
    }
  }, [mode, selectedAccountsKey])

  const [showAvailablePlatforms, setShowAvailablePlatforms] = React.useState(false)
  const [mediaSelectionDialogOpen, setMediaSelectionDialogOpen] = React.useState(false)
  // Phone Compose sheets ("Compose — mobile flow" in antwork.pen).
  const [scheduleSheetOpen, setScheduleSheetOpen] = React.useState(false)
  const [localPreviewOpen, setLocalPreviewOpen] = React.useState(false)
  const previewSheetOpen = mobilePreviewOpen ?? localPreviewOpen
  const setPreviewSheetOpen = onMobilePreviewOpenChange ?? setLocalPreviewOpen
  const [addMediaSheetOpen, setAddMediaSheetOpen] = React.useState(false)
  const [selectedMediaUrls, setSelectedMediaUrls] = React.useState<string[]>([])
  const [selectedMediaIndex, setSelectedMediaIndex] = React.useState<number>(0)
  const [mediaPreviewOpen, setMediaPreviewOpen] = React.useState(false)
  // The media viewer, from a thumbnail under the editor or an image in the
  // preview card.
  const openMediaViewer = React.useCallback((urls: string[], index: number) => {
    setSelectedMediaUrls(urls)
    setSelectedMediaIndex(index)
    setMediaPreviewOpen(true)
  }, [])
  // Always-current refs — eliminates stale closure issues in callbacks.
  // Updated synchronously on every render, so reading .current in any
  // callback always returns the latest value regardless of useCallback recreation timing.
  const editContentRef = React.useRef(editContent)
  editContentRef.current = editContent
  /**
   * Which tab the editor is showing: `null` is the shared text, an account ID
   * is that account's own view.
   *
   * Selecting an account's tab does NOT fork it — the box shows what that
   * account will publish, which is the shared text until someone types. The
   * fork happens on the first keystroke, so browsing the tabs is free.
   */
  const [activeAccount, setActiveAccount] = React.useState<string | null>(null)
  const [platformValidations, setPlatformValidations] = React.useState<Record<string, boolean>>({})
  // The bar's message while a selected account breaks a TikTok rule only the
  // publisher refuses (`ValidationBar`'s `onSendBlockChange`). The buttons are
  // disabled for it; these wrappers stop every other way in (the phone's
  // schedule sheet, a stale click) with the same message.
  const [publisherSendBlock, setSendBlockedReason] = React.useState<string | null>(null)
  // A scheduled post's versions are saved together and the save stops at the
  // first refusal (`saveScheduledEdit`), so "Update 1 of 4" could never do
  // what it said: one marked version blocks the send, as it blocks Save on
  // the page (`handleUpdateScheduled`).
  const tActions = useTranslations('compose.actions')
  const versionsBlockReason = savesVersionsTogether && blocksInPlaceSave(editPlatforms, platformValidations)
    ? tActions('disabledReasons.everyVersionValid')
    : null
  const sendBlockedReason = publisherSendBlock ?? versionsBlockReason
  const sendBlockedReasonRef = React.useRef(sendBlockedReason)
  sendBlockedReasonRef.current = sendBlockedReason
  const onPostNow = React.useMemo(() => onPostNowProp && (async () => {
    if (sendBlockedReasonRef.current) {
      toast.error(sendBlockedReasonRef.current)
      return
    }
    await onPostNowProp()
  }), [onPostNowProp])
  const onSchedule = React.useMemo(() => onScheduleProp && (async () => {
    if (sendBlockedReasonRef.current) {
      toast.error(sendBlockedReasonRef.current)
      return
    }
    await onScheduleProp()
  }), [onScheduleProp])

  // Stable callback for validation changes - avoids infinite re-render loops
  // from inline arrow functions that create new references every render
  const onValidationChangeRef = React.useRef(onValidationChange)
  onValidationChangeRef.current = onValidationChange
  const handleValidationChange = React.useCallback((hasErrors: boolean) => {
    onValidationChangeRef.current?.(!hasErrors)
  }, [])
  const onPlatformValidationsChangeRef = React.useRef(onPlatformValidationsChange)
  onPlatformValidationsChangeRef.current = onPlatformValidationsChange
  React.useEffect(() => {
    onPlatformValidationsChangeRef.current?.(platformValidations)
  }, [platformValidations])

  // Always-current, for uploads that land — or are retried from a toast — long
  // after the callback that started them was created. Reading `draftPost` from
  // that closure would write back a copy of the draft from before the user kept
  // typing.
  const draftPostRef = React.useRef(draftPost)
  draftPostRef.current = draftPost
  const onDraftUpdateRef = React.useRef(onDraftUpdate)
  onDraftUpdateRef.current = onDraftUpdate

  /**
   * Replace the post's media list and persist it to the draft.
   *
   * Computed and persisted OUTSIDE a state updater. React may run an updater
   * during render, so a side effect inside one calls setState on ComposePage
   * mid-render — the same defect the platform handlers had.
   */
  const setPostMedia = React.useCallback((updated: string[]) => {
    // Two uploads finishing back to back must not each append to the same
    // stale list, so the ref moves now rather than on the next render.
    keptMediaUrlsRef.current = updated
    setKeptMediaUrls(updated)
    const current = draftPostRef.current
    if (mode === 'compose' && onDraftUpdateRef.current && current) {
      onDraftUpdateRef.current({
        content: {
          ...current.content,
          mediaUrls: updated.filter((url) => !url.startsWith('blob:') && url.startsWith('http')),
        },
      })
    }
  }, [mode])

  /** Add already-hosted media to the post, skipping anything it already has. */
  const attachMediaUrls = React.useCallback((urls: string[]) => {
    const fresh = urls.filter((url) => !keptMediaUrlsRef.current.includes(url))
    if (fresh.length === 0) return
    setPostMedia([...keptMediaUrlsRef.current, ...fresh])
  }, [setPostMedia])

  /**
   * "Crop to fit" / "Fit with background" from the validation bar, for an
   * image the account's platform refuses for its aspect ratio: the server
   * stores a fitted copy (`/api/workspace/[id]/media/fit`, the engine behind
   * MCP `add_media(fit=…)`) and answers the list with it swapped in. The list
   * goes in as any media edit does, and the draft save writes it; the server
   * writes no post, so a save in flight cannot undo it.
   */
  const [fittingMedia, setFittingMedia] = React.useState(false)
  const handleFitMedia = React.useCallback(async (accountId: string, fitMode: 'crop' | 'pad') => {
    const sent = keptMediaUrlsRef.current.filter((url) => !url.startsWith('blob:') && url.startsWith('http'))
    if (!workspaceId || sent.length === 0) return
    setFittingMedia(true)
    try {
      const { getAuth } = await import('firebase/auth')
      const token = await getAuth().currentUser?.getIdToken()
      const publishType = instagramFacebookPostConfigs[accountId]?.publishType
      const response = await fetch(`/api/workspace/${workspaceId}/media/fit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({
          accountId,
          mediaUrls: sent,
          mode: fitMode,
          ...(publishType ? { platformMetadata: { [accountId]: { publishType } } } : {}),
        }),
      })
      // error-reporting: log-only — an unreadable body is handled as a failure below
      const data = await response.json().catch(() => null) as { mediaUrls?: string[]; fitted?: unknown[] } | null
      if (!response.ok || !Array.isArray(data?.mediaUrls)) {
        // error-reporting: log-only — the route reports its own 5xx; a 4xx is a refusal the toast states.
        toast.error(tMedia('fitFailed'))
        return
      }
      if (!data.fitted?.length) {
        toast.error(tMedia('fitNothing'))
        return
      }
      // Only the files sent are swapped; anything added meanwhile stays.
      const swap = new Map(sent.map((url, i) => [url, data.mediaUrls![i]]))
      const updated = keptMediaUrlsRef.current.map((url) => swap.get(url) ?? url)
      keptMediaUrlsRef.current = updated
      setKeptMediaUrls(updated)
      const current = draftPostRef.current
      if (mode === 'compose' && onDraftUpdateRef.current && current) {
        onDraftUpdateRef.current({
          content: { ...current.content, mediaUrls: updated.filter((url) => !url.startsWith('blob:') && url.startsWith('http')) },
        })
      }
      toast.success(tMedia(fitMode === 'crop' ? 'fitCropped' : 'fitPadded'))
    } catch (error) {
      reportHandledError(error, 'compose_canvas.media_fit')
      toast.error(tMedia('fitFailed'))
    } finally {
      setFittingMedia(false)
    }
  }, [workspaceId, instagramFacebookPostConfigs, mode, tMedia])

  // What the post carries, for the picker's per-post limits (TikTok: one video).
  const attachedTypesForPicker = React.useMemo(
    () => attachedMediaTypes(keptMediaUrls),
    [keptMediaUrls]
  )

  const uploadAndAttachRef = React.useRef<(files: MediaFile[], options?: { resumed?: boolean }) => Promise<void>>(async () => {})
  /** Files with an upload running, so a Retry pressed twice sends each once. */
  const uploadingFilesRef = React.useRef(new WeakSet<File>())

  /**
   * Upload local files, attach whatever landed, and offer a retry for the rest.
   *
   * The one upload path for both the picker and a paste. It used to be two
   * copies of a `Promise.all` with no deadline and an unchecked register POST:
   * one failed file discarded every file that worked, a stalled request left
   * "Uploading…" as the last thing on screen, and a library write our API
   * refused attached the file anyway.
   *
   * The loading toast stays until the last file settles, then becomes the
   * outcome, so there is always something on screen saying where it stands.
   */
  const uploadAndAttach = React.useCallback(async (requested: MediaFile[], options?: { resumed?: boolean }) => {
    const uid = user?.uid
    // A file already going up is not sent a second time beside itself: a
    // second Retry press a second after the first used to start two uploads
    // of one file, which then failed separately (#3498).
    const files = requested.filter((mediaFile) => !uploadingFilesRef.current.has(mediaFile.file))
    if (!uid || !workspaceId || files.length === 0) return

    // A phone suspends the request when the page is hidden (switching apps,
    // locking the screen), and the upload is one PUT, so it dies; a video,
    // the longest upload, is the likeliest to be caught. Say so up front, and
    // notice it.
    const toastId = toast.loading(tMedia('uploading', { count: files.length }), {
      description: isMobileDevice ? tMedia('keepScreenOpen') : undefined,
    })
    // How far along, across every file, in the same toast: a slow upload that
    // is moving looks different from one that has stopped (#3386).
    const sentBytes = files.map(() => 0)
    const totalBytes = files.reduce((sum, mediaFile) => sum + mediaFile.file.size, 0)
    let shownPercent = -1
    // Offline, or a phone hiding the page: uploads pause and carry on by
    // themselves, and a paused file is not a failure (#3517).
    const pause = browserUploadPauseGate({ pauseWhenHidden: hiddenPagesSuspendUploads() })
    const showStatus = () => {
      const progress = shownPercent >= 0 ? tMedia('uploadProgress', { percent: shownPercent }) : ''
      const description = pause.isPaused()
        ? `${progress} ${tMedia('uploadPaused')}`.trim()
        : isMobileDevice ? `${progress} ${tMedia('keepScreenOpen')}`.trim() : progress || undefined
      toast.loading(tMedia('uploading', { count: files.length }), { id: toastId, description })
    }
    const stopPauseNotice = pause.onChange(showStatus)
    const showProgress = (index: number, loaded: number) => {
      sentBytes[index] = loaded
      if (totalBytes <= 0) return
      const percent = Math.min(100, Math.floor((sentBytes.reduce((a, b) => a + b, 0) / totalBytes) * 100))
      if (percent === shownPercent) return
      shownPercent = percent
      showStatus()
    }
    let hiddenDuringUpload = document.visibilityState === 'hidden'
    const noteHidden = () => { if (document.visibilityState === 'hidden') hiddenDuringUpload = true }
    document.addEventListener('visibilitychange', noteHidden)
    files.forEach((mediaFile) => uploadingFilesRef.current.add(mediaFile.file))

    const stages: ComposeUploadStage[] = files.map(() => 'prepare')
    let attachedCount = 0
    // Each file's URL once it lands, by pick position: files attach as they
    // land but sit on the post in the order they were picked (a carousel's).
    const landed: (string | undefined)[] = files.map(() => undefined)
    // A few at a time, each attached or reported the moment it settles (#3517):
    // twenty videos started at once split a phone's uplink twenty ways and all
    // failed, and the ones that did land waited on the slowest before they
    // appeared on the post. Each file's watchdog starts with its own upload.
    // Nothing here rejects outside `settleInTurns`, so every file is released
    // from `uploadingFilesRef` below whatever happens.
    const results = await settleInTurns(
      files,
      async (mediaFile, index) => {
        const { getAuth: getAuthForUpload } = await import('firebase/auth')
        const authToken = await getAuthForUpload().currentUser?.getIdToken()
        // The picker measured video length when the file was chosen, so the
        // platform duration cap is enforceable from the doc alone afterwards —
        // no download, no Cloud Task.
        const durationSeconds = await resolveVideoDurationForUpload(
          mediaFile.file,
          mediaFile.durationSeconds
        )
        return uploadAndRegisterComposeMedia({
          workspaceId,
          file: mediaFile.file,
          userId: uid,
          authToken,
          durationSeconds,
          upload: (id, file, signal, onProgress) => StorageService.uploadWorkspaceMedia(id, file, { signal, onProgress }),
          discard: (url) => {
            StorageService.forgetResumableUpload(mediaFile.file)
            return StorageService.deleteFile(url)
          },
          onStage: (stage) => { stages[index] = stage },
          onProgress: (loaded) => showProgress(index, loaded),
          pause,
        })
      },
      {
        // A queued file waits out a pause rather than starting only to die.
        beforeEach: pause.whenResumed,
        onSettled: (result, index) => {
          const mediaFile = files[index]
          // The file is done either way: a Retry may send it again now.
          uploadingFilesRef.current.delete(mediaFile.file)
          if (result.status === 'fulfilled') {
            attachedCount += 1
            landed[index] = result.value
            setPostMedia(placeInPickOrder(keptMediaUrlsRef.current, landed, result.value))
            URL.revokeObjectURL(mediaFile.preview)
            // In the library now: the next upload of this file is a new object.
            StorageService.forgetResumableUpload(mediaFile.file)
            return
          }
          // Tiered by `reportClientFailure`: a deadline or a refusal from our
          // own route is counted as `client_flow_failed`; only a failure
          // nothing else explains — the storage PUT, our own code — files an
          // `$exception`.
          reportClientFailure(result.reason, 'compose_canvas.media_upload', {
            mediaType: composeMediaTypeFor(mediaFile.file),
            // What the browser called it (empty for a file it could not type):
            // a type, not a name, so nothing personal.
            mimeType: mediaFile.file.type || 'none',
            sizeBytes: mediaFile.file.size,
            fileCount: files.length,
            ...uploadFailureDetail(stages[index], result.reason),
          })
        },
      }
    )
    document.removeEventListener('visibilitychange', noteHidden)
    stopPauseNotice()
    files.forEach((mediaFile) => uploadingFilesRef.current.delete(mediaFile.file))

    const failed = files.filter((_, index) => results[index].status === 'rejected')
    const timedOut = results.some(
      (result) => result.status === 'rejected' && (result.reason as { name?: unknown } | null)?.name === 'TimeoutError'
    )

    if (failed.length === 0) {
      toast.success(tMedia('uploaded', { count: attachedCount }), { id: toastId, description: undefined })
      return
    }

    // The plan's media storage is full: retrying cannot help, upgrading or
    // deleting files can, and the toast links to the plan page.
    const storageRefusal = results
      .map((result) => (result.status === 'rejected' ? result.reason : null))
      .find(isStorageLimitError)
    if (storageRefusal) {
      showStorageLimitToast(storageRefusal, tStorage, { id: toastId })
      return
    }

    // Interrupted by the page being hidden where the gate did not pause (a
    // browser that suspended a hidden page we took for a desktop one): try
    // once more by itself as soon as the user is back, instead of leaving a
    // Retry button they have to find.
    if (hiddenDuringUpload && !options?.resumed) {
      toast.loading(tMedia('uploadResuming'), { id: toastId, description: undefined })
      await untilPageVisible()
      toast.dismiss(toastId)
      await uploadAndAttachRef.current(failed, { resumed: true })
      return
    }
    // Files the browser could not read (empty or gone from disk, #3061) say
    // so, with what to do, when that is all that went wrong.
    const rejections = results.flatMap((result) => (result.status === 'rejected' ? [result.reason] : []))
    const unreadable = rejections.filter(isUnreadableFileError).length
    // Refused for its size or type: say which, and what to do, rather than
    // "couldn't be uploaded" for a file that will never upload as it is.
    const tooLarge = rejections.map(tooLargeLimitBytes).filter((limit): limit is number => limit !== null)
    const wrongType = rejections.filter(isTypeRefusal).length
    toast.error(
      timedOut
        ? tMedia('uploadTimedOut', { count: failed.length })
        : unreadable === failed.length
          ? tMedia('fileUnreadable', { count: failed.length })
          : tooLarge.length === failed.length && Math.max(...tooLarge) > 0
            ? tMedia('fileTooLarge', { count: failed.length, limit: formatUploadCap(Math.max(...tooLarge)) })
            : wrongType === failed.length
              ? tMedia('fileTypeRefused', { count: failed.length })
              : tMedia('uploadFailed', { count: failed.length }),
      {
        id: toastId,
        // Stays until dismissed or retried: an error that fades on its own is
        // the silent failure this replaces, just slower.
        duration: Infinity,
        description: attachedCount > 0 ? tMedia('uploadPartial', { count: attachedCount }) : undefined,
        action: {
          label: tMedia('retryUpload'),
          onClick: () => { void uploadAndAttachRef.current(failed) },
        },
        // Why uploads stop and what helps (`/docs/troubleshooting/media#web-upload`), in a new tab.
        cancel: {
          label: tMedia('howToFix'),
          onClick: () => { window.open(`${locale === 'es' ? '/es' : ''}/docs/troubleshooting/media#web-upload`, '_blank', 'noopener') },
        },
      }
    )
  }, [user?.uid, workspaceId, setPostMedia, tMedia, tStorage, isMobileDevice, locale])
  uploadAndAttachRef.current = uploadAndAttach

  // Paste (anywhere on the page) and drop (on the editor card), through the
  // one hook every media surface shares. Files upload like a pick; an image
  // pasted as a link is stored server-side and attached as a library file.
  // The picker, when open, takes the paste instead (the hook's owner stack).
  const { dragActive: mediaDragActive, dropHandlers: mediaDropHandlers } = useMediaPasteDrop({
    workspaceId,
    enabled: !isReadOnly && !!user?.uid && !!workspaceId,
    onFiles: (files) => {
      void uploadAndAttach(files.map((file) => ({
        file,
        preview: URL.createObjectURL(file),
        type: file.type.startsWith('video/') ? 'video' : file.type.startsWith('image/') ? 'image' : 'pdf',
      })))
    },
    onIngested: (media) => attachMediaUrls([media.url]),
  })

  // Compute validation context for AI chat tab
  const aiChatValidationContext = React.useMemo(() => {
    const textToValidate = editContent
    let platformName: Platform | null = null

    if (editPlatforms.length > 0) {
      // In non-optimized mode, validate against the most restrictive platform
      // Find the platform with the smallest character limit
      let smallestLimit = Infinity
      for (const platformId of editPlatforms) {
        const account = socialAccounts.find(acc => acc.id === platformId)
        if (account) {
          const platform = account.platform.toLowerCase() as Platform
          const limit = PLATFORM_TEXT_LIMITS[platform]
          if (limit && limit < smallestLimit) {
            smallestLimit = limit
            platformName = platform
          }
        }
      }
    }

    if (!platformName) {
      return { errors: [], characterLimit: undefined }
    }

    const validation = validateTextForPlatform(platformName, textToValidate)
    const errors: string[] = []

    if (!validation.valid && validation.error) {
      errors.push(validation.error)
    }

    return {
      errors,
      characterLimit: validation.maxLength,
    }
  }, [editContent, editPlatforms, socialAccounts])

  // Helper function to check if video media is present
  const hasVideoMedia = React.useCallback((keptUrls: string[], newFiles: MediaFile[]): boolean => {
    const hasVideos = keptUrls.some(url => {
      if (!url) return false
      
      try {
        // Extract path before query parameters for Firebase Storage URLs
        const urlWithoutQuery = url.split('?')[0]
        
        // Decode URL-encoded path to properly detect file extensions
        // Firebase Storage URLs have encoded paths like: .../o/workspaces%2Fid%2Fmedia%2Ffile.mp4
        let decodedUrl = urlWithoutQuery
        try {
          decodedUrl = decodeURIComponent(urlWithoutQuery)
        } catch {
          // error-reporting: log-only — a Firebase Storage path that will not
          // percent-decode is used as-is; the extension test below still runs.
          decodedUrl = urlWithoutQuery
        }
        
        const type = detectMediaTypeFromPath(decodedUrl)
        // Also check if URL contains video extension anywhere (for Firebase Storage URLs)
        // Check both encoded and decoded versions
        const hasVideoExtension = /\.(mp4|mov|avi|wmv|flv|webm|mkv|m4v|3gp)(\?|$|%|&)/i.test(urlWithoutQuery) ||
                                 /\.(mp4|mov|avi|wmv|flv|webm|mkv|m4v|3gp)(\?|$|%|&)/i.test(decodedUrl) ||
                                 /\.(mp4|mov|avi|wmv|flv|webm|mkv|m4v|3gp)(\?|$|%|&)/i.test(url)
        return type === 'video' || hasVideoExtension
      } catch {
        // error-reporting: log-only — a URL that will not parse falls through
        // to the raw-string extension test.
        return /\.(mp4|mov|avi|wmv|flv|webm|mkv|m4v|3gp)(\?|$|%|&)/i.test(url)
      }
    }) || newFiles.some(file => {
      // Check file.type property first (set when workspace media is selected)
      if (file.type === 'video') return true
      
      // Check file.file.type for local uploads
      if (file.file?.type?.startsWith('video/')) return true
      
      // Check firebaseUrl or preview URL for video detection (workspace media)
      const urlToCheck = file.firebaseUrl || file.preview
      if (urlToCheck && (urlToCheck.startsWith('http') || urlToCheck.startsWith('https'))) {
        try {
          const urlWithoutQuery = urlToCheck.split('?')[0]
          let decodedUrl = urlWithoutQuery
          try {
            decodedUrl = decodeURIComponent(urlWithoutQuery)
          } catch {
            // error-reporting: log-only — an undecodable Storage path is used
            // as-is; the extension test below still runs.
            decodedUrl = urlWithoutQuery
          }
          const type = detectMediaTypeFromPath(decodedUrl)
          const hasVideoExtension = /\.(mp4|mov|avi|wmv|flv|webm|mkv|m4v|3gp)(\?|$|%|&)/i.test(urlToCheck) ||
                                   /\.(mp4|mov|avi|wmv|flv|webm|mkv|m4v|3gp)(\?|$|%|&)/i.test(decodedUrl)
          return type === 'video' || hasVideoExtension
        } catch {
          // error-reporting: log-only — falls through to the raw-string
          // extension test.
          return /\.(mp4|mov|avi|wmv|flv|webm|mkv|m4v|3gp)(\?|$|%|&)/i.test(urlToCheck || '')
        }
      }
      
      return false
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
    const hasVideo = hasVideoMedia(keptUrls, newFiles)

    // Instagram and Pinterest are always selectable - validation bar will warn if media is missing
    if (platform === 'instagram' || platform === 'pinterest') {
      return { canSelect: true }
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
  }, [hasVideoMedia])

  // Update refs when state changes
  React.useEffect(() => {
    keptMediaUrlsRef.current = keptMediaUrls
  }, [keptMediaUrls])

  // Sync media state when draftPost changes in compose mode
  React.useEffect(() => {
    if (mode === 'compose') {
      const draftMediaUrls = draftPost?.content?.mediaUrls || []
      // Filter out blob URLs - they should be uploaded immediately, but handle legacy drafts
      const firebaseUrls = draftMediaUrls.filter(url => 
        !url.startsWith('blob:') && (url.startsWith('http') || url.startsWith('https'))
      )
      
      // Helper to normalize URLs for comparison (remove query params and fragments)
      const normalizeUrl = (url: string) => url.split('?')[0].split('#')[0]
      
      // Update keptMediaUrls with Firebase URLs from draft
      const currentKeptMediaUrls = keptMediaUrlsRef.current
      const normalizedKeptUrls = new Set(currentKeptMediaUrls.map(normalizeUrl))
      const updatedKeptMediaUrls = firebaseUrls.filter(url => {
        const normalized = normalizeUrl(url)
        return !normalizedKeptUrls.has(normalized)
      })
      
      if (updatedKeptMediaUrls.length > 0) {
        setKeptMediaUrls(prev => {
          const existingNormalized = new Set(prev.map(normalizeUrl))
          const newUrls = updatedKeptMediaUrls.filter(url => {
            const normalized = normalizeUrl(url)
            return !existingNormalized.has(normalized)
          })
          return [...prev, ...newUrls]
        })
      }
      
      // All media should be in keptMediaUrls as Firebase URLs
      // Legacy blob URLs in drafts are filtered out above
    }
  }, [mode, draftPost?.content?.mediaUrls, draftPost?.id])

  // Single-account: just return the post's base text.
  const getPostText = React.useCallback((post: ScheduledPost): string => {
    // Single-account: post has one bound text, no per-platform variants.
    return post.content.text
  }, [])

  // Track which post ID we've initialized to avoid re-initializing on effect re-runs
  const initializedPostIdRef = React.useRef<string | null>(null)

  // Initialize editing state when post changes (but not in compose mode when draftPost exists)
  React.useEffect(() => {
    // Skip this effect in compose mode - we handle it separately
    if (mode === 'compose') return

    if (displayPost) {
      // Only fully initialize when switching to a different post
      // This prevents re-initializing (and overwriting user edits) when the effect
      // re-runs due to other dependency changes like getPostText
      const isNewPost = initializedPostIdRef.current !== displayPost.id

      if (isNewPost) {
        initializedPostIdRef.current = displayPost.id
        setEditingPost(displayPost)
        const postText = getPostText(displayPost)
        setEditContent(postText)
        setEditDate(toDateInputValue(displayPost.scheduledFor))
        const hours = displayPost.scheduledFor.getHours().toString().padStart(2, '0')
        const minutes = displayPost.scheduledFor.getMinutes().toString().padStart(2, '0')
        setEditTime(`${hours}:${minutes}`)
        // In review mode the review page is the source of truth (via
        // platformsProp). Otherwise feed the picker from the post's bound
        // accountId — single-account model.
        if (mode !== 'review') {
          setEditPlatforms(displayPost.accountId ? [displayPost.accountId] : [])
        }
        setKeptMediaUrls(displayPost.content?.mediaUrls || [])
      }
    }
  }, [displayPost?.id, getPostText, socialAccounts, mode]) // eslint-disable-line react-hooks/exhaustive-deps

  // Single-account: no platform-specific text variants to sync.

  // Sync content changes back to parent (review page) for autosave
  React.useEffect(() => {
    if (mode === 'review' && onContentChange) {
      onContentChange(editContent)
    }
  }, [editContent, mode, onContentChange])

  // Read, not depended on, by the sync below: depending on them would make a
  // date picked in the canvas re-run the sync and snap back to the draft's.
  const editDateRef = React.useRef(editDate)
  editDateRef.current = editDate
  const editTimeRef = React.useRef(editTime)
  editTimeRef.current = editTime

  // Track previous draftPost.id to detect when a new draft is loaded
  const prevDraftPostIdRef = React.useRef<string | undefined>(undefined)
  
  // Extract complex expressions for dependency array
  const draftPostMediaUrls = React.useMemo(() => 
    draftPost?.content?.mediaUrls?.join(',') || '', 
    [draftPost?.content?.mediaUrls]
  )
  const draftPostPlatforms = React.useMemo(() =>
    draftPost?.accountId || '',
    [draftPost?.accountId]
  )
  
  // In compose mode, sync state with draftPost updates (but don't reset platforms when content changes)
  React.useEffect(() => {
    if (mode === 'compose' && draftPost) {
      const postText = getPostText(draftPost)
      const isNewDraft = prevDraftPostIdRef.current !== draftPost.id
      
      // Always sync content when loading a new draft (draftPost.id changed)
      // Also sync if postText is empty (draft was cleared after posting) to clear editContent
      // Otherwise, only sync if editContent is empty (to avoid overwriting user input)
      if (isNewDraft || (postText !== editContent && (!editContent || !postText))) {
        setEditContent(postText)
        prevDraftPostIdRef.current = draftPost.id
      }
      
      // Only sync platforms when loading a new draft (draftPost.id changed)
      // Don't sync on every draftPost update to avoid overwriting user selections
      // When user selects platforms, they flow: editPlatforms -> onDraftUpdate -> selectedPlatforms -> draftPostForCanvas
      // Sync the picker to the draft's bound account when loading a new draft.
      if (isNewDraft) {
        const pageSelection = selectedAccountIdsRef.current
        setEditPlatforms(
          pageSelection && pageSelection.length > 0
            ? pageSelection
            : (draftPost.accountId ? [draftPost.accountId] : [])
        )
      }
      
      // Always update media when loading a new draft, otherwise only if it changed
      // Include both Firebase URLs (http/https) and blob URLs (temporary local uploads like AI-generated images)
      const draftMediaUrls = (draftPost.content?.mediaUrls || []).filter(url =>
        url.startsWith('blob:') || url.startsWith('http') || url.startsWith('https')
      )
      const currentMediaStr = [...keptMediaUrls].sort().join(',')
      const draftMediaStr = [...draftMediaUrls].sort().join(',')
      if (isNewDraft || currentMediaStr !== draftMediaStr) {
        setKeptMediaUrls(draftMediaUrls)
      }
      
      // Only when the value moved. This effect runs on every keystroke (the
      // parent rebuilds draftPost, scheduledFor included, as each character
      // lands), and an unconditional set queued one more synchronous render
      // per keystroke while typing fast. Past 50 in a row React threw
      // "Maximum update depth exceeded" and dropped that keystroke: a letter
      // about 50 characters into every fast-typed post (2026-10-24).
      if (draftPost.scheduledFor) {
        const date = toDateInputValue(draftPost.scheduledFor)
        const hours = draftPost.scheduledFor.getHours().toString().padStart(2, '0')
        const minutes = draftPost.scheduledFor.getMinutes().toString().padStart(2, '0')
        const time = `${hours}:${minutes}`
        if (date !== editDateRef.current) setEditDate(date)
        if (time !== editTimeRef.current) setEditTime(time)
      }
      
    }
  }, [mode, draftPost, draftPostMediaUrls, draftPostPlatforms, editContent, keptMediaUrls, getPostText, socialAccounts, setEditPlatforms])

  // A picked day or time only changes the composer's state
  // (`onScheduledDateChange` / `onScheduledTimeChange`): the post moves when
  // Save or Update sends it with the text, every version at once. Until
  // 2026-12-01 the picker also wrote the time alone to the one open document
  // (`PUT /api/posts/update`), so a scheduled post moved before Update was
  // pressed, or without it (#3682).

  // In compose mode, use keptMediaUrls or draftPost media, otherwise use post media
  const currentMediaUrls = React.useMemo(() => {
    const baseUrls = mode === 'compose' 
      ? (keptMediaUrls.length > 0 ? keptMediaUrls : (draftPost?.content?.mediaUrls || []))
      : (editingPost?.id === displayPost?.id && keptMediaUrls.length > 0
          ? keptMediaUrls
          : (displayPost?.content?.mediaUrls || []))
    
    // Filter out blob URLs - all media should be Firebase URLs
    return baseUrls.filter(url => 
      !url.startsWith('blob:') && (url.startsWith('http') || url.startsWith('https'))
    )
  }, [mode, keptMediaUrls, draftPost?.content?.mediaUrls, editingPost?.id, displayPost?.id, displayPost?.content?.mediaUrls])

  // On a phone, Add media opens a sheet like Schedule does; desktop keeps
  // the picker dialog. The sheet's "library" row opens that same dialog.
  const openAddMedia = React.useCallback(() => {
    if (isMobileDevice && mode === 'compose') setAddMediaSheetOpen(true)
    else setMediaSelectionDialogOpen(true)
  }, [isMobileDevice, mode])

  // Deep-link focus (`?focus=media|settings|schedule|publish`). The page asks once the
  // post is loaded; each request id is honoured once.
  const [datePickerOpenSignal, setDatePickerOpenSignal] = React.useState(0)
  const [optionsFocus, setOptionsFocus] = React.useState<OptionsFocus | null>(null)
  const handledFocusRef = React.useRef<number | null>(null)
  React.useEffect(() => {
    if (!focusRequest || mode !== 'compose' || handledFocusRef.current === focusRequest.id) return
    handledFocusRef.current = focusRequest.id
    const action = composeFocusAction(focusRequest.target, { isMobile: isMobileDevice, readOnly: isReadOnly })
    const accountId = editPlatformsRefLocal.current[0] ?? draftPost?.accountId
    switch (action) {
      case 'open-media-dialog':
        setMediaSelectionDialogOpen(true)
        break
      case 'open-media-sheet':
        setAddMediaSheetOpen(true)
        break
      case 'open-date-picker':
        setComposeSidebarCollapsed(false)
        onPublishModeChange?.('schedule')
        setDatePickerOpenSignal(focusRequest.id)
        break
      case 'open-schedule-sheet':
        if (!onSchedule) {
          onFocusHandled?.(focusRequest.target, false)
          return
        }
        onPublishModeChange?.('schedule')
        setScheduleSheetOpen(true)
        break
      case 'open-options-rail':
        setComposeSidebarCollapsed(false)
        setOptionsFocus({ accountId, id: focusRequest.id })
        break
      case 'open-options-drawer':
        // The phone has no rail: its options live in the same drawer the
        // review page opens, which compose renders only for this.
        setOptionsFocus({ accountId, id: focusRequest.id })
        setMobileDrawerOpen(true)
        break
      case 'select-post-now':
        // "Publish now" from the chat: the rail opens on Post now, and the
        // user's click on it is what sends. Nothing is published from here.
        setComposeSidebarCollapsed(false)
        onPublishModeChange?.('now')
        break
    }
    onFocusHandled?.(focusRequest.target, action !== null)
  }, [focusRequest, mode, isMobileDevice, isReadOnly, draftPost?.accountId, onPublishModeChange, onSchedule, onFocusHandled])

  // The phone sheet's suggested times, for the desktop date picker too: the
  // first chosen account's best times (lib/best-times) on the chosen day,
  // else the workspace-wide reading.
  const bestTimes = useBestTimes(workspaceId, mode === 'compose' ? editPlatforms[0] : undefined)
  const suggestedTimes = React.useMemo(
    () => (bestTimes ? suggestedTimesFromBest(bestTimes, scheduledDate) : suggestTimes(scheduledPosts)),
    [bestTimes, scheduledDate, scheduledPosts],
  )

  const uploadPhoneFiles = React.useCallback(
    async (files: File[]) => {
      const media: MediaFile[] = await Promise.all(
        files.map(async (file) => {
          const type: MediaFile['type'] = file.type.startsWith('video/')
            ? 'video'
            : file.type === 'application/pdf'
              ? 'pdf'
              : file.type.startsWith('image/')
                ? 'image'
                : 'other'
          return {
            file,
            preview: URL.createObjectURL(file),
            type,
            durationSeconds: type === 'video' ? await readVideoDurationFromFile(file) : undefined,
          }
        })
      )
      await uploadAndAttach(media)
    },
    [uploadAndAttach]
  )

  const editorCardRef = React.useRef<HTMLDivElement>(null)

  const mobileBlocked = React.useMemo(
    // Nothing written yet is not "blocked": every platform rejects an empty
    // post, and a red alert over a blank editor read as an error before the
    // user had typed a word.
    () =>
      editContent.trim() || currentMediaUrls.length > 0
        ? blockedTargets(
            editPlatforms,
            socialAccounts,
            platformValidations,
            currentMediaUrls.length,
            // The same verdict the checks read as "no audience" (`privacyMissing`).
            new Set(editPlatforms.filter((id) => Boolean(serverReadiness?.[id]?.settingsRequired))),
          )
        : [],
    [editContent, editPlatforms, socialAccounts, platformValidations, currentMediaUrls.length, serverReadiness]
  )
  // The way to the audience on a phone: the per-account options drawer,
  // opened on that account (as `?focus=settings` does).
  const chooseAudience = React.useCallback((accountId: string) => {
    setOptionsFocus({ accountId, field: 'tiktok-audience', id: Date.now() })
    setMobileDrawerOpen(true)
  }, [])
  // A blocker's fix that is an account setting ("Before it goes out"): the
  // phone's options drawer, or the rail's Options tab, on that field. The
  // rail shows the options of the account open in the editor, so it moves to
  // this one when another account's tab is open.
  const openAccountSettings = React.useCallback((accountId: string, field: OptionsField) => {
    setOptionsFocus({ accountId, field, id: Date.now() })
    if (isMobileDevice) {
      setMobileDrawerOpen(true)
      return
    }
    setActiveAccount(current => (current && current !== accountId ? accountId : current))
    setComposeSidebarCollapsed(false)
  }, [isMobileDevice, setComposeSidebarCollapsed])
  // Nothing chosen can go out: the schedule sheet says why and does not send.
  const mobileScheduleBlockedReason = useMobileSendBlock(editPlatforms, mobileBlocked, sendBlockedReason)
  const mobileScheduleBlockedRef = React.useRef(mobileScheduleBlockedReason)
  mobileScheduleBlockedRef.current = mobileScheduleBlockedReason

  // Track previous media state to detect removals (using currentMediaUrls for accurate tracking)
  const prevMediaRef = React.useRef<{ urls: string[] }>({ urls: [] })

  // Effect to remove incompatible platforms when media is detached
  // DISABLED: This was causing false positives when media detection failed temporarily
  // Backend validation handles media requirements properly before creating posts
  // React.useEffect(() => {
  //   if (mode !== 'compose' || editPlatforms.length === 0) return

  //   // Use currentMediaUrls (source of truth) instead of keptMediaUrls
  //   const currentUrls = currentMediaUrls.length
  //   const prevUrls = prevMediaRef.current.urls.length

  //   // Only check when media count decreases (media was removed)
  //   const mediaDecreased = currentUrls < prevUrls

  //   // Update ref for next comparison (use currentMediaUrls)
  //   prevMediaRef.current = { urls: [...currentMediaUrls] }

  //   // Skip validation on initial load when media is being added (not removed)
  //   // This prevents false removals when component first mounts with media
  //   if (prevUrls === 0 && currentUrls > 0) {
  //     return
  //   }

  //   // Only validate and remove platforms when media was actually removed
  //   // Skip if media count hasn't changed or increased
  //   if (!mediaDecreased) {
  //     // Media count stayed the same or increased - no need to remove platforms
  //     return
  //   }

  //   // Media was removed - validate platforms that require media
  //   // Check each selected platform to see if it's still valid
  //   const incompatiblePlatforms: Array<{ id: string; platform: string; reason: string }> = []

  //   editPlatforms.forEach(platformOrId => {
  //     const account = socialAccounts.find(acc => acc.id === platformOrId || acc.platform === platformOrId)
  //     if (!account) return

  //     // Use currentMediaUrls for validation - this includes all media (keptMediaUrls + draftPost media)
  //     const validation = canSelectPlatform(account.platform, currentMediaUrls, [])
  //     if (!validation.canSelect) {
  //       incompatiblePlatforms.push({
  //         id: account.id,
  //         platform: account.platform,
  //         reason: validation.reason || `${account.platform} requires media`
  //       })
  //     }
  //   })

  //   // Remove incompatible platforms (only if media was removed)
  //   if (incompatiblePlatforms.length > 0 && mediaDecreased) {
  //     const removedIds = incompatiblePlatforms.map(p => p.id)
  //     setEditPlatforms(prev => prev.filter(p => !removedIds.includes(p)))

  //     // Show toast notifications for each removed platform
  //     incompatiblePlatforms.forEach(({ platform, reason }) => {
  //       const account = socialAccounts.find(acc => acc.platform === platform)
  //       const displayName = account?.accountName || platform
  //       toast.error(`${displayName} was removed: ${reason}`)
  //     })
  //   }
  // }, [currentMediaUrls, editPlatforms, socialAccounts, canSelectPlatform, mode, hasImageMedia, hasVideoMedia])

  // Keep the ref updated for potential future use, but don't run validation
  React.useEffect(() => {
    prevMediaRef.current = { urls: [...currentMediaUrls] }
  }, [currentMediaUrls])

  // Shared by the sidebar picker and the mobile inline picker, so the two can't
  // drift. Single-account: the radio logic in compose-actions clears any prior
  // The picker is multi-select: add appends rather than replacing.
  // An account the user takes off the post takes its tailored copy with it.
  // Leaving it behind means re-selecting the account silently resurrects copy
  // the user last saw some time ago. Done in the remove and set handlers, not
  // as an effect on the selection: while a post with a version per network
  // loads, the picker briefly holds fewer accounts than the post, and an
  // effect deleted those versions' own copy before they arrived (2026-11-17).
  const dropForksOutside = React.useCallback((kept: string[]) => {
    const orphaned = Object.keys(forkedTexts).filter(id => !kept.includes(id))
    if (orphaned.length === 0) return
    const next = { ...forkedTexts }
    for (const id of orphaned) delete next[id]
    onPlatformTextsChange?.(next)
    setActiveAccount(current => (current && orphaned.includes(current) ? null : current))
  }, [forkedTexts, onPlatformTextsChange])

  const handlePlatformAdd = React.useCallback((platformId: string) => {
    setEditPlatforms(prev => [...prev, platformId])

    // OUTSIDE the state update. This used to sit inside the updater, which
    // React is free to run during render — and did, so picking an account
    // called setState on ComposePage mid-render. The persist does not need the
    // previous value anyway; it only ever wrote `platformId`.
    if (mode === 'compose') {
      const next = [...editPlatformsRefLocal.current]
      onAccountsChange?.(next)
      // A draft document holds ONE account, so it can only track the selection
      // while there is one. Past that the send fans out and the draft's own
      // binding stops being the thing being edited.
      if (onDraftUpdate && draftPost && next.length === 1) {
        // Reported, and the tier matters here: unlike the text updates above
        // there is NO toast. The account the user just picked silently fails to
        // persist, they see it selected, and it is gone on reload.
        onDraftUpdate({ accountId: next[0] }).catch((error) =>
          reportHandledError(error, 'compose_canvas.draft_account_add')
        )
      }
    }
  }, [mode, onDraftUpdate, onAccountsChange, draftPost, setEditPlatforms])

  /**
   * Replace the whole selection at once: the picker's Select all and Clear.
   * One update and one save, instead of one per account.
   */
  const handlePlatformsSet = React.useCallback((ids: string[]) => {
    setEditPlatforms(ids)
    dropForksOutside(ids)
    if (mode === 'compose') {
      onAccountsChange?.(ids)
      if (onDraftUpdate && draftPost && ids.length <= 1) {
        onDraftUpdate({ accountId: ids[0] ?? undefined }).catch((error) =>
          reportHandledError(error, 'compose_canvas.draft_account_set')
        )
      }
    }
  }, [mode, onDraftUpdate, onAccountsChange, draftPost, setEditPlatforms, dropForksOutside])

  /**
   * Split an account off the shared body, seeded with what is there now — or,
   * if it is already split, just go to it.
   *
   * The idempotence matters: this is reachable from the counter row on every
   * selected account, so clicking one that is already tailored must open its
   * copy rather than overwrite it with the shared body.
   */
  const handleTailor = React.useCallback((accountId: string) => {
    if (forkedTexts[accountId] === undefined) {
      onPlatformTextsChange?.({ ...forkedTexts, [accountId]: editContentRef.current })
    }
    setActiveAccount(accountId)
  }, [forkedTexts, onPlatformTextsChange])

  /** Put an account back on the shared body, discarding its own version. */
  const handleRelink = React.useCallback((accountId: string) => {
    const next = { ...forkedTexts }
    delete next[accountId]
    onPlatformTextsChange?.(next)
    setActiveAccount(current => (current === accountId ? null : current))
  }, [forkedTexts, onPlatformTextsChange])


  const handlePlatformRemove = React.useCallback((platformOrId: string) => {
    setEditPlatforms(prev => prev.filter(p => p !== platformOrId))
    dropForksOutside(editPlatformsRefLocal.current)

    // Reads the ref AFTER the update, which `setEditPlatforms` has already
    // written — the reason it now maintains that ref in compose mode too. Same
    // reason as the add path: the side effect must not live inside an updater
    // React can run during render.
    if (mode === 'compose') {
      const next = [...editPlatformsRefLocal.current]
      onAccountsChange?.(next)
      if (onDraftUpdate && draftPost && next.length <= 1) {
        // Reported for the same reason as the add path: silent, and the user
        // believes the change stuck.
        onDraftUpdate({ accountId: next[0] ?? undefined }).catch((error) =>
          reportHandledError(error, 'compose_canvas.draft_account_remove')
        )
      }
    }
  }, [mode, onDraftUpdate, onAccountsChange, draftPost, setEditPlatforms, dropForksOutside])

  // Every check on the post, per account: the card's counters and "Before it
  // goes out" render it, and it reports validity and the send block upward.
  const composeValidation = useComposeValidation({
    content: editContent,
    mediaUrls: currentMediaUrls,
    selectedPlatforms: editPlatforms,
    socialAccounts,
    onValidationChange: handleValidationChange,
    onPlatformValidationsChange: setPlatformValidations,
    tiktokConfigs,
    tiktokMaxDurationSec: tiktokMaxDurations,
    youtubeConfigs,
    forkedTexts,
    serverReadiness,
    onSendBlockChange: setSendBlockedReason,
  })

  // If no post in review mode, show empty state
  // In compose mode, we always show the canvas even if draftPost is empty
  if (!displayPost && mode === 'review') {
    return (
      <div className="flex items-center justify-center h-full text-ink-muted">
        <div className="text-center">
          <FileText className="h-12 w-12 mx-auto mb-4 text-ink-faint"/>
          <p className="text-sm">No post selected</p>
        </div>
      </div>
    )
  }

  // The rail is a column of the editor row (not fixed to the viewport), so a
  // banner above the page can never push the top bar under it.
  // The page's one orange action, in its top bar: desktop only, the phone
  // has its own bar at the bottom.
  // The buttons count what this send does: a YouTube version among others is not sent from here.
  const sentFromHere = youtubeReview === 'some'
    ? editPlatforms.filter((id) => socialAccounts.find((a) => a.id === id)?.platform !== 'youtube')
    : editPlatforms
  const sendButton = mode === 'compose' && !isMobileDevice ? (
    <ComposeSendButton
      publishMode={publishMode}
      editPlatforms={sentFromHere}
      platformValidations={platformValidations}
      hasAccounts={socialAccounts.length > 0}
      sendBlockedReason={sendBlockedReason}
      isReadOnly={isReadOnly}
      updatesScheduled={isScheduledPost}
      reviewsOnYouTubePage={youtubeReview === 'only'}
      isPosting={isPosting}
      isSavingDraft={isSavingDraft}
      scheduledDate={scheduledDate}
      scheduledTime={scheduledTime}
      onSchedule={onSchedule}
      onPostNow={onPostNow}
      cue={sendCue}
    />
  ) : null
  const showChecks = editPlatforms.length > 0 && (editContent.trim().length > 0 || currentMediaUrls.length > 0)

  return (
    <div
      className="flex flex-col h-full min-h-0 min-w-0"
      style={{ '--compose-rail': `${composeRail.width}px` } as React.CSSProperties}
    >
      {/* Full width: the rail starts under it (bWrAL), at the 52px its
          height is pinned to in compose-sidebar. */}
      {topbar && <div className="shrink-0">{topbar(sendButton)}</div>}
    <div className="flex-1 min-h-0 flex items-stretch overflow-hidden min-w-0">
      {/* The editor column: centred, one cap. */}
      <div className={cn('flex-1 min-w-0 flex flex-col overflow-y-auto scrollbar-hide', mode === 'compose' && isMobileDevice && 'pb-32')}>
        <div className="mx-auto w-full max-w-[880px] flex flex-col gap-5 min-w-0 px-4 sm:px-6 md:px-8 pt-3 md:pt-7 pb-10">
          {heading}

          {/* No accounts connected: ComposeActions owns that empty state and
              its "go to socials" action. With accounts, the choice is the
              first thing above the editor instead (ComposeAccountPicker). */}
          {/* Accounts still loading: room the height of the chips row, so
              neither the tall "no accounts" card nor nothing stands in for
              it and the editor below stays where it is when they land. */}
          {mode === 'compose' && socialAccounts.length === 0 && accountsLoading && (
            <ComposeAccountPickerPlaceholder compact={isMobileDevice} />
          )}

          {mode === 'compose' && socialAccounts.length === 0 && !accountsLoading && (
            <ComposeActions
              destinationOnly
              mode={mode}
              previewTheme={previewTheme}
              onPreviewThemeChange={setPreviewTheme}
              socialAccounts={socialAccounts}
              editPlatforms={editPlatforms}
              onPlatformAdd={handlePlatformAdd}
              onPlatformRemove={handlePlatformRemove}
              canSelectPlatform={(platform: string) => canSelectPlatform(platform, keptMediaUrls, [])}
              platformValidations={platformValidations}
            />
          )}

          {/* "Post to": every connected account as a chip (bWrAL). The phone
              shows the same chips in one scrolling row ("TO", qOP2H). */}
          {mode === 'compose' && socialAccounts.length > 0 && (
            <ComposeAccountPicker
              workspaceId={workspaceId}
              socialAccounts={socialAccounts}
              selectedIds={editPlatforms}
              // Before a word is written every account "fails" for want of
              // text, which would mark each chip the moment it is picked.
              platformValidations={editContent.trim() ? platformValidations : EMPTY_VALIDATIONS}
              mediaCount={currentMediaUrls.length}
              compact={isMobileDevice}
              disabled={isReadOnly}
              onAdd={handlePlatformAdd}
              onRemove={handlePlatformRemove}
              onSetAll={handlePlatformsSet}
            />
          )}

          {mode === 'compose' && youtubeReview && <YouTubeReviewNotice alone={youtubeReview === 'only'} />}

          <Card
            ref={editorCardRef}
            {...mediaDropHandlers}
            className={cn(
              'bg-white rounded-[6px] border border-rule shadow-none overflow-hidden',
              mediaDragActive && 'ring-2 ring-flame ring-offset-2',
              mode === 'compose' && 'max-md:-mx-4 max-md:border-x-0 max-md:rounded-none'
            )}
          >
            <CardContent className="p-0 flex flex-col min-w-0">
              {/* Scheduled post banner */}
              {isScheduledPost && onUnschedule && (
                <div className="flex items-center justify-between gap-3 px-4 py-2.5 bg-band border-b border-rule">
                  <div className="flex items-center gap-2 font-sans text-[13px] text-ink-soft">
                    <Clock className="h-3.5 w-3.5 flex-shrink-0" />
                    <span>{tMedia('scheduledEditable')}</span>
                  </div>
                  <button
                    type="button"
                    onClick={onUnschedule}
                    disabled={isUnscheduling}
                    className={flatButtonClass('neutral', 'xs', 'shrink-0')}
                  >
                    {isUnscheduling ? tMedia('unscheduling') : tMedia('unschedule')}
                  </button>
                </div>
              )}
              {/* Which copy the box holds: the shared text or one account's
                  own version, as tabs along the card's head. */}
              <ComposeCopyTabs
                accountIds={editPlatforms}
                forkedTexts={forkedTexts}
                activeAccount={activeAccount}
                socialAccounts={socialAccounts}
                onSelect={setActiveAccount}
              />
              {editPlatforms.length > 1 && (
                <EditorScopeNotice
                  activeAccount={activeAccount}
                  isForked={!!activeAccount && forkedTexts[activeAccount] !== undefined}
                  accountLabel={accountLabelFor(activeAccount, socialAccounts)}
                  sharedCount={editPlatforms.filter(id => forkedTexts[id] === undefined).length}
                  onRelink={() => activeAccount && handleRelink(activeAccount)}
                />
              )}
              {mode === 'compose' && !isReadOnly && editorNotice}
              <PostContentEditor
                content={activeAccount ? (forkedTexts[activeAccount] ?? editContent) : editContent}
                isReadOnly={isReadOnly}
                onChange={(newValue) => {
                  // Typing on an account's tab is what forks it. Until the
                  // first keystroke it was showing the shared text, so
                  // browsing the tabs changes nothing — and the moment it
                  // does diverge, only that account's copy moves.
                  if (activeAccount) {
                    onPlatformTextsChange?.({ ...forkedTexts, [activeAccount]: newValue })
                    return
                  }
                  setEditContent(newValue)
                  // Update draft if callback provided
                  if (onDraftUpdate && draftPost) {
                    // All media should be Firebase URLs (uploaded immediately when selected)
                    const mediaUrlsToSave = keptMediaUrls.filter(url =>
                      !url.startsWith('blob:') && (url.startsWith('http') || url.startsWith('https'))
                    )

                    onDraftUpdate({
                      content: { ...draftPost.content, text: newValue, mediaUrls: mediaUrlsToSave, userTags: editUserTagsRef.current.length > 0 ? editUserTagsRef.current : undefined },
                    })
                  }
                }}
                // An account's tab answers to that account's character
                // limit; the shared text answers to the tightest limit
                // among the accounts still following it.
                selectedPlatforms={activeAccount ? [activeAccount] : editPlatforms.filter(id => forkedTexts[id] === undefined)}
                socialAccounts={socialAccounts}
                workspaceId={workspaceId}
                userTags={editUserTags}
                onUserTagsChange={setEditUserTags}
              />

              {/* Media Carousel: the thumbnails, then the ways to add more,
                  inline beside them (bWrAL). */}
              <div className="flex-shrink-0 min-w-0 overflow-hidden">
                <MediaCarousel
                  mediaUrls={keptMediaUrls}
                  newMediaFiles={[]}
                  isReadOnly={isReadOnly}
                  onMediaUrlsChange={(urls) => {
                    setKeptMediaUrls(urls)
                    if (mode === 'compose' && onDraftUpdate && draftPost) {
                      onDraftUpdate({
                        content: { ...draftPost.content, mediaUrls: urls }
                      })
                    }
                  }}
                  onNewMediaFilesChange={() => {}}
                  onMediaClick={openMediaViewer}
                  onAddMedia={openAddMedia}
                  sources={isMobileDevice ? undefined : (
                    <MediaSources
                      workspaceId={workspaceId}
                      accept={COMPOSE_ACCEPT_TYPES}
                      disabled={isReadOnly}
                      onFiles={(files) => void uploadPhoneFiles(files)}
                      onLibrary={() => setMediaSelectionDialogOpen(true)}
                      onLinked={(url) => attachMediaUrls([url])}
                    />
                  )}
                  isEditing={true}
                  alwaysShow={true}
                />
              </div>

              {/* What goes out after the post, under it (#2992): the first
                  comment and an X thread's replies. The tab in view decides
                  whose: one account's, or every selected account's. */}
              {mode === 'compose' && (
                <PostReplies
                  accounts={accountsWithReplies(
                    socialAccounts.filter(account => (activeAccount ? [activeAccount] : editPlatforms).includes(account.id)),
                    instagramFacebookPostConfigs,
                  )}
                  showAccountNames={!activeAccount && editPlatforms.length > 1}
                  firstComments={firstComments}
                  onFirstCommentChange={onFirstCommentChange}
                  threadParts={threadParts}
                  onThreadPartsChange={onThreadPartsChange}
                  replyControls={replyControls}
                  onReplyControlChange={onReplyControlChange}
                  topicTags={topicTags}
                  onTopicTagChange={onTopicTagChange}
                  disabled={isReadOnly}
                  workspaceId={workspaceId}
                />
              )}

              {/* The card's foot: add media, then each network's counter. */}
              {editPlatforms.length > 0 && (
                <div className="flex items-center justify-between gap-3 px-3 py-2 border-t border-rule bg-white">
                  {!isMobileDevice ? (
                    <button
                      type="button"
                      onClick={openAddMedia}
                      disabled={isReadOnly}
                      className={flatButtonClass('neutral', 'xs', 'shrink-0')}
                    >
                      <Paperclip className="w-3.5 h-3.5" aria-hidden />
                      {tMedia('addMedia')}
                    </button>
                  ) : <span />}
                  <ComposeCounters validations={composeValidation.validations} forkedTexts={forkedTexts} />
                </div>
              )}
            </CardContent>
          </Card>

          {mode === 'compose' && isMobileDevice && (
            <div className="flex flex-col">
              {/* Phone: the account that cannot go out, said under the
                  editor, with the way out in the bottom bar (qOP2H). */}
              <MobileBlockedAlert blocked={mobileBlocked} onChooseAudience={isReadOnly ? undefined : chooseAudience} />
              {editPlatforms.length > 0 && (
                <MobilePreviewRow onClick={() => setPreviewSheetOpen(true)} />
              )}
            </div>
          )}
          {/* Every account's state, with the fixes that exist (tailor the
              copy, fit an image). On the phone too, under the alert: the
              fixes live here. */}
          {showChecks && (
            <ReadinessList
              validation={composeValidation}
              selectedCount={editPlatforms.length}
              forkedTexts={forkedTexts}
              onTailor={isReadOnly ? undefined : handleTailor}
              onFitMedia={isReadOnly ? undefined : handleFitMedia}
              onOpenSettings={isReadOnly ? undefined : openAccountSettings}
              fittingMedia={fittingMedia}
            />
          )}
        </div>
      </div>

      {/* Right Sidebar: Preview and Schedule */}
      {displayPost && (
        <ComposeSidebar
          collapsed={composeSidebarCollapsed}
          onToggleCollapse={() => setComposeSidebarCollapsed(prev => !prev)}
          width={composeRail.width}
          resizing={composeRail.dragging}
          resizeHandleProps={composeRail.handleProps}
          mode={mode}
          displayPost={displayPost}
          draftPost={draftPost || null}
          editContent={editContent}
          currentMediaUrls={currentMediaUrls}
          editPlatforms={editPlatforms}
          forkedTexts={forkedTexts}
          socialAccounts={socialAccounts}
          selectedPlatformForView={selectedPlatformForView.get(displayPost?.id || '')}
          activeAccountId={activeAccount}
          previewTheme={previewTheme}
          onPreviewThemeChange={setPreviewTheme}
          publishMode={publishMode}
          scheduledDate={scheduledDate}
          scheduledTime={scheduledTime}
          editDate={editDate}
          editTime={editTime}
          onPublishModeChange={onPublishModeChange}
          // The send button lives in the desktop top bar, so only this rail
          // (not the phone drawer below) can cue it.
          onSelectedPublishModeTap={sendButton ? cueSendButton : undefined}
          onScheduledDateChange={onScheduledDateChange}
          onScheduledTimeChange={onScheduledTimeChange}
          onEditDateChange={setEditDate}
          onEditTimeChange={setEditTime}
          post={post}
          validationErrors={aiChatValidationContext.errors}
          platformCharacterLimit={aiChatValidationContext.characterLimit}
          pinterestBoardIds={pinterestBoardIds}
          onPinterestBoardChange={onPinterestBoardChange}
          pinterestPinTitles={pinterestPinTitles}
          pinterestLinks={pinterestLinks}
          onPinterestPinTitleChange={onPinterestPinTitleChange}
          onPinterestLinkChange={onPinterestLinkChange}
          tiktokConfigs={tiktokConfigs}
          onTiktokConfigChange={onTiktokConfigChange}
          onTiktokMaxDurationChange={handleTiktokMaxDuration}
          instagramReelConfigs={instagramReelConfigs}
          onInstagramReelConfigChange={onInstagramReelConfigChange}
          instagramFacebookPostConfigs={instagramFacebookPostConfigs}
          onInstagramFacebookPostConfigChange={onInstagramFacebookPostConfigChange}
          userTags={editUserTags}
          onUserTagsChange={setEditUserTagsAndSave}
          youtubeConfigs={youtubeConfigs}
          onYoutubeConfigChange={onYoutubeConfigChange}
          slackChannels={slackChannels}
          onSlackChannelChange={onSlackChannelChange}
          firstComments={firstComments}
          threadParts={threadParts}
          googleBusinessCtas={googleBusinessCtas}
          onGoogleBusinessCtaChange={onGoogleBusinessCtaChange}
          isReadOnly={isReadOnly}
          onPlatformSelect={(platformId) => {
            const postId = displayPost?.id || draftPost?.id || 'draft-preview'
            setSelectedPlatformForView(prev => {
              // Return same reference if already set to same value
              if (prev.get(postId) === platformId) {
                return prev
              }
              const newMap = new Map(prev)
              newMap.set(postId, platformId)
              return newMap
            })
            if (mode === 'compose' && onDraftUpdate && draftPost) {
              // This allows the selection to persist
            }
          }}
          onPlatformRemove={handlePlatformRemove}
          onPlatformAdd={handlePlatformAdd}
          showAvailablePlatforms={showAvailablePlatforms}
          onToggleAvailablePlatforms={() => setShowAvailablePlatforms(!showAvailablePlatforms)}
          canSelectPlatform={(platform: string) => canSelectPlatform(platform, keptMediaUrls, [])}
          platformValidations={platformValidations}
          reviewDecision={reviewDecision}
          onApprove={onApprove}
          onMarkAsDraft={onMarkAsDraft}
          onDiscard={onDiscard}
          onClearDecision={onClearDecision}
          suggestedTimes={mode === 'compose' ? suggestedTimes : undefined}
          datePickerOpenSignal={datePickerOpenSignal}
          onDatePickerOpened={() => setDatePickerOpenSignal(0)}
          optionsFocus={isMobileDevice ? null : optionsFocus}
          onPreviewMediaClick={openMediaViewer}
          onOptionsFocusHandled={() => setOptionsFocus(null)}
        />
      )}

      {mode === 'compose' && isMobileDevice && (
        <>
          <MobileComposeBar
            editPlatforms={sentFromHere}
            accounts={socialAccounts}
            blocked={mobileBlocked}
            sendBlockedReason={sendBlockedReason}
            reviewsOnYouTubePage={youtubeReview === 'only'}
            isPosting={isPosting}
            onSchedule={
              onSchedule
                ? () => {
                    onPublishModeChange?.('schedule')
                    setScheduleSheetOpen(true)
                  }
                : undefined
            }
            onPostNow={onPostNow}
            onAddMedia={openAddMedia}
            onChooseAudience={isReadOnly ? undefined : chooseAudience}
          />
          {onSchedule && onScheduledDateChange && onScheduledTimeChange && (
            <MobileScheduleSheet
              open={scheduleSheetOpen}
              onOpenChange={setScheduleSheetOpen}
              suggestions={suggestedTimes}
              scheduledDate={scheduledDate ?? ''}
              scheduledTime={scheduledTime ?? ''}
              onDateChange={onScheduledDateChange}
              onTimeChange={onScheduledTimeChange}
              blockedReason={mobileScheduleBlockedReason}
              onSchedule={async () => {
                // The sheet can be open when the last ready account is
                // dropped; the server would only refuse this.
                if (mobileScheduleBlockedRef.current) {
                  toast.error(mobileScheduleBlockedRef.current)
                  return
                }
                await onSchedule()
                setScheduleSheetOpen(false)
              }}
            />
          )}
          <MobileAddMediaSheet
            open={addMediaSheetOpen}
            onOpenChange={setAddMediaSheetOpen}
            accept={COMPOSE_ACCEPT_TYPES}
            onFiles={(files) => void uploadPhoneFiles(files)}
            onLibrary={() => setMediaSelectionDialogOpen(true)}
          />
          <MobilePreviewSheet
            open={previewSheetOpen}
            // The media viewer opens over the sheet from its preview card and
            // sits outside it, so a click or Escape in the viewer would read
            // as a dismissal of the sheet: it stays until the viewer closes.
            onOpenChange={(next) => {
              if (!next && mediaPreviewOpen) return
              setPreviewSheetOpen(next)
            }}
            previewPost={
              draftPost || displayPost
                ? ({
                    ...(draftPost || displayPost)!,
                    content: { ...(draftPost || displayPost)!.content, text: editContent, mediaUrls: currentMediaUrls },
                  } as ScheduledPost)
                : null
            }
            accounts={editPlatforms
              .map((id) => socialAccounts.find((a) => a.id === id))
              .filter((a): a is SocialAccount => Boolean(a))}
            forkedTexts={forkedTexts}
            blocked={mobileBlocked}
            onMediaClick={openMediaViewer}
          />
        </>
      )}

      {/* Mobile Schedule Drawer: review and edit modes. Compose has the
          sheets above, and opens this one only for `?focus=settings`, since
          it is where a phone shows the per-account options. */}
      {isMobileDevice && displayPost && (mode !== 'compose' || mobileDrawerOpen) && (
        <>
          {/* Bottom drawer with schedule content */}
          <Drawer open={mobileDrawerOpen} onOpenChange={setMobileDrawerOpen}>
            <DrawerContent className="max-h-[85vh] bg-[#FDFCF9] border-[#E5E2DC]">
              <DrawerTitle className="sr-only">
                Schedule Post
              </DrawerTitle>
              <div className="overflow-y-auto flex-1">
                <ComposeSidebar
                  mode={mode}
                  displayPost={displayPost}
                  draftPost={draftPost || null}
                  editContent={editContent}
                  currentMediaUrls={currentMediaUrls}
                  editPlatforms={editPlatforms}
                  forkedTexts={forkedTexts}
                  socialAccounts={socialAccounts}
                  selectedPlatformForView={selectedPlatformForView.get(displayPost?.id || '')}
                  previewTheme={previewTheme}
                  onPreviewThemeChange={setPreviewTheme}
                  publishMode={publishMode}
                  scheduledDate={scheduledDate}
                  scheduledTime={scheduledTime}
                  editDate={editDate}
                  editTime={editTime}
                  onPublishModeChange={onPublishModeChange}
                  onScheduledDateChange={onScheduledDateChange}
                  onScheduledTimeChange={onScheduledTimeChange}
                  onEditDateChange={setEditDate}
                  onEditTimeChange={setEditTime}
                  post={post}
                  validationErrors={aiChatValidationContext.errors}
                  platformCharacterLimit={aiChatValidationContext.characterLimit}
                  pinterestBoardIds={pinterestBoardIds}
                  onPinterestBoardChange={onPinterestBoardChange}
                  pinterestPinTitles={pinterestPinTitles}
                  pinterestLinks={pinterestLinks}
                  onPinterestPinTitleChange={onPinterestPinTitleChange}
                  onPinterestLinkChange={onPinterestLinkChange}
                  tiktokConfigs={tiktokConfigs}
                  onTiktokConfigChange={onTiktokConfigChange}
                  onTiktokMaxDurationChange={handleTiktokMaxDuration}
                  instagramReelConfigs={instagramReelConfigs}
                  onInstagramReelConfigChange={onInstagramReelConfigChange}
                  instagramFacebookPostConfigs={instagramFacebookPostConfigs}
                  onInstagramFacebookPostConfigChange={onInstagramFacebookPostConfigChange}
                  userTags={editUserTags}
                  onUserTagsChange={setEditUserTagsAndSave}
                  youtubeConfigs={youtubeConfigs}
                  onYoutubeConfigChange={onYoutubeConfigChange}
                  slackChannels={slackChannels}
                  onSlackChannelChange={onSlackChannelChange}
                  firstComments={firstComments}
                  threadParts={threadParts}
                  googleBusinessCtas={googleBusinessCtas}
                  onGoogleBusinessCtaChange={onGoogleBusinessCtaChange}
                  isReadOnly={isReadOnly}
                  onPlatformSelect={(platformId) => {
                    const postId = displayPost?.id || draftPost?.id || 'draft-preview'
                    setSelectedPlatformForView(prev => {
                      if (prev.get(postId) === platformId) return prev
                      const newMap = new Map(prev)
                      newMap.set(postId, platformId)
                      return newMap
                    })
                  }}
                  // The same handlers the desktop rail uses. These were inline
                  // copies that only touched local state, so an account picked
                  // on a phone never reached the draft or the page — it looked
                  // selected and was gone on reload.
                  onPlatformRemove={handlePlatformRemove}
                  onPlatformAdd={handlePlatformAdd}
                  showAvailablePlatforms={showAvailablePlatforms}
                  onToggleAvailablePlatforms={() => setShowAvailablePlatforms(!showAvailablePlatforms)}
                  canSelectPlatform={(platform: string) => canSelectPlatform(platform, keptMediaUrls, [])}
                  platformValidations={platformValidations}
                  reviewDecision={reviewDecision}
                  onApprove={onApprove}
                  onMarkAsDraft={onMarkAsDraft}
                  onDiscard={onDiscard}
                  onClearDecision={onClearDecision}
                  mobileDrawerMode
                  optionsFocus={optionsFocus}
                  onPreviewMediaClick={openMediaViewer}
                  onOptionsFocusHandled={() => setOptionsFocus(null)}
                />
              </div>
            </DrawerContent>
          </Drawer>
        </>
      )}

      {/* Media Selection Dialog */}
      <UploadMediaModal
        open={mediaSelectionDialogOpen}
        onOpenChange={setMediaSelectionDialogOpen}
        onSelectMedia={async (newFiles) => {
          // Library picks are already hosted and attach straight away; local
          // files attach as each upload lands. They used to wait on each other,
          // so one failed upload dropped every library pick with it.
          attachMediaUrls(
            newFiles.flatMap((file) => (file.firebaseUrl ? [file.firebaseUrl] : []))
          )
          await uploadAndAttach(
            newFiles.filter(
              (file) => !file.firebaseUrl && file.preview?.startsWith('blob:') && file.file
            )
          )
        }}
        workspaceId={workspaceId}
        selectedPlatforms={editPlatforms}
        socialAccounts={socialAccounts}
        attachedMediaTypes={attachedTypesForPicker}
        acceptTypes={COMPOSE_ACCEPT_TYPES}
      />

      {/* Media Preview Dialog - always mounted to preserve loaded image cache */}
      <MediaPreviewDialog
        mediaUrls={selectedMediaUrls}
        initialIndex={selectedMediaIndex}
        open={mediaPreviewOpen}
        onOpenChange={setMediaPreviewOpen}
      />

      {/* Draft Selection Dialog */}
      {mode === 'compose' && (
        <DraftSelectionDialog
          open={showDraftSelection}
          onOpenChange={(open) => {
            if (!open && onHideDraftSelection) {
              onHideDraftSelection()
            }
          }}
          drafts={availableDrafts}
          isLoading={isLoadingDrafts}
          onSelectDraft={(draft) => {
            if (onLoadDraft) {
              onLoadDraft(draft)
            }
            if (onHideDraftSelection) {
              onHideDraftSelection()
            }
          }}
          socialAccounts={socialAccounts}
        />
      )}

      <style jsx global>{`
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

        .media-carousel-scrollbar {
          scrollbar-width: thin;
          scrollbar-color: rgba(156, 163, 175, 0.3) transparent;
        }

        .media-carousel-scrollbar::-webkit-scrollbar {
          height: 6px;
        }

        .media-carousel-scrollbar::-webkit-scrollbar-track {
          background: transparent;
          margin: 0 12px;
        }

        .media-carousel-scrollbar::-webkit-scrollbar-thumb {
          background-color: rgba(156, 163, 175, 0.3);
          border-radius: 3px;
        }

        .media-carousel-scrollbar::-webkit-scrollbar-thumb:hover {
          background-color: rgba(156, 163, 175, 0.5);
        }

        :is(.dark) .media-carousel-scrollbar {
          scrollbar-color: rgba(255, 255, 255, 0.15) transparent;
        }

        :is(.dark) .media-carousel-scrollbar::-webkit-scrollbar-thumb {
          background-color: rgba(255, 255, 255, 0.15);
        }

        :is(.dark) .media-carousel-scrollbar::-webkit-scrollbar-thumb:hover {
          background-color: rgba(255, 255, 255, 0.25);
        }
      `}</style>
    </div>
    </div>
  )
}
