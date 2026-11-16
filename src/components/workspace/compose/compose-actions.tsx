'use client'

import { supportsThreadChain } from '@/lib/platforms/common/thread-chain'
import { ThreadPartsEditor } from './thread-parts-editor'
import React from 'react'
import { trackEvent } from '@/lib/analytics'
import { EVENTS } from '@/lib/events'
import type { SlackChannelChoice } from '@/components/workspace/compose/slack-channel-field'
import type { YouTubePostConfig as YoutubeConfig } from '@/lib/platforms/youtube/config'
import { YOUTUBE_CATEGORIES } from '@/lib/platforms/youtube/categories'
import { firstCommentMax, supportsFirstComment } from '@/lib/platforms/common/first-comment'
import { apiResponseError, reportClientFailure } from '@/lib/client-failure';
import { SkipForward, FileText as FileTextIcon, Loader2, CheckCircle2, XCircle, RefreshCw, Info, X, Share2, LayoutGrid, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { AccountChoiceCard } from './account-choice-card'
import {
  PlatformOptionField,
  PlatformOptionLabel,
  PlatformOptionSection,
  PlatformOptionNote,
  PlatformOptionToggle,
  platformOptionInputClass,
  optionNeedsAttention,
} from './platform-option'
import { useTiktokCreatorInfo } from './use-tiktok-creator-info'
import { DateTimePicker } from './date-time-picker'
import { ScheduleDistance, SuggestedTimeChips } from './suggested-time-chips'
import { tomorrowISODate, type SuggestedTime } from '@/lib/compose/suggested-times'
import { SocialAccount, UserTag } from '@/types/database'
import { useTranslations } from 'next-intl'
import { InstagramTagsField } from './instagram-tags-field'
import { SlackChannelField } from './slack-channel-field'
import { YouTubeTagsField } from './youtube-tags-field'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { useAuth } from '@/components/auth/auth-context'
import { useSubscription } from '@/hooks/use-subscription'
import { useWorkspace } from '@/contexts/workspace-context'
import { billingHref } from '@/lib/billing/billing-link'
import { toast } from 'sonner'
import { useParams } from 'next/navigation'
import Link from 'next/link'
import { getRequiredMediaTypes, isMediaRequired } from '@/lib/platforms/common/media-specs'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import type { TikTokPostConfig } from '@/lib/platforms/tiktok/creator-info'
import { raisedButtonClass } from '@/components/ui/raised-button'
import { AppInlineEmpty } from '@/components/ui/app-surface'
import { Anty } from '@/components/brand/anty'
import { isPinterestLink, PINTEREST_LINK_MAX } from '@/lib/platforms/pinterest/link'
import { CoverImageField } from '@/components/workspace/compose/cover-image-field'
import { attachedMediaTypes } from '@/lib/media/attached-media'
import type { GoogleBusinessCtaConfig, InstagramReelConfig } from '@/hooks/use-post-editor'
import {
  GOOGLE_BUSINESS_CTA_ACTIONS,
  GOOGLE_BUSINESS_CTA_URL_MAX,
  isCtaUrl,
  type GoogleBusinessCtaAction,
} from '@/lib/platforms/google-business/call-to-action'

interface ComposeActionsProps {
  mode: 'compose' | 'review'
  /**
   * Render only the destination pickers (which accounts this post goes to),
   * dropping review actions, platform config and the date/time picker.
   *
   * Compose on mobile renders this inline under the editor: the full panel
   * lives in the sidebar, which is `hidden md:flex`, so on a phone the only
   * way to see where a post was going was to open the schedule drawer.
   */
  destinationOnly?: boolean
  /**
   * The inverse of `destinationOnly`: render everything EXCEPT the account
   * pickers. Compose puts "posting as" beside the editor now — the account is
   * a property of what you are writing, not of when it goes out — so the rail
   * needs to drop the pickers without losing the options and actions below.
   */
  hideDestinations?: boolean
  /**
   * Leave out the per-platform options and keep only "when to publish" and the
   * actions. The rail shows options on their own tab, and the timing and
   * Post buttons stay pinned under both tabs.
   */
  optionsHidden?: boolean
  /**
   * The accounts whose options to show; defaults to every selected account.
   * The rail passes the account open in the editor's "Copy for" row.
   */
  optionsAccountIds?: string[]
  /** Times to offer as chips under the date picker (compose only). */
  suggestedTimes?: SuggestedTime[]
  /** Non-zero opens the date picker once; `onDatePickerOpened` acknowledges it. */
  datePickerOpenSignal?: number
  onDatePickerOpened?: () => void
  publishMode?: 'now' | 'schedule'
  scheduledDate?: string
  scheduledTime?: string
  editDate?: string
  editTime?: string
  previewTheme: 'light' | 'dark'
  onSaveDraft?: () => void
  onPublishModeChange?: (mode: 'now' | 'schedule') => void
  onPreviewThemeChange: (theme: 'light' | 'dark') => void
  onScheduledDateChange?: (date: string) => void
  onScheduledTimeChange?: (time: string) => void
  onEditDateChange?: (date: string) => void
  onEditTimeChange?: (time: string) => void
  onDateTimeUpdate?: (date: string, time: string) => void
  // Platform selection props
  socialAccounts?: SocialAccount[]
  editPlatforms?: string[]
  onPlatformAdd?: (platformId: string) => void
  onPlatformRemove?: (platformOrId: string) => void
  canSelectPlatform?: (platform: string) => { canSelect: boolean; reason?: string }
  platformValidations?: Record<string, boolean> // Per-platform validation status (accountId -> isValid)
  // Review mode props
  reviewDecision?: 'approve' | 'draft' | 'discard' | null
  onApprove?: () => void
  onMarkAsDraft?: () => void
  onDiscard?: () => void
  onClearDecision?: () => void
  // Pinterest board selection props
  pinterestBoardIds?: Record<string, string> // accountId -> boardId
  onPinterestBoardChange?: (accountId: string, boardId: string) => void
  // Pinterest pin title props
  pinterestPinTitles?: Record<string, string> // accountId -> pinTitle
  pinterestLinks?: Record<string, string> // accountId -> destination URL
  onPinterestPinTitleChange?: (accountId: string, pinTitle: string) => void
  onPinterestLinkChange?: (accountId: string, link: string) => void
  // TikTok configuration props
  tiktokConfigs?: Record<string, TikTokPostConfig> // accountId -> config
  onTiktokConfigChange?: (accountId: string, config: TikTokPostConfig) => void
  /** The creator's longest allowed video, reported once creator info loads. */
  onTiktokMaxDurationChange?: (accountId: string, maxSec: number | null) => void
  // Instagram Reel configuration props
  instagramReelConfigs?: Record<string, InstagramReelConfig> // accountId -> config
  onInstagramReelConfigChange?: (accountId: string, config: InstagramReelConfig) => void
  // Instagram/Facebook Post configuration props
  instagramFacebookPostConfigs?: Record<string, { publishType?: 'timeline' | 'story' }> // accountId -> config
  /** The post's tags; Instagram people tags are edited in its options. */
  userTags?: UserTag[]
  onUserTagsChange?: (tags: UserTag[]) => void
  /** The post's media, for placing Instagram tags on it. */
  mediaUrls?: string[]
  onInstagramFacebookPostConfigChange?: (accountId: string, config: { publishType?: 'timeline' | 'story' }) => void
  // YouTube configuration props
  youtubeConfigs?: Record<string, YoutubeConfig> // accountId -> config
  onYoutubeConfigChange?: (accountId: string, config: YoutubeConfig) => void
  /** Slack: the channel each Slack post goes to (unset = the account's default). */
  slackChannels?: Record<string, SlackChannelChoice>
  onSlackChannelChange?: (accountId: string, channel: SlackChannelChoice) => void
  // The first comment, per account: posted right after the post goes live
  firstComments?: Record<string, string>
  onFirstCommentChange?: (accountId: string, text: string) => void
  /** X: the replies after the post, published as a thread. */
  threadParts?: Record<string, string[]>
  onThreadPartsChange?: (accountId: string, parts: string[]) => void
  /** Google Business Profile: the post's button, per account. */
  googleBusinessCtas?: Record<string, GoogleBusinessCtaConfig>
  onGoogleBusinessCtaChange?: (accountId: string, config: GoogleBusinessCtaConfig) => void
  // Callback to report which platforms are in reels section (for validation)
  isReadOnly?: boolean
}

export function ComposeActions({
  mode,
  destinationOnly = false,
  hideDestinations = false,
  optionsHidden = false,
  optionsAccountIds,
  suggestedTimes,
  datePickerOpenSignal,
  onDatePickerOpened,
  publishMode = 'now',
  scheduledDate,
  scheduledTime,
  editDate,
  editTime,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  previewTheme: _previewTheme,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  onSaveDraft: _onSaveDraft,
  onPublishModeChange,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  onPreviewThemeChange: _onPreviewThemeChange,
  onScheduledDateChange,
  onScheduledTimeChange,
  onEditDateChange,
  onEditTimeChange,
  onDateTimeUpdate,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  socialAccounts = [],
  editPlatforms = [],
  onPlatformAdd,
  onPlatformRemove,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  canSelectPlatform: _canSelectPlatform,
  platformValidations = {},
  // Review mode props
  reviewDecision,
  onApprove,
  onMarkAsDraft,
  onDiscard,
  onClearDecision,
  // Pinterest board selection props
  pinterestBoardIds = {},
  onPinterestBoardChange,
  // Pinterest pin title props
  pinterestPinTitles = {},
  pinterestLinks = {},
  onPinterestPinTitleChange,
  onPinterestLinkChange,
  // TikTok configuration props
  tiktokConfigs = {},
  onTiktokConfigChange,
  onTiktokMaxDurationChange,
  // Instagram Reel configuration props
  instagramReelConfigs = {},
  onInstagramReelConfigChange,
  // Instagram/Facebook Post configuration props
  instagramFacebookPostConfigs = {},
  userTags = [],
  onUserTagsChange,
  mediaUrls = [],
  onInstagramFacebookPostConfigChange,
  // YouTube configuration props
  youtubeConfigs = {},
  onYoutubeConfigChange,
  slackChannels = {},
  onSlackChannelChange,
  firstComments = {},
  onFirstCommentChange,
  threadParts = {},
  onThreadPartsChange,
  googleBusinessCtas = {},
  onGoogleBusinessCtaChange,
  // Reels platforms callback
  isReadOnly: isReadOnlyProp = false,
}: ComposeActionsProps) {
  const t = useTranslations('compose.actions')
  // A Reel cover only means something when the post is a video.
  const hasVideo = attachedMediaTypes(mediaUrls).includes('video')
  const { user } = useAuth()
  const { subscription } = useSubscription()
  const { currentWorkspace } = useWorkspace()
  const params = useParams()
  const workspaceId = params.workspaceId as string
  // "Next posting slot": the one selected account's next free weekly slot
  // (GET /api/socials/[accountId]/next-slot, the time MCP and the API resolve
  // `next_slot` to). It fills the picker; Schedule then commits as for any time.
  const [nextSlotLoading, setNextSlotLoading] = React.useState(false)
  const fillNextSlot = async (accountId: string) => {
    if (!user) return
    setNextSlotLoading(true)
    try {
      const token = await user.getIdToken()
      const res = await fetch(`/api/socials/${accountId}/next-slot?workspaceId=${encodeURIComponent(workspaceId)}`, {
        headers: { Authorization: `Bearer ${token}` },
      })
      const body = (await res
        .json()
        // error-reporting: log-only — a non-JSON answer falls back to the generic next-slot error below.
        .catch(() => ({}))) as { at?: string; message?: string }
      if (!res.ok || !body.at) {
        toast.error(body.message || t('nextSlot.error'))
        return
      }
      const at = new Date(body.at)
      const pad = (n: number) => String(n).padStart(2, '0')
      const date = `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`
      const time = `${pad(at.getHours())}:${pad(at.getMinutes())}`
      onScheduledDateChange?.(date)
      onScheduledTimeChange?.(time)
      onDateTimeUpdate?.(date, time)
    } catch {
      // error-reporting: log-only — a network failure on a helper button; the picker still works by hand.
      toast.error(t('nextSlot.error'))
    } finally {
      setNextSlotLoading(false)
    }
  }

  // Derive read-only state from review decision or external prop (e.g. scheduled posts)
  const isReadOnly = reviewDecision != null || isReadOnlyProp
  
  
  // Pinterest boards state - initialize from localStorage if available
  const [pinterestBoards, setPinterestBoards] = React.useState<Record<string, Array<{ id: string; name: string }>>>(() => {
    if (typeof window !== 'undefined') {
      try {
        const stored = localStorage.getItem(`pinterest-boards-${workspaceId}`)
        return stored ? JSON.parse(stored) : {}
      } catch {
        // error-reporting: log-only — an unreadable board cache behaves as a
        // cache miss; the boards are refetched.
        return {}
      }
    }
    return {}
  })
  const [loadingBoards, setLoadingBoards] = React.useState<Record<string, boolean>>({})
  
  /**
   * Every connected account, in one list.
   *
   * There used to be two — "posting as" and "posting as (reel/short)" — and
   * the split was fiction. Nothing about it ever reached a publisher: the only
   * per-account settings that survive to publish time are `postToGrid` and
   * `publishType`, and the format itself is decided by the platform from the
   * file. YouTube infers Shorts from aspect ratio and duration ("there is no
   * Shorts flag in the API", youtube/publisher.ts). Facebook Pages have no
   * /reels endpoint, so /videos auto-converts. Instagram publishes any video
   * as REELS regardless, with `share_to_feed` deciding whether it also lands
   * on the grid. TikTok has one kind of post.
   *
   * So the two lists asked the user to make a choice that does not exist, and
   * cost a per-account placement map to keep coherent once several accounts
   * could be selected at once.
   */
  const postAccounts = socialAccounts

  const optionNeeded = (account: SocialAccount) =>
    optionNeedsAttention(account, { tiktokConfigs, pinterestBoardIds, slackChannels, googleBusinessCtas })

  const handlePlatformToggle = (accountId: string) => {
    // Multi-select, and that is all it is now: no sections to place an account
    // into, so no placement to disambiguate.
    if (editPlatforms.includes(accountId)) {
      onPlatformRemove?.(accountId)
      return
    }
    onPlatformAdd?.(accountId)
  }


  // Get selected Pinterest accounts
  const optionAccountIds = optionsAccountIds ?? editPlatforms

  const selectedPinterestAccounts = React.useMemo(() => {
    return socialAccounts.filter(account => {
      const isSelected = optionAccountIds.includes(account.id)
      return account.platform.toLowerCase() === 'pinterest' && isSelected
    })
  }, [socialAccounts, optionAccountIds])

  // Get selected TikTok accounts
  const selectedTiktokAccounts = React.useMemo(() => {
    return socialAccounts.filter(account => {
      const isSelected = optionAccountIds.includes(account.id)
      return account.platform.toLowerCase() === 'tiktok' && isSelected
    })
  }, [socialAccounts, optionAccountIds])

  // TikTok's per-creator posting options: fetched once per account per mount,
  // with a manual "Try again" after a failure (see the hook for why).
  // Every selected TikTok account, not only the ones on show: the creator
  // info also carries each account's max video length, which validation needs
  // whichever account the options panel is scoped to.
  const tiktokAccountIds = React.useMemo(
    () =>
      socialAccounts
        .filter(account => account.platform.toLowerCase() === 'tiktok' && editPlatforms.includes(account.id))
        .map(account => account.id),
    [socialAccounts, editPlatforms]
  )
  const {
    creatorInfo: tiktokCreatorInfo,
    loading: tiktokInfoLoading,
    failed: tiktokInfoFailed,
    retry: retryTiktokCreatorInfo,
  } = useTiktokCreatorInfo({
    accountIds: tiktokAccountIds,
    user,
    workspaceId,
    onMaxDurationChange: onTiktokMaxDurationChange,
  })

  // Accounts that get the timeline/story publish-type picker: Instagram, and
  // Facebook Pages, whose stories go through the Page Stories API
  // (facebook/story.ts).
  const selectedInstagramFacebookPostAccounts = React.useMemo(() => {
    return socialAccounts.filter(account => {
      const platform = account.platform.toLowerCase()
      return (platform === 'instagram' || platform === 'facebook') && optionAccountIds.includes(account.id)
    })
  }, [socialAccounts, optionAccountIds])

  const selectedYoutubeAccounts = React.useMemo(() => {
    return socialAccounts.filter(account => {
      return account.platform.toLowerCase() === 'youtube' && optionAccountIds.includes(account.id)
    })
  }, [socialAccounts, optionAccountIds])

  const selectedSlackAccounts = React.useMemo(() => {
    return socialAccounts.filter(account => account.platform.toLowerCase() === 'slack' && optionAccountIds.includes(account.id))
  }, [socialAccounts, optionAccountIds])

  const selectedGoogleBusinessAccounts = React.useMemo(() => {
    return socialAccounts.filter(account => account.platform.toLowerCase() === 'google_business' && optionAccountIds.includes(account.id))
  }, [socialAccounts, optionAccountIds])

  // X: its one option is the thread (#2722).
  const selectedThreadAccounts = React.useMemo(() => {
    return socialAccounts.filter(account => supportsThreadChain(account.platform.toLowerCase()) && optionAccountIds.includes(account.id))
  }, [socialAccounts, optionAccountIds])

  // Platforms whose only option is the first comment (LinkedIn, Threads,
  // Bluesky, Mastodon). Instagram, Facebook and YouTube show it in their own block.
  const selectedFirstCommentOnlyAccounts = React.useMemo(() => {
    return socialAccounts.filter(account => {
      const platform = account.platform.toLowerCase()
      return supportsFirstComment(platform) &&
        !['instagram', 'facebook', 'youtube'].includes(platform) &&
        optionAccountIds.includes(account.id)
    })
  }, [socialAccounts, optionAccountIds])

  // A paid-plan feature, like comment replies: locked on Free. Only the
  // owner's own plan is known here, so a member sees it open and the publish
  // decides (`paid_plan`), as it does for every surface.
  const firstCommentLocked =
    subscription?.plans?.comments === false && !!user?.uid && currentWorkspace?.ownerId === user.uid

  // The first comment, posted once the post is live. The post counts as
  // published whatever the comment does.
  const renderFirstCommentField = (account: SocialAccount) => {
    const platform = account.platform.toLowerCase()
    const value = firstComments[account.id] || ''
    const max = firstCommentMax(platform) ?? 0
    return (
      <PlatformOptionField
        label={t('firstComment')}
        hint={t(platform === 'youtube' ? 'tooltips.firstCommentYoutube' : 'tooltips.firstComment')}
        action={value ? (
          <span className="font-mono text-[10px] text-ink-muted tabular-nums">{value.length}/{max}</span>
        ) : undefined}
      >
        <textarea
          value={value}
          onChange={(e) => onFirstCommentChange?.(account.id, e.target.value)}
          placeholder={t('firstCommentPlaceholder')}
          maxLength={max || undefined}
          rows={3}
          disabled={isReadOnly || firstCommentLocked}
          className={cn(platformOptionInputClass, 'resize-y min-h-[72px]', (isReadOnly || firstCommentLocked) && "opacity-50 cursor-not-allowed")}
        />
        {firstCommentLocked && (
          <p className="font-sans text-[11.5px] leading-4 text-ink-muted">
            {t('firstCommentLocked')}{' '}
            <Link href={billingHref({ plan: 'builder', reason: 'comments', workspaceId })} className="underline underline-offset-2 text-ink">
              {t('firstCommentLockedCta')}
            </Link>
          </p>
        )}
      </PlatformOptionField>
    )
  }


  // Track which accounts we've attempted to fetch (to prevent infinite loops)
  // Initialize from localStorage to persist across page refreshes
  const getInitialFetchedAccounts = (): Set<string> => {
    if (typeof window !== 'undefined') {
      try {
        const stored = localStorage.getItem(`pinterest-fetched-${workspaceId}`)
        return stored ? new Set<string>(JSON.parse(stored)) : new Set<string>()
      } catch {
        // error-reporting: log-only — an unreadable "already fetched" marker
        // only causes one redundant refetch.
        return new Set<string>()
      }
    }
    return new Set<string>()
  }
  const fetchedAccountsRef = React.useRef<Set<string>>(getInitialFetchedAccounts())
  const failedAccountsRef = React.useRef<Set<string>>(new Set())
  const autoSelectedAccountsRef = React.useRef<Set<string>>(new Set())
  
  // Create board dialog state
  const [createBoardDialogOpen, setCreateBoardDialogOpen] = React.useState(false)
  const [creatingBoardForAccount, setCreatingBoardForAccount] = React.useState<SocialAccount | null>(null)
  const [newBoardName, setNewBoardName] = React.useState('')
  const [newBoardDescription, setNewBoardDescription] = React.useState('')
  const [isCreatingBoard, setIsCreatingBoard] = React.useState(false)

  // Function to fetch boards for a specific Pinterest account
  const fetchBoardsForAccount = React.useCallback(async (account: SocialAccount, forceRefresh = false) => {
    // Skip if already fetched (unless forcing refresh), currently loading, or previously failed (unless forcing refresh)
    if (
      (!forceRefresh && fetchedAccountsRef.current.has(account.id)) ||
      loadingBoards[account.id] ||
      (!forceRefresh && failedAccountsRef.current.has(account.id))
    ) {
      return
    }

    if (!user?.uid || !workspaceId) {
      return
    }

    setLoadingBoards(prev => ({ ...prev, [account.id]: true }))

    try {
      const token = await user.getIdToken()
      const response = await fetch(
        `/api/socials/pinterest/boards?accountId=${encodeURIComponent(account.id)}&workspaceId=${encodeURIComponent(workspaceId)}`,
        {
          headers: {
            'Authorization': `Bearer ${token}`,
          },
        }
      )

      if (!response.ok) {
        // error-reporting: log-only — the body of a non-OK response may not be
        // JSON; the empty object feeds the message fallback below
        const errorData = await response.json().catch(() => ({}))
        console.error(`Failed to fetch boards for account ${account.id}:`, response.statusText, errorData)
        
        // Mark as failed to show error message (even for token mismatch - user needs to reconnect)
        failedAccountsRef.current.add(account.id)
        return
      }

      const data = await response.json()
      
      // Mark as fetched successfully (always mark as fetched after successful fetch)
      fetchedAccountsRef.current.add(account.id)
      failedAccountsRef.current.delete(account.id)
      
      // Persist fetched accounts to localStorage
      if (typeof window !== 'undefined') {
        try {
          localStorage.setItem(`pinterest-fetched-${workspaceId}`, JSON.stringify(Array.from(fetchedAccountsRef.current)))
        } catch (error) {
          // error-reporting: log-only — localStorage may be blocked; the value
          // is a cache and is refetched on the next mount.
          console.error('Failed to save fetched accounts to localStorage:', error)
        }
      }
      
      setPinterestBoards(prev => {
        // If we already have boards for this account (e.g., from manual creation),
        // merge them with fetched boards to avoid overwriting manually created boards
        // that might not appear in Pinterest API responses
        const existingBoards = prev[account.id] || []
        const fetchedBoards = data.boards || []
        
        // Merge boards, avoiding duplicates by ID
        const boardMap = new Map()
        existingBoards.forEach(board => boardMap.set(board.id, board))
        fetchedBoards.forEach((board: { id: string; name: string }) => boardMap.set(board.id, board))
        
        const newBoards = {
          ...prev,
          [account.id]: Array.from(boardMap.values())
        }
        
        // Persist to localStorage
        if (typeof window !== 'undefined') {
          try {
            localStorage.setItem(`pinterest-boards-${workspaceId}`, JSON.stringify(newBoards))
          } catch (error) {
            // error-reporting: log-only — localStorage may be blocked; the
            // boards are refetched on the next mount.
            console.error('Failed to save boards to localStorage:', error)
          }
        }
        
        return newBoards
      })
    } catch (error) {
      // error-reporting: log-only — per-account, and recorded in
      // `failedAccountsRef` so the picker marks that account unavailable rather
      // than pretending it has no boards.
      console.error(`Error fetching boards for account ${account.id}:`, error)
      failedAccountsRef.current.add(account.id)
    } finally {
      setLoadingBoards(prev => ({ ...prev, [account.id]: false }))
    }
  }, [user, workspaceId, loadingBoards])

  // Function to handle refresh button click
  const handleRefreshBoards = React.useCallback(async (account: SocialAccount) => {
    await fetchBoardsForAccount(account, true)
  }, [fetchBoardsForAccount])

  // Auto-select first board when boards are loaded and no board is selected
  React.useEffect(() => {
    if (!onPinterestBoardChange) return
    
    selectedPinterestAccounts.forEach(account => {
      const boards = pinterestBoards[account.id]
      const selected = pinterestBoardIds[account.id]
      // A board pre-filled from the account's last post (`postDefaults`) may
      // have been deleted on Pinterest since. Once the live list is in, a board
      // that is not on it counts as no board.
      const hasSelectedBoard = Boolean(selected) && (!boards || boards.some(b => b.id === selected))
      const alreadyAutoSelected = autoSelectedAccountsRef.current.has(account.id)
      const stale = Boolean(selected) && !hasSelectedBoard

      // Only auto-select if we have boards, no (live) board is selected, and we haven't already auto-selected for this account
      if (boards && boards.length > 0 && !hasSelectedBoard && (!alreadyAutoSelected || stale)) {
        autoSelectedAccountsRef.current.add(account.id)
        onPinterestBoardChange(account.id, boards[0].id)
      }
    })
  }, [pinterestBoards, selectedPinterestAccounts, onPinterestBoardChange, pinterestBoardIds])
  
  // Reset auto-selected accounts when Pinterest accounts are deselected
  React.useEffect(() => {
    const currentPinterestAccountIds = new Set(selectedPinterestAccounts.map(acc => acc.id))
    
    // Remove accounts that are no longer selected from auto-selected ref
    autoSelectedAccountsRef.current.forEach(accountId => {
      if (!currentPinterestAccountIds.has(accountId)) {
        autoSelectedAccountsRef.current.delete(accountId)
      }
    })
  }, [selectedPinterestAccounts])
  
  // Handle board creation
  const handleCreateBoard = async () => {
    if (!creatingBoardForAccount || !newBoardName.trim() || !user?.uid || !workspaceId) {
      return
    }
    
    setIsCreatingBoard(true)

    try {
      const token = await user.getIdToken()
      const response = await fetch('/api/socials/pinterest/boards/create', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({
          workspaceId: workspaceId,
          userId: user.uid,
          accountId: creatingBoardForAccount.id,
          name: newBoardName.trim(),
          description: newBoardDescription.trim(),
          privacy: 'PUBLIC',
        }),
      })
      
      if (!response.ok) {
        throw await apiResponseError(response, 'Failed to create board')
      }
      
      const data = await response.json()
      const newBoard = data.board
      
      // Add new board to state
      setPinterestBoards(prev => {
        const newBoards = {
          ...prev,
          [creatingBoardForAccount.id]: [...(prev[creatingBoardForAccount.id] || []), newBoard]
        }
        
        // Persist to localStorage
        if (typeof window !== 'undefined') {
          try {
            localStorage.setItem(`pinterest-boards-${workspaceId}`, JSON.stringify(newBoards))
          } catch (error) {
            // error-reporting: log-only — localStorage may be blocked; the
            // boards are refetched on the next mount.
            console.error('Failed to save boards to localStorage:', error)
          }
        }
        
        return newBoards
      })
      
      // Auto-select the newly created board
      if (onPinterestBoardChange) {
        onPinterestBoardChange(creatingBoardForAccount.id, newBoard.id)
      }
      
      // Reset form and close dialog
      setNewBoardName('')
      setNewBoardDescription('')
      setCreateBoardDialogOpen(false)
      setCreatingBoardForAccount(null)
      
    } catch (error) {
      // Pinterest rejecting a duplicate board name is the platform refusing
      // content — a product event. The board-create route has already filed an
      // `$exception` if it thought otherwise.
      reportClientFailure(error, 'compose_actions.handle_create_board');
      alert(error instanceof Error ? error.message : 'Failed to create board')
    } finally {
      setIsCreatingBoard(false)
    }
  }
  
  // Open create board dialog
  const openCreateBoardDialog = (account: SocialAccount) => {
    setCreatingBoardForAccount(account)
    setNewBoardName('')
    setNewBoardDescription('')
    setCreateBoardDialogOpen(true)
  }

  // Reset auto-selected state when Pinterest accounts are deselected (but keep boards)
  React.useEffect(() => {
    const currentPinterestAccountIds = new Set(selectedPinterestAccounts.map(acc => acc.id))
    
    // Remove accounts that are no longer selected from auto-selected ref only
    // Keep boards and fetched state so they persist
    autoSelectedAccountsRef.current.forEach(accountId => {
      if (!currentPinterestAccountIds.has(accountId)) {
        autoSelectedAccountsRef.current.delete(accountId)
      }
    })
  }, [selectedPinterestAccounts])

  return (
    // `min-h-0 flex-1` so the options region below can be the thing that
    // scrolls. Both are inert outside a flex column, which is what the
    // destination-only and review callers give it.
    <div className="flex flex-col gap-6 w-full min-w-0 min-h-0 flex-1">
      {/* Review Actions - Only show in review mode */}
      {!destinationOnly && mode === 'review' && (
        <div className="flex flex-col gap-4 w-full min-w-0">
          <span className="font-sans text-[12.5px] font-semibold text-ink-soft">{t('reviewDecision')}</span>
          {reviewDecision ? (
            <div className={`
              relative overflow-hidden  border-l-4 px-4 py-3.5
              ${reviewDecision === 'approve' ? 'border-l-green-500 bg-green-50/80 ': ''}
              ${reviewDecision === 'draft' ? 'border-l-blue-500 bg-blue-50/80 ': ''}
              ${reviewDecision === 'discard' ? 'border-l-red-500 bg-red-50/80 ': ''}
            `}>
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  {reviewDecision === 'approve' && (
                    <>
                      <div className="flex items-center justify-center h-9 w-9 rounded-full bg-green-100">
                        <CheckCircle2 className="h-5 w-5 text-green-600"/>
                      </div>
                      <div className="flex flex-col">
                        <span className="text-sm font-semibold text-green-800">{t('markedForApproval')}</span>
                      </div>
                    </>
                  )}
                  {reviewDecision === 'draft' && (
                    <>
                      <div className="flex items-center justify-center h-9 w-9 rounded-full bg-blue-100">
                        <FileTextIcon className="h-5 w-5 text-blue-600"/>
                      </div>
                      <div className="flex flex-col">
                        <span className="text-sm font-semibold text-blue-800">{t('saveAsDraft')}</span>
                      </div>
                    </>
                  )}
                  {reviewDecision === 'discard' && (
                    <>
                      <div className="flex items-center justify-center h-9 w-9 rounded-full bg-red-100">
                        <XCircle className="h-5 w-5 text-red-600"/>
                      </div>
                      <div className="flex flex-col">
                        <span className="text-sm font-semibold text-red-800">{t('markedForDiscard')}</span>
                      </div>
                    </>
                  )}
                </div>
                {onClearDecision && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={onClearDecision}
                    className="h-8 px-3 font-sans text-[12px] font-medium text-ink-muted hover:text-ink hover:bg-band"
                  >
                    {t('clear')}
                  </Button>
                )}
              </div>
            </div>
          ) : (
            <div className="flex flex-row gap-3 w-full min-w-0">
              {onDiscard && (
                <Button
                  onClick={onDiscard}
                  className="flex items-center justify-center gap-2 h-11 px-5 bg-red-600 hover:bg-red-600 text-white font-medium shadow-none transition-all flex-1 min-w-0"
                >
                  <XCircle className="h-4 w-4 flex-shrink-0" />
                  <span className="truncate">{t('discard')}</span>
                </Button>
              )}
              {onMarkAsDraft && (
                <Button
                  onClick={onMarkAsDraft}
                  className="flex items-center justify-center gap-2 h-11 px-5 bg-blue-600 hover:bg-blue-600 text-white font-medium shadow-none transition-all flex-1 min-w-0"
                >
                  <FileTextIcon className="h-4 w-4 flex-shrink-0" />
                  <span className="truncate">{t('saveAsDraft')}</span>
                </Button>
              )}
              {onApprove && (
                <Button
                  onClick={onApprove}
                  className="flex items-center justify-center gap-2 h-11 px-5 bg-green-600 hover:bg-green-600 text-white font-medium shadow-none transition-all flex-1 min-w-0"
                >
                  <CheckCircle2 className="h-4 w-4 flex-shrink-0" />
                  <span className="truncate">{t('approve')}</span>
                </Button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Nothing to publish to. Not a warning — this is the whole next step for
          a new workspace, so it gets a mark and a real button rather than a
          line of grey prose with a link in it. */}
      {/* Once, beside the editor. The rail mounts this component too
          (`hideDestinations`), and repeating the button there put two of the
          page's four "connect" buttons in one screen. */}
      {!hideDestinations && (mode === 'compose' || mode === 'review') && socialAccounts.length === 0 && (
        <AppInlineEmpty
          icon={Share2}
          art={<Anty pose="carrying" height={88} />}
          title={t('noAccountsTitle')}
          description={t('noAccountsConnected')}
          action={
            <Link
              href={`/workspace/${workspaceId}/connections`}
              className={raisedButtonClass('primary', 'sm')}
            >
              {t('goToSocials')}
            </Link>
          }
        />
      )}

      {/* DESTINATIONS — one list. See the note on `postAccounts`. */}
      {!hideDestinations && (mode === 'compose' || mode === 'review') && postAccounts.length > 0 && (
        <div className="flex flex-col gap-4 w-full min-w-0">
          <div className="flex items-center gap-2">
            <span className="font-sans text-[12.5px] font-semibold text-ink-soft">{t('publishPost')}</span>
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Info className="h-3.5 w-3.5 text-ink-faint cursor-help" />
                </TooltipTrigger>
                <TooltipContent side="top" className="max-w-xs bg-paper border border-rule">
                  <p className="text-sm text-ink-soft">
                    {t('tooltips.publishPost')}
                  </p>
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
          </div>
          <div className="flex items-center gap-[12px] flex-wrap">
            {postAccounts.map((account) => {
              const isSelected = editPlatforms.includes(account.id)
              const isValid = platformValidations[account.id] !== false
              // The requirement the reels list used to imply by existing. It
              // belongs on the account, because it is a property of the
              // platform rather than of a destination the user picked.
              const platform = account.platform.toLowerCase()
              const required = getRequiredMediaTypes(platform)
              const requirement = !isMediaRequired(platform)
                ? undefined
                : required.length === 1 && required[0] === 'video'
                  ? t('needsVideo')
                  : t('needsMedia')

              return (
                <AccountChoiceCard
                  key={account.id}
                  account={account}
                  selected={isSelected}
                  disabled={isReadOnly}
                  invalid={isSelected && !isValid}
                  invalidLabel={requirement}
                  note={requirement}
                  onSelect={() => handlePlatformToggle(account.id)}
                />
              )
            })}
          </div>
        </div>
      )}

      {/* Create Board Dialog */}
      {/* Create board.
          Was the stock dialog — white rounded panel, `text-sm` labels, a
          `text-red-500` asterisk and two inputs on `bg-gray-100` — opening out
          of a panel that is paper and ink throughout. Rebuilt on the shape
          `create-workspace-modal.tsx` established: ink edge, the hard lift, a
          mono eyebrow over the title, and the design's own close button in the
          header rather than the one DialogContent floats over it. */}
      <Dialog open={createBoardDialogOpen} onOpenChange={setCreateBoardDialogOpen}>
        <DialogContent
          className={cn(
            'w-[440px] max-w-[calc(100vw-2rem)] sm:max-w-[440px]',
            'p-0 gap-0 bg-paper border-[1.5px] border-ink rounded-[4px]',
            'shadow-[0_6px_0_0_theme(colors.lift)]',
            '[&>button]:hidden'
          )}
        >
          <div className="flex items-start justify-between gap-5 px-5 py-[17px] border-b-[1.5px] border-ink">
            <div className="flex flex-col gap-[5px]">
              <span className="font-sans text-[12.5px] font-semibold text-ink-soft">
                {t('board')}
              </span>
              <DialogTitle className="font-sans text-[19px] font-bold leading-none text-ink">
                {t('createBoard')}
              </DialogTitle>
              <DialogDescription className="sr-only">
                {t('createBoardDescription')}
              </DialogDescription>
            </div>
            <button
              type="button"
              onClick={() => setCreateBoardDialogOpen(false)}
              disabled={isCreatingBoard}
              aria-label={t('cancel')}
              className="w-8 h-8 shrink-0 flex items-center justify-center bg-paper border-[1.5px] border-rule-strong rounded-[4px] text-ink-warm hover:border-ink hover:text-ink transition-colors disabled:opacity-50"
            >
              <X className="w-[15px] h-[15px]" />
            </button>
          </div>

          <div className="flex flex-col gap-5 p-5">
            <p className="font-sans text-[12.5px] leading-[18px] text-ink-muted">
              {t('createBoardDescription')}
            </p>

            <div className="flex flex-col gap-[7px]">
              <div className="flex items-center gap-1.5">
                <label
                  htmlFor="pinterest-board-name"
                  className="font-sans text-[12.5px] font-semibold text-ink-soft"
                >
                  {t('boardName')}
                </label>
                <span className="font-sans text-[11.5px] font-semibold text-flame">
                  {t('required')}
                </span>
              </div>
              <input
                id="pinterest-board-name"
                value={newBoardName}
                onChange={(e) => setNewBoardName(e.target.value)}
                placeholder={t('boardNamePlaceholder')}
                disabled={isCreatingBoard}
                className={cn(platformOptionInputClass, isCreatingBoard && 'opacity-50')}
              />
            </div>

            <div className="flex flex-col gap-[7px]">
              <label
                htmlFor="pinterest-board-description"
                className="font-sans text-[12.5px] font-semibold text-ink-soft"
              >
                {t('boardDescription')}
              </label>
              <input
                id="pinterest-board-description"
                value={newBoardDescription}
                onChange={(e) => setNewBoardDescription(e.target.value)}
                placeholder={t('boardDescriptionPlaceholder')}
                disabled={isCreatingBoard}
                className={cn(platformOptionInputClass, isCreatingBoard && 'opacity-50')}
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2.5 px-5 py-4 border-t border-rule bg-band">
            <button
              type="button"
              onClick={() => setCreateBoardDialogOpen(false)}
              disabled={isCreatingBoard}
              className={cn(raisedButtonClass('neutral', 'sm'), isCreatingBoard && 'opacity-50 cursor-not-allowed')}
            >
              {t('cancel')}
            </button>
            <button
              type="button"
              onClick={handleCreateBoard}
              disabled={isCreatingBoard || !newBoardName.trim()}
              className={cn(
                raisedButtonClass('primary', 'sm'),
                (isCreatingBoard || !newBoardName.trim()) && 'opacity-50 cursor-not-allowed'
              )}
            >
              {isCreatingBoard && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {isCreatingBoard ? t('creating') : t('create')}
            </button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Platform-specific Configuration - Show in both compose and review modes.
          Note this block also carries the timing control and the publish
          actions below the configs, so it must stay mounted whenever they are
          needed — only the heading is conditional. */}
      {!destinationOnly && (mode === 'compose' || mode === 'review') && socialAccounts.length > 0 && (
        <div className="flex flex-col gap-4 w-full min-w-0 min-h-0 flex-1">
          {/* The options scroll; the timing control and the publish buttons
              below them do not.
              
              All of it used to sit in one scrolling box. Select a TikTok
              account and the panel grows a privacy select, a comments toggle,
              three disclosure toggles and two legal notes — so "When to
              publish" and "Post now" were pushed below the fold, and the
              actions you came to the rail for were the ones you had to go
              looking for. */}
          {!optionsHidden && (
          <div className="flex flex-col gap-4 min-h-0 flex-1 overflow-y-auto overflow-x-hidden compose-sidebar-scrollbar -mr-2 pr-2">
          {/* No group heading: each account's section head (PlatformOptionSection)
              names the platform and the account. */}
          
          {/* Instagram/Facebook Post Configuration - Show when Instagram or Facebook accounts are selected in post section */}
          {selectedInstagramFacebookPostAccounts.length > 0 && (
            <>
              <div className="flex flex-col gap-4">
                {selectedInstagramFacebookPostAccounts.map(account => {
                  const config = instagramFacebookPostConfigs[account.id] || {}
                  const publishType = config.publishType || 'timeline'
                  const platform = account.platform.toLowerCase()

                  return (
                    <PlatformOptionSection key={account.id} account={account} needed={optionNeeded(account)}>
                      
                      <PlatformOptionField
                        label={t('publishType')}
                        hint={t('tooltips.instagramFacebookPublishType')}
                      >
                        <Select
                          value={publishType}
                          onValueChange={(value: 'timeline' | 'story') => {
                            if (onInstagramFacebookPostConfigChange) {
                              onInstagramFacebookPostConfigChange(account.id, { publishType: value })
                            }
                          }}
                          disabled={isReadOnly}
                        >
                          <SelectTrigger className={cn(isReadOnly && "opacity-50 cursor-not-allowed")}>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="timeline">{t('timeline')}</SelectItem>
                            <SelectItem value="story">{t('story')}</SelectItem>
                          </SelectContent>
                        </Select>
                      </PlatformOptionField>

                      {/* "Also show it on the grid" lives in this account's
                          block. It used to be a second group with its own
                          header, so every Instagram account printed
                          "Platform options · Instagram" twice. A story has no
                          grid, so the toggle goes with the feed choice. */}
                      {platform === 'facebook' && publishType === 'story' && (
                        <p className="font-sans text-[12px] leading-snug text-ink-soft">
                          {t('facebookStoryNote')}
                        </p>
                      )}

                      {platform === 'instagram' && publishType === 'timeline' && (
                        <PlatformOptionToggle
                          label={t('postToGrid')}
                          hint={t('tooltips.instagramPostToGrid')}
                          checked={instagramReelConfigs[account.id]?.postToGrid || false}
                          disabled={isReadOnly}
                          onCheckedChange={(checked) => {
                            if (onInstagramReelConfigChange) {
                              onInstagramReelConfigChange(account.id, { postToGrid: checked })
                            }
                          }}
                        />
                      )}

                      {platform === 'instagram' && publishType === 'timeline' && hasVideo && (
                        <CoverImageField
                          workspaceId={workspaceId}
                          label={t('instagramCover')}
                          hint={t('tooltips.instagramCover')}
                          value={instagramReelConfigs[account.id]?.coverUrl}
                          disabled={isReadOnly}
                          onChange={(url) => onInstagramReelConfigChange?.(account.id, { coverUrl: url })}
                        />
                      )}

                      {platform === 'instagram' && onUserTagsChange && (
                        <InstagramTagsField
                          workspaceId={workspaceId}
                          accountId={account.id}
                          userTags={userTags}
                          onUserTagsChange={onUserTagsChange}
                          mediaUrls={mediaUrls}
                          publishType={publishType}
                          disabled={isReadOnly}
                        />
                      )}

                      {/* A story has no comments. */}
                      {publishType === 'timeline' && renderFirstCommentField(account)}
                    </PlatformOptionSection>
                  )
                })}
              </div>
            </>
          )}
          
          {/* Pinterest Configuration - Show when Pinterest accounts are selected */}
          {selectedPinterestAccounts.length > 0 && (
            <>
              <div className="flex flex-col gap-4">
                {selectedPinterestAccounts.map(account => {
                const boards = pinterestBoards[account.id] || []
                const isLoading = loadingBoards[account.id]
                const selectedBoardId = pinterestBoardIds[account.id]
                const hasFailed = failedAccountsRef.current.has(account.id)
                const pinTitle = pinterestPinTitles[account.id] || ''
                const pinLink = pinterestLinks[account.id] || ''
                const pinLinkInvalid = pinLink.trim() !== '' && !isPinterestLink(pinLink.trim())

                return (
                  <PlatformOptionSection key={account.id} account={account} needed={optionNeeded(account)}>
                    
                    <PlatformOptionField
                      label={t('board')}
                      hint={t('tooltips.pinterestBoard')}
                      action={
                        <TooltipProvider>
                          <span className="flex items-center gap-0.5">
                            {/* Creating a board used to be an option inside the
                                menu, so it vanished in the one state where it
                                is the answer: a failed fetch left a dropdown
                                holding an error line and nothing else. */}
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => openCreateBoardDialog(account)}
                                  disabled={isReadOnly}
                                  aria-label={t('createBoard')}
                                  className={cn("h-6 w-6 p-0 hover:bg-band", isReadOnly && "opacity-50 cursor-not-allowed")}
                                >
                                  <Plus className="h-3.5 w-3.5" />
                                </Button>
                              </TooltipTrigger>
                              <TooltipContent side="top" className="max-w-xs bg-paper border border-rule">
                                <p className="text-sm text-ink-soft">{t('createBoard')}</p>
                              </TooltipContent>
                            </Tooltip>
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => handleRefreshBoards(account)}
                                  disabled={isLoading || isReadOnly}
                                  aria-label={t('tooltips.refreshBoards')}
                                  className={cn("h-6 w-6 p-0 hover:bg-band", isReadOnly && "opacity-50 cursor-not-allowed")}
                                >
                                  <RefreshCw className={cn("h-3.5 w-3.5", isLoading && "animate-spin")} />
                                </Button>
                              </TooltipTrigger>
                              <TooltipContent side="top" className="max-w-xs bg-paper border border-rule">
                                <p className="text-sm text-ink-soft">
                                  {t('tooltips.refreshBoards')}
                                </p>
                              </TooltipContent>
                            </Tooltip>
                          </span>
                        </TooltipProvider>
                      }
                    >
                      {/* Empty is not a dropdown problem — it is the whole
                          answer. A disabled select next to a note would still
                          make the reader open something to be told there is
                          nothing in it, so the field is replaced by the state
                          and the action that resolves it. */}
                      {!isLoading && !hasFailed && boards.length === 0 ? (
                        <AppInlineEmpty
                          icon={LayoutGrid}
                          title={t('noBoardsTitle')}
                          description={t('noBoardsFound')}
                          action={
                            <button
                              type="button"
                              onClick={() => openCreateBoardDialog(account)}
                              disabled={isReadOnly}
                              className={cn(
                                raisedButtonClass('primary', 'sm'),
                                isReadOnly && 'opacity-50 cursor-not-allowed'
                              )}
                            >
                              <Plus className="w-3.5 h-3.5" />
                              {t('createBoard')}
                            </button>
                          }
                        />
                      ) : (
                        <Select
                          value={selectedBoardId || ''}
                          onValueChange={(value) => {
                            if (onPinterestBoardChange) {
                              onPinterestBoardChange(account.id, value)
                            }
                          }}
                          disabled={isReadOnly || isLoading || hasFailed}
                        >
                          <SelectTrigger
                            className={cn(
                              (isReadOnly || isLoading || hasFailed) && 'opacity-50 cursor-not-allowed'
                            )}
                          >
                            <SelectValue
                              placeholder={
                                isLoading ? t('loadingBoards')
                                  : hasFailed ? t('boardsUnavailable')
                                  : t('selectBoard')
                              }
                            />
                          </SelectTrigger>
                          <SelectContent>
                            {boards.map(board => (
                              <SelectItem key={board.id} value={board.id}>
                                {board.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}
                      {/* The failure is a sentence with an instruction in it,
                          which is note copy. It was previously a red line
                          inside the menu, where it could only be read by
                          opening a dropdown that had nothing to choose. Same
                          device the TikTok panel below already uses. */}
                      {hasFailed && (
                        <PlatformOptionNote tone="warning">
                          {t('boardsFetchError')}
                        </PlatformOptionNote>
                      )}
                    </PlatformOptionField>

                    <PlatformOptionField
                      label={t('titleOptional')}
                      hint={t('tooltips.pinterestPinTitle')}
                      action={
                        <span className="font-mono text-[10px] text-ink-muted tabular-nums">
                          {pinTitle.length}/100
                        </span>
                      }
                    >
                      <Input
                        value={pinTitle}
                        onChange={(e) => {
                          if (onPinterestPinTitleChange) {
                            onPinterestPinTitleChange(account.id, e.target.value)
                          }
                        }}
                        placeholder={t('pinTitlePlaceholder')}
                        maxLength={100}
                        disabled={isReadOnly}
                        className={cn(platformOptionInputClass, isReadOnly && "opacity-50 cursor-not-allowed")}
                      />
                    </PlatformOptionField>

                    <PlatformOptionField
                      label={t('linkOptional')}
                      hint={t('tooltips.pinterestLink')}
                    >
                      <Input
                        type="url"
                        inputMode="url"
                        value={pinLink}
                        onChange={(e) => onPinterestLinkChange?.(account.id, e.target.value)}
                        placeholder={t('pinLinkPlaceholder')}
                        maxLength={PINTEREST_LINK_MAX}
                        disabled={isReadOnly}
                        aria-invalid={pinLinkInvalid}
                        className={cn(platformOptionInputClass, isReadOnly && "opacity-50 cursor-not-allowed")}
                      />
                      {pinLinkInvalid && (
                        <PlatformOptionNote tone="warning">{t('pinLinkInvalid')}</PlatformOptionNote>
                      )}
                    </PlatformOptionField>
                  </PlatformOptionSection>
                )
              })}
              </div>
            </>
          )}

          {/* TikTok Configuration - Show when TikTok accounts are selected */}
          {selectedTiktokAccounts.length > 0 && (
            <>
              <div className="flex flex-col gap-[18px]">
                {selectedTiktokAccounts.map(account => {
                const tiktokConfig = tiktokConfigs[account.id] || {}
                const creatorInfo = tiktokCreatorInfo[account.id]
                const privacyOptions = creatorInfo?.privacyLevelOptions || []
                // No default. TikTok requires the creator to choose from the
                // options it returns, and there is no value that is safe to
                // assume — an unaudited app is only allowed SELF_ONLY.
                const privacyLevel = tiktokConfig.privacyLevel
                // Opt-in: TikTok's guidelines forbid any interaction being
                // checked by default.
                const interactions = [
                  { key: 'allowComments', label: t('allowComments'), disabledByCreator: creatorInfo?.commentDisabled, hint: t('tooltips.tiktokAllowComments'), offHint: t('tooltips.tiktokCommentsOffByCreator') },
                  { key: 'allowDuet', label: t('allowDuet'), disabledByCreator: creatorInfo?.duetDisabled, hint: t('tooltips.tiktokAllowDuet'), offHint: t('tooltips.tiktokDuetOffByCreator') },
                  { key: 'allowStitch', label: t('allowStitch'), disabledByCreator: creatorInfo?.stitchDisabled, hint: t('tooltips.tiktokAllowStitch'), offHint: t('tooltips.tiktokStitchOffByCreator') },
                ] as const
                const brandedNotPrivate =
                  tiktokConfig.brandedContent === true && privacyLevel === 'SELF_ONLY'

                const privacyHint =
                  privacyLevel === 'PUBLIC_TO_EVERYONE' ? t('tooltips.tiktokPrivacyPublic')
                    : privacyLevel === 'MUTUAL_FOLLOW_FRIENDS' ? t('tooltips.tiktokPrivacyFriends')
                    : privacyLevel === 'FOLLOWER_OF_CREATOR' ? t('tooltips.tiktokPrivacyFollowers')
                    : privacyLevel === 'SELF_ONLY' ? t('tooltips.tiktokPrivacyPrivate')
                    : null

                return (
                  <PlatformOptionSection key={account.id} account={account} needed={optionNeeded(account)}>

                    {/* TikTok's sharing guidelines: show the creator's current
                        nickname, from creator info rather than the name saved
                        at connect time, so they see which account posts. */}
                    {creatorInfo?.nickname && (
                      <div className="flex items-center gap-2.5">
                        {creatorInfo.avatarUrl && (
                          // A signed, short-lived TikTok CDN URL: not a host
                          // next/image is configured for, and not worth caching.
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={creatorInfo.avatarUrl}
                            alt=""
                            className="h-7 w-7 shrink-0 rounded-full border border-rule object-cover"
                          />
                        )}
                        <span className="font-sans text-[13px] text-ink">
                          {t('tiktokPostingAs', { nickname: creatorInfo.nickname })}
                        </span>
                      </div>
                    )}

                    {/* One tap, never preselected (2026-10-30): the account's last
                        answers that still apply fill every choice on a press. */}
                    {creatorInfo?.lastSettings && !isReadOnly && onTiktokConfigChange && (
                      <button
                        type="button"
                        className="self-start font-sans text-[13px] font-medium text-ink underline underline-offset-2"
                        onClick={() => {
                          onTiktokConfigChange(account.id, creatorInfo.lastSettings!)
                          trackEvent(EVENTS.TIKTOK_SETTINGS_CONFIRMED, { via: 'composer_reuse', caller: 'web' })
                        }}
                      >
                        {t('tiktokUseLastSettings')}
                      </button>
                    )}

                    <PlatformOptionField label={t('whoCanSeeThis')} hint={privacyHint}>
                      <Select
                        value={privacyLevel || ''}
                        onValueChange={(value) => {
                          if (onTiktokConfigChange) {
                            onTiktokConfigChange(account.id, { privacyLevel: value })
                          }
                        }}
                        disabled={isReadOnly || privacyOptions.length === 0}
                      >
                        <SelectTrigger
                          className={cn(
                            (isReadOnly || privacyOptions.length === 0) && 'opacity-50 cursor-not-allowed'
                          )}
                        >
                          <SelectValue placeholder={
                            tiktokInfoLoading[account.id] ? t('loadingTiktokOptions')
                              : tiktokInfoFailed[account.id] ? t('tiktokOptionsError')
                              : t('choosePrivacy')
                          } />
                        </SelectTrigger>
                        <SelectContent>
                          {privacyOptions.map((option: string) => (
                            <SelectItem key={option} value={option}>
                              {option === 'PUBLIC_TO_EVERYONE' ? t('privacyPublic')
                                : option === 'MUTUAL_FOLLOW_FRIENDS' ? t('privacyFriends')
                                : option === 'FOLLOWER_OF_CREATOR' ? t('privacyFollowers')
                                : option === 'SELF_ONLY' ? t('privacyPrivate')
                                : option}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </PlatformOptionField>

                    {tiktokInfoFailed[account.id] && (
                      <PlatformOptionNote tone="warning">
                        {t('tiktokOptionsError')}{' '}
                        <button
                          type="button"
                          className="underline underline-offset-2 font-medium disabled:opacity-50"
                          onClick={() => retryTiktokCreatorInfo(account.id)}
                          disabled={tiktokInfoLoading[account.id]}
                        >
                          {t('tiktokOptionsRetry')}
                        </button>
                      </PlatformOptionNote>
                    )}

                    {/* TikTok's guidelines: a setting the creator turned off in
                        their account cannot be turned back on from here, so the
                        switch is disabled rather than silently ignored. */}
                    {interactions.map(item => (
                      <PlatformOptionToggle
                        key={item.key}
                        label={item.label}
                        hint={item.disabledByCreator ? item.offHint : item.hint}
                        checked={tiktokConfig[item.key] === true && !item.disabledByCreator}
                        disabled={isReadOnly || item.disabledByCreator}
                        onCheckedChange={(checked) => {
                          if (onTiktokConfigChange) {
                            onTiktokConfigChange(account.id, { [item.key]: checked })
                          }
                        }}
                      />
                    ))}

                    <div className="h-px w-full bg-rule" />

                    {/* Commercial content disclosure. TikTok requires these to
                        be declared, and the consequence of getting one wrong is
                        theirs to enforce — so each says what it means on screen
                        rather than behind a hover. */}
                    <PlatformOptionLabel description={t('tiktokDisclosureSub')}>
                      {t('tiktokDisclosure')}
                    </PlatformOptionLabel>

                    <div className="flex flex-col gap-3.5">
                      <PlatformOptionToggle
                        label={t('tiktokBrandedContent')}
                        hint={t('tooltips.tiktokBrandedContent')}
                        checked={tiktokConfig.brandedContent === true}
                        disabled={isReadOnly}
                        onCheckedChange={(checked) => {
                          if (onTiktokConfigChange) {
                            onTiktokConfigChange(account.id, { brandedContent: checked })
                          }
                        }}
                      />
                      <PlatformOptionToggle
                        label={t('tiktokBrandOrganic')}
                        hint={t('tooltips.tiktokBrandOrganic')}
                        checked={tiktokConfig.brandOrganic === true}
                        disabled={isReadOnly}
                        onCheckedChange={(checked) => {
                          if (onTiktokConfigChange) {
                            onTiktokConfigChange(account.id, { brandOrganic: checked })
                          }
                        }}
                      />
                      <PlatformOptionToggle
                        label={t('tiktokAiGenerated')}
                        hint={t('tooltips.tiktokAiGenerated')}
                        checked={tiktokConfig.aiGenerated === true}
                        disabled={isReadOnly}
                        onCheckedChange={(checked) => {
                          if (onTiktokConfigChange) {
                            onTiktokConfigChange(account.id, { aiGenerated: checked })
                          }
                        }}
                      />
                    </div>

                    {/* Branded content cannot be private — TikTok's Branded
                        Content Policy. Stated where the conflict is, not as a
                        publish-time failure. */}
                    {brandedNotPrivate && (
                      <PlatformOptionNote tone="warning">
                        {t('tiktokBrandedNotPrivate')}
                      </PlatformOptionNote>
                    )}

                    {/* Consent copy TikTok's guidelines require to be shown
                        before posting. Branded content (a paid partnership)
                        adds the Branded Content Policy; promoting your own
                        brand keeps the Music Usage wording alone, as TikTok's
                        guidelines word it (`TIKTOK_DECLARATION`). */}
                    <PlatformOptionNote>
                      {tiktokConfig.brandedContent === true ? t('tiktokConsentBranded') : t('tiktokConsent')}
                    </PlatformOptionNote>
                  </PlatformOptionSection>
                )
              })}
              </div>
            </>
          )}


          {/* Slack: the channel each post goes to. */}
          {selectedSlackAccounts.length > 0 && workspaceId && (
            <>
              <div className="flex flex-col gap-4">
                {selectedSlackAccounts.map(account => (
                  <PlatformOptionSection key={account.id} account={account} needed={optionNeeded(account)}>
                    <SlackChannelField
                      account={account}
                      workspaceId={workspaceId}
                      value={slackChannels[account.id]}
                      onChange={(accountId, channel) => onSlackChannelChange?.(accountId, channel)}
                      disabled={isReadOnly}
                    />
                  </PlatformOptionSection>
                ))}
              </div>
            </>
          )}

          {/* Google Business Profile: the post's button and the page it opens. */}
          {selectedGoogleBusinessAccounts.length > 0 && (
            <>
              <div className="flex flex-col gap-4">
                {selectedGoogleBusinessAccounts.map(account => {
                  const cta = googleBusinessCtas[account.id] || {}
                  const action = cta.callToAction || ''
                  const url = cta.callToActionUrl || ''
                  const urlInvalid = url.trim() !== '' && !isCtaUrl(url.trim())
                  const urlMissing = action !== '' && action !== 'call' && url.trim() === ''
                  return (
                    <PlatformOptionSection key={account.id} account={account} needed={optionNeeded(account)}>
                      <PlatformOptionField label={t('gbpButton')} hint={t('tooltips.gbpButton')}>
                        <Select
                          value={action || 'none'}
                          onValueChange={(value) =>
                            onGoogleBusinessCtaChange?.(account.id, { callToAction: value === 'none' ? undefined : value })
                          }
                          disabled={isReadOnly}
                        >
                          <SelectTrigger className={cn(isReadOnly && 'opacity-50 cursor-not-allowed')}>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="none">{t('gbpButtonNone')}</SelectItem>
                            {GOOGLE_BUSINESS_CTA_ACTIONS.map((value: GoogleBusinessCtaAction) => (
                              <SelectItem key={value} value={value}>{t(`gbpButtonActions.${value}`)}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </PlatformOptionField>
                      {action !== '' && action !== 'call' && (
                        <PlatformOptionField label={t('gbpButtonLink')}>
                          <Input
                            type="url"
                            inputMode="url"
                            value={url}
                            onChange={(e) => onGoogleBusinessCtaChange?.(account.id, { callToActionUrl: e.target.value })}
                            placeholder={t('pinLinkPlaceholder')}
                            maxLength={GOOGLE_BUSINESS_CTA_URL_MAX}
                            disabled={isReadOnly}
                            aria-invalid={urlInvalid || urlMissing}
                            className={cn(platformOptionInputClass, isReadOnly && 'opacity-50 cursor-not-allowed')}
                          />
                          {urlInvalid && <PlatformOptionNote tone="warning">{t('pinLinkInvalid')}</PlatformOptionNote>}
                          {urlMissing && <PlatformOptionNote tone="warning">{t('gbpButtonLinkRequired')}</PlatformOptionNote>}
                        </PlatformOptionField>
                      )}
                      {action === 'call' && <PlatformOptionNote>{t('gbpButtonCallNote')}</PlatformOptionNote>}
                    </PlatformOptionSection>
                  )
                })}
              </div>
            </>
          )}

          {/* X: the thread, the replies after the post. */}
          {selectedThreadAccounts.length > 0 && (
            <>
              <div className="flex flex-col gap-4">
                {selectedThreadAccounts.map(account => (
                  <PlatformOptionSection key={account.id} account={account} needed={optionNeeded(account)}>
                    <ThreadPartsEditor
                      platform="x"
                      parts={threadParts[account.id] ?? []}
                      onChange={(parts) => onThreadPartsChange?.(account.id, parts)}
                      disabled={isReadOnly}
                    />
                  </PlatformOptionSection>
                ))}
              </div>
            </>
          )}

          {/* LinkedIn, Threads, Bluesky, Mastodon: only the first comment. */}
          {selectedFirstCommentOnlyAccounts.length > 0 && (
            <>
              <div className="flex flex-col gap-4">
                {selectedFirstCommentOnlyAccounts.map(account => (
                  <PlatformOptionSection key={account.id} account={account} needed={optionNeeded(account)}>
                    {renderFirstCommentField(account)}
                  </PlatformOptionSection>
                ))}
              </div>
            </>
          )}

          {/* YouTube Configuration - Show when YouTube accounts are selected in reels section */}
          {selectedYoutubeAccounts.length > 0 && (
            <>
              <div className="flex flex-col gap-4">
                {selectedYoutubeAccounts.map(account => {
                const youtubeConfig = youtubeConfigs[account.id] || {}
                const privacyStatus = youtubeConfig.privacyStatus || 'public'
                const youtubeTitle = youtubeConfig.title || ''
                const categoryId = youtubeConfig.categoryId || '22'

                return (
                  <PlatformOptionSection key={account.id} account={account} needed={optionNeeded(account)}>
                    
                    <PlatformOptionField
                      label={t('whoCanSeeThis')}
                      hint={
                        privacyStatus === 'public' ? t('tooltips.youtubePrivacyPublic') :
                        privacyStatus === 'private' ? t('tooltips.youtubePrivacyPrivate') :
                        t('tooltips.youtubePrivacyUnlisted')
                      }
                    >
                      <Select
                        value={privacyStatus}
                        onValueChange={(value) => {
                          if (onYoutubeConfigChange) {
                            onYoutubeConfigChange(account.id, { privacyStatus: value })
                          }
                        }}
                        disabled={isReadOnly}
                      >
                        <SelectTrigger className={cn(isReadOnly && "opacity-50 cursor-not-allowed")}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="public">{t('privacyPublic')}</SelectItem>
                          <SelectItem value="private">{t('privacyPrivate')}</SelectItem>
                          <SelectItem value="unlisted">{t('privacyUnlisted')}</SelectItem>
                        </SelectContent>
                      </Select>
                    </PlatformOptionField>

                    {/* A real title field.
                        YouTube always had one; we never offered it, so the
                        first 100 characters of the post body became the video
                        title. Fine for a Short, wrong for anything someone put
                        work into. Left empty it still falls back to the body,
                        which is what every existing post relies on. */}
                    <PlatformOptionField
                      label={t('titleOptional')}
                      hint={t('tooltips.youtubeTitle')}
                      action={
                        <span className="font-mono text-[10px] text-ink-muted tabular-nums">
                          {youtubeTitle.length}/100
                        </span>
                      }
                    >
                      <Input
                        value={youtubeTitle}
                        onChange={(e) => {
                          if (onYoutubeConfigChange) {
                            onYoutubeConfigChange(account.id, { title: e.target.value })
                          }
                        }}
                        placeholder={t('youtubeTitlePlaceholder')}
                        maxLength={100}
                        disabled={isReadOnly}
                        className={cn(platformOptionInputClass, isReadOnly && "opacity-50 cursor-not-allowed")}
                      />
                    </PlatformOptionField>

                    <PlatformOptionField
                      label={t('youtubeCategory')}
                      hint={t('tooltips.youtubeCategory')}
                    >
                      <Select
                        value={categoryId}
                        onValueChange={(value) => {
                          if (onYoutubeConfigChange) {
                            onYoutubeConfigChange(account.id, { categoryId: value })
                          }
                        }}
                        disabled={isReadOnly}
                      >
                        <SelectTrigger className={cn(isReadOnly && "opacity-50 cursor-not-allowed")}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {YOUTUBE_CATEGORIES.map(category => (
                            <SelectItem key={category.id} value={category.id}>
                              {t(`youtubeCategories.${category.key}`)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </PlatformOptionField>

                    {/* The spoken language (snippet.defaultAudioLanguage); empty,
                        YouTube guesses. Checked as a language code on save. */}
                    <PlatformOptionField
                      label={t('youtubeAudioLanguage')}
                      hint={t('tooltips.youtubeAudioLanguage')}
                    >
                      <Input
                        value={youtubeConfig.defaultAudioLanguage ?? ''}
                        onChange={(e) => onYoutubeConfigChange?.(account.id, { defaultAudioLanguage: e.target.value })}
                        placeholder={t('youtubeAudioLanguagePlaceholder')}
                        maxLength={35}
                        disabled={isReadOnly}
                        className={cn(platformOptionInputClass, isReadOnly && "opacity-50 cursor-not-allowed")}
                      />
                    </PlatformOptionField>

                    {/* Search tags apart from the visible hashtags; empty, the
                        hashtags are the tags. Counted as the server counts them. */}
                    <YouTubeTagsField
                      tags={youtubeConfig.tags}
                      disabled={isReadOnly}
                      onTagsChange={(tags) => onYoutubeConfigChange?.(account.id, { tags })}
                    />

                    {/* YouTube requires this on every upload. We were never
                        sending it, so it silently took the channel default. */}
                    <PlatformOptionToggle
                      label={t('youtubeMadeForKids')}
                      hint={t('tooltips.youtubeMadeForKids')}
                      checked={youtubeConfig.madeForKids === true}
                      disabled={isReadOnly}
                      onCheckedChange={(checked) => {
                        if (onYoutubeConfigChange) {
                          onYoutubeConfigChange(account.id, { madeForKids: checked })
                        }
                      }}
                    />

                    <PlatformOptionToggle
                      label={t('youtubeSyntheticMedia')}
                      hint={t('tooltips.youtubeSyntheticMedia')}
                      checked={youtubeConfig.containsSyntheticMedia === true}
                      disabled={isReadOnly}
                      onCheckedChange={(checked) => {
                        if (onYoutubeConfigChange) {
                          onYoutubeConfigChange(account.id, { containsSyntheticMedia: checked })
                        }
                      }}
                    />

                    <CoverImageField
                      workspaceId={workspaceId}
                      label={t('youtubeThumbnail')}
                      hint={t('tooltips.youtubeThumbnail')}
                      value={youtubeConfig.thumbnailUrl}
                      disabled={isReadOnly}
                      onChange={(url) => onYoutubeConfigChange?.(account.id, { thumbnailUrl: url })}
                    />

                    {renderFirstCommentField(account)}
                  </PlatformOptionSection>
                )
              })}
              </div>
            </>
          )}
          
          </div>
          )}

          {/* When to publish (bWrAL): the label, a small Now | Schedule
              switch opposite it, then the day and time, how far away that is,
              and the suggested times. The send itself is the orange button in
              the page's top bar. */}
          {onPublishModeChange && (
            <div className="flex items-center justify-between gap-3 w-full">
              <span className="font-sans text-[13px] text-ink">
                {t('whenToPublish')}
              </span>
              <div
                role="radiogroup"
                aria-label={t('whenToPublish')}
                className={cn(
                  'inline-flex items-stretch p-0.5 rounded-[6px] border border-rule bg-white',
                  isReadOnly && 'opacity-50 cursor-not-allowed'
                )}
              >
                {([
                  { mode: 'now' as const, label: t('now') },
                  { mode: 'schedule' as const, label: t('schedule') },
                ]).map(({ mode: m, label }) => {
                  const active = publishMode === m
                  return (
                    <button
                      key={m}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => onPublishModeChange(m)}
                      disabled={isReadOnly}
                      className={cn(
                        'px-3 h-7 rounded-[4px] font-sans text-[12.5px] transition-colors',
                        active ? 'bg-ink text-white font-medium' : 'text-ink-soft hover:text-ink'
                      )}
                    >
                      {label}
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          {/* Date and Time Picker */}
          {publishMode === 'schedule' && scheduledDate !== undefined && scheduledTime !== undefined && (
            <div className={cn("flex flex-col gap-3 w-full min-w-0", isReadOnly && "opacity-50 cursor-not-allowed [&_*]:pointer-events-none")}>
              <div className="w-full min-w-0">
                <DateTimePicker
                  date={scheduledDate}
                  time={scheduledTime}
                  onDateChange={(date) => onScheduledDateChange?.(date)}
                  onTimeChange={(time) => onScheduledTimeChange?.(time)}
                  onDateTimeUpdate={onDateTimeUpdate}
                  mode="compose"
                  openSignal={isReadOnly ? undefined : datePickerOpenSignal}
                  onOpened={onDatePickerOpened}
                />
              </div>
              <ScheduleDistance date={scheduledDate} time={scheduledTime} />
              {mode === 'compose' && !isReadOnly && suggestedTimes && suggestedTimes.length > 0 && (
                <SuggestedTimeChips
                  suggestions={suggestedTimes}
                  selectedTime={scheduledTime}
                  onPick={(time) => {
                    // A time alone cannot be scheduled. With no day chosen
                    // yet, take tomorrow, as the phone sheet does on open.
                    const date = scheduledDate || tomorrowISODate()
                    if (!scheduledDate) onScheduledDateChange?.(date)
                    onScheduledTimeChange?.(time)
                    onDateTimeUpdate?.(date, time)
                  }}
                  action={!isReadOnly && editPlatforms.length === 1 ? (
                    <button
                      type="button"
                      className="inline-flex items-center gap-1.5 font-sans text-[12.5px] text-ink-soft hover:text-ink disabled:opacity-60"
                      onClick={() => fillNextSlot(editPlatforms[0])}
                      disabled={nextSlotLoading}
                    >
                      {nextSlotLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <SkipForward className="h-3.5 w-3.5" />}
                      {t('nextSlot.button')}
                    </button>
                  ) : undefined}
                />
              )}
            </div>
          )}
        </div>
      )}

      {/* Date/Time Picker for Review Mode - hide when compose-style date picker is shown */}
      {!destinationOnly && mode === 'review' && !onPublishModeChange && editDate !== undefined && editTime !== undefined && (
        <div className={cn("flex flex-col gap-4 w-full min-w-0", isReadOnly && "opacity-50 cursor-not-allowed [&_*]:pointer-events-none")}>
          <span className="font-sans text-[12.5px] font-semibold text-ink-soft">{t('chooseDateTime')}</span>
          <div className="w-full min-w-0">
            <DateTimePicker
              date={editDate}
              time={editTime}
              onDateChange={(date) => onEditDateChange?.(date)}
              onTimeChange={(time) => onEditTimeChange?.(time)}
              onDateTimeUpdate={onDateTimeUpdate}
              mode="review"
            />
          </div>
        </div>
      )}
    </div>
  )
}

