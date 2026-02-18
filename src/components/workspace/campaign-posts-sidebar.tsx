'use client'

import React from 'react'
import { useTranslations, useLocale } from 'next-intl'
import { Calendar, CheckCircle2, XCircle, FileText, CheckCheck, ArrowLeft, Sparkles, Plus, RotateCcw, MoreHorizontal, Trash2 } from 'lucide-react'
import { ScheduledPost } from '@/types/database'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'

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
  // Delete post
  onDeletePost?: (postId: string) => void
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
  onDeletePost,
  totalPublications,
}: CampaignPostsSidebarProps) {
  const locale = useLocale()
  // Determine which translation namespace to use based on title
  const tSidebar = useTranslations('campaigns.review.sidebar')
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
    <div className="hidden md:flex fixed top-[3.5rem] left-0 z-40 w-[20rem] h-[calc(100vh-3.5rem)] bg-sidebar border-r border-gray-200 dark:border-sidebar-border text-sidebar-foreground p-6 flex-col overflow-hidden">
      {/* Decorative background pattern */}
      <div className="absolute inset-0 opacity-[0.02] dark:opacity-[0.05]">
        <div className="absolute top-0 left-0 w-64 h-64 bg-palette-orange rounded-full -translate-x-1/2 -translate-y-1/2"></div>
        <div className="absolute bottom-0 right-0 w-96 h-96 bg-palette-orange rounded-full translate-x-1/3 translate-y-1/3"></div>
      </div>

      <div className="relative z-10 flex flex-col h-full min-h-0">
        {/* Back Button */}
        {onBack && (
          <div className="mb-4">
            <Button
              variant="ghost"
              size="sm"
              onClick={onBack}
              className="text-sidebar-foreground hover:bg-gray-100 dark:hover:bg-black/5 hover:shadow-sm w-full justify-start"
            >
              <ArrowLeft className="h-4 w-4 mr-2" />
              {backLabel}
            </Button>
          </div>
        )}

        {/* Header */}
        <div className="mb-8">
          <h1 className="text-2xl font-bold mb-2 text-sidebar-foreground">{title}</h1>
          {subtitle && (
            <p className="text-sidebar-foreground/70 text-sm">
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
                  ? 'bg-sidebar-primary border-sidebar-primary text-sidebar-primary-foreground hover:bg-sidebar-primary/90'
                  : 'border-sidebar-border bg-background text-sidebar-foreground hover:bg-black/5'
              }`}
              size="sm"
            >
              <CheckCheck className={`h-4 w-4 mr-2 ${selectedPostsCount === totalDraftPosts && totalDraftPosts > 0 ? 'text-sidebar-primary-foreground' : 'text-sidebar-foreground'}`} />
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
              className="w-full bg-palette-dark dark:bg-palette-orange text-white hover:bg-palette-dark dark:hover:bg-palette-orange font-semibold shadow-sm transition-all"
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
                className="flex-1 min-w-0 bg-green-600 hover:bg-green-600 text-white text-xs h-9 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center px-2 shadow-none"
              >
                <CheckCircle2 className="h-3.5 w-3.5 mr-1.5 flex-shrink-0" />
                <span className="truncate">{tSidebar('approve', { count: pendingPostsCount })}</span>
              </Button>
              <Button
                onClick={onDiscardAll}
                size="sm"
                disabled={pendingPostsCount === 0}
                className="flex-1 min-w-0 bg-red-600 hover:bg-red-600 text-white text-xs h-9 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center px-2 shadow-none"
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
                className="w-full bg-gray-600 hover:bg-gray-600 text-white text-sm h-9 disabled:opacity-50 disabled:cursor-not-allowed shadow-none"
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
                currentView === 'summary' && selectedPostId === null ? 'bg-black/10' : ''
              } hover:bg-black/5 hover:shadow-sm`}
            >
              <div className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold transition-all ${
                currentView === 'summary' && selectedPostId === null
                  ? 'bg-sidebar-primary text-sidebar-primary-foreground'
                  : 'bg-palette-dark dark:bg-palette-orange/20 text-white dark:text-palette-orange'
              }`}>
                <Sparkles className="h-4 w-4" />
              </div>
              <div className="flex-1">
                <div className={`text-sm font-medium transition-all ${
                  currentView === 'summary' && selectedPostId === null
                    ? 'text-sidebar-foreground font-semibold' 
                    : 'text-sidebar-foreground'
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
                  currentView === 'calendar' && selectedPostId === null ? 'bg-black/10' : ''
                } hover:bg-black/5 hover:shadow-sm`}
              >
                <div className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold transition-all ${
                  currentView === 'calendar' && selectedPostId === null
                    ? 'bg-sidebar-primary text-sidebar-primary-foreground'
                    : 'bg-palette-dark dark:bg-palette-orange/20 text-white dark:text-palette-orange'
                }`}>
                  <Calendar className="h-4 w-4" />
                </div>
                <div className="flex-1">
                  <div className={`text-sm font-medium transition-all ${
                    currentView === 'calendar' && selectedPostId === null
                      ? 'text-sidebar-foreground font-semibold' 
                      : 'text-sidebar-foreground'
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
                selectedPostId === null ? 'bg-black/10' : ''
              } hover:bg-black/5 hover:shadow-sm`}
            >
              <div className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold transition-all ${
                selectedPostId === null
                  ? 'bg-sidebar-primary text-sidebar-primary-foreground'
                  : 'bg-palette-dark dark:bg-palette-orange/20 text-white dark:text-palette-orange'
              }`}>
                <Calendar className="h-4 w-4" />
              </div>
              <div className="flex-1">
                <div className={`text-sm font-medium transition-all ${
                  selectedPostId === null
                    ? 'text-sidebar-foreground font-semibold' 
                    : 'text-sidebar-foreground'
                }`}>
                  {tSidebar('calendarView')}
                </div>
              </div>
            </div>
          </div>
        )}


        {/* Posts List */}
        <div className="flex-1 overflow-y-auto overflow-x-hidden min-h-0 sidebar-scrollbar">
          <h3 className="text-sm font-semibold mb-4 text-sidebar-foreground">{tSidebar('posts')}</h3>
          <div className="space-y-1 pb-4 -mx-1">
            {/* Post Entries */}
            {sortedPosts.map((post, index) => {
              const decision = getPostDecision(post.id)
              const isSelected = selectedPostId === post.id
              // Use postFocus if available, otherwise fall back to content text
              const displayText = post.postFocus || post.content?.text || 'No content'
              
              return (
                <div 
                  key={post.id}
                  onClick={() => {
                    onPostSelect(post.id)
                    if (showNavigation && onViewChange) {
                      onViewChange('post')
                    }
                  }}
                  className={`group flex items-center gap-2 transition-all duration-200 rounded-xl px-3 py-2 cursor-pointer ${
                    isSelected ? 'bg-black/10' : ''
                  } hover:bg-black/[0.07] hover:shadow-sm`}
                >
                  <div className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold transition-all duration-200 flex-shrink-0 group-hover:scale-110 group-hover:shadow-md ${
                    isSelected
                      ? 'bg-sidebar-primary text-sidebar-primary-foreground'
                      : decision === 'approve'
                      ? 'bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400'
                      : decision === 'discard'
                      ? 'bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-400'
                      : decision === 'draft'
                      ? 'bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-400'
                      : 'bg-palette-dark dark:bg-palette-orange/20 text-white dark:text-palette-orange'
                  }`}>
                    {decision === 'approve' ? (
                      <CheckCircle2 className="h-3 w-3" />
                    ) : decision === 'discard' ? (
                      <XCircle className="h-3 w-3" />
                    ) : decision === 'draft' ? (
                      <FileText className="h-3 w-3" />
                    ) : (
                      post.planPostNumber ?? index + 1
                    )}
                  </div>
                  <div className="flex-1 min-w-0 flex items-center gap-2 overflow-hidden">
                    <div className={`text-xs font-medium transition-all duration-200 truncate flex-1 min-w-0 group-hover:text-sidebar-foreground ${
                      isSelected
                        ? 'text-sidebar-foreground font-semibold'
                        : 'text-sidebar-foreground/80'
                    }`}>
                      {truncateText(displayText, 50)}
                    </div>
                    <div className="text-xs text-sidebar-foreground/50 group-hover:text-sidebar-foreground/70 transition-all duration-200 flex items-center gap-1 flex-shrink-0 whitespace-nowrap">
                      <span>{formatPostDate(post.scheduledFor)}</span>
                    </div>
                  </div>
                  {onDeletePost && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <button
                          onClick={(e) => e.stopPropagation()}
                          className="opacity-0 group-hover:opacity-100 transition-opacity duration-150 p-1 rounded-md hover:bg-black/10 flex-shrink-0"
                        >
                          <MoreHorizontal className="h-3.5 w-3.5 text-sidebar-foreground/60" />
                        </button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent side="bottom" align="start" sideOffset={4} className="z-[60] w-40">
                        <DropdownMenuItem
                          onClick={(e) => {
                            e.stopPropagation()
                            onDeletePost(post.id)
                          }}
                          className="text-red-600 dark:text-red-400 focus:text-red-600 dark:focus:text-red-400"
                        >
                          <Trash2 className="h-3.5 w-3.5 mr-2" />
                          {tSidebar('deletePost')}
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </div>
              )
            })}
          </div>
        </div>

        {/* Footer Stats — only show when there are review decisions or navigation (plan/review pages) */}
        {(showNavigation || reviewDecisions.size > 0 || totalDraftPosts > 0) && (
          <div className="mt-auto pt-4 border-t border-gray-200 dark:border-sidebar-border flex-shrink-0" style={{ borderTopWidth: '0.5px' }}>
            {!showNavigation && (() => {
              const approvedCount = Array.from(reviewDecisions.values()).filter(d => d === 'approve').length
              const discardedCount = Array.from(reviewDecisions.values()).filter(d => d === 'discard').length
              const draftCount = Array.from(reviewDecisions.values()).filter(d => d === 'draft').length

              return (
                <div className="mb-3 space-y-2">
                  <div className="flex items-center justify-between text-sm">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="h-4 w-4 text-green-600" />
                      <span className="text-sidebar-foreground/70">{tSidebar('approved')}</span>
                    </div>
                    <span className="font-semibold text-sidebar-foreground">{approvedCount}</span>
                  </div>
                  <div className="flex items-center justify-between text-sm">
                    <div className="flex items-center gap-2">
                      <XCircle className="h-4 w-4 text-red-600 dark:text-red-400" />
                      <span className="text-sidebar-foreground/70">{tSidebar('discarded')}</span>
                    </div>
                    <span className="font-semibold text-sidebar-foreground">{discardedCount}</span>
                  </div>
                  <div className="flex items-center justify-between text-sm">
                    <div className="flex items-center gap-2">
                      <FileText className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                      <span className="text-sidebar-foreground/70">{tSidebar('markedAsDraft')}</span>
                    </div>
                    <span className="font-semibold text-sidebar-foreground">{draftCount}</span>
                  </div>
                </div>
              )
            })()}
            <div className="flex items-center justify-between text-sm mb-2">
              <span className="text-sidebar-foreground/70">{tSidebar('pendingReview')}</span>
              <span className="font-semibold text-sidebar-foreground">{Math.max(0, totalDraftPosts - reviewDecisions.size)}</span>
            </div>
            <div className="flex items-center justify-between text-sm">
              <span className="text-sidebar-foreground/70">{tSidebar('totalPosts')}</span>
              <span className="font-semibold text-sidebar-foreground">{posts.length}</span>
            </div>
            {totalPublications !== undefined && (
              <div className="flex items-center justify-between text-sm mt-2">
                <span className="text-sidebar-foreground/70">{tSidebar('totalPublications')}</span>
                <span className="font-semibold text-sidebar-foreground">{totalPublications}</span>
              </div>
            )}
          </div>
        )}
      </div>
      {/* Custom scrollbar styling - thin and integrated */}
      <style dangerouslySetInnerHTML={{__html: `
        .sidebar-scrollbar {
          scrollbar-width: thin;
          scrollbar-color: rgba(0, 0, 0, 0.15) transparent;
          padding-right: 0;
        }
        .dark .sidebar-scrollbar {
          scrollbar-color: rgba(255, 255, 255, 0.15) transparent;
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
        .dark .sidebar-scrollbar::-webkit-scrollbar-thumb {
          background-color: rgba(255, 255, 255, 0.15);
        }
        .dark .sidebar-scrollbar::-webkit-scrollbar-thumb:hover {
          background-color: rgba(255, 255, 255, 0.25);
        }
      `}} />
    </div>
  )
}

