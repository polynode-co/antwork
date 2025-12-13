'use client'

import React from 'react'
import { Calendar, Send, Save, FileText as FileTextIcon, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { DateTimePicker } from './date-time-picker'
import { ConnectedSocialAccount } from '@/components/socials/connected-social-account'
import { SocialAccount } from '@/types/database'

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
  composeMode,
  onComposeModeChange,
  socialAccounts = [],
  editPlatforms = [],
  onPlatformAdd,
  onPlatformRemove,
  canSelectPlatform,
}: ComposeActionsProps) {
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
    
    if (isSelected) {
      // If clicking in post section and account is in post accounts, remove it
      if (isPostMode && isInPostAccounts) {
        onPlatformRemove?.(accountId)
        return
      }
      // If clicking in reels section and account is in reels accounts, remove it
      if (!isPostMode && isInReelsAccounts) {
        onPlatformRemove?.(accountId)
        return
      }
      // If account appears in both sections and we're clicking in one section,
      // it means it was selected in the other section, so remove it first
      if (isFacebookOrInstagram && isInPostAccounts && isInReelsAccounts) {
        // Remove it and continue to add it to current section below
        onPlatformRemove?.(accountId)
      } else {
        // Account is selected but not in current section, just remove it
        onPlatformRemove?.(accountId)
        return
      }
    }
    
    // If we get here, we want to add the account to current section
    // Check if platform can be selected
    if (account && canSelectPlatform) {
      const validation = canSelectPlatform(account.platform)
      if (!validation.canSelect) {
        return
      }
    }
    
    // Remove ALL selections from the opposite section to ensure mutual exclusivity
    // Selecting in one section clears the other section completely
    if (isPostMode) {
      // Track that we're selecting in POST section
      setLastSelectedSection('post')
      // Remove ALL accounts from reels section
      reelsShortsAccounts.forEach(reelsAccount => {
        if (editPlatforms.includes(reelsAccount.id)) {
          onPlatformRemove?.(reelsAccount.id)
        }
      })
    } else {
      // Track that we're selecting in REELS section
      setLastSelectedSection('reels')
      // Remove ALL accounts from post section
      postAccounts.forEach(postAccount => {
        if (editPlatforms.includes(postAccount.id)) {
          onPlatformRemove?.(postAccount.id)
        }
      })
    }
    
    // Add to current section
    onPlatformAdd?.(accountId)
  }
  
  // Check if accounts should be disabled based on selections in the other section
  // We check if any accounts that appear ONLY in the other section are selected
  // Check if accounts in a section should be disabled based on selections in the opposite section
  // Full mutual exclusivity: any selection in one section disables all accounts in the other section
  const arePostAccountsDisabled = React.useMemo(() => {
    // Disable post accounts if ANY account from reels section is selected
    return reelsShortsAccounts.some(reelsAccount => editPlatforms.includes(reelsAccount.id))
  }, [editPlatforms, reelsShortsAccounts])
  
  const areReelsShortsAccountsDisabled = React.useMemo(() => {
    // Disable reels accounts if ANY account from post section is selected
    return postAccounts.some(postAccount => editPlatforms.includes(postAccount.id))
  }, [editPlatforms, postAccounts])

  return (
    <div className="flex flex-col gap-4 w-full min-w-0">
      {/* PUBLISH POST Section */}
      <div className="flex flex-col gap-3 w-full min-w-0">
        <span className="text-sm font-semibold text-gray-900 uppercase tracking-wide">Publish Post</span>
        <div className="flex items-center gap-3 flex-wrap">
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
            const canSelect = account && canSelectPlatform
              ? canSelectPlatform(account.platform).canSelect
              : true
            
            // Disable if:
            // 1. Any accounts are selected in reels section (full mutual exclusivity), OR
            // 2. Platform cannot be selected due to media requirements
            const isDisabled = (arePostAccountsDisabled && !isSelected) || !canSelect
            return (
              <div key={account.id} className="flex flex-col items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => !isDisabled && handlePlatformToggle(account.id, true)}
                  disabled={isDisabled}
                  className={cn(
                    "relative transition-all rounded-full p-0.5",
                    isSelected && "ring-2 ring-palette-gold ring-offset-2",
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
                  isDisabled ? "text-gray-400" : "text-gray-700"
                )}>
                  {account.accountName || account.platform}
                </span>
              </div>
            )
          })}
        </div>
      </div>

      {/* PUBLISH REEL/SHORT Section */}
      <div className="flex flex-col gap-3 w-full min-w-0">
        <span className="text-sm font-semibold text-gray-900 uppercase tracking-wide">Publish Reel/Short</span>
        <div className="flex items-center gap-3 flex-wrap">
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
            const canSelect = account && canSelectPlatform
              ? canSelectPlatform(account.platform).canSelect
              : true
            
            // Disable if:
            // 1. Any accounts are selected in post section (full mutual exclusivity), OR
            // 2. Platform cannot be selected due to media requirements
            const isDisabled = (areReelsShortsAccountsDisabled && !isSelected) || !canSelect
            return (
              <div key={account.id} className="flex flex-col items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => !isDisabled && handlePlatformToggle(account.id, false)}
                  disabled={isDisabled}
                  className={cn(
                    "relative transition-all rounded-full p-0.5",
                    isSelected && "ring-2 ring-palette-gold ring-offset-2",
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
                  isDisabled ? "text-gray-400" : "text-gray-700"
                )}>
                  {account.accountName || account.platform}
                </span>
              </div>
            )
          })}
        </div>
      </div>

      {/* Not scheduled button */}
      {publishMode === 'now' && (
        <Button
          variant="outline"
          className="w-full border border-gray-300 bg-gray-50 text-gray-700 hover:bg-gray-100 font-medium"
          disabled
        >
          Not scheduled
        </Button>
      )}
      
      <div className="flex flex-col gap-3 w-full min-w-0">
        {/* Load Draft Button */}
        {onShowDraftSelection && (
          <Button
            variant="outline"
            onClick={onShowDraftSelection}
            className="flex items-center justify-start gap-2 h-10 px-4 border border-gray-300 bg-white text-gray-700 hover:bg-gray-50 hover:border-gray-400 shadow-sm font-medium w-full min-w-0"
            disabled={isLoadingDrafts}
          >
            <FileTextIcon className="h-4 w-4 flex-shrink-0" />
            <span className="truncate flex-1 min-w-0 text-left">{isLoadingDrafts ? 'Loading...' : 'Load Draft'}</span>
          </Button>
        )}

        {/* Save Draft Button */}
        {onSaveDraft && (
          <Button
            variant="outline"
            onClick={onSaveDraft}
            disabled={isSavingDraft}
            className="flex items-center justify-start gap-2 h-10 px-4 border border-gray-300 bg-white text-gray-700 hover:bg-gray-50 hover:border-gray-400 shadow-sm font-medium w-full min-w-0"
          >
            {isSavingDraft ? (
              <Loader2 className="h-4 w-4 animate-spin flex-shrink-0" />
            ) : (
              <Save className="h-4 w-4 flex-shrink-0" />
            )}
            <span className="truncate flex-1 min-w-0 text-left">Save Draft</span>
          </Button>
        )}

        {/* Date and Time Picker - Always visible */}
        {mode === 'compose' && publishMode === 'schedule' && scheduledDate !== undefined && scheduledTime !== undefined && (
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
        {mode === 'review' && editDate !== undefined && editTime !== undefined && (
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
        )}
      </div>

      <div className="flex flex-col gap-3 w-full min-w-0">
        {/* Publish Mode Toggle */}
        {onPublishModeChange && (
          <div className="flex items-center gap-1 border border-gray-300 rounded-md p-1 bg-white shadow-sm w-full min-w-0 -mr-1">
            <Button
              variant={publishMode === 'now' ? 'default' : 'ghost'}
              size="sm"
              onClick={() => onPublishModeChange('now')}
              className={cn(
                "h-9 px-3 text-sm font-medium transition-all flex-1 min-w-0",
                publishMode === 'now' 
                  ? "bg-palette-navy hover:bg-palette-navy/90 text-white shadow-sm" 
                  : "text-gray-700 hover:bg-gray-50"
              )}
            >
              <span className="truncate">Now</span>
            </Button>
            <Button
              variant={publishMode === 'schedule' ? 'default' : 'ghost'}
              size="sm"
              onClick={() => onPublishModeChange('schedule')}
              className={cn(
                "h-9 px-3 text-sm font-medium transition-all flex-1 min-w-0",
                publishMode === 'schedule' 
                  ? "bg-blue-600 hover:bg-blue-700 text-white shadow-sm" 
                  : "text-gray-700 hover:bg-gray-50"
              )}
            >
              <span className="truncate">Schedule</span>
            </Button>
          </div>
        )}

        {/* Schedule Button */}
        {onSchedule && publishMode === 'schedule' && (
          <Button
            onClick={onSchedule}
            disabled={!scheduledDate || !scheduledTime || isSavingDraft}
            className="flex items-center justify-center gap-2 h-10 px-4 bg-blue-600 hover:bg-blue-700 text-white font-medium shadow-sm transition-all w-full min-w-0"
          >
            <Calendar className="h-4 w-4 flex-shrink-0" />
            <span className="truncate">Schedule</span>
          </Button>
        )}

        {/* Post Now Button */}
        {onPostNow && publishMode === 'now' && (
          <Button
            onClick={onPostNow}
            disabled={isPosting || isSavingDraft}
            className="flex items-center justify-center gap-2 h-10 px-4 bg-palette-gold hover:bg-palette-gold/90 text-white font-medium shadow-sm transition-all w-full min-w-0"
          >
            {isPosting ? (
              <Loader2 className="h-4 w-4 animate-spin flex-shrink-0" />
            ) : (
              <Send className="h-4 w-4 flex-shrink-0" />
            )}
            <span className="truncate">Post Now</span>
          </Button>
        )}

      </div>
    </div>
  )
}

