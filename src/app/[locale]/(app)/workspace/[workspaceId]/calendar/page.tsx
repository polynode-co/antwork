'use client'

import React, { useMemo, useState, useCallback } from 'react'
import { Button } from '@/components/ui/button'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { toast } from 'sonner'
import { PostPreviewDialog } from '@/components/posts/previews/post-preview-dialog'
import { PostHoverPreviewWrapper } from '@/components/posts/previews/post-hover-preview'
import { ScheduledPost } from '@/types/database'
import { useWorkspace } from '@/contexts/workspace-context'
import { useAuth } from '@/components/auth/auth-context'
import { useParams } from 'next/navigation'
import { DeletePostConfirmationDialog } from '@/components/posts/dialogs/delete-post-confirmation-dialog'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import { useTranslations, useLocale } from 'next-intl'

export default function WorkspaceCalendar() {
  const { 
    campaigns, 
    scheduledPosts, 
    refreshPosts 
  } = useWorkspace()
  const params = useParams()
  const workspaceId = params.workspaceId as string
  const t = useTranslations('calendarPage')
  const locale = useLocale()
  
  // Get workspace-specific data and exclude drafts (memoized to prevent infinite loops)
  const allWorkspacePosts = useMemo(() => {
    return scheduledPosts.filter(p => p.workspaceId === workspaceId && p.status !== 'draft')
  }, [scheduledPosts, workspaceId])

  const [currentDate, setCurrentDate] = useState(new Date())
  const [viewMode, setViewMode] = useState<'month' | 'week'>('month')
  const [groupBy, setGroupBy] = useState<'campaign' | 'platform'>('campaign')
  const { user } = useAuth()
  const { socialAccounts } = useSocialAccounts()
  const [draggedPost, setDraggedPost] = useState<{ postId: string; previewOffset: number } | null>(null)
  const [isDragging, setIsDragging] = useState(false)
  const [selectedPostForPreview, setSelectedPostForPreview] = useState<ScheduledPost | null>(null)
  const [optimisticUpdates, setOptimisticUpdates] = useState<Record<string, number>>({})
  const [postToDelete, setPostToDelete] = useState<ScheduledPost | null>(null)
  const [showDeleteConfirmation, setShowDeleteConfirmation] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  
  // Track visible groups (campaignId or platform -> boolean)
  const [visibleGroups, setVisibleGroups] = useState<Set<string>>(new Set())
  
  // Helper function to get unique platforms from a post
  const getPostPlatforms = useCallback((post: ScheduledPost): string[] => {
    const supportedPlatforms = ['x', 'linkedin', 'facebook', 'threads', 'youtube', 'instagram', 'reddit', 'tiktok', 'pinterest']
    const platformSet = new Set<string>()
    
    for (const platformOrId of post.platforms) {
      // Check if it's already a platform name
      if (supportedPlatforms.includes(platformOrId)) {
        platformSet.add(platformOrId)
      } else {
        // Otherwise, treat it as an account ID and look it up
        const account = socialAccounts.find(acc => acc.id === platformOrId)
        if (account && account.platform) {
          platformSet.add(account.platform)
        }
      }
    }
    
    return Array.from(platformSet)
  }, [socialAccounts])

  // Get all available groups (campaigns or platforms) based on grouping mode
  const availableGroups = useMemo(() => {
    if (groupBy === 'campaign') {
      const campaignIds = Array.from(new Set(allWorkspacePosts.map(p => p.campaignId).filter(Boolean)))
      return campaignIds.map(id => ({ type: 'campaign' as const, id: id!, name: campaigns.find(c => c.id === id)?.name || t('unknownCampaign') }))
    } else {
      // Group by platform
      const platformSet = new Set<string>()
      allWorkspacePosts.forEach(post => {
        const platforms = getPostPlatforms(post)
        platforms.forEach(p => platformSet.add(p))
      })
      const platformNames: Record<string, string> = {
        'x': t('platforms.x'),
        'linkedin': t('platforms.linkedin'),
        'facebook': t('platforms.facebook'),
        'threads': t('platforms.threads'),
        'youtube': t('platforms.youtube'),
        'instagram': t('platforms.instagram'),
        'reddit': t('platforms.reddit'),
        'tiktok': t('platforms.tiktok'),
        'pinterest': t('platforms.pinterest'),
      }
      return Array.from(platformSet).sort().map(platform => ({
        type: 'platform' as const,
        id: platform,
        name: platformNames[platform] || platform
      }))
    }
  }, [groupBy, allWorkspacePosts, campaigns, getPostPlatforms, t])

  // Track group IDs for dependency tracking
  const groupIdsKey = useMemo(() => {
    const ids = availableGroups.map(g => g.id).sort()
    return ids.join(',')
  }, [availableGroups])
  
  // Track previous groupBy to detect changes
  const prevGroupByRef = React.useRef(groupBy)
  
  // Initialize visible groups on mount or when groups/posts change
  React.useEffect(() => {
    const groupIds = groupIdsKey ? groupIdsKey.split(',').filter(Boolean) : []
    
    // Also include 'no-campaign' or 'no-platform' if there are posts that need them
    const additionalGroups: string[] = []
    if (groupBy === 'campaign' && allWorkspacePosts.some(p => !p.campaignId)) {
      additionalGroups.push('no-campaign')
    }
    if (groupBy === 'platform' && allWorkspacePosts.some(p => getPostPlatforms(p).length === 0)) {
      additionalGroups.push('no-platform')
    }
    
    const allGroupIds = [...groupIds, ...additionalGroups]
    
    // Check if groupBy changed - if so, reset visible groups
    const groupByChanged = prevGroupByRef.current !== groupBy
    prevGroupByRef.current = groupBy
    
    setVisibleGroups(prev => {
      // Reset if groupBy changed or if no groups were previously visible
      if (groupByChanged || prev.size === 0) {
        if (allGroupIds.length > 0) {
          return new Set(allGroupIds)
        } else if (allWorkspacePosts.length > 0) {
          // If we have posts but no groups, something is wrong, but show all posts anyway
          // This handles edge cases where group calculation might be delayed
          return new Set(['no-campaign', 'no-platform'])
        }
        return prev
      }
      // Otherwise, keep existing state and add any new groups as visible
      const updated = new Set(prev)
      allGroupIds.forEach(id => {
        if (!updated.has(id)) {
          updated.add(id)
        }
      })
      return updated
    })
  }, [groupIdsKey, workspaceId, groupBy, allWorkspacePosts, getPostPlatforms])
  
  // Filter posts based on visible groups
  const workspacePosts = useMemo(() => {
    return allWorkspacePosts.filter(post => {
      if (groupBy === 'campaign') {
        const campaignKey = post.campaignId || 'no-campaign'
        return visibleGroups.has(campaignKey)
      } else {
        // Group by platform - post is visible if any of its platforms is visible
        const postPlatforms = getPostPlatforms(post)
        if (postPlatforms.length === 0) {
          return visibleGroups.has('no-platform')
        }
        return postPlatforms.some(platform => visibleGroups.has(platform))
      }
    })
  }, [allWorkspacePosts, visibleGroups, groupBy, getPostPlatforms])

  // Reset local state when workspace changes
  React.useEffect(() => {
    setDraggedPost(null)
    setIsDragging(false)
    setSelectedPostForPreview(null)
    setOptimisticUpdates({})
  }, [workspaceId])

  const monthNames = useMemo(() => ([
    t('months.january'),
    t('months.february'),
    t('months.march'),
    t('months.april'),
    t('months.may'),
    t('months.june'),
    t('months.july'),
    t('months.august'),
    t('months.september'),
    t('months.october'),
    t('months.november'),
    t('months.december')
  ]), [t])

  const daysOfWeek = useMemo(() => ([
    t('daysOfWeek.monday'),
    t('daysOfWeek.tuesday'),
    t('daysOfWeek.wednesday'),
    t('daysOfWeek.thursday'),
    t('daysOfWeek.friday'),
    t('daysOfWeek.saturday'),
    t('daysOfWeek.sunday')
  ]), [t])

  // Color palette for groups (campaigns or platforms)
  const groupColors = useMemo(() => {
    const colors = ['bg-palette-gold', 'bg-blue-400', 'bg-green-400', 'bg-purple-400', 'bg-pink-400', 'bg-orange-400', 'bg-indigo-400', 'bg-teal-400']
    const map = new Map<string, string>()
    
    // Assign colors to groups
    availableGroups.forEach((group, index) => {
      map.set(group.id, colors[index % colors.length])
    })
    
    // Handle "no-campaign" and "no-platform" cases
    if (groupBy === 'campaign') {
      if (allWorkspacePosts.some(p => !p.campaignId)) {
        map.set('no-campaign', 'bg-gray-400')
      }
    } else {
      if (allWorkspacePosts.some(p => getPostPlatforms(p).length === 0)) {
        map.set('no-platform', 'bg-gray-400')
      }
    }
    
    return map
  }, [availableGroups, allWorkspacePosts, groupBy, getPostPlatforms])

  // Get color for a post based on grouping mode
  const getPostColor = useCallback((post: ScheduledPost): string => {
    if (groupBy === 'campaign') {
      const campaignKey = post.campaignId || 'no-campaign'
      return groupColors.get(campaignKey) || 'bg-gray-400'
    } else {
      // For platform grouping, use the first platform's color
      const postPlatforms = getPostPlatforms(post)
      if (postPlatforms.length === 0) {
        return groupColors.get('no-platform') || 'bg-gray-400'
      }
      return groupColors.get(postPlatforms[0]) || 'bg-gray-400'
    }
  }, [groupBy, groupColors, getPostPlatforms])


  const getDaysInMonth = (date: Date) => {
    const year = date.getFullYear()
    const month = date.getMonth()
    const firstDay = new Date(year, month, 1)
    const lastDay = new Date(year, month + 1, 0)
    const daysInMonth = lastDay.getDate()
    const startingDayOfWeek = firstDay.getDay() === 0 ? 6 : firstDay.getDay() - 1
    const days: { date: number; isCurrentMonth: boolean; fullDate: Date }[] = []

    const prevMonthLastDay = new Date(year, month, 0).getDate()
    for (let i = startingDayOfWeek - 1; i >= 0; i--) {
      days.push({
        date: prevMonthLastDay - i,
        isCurrentMonth: false,
        fullDate: new Date(year, month - 1, prevMonthLastDay - i)
      })
    }

    for (let i = 1; i <= daysInMonth; i++) {
      days.push({
        date: i,
        isCurrentMonth: true,
        fullDate: new Date(year, month, i)
      })
    }

    const remainingDays = 42 - days.length
    for (let i = 1; i <= remainingDays; i++) {
      days.push({
        date: i,
        isCurrentMonth: false,
        fullDate: new Date(year, month + 1, i)
      })
    }

    return days
  }

  const getStartOfWeek = (date: Date) => {
    const d = new Date(date)
    const day = d.getDay() === 0 ? 6 : d.getDay() - 1
    d.setDate(d.getDate() - day)
    d.setHours(0, 0, 0, 0)
    return d
  }

  const getDaysInWeek = useCallback((date: Date) => {
    const start = getStartOfWeek(date)
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(start)
      d.setDate(start.getDate() + i)
      return d
    })
  }, [])

  const getPostsForDate = useCallback((date: Date) => {
    return workspacePosts.filter(post => 
      post.scheduledFor.getDate() === date.getDate() &&
      post.scheduledFor.getMonth() === date.getMonth() &&
      post.scheduledFor.getFullYear() === date.getFullYear()
    )
  }, [workspacePosts])
  
  const toggleGroupVisibility = useCallback((groupKey: string) => {
    setVisibleGroups(prev => {
      const updated = new Set(prev)
      if (updated.has(groupKey)) {
        updated.delete(groupKey)
      } else {
        updated.add(groupKey)
      }
      return updated
    })
  }, [])

  const goToPrevious = () => {
    if (viewMode === 'week') {
      const d = new Date(currentDate)
      d.setDate(d.getDate() - 7)
      setCurrentDate(d)
    } else {
      setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() - 1, 1))
    }
  }

  const goToNext = () => {
    if (viewMode === 'week') {
      const d = new Date(currentDate)
      d.setDate(d.getDate() + 7)
      setCurrentDate(d)
    } else {
      setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 1))
    }
  }

  const handleDragStart = (e: React.DragEvent<HTMLElement>, postId: string, currentOffset: number) => {
    e.dataTransfer.setData('application/x-post-id', postId)
    e.dataTransfer.effectAllowed = 'move'
    
    // Create a completely transparent element to hide drag ghost
    const ghost = document.createElement('div')
    ghost.style.position = 'absolute'
    ghost.style.top = '-9999px'
    ghost.style.left = '-9999px'
    ghost.style.width = '1px'
    ghost.style.height = '1px'
    ghost.style.opacity = '0'
    ghost.style.pointerEvents = 'none'
    document.body.appendChild(ghost)
    
    // Set it as drag image with offset far away from cursor
    e.dataTransfer.setDragImage(ghost, -9999, -9999)
    
    // Clean up after render
    requestAnimationFrame(() => {
      if (ghost.parentNode) {
        document.body.removeChild(ghost)
      }
    })
    
    setIsDragging(true)
    if (viewMode === 'week') {
      // Initialize with current position to avoid jump
      setDraggedPost({ postId, previewOffset: currentOffset })
    }
  }

  const handleDragEnd = () => {
    // Clear drag state if user cancels the drag
    setDraggedPost(null)
    // Small delay to prevent click event from firing immediately after drag
    setTimeout(() => setIsDragging(false), 100)
  }

  const handleDragOverDay = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    
    // In week view, snap to one of 4 positions per hour
    if (viewMode === 'week' && draggedPost) {
      const container = e.currentTarget as HTMLDivElement
      const rect = container.getBoundingClientRect()
      const y = e.clientY - rect.top
      const containerHeight = typeof window !== 'undefined' ? window.innerHeight - 160 : 600
      const hourHeight = containerHeight / 24
      const yInGrid = Math.max(0, y)
      
      // Determine which hour we're in
      const hour = Math.floor(yInGrid / hourHeight)
      const positionInHour = (yInGrid % hourHeight) / hourHeight
      
      // Determine which slot based on position in hour
      let slotOffset: number
      if (positionInHour < 0.125) {
        // Top 12.5% of hour -> Slot 1 (:01-:15)
        slotOffset = 0
      } else if (positionInHour < 0.5) {
        // 12.5% to 50% of hour -> Slot 2 (:16-:30)
        slotOffset = 0.25
      } else if (positionInHour < 0.875) {
        // 50% to 87.5% of hour -> Slot 3 (:31-:45)
        slotOffset = 0.75
      } else {
        // Bottom 12.5% of hour -> Slot 4 (:46-:00)
        slotOffset = 1.0
      }
      
      // Calculate snapped position
      const snappedY = hour * hourHeight + (slotOffset * hourHeight)
      setDraggedPost({ ...draggedPost, previewOffset: snappedY })
    }
  }

  const handleDropOnDay = async (e: React.DragEvent<HTMLDivElement>, targetDate: Date) => {
    e.preventDefault()
    e.stopPropagation()

    const postId = e.dataTransfer.getData('application/x-post-id')
    if (!postId) {
      setDraggedPost(null)
      return
    }

    const post = workspacePosts.find(p => p.id === postId)
    if (!post) {
      setDraggedPost(null)
      return
    }

    const newDate = new Date(targetDate)
    let finalOffset = 0
    
    if (viewMode === 'week' && draggedPost) {
      const containerHeight = typeof window !== 'undefined' ? window.innerHeight - 160 : 600
      const hourHeight = containerHeight / 24
      
      // Calculate which hour and slot from preview offset
      const hour = Math.floor(draggedPost.previewOffset / hourHeight)
      const positionInHour = (draggedPost.previewOffset % hourHeight) / hourHeight
      
      // Determine minutes based on slot
      let minutes: number
      if (positionInHour < 0.125) {
        // Slot 1: :01-:15 -> use :08 (middle of range)
        minutes = 8
      } else if (positionInHour < 0.5) {
        // Slot 2: :16-:30 -> use :23 (middle of range)
        minutes = 23
      } else if (positionInHour < 0.875) {
        // Slot 3: :31-:45 -> use :38 (middle of range)
        minutes = 38
      } else {
        // Slot 4: :46-:00 -> use :53 (middle of range)
        minutes = 53
      }
      
      newDate.setHours(hour, minutes, 0, 0)
      finalOffset = draggedPost.previewOffset
    } else {
      // Month view: preserve original time
      const hours = post.scheduledFor.getHours()
      const minutes = post.scheduledFor.getMinutes()
      newDate.setHours(hours, minutes, 0, 0)
    }

    if (newDate <= new Date()) {
      toast.error(t('toasts.cannotReschedulePast'))
      setDraggedPost(null)
      return
    }

    // Store optimistic position before clearing drag state
    setOptimisticUpdates(prev => ({ ...prev, [postId]: finalOffset }))
    
    // Clear drag state
    setDraggedPost(null)

    try {
      const res = await fetch('/api/posts/update', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ postId, scheduledFor: newDate.toISOString() })
      })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        throw new Error((data as { error?: string })?.error || 'Failed to update')
      }
      toast.success(t('toasts.postRescheduled'))
      await refreshPosts()
      // Clear optimistic update after successful refresh
      setOptimisticUpdates(prev => {
        const newUpdates = { ...prev }
        delete newUpdates[postId]
        return newUpdates
      })
    } catch (err) {
      toast.error((err as Error).message || t('toasts.failedToReschedule'))
      // Clear optimistic update on error
      setOptimisticUpdates(prev => {
        const newUpdates = { ...prev }
        delete newUpdates[postId]
        return newUpdates
      })
    }
  }

  const days = useMemo(() => getDaysInMonth(currentDate), [currentDate])
  const weekDays = useMemo(() => getDaysInWeek(currentDate), [currentDate, getDaysInWeek])
  const today = useMemo(() => new Date(), [])

  return (
    <div className="h-full flex flex-col bg-white overflow-hidden" style={{ overflow: 'hidden', height: '100%' }}>
      {/* Header */}
      <header className="flex h-20 shrink-0 items-center justify-between px-8 bg-white border-1 border-black shadow-sm">
        <div className="flex items-center gap-4">
          {/* Navigation Controls */}
          <div className="flex items-center gap-0 border border-gray-300 rounded-lg overflow-hidden">
            <Button
              variant="ghost"
              size="icon"
              onClick={goToPrevious}
              className="h-10 w-10 hover:bg-black/5 transition-all rounded-none border-r border-gray-300"
            >
              <ChevronLeft className="h-5 w-5 text-gray-700" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              onClick={goToNext}
              className="h-10 w-10 hover:bg-black/5 transition-all rounded-none"
            >
              <ChevronRight className="h-5 w-5 text-gray-700" />
            </Button>
          </div>

          {/* Month and Year */}
          <h2 className="text-3xl font-bold text-gray-900">
            {monthNames[currentDate.getMonth()]} {currentDate.getFullYear()}
          </h2>
          
          {/* Week subtitle if in week view */}
          {viewMode === 'week' && (
            <p className="text-sm text-gray-500 font-medium">
              {t('weekOf')} {getStartOfWeek(currentDate).toLocaleDateString(locale === 'es' ? 'es-ES' : 'en-US', { month: 'short', day: 'numeric' })}
            </p>
          )}
        </div>
        
        <div className="flex items-center gap-3">
          {/* Group By Toggle */}
          <div className="flex gap-1 bg-gray-100 p-1 rounded-lg border border-gray-300 shadow-sm">
            <Button
              variant={groupBy === 'campaign' ? 'default' : 'ghost'}
              size="sm"
              onClick={() => setGroupBy('campaign')}
              className={groupBy === 'campaign' 
                ? 'bg-gray-200 text-gray-900 hover:bg-gray-300 shadow-sm font-semibold border-0' 
                : 'text-gray-600 hover:bg-gray-200/50 hover:text-gray-900 font-medium'}
            >
              {t('groupBy.campaign')}
            </Button>
            <Button
              variant={groupBy === 'platform' ? 'default' : 'ghost'}
              size="sm"
              onClick={() => setGroupBy('platform')}
              className={groupBy === 'platform' 
                ? 'bg-gray-200 text-gray-900 hover:bg-gray-300 shadow-sm font-semibold border-0' 
                : 'text-gray-600 hover:bg-gray-200/50 hover:text-gray-900 font-medium'}
            >
              {t('groupBy.platform')}
            </Button>
          </div>
          
          {/* View Mode Toggle */}
          <div className="flex gap-1 bg-gray-100 p-1 rounded-lg border border-gray-300 shadow-sm">
            <Button
              variant={viewMode === 'month' ? 'default' : 'ghost'}
              size="sm"
              onClick={() => setViewMode('month')}
              className={viewMode === 'month' 
                ? 'bg-gray-200 text-gray-900 hover:bg-gray-300 shadow-sm font-semibold border-0' 
                : 'text-gray-600 hover:bg-gray-200/50 hover:text-gray-900 font-medium'}
            >
              {t('viewModes.month')}
            </Button>
            <Button
              variant={viewMode === 'week' ? 'default' : 'ghost'}
              size="sm"
              onClick={() => setViewMode('week')}
              className={viewMode === 'week' 
                ? 'bg-gray-200 text-gray-900 hover:bg-gray-300 shadow-sm font-semibold border-0' 
                : 'text-gray-600 hover:bg-gray-200/50 hover:text-gray-900 font-medium'}
            >
              {t('viewModes.week')}
            </Button>
          </div>
        </div>
      </header>

      {/* Calendar Grid */}
      <div data-tour="calendar" data-testid="workspace-calendar" className="flex-1 flex flex-col min-h-0 px-4 overflow-hidden">
        {/* Days header */}
        {viewMode === 'month' ? (
          <div className="grid grid-cols-7 border-b border-gray-300 shrink-0">
            {daysOfWeek.map((day) => (
              <div
                key={day}
                className="py-3 text-center text-sm font-medium text-black-foreground border-r border-gray-300 last:border-r-0"
              >
                {day}
              </div>
            ))}
          </div>
        ) : null}

        {/* Calendar body */}
        {viewMode === 'month' ? (
          <div className="flex-1 grid grid-cols-7 grid-rows-6 min-h-0 overflow-hidden">
            {days.map((day, index) => {
              const posts = getPostsForDate(day.fullDate)
              const isToday = day.fullDate.toDateString() === today.toDateString()
              return (
                <div
                  key={index}
                  className="border-r border-b border-gray-300 last:border-r-0 overflow-hidden bg-white"
                  onDragOver={handleDragOverDay}
                  onDrop={(e) => handleDropOnDay(e, day.fullDate)}
                >
                  <div 
                    className="p-2 transition-colors h-full"
                  >
                    <div className="flex items-start justify-between mb-2">
                      <span
                        className={`text-sm font-medium ${
                          day.isCurrentMonth ? 'text-gray-900' : 'text-gray-400'
                        } ${isToday ? 'bg-yellow-400 text-black rounded-full w-6 h-6 flex items-center justify-center text-xs font-semibold' : ''}`}
                      >
                        {day.date}
                      </span>
                    </div>
                    <div className="grid grid-cols-10 gap-x-1 gap-y-0.5 justify-items-center" onClick={(e) => e.stopPropagation()}>
                      {posts.slice(0, 50).map((post) => {
                        const postColor = getPostColor(post)
                        const campaign = campaigns.find(c => c.id === post.campaignId)
                        return (
                          <PostHoverPreviewWrapper
                            key={post.id}
                            post={post}
                            campaignName={campaign?.name}
                          >
                            <button
                              onClick={() => setSelectedPostForPreview(post)}
                              draggable
                              onDragStart={(e) => handleDragStart(e, post.id, 0)}
                              title={post.content?.text?.slice(0, 60) || 'Post'}
                              className={`h-2 w-2 rounded-full shadow ${postColor} hover:ring-2 hover:ring-palette-gold transition flex-shrink-0`}
                            />
                          </PostHoverPreviewWrapper>
                        )
                      })}
                      {posts.length > 50 && (
                        <span className="text-[9px] text-gray-600 col-span-full text-center mt-0.5">+{posts.length - 50}</span>
                      )}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        ) : (
          <div className="flex-1 min-h-0 overflow-hidden">
            <div className="grid grid-cols-8 gap-0 h-full">
              {/* Hour labels column */}
              <div className="border-r border-gray-400 bg-white flex flex-col h-full">
                <div className="h-20 border-b border-gray-300 shrink-0 bg-white" />
                <div className="flex-1 grid grid-rows-24">
                  {Array.from({ length: 24 }).map((_, hr) => (
                    <div key={hr} className="border-b border-gray-300 px-2 text-xs text-gray-600 flex items-start pt-1">
                      {hr.toString().padStart(2, '0')}:00
                    </div>
                  ))}
                </div>
              </div>
              {/* Day columns */}
              {weekDays.map((d, i) => {
                const posts = getPostsForDate(d).sort((a, b) => a.scheduledFor.getTime() - b.scheduledFor.getTime())
                const isToday = d.toDateString() === today.toDateString()
                
                const containerHeight = typeof window !== 'undefined' ? window.innerHeight - 160 : 600
                const hourHeight = containerHeight / 24
                
                // Helper function to determine which 15-minute slot a post belongs to
                const getTimeSlot = (hours: number, minutes: number): { hour: number; slot: 1 | 2 | 3 | 4; slotOffset: number } => {
                  // Determine slot based on minutes
                  let slot: 1 | 2 | 3 | 4
                  let slotOffset: number // Position within the hour (0-1)
                  const hour = hours
                  
                  if (minutes === 0) {
                    // :00 should be at the bottom of the previous hour (slot 4)
                    // Position it at the bottom of the current hour
                    slot = 4
                    slotOffset = 1.0
                  } else if (minutes >= 1 && minutes <= 15) {
                    // Slot 1: :01 to :15 - above the hour line (at top, 0% of hour)
                    slot = 1
                    slotOffset = 0
                  } else if (minutes >= 16 && minutes <= 30) {
                    // Slot 2: :16 to :30 - first half of hour space (at 25% of hour)
                    slot = 2
                    slotOffset = 0.25
                  } else if (minutes >= 31 && minutes <= 45) {
                    // Slot 3: :31 to :45 - second half of hour space (at 75% of hour)
                    slot = 3
                    slotOffset = 0.75
                  } else {
                    // Slot 4: :46 to :59 - above next hour line (at bottom, 100% of hour)
                    slot = 4
                    slotOffset = 1.0
                  }
                  
                  return { hour, slot, slotOffset }
                }
                
                // Map posts to their time slots
                const postsWithSlots = posts.map((post) => {
                  const hours = post.scheduledFor.getHours()
                  const minutes = post.scheduledFor.getMinutes()
                  const timeSlot = getTimeSlot(hours, minutes)
                  
                  // Calculate base vertical position
                  const hourTop = hours * hourHeight
                  const slotTop = hourTop + (timeSlot.slotOffset * hourHeight)
                  
                  return {
                    post,
                    hours,
                    minutes,
                    timeSlot,
                    slotTop,
                    slotKey: `${timeSlot.hour}-${timeSlot.slot}` // Unique key for grouping
                  }
                })
                
                // Group posts by slot (hour + slot number)
                const groupedBySlot = new Map<string, typeof postsWithSlots>()
                postsWithSlots.forEach(item => {
                  const existing = groupedBySlot.get(item.slotKey) || []
                  existing.push(item)
                  groupedBySlot.set(item.slotKey, existing)
                })
                
                // Calculate final positions for each post
                const postsWithLayout = postsWithSlots.map(item => {
                  const group = groupedBySlot.get(item.slotKey) || []
                  const indexInGroup = group.findIndex(g => g.post.id === item.post.id)
                  const groupSize = group.length
                  
                  // If dragging this post, use preview offset; if optimistic update exists, use that; otherwise use slot position
                  const isBeingDragged = draggedPost?.postId === item.post.id
                  const hasOptimisticUpdate = item.post.id in optimisticUpdates
                  
                  let topOffset: number
                  if (isBeingDragged) {
                    topOffset = draggedPost.previewOffset
                  } else if (hasOptimisticUpdate) {
                    topOffset = optimisticUpdates[item.post.id]
                  } else {
                    topOffset = item.slotTop
                  }
                  
                  // For circular indicators: arrange horizontally centered
                  const circleSpacing = 4 // pixels between circles
                  const circleSize = 8 // 8px diameter (h-2 w-2)
                  const circleOffset = indexInGroup * (circleSize + circleSpacing) // Offset from group start
                  const totalGroupWidth = groupSize * circleSize + (groupSize - 1) * circleSpacing
                  const groupStartOffset = -totalGroupWidth / 2 + circleSize / 2 // Center the group, offset by half circle
                  const circleLeftPx = groupStartOffset + circleOffset
                  
                  return {
                    ...item,
                    topOffset,
                    circleLeftPx,
                    indexInGroup,
                    groupSize,
                    isBeingDragged,
                    hasOptimisticUpdate
                  }
                })
                
                return (
                  <div key={i} className="border-r last:border-r-0 border-gray-400 relative bg-white flex flex-col h-full">
                    {/* Day header */}
                    <div className={`h-20 border-b border-gray-400 flex items-center justify-center text-sm font-medium shrink-0 bg-white ${isToday ? '' : ''}`}>
                      <span className={isToday ? 'bg-yellow-400 text-black rounded-full w-6 h-6 flex items-center justify-center text-xs font-semibold' : 'text-gray-900'}>
                        {d.getDate()}
                      </span>
                    </div>
                    {/* Hour grid container */}
                    <div className="flex-1 relative min-h-0">
                      {/* Hour grid lines */}
                      <div className="absolute inset-0 grid grid-rows-24 pointer-events-none">
                        {Array.from({ length: 24 }).map((_, hr) => (
                          <div key={hr} className="border-b border-gray-300 bg-white" />
                        ))}
                      </div>
                      {/* Posts positioned absolutely by time */}
                      <div 
                        className="absolute inset-0"
                        onDragOver={handleDragOverDay}
                        onDrop={(e) => handleDropOnDay(e, d)}
                      >
                        {/* Current time indicator line */}
                        {isToday && (() => {
                          const now = new Date()
                          const heightPx = now.getHours() * hourHeight + (now.getMinutes() / 60) * hourHeight
                          return (
                            <div
                              className="absolute left-0 right-0 pointer-events-none z-30"
                              style={{ top: `${heightPx}px` }}
                            >
                              <div className="h-0.5 bg-red-500 w-full" />
                              <div className="absolute -left-1 top-1/2 -translate-y-1/2 w-2 h-2 bg-red-500 rounded-full" />
                            </div>
                          )
                        })()}

                        {postsWithLayout.map(({ post, topOffset, circleLeftPx, isBeingDragged, hasOptimisticUpdate }) => {
                          const hours = post.scheduledFor.getHours()
                          const minutes = post.scheduledFor.getMinutes()
                          
                          // Display time: use preview time when dragging or optimistic update, original time otherwise
                          let displayHours = hours
                          let displayMins = minutes
                          if (isBeingDragged || hasOptimisticUpdate) {
                            const totalMinutes = Math.round((topOffset / hourHeight) * 60)
                            displayHours = Math.floor(totalMinutes / 60)
                            displayMins = totalMinutes % 60
                          }
                          const time = `${displayHours.toString().padStart(2, '0')}:${displayMins.toString().padStart(2, '0')}`
                        
                          const postColor = getPostColor(post)
                          const campaign = campaigns.find(c => c.id === post.campaignId)
                          
                          return (
                            <PostHoverPreviewWrapper
                              key={post.id}
                              post={post}
                              campaignName={campaign?.name}
                            >
                              <button
                                className={`absolute ${postColor} rounded-full shadow h-2 w-2 flex items-center justify-center ${
                                  isBeingDragged 
                                    ? 'cursor-grabbing z-20 shadow-lg ring-2 ring-palette-gold scale-125' 
                                    : 'cursor-grab hover:ring-2 hover:ring-palette-gold transition-all duration-200 z-10 hover:scale-110'
                                }`}
                                style={{ 
                                  top: `${topOffset}px`,
                                  left: '50%',
                                  transform: `translateX(${circleLeftPx}px)`
                                }}
                                draggable
                                onDragStart={(e) => {
                                  e.stopPropagation()
                                  handleDragStart(e, post.id, topOffset)
                                }}
                                onDragEnd={handleDragEnd}
                                onClick={() => {
                                  // Only allow click to open dialog if not dragging
                                  if (!isDragging) {
                                    setSelectedPostForPreview(post)
                                  }
                                }}
                                title={`${time} - ${campaign?.name || t('noCampaign')}`}
                              />
                            </PostHoverPreviewWrapper>
                          )
                        })}
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )}
      </div>

      {/* Group Legend */}
      {availableGroups.length > 0 || (groupBy === 'campaign' && allWorkspacePosts.some(p => !p.campaignId)) || (groupBy === 'platform' && allWorkspacePosts.some(p => getPostPlatforms(p).length === 0)) ? (
        <div className="px-4 pb-4 border-t border-gray-300 shrink-0">
          <div className="flex items-center gap-4 flex-wrap mt-4 pt-4">
            {availableGroups.map((group) => {
              const color = groupColors.get(group.id) || 'bg-gray-400'
              const isVisible = visibleGroups.has(group.id)
              return (
                <button
                  key={group.id}
                  onClick={() => toggleGroupVisibility(group.id)}
                  className="flex items-center gap-1.5 cursor-pointer hover:opacity-70 transition-opacity"
                  title={isVisible ? t('clickToHide') : t('clickToShow')}
                >
                  <div className={`h-2.5 w-2.5 rounded-full shadow ${color} ${isVisible ? '' : 'opacity-30'}`} />
                  <span className={`text-xs font-medium ${isVisible ? 'text-gray-700' : 'text-gray-400 line-through'}`}>
                    {group.name}
                  </span>
                </button>
              )
            })}
            {groupBy === 'campaign' && allWorkspacePosts.some(p => !p.campaignId) && (
              <button
                onClick={() => toggleGroupVisibility('no-campaign')}
                className="flex items-center gap-1.5 cursor-pointer hover:opacity-70 transition-opacity"
                title={visibleGroups.has('no-campaign') ? t('clickToHide') : t('clickToShow')}
              >
                <div className={`h-2.5 w-2.5 rounded-full shadow bg-gray-400 ${visibleGroups.has('no-campaign') ? '' : 'opacity-30'}`} />
                <span className={`text-xs font-medium ${visibleGroups.has('no-campaign') ? 'text-gray-700' : 'text-gray-400 line-through'}`}>
                  {t('noCampaign')}
                </span>
              </button>
            )}
            {groupBy === 'platform' && allWorkspacePosts.some(p => getPostPlatforms(p).length === 0) && (
              <button
                onClick={() => toggleGroupVisibility('no-platform')}
                className="flex items-center gap-1.5 cursor-pointer hover:opacity-70 transition-opacity"
                title={visibleGroups.has('no-platform') ? t('clickToHide') : t('clickToShow')}
              >
                <div className={`h-2.5 w-2.5 rounded-full shadow bg-gray-400 ${visibleGroups.has('no-platform') ? '' : 'opacity-30'}`} />
                <span className={`text-xs font-medium ${visibleGroups.has('no-platform') ? 'text-gray-700' : 'text-gray-400 line-through'}`}>
                  {t('noPlatform')}
                </span>
              </button>
            )}
          </div>
        </div>
      ) : null}

      {/* Post Preview Dialog */}
      {selectedPostForPreview && (
        <PostPreviewDialog
          post={selectedPostForPreview}
          campaign={campaigns.find(c => c.id === selectedPostForPreview.campaignId)}
          open={!!selectedPostForPreview}
          onOpenChange={(open) => !open && setSelectedPostForPreview(null)}
          onUpdate={async () => {
            await refreshPosts()
          }}
          onDelete={() => {
            setPostToDelete(selectedPostForPreview)
            setShowDeleteConfirmation(true)
          }}
        />
      )}

      {/* Delete Confirmation Dialog */}
      <DeletePostConfirmationDialog
        open={showDeleteConfirmation}
        onOpenChange={(open) => {
          setShowDeleteConfirmation(open)
          if (!open) {
            setPostToDelete(null)
          }
        }}
        onConfirm={async () => {
          if (!postToDelete || !user?.uid) return

          setIsDeleting(true)
          try {
            const response = await fetch('/api/posts/delete', {
              method: 'DELETE',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ postId: postToDelete.id, userId: user.uid })
            })
            
            if (response.ok) {
              await refreshPosts()
              setSelectedPostForPreview(null)
              setPostToDelete(null)
              toast.success(t('toasts.postDeleted'))
            } else {
              toast.error(t('toasts.failedToDelete'))
            }
          } catch (error) {
            console.error('Error deleting post:', error)
            toast.error(t('toasts.failedToDelete'))
          } finally {
            setIsDeleting(false)
            setShowDeleteConfirmation(false)
          }
        }}
        isDeleting={isDeleting}
      />
    </div>
  )
}

