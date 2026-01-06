'use client'

import React from 'react'
import { Calendar, Send, Save, FileText as FileTextIcon, Loader2, CheckCircle2, XCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { DateTimePicker } from './date-time-picker'
import { ConnectedSocialAccount } from '@/components/socials/connected-social-account'
import { SocialAccount } from '@/types/database'
import { useTranslations } from 'next-intl'

interface ComposeActionsProps {
  mode: 'compose' | 'review'
  publishMode?: 'now' | 'schedule'
  scheduledDate?: string
  scheduledTime?: string
  editDate?: string
  editTime?: string
  isSavingDraft?: boolean
  isPosting?: boolean
  previewTheme: 'light' | 'dark'
  onShowDraftSelection?: () => void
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
  isLoadingDrafts?: boolean
  composeMode?: 'reels-shorts' | 'posts'
  onComposeModeChange?: (mode: 'reels-shorts' | 'posts') => void
  // Platform selection props
  socialAccounts?: SocialAccount[]
  editPlatforms?: string[]
  onPlatformAdd?: (platformId: string) => void
  onPlatformRemove?: (platformOrId: string) => void
  canSelectPlatform?: (platform: string) => { canSelect: boolean; reason?: string }
  isContentValid?: boolean
  // Review mode props
  reviewDecision?: 'approve' | 'draft' | 'discard' | null
  onApprove?: () => void
  onMarkAsDraft?: () => void
  onDiscard?: () => void
  onClearDecision?: () => void
}

export function ComposeActions({
  mode,
  publishMode = 'now',
  scheduledDate,
  scheduledTime,
  editDate,
  editTime,
  isSavingDraft = false,
  isPosting = false,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  previewTheme: _previewTheme,
  onShowDraftSelection,
  onSaveDraft,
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
  isLoadingDrafts = false,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  composeMode: _composeMode,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  onComposeModeChange: _onComposeModeChange,
  socialAccounts = [],
  editPlatforms = [],
  onPlatformAdd,
  onPlatformRemove,
  canSelectPlatform,
  isContentValid = true,
  // Review mode props
  reviewDecision,
  onApprove,
  onMarkAsDraft,
  onDiscard,
  onClearDecision,
}: ComposeActionsProps) {
  const t = useTranslations('compose.actions')
  
  // Track the last section that had a selection (to determine which section Facebook/Instagram belong to)
  const [lastSelectedSection, setLastSelectedSection] = React.useState<'post' | 'reels' | null>(null)
  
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

  const handlePlatformToggle = (accountId: string, isPostMode: boolean) => {
    // Check if account is in editPlatforms (selected anywhere)
    const isSelected = editPlatforms.includes(accountId)
    
    const account = socialAccounts.find(acc => acc.id === accountId)
    const accountPlatform = account?.platform.toLowerCase() || ''
    const isFacebookOrInstagram = ['facebook', 'instagram'].includes(accountPlatform)
    
    // Check if this account appears in both sections (Facebook/Instagram)
    const isInPostAccounts = postAccounts.some(acc => acc.id === accountId)
    const isInReelsAccounts = reelsShortsAccounts.some(acc => acc.id === accountId)
    
    // Use the computed selectedPostPlatforms and selectedReelsShortsPlatforms to determine
    // which section this account currently belongs to (if selected)
    const currentlyInPostSection = isSelected && selectedPostPlatforms.includes(accountId)
    const currentlyInReelsSection = isSelected && selectedReelsShortsPlatforms.includes(accountId)
    
    if (isSelected) {
      // If clicking in post section and account is currently in post section, remove it
      if (isPostMode && currentlyInPostSection) {
        onPlatformRemove?.(accountId)
        return
      }
      // If clicking in reels section and account is currently in reels section, remove it
      if (!isPostMode && currentlyInReelsSection) {
        onPlatformRemove?.(accountId)
        return
      }
      // If account appears in both sections and we're clicking in one section,
      // but it's currently in the other section, remove it first
      if (isFacebookOrInstagram && isInPostAccounts && isInReelsAccounts) {
        if ((isPostMode && currentlyInReelsSection) || (!isPostMode && currentlyInPostSection)) {
          // Remove it and continue to add it to current section below
          onPlatformRemove?.(accountId)
        } else {
          // Account is in current section, just toggle it
          onPlatformRemove?.(accountId)
          return
        }
      } else {
        // Account is selected but not in current section, just remove it
        onPlatformRemove?.(accountId)
        return
      }
    }
    
    // If we get here, we want to add the account to current section
    // Check if platform can be selected (Instagram is always allowed)
    const isInstagram = account?.platform.toLowerCase() === 'instagram'
    if (account && canSelectPlatform && !isInstagram) {
      const validation = canSelectPlatform(account.platform)
      if (!validation.canSelect) {
        return
      }
    }
    
    // Remove ALL selections from the opposite section to ensure mutual exclusivity
    // Selecting in one section clears the other section completely
    // IMPORTANT: Only remove accounts that are ACTUALLY in the opposite section
    // (not just accounts that appear in the opposite section's list, like Facebook/Instagram)
    if (isPostMode) {
      // Track that we're selecting in POST section
      setLastSelectedSection('post')
      // Remove only accounts that are ACTUALLY in reels section (using selectedReelsShortsPlatforms)
      selectedReelsShortsPlatforms.forEach(platformId => {
        if (editPlatforms.includes(platformId)) {
          onPlatformRemove?.(platformId)
        }
      })
    } else {
      // Track that we're selecting in REELS section
      setLastSelectedSection('reels')
      // Remove only accounts that are ACTUALLY in post section (using selectedPostPlatforms)
      selectedPostPlatforms.forEach(platformId => {
        if (editPlatforms.includes(platformId)) {
          onPlatformRemove?.(platformId)
        }
      })
    }
    
    // Add to current section
    onPlatformAdd?.(accountId)
  }
  
  // Check if accounts should be disabled based on selections in the other section
  // Use the computed selectedPostPlatforms and selectedReelsShortsPlatforms to determine
  // which section has selections, and disable the opposite section accordingly
  const arePostAccountsDisabled = React.useMemo(() => {
    // Disable post accounts if reels section has any selections
    // This includes reels-only accounts (TikTok, YouTube) or Facebook/Instagram in reels section
    return selectedReelsShortsPlatforms.length > 0
  }, [selectedReelsShortsPlatforms])
  
  const areReelsShortsAccountsDisabled = React.useMemo(() => {
    // Disable reels accounts if post section has any selections
    // This includes post-only accounts (LinkedIn, X, etc.) or Facebook/Instagram in post section
    return selectedPostPlatforms.length > 0
  }, [selectedPostPlatforms])

  return (
    <div className="flex flex-col gap-6 w-full min-w-0">
      {/* Review Actions - Only show in review mode */}
      {mode === 'review' && (
        <div className="flex flex-col gap-4 w-full min-w-0">
          <span className="text-sm font-semibold text-gray-900 dark:text-palette-cream uppercase tracking-wide">{t('reviewDecision')}</span>
          {reviewDecision ? (
            <div className="flex flex-col gap-3">
              <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-gray-50 dark:bg-[#222222]/50 border border-gray-200 dark:border-palette-cream/10">
                {reviewDecision === 'approve' && (
                  <span className="text-green-700 bg-green-100 px-3 py-1.5 rounded-full text-sm font-medium flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4" />
                    {t('markedForApproval')}
                  </span>
                )}
                {reviewDecision === 'draft' && (
                  <span className="text-blue-700 bg-blue-100 px-3 py-1.5 rounded-full text-sm font-medium flex items-center gap-2">
                    <FileTextIcon className="h-4 w-4" />
                    {t('saveAsDraft')}
                  </span>
                )}
                {reviewDecision === 'discard' && (
                  <span className="text-red-700 bg-red-100 px-3 py-1.5 rounded-full text-sm font-medium flex items-center gap-2">
                    <XCircle className="h-4 w-4" />
                    {t('markedForDiscard')}
                  </span>
                )}
                {onClearDecision && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={onClearDecision}
                    className="ml-auto h-7 px-2 text-xs hover:bg-gray-200 dark:hover:bg-[#222222]/80"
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
                  className="flex items-center justify-center gap-2 h-11 px-5 bg-red-600 hover:bg-red-700 text-white font-medium shadow-sm transition-all flex-1 min-w-0"
                >
                  <XCircle className="h-4 w-4 flex-shrink-0" />
                  <span className="truncate">{t('discard')}</span>
                </Button>
              )}
              {onMarkAsDraft && (
                <Button
                  onClick={onMarkAsDraft}
                  className="flex items-center justify-center gap-2 h-11 px-5 bg-blue-600 hover:bg-blue-700 text-white font-medium shadow-sm transition-all flex-1 min-w-0"
                >
                  <FileTextIcon className="h-4 w-4 flex-shrink-0" />
                  <span className="truncate">{t('saveAsDraft')}</span>
                </Button>
              )}
              {onApprove && (
                <Button
                  onClick={onApprove}
                  className="flex items-center justify-center gap-2 h-11 px-5 bg-green-600 hover:bg-green-700 text-white font-medium shadow-sm transition-all flex-1 min-w-0"
                >
                  <CheckCircle2 className="h-4 w-4 flex-shrink-0" />
                  <span className="truncate">{t('approve')}</span>
                </Button>
              )}
            </div>
          )}
        </div>
      )}

      {/* PUBLISH POST Section - Show in both compose and review modes */}
      {(mode === 'compose' || mode === 'review') && (
        <div className="flex flex-col gap-4 w-full min-w-0">
          <span className="text-sm font-semibold text-gray-900 dark:text-palette-cream uppercase tracking-wide">{t('publishPost')}</span>
          <div className="flex items-center gap-5 flex-wrap">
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
              
              // Check if platform can be selected (media requirements)
              // Instagram is always selectable - validation bar will warn if media is missing
              const isInstagram = account.platform.toLowerCase() === 'instagram'
              const canSelect = isInstagram 
                ? true 
                : (account && canSelectPlatform
                    ? canSelectPlatform(account.platform).canSelect
                    : true)
              
              // Disable if:
              // 1. Any accounts are selected in reels section (full mutual exclusivity), OR
              // 2. Platform cannot be selected due to media requirements (except Instagram)
              const isDisabled = (arePostAccountsDisabled && !isSelected) || !canSelect
              return (
                <div key={account.id} className="flex flex-col items-center gap-2">
                  <button
                    type="button"
                    onClick={() => !isDisabled && handlePlatformToggle(account.id, true)}
                    disabled={isDisabled}
                    className={cn(
                      "relative transition-all rounded-full p-0.5",
                      isDisabled && "opacity-30 cursor-not-allowed"
                    )}
                  >
                    <ConnectedSocialAccount
                      account={account}
                      size="sm"
                      showConnectedDate={false}
                      hideAccountInfo={true}
                      selectable={false}
                      disabled={isDisabled}
                      borderColor={isSelected ? 'border-palette-gold' : undefined}
                    />
                  </button>
                  <span className={cn(
                    "text-xs text-center max-w-[60px] truncate",
                    isDisabled ? "text-gray-400 dark:text-palette-cream/50" : "text-gray-700 dark:text-palette-cream"
                  )}>
                    {account.accountName || account.platform}
                  </span>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* PUBLISH REEL/SHORT Section - Show in both compose and review modes */}
      {(mode === 'compose' || mode === 'review') && (
        <div className="flex flex-col gap-4 w-full min-w-0">
          <span className="text-sm font-semibold text-gray-900 dark:text-palette-cream uppercase tracking-wide">{t('publishReelShort')}</span>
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
              
              // Check if platform can be selected (media requirements)
              // Instagram is always selectable - validation bar will warn if media is missing
              const isInstagram = account.platform.toLowerCase() === 'instagram'
              const canSelect = isInstagram 
                ? true 
                : (account && canSelectPlatform
                    ? canSelectPlatform(account.platform).canSelect
                    : true)
              
              // Disable if:
              // 1. Any accounts are selected in post section (full mutual exclusivity), OR
              // 2. Platform cannot be selected due to media requirements (except Instagram)
              const isDisabled = (areReelsShortsAccountsDisabled && !isSelected) || !canSelect
              return (
                <div key={account.id} className="flex flex-col items-center gap-2">
                  <button
                    type="button"
                    onClick={() => !isDisabled && handlePlatformToggle(account.id, false)}
                    disabled={isDisabled}
                    className={cn(
                      "relative transition-all rounded-full p-0.5",
                      isDisabled && "opacity-30 cursor-not-allowed"
                    )}
                  >
                    <ConnectedSocialAccount
                      account={account}
                      size="sm"
                      showConnectedDate={false}
                      hideAccountInfo={true}
                      selectable={false}
                      disabled={isDisabled}
                      borderColor={isSelected ? 'border-palette-gold' : undefined}
                    />
                  </button>
                  <span className={cn(
                    "text-xs text-center max-w-[60px] truncate",
                    isDisabled ? "text-gray-400 dark:text-palette-cream/50" : "text-gray-700 dark:text-palette-cream"
                  )}>
                    {account.accountName || account.platform}
                  </span>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* Draft Actions - Only show in compose mode */}
      {mode === 'compose' && (
        <div className="flex flex-row gap-3 w-full min-w-0">
          {/* Load Draft Button */}
          {onShowDraftSelection && (
            <Button
              variant="outline"
              onClick={onShowDraftSelection}
              className="flex items-center justify-start gap-2 h-11 px-5 border border-gray-300 dark:border-palette-cream/10 bg-white dark:bg-[#222222] text-gray-700 dark:text-palette-cream hover:bg-gray-50 dark:hover:bg-[#222222]/80 hover:border-gray-400 dark:hover:border-palette-cream/20 shadow-sm font-medium flex-1 min-w-0"
              disabled={isLoadingDrafts}
            >
              <FileTextIcon className="h-4 w-4 flex-shrink-0" />
              <span className="truncate flex-1 min-w-0 text-left">{isLoadingDrafts ? t('loading') : t('loadDraft')}</span>
            </Button>
          )}

          {/* Save Draft Button */}
          {onSaveDraft && (
            <Button
              variant="outline"
              onClick={onSaveDraft}
              disabled={isSavingDraft}
              className="flex items-center justify-start gap-2 h-11 px-5 border border-gray-300 dark:border-palette-cream/10 bg-white dark:bg-[#222222] text-gray-700 dark:text-palette-cream hover:bg-gray-50 dark:hover:bg-[#222222]/80 hover:border-gray-400 dark:hover:border-palette-cream/20 shadow-sm font-medium flex-1 min-w-0"
            >
              {isSavingDraft ? (
                <Loader2 className="h-4 w-4 animate-spin flex-shrink-0" />
              ) : (
                <Save className="h-4 w-4 flex-shrink-0" />
              )}
              <span className="truncate flex-1 min-w-0 text-left">{t('saveDraft')}</span>
            </Button>
          )}
        </div>
      )}

      {/* Schedule Actions - Only show in compose mode */}
      {mode === 'compose' && (
        <div className="flex flex-col gap-4 w-full min-w-0">
          {/* Publish Mode Toggle */}
          {onPublishModeChange && (
            <div className="flex items-center gap-1 border border-gray-300 dark:border-palette-cream/10 rounded-md p-1 bg-gray-100 dark:bg-[#222222]/50 w-full min-w-0 -mr-1">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => onPublishModeChange('schedule')}
                className={cn(
                  "h-9 px-3 text-sm font-medium transition-all flex-1 min-w-0 rounded-md",
                  publishMode === 'schedule' 
                    ? "bg-white dark:bg-[#222222] text-gray-900 dark:text-palette-cream font-semibold border border-gray-300 dark:border-palette-cream/10 shadow-sm" 
                    : "bg-transparent text-gray-500 dark:text-palette-cream/70 hover:text-gray-700 dark:hover:text-palette-cream hover:bg-gray-50 dark:hover:bg-[#222222]/80"
                )}
              >
                <span className="truncate">{t('schedule')}</span>
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => onPublishModeChange('now')}
                className={cn(
                  "h-9 px-3 text-sm font-medium transition-all flex-1 min-w-0 rounded-md",
                  publishMode === 'now' 
                    ? "bg-white dark:bg-[#222222] text-gray-900 dark:text-palette-cream font-semibold border border-gray-300 dark:border-palette-cream/10 shadow-sm" 
                    : "bg-transparent text-gray-500 dark:text-palette-cream/70 hover:text-gray-700 dark:hover:text-palette-cream hover:bg-gray-50 dark:hover:bg-[#222222]/80"
                )}
              >
                <span className="truncate">{t('now')}</span>
              </Button>
            </div>
          )}

          {/* Date and Time Picker - Only visible when Schedule mode is selected */}
          {publishMode === 'schedule' && scheduledDate !== undefined && scheduledTime !== undefined && (
            <div className="w-full min-w-0">
              <DateTimePicker
                date={scheduledDate}
                time={scheduledTime}
                onDateChange={(date) => onScheduledDateChange?.(date)}
                onTimeChange={(time) => onScheduledTimeChange?.(time)}
                mode="compose"
              />
            </div>
          )}

          {/* Schedule Button */}
          {onSchedule && publishMode === 'schedule' && (
            <Button
              onClick={onSchedule}
              disabled={!scheduledDate || !scheduledTime || isSavingDraft || !isContentValid}
              className="flex items-center justify-center gap-2 h-11 px-5 bg-black dark:bg-foreground hover:bg-gray-900 dark:hover:bg-foreground/90 text-white dark:text-background font-medium shadow-sm transition-all w-full min-w-0 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Calendar className="h-4 w-4 flex-shrink-0" />
              <span className="truncate">{t('schedule')}</span>
            </Button>
          )}

          {/* Post Now Button */}
          {onPostNow && publishMode === 'now' && (
            <Button
              onClick={onPostNow}
              disabled={isPosting || isSavingDraft || !isContentValid}
              className="flex items-center justify-center gap-2 h-11 px-5 bg-black dark:bg-foreground hover:bg-gray-900 dark:hover:bg-foreground/90 text-white dark:text-background font-medium shadow-sm transition-all w-full min-w-0 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isPosting ? (
                <Loader2 className="h-4 w-4 animate-spin flex-shrink-0" />
              ) : (
                <Send className="h-4 w-4 flex-shrink-0" />
              )}
              <span className="truncate">{t('postNow')}</span>
            </Button>
          )}
        </div>
      )}

      {/* Date/Time Picker for Review Mode */}
      {mode === 'review' && editDate !== undefined && editTime !== undefined && (
        <div className="flex flex-col gap-4 w-full min-w-0">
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

