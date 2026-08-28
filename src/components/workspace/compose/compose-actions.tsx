'use client'

import React from 'react'
import { ApiResponseError, reportClientFailure } from '@/lib/client-failure';
import { reportHandledError } from '@/lib/error-reporting';
import Image from 'next/image'
import { Calendar, CalendarClock, Zap, Send, FileText as FileTextIcon, Loader2, CheckCircle2, XCircle, RefreshCw, Info, Check, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { DateTimePicker } from './date-time-picker'
import { ConnectedSocialAccount } from '@/components/socials/connected-social-account'
import { SocialAccount } from '@/types/database'
import { useTranslations } from 'next-intl'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { useAuth } from '@/components/auth/auth-context'
import { useParams } from 'next/navigation'
import Link from 'next/link'
import { getPlatformLogo } from '@/lib/platform-utils'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import type { TikTokPostConfig, TikTokCreatorInfo } from '@/lib/platforms/tiktok/creator-info'
import { raisedClass } from '@/components/ui/raised-button'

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
  publishMode?: 'now' | 'schedule'
  scheduledDate?: string
  scheduledTime?: string
  editDate?: string
  editTime?: string
  isSavingDraft?: boolean
  isPosting?: boolean
  previewTheme: 'light' | 'dark'
  onSaveDraft?: () => void
  onPostNow?: () => void
  onSchedule?: () => void
  onPublishModeChange?: (mode: 'now' | 'schedule') => void
  onPreviewThemeChange: (theme: 'light' | 'dark') => void
  onScheduledDateChange?: (date: string) => void
  onScheduledTimeChange?: (time: string) => void
  onEditDateChange?: (date: string) => void
  onEditTimeChange?: (time: string) => void
  onDateTimeUpdate?: (date: string, time: string) => void
  composeMode?: 'reels-shorts' | 'posts'
  onComposeModeChange?: (mode: 'reels-shorts' | 'posts') => void
  // Platform selection props
  socialAccounts?: SocialAccount[]
  editPlatforms?: string[]
  onPlatformAdd?: (platformId: string) => void
  onPlatformRemove?: (platformOrId: string) => void
  canSelectPlatform?: (platform: string) => { canSelect: boolean; reason?: string }
  isContentValid?: boolean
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
  onPinterestPinTitleChange?: (accountId: string, pinTitle: string) => void
  // TikTok configuration props
  tiktokConfigs?: Record<string, TikTokPostConfig> // accountId -> config
  onTiktokConfigChange?: (accountId: string, config: TikTokPostConfig) => void
  // Instagram Reel configuration props
  instagramReelConfigs?: Record<string, { postToGrid?: boolean }> // accountId -> config
  onInstagramReelConfigChange?: (accountId: string, config: { postToGrid?: boolean }) => void
  // Instagram/Facebook Post configuration props
  instagramFacebookPostConfigs?: Record<string, { publishType?: 'timeline' | 'story' }> // accountId -> config
  onInstagramFacebookPostConfigChange?: (accountId: string, config: { publishType?: 'timeline' | 'story' }) => void
  // YouTube configuration props
  youtubeConfigs?: Record<string, { privacyStatus?: string }> // accountId -> config
  onYoutubeConfigChange?: (accountId: string, config: { privacyStatus?: string }) => void
  // X Community configuration props
  xCommunityConfigs?: Record<string, { communityId?: string; communityName?: string; shareWithFollowers?: boolean }> // accountId -> config
  onXCommunityConfigChange?: (accountId: string, config: { communityId?: string; communityName?: string; shareWithFollowers?: boolean }) => void
  // Callback to report which platforms are in reels section (for validation)
  onReelsPlatformsChange?: (platforms: string[]) => void
  isReadOnly?: boolean
}

export function ComposeActions({
  mode,
  destinationOnly = false,
  hideDestinations = false,
  publishMode = 'now',
  scheduledDate,
  scheduledTime,
  editDate,
  editTime,
  isSavingDraft = false,
  isPosting = false,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  previewTheme: _previewTheme,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  onSaveDraft: _onSaveDraft,
  onPostNow,
  onSchedule,
  onPublishModeChange,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  onPreviewThemeChange: _onPreviewThemeChange,
  onScheduledDateChange,
  onScheduledTimeChange,
  onEditDateChange,
  onEditTimeChange,
  onDateTimeUpdate,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  composeMode: _composeMode,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  onComposeModeChange: _onComposeModeChange,
  socialAccounts = [],
  editPlatforms = [],
  onPlatformAdd,
  onPlatformRemove,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  canSelectPlatform: _canSelectPlatform,
  isContentValid = true,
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
  onPinterestPinTitleChange,
  // TikTok configuration props
  tiktokConfigs = {},
  onTiktokConfigChange,
  // Instagram Reel configuration props
  instagramReelConfigs = {},
  onInstagramReelConfigChange,
  // Instagram/Facebook Post configuration props
  instagramFacebookPostConfigs = {},
  onInstagramFacebookPostConfigChange,
  // YouTube configuration props
  youtubeConfigs = {},
  onYoutubeConfigChange,
  // X Community configuration props
  xCommunityConfigs = {},
  onXCommunityConfigChange,
  // Reels platforms callback
  onReelsPlatformsChange,
  isReadOnly: isReadOnlyProp = false,
}: ComposeActionsProps) {
  const t = useTranslations('compose.actions')
  const { user } = useAuth()
  const params = useParams()
  const workspaceId = params.workspaceId as string

  // Derive read-only state from review decision or external prop (e.g. scheduled posts)
  const isReadOnly = reviewDecision != null || isReadOnlyProp
  
  // Track the last section that had a selection (to determine which section Facebook/Instagram belong to)
  const [lastSelectedSection, setLastSelectedSection] = React.useState<'post' | 'reels' | null>(null)
  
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
  
  // Filter accounts for posts (exclude TikTok and YouTube)
  const postAccounts = React.useMemo(() => {
    return socialAccounts.filter(account => 
      !['tiktok', 'youtube'].includes(account.platform.toLowerCase())
    )
  }, [socialAccounts])

  // Filter accounts for reels/shorts (Facebook, Instagram, TikTok, YouTube)
  const reelsShortsAccounts = React.useMemo(() => {
    return socialAccounts.filter(account => 
      ['facebook', 'instagram', 'tiktok', 'youtube'].includes(account.platform.toLowerCase())
    )
  }, [socialAccounts])

  // Track which section accounts were selected in
  // Use the last selected section to determine where Facebook/Instagram belong
  const selectedPostPlatforms = React.useMemo(() => {
    // Get all selected accounts that are NOT TikTok/YouTube (those are reels-only)
    const allSelected = editPlatforms.filter(platformId => {
      const account = socialAccounts.find(acc => acc.id === platformId)
      if (!account) return false
      const platform = account.platform.toLowerCase()
      // Exclude TikTok and YouTube (reels-only)
      return !['tiktok', 'youtube'].includes(platform)
    })
    
    // Check if any reels-only accounts (TikTok/YouTube) are selected
    const hasReelsOnlySelections = editPlatforms.some(platformId => {
      const account = socialAccounts.find(acc => acc.id === platformId)
      return account && ['tiktok', 'youtube'].includes(account.platform.toLowerCase())
    })
    
    const lastSection = lastSelectedSection
    
    // If reels-only accounts are selected, Facebook/Instagram must be in reels section
    // So exclude them from post selections
    if (hasReelsOnlySelections) {
      return allSelected.filter(platformId => {
        const account = socialAccounts.find(acc => acc.id === platformId)
        return account && !['facebook', 'instagram'].includes(account.platform.toLowerCase())
      })
    }
    
    // Use last selected section to determine Facebook/Instagram placement
    // If last selection was in REELS, exclude Facebook/Instagram from POST
    if (lastSection === 'reels') {
      return allSelected.filter(platformId => {
        const account = socialAccounts.find(acc => acc.id === platformId)
        return account && !['facebook', 'instagram'].includes(account.platform.toLowerCase())
      })
    }
    
    // Otherwise (POST or null), include all non-reels-only accounts (including Facebook/Instagram)
    return allSelected
  }, [editPlatforms, socialAccounts, lastSelectedSection])

  const selectedReelsShortsPlatforms = React.useMemo(() => {
    // Get all selected accounts that can be in reels
    const allReelsPossible = editPlatforms.filter(platformId => {
      const account = socialAccounts.find(acc => acc.id === platformId)
      if (!account) return false
      const platform = account.platform.toLowerCase()
      return ['facebook', 'instagram', 'tiktok', 'youtube'].includes(platform)
    })
    
    // Check if any post-only accounts are selected
    const hasPostOnlySelections = editPlatforms.some(platformId => {
      const account = socialAccounts.find(acc => acc.id === platformId)
      if (!account) return false
      const platform = account.platform.toLowerCase()
      return !['facebook', 'instagram', 'tiktok', 'youtube'].includes(platform)
    })
    
    // If post-only accounts are selected, Facebook/Instagram must be in post section
    // So exclude them from reels selections
    if (hasPostOnlySelections) {
      return allReelsPossible.filter(platformId => {
        const account = socialAccounts.find(acc => acc.id === platformId)
        return account && ['tiktok', 'youtube'].includes(account.platform.toLowerCase())
      })
    }
    
    // Use last selected section to determine Facebook/Instagram placement
    // If last selection was in REELS, include Facebook/Instagram in REELS
    if (lastSelectedSection === 'reels') {
      return allReelsPossible
    }
    
    // If last selection was in POST or null, and only Facebook/Instagram are selected,
    // they default to POST section, so exclude from reels
    const hasOnlyFacebookInstagram = allReelsPossible.length > 0 && 
      allReelsPossible.every(platformId => {
        const account = socialAccounts.find(acc => acc.id === platformId)
        return account && ['facebook', 'instagram'].includes(account.platform.toLowerCase())
      }) && !hasPostOnlySelections
    
    // If only Facebook/Instagram and last section was POST or null, exclude from reels
    if (hasOnlyFacebookInstagram && (lastSelectedSection === 'post' || lastSelectedSection === null)) {
      return []
    }
    
    // Otherwise, include all reels-possible accounts
    return allReelsPossible
  }, [editPlatforms, socialAccounts, lastSelectedSection])

  // Report reels platforms to parent for validation
  React.useEffect(() => {
    onReelsPlatformsChange?.(selectedReelsShortsPlatforms)
  }, [selectedReelsShortsPlatforms, onReelsPlatformsChange])

  const handlePlatformToggle = (accountId: string, isPostMode: boolean) => {
    // Single-account-per-post lockdown: the picker behaves like a radio
    // group. Clicking the currently-selected account de-selects (no target);
    // clicking anything else clears all prior selections and picks the new
    // one. For Facebook/Instagram, re-clicking the same account in the
    // opposite section (Post ↔ Reels) flips which section owns it without
    // changing the selection itself.
    const isSelected = editPlatforms.includes(accountId)
    const currentlyInPostSection = isSelected && selectedPostPlatforms.includes(accountId)
    const currentlyInReelsSection = isSelected && selectedReelsShortsPlatforms.includes(accountId)

    // De-select: clicked the same account in its own section.
    if (isSelected && ((isPostMode && currentlyInPostSection) || (!isPostMode && currentlyInReelsSection))) {
      onPlatformRemove?.(accountId)
      return
    }

    // Clear everything except (possibly) the clicked account. Single-target draft.
    editPlatforms.forEach(id => {
      if (id !== accountId) {
        onPlatformRemove?.(id)
      }
    })

    setLastSelectedSection(isPostMode ? 'post' : 'reels')

    // If the clicked account wasn't already selected, add it. (When it WAS
    // selected — only possible for FB/IG when the user clicked the opposite
    // section — leave it in editPlatforms; lastSelectedSection above moves
    // it visually between Posts and Reels.)
    if (!isSelected) {
      onPlatformAdd?.(accountId)
    }
  }
  

  // Get selected Pinterest accounts
  const selectedPinterestAccounts = React.useMemo(() => {
    return socialAccounts.filter(account => {
      const isSelected = editPlatforms.includes(account.id)
      return account.platform.toLowerCase() === 'pinterest' && isSelected
    })
  }, [socialAccounts, editPlatforms])

  // Get selected TikTok accounts
  const selectedTiktokAccounts = React.useMemo(() => {
    return socialAccounts.filter(account => {
      const isSelected = editPlatforms.includes(account.id)
      return account.platform.toLowerCase() === 'tiktok' && isSelected
    })
  }, [socialAccounts, editPlatforms])

  // TikTok's per-creator posting options.
  //
  // Deliberately session state, not the localStorage cache the Pinterest
  // boards use: the answer changes when the creator flips their account
  // between public and private, TikTok rate-limits the endpoint to 20 calls a
  // minute, and publishing against a stale option list is the exact failure
  // this call exists to prevent.
  const [tiktokCreatorInfo, setTiktokCreatorInfo] = React.useState<
    Record<string, TikTokCreatorInfo>
  >({})
  const [tiktokInfoLoading, setTiktokInfoLoading] = React.useState<Record<string, boolean>>({})
  const [tiktokInfoErrors, setTiktokInfoErrors] = React.useState<Record<string, string>>({})
  const tiktokFetchedRef = React.useRef<Set<string>>(new Set())

  const fetchTiktokCreatorInfo = React.useCallback(
    async (accountId: string) => {
      if (!user || !workspaceId || tiktokFetchedRef.current.has(accountId)) return
      tiktokFetchedRef.current.add(accountId)
      setTiktokInfoLoading(prev => ({ ...prev, [accountId]: true }))
      setTiktokInfoErrors(prev => {
        const next = { ...prev }
        delete next[accountId]
        return next
      })

      try {
        const token = await user.getIdToken()
        const response = await fetch(
          `/api/socials/tiktok/creator-info?accountId=${encodeURIComponent(accountId)}&workspaceId=${encodeURIComponent(workspaceId)}`,
          { headers: { Authorization: `Bearer ${token}` } }
        )
        const body = await response.json()
        if (!response.ok) {
          // Allow a retry: the common causes (rate limit, expired token) clear
          // on their own, and a permanently stuck picker is worse than a
          // second request.
          tiktokFetchedRef.current.delete(accountId)
          setTiktokInfoErrors(prev => ({
            ...prev,
            [accountId]: typeof body?.error === 'string' ? body.error : t('tiktokOptionsError'),
          }))
          return
        }
        setTiktokCreatorInfo(prev => ({ ...prev, [accountId]: body as TikTokCreatorInfo }))
      } catch {
        // error-reporting: log-only — a failed fetch leaves the picker empty
        // with the message below, which is the whole outcome.
        tiktokFetchedRef.current.delete(accountId)
        setTiktokInfoErrors(prev => ({ ...prev, [accountId]: t('tiktokOptionsError') }))
      } finally {
        setTiktokInfoLoading(prev => ({ ...prev, [accountId]: false }))
      }
    },
    [user, workspaceId, t]
  )

  // Fetch as soon as a TikTok account is selected. No other platform does this
  // on selection — Pinterest's boards come from a cache or a manual refresh —
  // but the privacy picker cannot be rendered at all without it.
  React.useEffect(() => {
    selectedTiktokAccounts.forEach(account => {
      if (!tiktokCreatorInfo[account.id] && !tiktokInfoLoading[account.id]) {
        void fetchTiktokCreatorInfo(account.id)
      }
    })
  }, [selectedTiktokAccounts, tiktokCreatorInfo, tiktokInfoLoading, fetchTiktokCreatorInfo])

  // Get selected Instagram accounts in reels section
  const selectedInstagramReelsAccounts = React.useMemo(() => {
    return socialAccounts.filter(account => {
      const isSelected = selectedReelsShortsPlatforms.includes(account.id)
      return account.platform.toLowerCase() === 'instagram' && isSelected
    })
  }, [socialAccounts, selectedReelsShortsPlatforms])

  // Accounts that get the timeline/story publish-type picker.
  //
  // Instagram only. Facebook used to appear here too, but the Facebook
  // publisher has no Stories implementation — both branches post to /feed
  // (facebook/publisher.ts), so picking "Story" produced a normal feed post
  // and said nothing. A control that silently does something else is worse
  // than no control; publishing Facebook Stories needs the photo_stories /
  // video_stories endpoints, which is its own piece of work.
  const selectedInstagramFacebookPostAccounts = React.useMemo(() => {
    return socialAccounts.filter(account => {
      const isSelected = selectedPostPlatforms.includes(account.id)
      return account.platform.toLowerCase() === 'instagram' && isSelected
    })
  }, [socialAccounts, selectedPostPlatforms])

  // Get selected YouTube accounts in reels section
  const selectedYoutubeAccounts = React.useMemo(() => {
    return socialAccounts.filter(account => {
      const isSelected = selectedReelsShortsPlatforms.includes(account.id)
      return account.platform.toLowerCase() === 'youtube' && isSelected
    })
  }, [socialAccounts, selectedReelsShortsPlatforms])

  // Whether any group below has something to show.
  const hasPlatformOptions =
    selectedInstagramFacebookPostAccounts.length > 0 ||
    selectedPinterestAccounts.length > 0 ||
    selectedTiktokAccounts.length > 0 ||
    selectedInstagramReelsAccounts.length > 0 ||
    selectedYoutubeAccounts.length > 0

  // Get selected X accounts
  const selectedXAccounts = React.useMemo(() => {
    return socialAccounts.filter(account => {
      const isSelected = editPlatforms.includes(account.id)
      return account.platform.toLowerCase() === 'x' && isSelected
    })
  }, [socialAccounts, editPlatforms])

  // X Communities search state
  const [xCommunitySearchQuery, setXCommunitySearchQuery] = React.useState<Record<string, string>>({})
  const [xCommunitySearchResults, setXCommunitySearchResults] = React.useState<Record<string, Array<{ id: string; name: string; description: string; memberCount: number }>>>({})
  const [xCommunitySearchLoading, setXCommunitySearchLoading] = React.useState<Record<string, boolean>>({})
  const xCommunitySearchTimeoutRef = React.useRef<Record<string, NodeJS.Timeout>>({})

  const searchXCommunities = React.useCallback(async (accountId: string, query: string) => {
    if (!query.trim() || !user?.uid || !workspaceId) return

    setXCommunitySearchLoading(prev => ({ ...prev, [accountId]: true }))
    try {
      const token = await user.getIdToken()
      const response = await fetch(
        `/api/socials/x/communities?accountId=${encodeURIComponent(accountId)}&workspaceId=${encodeURIComponent(workspaceId)}&query=${encodeURIComponent(query)}`,
        { headers: { 'Authorization': `Bearer ${token}` } }
      )

      if (!response.ok) {
        console.error(`Failed to search X communities for account ${accountId}:`, response.statusText)
        setXCommunitySearchResults(prev => ({ ...prev, [accountId]: [] }))
        return
      }

      const data = await response.json()
      setXCommunitySearchResults(prev => ({ ...prev, [accountId]: data.communities || [] }))
    } catch (error) {
      // error-reporting: log-only — search over a third-party API; the empty
      // result set below is a valid answer and the field stays usable.
      console.error(`Error searching X communities:`, error)
      setXCommunitySearchResults(prev => ({ ...prev, [accountId]: [] }))
    } finally {
      setXCommunitySearchLoading(prev => ({ ...prev, [accountId]: false }))
    }
  }, [user, workspaceId])

  const handleXCommunitySearch = React.useCallback((accountId: string, query: string) => {
    setXCommunitySearchQuery(prev => ({ ...prev, [accountId]: query }))

    // Clear previous timeout
    if (xCommunitySearchTimeoutRef.current[accountId]) {
      clearTimeout(xCommunitySearchTimeoutRef.current[accountId])
    }

    if (!query.trim()) {
      setXCommunitySearchResults(prev => ({ ...prev, [accountId]: [] }))
      return
    }

    // Debounce search
    xCommunitySearchTimeoutRef.current[accountId] = setTimeout(() => {
      searchXCommunities(accountId, query)
    }, 400)
  }, [searchXCommunities])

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
      const hasSelectedBoard = pinterestBoardIds[account.id]
      const alreadyAutoSelected = autoSelectedAccountsRef.current.has(account.id)
      
      // Only auto-select if we have boards, no board is selected, and we haven't already auto-selected for this account
      if (boards && boards.length > 0 && !hasSelectedBoard && !alreadyAutoSelected) {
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
        const errorData = await response.json()
        throw new Error(errorData.error || 'Failed to create board')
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
    <div className="flex flex-col gap-6 w-full min-w-0">
      {/* Review Actions - Only show in review mode */}
      {!destinationOnly && mode === 'review' && (
        <div className="flex flex-col gap-4 w-full min-w-0">
          <span className="font-mono text-[10px] font-bold text-ink-muted uppercase tracking-[0.18em]">{t('reviewDecision')}</span>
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

      {/* No accounts connected message */}
      {(mode === 'compose' || mode === 'review') && socialAccounts.length === 0 && (
        <div className="flex flex-col items-center gap-3 py-6 px-4 text-center border border-dashed border-[#D8D3C9]">
          <p className="text-sm text-ink-soft">{t('noAccountsConnected')}</p>
          <Link
            href={`/workspace/${workspaceId}/connections`}
            className="text-sm font-medium text-flame hover:text-flame/80 underline underline-offset-2 transition-colors"
          >
            {t('goToSocials')}
          </Link>
        </div>
      )}

      {/* PUBLISH POST Section - Show in both compose and review modes */}
      {!hideDestinations && (mode === 'compose' || mode === 'review') && postAccounts.length > 0 && (
        <div className="flex flex-col gap-4 w-full min-w-0">
          <div className="flex items-center gap-2">
            <span className="font-mono text-[10px] font-bold text-ink-muted uppercase tracking-[0.18em]">{t('publishPost')}</span>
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
              // Check if account is selected in POST section
              // For Facebook/Instagram, only show as selected if it's in selectedPostPlatforms
              // AND not in selectedReelsShortsPlatforms (or if reels section has no selections)
              const accountPlatform = account.platform.toLowerCase()
              const isFacebookOrInstagram = ['facebook', 'instagram'].includes(accountPlatform)
              const isInReelsAccounts = reelsShortsAccounts.some(acc => acc.id === account.id)
              
              let isSelected = false
              if (isFacebookOrInstagram && isInReelsAccounts) {
                // For Facebook/Instagram that appear in both sections:
                // Only show as selected in POST if it's in selectedPostPlatforms AND reels section has no selections
                const hasReelsSelections = selectedReelsShortsPlatforms.length > 0
                isSelected = selectedPostPlatforms.includes(account.id) && !hasReelsSelections
              } else {
                // For other platforms, check if selected in POST section
                isSelected = selectedPostPlatforms.includes(account.id)
              }
              
              return (
                // Sizes are in explicit px, not Tailwind's rem scale: the app
                // sets html { font-size: 14px }, so every rem utility renders at
                // 7/8 of its nominal value — w-3.5 is 12.25px here, not 14, and
                // px-2.5 is 8.75px, not 10. Matching a canvas that specifies px
                // means saying px.
                //
                // A card, not a dimmed avatar. Selection used to be carried by
                // opacity alone — an unselected account was the same control at
                // 40%, which reads as disabled rather than as "not this one".
                // The radio says what kind of choice this is, and the name and
                // handle are legible instead of truncated to 60px.
                <button
                  key={account.id}
                  type="button"
                  onClick={() => handlePlatformToggle(account.id, true)}
                  disabled={isReadOnly}
                  className={cn(
                    "flex items-center gap-[11px] pl-[11px] pr-[15px] py-[10px] rounded-[4px] border-[1.5px] transition-colors text-left",
                    isReadOnly ? "opacity-50 cursor-not-allowed" : "cursor-pointer",
                    isSelected
                      ? "bg-flame-tint border-ink shadow-[0_2px_0_0_theme(colors.lift)]"
                      : "bg-paper border-[#D8D3C9] hover:border-ink"
                  )}
                >
                  <span
                    className={cn(
                      "w-[13px] h-[13px] shrink-0 rounded-full border-[1.5px]",
                      isSelected ? "bg-flame border-ink" : "bg-paper border-[#D8D3C9]"
                    )}
                  />
                  <span className="w-[28px] h-[28px] shrink-0 flex items-center justify-center rounded-[4px] bg-band border border-[#D8D3C9] overflow-hidden">
                    {(() => {
                      const logo = getPlatformLogo(account.platform)
                      return logo ? (
                        <Image src={logo} alt="" width={15} height={15} className="w-[15px] h-[15px] object-contain" />
                      ) : null
                    })()}
                  </span>
                  {(() => {
                    const name = account.accountName || account.platform
                    // LinkedIn personal profiles store the display name in
                    // accountHandle, so rendering it raw printed the same line
                    // twice. Only show it when it says something the name does
                    // not, and give it the @ it is missing — comparison is on
                    // the bare handle so "@x" and "x" are the same thing.
                    const bare = (account.accountHandle || '').replace(/^@/, '')
                    const handle =
                      bare && bare.toLowerCase() !== name.toLowerCase() ? `@${bare}` : null
                    return (
                      <span className="flex flex-col gap-px min-w-0">
                        <span className="font-sans text-[13px] font-semibold text-ink truncate max-w-[160px]">
                          {name}
                        </span>
                        {handle && (
                          <span className="font-mono text-[10px] text-ink-muted truncate max-w-[160px]">
                            {handle}
                          </span>
                        )}
                      </span>
                    )
                  })()}
                </button>
              )
            })}
            {/* The rule, said once beside the choice. A post is bound to one
                account (top-level accountId + platform); cross-account variants
                are separate posts sharing a campaign. */}
            <span className="font-sans text-[12px] text-ink-muted">
              {t('oneAccountPerPost')}
            </span>
          </div>
        </div>
      )}

      {/* PUBLISH REEL/SHORT Section - Show in both compose and review modes */}
      {!hideDestinations && (mode === 'compose' || mode === 'review') && reelsShortsAccounts.length > 0 && (
        <div className="flex flex-col gap-4 w-full min-w-0">
          <div className="flex items-center gap-2">
            <span className="font-mono text-[10px] font-bold text-ink-muted uppercase tracking-[0.18em]">{t('publishReelShort')}</span>
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Info className="h-3.5 w-3.5 text-ink-faint cursor-help" />
                </TooltipTrigger>
                <TooltipContent side="top" className="max-w-xs bg-paper border border-rule">
                  <p className="text-sm text-ink-soft">
                    {t('tooltips.publishReelShort')}
                  </p>
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
          </div>
          <div className="flex items-center gap-5 flex-wrap">
            {reelsShortsAccounts.map((account) => {
              // Check if account is selected in REELS section
              // For Facebook/Instagram, only show as selected if it's in selectedReelsShortsPlatforms
              // AND not in selectedPostPlatforms (or if post section has no selections)
              const accountPlatform = account.platform.toLowerCase()
              const isFacebookOrInstagram = ['facebook', 'instagram'].includes(accountPlatform)
              const isInPostAccounts = postAccounts.some(acc => acc.id === account.id)
              
              let isSelected = false
              if (isFacebookOrInstagram && isInPostAccounts) {
                // For Facebook/Instagram that appear in both sections:
                // Only show as selected in REELS if it's in selectedReelsShortsPlatforms AND post section has no selections
                const hasPostSelections = selectedPostPlatforms.length > 0
                isSelected = selectedReelsShortsPlatforms.includes(account.id) && !hasPostSelections
              } else {
                // For other platforms, check if selected in REELS section
                isSelected = selectedReelsShortsPlatforms.includes(account.id)
              }
              const isValid = platformValidations[account.id] !== false

              return (
                <div key={account.id} className="flex flex-col items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handlePlatformToggle(account.id, false)}
                    disabled={isReadOnly}
                    className={cn(
                      "relative transition-all rounded-full p-0.5",
                      isReadOnly ? "opacity-50 cursor-not-allowed" : "cursor-pointer",
                      !isReadOnly && !isSelected && "opacity-40"
                    )}
                  >
                    <ConnectedSocialAccount
                      account={account}
                      size="sm"
                      showConnectedDate={false}
                      hideAccountInfo={true}
                      selectable={false}
                      borderColor={isSelected ? 'border-palette-gold' : undefined}
                      hideSelectedIndicator={true}
                    />
                    {/* Validation indicator - shows check or X based on validation status */}
                    {isSelected && (
                      <div className={cn(
                        "absolute top-0 right-0 w-5 h-5 rounded-full flex items-center justify-center border-2 border-white shadow-md z-20",
                        isValid ? "bg-green-500" : "bg-red-500"
                      )}>
                        {isValid ? (
                          <Check className="h-3 w-3 text-white" />
                        ) : (
                          <X className="h-3 w-3 text-white" />
                        )}
                      </div>
                    )}
                  </button>
                  <span className="text-xs text-center max-w-[60px] truncate text-ink-soft">
                    {account.accountName || account.platform}
                  </span>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* Create Board Dialog */}
      <Dialog open={createBoardDialogOpen} onOpenChange={setCreateBoardDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('createBoard')}</DialogTitle>
            <DialogDescription>
              {t('createBoardDescription')}
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-4 py-4">
            <div className="flex flex-col gap-2">
              <label className="text-sm font-medium text-ink">
                {t('boardName')} <span className="text-red-500">*</span>
              </label>
              <Input
                value={newBoardName}
                onChange={(e) => setNewBoardName(e.target.value)}
                placeholder={t('boardNamePlaceholder')}
                disabled={isCreatingBoard}
                className="w-full"
              />
            </div>
            <div className="flex flex-col gap-2">
              <label className="text-sm font-medium text-ink">
                {t('boardDescription')}
              </label>
              <Input
                value={newBoardDescription}
                onChange={(e) => setNewBoardDescription(e.target.value)}
                placeholder={t('boardDescriptionPlaceholder')}
                disabled={isCreatingBoard}
                className="w-full"
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setCreateBoardDialogOpen(false)}
              disabled={isCreatingBoard}
            >
              {t('cancel')}
            </Button>
            <Button
              onClick={handleCreateBoard}
              disabled={isCreatingBoard || !newBoardName.trim()}
            >
              {isCreatingBoard ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  {t('creating')}
                </>
              ) : (
                t('create')
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Platform-specific Configuration - Show in both compose and review modes.
          Note this block also carries the timing control and the publish
          actions below the configs, so it must stay mounted whenever they are
          needed — only the heading is conditional. */}
      {!destinationOnly && (mode === 'compose' || mode === 'review') && socialAccounts.length > 0 && (
        <div className="flex flex-col gap-4 w-full min-w-0">
          {/* Heads the per-platform configuration below — boards, reel
              settings, communities. Its copy used to read "When to Publish",
              which described the timing control further down instead, so the
              page showed that label twice once the control grew its own.
              Shown only when a group below has something in it: posting to
              LinkedIn alone left this heading standing over nothing. */}
          {hasPlatformOptions && (
            <span className="font-mono text-[10px] font-semibold tracking-[1.3px] uppercase text-[#8C857D]">{t('publishingOptions')}</span>
          )}
          
          {/* Instagram/Facebook Post Configuration - Show when Instagram or Facebook accounts are selected in post section */}
          {selectedInstagramFacebookPostAccounts.length > 0 && (
            <>
              <div className="border-t border-rule"></div>
              <div className="flex flex-col gap-4">
                {selectedInstagramFacebookPostAccounts.map(account => {
                  const config = instagramFacebookPostConfigs[account.id] || {}
                  const publishType = config.publishType || 'timeline'
                  const platform = account.platform.toLowerCase()

                  return (
                    <div key={account.id} className="flex flex-col gap-4">
                      <div className="flex items-center gap-2">
                        {getPlatformLogo(platform) && (
                          <div className="relative w-5 h-5 flex-shrink-0">
                            <Image
                              src={getPlatformLogo(platform)!}
                              alt={platform}
                              width={20}
                              height={20}
                              className="object-contain w-full h-full"
                            />
                          </div>
                        )}
                        <label className="text-sm font-medium text-ink-soft">
                          {/* Instagram-only now — see selectedInstagramFacebookPostAccounts.
                              The prop and state keys keep their old name because
                              they are persisted in saved draft state. */}
                          {account.accountName || 'Instagram'}
                        </label>
                      </div>
                      
                      {/* Publish Type Dropdown */}
                      <div className="flex flex-col gap-2">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-medium text-ink-soft uppercase tracking-wide">{t('publishType')}</span>
                          <TooltipProvider>
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <Info className="h-3 w-3 text-ink-faint cursor-help" />
                              </TooltipTrigger>
                              <TooltipContent side="top" className="max-w-xs bg-paper border border-rule">
                                <p className="text-sm text-ink-soft">
                                  {t('tooltips.instagramFacebookPublishType')}
                                </p>
                              </TooltipContent>
                            </Tooltip>
                          </TooltipProvider>
                        </div>
                        <Select
                          value={publishType}
                          onValueChange={(value: 'timeline' | 'story') => {
                            if (onInstagramFacebookPostConfigChange) {
                              onInstagramFacebookPostConfigChange(account.id, { publishType: value })
                            }
                          }}
                          disabled={isReadOnly}
                        >
                          <SelectTrigger className={cn("w-full", isReadOnly && "opacity-50 cursor-not-allowed")}>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="timeline">{t('timeline')}</SelectItem>
                            <SelectItem value="story">{t('story')}</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </div>
                  )
                })}
              </div>
            </>
          )}
          
          {/* Pinterest Configuration - Show when Pinterest accounts are selected */}
          {selectedPinterestAccounts.length > 0 && (
            <>
              <div className="border-t border-rule"></div>
              <div className="flex flex-col gap-4">
                {selectedPinterestAccounts.map(account => {
                const boards = pinterestBoards[account.id] || []
                const isLoading = loadingBoards[account.id]
                const selectedBoardId = pinterestBoardIds[account.id]
                const hasFailed = failedAccountsRef.current.has(account.id)
                const pinTitle = pinterestPinTitles[account.id] || ''

                return (
                  <div key={account.id} className="flex flex-col gap-4">
                    <div className="flex items-center gap-2">
                      {getPlatformLogo('pinterest') && (
                        <div className="relative w-5 h-5 flex-shrink-0">
                          <Image
                            src={getPlatformLogo('pinterest')!}
                            alt="Pinterest"
                            width={20}
                            height={20}
                            className="object-contain w-full h-full"
                          />
                        </div>
                      )}
                      <label className="text-sm font-medium text-ink-soft">
                        {account.accountName || 'Pinterest'}
                      </label>
                    </div>
                    
                    {/* Board Selection */}
                    <div className="flex flex-col gap-2">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-medium text-ink-soft uppercase tracking-wide">{t('board')}</span>
                          <TooltipProvider>
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <Info className="h-3 w-3 text-ink-faint cursor-help" />
                              </TooltipTrigger>
                              <TooltipContent side="top" className="max-w-xs bg-paper border border-rule">
                                <p className="text-sm text-ink-soft">
                                  {t('tooltips.pinterestBoard')}
                                </p>
                              </TooltipContent>
                            </Tooltip>
                          </TooltipProvider>
                        </div>
                        <TooltipProvider>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => handleRefreshBoards(account)}
                                disabled={isLoading || isReadOnly}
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
                        </TooltipProvider>
                      </div>
                      <Select
                          value={selectedBoardId && selectedBoardId !== '__create_board__' ? selectedBoardId : ''}
                          onValueChange={(value) => {
                            if (value === '__create_board__') {
                              openCreateBoardDialog(account)
                              // Reset select value immediately to prevent showing "__create_board__" as selected
                              setTimeout(() => {
                                if (onPinterestBoardChange && selectedBoardId) {
                                  onPinterestBoardChange(account.id, selectedBoardId)
                                }
                              }, 0)
                            } else if (onPinterestBoardChange) {
                              onPinterestBoardChange(account.id, value)
                            }
                          }}
                          disabled={isReadOnly}
                        >
                          <SelectTrigger className={cn("w-full", isReadOnly && "opacity-50 cursor-not-allowed")}>
                            <SelectValue placeholder={boards.length === 0 ? t('selectBoard') : t('selectBoard')} />
                          </SelectTrigger>
                          <SelectContent>
                            {isLoading ? (
                              <div className="flex items-center gap-2 px-2 py-1.5 text-sm text-ink-muted">
                                <Loader2 className="h-4 w-4 animate-spin" />
                                <span>{t('loadingBoards')}</span>
                              </div>
                            ) : hasFailed ? (
                              <div className="px-2 py-1.5 text-sm text-red-600">
                                {t('boardsFetchError')}
                              </div>
                            ) : boards.length === 0 ? (
                              <div className="px-2 py-1.5 text-sm text-ink-muted">
                                {t('noBoardsFound')}
                              </div>
                            ) : (
                              boards.map(board => (
                                <SelectItem key={board.id} value={board.id}>
                                  {board.name}
                                </SelectItem>
                              ))
                            )}
                            {!isLoading && (
                              <SelectItem 
                                value="__create_board__" 
                                className="text-palette-gold font-semibold"
                              >
                                + {t('createBoard')}
                              </SelectItem>
                            )}
                          </SelectContent>
                        </Select>
                    </div>

                    {/* Pin Title */}
                    <div className="flex flex-col gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-medium text-ink-soft uppercase tracking-wide">{t('titleOptional')}</span>
                        <TooltipProvider>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Info className="h-3 w-3 text-ink-faint cursor-help" />
                            </TooltipTrigger>
                            <TooltipContent side="top" className="max-w-xs bg-paper border border-rule">
                              <p className="text-sm text-ink-soft">
                                {t('tooltips.pinterestPinTitle')}
                              </p>
                            </TooltipContent>
                          </Tooltip>
                        </TooltipProvider>
                      </div>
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
                        className={cn("w-full border-rule placeholder:text-ink-faint", isReadOnly && "opacity-50 cursor-not-allowed")}
                      />
                      <span className="text-xs text-ink-muted">
                        {pinTitle.length}/100
                      </span>
                    </div>
                  </div>
                )
              })}
              </div>
            </>
          )}

          {/* X Community Configuration - Hidden until X fixes their Communities API (503 errors) */}
          {/* TODO: Re-enable when X Communities API is stable */}
          {false && selectedXAccounts.length > 0 && (
            <>
              <div className="border-t border-rule"></div>
              <div className="flex flex-col gap-4">
                {selectedXAccounts.map(account => {
                const config = xCommunityConfigs[account.id] || {}
                const searchQuery = xCommunitySearchQuery[account.id] || ''
                const searchResults = xCommunitySearchResults[account.id] || []
                const isSearching = xCommunitySearchLoading[account.id] || false

                return (
                  <div key={account.id} className="flex flex-col gap-4">
                    <div className="flex items-center gap-2">
                      {getPlatformLogo('x') && (
                        <div className="relative w-5 h-5 flex-shrink-0">
                          <Image
                            src={getPlatformLogo('x')!}
                            alt="X"
                            width={20}
                            height={20}
                            className="object-contain w-full h-full"
                          />
                        </div>
                      )}
                      <label className="text-sm font-medium text-ink-soft">
                        {account.accountName || 'X'}
                      </label>
                    </div>

                    {/* Community Selection */}
                    <div className="flex flex-col gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-medium text-ink-soft uppercase tracking-wide">{t('xCommunity')}</span>
                        <TooltipProvider>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Info className="h-3 w-3 text-ink-faint cursor-help" />
                            </TooltipTrigger>
                            <TooltipContent side="top" className="max-w-xs bg-paper border border-rule">
                              <p className="text-sm text-ink-soft">
                                {t('tooltips.xCommunity')}
                              </p>
                            </TooltipContent>
                          </Tooltip>
                        </TooltipProvider>
                      </div>

                      {/* Show selected community or search input */}
                      {config.communityId ? (
                        <div className="flex items-center justify-between p-2 border border-rule bg-band">
                          <div className="flex flex-col min-w-0">
                            <span className="text-sm font-medium text-ink truncate">{config.communityName || config.communityId}</span>
                          </div>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              if (onXCommunityConfigChange) {
                                onXCommunityConfigChange(account.id, { communityId: undefined, communityName: undefined, shareWithFollowers: false })
                              }
                            }}
                            disabled={isReadOnly}
                            className="h-6 w-6 p-0 shrink-0"
                          >
                            <X className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      ) : (
                        <div className="relative">
                          <Input
                            value={searchQuery}
                            onChange={(e) => handleXCommunitySearch(account.id, e.target.value)}
                            placeholder={t('searchCommunity')}
                            disabled={isReadOnly}
                            className={cn("w-full border-rule bg-paper placeholder:text-ink-faint", isReadOnly && "opacity-50 cursor-not-allowed")}
                          />
                          {/* Search results dropdown */}
                          {(searchResults.length > 0 || isSearching) && searchQuery.trim() && (
                            <div className="absolute z-50 w-full mt-1 border-[1.5px] border-ink bg-paper shadow-[0_3px_0_0_theme(colors.lift)] max-h-48 overflow-auto">
                              {isSearching ? (
                                <div className="flex items-center justify-center py-3">
                                  <Loader2 className="h-4 w-4 animate-spin text-ink-faint" />
                                </div>
                              ) : (
                                searchResults.map(community => (
                                  <button
                                    key={community.id}
                                    type="button"
                                    className="w-full px-3 py-2 text-left hover:bg-band transition-colors"
                                    onClick={() => {
                                      if (onXCommunityConfigChange) {
                                        onXCommunityConfigChange(account.id, {
                                          communityId: community.id,
                                          communityName: community.name,
                                          shareWithFollowers: false,
                                        })
                                      }
                                      setXCommunitySearchQuery(prev => ({ ...prev, [account.id]: '' }))
                                      setXCommunitySearchResults(prev => ({ ...prev, [account.id]: [] }))
                                    }}
                                  >
                                    <div className="text-sm font-medium text-ink">{community.name}</div>
                                    {community.description && (
                                      <div className="text-xs text-ink-muted truncate">{community.description}</div>
                                    )}
                                  </button>
                                ))
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Share with followers toggle - only show when community is selected */}
                    {config.communityId && (
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-medium text-ink-soft uppercase tracking-wide">{t('shareWithFollowers')}</span>
                        <TooltipProvider>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Info className="h-3 w-3 text-ink-faint cursor-help" />
                            </TooltipTrigger>
                            <TooltipContent side="top" className="max-w-xs bg-paper border border-rule">
                              <p className="text-sm text-ink-soft">
                                {t('tooltips.xShareWithFollowers')}
                              </p>
                            </TooltipContent>
                          </Tooltip>
                        </TooltipProvider>
                        <Switch
                          checked={config.shareWithFollowers || false}
                          onCheckedChange={(checked) => {
                            if (onXCommunityConfigChange) {
                              onXCommunityConfigChange(account.id, { shareWithFollowers: checked })
                            }
                          }}
                          disabled={isReadOnly}
                          className={cn(isReadOnly && "opacity-50 cursor-not-allowed")}
                        />
                      </div>
                    )}
                  </div>
                )
              })}
              </div>
            </>
          )}

          {/* TikTok Configuration - Show when TikTok accounts are selected */}
          {selectedTiktokAccounts.length > 0 && (
            <>
              <div className="border-t border-rule"></div>
              <div className="flex flex-col gap-4">
                {selectedTiktokAccounts.map(account => {
                const tiktokConfig = tiktokConfigs[account.id] || {}
                const creatorInfo = tiktokCreatorInfo[account.id]
                const privacyOptions = creatorInfo?.privacyLevelOptions || []
                // No default. TikTok requires the creator to choose from the
                // options it returns, and there is no value that is safe to
                // assume — an unaudited app is only allowed SELF_ONLY.
                const privacyLevel = tiktokConfig.privacyLevel
                const allowComments = tiktokConfig.allowComments !== undefined ? tiktokConfig.allowComments : true

                return (
                  <div key={account.id} className="flex flex-col gap-4">
                    <div className="flex items-center gap-2">
                      {getPlatformLogo('tiktok') && (
                        <div className="relative w-5 h-5 flex-shrink-0">
                          <Image
                            src={getPlatformLogo('tiktok')!}
                            alt="TikTok"
                            width={20}
                            height={20}
                            className="object-contain w-full h-full"
                          />
                        </div>
                      )}
                      <label className="text-sm font-medium text-ink-soft">
                        {account.accountName || 'TikTok'}
                      </label>
                    </div>
                    
                    {/* Privacy Settings */}
                    <div className="flex flex-col gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-medium text-ink-soft uppercase tracking-wide">{t('privacy')}</span>
                        <TooltipProvider>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Info className="h-3 w-3 text-ink-faint cursor-help" />
                            </TooltipTrigger>
                            <TooltipContent side="top" className="max-w-xs bg-paper border border-rule">
                              <p className="text-sm text-ink-soft">
                                {privacyLevel === 'PUBLIC_TO_EVERYONE' ? t('tooltips.tiktokPrivacyPublic') :
                                 privacyLevel === 'MUTUAL_FOLLOW_FRIENDS' ? t('tooltips.tiktokPrivacyFriends') :
                                 privacyLevel === 'FOLLOWER_OF_CREATOR' ? t('tooltips.tiktokPrivacyFollowers') :
                                 t('tooltips.tiktokPrivacyPrivate')}
                              </p>
                            </TooltipContent>
                          </Tooltip>
                        </TooltipProvider>
                      </div>
                      {/*
                        Populated from TikTok's creator_info, never hardcoded.
                        The options differ per account — a private account is
                        not offered "Everyone" — and TikTok requires the
                        creator to pick, unpreselected, on every post. So the
                        placeholder stays until they choose.
                      */}
                      <Select
                        value={privacyLevel || ''}
                        onValueChange={(value) => {
                          if (onTiktokConfigChange) {
                            onTiktokConfigChange(account.id, { privacyLevel: value })
                          }
                        }}
                        disabled={isReadOnly || tiktokInfoLoading[account.id] || privacyOptions.length === 0}
                      >
                        <SelectTrigger className={cn("w-full", (isReadOnly || privacyOptions.length === 0) && "opacity-50 cursor-not-allowed")}>
                          <SelectValue placeholder={
                            tiktokInfoLoading[account.id] ? t('loadingTiktokOptions')
                              : tiktokInfoErrors[account.id] ? t('tiktokOptionsError')
                              : t('choosePrivacy')
                          } />
                        </SelectTrigger>
                        <SelectContent>
                          {privacyOptions.map(option => (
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
                      {tiktokInfoErrors[account.id] && (
                        <p className="text-xs text-amber-600">
                          {tiktokInfoErrors[account.id]}
                        </p>
                      )}
                    </div>

                    {/* Allow Comments Toggle */}
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-medium text-ink-soft uppercase tracking-wide">{t('allowComments')}</span>
                      <TooltipProvider>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Info className="h-3 w-3 text-ink-faint cursor-help" />
                          </TooltipTrigger>
                          <TooltipContent side="top" className="max-w-xs bg-paper border border-rule">
                            <p className="text-sm text-ink-soft">
                              {creatorInfo?.commentDisabled
                                ? t('tooltips.tiktokCommentsOffByCreator')
                                : t('tooltips.tiktokAllowComments')}
                            </p>
                          </TooltipContent>
                        </Tooltip>
                      </TooltipProvider>
                      {/* TikTok's guidelines: a setting the creator turned off
                          in their own account is shown disabled, not hidden. */}
                      <Switch
                        checked={allowComments && !creatorInfo?.commentDisabled}
                        onCheckedChange={(checked) => {
                          if (onTiktokConfigChange) {
                            onTiktokConfigChange(account.id, { allowComments: checked })
                          }
                        }}
                        disabled={isReadOnly || creatorInfo?.commentDisabled === true}
                        className={cn((isReadOnly || creatorInfo?.commentDisabled) && "opacity-50 cursor-not-allowed")}
                      />
                    </div>

                    {/* Commercial content disclosure. TikTok requires these to
                        be declared, and labels the published video from them. */}
                    <div className="flex flex-col gap-3 pt-1 border-t border-rule">
                      <span className="text-xs font-medium text-ink-soft uppercase tracking-wide pt-2">
                        {t('tiktokDisclosure')}
                      </span>

                      <div className="flex items-center gap-2">
                        <span className="text-xs text-ink-soft">{t('tiktokBrandedContent')}</span>
                        <TooltipProvider>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Info className="h-3 w-3 text-ink-faint cursor-help" />
                            </TooltipTrigger>
                            <TooltipContent side="top" className="max-w-xs bg-paper border border-rule">
                              <p className="text-sm text-ink-soft">{t('tooltips.tiktokBrandedContent')}</p>
                            </TooltipContent>
                          </Tooltip>
                        </TooltipProvider>
                        <Switch
                          checked={tiktokConfig.brandedContent === true}
                          onCheckedChange={(checked) => {
                            if (onTiktokConfigChange) {
                              onTiktokConfigChange(account.id, { brandedContent: checked })
                            }
                          }}
                          disabled={isReadOnly}
                          className={cn(isReadOnly && "opacity-50 cursor-not-allowed")}
                        />
                      </div>

                      {/* Branded content cannot be private — TikTok's Branded
                          Content Policy, and the API rejects the combination.
                          Say so here rather than at publish time. */}
                      {tiktokConfig.brandedContent && privacyLevel === 'SELF_ONLY' && (
                        <p className="text-xs text-red-500">{t('tiktokBrandedNotPrivate')}</p>
                      )}

                      <div className="flex items-center gap-2">
                        <span className="text-xs text-ink-soft">{t('tiktokBrandOrganic')}</span>
                        <TooltipProvider>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Info className="h-3 w-3 text-ink-faint cursor-help" />
                            </TooltipTrigger>
                            <TooltipContent side="top" className="max-w-xs bg-paper border border-rule">
                              <p className="text-sm text-ink-soft">{t('tooltips.tiktokBrandOrganic')}</p>
                            </TooltipContent>
                          </Tooltip>
                        </TooltipProvider>
                        <Switch
                          checked={tiktokConfig.brandOrganic === true}
                          onCheckedChange={(checked) => {
                            if (onTiktokConfigChange) {
                              onTiktokConfigChange(account.id, { brandOrganic: checked })
                            }
                          }}
                          disabled={isReadOnly}
                          className={cn(isReadOnly && "opacity-50 cursor-not-allowed")}
                        />
                      </div>

                      <div className="flex items-center gap-2">
                        <span className="text-xs text-ink-soft">{t('tiktokAiGenerated')}</span>
                        <TooltipProvider>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Info className="h-3 w-3 text-ink-faint cursor-help" />
                            </TooltipTrigger>
                            <TooltipContent side="top" className="max-w-xs bg-paper border border-rule">
                              <p className="text-sm text-ink-soft">{t('tooltips.tiktokAiGenerated')}</p>
                            </TooltipContent>
                          </Tooltip>
                        </TooltipProvider>
                        <Switch
                          checked={tiktokConfig.aiGenerated === true}
                          onCheckedChange={(checked) => {
                            if (onTiktokConfigChange) {
                              onTiktokConfigChange(account.id, { aiGenerated: checked })
                            }
                          }}
                          disabled={isReadOnly}
                          className={cn(isReadOnly && "opacity-50 cursor-not-allowed")}
                        />
                      </div>

                      {/* Consent copy TikTok's guidelines require to be shown
                          before publishing, with the Branded Content Policy
                          added whenever a disclosure is on. */}
                      <p className="text-[10px] leading-relaxed text-ink-muted">
                        {tiktokConfig.brandedContent || tiktokConfig.brandOrganic
                          ? t('tiktokConsentBranded')
                          : t('tiktokConsent')}
                      </p>
                    </div>
                  </div>
                )
              })}
              </div>
            </>
          )}

          {/* Instagram Reel Configuration - Show when Instagram accounts are selected in reels section */}
          {selectedInstagramReelsAccounts.length > 0 && (
            <>
              <div className="border-t border-rule"></div>
              <div className="flex flex-col gap-4">
                {selectedInstagramReelsAccounts.map(account => {
                const instagramConfig = instagramReelConfigs[account.id] || {}
                const postToGrid = instagramConfig.postToGrid || false

                return (
                  <div key={account.id} className="flex flex-col gap-4">
                    <div className="flex items-center gap-2">
                      {getPlatformLogo('instagram') && (
                        <div className="relative w-5 h-5 flex-shrink-0">
                          <Image
                            src={getPlatformLogo('instagram')!}
                            alt="Instagram"
                            width={20}
                            height={20}
                            className="object-contain w-full h-full"
                          />
                        </div>
                      )}
                      <label className="text-sm font-medium text-ink-soft">
                        {account.accountName || 'Instagram'}
                      </label>
                    </div>
                    
                    {/* Post to Grid Toggle */}
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-medium text-ink-soft uppercase tracking-wide">{t('postToGrid')}</span>
                      <TooltipProvider>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Info className="h-3 w-3 text-ink-faint cursor-help" />
                          </TooltipTrigger>
                          <TooltipContent side="top" className="max-w-xs bg-paper border border-rule">
                            <p className="text-sm text-ink-soft">
                              {t('tooltips.instagramPostToGrid')}
                            </p>
                          </TooltipContent>
                        </Tooltip>
                      </TooltipProvider>
                      <Switch
                        checked={postToGrid}
                        onCheckedChange={(checked) => {
                          if (onInstagramReelConfigChange) {
                            onInstagramReelConfigChange(account.id, { postToGrid: checked })
                          }
                        }}
                        disabled={isReadOnly}
                        className={cn(isReadOnly && "opacity-50 cursor-not-allowed")}
                      />
                    </div>
                  </div>
                )
              })}
              </div>
            </>
          )}

          {/* YouTube Configuration - Show when YouTube accounts are selected in reels section */}
          {selectedYoutubeAccounts.length > 0 && (
            <>
              <div className="border-t border-rule"></div>
              <div className="flex flex-col gap-4">
                {selectedYoutubeAccounts.map(account => {
                const youtubeConfig = youtubeConfigs[account.id] || {}
                const privacyStatus = youtubeConfig.privacyStatus || 'public'

                return (
                  <div key={account.id} className="flex flex-col gap-4">
                    <div className="flex items-center gap-2">
                      {getPlatformLogo('youtube') && (
                        <div className="relative w-5 h-5 flex-shrink-0">
                          <Image
                            src={getPlatformLogo('youtube')!}
                            alt="YouTube"
                            width={20}
                            height={20}
                            className="object-contain w-full h-full"
                          />
                        </div>
                      )}
                      <label className="text-sm font-medium text-ink-soft">
                        {account.accountName || 'YouTube'}
                      </label>
                    </div>
                    
                    {/* Privacy Settings */}
                    <div className="flex flex-col gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-medium text-ink-soft uppercase tracking-wide">{t('privacy')}</span>
                        <TooltipProvider>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Info className="h-3 w-3 text-ink-faint cursor-help" />
                            </TooltipTrigger>
                            <TooltipContent side="top" className="max-w-xs bg-paper border border-rule">
                              <p className="text-sm text-ink-soft">
                                {privacyStatus === 'public' ? t('tooltips.youtubePrivacyPublic') :
                                 privacyStatus === 'private' ? t('tooltips.youtubePrivacyPrivate') :
                                 t('tooltips.youtubePrivacyUnlisted')}
                              </p>
                            </TooltipContent>
                          </Tooltip>
                        </TooltipProvider>
                      </div>
                      <Select
                        value={privacyStatus}
                        onValueChange={(value) => {
                          if (onYoutubeConfigChange) {
                            onYoutubeConfigChange(account.id, { privacyStatus: value })
                          }
                        }}
                        disabled={isReadOnly}
                      >
                        <SelectTrigger className={cn("w-full", isReadOnly && "opacity-50 cursor-not-allowed")}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="public">{t('privacyPublic')}</SelectItem>
                          <SelectItem value="private">{t('privacyPrivate')}</SelectItem>
                          <SelectItem value="unlisted">{t('privacyUnlisted')}</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                )
              })}
              </div>
            </>
          )}
          
          {/* Separator before publish mode toggle - only show if there are platform configs */}
          {(selectedPinterestAccounts.length > 0 || selectedTiktokAccounts.length > 0 || selectedInstagramReelsAccounts.length > 0 || selectedYoutubeAccounts.length > 0) && (
            <div className="border-t border-rule"></div>
          )}
          
          {/* When to Publish.
              A segmented control rather than two buttons: the black fill the
              active half used to take read as a primary action sitting next to
              the real one, which is how you press Post meaning to schedule. The
              selected half is tinted and carries the platform accent instead. */}
          {onPublishModeChange && (
            <div className="flex flex-col gap-3 w-full">
              <span className="font-mono text-[10px] font-semibold tracking-[1.3px] uppercase text-[#8C857D]">
                {t('whenToPublish')}
              </span>
              <div className={cn(
                "flex items-stretch w-full rounded-[4px] border-[1.5px] border-ink overflow-hidden shadow-[0_2px_0_0_theme(colors.lift)]",
                isReadOnly && "opacity-50 cursor-not-allowed"
              )}>
                {([
                  { mode: 'now' as const, Icon: Zap, label: t('now') },
                  { mode: 'schedule' as const, Icon: CalendarClock, label: t('schedule') },
                ]).map(({ mode: m, Icon, label }, i) => {
                  const active = publishMode === m
                  return (
                    <button
                      key={m}
                      onClick={() => onPublishModeChange(m)}
                      disabled={isReadOnly}
                      className={cn(
                        "flex-1 flex items-center justify-center gap-[8px] px-[10px] py-[11px] text-[13px] font-semibold transition-colors",
                        i === 0 && "border-r-[1.5px] border-ink",
                        active ? "bg-flame-tint text-ink" : "bg-paper text-ink-soft hover:bg-band"
                      )}
                    >
                      <Icon className={cn("w-[14px] h-[14px]", active ? "text-flame" : "text-[#8C857D]")} />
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
                />
              </div>
            </div>
          )}

          {/* Schedule Button */}
          {onSchedule && publishMode === 'schedule' && (() => {
            const noAccounts = socialAccounts.length === 0
            const isDisabled = isReadOnly || noAccounts || !scheduledDate || !scheduledTime || isSavingDraft || !isContentValid
            const getDisabledReason = () => {
              if (isReadOnly) return t('disabledReasons.postIsScheduled')
              if (noAccounts) return t('disabledReasons.noAccountsConnected')
              if (isSavingDraft) return t('disabledReasons.currentlySavingDraft')
              if (!isContentValid) {
                if (editPlatforms.length === 0) return t('disabledReasons.noPlatformSelected')
                return t('disabledReasons.contentValidationFailed')
              }
              if (!scheduledDate || !scheduledTime) return t('disabledReasons.noDateTimeSelected')
              return ''
            }
            const disabledReason = getDisabledReason()

            const button = (
              <Button
                onClick={onSchedule}
                disabled={isDisabled}
                className={cn(
                  "flex items-center justify-center gap-2 h-10 px-5 w-full min-w-0 font-sans text-[13px] font-semibold",
                  raisedClass('primary'),
                  isDisabled && "cursor-not-allowed"
                )}
              >
                <Calendar className="h-4 w-4 flex-shrink-0" />
                <span className="truncate">{t('schedule')}</span>
              </Button>
            )

            if (isDisabled && disabledReason) {
              return (
                <TooltipProvider delayDuration={0}>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span className="w-full cursor-not-allowed">{button}</span>
                    </TooltipTrigger>
                    <TooltipContent side="top" className="bg-ink text-paper border-ink font-sans text-[11px]">
                      <p className="text-sm">{disabledReason}</p>
                    </TooltipContent>
                  </Tooltip>
                </TooltipProvider>
              )
            }
            return button
          })()}

          {/* Post Now Button */}
          {onPostNow && publishMode === 'now' && (() => {
            const noAccounts = socialAccounts.length === 0
            const isDisabled = isReadOnly || noAccounts || isPosting || isSavingDraft || !isContentValid
            const getDisabledReason = () => {
              if (isReadOnly) return t('disabledReasons.postIsScheduled')
              if (noAccounts) return t('disabledReasons.noAccountsConnected')
              if (isPosting) return t('disabledReasons.currentlyPosting')
              if (isSavingDraft) return t('disabledReasons.currentlySavingDraft')
              if (!isContentValid) {
                if (editPlatforms.length === 0) return t('disabledReasons.noPlatformSelected')
                return t('disabledReasons.contentValidationFailed')
              }
              return ''
            }
            const disabledReason = getDisabledReason()

            const button = (
              <Button
                onClick={onPostNow}
                disabled={isDisabled}
                className={cn(
                  "flex items-center justify-center gap-2 h-10 px-5 w-full min-w-0 font-sans text-[13px] font-semibold",
                  raisedClass('primary'),
                  isDisabled && "cursor-not-allowed"
                )}
              >
                {isPosting ? (
                  <Loader2 className="h-4 w-4 animate-spin flex-shrink-0" />
                ) : (
                  <Send className="h-4 w-4 flex-shrink-0" />
                )}
                <span className="truncate">{t('postNow')}</span>
              </Button>
            )

            if (isDisabled && disabledReason) {
              return (
                <TooltipProvider delayDuration={0}>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span className="w-full cursor-not-allowed">{button}</span>
                    </TooltipTrigger>
                    <TooltipContent side="top" className="bg-ink text-paper border-ink font-sans text-[11px]">
                      <p className="text-sm">{disabledReason}</p>
                    </TooltipContent>
                  </Tooltip>
                </TooltipProvider>
              )
            }
            return button
          })()}
        </div>
      )}

      {/* Date/Time Picker for Review Mode - hide when compose-style date picker is shown */}
      {!destinationOnly && mode === 'review' && !onPublishModeChange && editDate !== undefined && editTime !== undefined && (
        <div className={cn("flex flex-col gap-4 w-full min-w-0", isReadOnly && "opacity-50 cursor-not-allowed [&_*]:pointer-events-none")}>
          <span className="font-mono text-[10px] font-bold text-ink-muted uppercase tracking-[0.18em]">{t('chooseDateTime')}</span>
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

