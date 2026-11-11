'use client'

import { THREAD_CHAIN_PLATFORMS } from '@/lib/platforms/common/thread-chain'
import React, { useMemo, useState } from 'react'
import type { SlackChannelChoice } from '@/components/workspace/compose/slack-channel-field'
import type { YouTubePostConfig as YoutubeConfig } from '@/lib/platforms/youtube/config'
import Image from 'next/image'
import { ComposeActions } from './compose-actions'
import { ScheduledPost, SocialAccount, UserTag } from '@/types/database'
import { getPlatformLogo, getPlatformDisplayName } from '@/lib/platform-utils'
import { useTranslations } from 'next-intl'
import type { TikTokPostConfig } from '@/lib/platforms/tiktok/creator-info'
import { ComposePreviewCard } from './compose-preview-card'
import { cn } from '@/lib/utils'
import { Eye, PanelRightClose, PanelRightOpen, Send, SlidersHorizontal } from 'lucide-react'
import { displayHandle } from '@/lib/platforms/display-handle'
import type { SuggestedTime } from '@/lib/compose/suggested-times'
import type { GoogleBusinessCtaConfig, InstagramReelConfig } from '@/hooks/use-post-editor'

import { slackDefaultChannel } from '@/lib/platforms/slack/channels'
import { FIRST_COMMENT_PLATFORMS } from '@/lib/platforms/common/first-comment'
import { googleBusinessCallToAction } from '@/lib/platforms/google-business/call-to-action'

// Platforms whose accounts have a block in ComposeActions' options panel. Every
// platform that takes a first comment has one, for that field; Google Business
// Profile for its button.
// X's option is its thread (#2722).
const OPTION_PLATFORMS = new Set(['instagram', 'pinterest', 'tiktok', 'youtube', 'slack', 'google_business', ...THREAD_CHAIN_PLATFORMS, ...FIRST_COMMENT_PLATFORMS])

// Defined outside ComposeSidebar to maintain stable component identity across renders.
// If defined inside, React treats it as a new component type on every parent render,
// which unmounts/remounts the entire preview tree and forces images to reload.
const STABLE_EMPTY_FORKED_TEXTS: Record<string, string> = {}

interface ComposeSidebarProps {
  collapsed?: boolean
  onToggleCollapse?: () => void
  /** Desktop width in px, set by dragging the left edge (`useEdgeResize`). */
  width?: number
  resizing?: boolean
  resizeHandleProps?: React.HTMLAttributes<HTMLDivElement>
  mode: 'compose' | 'review'
  displayPost: ScheduledPost | null
  draftPost: ScheduledPost | null
  editContent: string
  currentMediaUrls: string[]
  editPlatforms: string[]
  /** Per-account copy; absent key means the account follows the shared body. */
  forkedTexts?: Record<string, string>
  socialAccounts: SocialAccount[]
  selectedPlatformForView: string | undefined
  /** The account open in the editor's "Copy for" row; the preview follows it. */
  activeAccountId?: string | null
  previewTheme: 'light' | 'dark'
  onPreviewThemeChange: (theme: 'light' | 'dark') => void
  
  // Compose mode selector props
  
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
  /** Post and Schedule stay disabled while set (`ComposeActions`). */
  sendBlockedReason?: string | null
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
  onTiktokMaxDurationChange?: (accountId: string, maxSec: number | null) => void
  // Instagram Reel configuration props
  instagramReelConfigs?: Record<string, InstagramReelConfig>
  onInstagramReelConfigChange?: (accountId: string, config: InstagramReelConfig) => void
  // Instagram/Facebook Post configuration props
  instagramFacebookPostConfigs?: Record<string, { publishType?: 'timeline' | 'story' }>
  onInstagramFacebookPostConfigChange?: (accountId: string, config: { publishType?: 'timeline' | 'story' }) => void
  userTags?: UserTag[]
  onUserTagsChange?: (tags: UserTag[]) => void
  // YouTube configuration props
  youtubeConfigs?: Record<string, YoutubeConfig>
  onYoutubeConfigChange?: (accountId: string, config: YoutubeConfig) => void
  /** Slack: the channel each Slack post goes to (unset = the account's default). */
  slackChannels?: Record<string, SlackChannelChoice>
  onSlackChannelChange?: (accountId: string, channel: SlackChannelChoice) => void
  firstComments?: Record<string, string>
  onFirstCommentChange?: (accountId: string, text: string) => void
  /** X: the replies after the post, published as a thread. */
  threadParts?: Record<string, string[]>
  onThreadPartsChange?: (accountId: string, parts: string[]) => void
  googleBusinessCtas?: Record<string, GoogleBusinessCtaConfig>
  onGoogleBusinessCtaChange?: (accountId: string, config: GoogleBusinessCtaConfig) => void
  // Callback to report which platforms are in reels section (for validation)
  validationErrors?: string[]
  platformCharacterLimit?: number
  isReadOnly?: boolean
  // Mobile drawer mode
  mobileDrawerMode?: boolean
  /** Suggested times for the date picker's chips (compose only). */
  suggestedTimes?: SuggestedTime[]
  /** `?focus=schedule`: non-zero opens the date picker once. */
  datePickerOpenSignal?: number
  onDatePickerOpened?: () => void
  /**
   * `?focus=settings`: switch to the Options tab and bring this account's
   * block into view. Acknowledged through `onOptionsFocusHandled` once done.
   */
  optionsFocus?: { accountId?: string; id: number } | null
  onOptionsFocusHandled?: () => void
}

export function ComposeSidebar({
  collapsed = false,
  onToggleCollapse,
  width = 448,
  resizing = false,
  resizeHandleProps,
  mode,
  displayPost,
  draftPost,
  editContent,
  currentMediaUrls,
  editPlatforms,
  forkedTexts = STABLE_EMPTY_FORKED_TEXTS,
  socialAccounts,
  activeAccountId = null,
  previewTheme,
  onPreviewThemeChange,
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
  sendBlockedReason = null,
  // Review mode props
  reviewDecision,
  onApprove,
  onMarkAsDraft,
  onDiscard,
  onClearDecision,
  pinterestBoardIds,
  onPinterestBoardChange,
  pinterestPinTitles,
  pinterestLinks,
  onPinterestPinTitleChange,
  onPinterestLinkChange,
  tiktokConfigs,
  onTiktokConfigChange,
  onTiktokMaxDurationChange,
  instagramReelConfigs,
  onInstagramReelConfigChange,
  instagramFacebookPostConfigs,
  onInstagramFacebookPostConfigChange,
  userTags,
  onUserTagsChange,
  youtubeConfigs,
  onYoutubeConfigChange,
  slackChannels,
  onSlackChannelChange,
  firstComments,
  onFirstCommentChange,
  threadParts,
  onThreadPartsChange,
  googleBusinessCtas,
  onGoogleBusinessCtaChange,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  validationErrors = [],
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  platformCharacterLimit,
  isReadOnly = false,
  mobileDrawerMode = false,
  suggestedTimes,
  datePickerOpenSignal,
  onDatePickerOpened,
  optionsFocus,
  onOptionsFocusHandled,
}: ComposeSidebarProps) {
  const t = useTranslations('compose.sidebar')
  // No tab state: preview and schedule are one scrolling column now, so
  // there is nothing left for ?tab= or the drawer's initialTab to select.
  // Both were removed rather than left inert.

  // State to track which preview is active (scrollable) - per account

  const previewText = editContent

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

  // ── Rail tabs ──────────────────────────────────────────────────────
  // Preview and Options share the space above the pinned timing control and
  // Post button. They used to be stacked, each in its own scroll box: the
  // preview got whatever the options' 52% cap left, and with a few accounts
  // selected neither had room to show anything.
  const [railTab, setRailTab] = useState<'preview' | 'options'>('preview')
  // Options follow the account open in the editor's "Copy for" row, like the
  // preview does; on the shared copy, every selected account's.
  const optionsAccounts = useMemo(() => {
    const active = selectedAccounts.find(a => a.id === activeAccountId)
    return active ? [active] : selectedAccounts
  }, [selectedAccounts, activeAccountId])
  const optionsAccountIds = useMemo(() => optionsAccounts.map(a => a.id), [optionsAccounts])
  const hasOptions = optionsAccounts.some(a => OPTION_PLATFORMS.has(a.platform.toLowerCase()))
  const activeTab = hasOptions ? railTab : 'preview'
  // A setting the post cannot publish without, so the Options tab says so
  // from the Preview side.
  const optionsNeedAttention = optionsAccounts.some(a => {
    const platform = a.platform.toLowerCase()
    if (platform === 'tiktok') return !tiktokConfigs?.[a.id]?.privacyLevel
    if (platform === 'pinterest') return !pinterestBoardIds?.[a.id]
    // No channel of its own and no default to fall back on: cannot publish.
    if (platform === 'slack') return !slackChannels?.[a.id] && !slackDefaultChannel(a)
    // A button with no working link is refused at schedule time.
    if (platform === 'google_business') return Boolean(googleBusinessCallToAction(googleBusinessCtas?.[a.id]).problem)
    return false
  })

  // `?focus=settings`. Waits for the account to be among the selected ones:
  // a post opened from a link can arrive before the account list does.
  const railRef = React.useRef<HTMLDivElement>(null)
  React.useEffect(() => {
    if (!optionsFocus || collapsed) return
    const account =
      selectedAccounts.find(a => a.id === optionsFocus.accountId) ??
      (optionsFocus.accountId ? undefined : selectedAccounts[0])
    if (!account) return
    if (!OPTION_PLATFORMS.has(account.platform.toLowerCase())) {
      // Nothing to configure for this platform: the rail's timing control
      // and buttons are already on screen.
      onOptionsFocusHandled?.()
      return
    }
    setRailTab('options')
    // After the tab renders its panel.
    const raf = requestAnimationFrame(() => {
      const block = railRef.current?.querySelector<HTMLElement>(
        `[data-options-account="${CSS.escape(account.id)}"]`
      )
      block?.scrollIntoView({ block: 'start', behavior: 'smooth' })
      onOptionsFocusHandled?.()
    })
    return () => cancelAnimationFrame(raf)
  }, [optionsFocus, collapsed, selectedAccounts]) // eslint-disable-line react-hooks/exhaustive-deps

  // One preview at a time. Stacking one card per account turned nine selected
  // accounts into nine near-identical cards in a column 448px wide.
  // It follows the account open in the editor, so what you are typing and
  // what you are looking at are the same copy; on the shared text, the first.
  const previewAccount =
    selectedAccounts.find(a => a.id === activeAccountId) ?? selectedAccounts[0] ?? null

  // Build media types map

  // Get platform icon for display
  const getPlatformIconInfo = (platform: string) => {
    const logoPath = getPlatformLogo(platform)
    return { logoPath, displayName: getPlatformDisplayName(platform) }
  }

  // Render platform preview content with theme prop

  // Collapsed: a slim rail, not nothing. Publishing lives in this panel, so
  // the way back stays visible, and each icon reopens it where it points.
  if (collapsed && !mobileDrawerMode) {
    if (!onToggleCollapse) return null
    const reopen = (tab?: 'preview' | 'options') => {
      if (tab) setRailTab(tab)
      onToggleCollapse()
    }
    const railButton = 'flex h-9 w-9 items-center justify-center rounded-[3px] text-ink-muted hover:bg-ink/[0.04] hover:text-ink transition-colors'
    return (
      <div className="hidden md:flex fixed top-0 right-0 z-30 h-svh w-12 flex-col items-center gap-1 border-l border-[#E5E2DC] bg-[#FAF7F1] py-3.5">
        {resizeHandleProps && (
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label={t('railResize')}
            title={t('railResize')}
            {...resizeHandleProps}
            className={cn(
              'absolute inset-y-0 left-0 z-20 w-1.5 cursor-col-resize touch-none transition-colors hover:bg-flame/40',
              resizing && 'bg-flame/60'
            )}
          />
        )}
        <button type="button" onClick={() => reopen()} aria-label={t('railExpand')} title={t('railExpand')} className={railButton}>
          <PanelRightOpen className="w-4 h-4" strokeWidth={1.75} />
        </button>
        <span aria-hidden className="my-1.5 w-6 border-t border-[#E5E2DC]" />
        <button type="button" onClick={() => reopen('preview')} aria-label={t('railPreview')} title={t('railPreview')} className={railButton}>
          <Eye className="w-4 h-4" strokeWidth={1.75} />
        </button>
        {hasOptions && (
          <button type="button" onClick={() => reopen('options')} aria-label={t('railOptions')} title={t('railOptions')} className={cn(railButton, 'relative')}>
            <SlidersHorizontal className="w-4 h-4" strokeWidth={1.75} />
            {optionsNeedAttention && (
              <span aria-hidden className="absolute top-1.5 right-1.5 w-[7px] h-[7px] rounded-full bg-flame" />
            )}
          </button>
        )}
        <button
          type="button"
          onClick={() => reopen()}
          aria-label={t('railPublish')}
          title={t('railPublish')}
          className="mt-auto flex h-9 w-9 items-center justify-center rounded-[3px] bg-flame text-ink hover:bg-[#FF8A4C] transition-colors"
        >
          <Send className="w-4 h-4" strokeWidth={2} />
        </button>
      </div>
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
      <div ref={railRef} className="flex flex-col h-full w-full overflow-hidden">
        <div className="flex-shrink-0 flex items-center gap-2 px-5 py-3.5 border-b border-[#E5E2DC] bg-[#FAF7F1]">
          {/* Two plain buttons across the rail. The pill with uppercase mono
              labels and the platform names beside it read as a caption, so
              Options went unnoticed. What both panels show is the account open
              in the editor's "Copy for" row, so the header names no platform. */}
          <div
            role="tablist"
            aria-label={t('railTabsLabel')}
            className="flex flex-1 min-w-0 overflow-hidden rounded-[4px] border-[1.5px] border-ink shadow-[0_2px_0_0_theme(colors.lift)]"
          >
            {(['preview', 'options'] as const).map(tab => {
              const selected = activeTab === tab
              const unavailable = tab === 'options' && !hasOptions
              const Icon = tab === 'preview' ? Eye : SlidersHorizontal
              return (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  disabled={unavailable}
                  title={unavailable ? t('railOptionsNone') : undefined}
                  onClick={() => setRailTab(tab)}
                  className={cn(
                    'flex flex-1 items-center justify-center gap-2 px-3 py-[9px] font-sans text-[13px] font-semibold transition-colors',
                    tab === 'preview' && 'border-r-[1.5px] border-ink',
                    selected ? 'bg-flame-tint text-ink' : 'bg-paper text-ink-soft hover:bg-band hover:text-ink',
                    unavailable && 'cursor-not-allowed text-ink-faint hover:bg-paper hover:text-ink-faint'
                  )}
                >
                  <Icon className={cn('w-[14px] h-[14px]', selected ? 'text-flame' : 'text-current')} aria-hidden />
                  {tab === 'preview' ? t('railPreview') : t('railOptions')}
                  {tab === 'options' && optionsNeedAttention && (
                    <span
                      className="w-[7px] h-[7px] rounded-full bg-flame"
                      aria-label={t('railOptionsNeedAttention')}
                    />
                  )}
                </button>
              )
            })}
          </div>
          {onToggleCollapse && !mobileDrawerMode && (
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-label={t('railCollapse')}
              title={t('railCollapse')}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[3px] text-ink-muted hover:bg-ink/[0.04] hover:text-ink transition-colors"
            >
              <PanelRightClose className="w-4 h-4" strokeWidth={1.75} />
            </button>
          )}
        </div>

        <div className={cn('flex-1 overflow-hidden m-0 mt-0 p-0', activeTab !== 'preview' && 'hidden')}>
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
                <div className="flex flex-col gap-4">
                  {(() => {
                    // One preview per ACCOUNT, with no de-duping.
                    //
                    // It was one per platform, on the reasoning that two
                    // accounts on one network render an identical card. They
                    // do not: the card shows the author, so a personal profile
                    // and a company page differ even on identical copy — and
                    // collapsing them meant an account you had selected had no
                    // preview at all, under a header that named the platform
                    // and so could not tell you which one you were looking at.
                    const accountsToPreview = previewAccount ? [previewAccount] : []
                    // The rail header names the platform when there is exactly
                    // one, so labelling the card as well said "LinkedIn" twice
                    // on the screen with nothing between the two. With several,
                    // the header cannot name one and the cards have to.
                    const labelCards = selectedAccounts.length > 1

                    return accountsToPreview.map((account) => {
                      const iconInfo = getPlatformIconInfo(account.platform)

                      return (
                        <div key={account.id} className="flex flex-col gap-3">
                          {labelCards && (
                            <div className="flex items-center gap-2 px-1">
                              {iconInfo.logoPath ? (
                                <Image
                                  src={iconInfo.logoPath}
                                  alt=""
                                  width={16}
                                  height={16}
                                  className="w-4 h-4 object-contain shrink-0"
                                />
                              ) : (
                                <span className="w-4 h-4 flex items-center justify-center bg-band rounded text-[10px] font-semibold text-ink-soft shrink-0">
                                  {account.platform.charAt(0).toUpperCase()}
                                </span>
                              )}
                              <span className="font-sans text-[12.5px] font-semibold text-ink-soft">
                                {iconInfo.displayName}
                              </span>
                              {/* Which account, when the platform alone does
                                  not say. Two LinkedIn cards are otherwise
                                  distinguishable only by the avatar inside
                                  them. */}
                              {(displayHandle(account) || account.accountName) && (
                                <span className="font-mono text-[10px] text-[#8C857D] truncate">
                                  {displayHandle(account) || account.accountName}
                                </span>
                              )}
                              {forkedTexts[account.id] !== undefined && (
                                <span className="font-sans text-[11.5px] font-semibold text-flame">
                                  {t('tailored')}
                                </span>
                              )}
                            </div>
                          )}
                          {/* No frame, no ring, no click-to-scroll. All of that
                              managed scrolling inside a simulated phone feed;
                              this is a static card, so the overlay offered to
                              unlock a scroll that does not exist and the 56px
                              corner radius belonged to a handset the card is
                              no longer inside. */}
                          <ComposePreviewCard
                            post={
                              forkedTexts[account.id] === undefined
                                ? previewPost
                                : {
                                    ...previewPost,
                                    content: { ...previewPost.content, text: forkedTexts[account.id] },
                                  }
                            }
                            account={account}
                            youtubeConfig={youtubeConfigs?.[account.id]}
                            pinterestPinTitle={pinterestPinTitles?.[account.id]}
                            pinterestBoardId={pinterestBoardIds?.[account.id]}
                            slackChannelName={slackChannels?.[account.id]?.name}
                          />
                        </div>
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
        {/* The foot no longer scrolls as a whole — ComposeActions scrolls its
            options and keeps the timing control and the publish buttons
            pinned, so a tall platform panel cannot push Post now out of
            sight. This just bounds the height it gets to work within. */}
        <div
          className={cn(
            'flex flex-col overflow-hidden bg-band pl-4 pr-6 py-5',
            activeTab === 'options'
              ? 'flex-1 min-h-0'
              : 'flex-shrink-0 border-t border-[#D8D3C9]'
          )}
        >
          <div className="flex flex-col gap-6 w-full min-w-0 min-h-0 flex-1">
            <ComposeActions
              mode={mode}
              // The pickers live beside the editor now; the rail keeps the
              // per-platform options and the actions that follow them.
              hideDestinations
              optionsHidden={activeTab !== 'options'}
              optionsAccountIds={optionsAccountIds}
              suggestedTimes={suggestedTimes}
              datePickerOpenSignal={datePickerOpenSignal}
              onDatePickerOpened={onDatePickerOpened}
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
              socialAccounts={socialAccounts}
              editPlatforms={editPlatforms}
              onPlatformAdd={onPlatformAdd}
              onPlatformRemove={onPlatformRemove}
              canSelectPlatform={canSelectPlatform}
              isContentValid={isContentValid}
              platformValidations={platformValidations}
              sendBlockedReason={sendBlockedReason}
              reviewDecision={reviewDecision}
              onApprove={onApprove}
              onMarkAsDraft={onMarkAsDraft}
              onDiscard={onDiscard}
              onClearDecision={onClearDecision}
              pinterestBoardIds={pinterestBoardIds}
              onPinterestBoardChange={onPinterestBoardChange}
              pinterestPinTitles={pinterestPinTitles}
              pinterestLinks={pinterestLinks}
              onPinterestPinTitleChange={onPinterestPinTitleChange}
              onPinterestLinkChange={onPinterestLinkChange}
              tiktokConfigs={tiktokConfigs}
              onTiktokConfigChange={onTiktokConfigChange}
              onTiktokMaxDurationChange={onTiktokMaxDurationChange}
              instagramReelConfigs={instagramReelConfigs}
              onInstagramReelConfigChange={onInstagramReelConfigChange}
              instagramFacebookPostConfigs={instagramFacebookPostConfigs}
              onInstagramFacebookPostConfigChange={onInstagramFacebookPostConfigChange}
              userTags={userTags}
              onUserTagsChange={onUserTagsChange}
              mediaUrls={currentMediaUrls}
              youtubeConfigs={youtubeConfigs}
              onYoutubeConfigChange={onYoutubeConfigChange}
              slackChannels={slackChannels}
              onSlackChannelChange={onSlackChannelChange}
              firstComments={firstComments}
              onFirstCommentChange={onFirstCommentChange}
              threadParts={threadParts}
              onThreadPartsChange={onThreadPartsChange}
              googleBusinessCtas={googleBusinessCtas}
              onGoogleBusinessCtaChange={onGoogleBusinessCtaChange}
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
    <div
      className="hidden md:flex border-l border-[#E5E2DC] bg-[#FDFCF9] flex-col h-svh overflow-hidden fixed top-0 right-0"
      style={{ width }}
    >
      {resizeHandleProps && (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label={t('railResize')}
          title={t('railResize')}
          {...resizeHandleProps}
          className={cn(
            'absolute inset-y-0 left-0 z-20 w-1.5 cursor-col-resize touch-none transition-colors hover:bg-flame/40',
            resizing && 'bg-flame/60'
          )}
        />
      )}
      {tabsContent}
    </div>
  )
}

