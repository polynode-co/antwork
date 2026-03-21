'use client'

import React, { useMemo, useState, useEffect, useCallback } from 'react'
import Image from 'next/image'
import { Eye, Sparkles, CalendarClock } from 'lucide-react'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { ComposeActions } from './compose-actions'
import { ScheduledPost, SocialAccount } from '@/types/database'
import { rebuildTextFromChunks } from '@/lib/text-refinement'
import { TextSuggestions } from '@/lib/text-refinement'
import { XPreview, LinkedInPreview, FacebookPreview, ThreadsPreview, InstagramPreview, YouTubePreview, PinterestPreview, TikTokPreview } from '@/components/posts/previews/platform-previews'
import { MobilePhoneFrame } from '@/components/posts/previews/platform-previews/mobile-phone-frame'
import { usePreviewTheme } from '@/components/posts/previews/platform-previews/use-preview-theme'
import { detectMediaTypeFromPath } from '@/lib/platforms/client'
import { getPlatformLogo, getPlatformDisplayName } from '@/lib/platform-utils'
import { useTranslations } from 'next-intl'
import { useSearchParams } from 'next/navigation'
import { doc, updateDoc, setDoc, getFirestore } from 'firebase/firestore'
import { AgentChat } from '@/components/agent/agent-chat'
import { DatabaseService } from '@/services/database-service'

// Defined outside ComposeSidebar to maintain stable component identity across renders.
// If defined inside, React treats it as a new component type on every parent render,
// which unmounts/remounts the entire preview tree and forces images to reload.
function PreviewWrapper({
  account,
  children
}: {
  account: SocialAccount
  onToggleScrollLock: () => void
  children: (theme: 'light' | 'dark', toggleTheme: () => void) => React.ReactNode
}) {
  const { theme, toggleTheme: internalToggleTheme } = usePreviewTheme(account.platform)

  const handleToggleTheme = () => {
    internalToggleTheme()
  }

  return <>{children(theme, handleToggleTheme)}</>
}

interface ComposeSidebarProps {
  collapsed?: boolean
  onToggleCollapse?: () => void
  mode: 'compose' | 'review'
  displayPost: ScheduledPost | null
  draftPost: ScheduledPost | null
  editContent: string
  currentMediaUrls: string[]
  editPlatforms: string[]
  socialAccounts: SocialAccount[]
  selectedPlatformForView: string | undefined
  previewTheme: 'light' | 'dark'
  onPreviewThemeChange: (theme: 'light' | 'dark') => void
  textSuggestions: Map<string, TextSuggestions>
  
  // Compose mode selector props
  composeMode?: 'reels-shorts' | 'posts'
  onComposeModeChange?: (mode: 'reels-shorts' | 'posts') => void
  
  // Schedule tab props
  publishMode?: 'now' | 'schedule'
  scheduledDate?: string
  scheduledTime?: string
  editDate?: string
  editTime?: string
  isSavingDraft?: boolean
  isPosting?: boolean
  onSaveDraft?: () => void
  onPostNow?: () => void
  onSchedule?: () => void
  onPublishModeChange?: (mode: 'now' | 'schedule') => void
  onScheduledDateChange?: (date: string) => void
  onScheduledTimeChange?: (time: string) => void
  onEditDateChange?: (date: string) => void
  onEditTimeChange?: (time: string) => void
  onDateTimeUpdate?: (date: string, time: string) => void
  post?: ScheduledPost | null
  onDateTimeUpdateForPost?: (postId: string, date: string, time: string) => void
  
  // Platform selection props
  onPlatformSelect?: (platformId: string) => void
  onPlatformRemove?: (platformOrId: string) => void
  onPlatformAdd?: (platformId: string) => void
  showAvailablePlatforms?: boolean
  onToggleAvailablePlatforms?: () => void
  canSelectPlatform?: (platform: string) => { canSelect: boolean; reason?: string }
  hasPlatformTexts?: boolean
  platformTexts?: Record<string, string>
  isContentValid?: boolean
  platformValidations?: Record<string, boolean> // Per-platform validation status (accountId -> isValid)
  // Review mode props
  reviewDecision?: 'approve' | 'draft' | 'discard' | null
  onApprove?: () => void
  onMarkAsDraft?: () => void
  onDiscard?: () => void
  onClearDecision?: () => void
  // AI Chat props
  chatResetKey?: number
  workspaceId?: string
  onAcceptAISuggestion?: (text: string) => void
  onDirectTextApply?: (text: string, platforms?: string[]) => void
  onMediaUpdate?: (mediaUrls: string[]) => void
  onAcceptAllSuggestions?: (postId: string) => void
  onDiscardAllSuggestions?: (postId: string) => void
  allChunksResolved?: boolean
  // Platform optimization context for AI chat
  isPlatformOptimized?: boolean
  optimizedPlatformTexts?: Record<string, string>
  activePlatformTab?: string | null
  // Pinterest board selection props
  pinterestBoardIds?: Record<string, string>
  onPinterestBoardChange?: (accountId: string, boardId: string) => void
  // Pinterest pin title props
  pinterestPinTitles?: Record<string, string>
  onPinterestPinTitleChange?: (accountId: string, pinTitle: string) => void
  // TikTok configuration props
  tiktokConfigs?: Record<string, { privacyLevel?: string; allowComments?: boolean }>
  onTiktokConfigChange?: (accountId: string, config: { privacyLevel?: string; allowComments?: boolean }) => void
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
  // Callback to report which platforms are in reels section (for validation)
  onReelsPlatformsChange?: (platforms: string[]) => void
  // Validation context for AI chat
  validationErrors?: string[]
  platformCharacterLimit?: number
  isReadOnly?: boolean
}

export function ComposeSidebar({
  collapsed = false,
  onToggleCollapse,
  mode,
  displayPost,
  draftPost,
  editContent,
  currentMediaUrls,
  editPlatforms,
  socialAccounts,
  previewTheme,
  onPreviewThemeChange,
  textSuggestions,
  composeMode,
  onComposeModeChange,
  publishMode = 'now',
  scheduledDate,
  scheduledTime,
  editDate,
  editTime,
  isSavingDraft = false,
  isPosting = false,
  onSaveDraft,
  onPostNow,
  onSchedule,
  onPublishModeChange,
  onScheduledDateChange,
  onScheduledTimeChange,
  onEditDateChange,
  onEditTimeChange,
  onDateTimeUpdate,
  post,
  onDateTimeUpdateForPost,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  onPlatformSelect: _onPlatformSelect,
  onPlatformRemove,
  onPlatformAdd,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  showAvailablePlatforms: _showAvailablePlatforms = false,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  onToggleAvailablePlatforms: _onToggleAvailablePlatforms,
  canSelectPlatform,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  hasPlatformTexts: _hasPlatformTexts = false,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  platformTexts: _platformTexts,
  isContentValid = true,
  platformValidations = {},
  // Review mode props
  reviewDecision,
  onApprove,
  onMarkAsDraft,
  onDiscard,
  onClearDecision,
  // AI Chat props
  chatResetKey = 0,
  workspaceId, // eslint-disable-line @typescript-eslint/no-unused-vars
  onAcceptAISuggestion,
  onDirectTextApply,
  onMediaUpdate,
  onAcceptAllSuggestions,
  onDiscardAllSuggestions,
  allChunksResolved = false,
  // Platform optimization context for AI chat
  isPlatformOptimized = false,
  optimizedPlatformTexts = {},
  activePlatformTab,
  pinterestBoardIds,
  onPinterestBoardChange,
  pinterestPinTitles,
  onPinterestPinTitleChange,
  tiktokConfigs,
  onTiktokConfigChange,
  instagramReelConfigs,
  onInstagramReelConfigChange,
  instagramFacebookPostConfigs,
  onInstagramFacebookPostConfigChange,
  youtubeConfigs,
  onYoutubeConfigChange,
  xCommunityConfigs,
  onXCommunityConfigChange,
  onReelsPlatformsChange,
  // Validation context for AI chat
  validationErrors = [], // eslint-disable-line @typescript-eslint/no-unused-vars
  platformCharacterLimit, // eslint-disable-line @typescript-eslint/no-unused-vars
  isReadOnly = false,
}: ComposeSidebarProps) {
  const t = useTranslations('compose.sidebar')
  const searchParams = useSearchParams()

  // Support ?tab=ai|preview|schedule to control active tab (e.g. from guided tour)
  const tabParam = searchParams.get('tab')
  const initialTab = tabParam === 'ai' || tabParam === 'preview' ? tabParam : 'schedule'
  const [activeTab, setActiveTab] = useState(initialTab)

  // Update tab when URL param changes (e.g. tour navigation)
  useEffect(() => {
    if (tabParam === 'ai' || tabParam === 'preview') {
      setActiveTab(tabParam)
    }
  }, [tabParam])

  // State to track which preview is active (scrollable) - per account
  const [activePreviewIds, setActivePreviewIds] = useState<Set<string>>(new Set())

  // Build preview text from suggestions if available
  const postId = post?.id || draftPost?.id || 'draft-preview'
  const suggestions = textSuggestions.get(postId)

  // Backend ADK session ID — persisted to Firestore for multi-turn context
  const [composeAgentSessionId, setComposeAgentSessionId] = useState<string | null>(null)

  // Load agentSessionId from Firestore on mount / postId change
  useEffect(() => {
    if (!workspaceId || postId === 'draft-preview') return
    DatabaseService.getChatHistory(workspaceId, postId).then((hist) => {
      const sessionId = (hist as Record<string, unknown> | null)?.agentSessionId as string | undefined
      setComposeAgentSessionId(sessionId || null)
    }).catch(() => setComposeAgentSessionId(null))
  }, [workspaceId, postId])

  // Save agentSessionId to Firestore when it changes
  const handleComposeAgentSessionIdChange = useCallback((sessionId: string) => {
    setComposeAgentSessionId(sessionId)
    if (!workspaceId || postId === 'draft-preview') return
    const docId = `${workspaceId}_${postId}`
    const docRef = doc(getFirestore(), 'ai_chat_history', docId)
    updateDoc(docRef, { agentSessionId: sessionId }).catch(() => {
      // Doc may not exist yet — create with merge
      setDoc(docRef, { workspaceId, postId, agentSessionId: sessionId, messages: [], createdAt: new Date(), updatedAt: new Date() }, { merge: true }).catch(console.error)
    })
  }, [workspaceId, postId])

  // Convert activePlatformTab (account ID) to platform name for optimizedPlatformTexts lookup
  const activePlatformKey = React.useMemo(() => {
    if (!activePlatformTab) return undefined
    const account = socialAccounts.find(acc => acc.id === activePlatformTab)
    return account?.platform.toLowerCase()
  }, [activePlatformTab, socialAccounts])

  // Determine base text: use platform-specific text when optimization is enabled
  let basePreviewText = editContent
  if (isPlatformOptimized && activePlatformKey && activePlatformKey in optimizedPlatformTexts) {
    basePreviewText = optimizedPlatformTexts[activePlatformKey]
  }

  let previewText = basePreviewText
  if (suggestions && suggestions.chunks.length > 0) {
    previewText = rebuildTextFromChunks(suggestions.chunks)
  }

  // Prepare post for preview
  const previewPost = mode === 'compose' 
    ? {
        ...(draftPost || displayPost)!,
        content: {
          ...(draftPost || displayPost)!.content,
          text: previewText,
          mediaUrls: currentMediaUrls
        },
        platforms: editPlatforms as ('x' | 'linkedin' | 'facebook' | 'threads' | 'youtube' | 'instagram' | 'tiktok' | 'pinterest')[],
        platformTexts: draftPost?.platformTexts || displayPost?.platformTexts
      } as ScheduledPost
    : {
        ...displayPost!,
        content: {
          ...displayPost!.content,
          text: previewText,
          mediaUrls: currentMediaUrls
        }
      }

  // Get all accounts for selected platforms
  const selectedAccounts = useMemo(() => {
    const accountMap = new Map<string, SocialAccount>()
    
    editPlatforms.forEach(platformOrId => {
      // Check if it's an account ID
      const accountById = socialAccounts.find(acc => acc.id === platformOrId && acc.isActive)
      if (accountById) {
        accountMap.set(accountById.id, accountById)
      } else {
        // Check if it's a platform name - get all accounts for that platform
        const accountsForPlatform = socialAccounts.filter(acc => 
          acc.platform.toLowerCase() === platformOrId.toLowerCase() && acc.isActive
        )
        accountsForPlatform.forEach(account => {
          accountMap.set(account.id, account)
        })
      }
    })
    
    return Array.from(accountMap.values())
  }, [editPlatforms, socialAccounts])

  // Build media types map
  const mediaTypesMap = useMemo(() => {
    const map = new Map<string, 'image' | 'video' | 'pdf' | 'other'>()
    if (previewPost.content?.mediaUrls) {
      previewPost.content.mediaUrls.forEach(url => {
        if (url.startsWith('blob:')) {
          return
        }
        
        const pathMatch = url.match(/\/o\/(.+?)(\?|$)/) || url.match(/storage\.googleapis\.com\/(.+?)(\?|$)/)
        const path = pathMatch ? decodeURIComponent(pathMatch[1]) : url
        
        const detectedType = detectMediaTypeFromPath(path) || detectMediaTypeFromPath(url)
        
        let mediaType: 'image' | 'video' | 'pdf' | 'other' = 'other'
        if (detectedType === 'video') {
          mediaType = 'video'
        } else if (detectedType === 'image' || detectedType === 'gif') {
          mediaType = 'image'
        } else if (detectedType === 'document' || path.toLowerCase().includes('.pdf') || url.toLowerCase().includes('.pdf')) {
          mediaType = 'pdf'
        } else {
          const urlLower = url.toLowerCase()
          const pathLower = path.toLowerCase()
          
          if (urlLower.includes('video/') || 
              urlLower.includes('contenttype=video') || 
              urlLower.includes('contenttype%3dvideo') ||
              pathLower.includes('.mp4') ||
              pathLower.includes('.mov') ||
              pathLower.includes('.avi') ||
              pathLower.includes('.webm') ||
              pathLower.includes('.mkv')) {
            mediaType = 'video'
          } else if (urlLower.includes('image/') || urlLower.includes('contenttype=image') || urlLower.includes('contenttype%3dimage')) {
            mediaType = 'image'
          } else if (urlLower.includes('application/pdf') || urlLower.includes('contenttype=application/pdf') || urlLower.includes('contenttype%3dapplication%2fpdf')) {
            mediaType = 'pdf'
          }
        }
        
        map.set(url, mediaType)
      })
    }
    return map
  }, [previewPost.content?.mediaUrls])

  // Get platform icon for display
  const getPlatformIconInfo = (platform: string) => {
    const logoPath = getPlatformLogo(platform)
    return { logoPath, displayName: getPlatformDisplayName(platform) }
  }

  // Render platform preview content with theme prop
  const renderPlatformPreviewContent = (account: SocialAccount, theme: 'light' | 'dark') => {
    switch (account.platform) {
      case 'x':
        return <XPreview post={previewPost} account={account} mediaTypes={mediaTypesMap} theme={theme} />
      case 'linkedin':
        return <LinkedInPreview post={previewPost} account={account} mediaTypes={mediaTypesMap} theme={theme} />
      case 'facebook':
        return <FacebookPreview post={previewPost} account={account} mediaTypes={mediaTypesMap} theme={theme} />
      case 'threads':
        return <ThreadsPreview post={previewPost} account={account} mediaTypes={mediaTypesMap} theme={theme} />
      case 'youtube':
        return <YouTubePreview post={previewPost} account={account} mediaTypes={mediaTypesMap} theme={theme} />
      case 'pinterest':
        return <PinterestPreview post={previewPost} account={account} mediaTypes={mediaTypesMap} theme={theme} />
      case 'tiktok':
        return <TikTokPreview post={previewPost} account={account} mediaTypes={mediaTypesMap} theme={theme} />
      case 'instagram':
        return <InstagramPreview 
          post={previewPost} 
          account={account} 
          mediaTypes={mediaTypesMap}
          theme={theme}
          selectedAccounts={[]}
          onPlatformChange={() => {}}
        />
      default:
        return <div className="p-4 text-center text-gray-500 dark:text-palette-cream/70">{t('previewNotAvailable')}</div>
    }
  }

  if (collapsed) {
    return (
      <>
        {/* Rail toggle when collapsed */}
        {onToggleCollapse && (
          <button
            onClick={onToggleCollapse}
            aria-label="Toggle Sidebar"
            className="fixed top-14 right-0 z-30 w-4 h-[calc(100svh-3.5rem)] cursor-w-resize transition-all after:absolute after:inset-y-0 after:left-1/2 after:w-[2px] after:bg-gray-200 dark:after:bg-palette-cream/10 hover:after:bg-gray-400 dark:hover:after:bg-palette-cream/30 after:transition-colors"
          />
        )}
      </>
    )
  }

  return (
    <div className="w-[448px] border-l border-gray-300 dark:border-palette-cream/10 bg-white dark:bg-palette-dark flex flex-col h-[calc(100svh-3.5rem)] overflow-hidden fixed top-14 right-0" data-tour="compose-sidebar">
      {/* Rail toggle on left edge of sidebar */}
      {onToggleCollapse && (
        <button
          onClick={onToggleCollapse}
          aria-label="Toggle Sidebar"
          className="absolute top-0 left-0 z-20 w-4 h-full -translate-x-1/2 cursor-e-resize transition-all after:absolute after:inset-y-0 after:left-1/2 after:w-[2px] hover:after:bg-gray-400 dark:hover:after:bg-palette-cream/30 after:transition-colors"
        />
      )}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="flex flex-col h-full w-full overflow-hidden">
        <div className="flex-shrink-0 overflow-hidden border-b border-gray-200 dark:border-palette-cream/10">
          <TabsList className="grid grid-cols-3 bg-transparent h-auto p-0 rounded-none gap-0">
            <TabsTrigger
              value="ai"
              className="flex items-center justify-center gap-1.5 rounded-none py-3 text-[13px] font-medium transition-all border-b-2 border-transparent data-[state=active]:border-palette-orange data-[state=active]:text-palette-orange data-[state=active]:bg-transparent data-[state=active]:shadow-none text-gray-500 dark:text-palette-cream/40 hover:text-gray-700 dark:hover:text-palette-cream/60"
              data-tour="compose-ai-tab"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span className="truncate">{t('aiChat')}</span>
            </TabsTrigger>
            <TabsTrigger
              value="schedule"
              data-tour="compose-schedule-tab"
              className="flex items-center justify-center gap-1.5 rounded-none py-3 text-[13px] font-medium transition-all border-b-2 border-transparent data-[state=active]:border-palette-orange data-[state=active]:text-palette-orange data-[state=active]:bg-transparent data-[state=active]:shadow-none text-gray-500 dark:text-palette-cream/40 hover:text-gray-700 dark:hover:text-palette-cream/60"
            >
              <CalendarClock className="h-3.5 w-3.5" />
              <span className="truncate">{t('schedule')}</span>
            </TabsTrigger>
            <TabsTrigger
              value="preview"
              data-tour="compose-preview-tab"
              className="flex items-center justify-center gap-1.5 rounded-none py-3 text-[13px] font-medium transition-all border-b-2 border-transparent data-[state=active]:border-palette-orange data-[state=active]:text-palette-orange data-[state=active]:bg-transparent data-[state=active]:shadow-none text-gray-500 dark:text-palette-cream/40 hover:text-gray-700 dark:hover:text-palette-cream/60"
            >
              <Eye className="h-3.5 w-3.5" />
              <span className="truncate">{t('preview')}</span>
            </TabsTrigger>
          </TabsList>
        </div>
        
        <TabsContent value="preview" className="flex-1 overflow-hidden m-0 mt-0 p-0">
          {displayPost && (
            <div className="h-full overflow-y-auto overflow-x-hidden px-4 py-8 pb-16 compose-sidebar-scrollbar">
              {selectedAccounts.length === 0 ? (
                <div className="flex items-center justify-center h-full">
                  <div className="text-center px-6">
                    <p className="text-gray-900 dark:text-palette-cream text-lg font-medium mb-2">{t('selectTargetPlatform')}</p>
                    <p className="text-gray-500 dark:text-palette-cream/70 text-sm">{t('choosePlatformToPreview')}</p>
                  </div>
                </div>
              ) : (
                <div className="space-y-16">
                  {(() => {
                    // Deduplicate accounts by platform - show only one preview per platform
                    const uniquePlatformAccounts = selectedAccounts.reduce((acc, account) => {
                      const platformKey = account.platform.toLowerCase()
                      if (!acc.has(platformKey)) {
                        acc.set(platformKey, account)
                      }
                      return acc
                    }, new Map<string, SocialAccount>())

                    // When platform optimization is enabled:
                    // - If a specific platform tab is active, show only that platform's preview
                    // - If the base tab is active (activePlatformTab is null), show only platforms
                    //   that don't have their own optimization tab (i.e., still using base text)
                    const accountsToPreview = isPlatformOptimized
                      ? activePlatformTab
                        ? selectedAccounts.filter(acc => acc.id === activePlatformTab)
                        : Array.from(uniquePlatformAccounts.values()).filter(acc =>
                            !(acc.platform.toLowerCase() in optimizedPlatformTexts)
                          )
                      : Array.from(uniquePlatformAccounts.values())

                    return accountsToPreview.map((account, index) => {
                    const iconInfo = getPlatformIconInfo(account.platform)
                    const displayName = iconInfo.displayName
                    const isLast = index === accountsToPreview.length - 1
                    const isActive = activePreviewIds.has(account.id)
                    
                    return (
                      <PreviewWrapper 
                        key={account.id} 
                        account={account}
                        onToggleScrollLock={() => setActivePreviewIds(prev => {
                          const newSet = new Set(prev)
                          if (newSet.has(account.id)) {
                            newSet.delete(account.id)
                          } else {
                            newSet.add(account.id)
                          }
                          return newSet
                        })}
                      >
                        {(theme, toggleTheme) => (
                          <div className={`flex flex-col gap-5 ${isLast ? 'pb-8' : ''}`}>
                            <div className="flex items-center gap-2 px-2">
                              {iconInfo.logoPath ? (
                                <div className="relative w-5 h-5 flex-shrink-0">
                                  <Image
                                    src={iconInfo.logoPath}
                                    alt={account.platform}
                                    width={20}
                                    height={20}
                                    className="object-contain w-full h-full"
                                  />
                                </div>
                              ) : (
                                <div className="w-5 h-5 flex items-center justify-center bg-gray-100 dark:bg-palette-dark rounded text-xs font-semibold text-gray-600 dark:text-palette-cream/70 flex-shrink-0">
                                  {account.platform.charAt(0).toUpperCase()}
                                </div>
                              )}
                              <span className="text-sm font-bold text-gray-900 dark:text-palette-cream">
                                {displayName}
                              </span>
                            </div>
                            <div className="flex justify-center">
                              <div 
                                className={`relative transition-all duration-200 rounded-[3.5rem] ${
                                  isActive ? 'ring-4 ring-palette-orange shadow-2xl' : 'cursor-pointer hover:shadow-xl'
                                } ${!isActive ? 'no-scroll-preview' : ''}`}
                                onClick={() => setActivePreviewIds(prev => {
                                  const newSet = new Set(prev)
                                  if (newSet.has(account.id)) {
                                    newSet.delete(account.id)
                                  } else {
                                    newSet.add(account.id)
                                  }
                                  return newSet
                                })}
                              >
                                {!isActive && (
                                  <div className="absolute inset-0 flex items-center justify-center bg-black/5 dark:bg-white/5 rounded-[3.5rem] opacity-0 hover:opacity-100 transition-opacity duration-200 z-10 pointer-events-none">
                                    <div className="bg-white dark:bg-palette-dark/95 px-4 py-2 rounded-lg shadow-lg border border-gray-300 dark:border-palette-cream/10">
                                      <p className="text-sm font-medium text-gray-900 dark:text-palette-cream">{t('clickToScroll')}</p>
                                    </div>
                                  </div>
                                )}
                                {isActive && (
                                  <div className="absolute -top-3 left-1/2 -translate-x-1/2 bg-palette-orange text-white px-3 py-1 rounded-full text-xs font-medium shadow-lg z-10">
                                    {t('clickAgainToLock')}
                                  </div>
                                )}
                                {account.platform === 'instagram' ? (
                                  <div key={`${account.id}-${theme}`}>
                                    <InstagramPreview
                                      post={previewPost}
                                      account={account}
                                      mediaTypes={mediaTypesMap}
                                      theme={theme}
                                      selectedAccounts={[]}
                                      onPlatformChange={() => {}}
                                      toggleTheme={toggleTheme}
                                    />
                                  </div>
                                ) : (
                                  <div key={`${account.id}-${theme}`}>
                                    <MobilePhoneFrame
                                      currentAccount={account}
                                      selectedAccounts={[]}
                                      hideSidebar={true}
                                      hideThemeToggle={false}
                                      theme={theme}
                                      toggleTheme={toggleTheme}
                                      onPlatformChange={() => {}}
                                      post={previewPost}
                                    >
                                      {renderPlatformPreviewContent(account, theme)}
                                    </MobilePhoneFrame>
                                  </div>
                                )}
                              </div>
                            </div>
                          </div>
                        )}
                      </PreviewWrapper>
                    )
                  })
                  })()}
                </div>
              )}
            </div>
          )}
        </TabsContent>
        
        <TabsContent value="ai" className="flex-1 overflow-hidden m-0 mt-0 p-0">
          <AgentChat
            key={`${postId}-${chatResetKey}`}
            compact
            storageKeySuffix={`compose:${postId}`}
            initialAgentSessionId={composeAgentSessionId}
            onAgentSessionIdChange={handleComposeAgentSessionIdChange}
            onDraftCreated={isReadOnly ? undefined : onDirectTextApply ? (text, platforms) => {
              // If suggestions/chunks are showing, clear them first before applying new text
              if (suggestions && onAcceptAllSuggestions) {
                onAcceptAllSuggestions(postId)
              }
              // Always apply the new draft text — this ensures the editor gets the
              // text the user actually clicked "Apply" on, not a stale suggestion
              onDirectTextApply(text, platforms)
            } : undefined}
            onRefinement={isReadOnly ? undefined : onAcceptAISuggestion}
            onDiscardChanges={isReadOnly ? undefined : onDiscardAllSuggestions ? () => onDiscardAllSuggestions(postId) : undefined}
            currentEditorContent={
              isPlatformOptimized && activePlatformKey && activePlatformKey in optimizedPlatformTexts
                ? optimizedPlatformTexts[activePlatformKey]
                : editContent
            }
            activePlatformName={isPlatformOptimized && activePlatformKey ? activePlatformKey : undefined}
            onImageGenerated={isReadOnly ? undefined : onMediaUpdate ? (url) => {
              // Prevent duplicate additions
              if (!currentMediaUrls.includes(url)) {
                onMediaUpdate([...currentMediaUrls, url])
              }
            } : undefined}
            allChunksResolved={allChunksResolved}
            isReadOnly={isReadOnly}
          />
        </TabsContent>
        
        <TabsContent value="schedule" className="flex-1 overflow-y-auto overflow-x-hidden m-0 mt-0 pl-4 pr-6 py-6 compose-sidebar-scrollbar">
          <div className="flex flex-col gap-6 w-full min-w-0">
            <ComposeActions
              mode={mode}
              publishMode={publishMode}
              scheduledDate={scheduledDate}
              scheduledTime={scheduledTime}
              editDate={editDate}
              editTime={editTime}
              isSavingDraft={isSavingDraft}
              isPosting={isPosting}
              previewTheme={previewTheme}
              onSaveDraft={onSaveDraft}
              onPostNow={onPostNow}
              onSchedule={onSchedule}
              onPublishModeChange={onPublishModeChange}
              onPreviewThemeChange={onPreviewThemeChange}
              onScheduledDateChange={onScheduledDateChange}
              onScheduledTimeChange={onScheduledTimeChange}
              onEditDateChange={onEditDateChange}
              onEditTimeChange={onEditTimeChange}
              onDateTimeUpdate={post && onDateTimeUpdateForPost 
                ? (date, time) => onDateTimeUpdateForPost(post.id, date, time)
                : onDateTimeUpdate
              }
              composeMode={composeMode}
              onComposeModeChange={onComposeModeChange}
              socialAccounts={socialAccounts}
              editPlatforms={editPlatforms}
              onPlatformAdd={onPlatformAdd}
              onPlatformRemove={onPlatformRemove}
              canSelectPlatform={canSelectPlatform}
              isContentValid={isContentValid}
              platformValidations={platformValidations}
              reviewDecision={reviewDecision}
              onApprove={onApprove}
              onMarkAsDraft={onMarkAsDraft}
              onDiscard={onDiscard}
              onClearDecision={onClearDecision}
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
              onReelsPlatformsChange={onReelsPlatformsChange}
              isReadOnly={isReadOnly}
            />
          </div>
        </TabsContent>
      </Tabs>
    </div>
  )
}

