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
import { PreviewReplies } from './post-replies'
import { cn } from '@/lib/utils'
import { CalendarClock, Eye, PanelRightClose, PanelRightOpen, SlidersHorizontal } from 'lucide-react'
import { displayHandle } from '@/lib/platforms/display-handle'
import type { SuggestedTime } from '@/lib/compose/suggested-times'
import type { GoogleBusinessCtaConfig, InstagramReelConfig } from '@/hooks/use-post-editor'

import { FIRST_COMMENT_PLATFORMS } from '@/lib/platforms/common/first-comment'
import { optionNeedsAttention } from './platform-option'
import { focusOptionsField, type OptionsFocus } from './options-field'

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
  onPublishModeChange?: (mode: 'now' | 'schedule') => void
  /** The already-on "When to publish" segment was pressed (ComposeActions). */
  onSelectedPublishModeTap?: () => void
  onScheduledDateChange?: (date: string) => void
  onScheduledTimeChange?: (time: string) => void
  onEditDateChange?: (date: string) => void
  onEditTimeChange?: (time: string) => void
  post?: ScheduledPost | null
  
  // Platform selection props
  onPlatformSelect?: (platformId: string) => void
  onPlatformRemove?: (platformOrId: string) => void
  onPlatformAdd?: (platformId: string) => void
  showAvailablePlatforms?: boolean
  onToggleAvailablePlatforms?: () => void
  canSelectPlatform?: (platform: string) => { canSelect: boolean; reason?: string }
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
  instagramFacebookPostConfigs?: Record<string, { publishType?: 'timeline' | 'story' | 'reel' }>
  onInstagramFacebookPostConfigChange?: (accountId: string, config: { publishType?: 'timeline' | 'story' | 'reel' }) => void
  userTags?: UserTag[]
  onUserTagsChange?: (tags: UserTag[]) => void
  // YouTube configuration props
  youtubeConfigs?: Record<string, YoutubeConfig>
  onYoutubeConfigChange?: (accountId: string, config: YoutubeConfig) => void
  /** Slack: the channel each Slack post goes to (unset = the account's default). */
  slackChannels?: Record<string, SlackChannelChoice>
  onSlackChannelChange?: (accountId: string, channel: SlackChannelChoice) => void
  firstComments?: Record<string, string>
  /** X: the replies after the post, published as a thread. */
  threadParts?: Record<string, string[]>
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
   * `?focus=settings`, or a blocker's fix: switch to the Options tab and
   * bring this account's block into view, focusing `field` when given.
   * Acknowledged through `onOptionsFocusHandled` once done.
   */
  optionsFocus?: OptionsFocus | null
  onOptionsFocusHandled?: () => void
  /** Opens the composer's media viewer from an image in the preview card. */
  onPreviewMediaClick?: (urls: string[], index: number) => void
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
  onPublishModeChange,
  onSelectedPublishModeTap,
  onScheduledDateChange,
  onScheduledTimeChange,
  onEditDateChange,
  onEditTimeChange,
  post,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  onPlatformSelect: _onPlatformSelect,
  onPlatformRemove,
  onPlatformAdd,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  showAvailablePlatforms: _showAvailablePlatforms = false,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  onToggleAvailablePlatforms: _onToggleAvailablePlatforms,
  canSelectPlatform,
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
  onPreviewMediaClick,
  firstComments,
  threadParts,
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
  const optionsNeedAttention = optionsAccounts.some(a =>
    optionNeedsAttention(a, { tiktokConfigs, pinterestBoardIds, slackChannels, googleBusinessCtas })
  )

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
    // After the tab renders its panel. A folded section is unfolded first,
    // and its field focused on the frame after.
    let raf = requestAnimationFrame(() => {
      const block = railRef.current?.querySelector<HTMLElement>(
        `[data-options-account="${CSS.escape(account.id)}"]`
      )
      if (!block) {
        onOptionsFocusHandled?.()
        return
      }
      const head = block.querySelector<HTMLButtonElement>(':scope > button[aria-expanded="false"]')
      if (optionsFocus.field && head) {
        head.click()
        raf = requestAnimationFrame(() => {
          focusOptionsField(block, optionsFocus.field)
          onOptionsFocusHandled?.()
        })
        return
      }
      focusOptionsField(block, optionsFocus.field)
      onOptionsFocusHandled?.()
    })
    return () => cancelAnimationFrame(raf)
  }, [optionsFocus, collapsed, selectedAccounts]) // eslint-disable-line react-hooks/exhaustive-deps

  // One preview at a time, following the account open in the editor, so
  // what you are typing and what you are looking at are the same copy; on the
  // shared text, the first. The icons above the card switch it until the
  // editor moves to another account.
  const [previewPick, setPreviewPick] = useState<string | null>(null)
  const [pickFor, setPickFor] = useState(activeAccountId)
  if (pickFor !== activeAccountId) {
    setPickFor(activeAccountId)
    setPreviewPick(null)
  }
  const previewAccount =
    selectedAccounts.find(a => a.id === previewPick) ??
    selectedAccounts.find(a => a.id === activeAccountId) ?? selectedAccounts[0] ?? null

  // Build media types map

  // Collapsed: a slim rail, not nothing. The timing control lives in this
  // panel, so the way back stays visible, and each icon reopens it where it
  // points.
  if (collapsed && !mobileDrawerMode) {
    if (!onToggleCollapse) return null
    const reopen = (tab?: 'preview' | 'options') => {
      if (tab) setRailTab(tab)
      onToggleCollapse()
    }
    const railButton = 'flex h-9 w-9 items-center justify-center rounded-[6px] text-ink-muted hover:bg-band hover:text-ink transition-colors'
    return (
      <div className="hidden md:flex relative shrink-0 h-full w-12 flex-col items-center gap-1 border-l border-rule bg-paper py-3.5">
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
        <span aria-hidden className="my-1.5 w-6 border-t border-rule" />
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
          className={cn(railButton, 'mt-auto')}
        >
          <CalendarClock className="w-4 h-4" strokeWidth={1.75} />
        </button>
      </div>
    )
  }

  // Preview | Options as text tabs across the rail head (bWrAL), and the
  // timing control pinned under both.
  const tabsContent = (
      <div ref={railRef} className="flex flex-col h-full w-full overflow-hidden">
        <div className="flex-shrink-0 flex items-end gap-5 px-5 pt-3 border-b border-rule bg-paper">
          <div role="tablist" aria-label={t('railTabsLabel')} className="flex items-end gap-5 flex-1 min-w-0">
            {(['preview', 'options'] as const).map(tab => {
              const selected = activeTab === tab
              const unavailable = tab === 'options' && !hasOptions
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
                    'flex items-center gap-1.5 pb-2.5 pt-1 -mb-px border-b-2 font-sans text-[13.5px] transition-colors',
                    selected ? 'border-ink text-ink font-semibold' : 'border-transparent text-ink-soft hover:text-ink',
                    unavailable && 'cursor-not-allowed text-ink-faint hover:text-ink-faint'
                  )}
                >
                  {tab === 'preview' ? t('railPreview') : t('railOptions')}
                  {tab === 'options' && optionsNeedAttention && (
                    <span
                      className="w-1.5 h-1.5 rounded-full bg-flame"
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
              className="mb-1.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-[6px] text-ink-muted hover:bg-band hover:text-ink transition-colors"
            >
              <PanelRightClose className="w-4 h-4" strokeWidth={1.75} />
            </button>
          )}
        </div>

        <div className={cn('flex-1 overflow-hidden m-0 mt-0 p-0', activeTab !== 'preview' && 'hidden')}>
          {displayPost && (
            <div className="h-full overflow-y-auto overflow-x-hidden px-5 py-4 pb-10 compose-sidebar-scrollbar">
              {selectedAccounts.length === 0 || !previewAccount ? (
                <div className="flex items-center justify-center h-full">
                  <div className="text-center px-6">
                    <p className="font-sans text-[14px] text-ink mb-1.5">{t('selectTargetPlatform')}</p>
                    <p className="font-sans text-[12.5px] text-ink-muted">{t('choosePlatformToPreview')}</p>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col gap-3">
                  {/* Which account's version is on show. One preview at a
                      time: it follows the account open in the editor, and
                      these switch it without moving the editor. */}
                  <div className="flex items-center gap-1.5 min-w-0">
                    {selectedAccounts.length > 1 && selectedAccounts.map(account => {
                      const logo = getPlatformLogo(account.platform)
                      const on = account.id === previewAccount.id
                      const name = `${getPlatformDisplayName(account.platform)} · ${displayHandle(account) || account.accountName || ''}`
                      return (
                        <button
                          key={account.id}
                          type="button"
                          onClick={() => setPreviewPick(account.id)}
                          aria-pressed={on}
                          aria-label={name}
                          title={name}
                          className={cn(
                            'relative flex h-8 w-8 shrink-0 items-center justify-center rounded-[6px] border transition-colors',
                            on ? 'border-ink bg-white' : 'border-transparent hover:bg-band'
                          )}
                        >
                          {logo ? (
                            <Image src={logo} alt="" width={14} height={14} className="w-3.5 h-3.5 object-contain" />
                          ) : (
                            <span className="font-sans text-[11px] font-semibold text-ink-soft">{account.platform.charAt(0).toUpperCase()}</span>
                          )}
                          {forkedTexts[account.id] !== undefined && (
                            <span aria-hidden className="absolute top-0.5 right-0.5 w-1.5 h-1.5 rounded-full bg-flame" />
                          )}
                        </button>
                      )
                    })}
                    <span className="ml-auto font-mono text-[11px] text-ink-muted truncate">
                      {[displayHandle(previewAccount) ? `@${(displayHandle(previewAccount) ?? '').replace(/^@/, '')}` : previewAccount.accountName, forkedTexts[previewAccount.id] !== undefined ? t('tailored') : null]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </div>
                  <ComposePreviewCard
                    post={
                      forkedTexts[previewAccount.id] === undefined
                        ? previewPost
                        : {
                            ...previewPost,
                            content: { ...previewPost.content, text: forkedTexts[previewAccount.id] },
                          }
                    }
                    account={previewAccount}
                    youtubeConfig={youtubeConfigs?.[previewAccount.id]}
                    pinterestPinTitle={pinterestPinTitles?.[previewAccount.id]}
                    pinterestBoardId={pinterestBoardIds?.[previewAccount.id]}
                    slackChannelName={slackChannels?.[previewAccount.id]?.name}
                    onMediaClick={onPreviewMediaClick}
                  />
                  {/* The first comment or thread replies, as they follow the post (#2992). */}
                  <PreviewReplies
                    account={previewAccount}
                    firstComment={firstComments?.[previewAccount.id]}
                    threadParts={threadParts?.[previewAccount.id]}
                  />
                </div>
              )}
            </div>
          )}
        </div>

        {/* The rail foot: the options on their tab, then "When to publish",
            pinned so a tall options panel cannot push it out of sight. */}
        <div
          className={cn(
            'flex flex-col overflow-hidden bg-paper px-5 py-5',
            activeTab === 'options'
              ? 'flex-1 min-h-0'
              : 'flex-shrink-0 border-t border-rule'
          )}
        >
          <div className="flex flex-col gap-6 w-full min-w-0 min-h-0 flex-1">
            <ComposeActions
              mode={mode}
              // The pickers live beside the editor; the rail keeps the
              // per-platform options and the timing.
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
              previewTheme={previewTheme}
              onPublishModeChange={onPublishModeChange}
              onSelectedPublishModeTap={onSelectedPublishModeTap}
              onPreviewThemeChange={onPreviewThemeChange}
              onScheduledDateChange={onScheduledDateChange}
              onScheduledTimeChange={onScheduledTimeChange}
              onEditDateChange={onEditDateChange}
              onEditTimeChange={onEditTimeChange}
              socialAccounts={socialAccounts}
              editPlatforms={editPlatforms}
              onPlatformAdd={onPlatformAdd}
              onPlatformRemove={onPlatformRemove}
              canSelectPlatform={canSelectPlatform}
              platformValidations={platformValidations}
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
      <div className="flex flex-col h-full w-full overflow-hidden bg-paper">
        {tabsContent}
      </div>
    )
  }

  return (
    <div
      className="hidden md:flex relative shrink-0 h-full border-l border-rule bg-paper flex-col overflow-hidden"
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
