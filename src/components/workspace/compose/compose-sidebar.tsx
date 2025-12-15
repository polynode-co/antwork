'use client'

import React from 'react'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { MobilePreview } from '@/components/posts/previews/mobile-preview'
import { ComposeActions } from './compose-actions'
import { ScheduledPost, SocialAccount } from '@/types/database'
import { rebuildTextFromChunks } from '@/lib/text-refinement'
import { TextSuggestions } from '@/lib/text-refinement'

interface ComposeSidebarProps {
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
  onShowDraftSelection?: () => void
  onSaveDraft?: () => void
  onPostNow?: () => void
  onSchedule?: () => void
  onPublishModeChange?: (mode: 'now' | 'schedule') => void
  onScheduledDateChange?: (date: string) => void
  onScheduledTimeChange?: (time: string) => void
  onEditDateChange?: (date: string) => void
  onEditTimeChange?: (time: string) => void
  onDateTimeUpdate?: (date: string, time: string) => void
  isLoadingDrafts?: boolean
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
  // Review mode props
  reviewDecision?: 'approve' | 'draft' | 'discard' | null
  onApprove?: () => void
  onMarkAsDraft?: () => void
  onDiscard?: () => void
  onClearDecision?: () => void
}

export function ComposeSidebar({
  mode,
  displayPost,
  draftPost,
  editContent,
  currentMediaUrls,
  editPlatforms,
  socialAccounts,
  selectedPlatformForView,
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
  onShowDraftSelection,
  onSaveDraft,
  onPostNow,
  onSchedule,
  onPublishModeChange,
  onScheduledDateChange,
  onScheduledTimeChange,
  onEditDateChange,
  onEditTimeChange,
  onDateTimeUpdate,
  isLoadingDrafts = false,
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
  // Review mode props
  reviewDecision,
  onApprove,
  onMarkAsDraft,
  onDiscard,
  onClearDecision,
}: ComposeSidebarProps) {
  // Build preview text from suggestions if available
  const postId = post?.id || draftPost?.id || 'draft-preview'
  const suggestions = textSuggestions.get(postId)
  let previewText = editContent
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
        platforms: editPlatforms as ('x' | 'linkedin' | 'facebook' | 'threads' | 'youtube' | 'instagram' | 'reddit' | 'tiktok' | 'pinterest')[],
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

  return (
    <div className="w-[448px] border-l border-gray-200 bg-white flex flex-col h-screen overflow-hidden fixed top-0 right-0">
      <Tabs defaultValue={mode === 'compose' ? 'schedule' : 'preview'} className="flex flex-col h-full w-full overflow-hidden">
        <div className="border-b border-gray-200 px-6 pt-6 pb-4 flex-shrink-0 overflow-hidden">
          <TabsList className="w-full bg-gray-50 border border-gray-200 rounded-lg p-1 flex h-11">
            <TabsTrigger 
              value="preview" 
              className="flex-1 rounded-md px-4 py-2 text-sm font-semibold transition-all data-[state=active]:bg-white data-[state=active]:text-gray-900 data-[state=active]:shadow-sm data-[state=inactive]:text-gray-600 hover:text-gray-900"
            >
              <span className="truncate">Preview</span>
            </TabsTrigger>
            <TabsTrigger 
              value="schedule" 
              className="flex-1 rounded-md px-4 py-2 text-sm font-semibold transition-all data-[state=active]:bg-white data-[state=active]:text-gray-900 data-[state=active]:shadow-sm data-[state=inactive]:text-gray-600 hover:text-gray-900"
            >
              <span className="truncate">Schedule</span>
            </TabsTrigger>
          </TabsList>
        </div>
        
        <TabsContent value="preview" className="flex-1 overflow-hidden m-0 mt-0 p-0">
          {displayPost && (
            <div className="h-full overflow-y-auto overflow-x-hidden flex items-start justify-center pt-4 pb-4 pr-4">
              <div className="flex-shrink-0 -ml-16">
                <MobilePreview
                  post={previewPost}
                  socialAccounts={socialAccounts}
                  selectedPlatformForView={selectedPlatformForView}
                  theme={previewTheme}
                  onThemeChange={onPreviewThemeChange}
                  isVisible={true}
                  onToggleVisibility={() => {}}
                  hideCollapseButton={true}
                />
              </div>
            </div>
          )}
        </TabsContent>
        
        <TabsContent value="schedule" className="flex-1 overflow-y-auto overflow-x-hidden m-0 mt-0 pl-4 pr-6 py-6">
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
              onShowDraftSelection={onShowDraftSelection}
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
              isLoadingDrafts={isLoadingDrafts}
              composeMode={composeMode}
              onComposeModeChange={onComposeModeChange}
              socialAccounts={socialAccounts}
              editPlatforms={editPlatforms}
              onPlatformAdd={onPlatformAdd}
              onPlatformRemove={onPlatformRemove}
              canSelectPlatform={canSelectPlatform}
              isContentValid={isContentValid}
              reviewDecision={reviewDecision}
              onApprove={onApprove}
              onMarkAsDraft={onMarkAsDraft}
              onDiscard={onDiscard}
              onClearDecision={onClearDecision}
            />
          </div>
        </TabsContent>
      </Tabs>
    </div>
  )
}

