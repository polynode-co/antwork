'use client'

import React from 'react'
import { reportHandledError } from '@/lib/error-reporting';
import { FileText, Clock, Pencil, Send, CalendarClock } from 'lucide-react'
import Image from 'next/image'
import { getPlatformLogo } from '@/lib/platform-utils'
import { cn } from '@/lib/utils'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { Card, CardContent } from '@/components/ui/card'
import { ScheduledPost, SocialAccount } from '@/types/database'
import { PostPreviewModal } from '@/components/posts/dialogs/post-preview-modal'
import { MediaFile } from '@/components/ui/media-upload'
import { UploadMediaModal } from '@/components/posts/dialogs/upload-media-modal'
import { MediaPreviewDialog } from '@/components/posts/dialogs/media-preview-dialog'
import { PostContentEditor } from './compose/post-content-editor'
import { ValidationBar } from './compose/validation-bar'
import { MediaCarousel } from './compose/media-carousel'
import { ComposeSidebar } from './compose/compose-sidebar'
import { ComposeActions } from './compose/compose-actions'
import { DraftSelectionDialog } from './compose/draft-selection-dialog'
import { Drawer, DrawerContent, DrawerTitle } from '@/components/ui/drawer'
import { useIsMobile } from '@/hooks/use-mobile'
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
import type { TikTokPostConfig } from '@/lib/platforms/tiktok/creator-info'
import { raisedClass, raisedCardClass } from '@/components/ui/raised-button'

// Stable default values to prevent infinite re-render loops.
// Using `prop = {}` in destructuring creates a new object reference every render,
// which cascades through useMemo/useEffect dependency arrays.
const EMPTY_OBJECT = {} as Record<string, never>
const EMPTY_RECORD_STRING = {} as Record<string, string>
const EMPTY_TIKTOK_CONFIGS = {} as Record<string, TikTokPostConfig>
const EMPTY_REEL_CONFIGS = {} as Record<string, { postToGrid?: boolean }>
const EMPTY_POST_CONFIGS = {} as Record<string, { publishType?: 'timeline' | 'story' }>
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
const EMPTY_X_COMMUNITY_CONFIGS = {} as Record<string, { communityId?: string; communityName?: string; shareWithFollowers?: boolean }>

interface ComposeCanvasProps {
  workspaceId: string
  reviewPosts: ScheduledPost[]
  scheduledPosts: ScheduledPost[]
  socialAccounts: SocialAccount[]
  currentView: 'summary' | 'calendar' | 'post'
  selectedPostId: string | null
  onPostSelect: (postId: string | null) => void
  onViewChange: (view: 'summary' | 'calendar' | 'post') => void
  refreshPosts: () => Promise<void>
  user: { uid: string } | null
  // For compose page - pass the current draft post
  draftPost?: ScheduledPost | null
  onDraftUpdate?: (updates: Partial<ScheduledPost>) => Promise<void>
  // Compose page specific props
  mode?: 'compose' | 'review'
  availableDrafts?: ScheduledPost[]
  isLoadingDrafts?: boolean
  onLoadDraft?: (draft: ScheduledPost) => Promise<void>
  onHideDraftSelection?: () => void
  showDraftSelection?: boolean
  onSaveDraft?: () => Promise<void>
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
  composeMode?: 'reels-shorts' | 'posts'
  onComposeModeChange?: (mode: 'reels-shorts' | 'posts') => void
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
  onPinterestPinTitleChange?: (accountId: string, pinTitle: string) => void
  // TikTok configuration props
  tiktokConfigs?: Record<string, TikTokPostConfig>
  onTiktokConfigChange?: (accountId: string, config: TikTokPostConfig) => void
  // Instagram Reel configuration props
  instagramReelConfigs?: Record<string, { postToGrid?: boolean }>
  onInstagramReelConfigChange?: (accountId: string, config: { postToGrid?: boolean }) => void
  // Instagram/Facebook Post configuration props
  instagramFacebookPostConfigs?: Record<string, { publishType?: 'timeline' | 'story' }>
  onInstagramFacebookPostConfigChange?: (accountId: string, config: { publishType?: 'timeline' | 'story' }) => void
  // YouTube configuration props
  youtubeConfigs?: Record<string, { privacyStatus?: string }>
  onYoutubeConfigChange?: (accountId: string, config: { privacyStatus?: string }) => void
  // X Community configuration props
  xCommunityConfigs?: Record<string, { communityId?: string; communityName?: string; shareWithFollowers?: boolean }>
  onXCommunityConfigChange?: (accountId: string, config: { communityId?: string; communityName?: string; shareWithFollowers?: boolean }) => void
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
  // Content change callback (used by review page to sync autosave)
  onContentChange?: (content: string) => void
  // Validation change callback (used by review page to track validation state)
  onValidationChange?: (isValid: boolean) => void
  // Rendered inside the editor card, above the text. The compose page uses it
  // for the "your AI drafts here, not this box" hint while the draft is empty.
  editorNotice?: React.ReactNode
  // Platform change callback (used by review page to sync platform selection for autosave)
  onPlatformsChange?: (platforms: string[]) => void
  // Platforms passed from parent (used in review mode to sync with parent state)
  platforms?: string[]
  // Force read-only mode (e.g. for scheduled posts in compose page)
  forceReadOnly?: boolean
  onUnschedule?: () => void
  // True while the unschedule request is in flight
  isUnscheduling?: boolean
  // Incremented to force AI chat reset (e.g. on "New Post")
  chatResetKey?: number
}

/** The account's own name, for the notice under the tabs. */
function accountLabelFor(accountId: string | null, accounts: SocialAccount[]): string {
  if (!accountId) return ''
  const account = accounts.find((a) => a.id === accountId)
  return account?.accountHandle || account?.accountName || account?.platform || ''
}

/**
 * One tab per account, plus the shared text they all start from.
 *
 * This appears as soon as more than one account is selected — not once
 * something has been tailored. The earlier version only showed itself after a
 * fork existed, and the only way to create that fork was a button in the
 * character-limit error, so writing a different caption for LinkedIn and
 * TikTok required first writing something too long. The feature was reachable
 * only through failure.
 *
 * Tabs are the plain signal for "different versions of the same thing", and
 * they make the model visible without a word of explanation: there is a shared
 * text, and each account can have its own. Clicking an account's tab shows
 * what it will publish; typing there makes it that account's own copy. Looking
 * changes nothing.
 *
 * There is deliberately no close control on a tab. An X beside an account name
 * reads as "remove this account", which is a different and much worse action
 * than "stop writing separately for it" — so that one lives in the notice
 * under the tabs, spelled out.
 */
function AccountTabs({
  accountIds,
  forkedTexts,
  activeAccount,
  socialAccounts,
  onSelect,
}: {
  accountIds: string[]
  forkedTexts: Record<string, string>
  activeAccount: string | null
  socialAccounts: SocialAccount[]
  onSelect: (accountId: string | null) => void
}) {
  const t = useTranslations('compose.editor')
  if (accountIds.length <= 1) return null

  const forkedCount = accountIds.filter((id) => forkedTexts[id] !== undefined).length
  const sharedCount = accountIds.length - forkedCount

  const tabClass = (active: boolean) =>
    cn(
      'inline-flex items-center gap-1.5 shrink-0 px-2.5 py-1.5 rounded-t-[3px] border-b-2 transition-colors',
      'font-mono text-[10px] font-semibold uppercase tracking-[0.12em]',
      active
        ? 'border-flame text-ink bg-paper'
        : 'border-transparent text-ink-muted hover:text-ink hover:bg-band'
    )

  return (
    <div className="flex items-end gap-1 px-3 pt-2 border-b border-rule overflow-x-auto">
      <button
        type="button"
        onClick={() => onSelect(null)}
        className={tabClass(activeAccount === null)}
      >
        {forkedCount === 0
          ? t('allAccountsTab', { count: accountIds.length })
          : t('sharedTab', { count: sharedCount })}
      </button>
      {accountIds.map((accountId) => {
        const account = socialAccounts.find((a) => a.id === accountId)
        const label =
          account?.accountHandle || account?.accountName || account?.platform || accountId
        const logo = account ? getPlatformLogo(account.platform) : null
        return (
          <button
            key={accountId}
            type="button"
            onClick={() => onSelect(accountId)}
            className={tabClass(activeAccount === accountId)}
            title={label}
          >
            {logo && (
              <Image src={logo} alt="" width={11} height={11} className="object-contain shrink-0" />
            )}
            <span className="truncate max-w-[120px] normal-case tracking-normal font-sans text-[11px]">
              {label}
            </span>
            {/* A tailored account is marked on its own tab, so the set of
                accounts written separately is readable without opening them. */}
            {forkedTexts[accountId] !== undefined && (
              <Pencil className="w-[9px] h-[9px] text-flame shrink-0" aria-hidden />
            )}
          </button>
        )
      })}
    </div>
  )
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
      <p className="px-4 pt-2 font-sans text-[11.5px] leading-[17px] text-ink-muted">
        {t('scopeShared', { count: sharedCount })}
      </p>
    )
  }

  return (
    <p className="px-4 pt-2 font-sans text-[11.5px] leading-[17px] text-ink-muted">
      {isForked ? t('scopeTailored', { account: accountLabel }) : t('scopeFollowing', { account: accountLabel })}
      {isForked && (
        <>
          {' '}
          <button
            type="button"
            onClick={onRelink}
            className="font-semibold text-flame hover:underline"
          >
            {t('useSharedText')}
          </button>
        </>
      )}
    </p>
  )
}


export function ComposeCanvas({
  workspaceId,
  reviewPosts,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  scheduledPosts: _scheduledPosts,
  socialAccounts,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  currentView: _currentView,
  selectedPostId,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  onPostSelect: _onPostSelect,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  onViewChange: _onViewChange,
  refreshPosts,
  user,
  draftPost,
  onDraftUpdate,
  mode = 'review',
  availableDrafts = [],
  isLoadingDrafts = false,
  onLoadDraft,
  onHideDraftSelection,
  showDraftSelection = false,
  onSaveDraft,
  isSavingDraft = false,
  onPostNow,
  isPosting = false,
  onSchedule,
  publishMode = 'now',
  scheduledDate = '',
  scheduledTime = '',
  onPublishModeChange,
  onScheduledDateChange,
  onScheduledTimeChange,
  composeMode,
  onComposeModeChange,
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
  onPinterestPinTitleChange,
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
  onYoutubeConfigChange,
  // X Community configuration props
  xCommunityConfigs = EMPTY_X_COMMUNITY_CONFIGS,
  onXCommunityConfigChange,
  forkedTexts = EMPTY_FORKED_TEXTS,
  onPlatformTextsChange,
  onAccountsChange,
  onContentChange,
  onValidationChange,
  onPlatformsChange,
  platforms: platformsProp,
  forceReadOnly = false,
  editorNotice,
  onUnschedule,
  isUnscheduling = false,
}: ComposeCanvasProps) {
  const tMedia = useTranslations('compose.editor.media')
  const tToasts = useTranslations('toasts.common')
  const tCompose = useTranslations('compose.editor')


  // Derive read-only state from review decision or forced (scheduled posts)
  const isReadOnly = reviewDecision != null || forceReadOnly
  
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
  const [editDate, setEditDate] = React.useState(displayPost ? displayPost.scheduledFor.toISOString().split('T')[0] : '')
  const [editTime, setEditTime] = React.useState(displayPost ? `${displayPost.scheduledFor.getHours().toString().padStart(2, '0')}:${displayPost.scheduledFor.getMinutes().toString().padStart(2, '0')}` : '09:00')
  const [previewTheme, setPreviewTheme] = React.useState<'light' | 'dark'>('light')
  const [composeSidebarCollapsed, setComposeSidebarCollapsed] = React.useState(false)
  const [mobileDrawerOpen, setMobileDrawerOpen] = React.useState(false)
  const isMobileDevice = useIsMobile()
  const [editUserTags, setEditUserTagsState] = React.useState<import('@/types/database').UserTag[]>(displayPost?.content?.userTags || [])
  const editUserTagsRef = React.useRef(editUserTags)
  const setEditUserTags = React.useCallback((tags: import('@/types/database').UserTag[]) => {
    editUserTagsRef.current = tags
    setEditUserTagsState(tags)
  }, [])
  const [selectedPostForPreview, setSelectedPostForPreview] = React.useState<ScheduledPost | null>(null)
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
  React.useEffect(() => {
    if (mode !== 'review') {
      setEditPlatformsLocal(initialPlatforms)
    }
  }, [initialPlatforms, mode])

  const [showAvailablePlatforms, setShowAvailablePlatforms] = React.useState(false)
  const [mediaSelectionDialogOpen, setMediaSelectionDialogOpen] = React.useState(false)
  const [selectedMediaUrls, setSelectedMediaUrls] = React.useState<string[]>([])
  const [selectedMediaIndex, setSelectedMediaIndex] = React.useState<number>(0)
  const [mediaPreviewOpen, setMediaPreviewOpen] = React.useState(false)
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
  const [isContentValid, setIsContentValid] = React.useState(true)
  const [platformValidations, setPlatformValidations] = React.useState<Record<string, boolean>>({})

  // Stable callback for validation changes - avoids infinite re-render loops
  // from inline arrow functions that create new references every render
  const onValidationChangeRef = React.useRef(onValidationChange)
  onValidationChangeRef.current = onValidationChange
  const handleValidationChange = React.useCallback((hasErrors: boolean) => {
    setIsContentValid(!hasErrors)
    onValidationChangeRef.current?.(!hasErrors)
  }, [])

  // Track which platforms are in the reels/shorts section
  // This is reported by ComposeActions which knows the user's section selection
  const [reelsPlatforms, setReelsPlatforms] = React.useState<string[]>([])

  // Stable callback for reels platforms changes
  const handleReelsPlatformsChange = React.useCallback((platforms: string[]) => {
    setReelsPlatforms(platforms)
  }, [])

  // Document-level paste listener — intercept pasted images from anywhere on the
  // compose page. This is the ONLY paste-to-upload path: the media carousel had
  // a second one, and both ran for a single paste (React delegates to the app
  // root, which is inside document), so every pasted screenshot was uploaded
  // and attached twice.
  const handleDocumentPaste = React.useCallback(async (e: ClipboardEvent) => {
    if (isReadOnly || !user?.uid || !workspaceId) return
    // Somebody nearer the target already claimed this paste. Nothing does today;
    // this is what stops the duplicate coming back if something does.
    if (e.defaultPrevented) return
    const items = e.clipboardData?.items
    if (!items) return
    const imageFiles: MediaFile[] = []
    for (let i = 0; i < items.length; i++) {
      const item = items[i]
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile()
        if (file) {
          const ext = file.type.split('/')[1] || 'png'
          const name = `pasted-image-${Date.now()}-${i}.${ext}`
          const namedFile = new File([file], name, { type: file.type })
          imageFiles.push({
            file: namedFile,
            preview: URL.createObjectURL(file),
            type: 'image',
          })
        }
      }
    }
    if (imageFiles.length === 0) return
    e.preventDefault()
    try {
      toast.info(`Uploading ${imageFiles.length} pasted image(s)...`)
      const { getAuth: getAuthForUpload } = await import('firebase/auth')
      const authForUpload = getAuthForUpload()
      const uploadToken = await authForUpload.currentUser?.getIdToken()
      const uploadPromises = imageFiles.map(async (mediaFile) => {
        const firebaseUrl = await StorageService.uploadWorkspaceMedia(workspaceId, mediaFile.file)
        await fetch(`/api/workspace/${workspaceId}/media`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${uploadToken}`,
          },
          body: JSON.stringify({
            url: firebaseUrl,
            name: mediaFile.file.name,
            type: 'image',
            size: mediaFile.file.size,
            userId: user.uid,
            tags: ['compose'],
          })
        })
        URL.revokeObjectURL(mediaFile.preview)
        return firebaseUrl
      })
      const uploadedUrls = await Promise.all(uploadPromises)
      // Computed and persisted OUTSIDE the updater. React may run an updater
      // during render, so a side effect inside one calls setState on ComposePage
      // mid-render — the same defect the platform handlers had.
      const updatedMediaUrls = [...keptMediaUrlsRef.current, ...uploadedUrls]
      setKeptMediaUrls(updatedMediaUrls)
      if (mode === 'compose' && onDraftUpdate && draftPost) {
        onDraftUpdate({ content: { ...draftPost.content, mediaUrls: updatedMediaUrls } })
      }
      toast.success(`Uploaded ${uploadedUrls.length} pasted image(s)`)
    } catch (error) {
      reportHandledError(error, 'compose_canvas.paste_upload')
      toast.error(tToasts('failedUploadMedia'))
    }
  }, [isReadOnly, user?.uid, workspaceId, mode, onDraftUpdate, draftPost, tToasts])

  React.useEffect(() => {
    document.addEventListener('paste', handleDocumentPaste)
    return () => document.removeEventListener('paste', handleDocumentPaste)
  }, [handleDocumentPaste])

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
        setEditDate(displayPost.scheduledFor.toISOString().split('T')[0])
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
        setEditPlatforms(draftPost.accountId ? [draftPost.accountId] : [])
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
      
      if (draftPost.scheduledFor) {
        setEditDate(draftPost.scheduledFor.toISOString().split('T')[0])
        const hours = draftPost.scheduledFor.getHours().toString().padStart(2, '0')
        const minutes = draftPost.scheduledFor.getMinutes().toString().padStart(2, '0')
        setEditTime(`${hours}:${minutes}`)
      }
      
    }
  }, [mode, draftPost, draftPostMediaUrls, draftPostPlatforms, editContent, keptMediaUrls, getPostText, socialAccounts, setEditPlatforms])

  // Handle date/time update
  const handleDateTimeUpdate = async (postId: string, date: string, time: string) => {
    if (!user?.uid || !post) return
    // Unsaved compose drafts have no real document yet — skip the API call
    if (postId === 'draft-preview') return

    const [hours, minutes] = time.split(':')
    const scheduledFor = new Date(date)
    scheduledFor.setHours(parseInt(hours), parseInt(minutes), 0, 0)

    if (scheduledFor.getTime() <= Date.now()) {
      toast.error(tToasts('cannotReschedulePast'))
      return
    }

    try {
      const { getAuth } = await import('firebase/auth')
      const auth = getAuth()
      const updateToken = await auth.currentUser?.getIdToken()
      const response = await fetch('/api/posts/update', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${updateToken}`,
        },
        body: JSON.stringify({
          postId,
          scheduledFor: scheduledFor.toISOString(),
          userId: user.uid,
        }),
      })

      if (response.ok) {
        // No success toast: the picker fires on every date and time change,
        // so confirming each one just spams the user.
        await refreshPosts()
      } else {
        // error-reporting: log-only — the body of a non-OK response may not be
        // JSON; the empty object feeds the message fallback below
        const data = await response.json().catch(() => null) as { error?: string } | null
        toast.error(data?.error || tToasts('failedUpdateSchedule'))
      }
    } catch (error) {
      reportHandledError(error, 'compose_canvas.update_schedule')
      toast.error(tToasts('failedUpdateSchedule'))
    }
  }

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

  // An account that stops being a target takes its tailored copy with it.
  // Leaving it behind means re-selecting the account silently resurrects copy
  // the user last saw some time ago.
  React.useEffect(() => {
    const orphaned = Object.keys(forkedTexts).filter(id => !editPlatforms.includes(id))
    if (orphaned.length === 0) return
    const next = { ...forkedTexts }
    for (const id of orphaned) delete next[id]
    onPlatformTextsChange?.(next)
    setActiveAccount(current => (current && orphaned.includes(current) ? null : current))
  }, [editPlatforms, forkedTexts, onPlatformTextsChange])

  const handlePlatformRemove = React.useCallback((platformOrId: string) => {
    setEditPlatforms(prev => prev.filter(p => p !== platformOrId))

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
  }, [mode, onDraftUpdate, onAccountsChange, draftPost, setEditPlatforms])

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

  return (
    <div className={`flex items-stretch h-full overflow-hidden min-w-0 transition-[margin] duration-200 ${composeSidebarCollapsed ? 'mr-6' : 'md:mr-[calc(448px+1.5rem)]'}`}>
      {/* Left Column: Post Card */}
      {/* Centred, with one cap.
          It used to be capped and left-aligned, so every pixel the editor did
          not use piled up on its right — directly against the preview rail. On
          a 2560px screen that was ~760px of dead space on one side and none on
          the other, which reads as a layout mistake rather than a margin.
          Centring makes the slack symmetric, and the wider cap means it does
          not appear at all until well past 1920px.

          `mx-auto` was already here but gated on both sidebars being collapsed,
          and one of those flags can never be true: `showPostsSidebar` is only
          ever set to `false`. So in the default layout it never applied.

          The cap is px, not `max-w-7xl`: this app sets `html { font-size: 14px }`,
          so every rem utility renders at 7/8 of its name and `max-w-7xl` was
          really 1120px, not 1280. */}
      <div className="flex-1 min-w-0 mx-auto w-full max-w-[1280px] flex flex-col overflow-y-auto scrollbar-hide">
        <div className="flex flex-col px-0 gap-4 min-w-0">
          {/* The title and Save draft moved to the page topbar, which spans both
              columns — the draft's state belongs to the page, not to the half
              of it holding the editor. What stays here is the mobile-only path:
              the rail is a drawer on small screens, so these are the only way
              to reach schedule and publish there. */}
          {mode === 'compose' && isMobileDevice && (
            <div className="flex items-center justify-end">
              <div className="flex items-center gap-2">
                {onSchedule && (
                  <button
                    onClick={() => setMobileDrawerOpen(true)}
                    className="flex items-center gap-1.5 px-3 py-1.5 border border-rule bg-paper text-ink-soft hover:border-ink hover:text-ink font-sans text-[12px] font-medium transition-colors"
                  >
                    <CalendarClock className="w-3.5 h-3.5" />
{tCompose('schedule')}
                  </button>
                )}
                {onPostNow && (
                  <button
                    onClick={onPostNow}
                    disabled={isPosting}
                    className={raisedClass('primary', 'gap-1.5 px-3.5 py-1.5 font-sans text-[12px] font-semibold')}
                  >
                    <Send className="w-3.5 h-3.5" />
{tCompose('publish')}
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Who this is going out as, above the thing being written.
              It used to sit in the right rail under "publish post", which put
              the account with the send button rather than with the draft — and
              on a phone, where the rail is `hidden md:flex`, the only way to
              see it at all was to open the schedule drawer. The account is a
              property of what you are writing, so it belongs beside it. */}
          {mode === 'compose' && (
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
              isContentValid={isContentValid}
              platformValidations={platformValidations}
            />
          )}

          <Card className={raisedCardClass('bg-paper rounded-[4px] overflow-hidden')}>
            <CardContent className="p-0 flex flex-col min-w-0">
              <div className="flex flex-col min-w-0">
                {/* Scheduled post banner */}
                {forceReadOnly && onUnschedule && (
                  <div className="flex items-center justify-between gap-3 px-4 py-3 bg-flame-tint border border-flame">
                    <div className="flex items-center gap-2 text-sm text-amber-700">
                      <Clock className="h-4 w-4 flex-shrink-0" />
                      <span>{tMedia('scheduledReadOnly')}</span>
                    </div>
                    <button
                      onClick={onUnschedule}
                      disabled={isUnscheduling}
                      className={raisedClass('primary', 'gap-1.5 px-3 py-1.5 font-sans text-[12px] font-semibold flex-shrink-0')}
                    >
                      <Pencil className="h-3 w-3" />
                      {isUnscheduling ? tMedia('unscheduling') : tMedia('unscheduleToEdit')}
                    </button>
                  </div>
                )}
                {mode === 'compose' && !isReadOnly && editorNotice}
                {/* Post Content */}
                <div className="flex flex-col">
                  <AccountTabs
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
                    userTags={editUserTags}
                    onUserTagsChange={setEditUserTags}
                  />
                </div>

              {/* Media Carousel - Always show in compose and review modes */}
              <div className="flex-shrink-0 min-w-0 overflow-hidden border-t border-rule">
                <div>
                  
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
                  onMediaClick={(urls, index) => {
                    setSelectedMediaUrls(urls)
                    setSelectedMediaIndex(index)
                    setMediaPreviewOpen(true)
                  }}
                  onAddMedia={() => setMediaSelectionDialogOpen(true)}
                  isEditing={true}
                  alwaysShow={true}
                />
                </div>
              </div>

              {/* Validation Bar - Bottom of card */}
              {editPlatforms.length > 0 && (
                <ValidationBar
                  content={editContent}
                  mediaUrls={currentMediaUrls}
                  selectedPlatforms={editPlatforms}
                  socialAccounts={socialAccounts}
                  onValidationChange={handleValidationChange}
                  onPlatformValidationsChange={setPlatformValidations}
                  reelsPlatforms={reelsPlatforms}
                  pinterestBoardIds={pinterestBoardIds}
                  tiktokConfigs={tiktokConfigs}
                  forkedTexts={forkedTexts}
                  onTailor={isReadOnly ? undefined : handleTailor}
                />
              )}
              </div>

            </CardContent>
          </Card>

        </div>
      </div>

      {/* Right Sidebar: Preview and Schedule */}
      {displayPost && (
        <ComposeSidebar
          collapsed={composeSidebarCollapsed}
          onToggleCollapse={() => setComposeSidebarCollapsed(prev => !prev)}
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
          composeMode={composeMode}
          onComposeModeChange={onComposeModeChange}
          publishMode={publishMode}
          scheduledDate={scheduledDate}
          scheduledTime={scheduledTime}
          editDate={editDate}
          editTime={editTime}
          isSavingDraft={isSavingDraft}
          isPosting={isPosting}
          onSaveDraft={onSaveDraft}
          onPostNow={onPostNow}
          onSchedule={onSchedule}
          onPublishModeChange={onPublishModeChange}
          onScheduledDateChange={onScheduledDateChange}
          onScheduledTimeChange={onScheduledTimeChange}
          onEditDateChange={setEditDate}
          onEditTimeChange={setEditTime}
          onDateTimeUpdate={(date, time) => {
            if (post) {
              handleDateTimeUpdate(post.id, date, time)
            }
          }}
          post={post}
          onDateTimeUpdateForPost={handleDateTimeUpdate}
          validationErrors={aiChatValidationContext.errors}
          platformCharacterLimit={aiChatValidationContext.characterLimit}
          pinterestBoardIds={pinterestBoardIds}
          onPinterestBoardChange={onPinterestBoardChange}
          pinterestPinTitles={pinterestPinTitles}
          onPinterestPinTitleChange={onPinterestPinTitleChange}
          tiktokConfigs={tiktokConfigs}
          onTiktokConfigChange={onTiktokConfigChange}
          instagramReelConfigs={instagramReelConfigs}
          onInstagramReelConfigChange={onInstagramReelConfigChange}
          instagramFacebookPostConfigs={instagramFacebookPostConfigs}
          onInstagramFacebookPostConfigChange={onInstagramFacebookPostConfigChange}
          youtubeConfigs={youtubeConfigs}
          onYoutubeConfigChange={onYoutubeConfigChange}
          xCommunityConfigs={xCommunityConfigs}
          onXCommunityConfigChange={onXCommunityConfigChange}
          onReelsPlatformsChange={handleReelsPlatformsChange}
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
          isContentValid={mode === 'compose' ? isContentValid : true}
          platformValidations={platformValidations}
          reviewDecision={reviewDecision}
          onApprove={onApprove}
          onMarkAsDraft={onMarkAsDraft}
          onDiscard={onDiscard}
          onClearDecision={onClearDecision}
        />
      )}

      {/* Mobile Schedule Drawer */}
      {isMobileDevice && displayPost && (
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
                  composeMode={composeMode}
                  onComposeModeChange={onComposeModeChange}
                  publishMode={publishMode}
                  scheduledDate={scheduledDate}
                  scheduledTime={scheduledTime}
                  editDate={editDate}
                  editTime={editTime}
                  isSavingDraft={isSavingDraft}
                  isPosting={isPosting}
                  onSaveDraft={onSaveDraft}
                  onPostNow={onPostNow}
                  onSchedule={() => { onSchedule?.(); setMobileDrawerOpen(false) }}
                  onPublishModeChange={onPublishModeChange}
                  onScheduledDateChange={onScheduledDateChange}
                  onScheduledTimeChange={onScheduledTimeChange}
                  onEditDateChange={setEditDate}
                  onEditTimeChange={setEditTime}
                  onDateTimeUpdate={(date, time) => {
                    if (post) {
                      handleDateTimeUpdate(post.id, date, time)
                    }
                  }}
                  post={post}
                  onDateTimeUpdateForPost={handleDateTimeUpdate}
                  validationErrors={aiChatValidationContext.errors}
                  platformCharacterLimit={aiChatValidationContext.characterLimit}
                  pinterestBoardIds={pinterestBoardIds}
                  onPinterestBoardChange={onPinterestBoardChange}
                  pinterestPinTitles={pinterestPinTitles}
                  onPinterestPinTitleChange={onPinterestPinTitleChange}
                  tiktokConfigs={tiktokConfigs}
                  onTiktokConfigChange={onTiktokConfigChange}
                  instagramReelConfigs={instagramReelConfigs}
                  onInstagramReelConfigChange={onInstagramReelConfigChange}
                  instagramFacebookPostConfigs={instagramFacebookPostConfigs}
                  onInstagramFacebookPostConfigChange={onInstagramFacebookPostConfigChange}
                  youtubeConfigs={youtubeConfigs}
                  onYoutubeConfigChange={onYoutubeConfigChange}
                  xCommunityConfigs={xCommunityConfigs}
                  onXCommunityConfigChange={onXCommunityConfigChange}
                  onReelsPlatformsChange={handleReelsPlatformsChange}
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
                  isContentValid={mode === 'compose' ? isContentValid : true}
                  platformValidations={platformValidations}
                  reviewDecision={reviewDecision}
                  onApprove={onApprove}
                  onMarkAsDraft={onMarkAsDraft}
                  onDiscard={onDiscard}
                  onClearDecision={onClearDecision}
                  mobileDrawerMode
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
          const firebaseUrlsToAdd: string[] = []
          const blobFilesToUpload: MediaFile[] = []
          
          // Separate workspace media (already have Firebase URLs) from local uploads (blob URLs)
          newFiles.forEach(file => {
            if (file.firebaseUrl) {
              // Existing workspace media - add Firebase URL to keptMediaUrls
              // Check if URL is already in keptMediaUrls
              const isInKeptUrls = keptMediaUrls.includes(file.firebaseUrl)
              
              if (!isInKeptUrls) {
                firebaseUrlsToAdd.push(file.firebaseUrl)
              }
            } else if (file.preview && file.preview.startsWith('blob:') && file.file) {
              // New file from local computer (blob URL) - upload immediately to Firebase Storage
              blobFilesToUpload.push(file)
            }
          })
          
          // Upload locally uploaded files immediately to Firebase Storage
          // This ensures they behave exactly like workspace media
          if (blobFilesToUpload.length > 0 && user?.uid && workspaceId) {
            try {
              toast.info(`Uploading ${blobFilesToUpload.length} media file(s)...`)

              // Get auth token for media API calls
              const { getAuth: getAuthForUpload } = await import('firebase/auth')
              const authForUpload = getAuthForUpload()
              const uploadToken = await authForUpload.currentUser?.getIdToken()

              const uploadPromises = blobFilesToUpload.map(async (mediaFile) => {
                // Upload to workspace media storage
                const firebaseUrl = await StorageService.uploadWorkspaceMedia(workspaceId, mediaFile.file)

                // Determine file type (matches workspace media schema: document, not pdf)
                let fileType: 'image' | 'video' | 'document' | 'other' = 'other'
                if (mediaFile.file.type.startsWith('image/')) {
                  fileType = 'image'
                } else if (mediaFile.file.type.startsWith('video/')) {
                  fileType = 'video'
                } else if (mediaFile.file.type === 'application/pdf' || mediaFile.file.name.toLowerCase().endsWith('.pdf')) {
                  fileType = 'document'
                }

                // Save metadata to Firestore media collection. The picker
                // measured video length when the file was chosen, so the
                // platform duration cap is enforceable from the doc alone
                // afterwards — no download, no Cloud Task.
                const durationSeconds = await resolveVideoDurationForUpload(
                  mediaFile.file,
                  mediaFile.durationSeconds
                )
                await fetch(`/api/workspace/${workspaceId}/media`, {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${uploadToken}`,
                  },
                  body: JSON.stringify({
                    url: firebaseUrl,
                    name: mediaFile.file.name,
                    type: fileType,
                    size: mediaFile.file.size,
                    userId: user.uid,
                    tags: ['compose'], // Tag media from compose page
                    durationSeconds,
                  })
                })

                // Revoke blob URL to free memory
                URL.revokeObjectURL(mediaFile.preview)

                return firebaseUrl
              })
              
              const uploadedUrls = await Promise.all(uploadPromises)
              
              // Add uploaded Firebase URLs to keptMediaUrls (same as workspace media)
              firebaseUrlsToAdd.push(...uploadedUrls)
              
              toast.success(`Uploaded ${uploadedUrls.length} media file(s)`)
            } catch (error) {
              reportHandledError(error, 'compose_canvas.media_file_upload');
              toast.error(tToasts('failedUploadMedia'))
              // Don't add files if upload failed
              return
            }
          }
          
          // Add Firebase URLs to keptMediaUrls (for drag-and-drop)
          // Now all media (workspace + locally uploaded) are Firebase URLs
          if (firebaseUrlsToAdd.length > 0) {
            setKeptMediaUrls(prev => [...prev, ...firebaseUrlsToAdd])
            
            // Update draft with Firebase URLs
            if (mode === 'compose' && onDraftUpdate && draftPost) {
              const updatedMediaUrls = [...keptMediaUrls, ...firebaseUrlsToAdd].filter(url => 
                !url.startsWith('blob:') && (url.startsWith('http') || url.startsWith('https'))
              )
              onDraftUpdate({ 
                content: { 
                  ...draftPost.content, 
                  mediaUrls: updatedMediaUrls
                } 
              })
            }
          }
        }}
        workspaceId={workspaceId}
        selectedPlatforms={editPlatforms}
        socialAccounts={socialAccounts}
        existingMediaFiles={[]}
        acceptTypes={COMPOSE_ACCEPT_TYPES}
      />

      {/* Media Preview Dialog - always mounted to preserve loaded image cache */}
      <MediaPreviewDialog
        mediaUrls={selectedMediaUrls}
        initialIndex={selectedMediaIndex}
        open={mediaPreviewOpen}
        onOpenChange={setMediaPreviewOpen}
      />

      {/* Post Details Modal */}
      {selectedPostForPreview && (
        <PostPreviewModal
          post={selectedPostForPreview}
          socialAccounts={socialAccounts}
          open={!!selectedPostForPreview}
          onOpenChange={(open) => !open && setSelectedPostForPreview(null)}
          onUpdate={async () => { await refreshPosts() }}
        />
      )}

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
  )
}
