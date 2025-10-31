'use client'

import React, { useMemo, useState, useCallback } from 'react'
import { Button } from '@/components/ui/button'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { toast } from 'sonner'
import { PostPreviewDialog } from '@/components/posts/post-preview-dialog'
import { PostHoverPreviewWrapper } from '@/components/posts/post-hover-preview'
import { ScheduledPost } from '@/types/database'
import { useWorkspace } from '@/contexts/workspace-context'
import { useAuth } from '@/components/auth/auth-context'
import { useParams } from 'next/navigation'

export default function WorkspaceCalendar() {
  const { 
    campaigns, 
    scheduledPosts, 
    refreshPosts 
  } = useWorkspace()
  const params = useParams()
  const workspaceId = params.workspaceId as string
  
  // Get workspace-specific data and exclude drafts (memoized to prevent infinite loops)
  const allWorkspacePosts = useMemo(() => {
    return scheduledPosts.filter(p => p.workspaceId === workspaceId && p.status !== 'draft')
  }, [scheduledPosts, workspaceId])

  const [currentDate, setCurrentDate] = useState(new Date())
  const [viewMode, setViewMode] = useState<'month' | 'week'>('month')
  const { user } = useAuth()
  const [draggedPost, setDraggedPost] = useState<{ postId: string; previewOffset: number } | null>(null)
  const [isDragging, setIsDragging] = useState(false)
  const [selectedPostForPreview, setSelectedPostForPreview] = useState<ScheduledPost | null>(null)
  const [optimisticUpdates, setOptimisticUpdates] = useState<Record<string, number>>({})
  
  // Track visible campaigns (campaignId -> boolean, "no-campaign" for posts without campaign)
  const [visibleCampaigns, setVisibleCampaigns] = useState<Set<string>>(new Set())
  
  // Track campaign IDs for dependency tracking
  const campaignIdsKey = useMemo(() => {
    const ids = Array.from(new Set(allWorkspacePosts.map(p => p.campaignId || 'no-campaign').filter(Boolean))).sort()
    return ids.join(',')
  }, [allWorkspacePosts])
  
  // Initialize visible campaigns on mount or when campaigns/posts change
  React.useEffect(() => {
    // Extract campaign IDs from the stable campaignIdsKey
    const campaignIds = campaignIdsKey ? campaignIdsKey.split(',').filter(Boolean) : []
    
    setVisibleCampaigns(prev => {
      // If no campaigns were previously visible, initialize all as visible
      if (prev.size === 0 && campaignIds.length > 0) {
        return new Set(campaignIds)
      }
      // Otherwise, keep existing state and add any new campaigns as visible
      const updated = new Set(prev)
      campaignIds.forEach(id => {
        if (!updated.has(id)) {
          updated.add(id)
        }
      })
      return updated
    })
  }, [campaignIdsKey, workspaceId])
  
  // Filter posts based on visible campaigns
  const workspacePosts = useMemo(() => {
    return allWorkspacePosts.filter(post => {
      const campaignKey = post.campaignId || 'no-campaign'
      return visibleCampaigns.has(campaignKey)
    })
  }, [allWorkspacePosts, visibleCampaigns])

  // Reset local state when workspace changes
  React.useEffect(() => {
    setDraggedPost(null)
    setIsDragging(false)
    setSelectedPostForPreview(null)
    setOptimisticUpdates({})
  }, [workspaceId])

  const monthNames = useMemo(() => (
    ['January', 'February', 'March', 'April', 'May', 'June', 
     'July', 'August', 'September', 'October', 'November', 'December']
  ), [])

  const daysOfWeek = useMemo(() => (['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']), [])

  // Color palette for campaigns (use allWorkspacePosts so all campaigns show in legend)
  const campaignColors = useMemo(() => {
    const colors = ['bg-palette-gold', 'bg-blue-400', 'bg-green-400', 'bg-purple-400', 'bg-pink-400', 'bg-orange-400', 'bg-indigo-400', 'bg-teal-400']
    const map = new Map<string, string>()
    
    // Get unique campaign IDs from all posts (not just visible ones)
    const campaignIds = Array.from(new Set(allWorkspacePosts.map(p => p.campaignId).filter(Boolean)))
    
    // Assign colors to campaigns
    campaignIds.forEach((campaignId, index) => {
      if (campaignId) {
        map.set(campaignId, colors[index % colors.length])
      }
    })
    
    return map
  }, [allWorkspacePosts])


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
  
  const toggleCampaignVisibility = useCallback((campaignKey: string) => {
    setVisibleCampaigns(prev => {
      const updated = new Set(prev)
      if (updated.has(campaignKey)) {
        updated.delete(campaignKey)
      } else {
        updated.add(campaignKey)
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
    
    // In week view, compute preview offset in 4-drag intervals (each drag = 1/4 hour)
    if (viewMode === 'week' && draggedPost) {
      const container = e.currentTarget as HTMLDivElement
      const rect = container.getBoundingClientRect()
      const y = e.clientY - rect.top
      const containerHeight = typeof window !== 'undefined' ? window.innerHeight - 160 : 600
      const hourHeight = containerHeight / 24
      const quarterHourHeight = hourHeight / 4
      const yInGrid = Math.max(0, y)
      // Snap to 15-minute intervals
      const snappedY = Math.round(yInGrid / quarterHourHeight) * quarterHourHeight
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
      // Use preview offset to compute new time
      const totalMinutes = Math.round((draggedPost.previewOffset / hourHeight) * 60)
      const hours = Math.floor(totalMinutes / 60)
      const minutes = totalMinutes % 60
      newDate.setHours(hours, minutes, 0, 0)
      finalOffset = draggedPost.previewOffset
    } else {
      // Month view: preserve original time
      const hours = post.scheduledFor.getHours()
      const minutes = post.scheduledFor.getMinutes()
      newDate.setHours(hours, minutes, 0, 0)
    }

    if (newDate <= new Date()) {
      toast.error('Cannot reschedule to a past time.')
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
      toast.success('Post rescheduled')
      await refreshPosts()
      // Clear optimistic update after successful refresh
      setOptimisticUpdates(prev => {
        const newUpdates = { ...prev }
        delete newUpdates[postId]
        return newUpdates
      })
    } catch (err) {
      toast.error((err as Error).message || 'Failed to reschedule')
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
    <div className="h-full flex flex-col bg-sidebar overflow-hidden" style={{ overflow: 'hidden', height: '100%' }}>
      {/* Header */}
      <header className="flex h-20 shrink-0 items-center justify-between px-8 bg-sidebar border-1 border-black shadow-sm">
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
              Week of {getStartOfWeek(currentDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
            </p>
          )}
        </div>
        
        {/* View Mode Toggle */}
        <div className="flex gap-1 bg-gray-100 p-1 rounded-lg border border-gray-300 shadow-sm">
          <Button
            variant={viewMode === 'month' ? 'default' : 'ghost'}
            size="sm"
            onClick={() => setViewMode('month')}
            className={viewMode === 'month' 
              ? 'bg-palette-gold text-palette-navy hover:bg-palette-gold shadow-md font-semibold border-0' 
              : 'text-gray-600 hover:bg-gray-200/50 hover:text-gray-900 font-medium'}
          >
            Month
          </Button>
          <Button
            variant={viewMode === 'week' ? 'default' : 'ghost'}
            size="sm"
            onClick={() => setViewMode('week')}
            className={viewMode === 'week' 
              ? 'bg-palette-gold text-palette-navy hover:bg-palette-gold shadow-md font-semibold border-0' 
              : 'text-gray-600 hover:bg-gray-200/50 hover:text-gray-900 font-medium'}
          >
            Week
          </Button>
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
                  className="border-r border-b border-gray-300 last:border-r-0 overflow-hidden bg-sidebar"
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
                    <div className="flex items-center justify-center gap-1 flex-wrap" onClick={(e) => e.stopPropagation()}>
                      {posts.slice(0, 8).map((post) => {
                        const postColor = post.campaignId ? (campaignColors.get(post.campaignId) || 'bg-gray-400') : 'bg-gray-400'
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
                              className={`h-2.5 w-2.5 rounded-full shadow ${postColor} hover:ring-2 hover:ring-palette-gold transition`}
                            />
                          </PostHoverPreviewWrapper>
                        )
                      })}
                      {posts.length > 8 && (
                        <span className="text-[10px] text-gray-600 ml-1">+{posts.length - 8}</span>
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
              <div className="border-r border-gray-400 bg-sidebar flex flex-col h-full">
                <div className="h-20 border-b border-gray-300 shrink-0 bg-sidebar" />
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
                return (
                  <div key={i} className="border-r last:border-r-0 border-gray-400 relative bg-sidebar flex flex-col h-full">
                    {/* Day header */}
                    <div className={`h-20 border-b border-gray-400 flex items-center justify-center text-sm font-medium shrink-0 bg-sidebar ${isToday ? 'bg-yellow-400/20' : ''}`}>
                      <span className={isToday ? 'bg-yellow-400 text-black rounded-full w-6 h-6 flex items-center justify-center text-xs font-semibold' : 'text-gray-900'}>
                        {d.getDate()}
                      </span>
                    </div>
                    {/* Hour grid container */}
                    <div className="flex-1 relative min-h-0">
                      {/* Hour grid lines */}
                      <div className="absolute inset-0 grid grid-rows-24 pointer-events-none">
                        {Array.from({ length: 24 }).map((_, hr) => (
                          <div key={hr} className="border-b border-gray-300 bg-sidebar" />
                        ))}
                      </div>
                      {/* Posts positioned absolutely by time */}
                      <div 
                        className="absolute inset-0"
                        onDragOver={handleDragOverDay}
                        onDrop={(e) => handleDropOnDay(e, d)}
                      >
                        {/* Today progress overlay (from 00:00 to now) */}
                        {isToday && (() => {
                          const now = new Date()
                          const containerHeight = typeof window !== 'undefined' ? window.innerHeight - 160 : 600 // Approximate: full height - header - padding
                          const hourHeight = containerHeight / 24
                          const heightPx = now.getHours() * hourHeight + (now.getMinutes() / 60) * hourHeight
                          return (
                            <div
                              className="absolute left-0 right-0 bg-yellow-200/30 pointer-events-none"
                              style={{ top: 0, height: `${heightPx}px` }}
                            />
                          )
                        })()}

                        {posts.map((post) => {
                          const hours = post.scheduledFor.getHours()
                          const minutes = post.scheduledFor.getMinutes()
                          // Calculate hour height based on container
                          const containerHeight = typeof window !== 'undefined' ? window.innerHeight - 160 : 600
                          const hourHeight = containerHeight / 24
                          // Position is now relative to the container which starts after the header
                          const baseOffset = hours * hourHeight + (minutes / 60) * hourHeight
                        
                        // If dragging this post, use preview offset; if optimistic update exists, use that; otherwise use original
                        const isBeingDragged = draggedPost?.postId === post.id
                        const hasOptimisticUpdate = post.id in optimisticUpdates
                        const topOffset = isBeingDragged 
                          ? draggedPost.previewOffset 
                          : hasOptimisticUpdate 
                            ? optimisticUpdates[post.id] 
                            : baseOffset
                        
                          // Display time: use preview time when dragging or optimistic update, original time otherwise
                          let displayHours = hours
                          let displayMins = minutes
                          if (isBeingDragged || hasOptimisticUpdate) {
                            const totalMinutes = Math.round((topOffset / hourHeight) * 60)
                            displayHours = Math.floor(totalMinutes / 60)
                            displayMins = totalMinutes % 60
                          }
                          const time = `${displayHours.toString().padStart(2, '0')}:${displayMins.toString().padStart(2, '0')}`
                        
                        const postColor = post.campaignId ? (campaignColors.get(post.campaignId) || 'bg-gray-400') : 'bg-gray-400'
                        const campaign = campaigns.find(c => c.id === post.campaignId)
                        
                        return (
                          <PostHoverPreviewWrapper
                            key={post.id}
                            post={post}
                            campaignName={campaign?.name}
                          >
                            <div
                              className={`absolute left-2 right-2 ${postColor} rounded-full shadow h-3 flex items-center justify-center ${
                                isBeingDragged 
                                  ? 'cursor-grabbing z-20 shadow-lg ring-2 ring-palette-gold' 
                                  : 'cursor-grab hover:ring-2 hover:ring-palette-gold transition-all duration-200 z-10'
                              }`}
                              style={{ top: `${topOffset}px` }}
                              draggable
                              onDragStart={(e) => {
                                e.stopPropagation()
                                handleDragStart(e, post.id, baseOffset)
                              }}
                              onDragEnd={handleDragEnd}
                              onClick={() => {
                                // Only allow click to open dialog if not dragging
                                if (!isDragging) {
                                  setSelectedPostForPreview(post)
                                }
                              }}
                              title={`${time} - ${campaign?.name || 'No Campaign'}`}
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

      {/* Campaign Legend */}
      {campaignColors.size > 0 || allWorkspacePosts.some(p => !p.campaignId) ? (
        <div className="px-4 pb-4 border-t border-gray-300 shrink-0">
          <div className="flex items-center gap-4 flex-wrap mt-4 pt-4">
            {Array.from(campaignColors.entries()).map(([campaignId, color]) => {
              const campaign = campaigns.find(c => c.id === campaignId)
              if (!campaign) return null
              const isVisible = visibleCampaigns.has(campaignId)
              return (
                <button
                  key={campaignId}
                  onClick={() => toggleCampaignVisibility(campaignId)}
                  className="flex items-center gap-1.5 cursor-pointer hover:opacity-70 transition-opacity"
                  title={isVisible ? 'Click to hide' : 'Click to show'}
                >
                  <div className={`h-2.5 w-2.5 rounded-full shadow ${color} ${isVisible ? '' : 'opacity-30'}`} />
                  <span className={`text-xs font-medium ${isVisible ? 'text-gray-700' : 'text-gray-400 line-through'}`}>
                    {campaign.name}
                  </span>
                </button>
              )
            })}
            {allWorkspacePosts.some(p => !p.campaignId) && (
              <button
                onClick={() => toggleCampaignVisibility('no-campaign')}
                className="flex items-center gap-1.5 cursor-pointer hover:opacity-70 transition-opacity"
                title={visibleCampaigns.has('no-campaign') ? 'Click to hide' : 'Click to show'}
              >
                <div className={`h-2.5 w-2.5 rounded-full shadow bg-gray-400 ${visibleCampaigns.has('no-campaign') ? '' : 'opacity-30'}`} />
                <span className={`text-xs font-medium ${visibleCampaigns.has('no-campaign') ? 'text-gray-700' : 'text-gray-400 line-through'}`}>
                  No Campaign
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
          onDelete={async () => {
            try {
              const response = await fetch('/api/posts/delete', {
                method: 'DELETE',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ postId: selectedPostForPreview.id, userId: user?.uid })
              })
              
              if (response.ok) {
                await refreshPosts()
                setSelectedPostForPreview(null)
                toast.success('Post deleted successfully')
              } else {
                toast.error('Failed to delete post')
              }
            } catch (error) {
              console.error('Error deleting post:', error)
              toast.error('Failed to delete post')
            }
          }}
        />
      )}
    </div>
  )
}

