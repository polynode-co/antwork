'use client'

import React from 'react'
import { useTranslations, useLocale } from 'next-intl'
import { Calendar, CheckCircle2, XCircle, FileText, CheckCheck, ArrowLeft, Sparkles, Plus, RotateCcw } from 'lucide-react'
import { ScheduledPost } from '@/types/database'
import { Button } from '@/components/ui/button'

export interface PostReviewDecision {
  postId: string
  decision: 'approve' | 'draft' | 'discard' | null
}

export type SidebarView = 'summary' | 'calendar' | 'post'

export interface CampaignPostsSidebarProps {
  posts: ScheduledPost[]
  selectedPostId: string | null
  onPostSelect: (postId: string | null) => void
  onCalendarSelect: () => void
  showCalendar?: boolean
  reviewDecisions?: Map<string, 'approve' | 'draft' | 'discard'>
  title?: string
  subtitle?: string
  // Optional props for select all functionality
  onSelectAll?: () => void
  selectedPostsCount?: number
  totalDraftPosts?: number
  // Optional back button
  onBack?: () => void
  backLabel?: string
  // Navigation support for plan page
  showNavigation?: boolean
  currentView?: SidebarView
  onViewChange?: (view: SidebarView) => void
  // Bulk operations
  onApproveAll?: () => void
  onDiscardAll?: () => void
  onClearAll?: () => void
  pendingPostsCount?: number
  postsWithDecisionsCount?: number
  // Add post button for plan page
  onAddPost?: () => void
  totalPublications?: number
}

export function CampaignPostsSidebar({
  posts,
  selectedPostId,
  onPostSelect,
  onCalendarSelect,
  showCalendar = true,
  reviewDecisions = new Map(),
  title = 'Campaign Posts',
  subtitle,
  onSelectAll,
  selectedPostsCount = 0,
  totalDraftPosts = 0,
  onBack,
  backLabel = 'Back to Campaign',
  showNavigation = false,
  currentView = 'summary',
  onViewChange,
  onApproveAll,
  onDiscardAll,
  onClearAll,
  pendingPostsCount = 0,
  postsWithDecisionsCount = 0,
  onAddPost,
  totalPublications,
}: CampaignPostsSidebarProps) {
  const locale = useLocale()
  // Determine which translation namespace to use based on title
  const isPlanPage = title === 'Campaign Plan' || title?.includes('Plan')
  const tSidebar = useTranslations(isPlanPage ? 'campaigns.plan.sidebar' : 'campaigns.review.sidebar')
  const sortedPosts = [...posts].sort((a, b) => {
    // Check if posts are planned posts (have IDs like "planned-0", "planned-1", etc.)
    const aIsPlanned = typeof a.id === 'string' && a.id.startsWith('planned-')
    const bIsPlanned = typeof b.id === 'string' && b.id.startsWith('planned-')
    
    // If both are planned posts, sort by their index (order they were added)
    if (aIsPlanned && bIsPlanned) {
      const aIndex = parseInt(a.id.split('-')[1] || '0', 10)
      const bIndex = parseInt(b.id.split('-')[1] || '0', 10)
      return aIndex - bIndex
    }
    
    // If only one is planned, planned posts come after regular posts
    if (aIsPlanned && !bIsPlanned) return 1
    if (!aIsPlanned && bIsPlanned) return -1
    
    // Both are regular posts, sort by scheduled date
    return a.scheduledFor.getTime() - b.scheduledFor.getTime()
  })

  const getPostDecision = (postId: string): 'approve' | 'draft' | 'discard' | null => {
    return reviewDecisions.get(postId) || null
  }

  const formatPostDate = (date: Date) => {
    return date.toLocaleDateString(locale, {
      month: 'short',
      day: 'numeric',
    })
  }

  const truncateText = (text: string, maxLength: number = 50) => {
    if (text.length <= maxLength) return text
    return text.slice(0, maxLength) + '...'
  }

  return (
    <div className="hidden md:flex fixed top-0 left-0 z-50 w-[20rem] h-screen bg-white border-r border-gray-300 text-palette-navy p-6 flex-col overflow-hidden">
      {/* Decorative background pattern */}
      <div className="absolute inset-0 opacity-[0.02]">
        <div className="absolute top-0 left-0 w-64 h-64 bg-palette-gold rounded-full -translate-x-1/2 -translate-y-1/2"></div>
        <div className="absolute bottom-0 right-0 w-96 h-96 bg-palette-blue rounded-full translate-x-1/3 translate-y-1/3"></div>
      </div>

      <div className="relative z-10 flex flex-col h-full min-h-0">
        {/* Back Button */}
        {onBack && (
          <div className="mb-4">
            <Button
              variant="ghost"
              size="sm"
              onClick={onBack}
              className="text-palette-navy hover:bg-gray-100 hover:text-palette-navy w-full justify-start"
            >
              <ArrowLeft className="h-4 w-4 mr-2" />
              {backLabel}
            </Button>
          </div>
        )}

        {/* Header */}
        <div className="mb-8">
          <h1 className="text-2xl font-bold mb-2 text-palette-navy">{title}</h1>
          {subtitle && (
            <p className="text-gray-600 text-sm">
              {subtitle}
            </p>
          )}
        </div>

        {/* Action Buttons */}
        {onSelectAll && (
          <div className="mb-4 flex flex-row gap-2">
            <Button
              variant="outline"
              onClick={onSelectAll}
              className={`flex-1 border-2 transition-all ${
                selectedPostsCount === totalDraftPosts && totalDraftPosts > 0
                  ? 'bg-palette-navy border-palette-navy dark:bg-palette-orange dark:border-palette-orange text-white hover:bg-palette-navy/90 dark:hover:bg-palette-orange/90'
                  : 'border-gray-300 bg-gray-50 text-palette-navy hover:bg-gray-100'
              }`}
              size="sm"
            >
              <CheckCheck className={`h-4 w-4 mr-2 ${selectedPostsCount === totalDraftPosts && totalDraftPosts > 0 ? 'text-white' : 'text-palette-navy'}`} />
              {selectedPostsCount > 0 
                ? `${selectedPostsCount} selected` 
                : 'Select All'}
            </Button>
          </div>
        )}

        {/* Add Post Button */}
        {onAddPost && (
          <div className="mb-4">
            <Button
              onClick={onAddPost}
              size="sm"
              className="w-full bg-gray-500 text-white hover:bg-gray-600 font-semibold shadow-sm hover:shadow-md transition-all"
            >
              <Plus className="h-4 w-4 mr-2" />
              {tSidebar('addPost')}
            </Button>
          </div>
        )}

        {/* Bulk Operations (for plan page) - Always visible, below Add Post */}
        {showNavigation && onApproveAll && onDiscardAll && (
          <div className="mb-4 space-y-2">
            <div className="flex gap-2 items-stretch">
              <Button
                onClick={onApproveAll}
                size="sm"
                disabled={pendingPostsCount === 0}
                className="flex-1 min-w-0 bg-green-600 hover:bg-green-700 text-white text-xs h-9 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center px-2"
              >
                <CheckCircle2 className="h-3.5 w-3.5 mr-1.5 flex-shrink-0" />
                <span className="truncate">{tSidebar('approve', { count: pendingPostsCount })}</span>
              </Button>
              <Button
                onClick={onDiscardAll}
                size="sm"
                variant="destructive"
                disabled={pendingPostsCount === 0}
                className="flex-1 min-w-0 bg-red-600 hover:bg-red-700 text-white text-xs h-9 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center px-2"
              >
                <XCircle className="h-3.5 w-3.5 mr-1.5 flex-shrink-0" />
                <span className="truncate">{tSidebar('discard', { count: pendingPostsCount })}</span>
              </Button>
            </div>
            {onClearAll && (
              <Button
                onClick={onClearAll}
                size="sm"
                disabled={postsWithDecisionsCount === 0}
                className="w-full bg-gray-600 hover:bg-gray-700 text-white text-sm h-9 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <RotateCcw className="h-4 w-4 mr-2" />
                {tSidebar('clearAll', { count: postsWithDecisionsCount })}
              </Button>
            )}
          </div>
        )}

        {/* Navigation Links (for plan page) */}
        {showNavigation && onViewChange && (
          <div className="mb-4 space-y-2">
            <div 
              onClick={() => {
                onViewChange('summary')
                onPostSelect(null)
              }}
              className={`flex items-center gap-3 transition-all rounded-lg p-2 -mx-2 cursor-pointer ${
                currentView === 'summary' && selectedPostId === null ? 'bg-gray-100' : ''
              } hover:bg-gray-50`}
            >
              <div className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold transition-all ${
                currentView === 'summary' && selectedPostId === null
                  ? 'bg-palette-navy dark:bg-palette-orange text-white' 
                  : 'bg-gray-100 text-gray-600'
              }`}>
                <Sparkles className="h-4 w-4" />
              </div>
              <div className="flex-1">
                <div className={`text-sm font-medium transition-all ${
                  currentView === 'summary' && selectedPostId === null
                    ? 'text-palette-navy' 
                    : 'text-gray-700'
                }`}>
                  {tSidebar('summary')}
                </div>
              </div>
            </div>
            {showCalendar && (
              <div 
                onClick={() => {
                  onViewChange('calendar')
                  onCalendarSelect()
                }}
                className={`flex items-center gap-3 transition-all rounded-lg p-2 -mx-2 cursor-pointer ${
                  currentView === 'calendar' && selectedPostId === null ? 'bg-gray-100' : ''
                } hover:bg-gray-50`}
              >
                <div className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold transition-all ${
                  currentView === 'calendar' && selectedPostId === null
                    ? 'bg-palette-navy dark:bg-palette-orange text-white' 
                    : 'bg-gray-100 text-gray-600'
                }`}>
                  <Calendar className="h-4 w-4" />
                </div>
                <div className="flex-1">
                  <div className={`text-sm font-medium transition-all ${
                    currentView === 'calendar' && selectedPostId === null
                      ? 'text-palette-navy' 
                      : 'text-gray-700'
                  }`}>
                    {tSidebar('calendarView')}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Calendar Entry (for review page - when navigation is not shown) */}
        {showCalendar && !showNavigation && (
          <div className="mb-4">
            <div 
              onClick={onCalendarSelect}
              className={`flex items-center gap-3 transition-all rounded-lg p-2 -mx-2 cursor-pointer ${
                selectedPostId === null ? 'bg-gray-100' : ''
              } hover:bg-gray-50`}
            >
              <div className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold transition-all ${
                selectedPostId === null
                  ? 'bg-palette-navy dark:bg-palette-orange text-white' 
                  : 'bg-gray-100 text-gray-600'
              }`}>
                <Calendar className="h-4 w-4" />
              </div>
              <div className="flex-1">
                <div className={`text-sm font-medium transition-all ${
                  selectedPostId === null
                    ? 'text-palette-navy' 
                    : 'text-gray-700'
                }`}>
                  {tSidebar('calendarView')}
                </div>
              </div>
            </div>
          </div>
        )}


        {/* Posts List */}
        <div className="flex-1 overflow-y-auto overflow-x-hidden min-h-0 sidebar-scrollbar">
          <h3 className="text-sm font-semibold mb-4 text-palette-navy">{tSidebar('posts')}</h3>
          <div className="space-y-2 pb-4">
            {/* Post Entries */}
            {sortedPosts.map((post, index) => {
              const decision = getPostDecision(post.id)
              const isSelected = selectedPostId === post.id
              const postText = post.content?.text || 'No content'
              
              return (
                <div 
                  key={post.id}
                  onClick={() => {
                    onPostSelect(post.id)
                    if (showNavigation && onViewChange) {
                      onViewChange('post')
                    }
                  }}
                  className={`flex items-center gap-2 transition-all rounded-lg p-2 -mx-2 cursor-pointer ${
                    isSelected ? 'bg-gray-100' : ''
                  } hover:bg-gray-50`}
                >
                  <div className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold transition-all flex-shrink-0 ${
                    isSelected
                      ? 'bg-palette-navy dark:bg-palette-orange text-white' 
                      : decision === 'approve'
                      ? 'bg-green-100 text-green-700'
                      : decision === 'discard'
                      ? 'bg-red-100 text-red-700'
                      : decision === 'draft'
                      ? 'bg-blue-100 text-blue-700'
                      : 'bg-gray-100 text-gray-500'
                  }`}>
                    {decision === 'approve' ? (
                      <CheckCircle2 className="h-3 w-3" />
                    ) : decision === 'discard' ? (
                      <XCircle className="h-3 w-3" />
                    ) : decision === 'draft' ? (
                      <FileText className="h-3 w-3" />
                    ) : (
                      index + 1
                    )}
                  </div>
                  <div className="flex-1 min-w-0 flex items-center gap-2 overflow-hidden">
                    <div className={`text-xs font-medium transition-all truncate flex-1 min-w-0 ${
                      isSelected
                        ? 'text-palette-navy' 
                        : 'text-gray-700'
                    }`}>
                      {truncateText(postText, 35)}
                    </div>
                    <div className="text-xs text-gray-500 flex items-center gap-1 flex-shrink-0 whitespace-nowrap">
                      <span>{formatPostDate(post.scheduledFor)}</span>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        {/* Footer Stats */}
        <div className="mt-auto pt-4 border-t border-gray-300 flex-shrink-0">
          {!showNavigation && (() => {
            const approvedCount = Array.from(reviewDecisions.values()).filter(d => d === 'approve').length
            const discardedCount = Array.from(reviewDecisions.values()).filter(d => d === 'discard').length
            const draftCount = Array.from(reviewDecisions.values()).filter(d => d === 'draft').length
            
            return (
              <div className="mb-3 space-y-2">
                <div className="flex items-center justify-between text-sm">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-green-600" />
                    <span className="text-gray-600">{tSidebar('approved')}</span>
                  </div>
                  <span className="font-semibold text-palette-navy">{approvedCount}</span>
                </div>
                <div className="flex items-center justify-between text-sm">
                  <div className="flex items-center gap-2">
                    <XCircle className="h-4 w-4 text-red-600" />
                    <span className="text-gray-600">{tSidebar('discarded')}</span>
                  </div>
                  <span className="font-semibold text-palette-navy">{discardedCount}</span>
                </div>
                <div className="flex items-center justify-between text-sm">
                  <div className="flex items-center gap-2">
                    <FileText className="h-4 w-4 text-blue-600" />
                    <span className="text-gray-600">{tSidebar('markedAsDraft')}</span>
                  </div>
                  <span className="font-semibold text-palette-navy">{draftCount}</span>
                </div>
              </div>
            )
          })()}
          <div className="flex items-center justify-between text-sm mb-2">
            <span className="text-gray-600">{tSidebar('pendingReview')}</span>
            <span className="font-semibold text-palette-navy">{Math.max(0, totalDraftPosts - reviewDecisions.size)}</span>
          </div>
          <div className="flex items-center justify-between text-sm">
            <span className="text-gray-600">{tSidebar('totalPosts')}</span>
            <span className="font-semibold text-palette-navy">{posts.length}</span>
          </div>
          {totalPublications !== undefined && (
            <div className="flex items-center justify-between text-sm mt-2">
              <span className="text-gray-600">{tSidebar('totalPublications')}</span>
              <span className="font-semibold text-palette-navy">{totalPublications}</span>
            </div>
          )}
        </div>
      </div>
      {/* Custom scrollbar styling - thin and integrated */}
      <style dangerouslySetInnerHTML={{__html: `
        .sidebar-scrollbar {
          scrollbar-width: thin;
          scrollbar-color: rgba(0, 0, 0, 0.15) transparent;
          padding-right: 0;
        }
        .sidebar-scrollbar::-webkit-scrollbar {
          width: 4px;
        }
        .sidebar-scrollbar::-webkit-scrollbar-track {
          background: transparent;
          margin-right: 0;
        }
        .sidebar-scrollbar::-webkit-scrollbar-thumb {
          background-color: rgba(0, 0, 0, 0.15);
          border-radius: 2px;
          border: none;
        }
        .sidebar-scrollbar::-webkit-scrollbar-thumb:hover {
          background-color: rgba(0, 0, 0, 0.25);
        }
      `}} />
    </div>
  )
}

