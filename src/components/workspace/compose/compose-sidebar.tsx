'use client'

import React, { useMemo, useState } from 'react'
import Image from 'next/image'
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
import type { TikTokPostConfig } from '@/lib/platforms/tiktok/creator-info'
import { getPlatformFacts } from '@/lib/automation-pages'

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
  isContentValid?: boolean
  platformValidations?: Record<string, boolean> // Per-platform validation status (accountId -> isValid)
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
  // Callback to report which platforms are in reels section (for validation)
  onReelsPlatformsChange?: (platforms: string[]) => void
  validationErrors?: string[]
  platformCharacterLimit?: number
  isReadOnly?: boolean
  // Mobile drawer mode
  mobileDrawerMode?: boolean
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
  isContentValid = true,
  platformValidations = {},
  // Review mode props
  reviewDecision,
  onApprove,
  onMarkAsDraft,
  onDiscard,
  onClearDecision,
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
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  validationErrors = [],
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  platformCharacterLimit,
  isReadOnly = false,
  mobileDrawerMode = false,
}: ComposeSidebarProps) {
  const t = useTranslations('compose.sidebar')
  // No tab state: preview and schedule are one scrolling column now, so
  // there is nothing left for ?tab= or the drawer's initialTab to select.
  // Both were removed rather than left inert.

  // State to track which preview is active (scrollable) - per account
  const [activePreviewIds, setActivePreviewIds] = useState<Set<string>>(new Set())

  // Build preview text from suggestions if available
  const postId = post?.id || draftPost?.id || 'draft-preview'
  const suggestions = textSuggestions.get(postId)

  let previewText = editContent
  if (suggestions && suggestions.chunks.length > 0) {
    previewText = rebuildTextFromChunks(suggestions.chunks)
  }

  // Prepare post for preview. Single-account: bind to the picker's selection
  // (or fall back to the loaded draft/post's accountId).
  const previewPost = mode === 'compose'
    ? {
        ...(draftPost || displayPost)!,
        content: {
          ...(draftPost || displayPost)!.content,
          text: previewText,
          mediaUrls: currentMediaUrls
        },
        accountId: editPlatforms[0] ?? (draftPost?.accountId || displayPost?.accountId),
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

  // The platform tag beside the preview label. Names come from the same table
  // the automation pages use, so "LinkedIn" and "TikTok" are not capitalised a
  // third way — but guarded: getPlatformFacts THROWS for a platform it has no
  // specs for, and a missing label is not worth taking the rail down for.
  const previewPlatformLabel = useMemo(() => {
    const names = Array.from(
      new Set(
        selectedAccounts.map((a) => {
          try {
            return getPlatformFacts(a.platform as Parameters<typeof getPlatformFacts>[0]).displayName
          } catch {
            // error-reporting: log-only — a platform with no entry in the
            // facts table has no display name to look up, and the slug is a
            // perfectly good label. Nothing failed for the user.
            return a.platform
          }
        })
      )
    )
    return names.length ? names.join(' · ') : null
  }, [selectedAccounts])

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
        return <div className="p-4 text-center text-ink-muted">{t('previewNotAvailable')}</div>
    }
  }

  if (collapsed && !mobileDrawerMode) {
    return (
      <>
        {/* Rail toggle when collapsed */}
        {onToggleCollapse && (
          <button
            onClick={onToggleCollapse}
            aria-label="Toggle Sidebar"
            className="hidden md:block fixed top-0 right-0 z-30 w-4 h-svh cursor-w-resize transition-all after:absolute after:inset-y-0 after:left-1/2 after:w-[2px] after:bg-[#E5E2DC] hover:after:bg-[#D6D2CA] after:transition-colors"
          />
        )}
      </>
    )
  }

  // One column, not two tabs.
  //
  // Preview and schedule were tabs, so the answer to "what will this look like"
  // and the answer to "when does it go out" were never on screen together — you
  // pressed Post from a panel that had the preview hidden behind it. The canvas
  // stacks them, and the rail is tall enough to hold both.
  //
  const tabsContent = (
      <div className="flex flex-col h-full w-full overflow-hidden">
        <div className="flex-shrink-0 flex items-center justify-between gap-3 px-5 py-3.5 border-b border-[#E5E2DC] bg-[#FAF7F1]">
          <span className="font-mono text-[10px] font-semibold tracking-[1.3px] uppercase text-[#8C857D]">
            {t('preview')}
          </span>
          {previewPlatformLabel && (
            <span className="font-sans text-[12px] font-semibold text-ink-soft truncate">
              {previewPlatformLabel}
            </span>
          )}
        </div>

        <div className="flex-1 overflow-hidden m-0 mt-0 p-0">
          {displayPost && (
            <div className="h-full overflow-y-auto overflow-x-hidden px-4 py-8 pb-16 compose-sidebar-scrollbar">
              {selectedAccounts.length === 0 ? (
                <div className="flex items-center justify-center h-full">
                  <div className="text-center px-6">
                    <p className="text-ink text-lg font-medium mb-2">{t('selectTargetPlatform')}</p>
                    <p className="text-ink-muted text-sm">{t('choosePlatformToPreview')}</p>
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

                    const accountsToPreview = Array.from(uniquePlatformAccounts.values())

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
                                <div className="w-5 h-5 flex items-center justify-center bg-band rounded text-xs font-semibold text-ink-soft flex-shrink-0">
                                  {account.platform.charAt(0).toUpperCase()}
                                </div>
                              )}
                              <span className="text-sm font-bold text-ink">
                                {displayName}
                              </span>
                            </div>
                            <div className="flex justify-center">
                              <div 
                                className={`relative transition-all duration-200 rounded-[3.5rem] ${
                                  isActive ? 'ring-4 ring-flame' : 'cursor-pointer hover:shadow-xl'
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
                                  <div className="absolute inset-0 flex items-center justify-center bg-black/5 rounded-[3.5rem] opacity-0 hover:opacity-100 transition-opacity duration-200 z-10 pointer-events-none">
                                    <div className="bg-paper px-4 py-2 shadow-lg border border-rule">
                                      <p className="text-sm font-medium text-ink">{t('clickToScroll')}</p>
                                    </div>
                                  </div>
                                )}
                                {isActive && (
                                  <div className="absolute -top-3 left-1/2 -translate-x-1/2 bg-flame text-white px-3 py-1 rounded-full text-xs font-medium shadow-lg z-10">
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
        </div>

        {/* The rail foot: what happens to the post. Bordered off from the
            preview above it so the actions read as a separate decision, and
            capped in height so a long options panel cannot push Post now off
            the bottom of the viewport. */}
        <div className="flex-shrink-0 max-h-[52%] overflow-y-auto overflow-x-hidden border-t border-[#D8D3C9] bg-band pl-4 pr-6 py-5 compose-sidebar-scrollbar">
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
        </div>
      </div>
  )

  // Mobile drawer mode: render sidebar content without fixed wrapper
  if (mobileDrawerMode) {
    return (
      <div className="flex flex-col h-full w-full overflow-hidden bg-[#FDFCF9]">
        {tabsContent}
      </div>
    )
  }

  return (
    <div className="hidden md:flex w-[448px] border-l border-[#E5E2DC] bg-[#FDFCF9] flex-col h-svh overflow-hidden fixed top-0 right-0">
      {/* Rail toggle on left edge of sidebar */}
      {onToggleCollapse && (
        <button
          onClick={onToggleCollapse}
          aria-label="Toggle Sidebar"
          className="absolute top-0 left-0 z-20 w-4 h-full -translate-x-1/2 cursor-e-resize transition-all after:absolute after:inset-y-0 after:left-1/2 after:w-[2px] hover:after:bg-[#D6D2CA] after:transition-colors"
        />
      )}
      {tabsContent}
    </div>
  )
}

