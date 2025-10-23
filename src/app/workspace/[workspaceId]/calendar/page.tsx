'use client'

import React, { useMemo, useState, useCallback } from 'react'
import { Button } from '@/components/ui/button'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { toast } from 'sonner'
import { CreatePostDialog } from '@/components/forms/posts/create-post-form'
import { UpdatePostDialog } from '@/components/forms/posts/update-post-form'
import { PostPreviewDialog } from '@/components/posts/post-preview-dialog'
import { ScheduledPost } from '@/types/database'
import { useWorkspace } from '@/contexts/workspace-context'
import { useAuth } from '@/components/auth/auth-context'
import { useParams } from 'next/navigation'

export default function WorkspaceCalendar() {
  const { 
    campaigns, 
    scheduledPosts, 
    currentCampaign,
    refreshPosts 
  } = useWorkspace()
  const params = useParams()
  const workspaceId = params.workspaceId as string
  
  // Get workspace-specific data
  const workspaceCampaigns = campaigns.filter(c => c.workspaceId === workspaceId)
  const workspacePosts = scheduledPosts.filter(p => 
    workspaceCampaigns.some(c => c.id === p.campaignId)
  )

  const [currentDate, setCurrentDate] = useState(new Date())
  const [viewMode, setViewMode] = useState<'month' | 'week'>('month')
  const { user } = useAuth()
  const [inlineCreate, setInlineCreate] = useState<{ open: boolean; date: Date | null }>({ open: false, date: null })
  const [draggedPost, setDraggedPost] = useState<{ postId: string; previewOffset: number } | null>(null)
  const [isDragging, setIsDragging] = useState(false)
  const [selectedPostForEdit, setSelectedPostForEdit] = useState<ScheduledPost | null>(null)
  const [selectedPostForPreview, setSelectedPostForPreview] = useState<ScheduledPost | null>(null)
  const [optimisticUpdates, setOptimisticUpdates] = useState<Record<string, number>>({})

  // Reset local state when workspace changes
  React.useEffect(() => {
    setInlineCreate({ open: false, date: null })
    setDraggedPost(null)
    setIsDragging(false)
    setSelectedPostForEdit(null)
    setSelectedPostForPreview(null)
    setOptimisticUpdates({})
  }, [workspaceId])

  const monthNames = useMemo(() => (
    ['January', 'February', 'March', 'April', 'May', 'June', 
     'July', 'August', 'September', 'October', 'November', 'December']
  ), [])

  const daysOfWeek = useMemo(() => (['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']), [])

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

  const getPostsForDate = (date: Date) => {
    return workspacePosts.filter(post => 
      post.scheduledFor.getDate() === date.getDate() &&
      post.scheduledFor.getMonth() === date.getMonth() &&
      post.scheduledFor.getFullYear() === date.getFullYear()
    )
  }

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

  const goToToday = () => setCurrentDate(new Date())

  const handleDragStart = (e: React.DragEvent<HTMLDivElement>, postId: string, currentOffset: number) => {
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
      // Each hour = 120px, so each drag (1/4 hour) = 30px
      const yInGrid = Math.max(0, y)
      // Snap to 30px intervals (each drag = 30px = 15 minutes)
      const snappedY = Math.round(yInGrid / 30) * 30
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
      // Use preview offset to compute new time (30px = 15 minutes)
      const totalMinutes = Math.round((draggedPost.previewOffset / 30) * 15)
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
    <div className="h-screen flex flex-col bg-sidebar overflow-hidden">
      {/* Header */}
      <header className="flex h-16 shrink-0 items-center justify-between px-6 bg-sidebar border-b border-gray-300">
        <div className="flex items-center gap-3">
          <Button
            variant="ghost"
            size="sm"
            onClick={goToToday}
            className="text-sidebar-foreground hover:bg-sidebar-accent"
          >
            Today
          </Button>
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="icon"
              onClick={goToPrevious}
              className="h-8 w-8 text-sidebar-foreground hover:bg-sidebar-accent"
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              onClick={goToNext}
              className="h-8 w-8 text-sidebar-foreground hover:bg-sidebar-accent"
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
          <h2 className="text-xl font-semibold text-sidebar-foreground">
            {viewMode === 'week'
              ? `${monthNames[currentDate.getMonth()]} ${currentDate.getFullYear()} · Week of ${getStartOfWeek(currentDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`
              : `${monthNames[currentDate.getMonth()]} ${currentDate.getFullYear()}`}
          </h2>
        </div>
        
        {/* View Mode Toggle - Moved to the right */}
        <div className="flex gap-1">
          <Button
            variant={viewMode === 'month' ? 'default' : 'ghost'}
            size="sm"
            onClick={() => setViewMode('month')}
            className={viewMode === 'month' ? 'bg-palette-gold text-palette-navy hover:bg-palette-gold/90' : 'text-sidebar-foreground hover:bg-sidebar-accent'}
          >
            Month
          </Button>
          <Button
            variant={viewMode === 'week' ? 'default' : 'ghost'}
            size="sm"
            onClick={() => setViewMode('week')}
            className={viewMode === 'week' ? 'bg-palette-gold text-palette-navy hover:bg-palette-gold/90' : 'text-sidebar-foreground hover:bg-sidebar-accent'}
          >
            Week
          </Button>
        </div>
      </header>

      {/* Calendar Grid */}
      <div data-tour="calendar" data-testid="workspace-calendar" className="flex-1 flex flex-col min-h-0 px-4">
        {/* Days header */}
        {viewMode === 'month' ? (
          <div className="grid grid-cols-7 border-b border-gray-300 shrink-0">
            {daysOfWeek.map((day) => (
              <div
                key={day}
                className="py-3 text-center text-sm font-medium text-sidebar-foreground/60 border-r border-gray-300 last:border-r-0"
              >
                {day}
              </div>
            ))}
          </div>
        ) : null}

        {/* Calendar body */}
        {viewMode === 'month' ? (
          <div className="flex-1 grid grid-cols-7 grid-rows-6 min-h-0">
            {days.map((day, index) => {
              const posts = getPostsForDate(day.fullDate)
              const isToday = day.fullDate.toDateString() === today.toDateString()
              return (
                <div
                  key={index}
                  className="border-r border-b border-gray-300 last:border-r-0 overflow-hidden"
                  onDragOver={handleDragOverDay}
                  onDrop={(e) => handleDropOnDay(e, day.fullDate)}
                >
                  <div 
                    className="p-2 hover:bg-sidebar-accent transition-colors h-full cursor-pointer"
                    onClick={() => {
                      if (currentCampaign && day.isCurrentMonth) {
                        setInlineCreate({ open: true, date: day.fullDate })
                      }
                    }}
                  >
                    <div className="flex items-start justify-between mb-2">
                      <span
                        className={`text-sm font-medium ${
                          day.isCurrentMonth ? 'text-sidebar-foreground' : 'text-sidebar-foreground/40'
                        } ${isToday ? 'bg-yellow-400 text-black rounded-full w-6 h-6 flex items-center justify-center text-xs font-semibold' : ''}`}
                      >
                        {day.date}
                      </span>
                    </div>
                    <div className="space-y-1" onClick={(e) => e.stopPropagation()}>
                      {posts.slice(0, 3).map((post) => {
                        const time = post.scheduledFor.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false })
                        const platformIcons: Record<string, string> = { x: '𝕏', linkedin: 'in', facebook: 'f', threads: '@' }
                        return (
                          <div
                            key={post.id}
                            className="bg-white text-palette-navy text-xs px-2 py-1 rounded cursor-pointer hover:bg-gray-50 hover:shadow-md transition-all duration-200 font-medium border border-gray-300"
                            draggable
                            onDragStart={(e) => handleDragStart(e, post.id, 0)}
                            onClick={() => setSelectedPostForPreview(post)}
                          >
                            <div className="flex items-center justify-between">
                              <span className="font-semibold">{time}</span>
                              <div className="flex gap-1">
                                {post.platforms.map((platform) => (
                                  <span key={platform} className="text-xs inline-block px-1 rounded">
                                    {platformIcons[platform]}
                                  </span>
                                ))}
                              </div>
                            </div>
                          </div>
                        )
                      })}
                      {posts.length > 3 && (
                        <button
                          className="w-full text-xs text-gray-600 hover:bg-gray-200 rounded px-2 py-1 transition-colors"
                        >
                          {posts.length - 3} more
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        ) : (
          <div className="flex-1 min-h-0 overflow-auto">
            <div className="grid grid-cols-8 gap-0 min-h-full">
              {/* Hour labels column */}
              <div className="border-r border-gray-400 bg-sidebar">
                <div className="h-20 border-b border-gray-300 sticky top-0 z-20 bg-sidebar" />
                {Array.from({ length: 24 }).map((_, hr) => (
                  <div key={hr} className="h-30 border-b border-gray-300 px-2 text-xs text-sidebar-foreground/60 flex items-start pt-1">
                    {hr.toString().padStart(2, '0')}:00
                  </div>
                ))}
              </div>
              {/* Day columns */}
              {weekDays.map((d, i) => {
                const posts = getPostsForDate(d).sort((a, b) => a.scheduledFor.getTime() - b.scheduledFor.getTime())
                const isToday = d.toDateString() === today.toDateString()
                return (
                  <div key={i} className="border-r last:border-r-0 border-gray-400 relative">
                    {/* Day header */}
                    <div className={`h-20 border-b border-gray-400 flex items-center justify-center text-sm font-medium sticky top-0 z-10 bg-sidebar ${isToday ? 'bg-yellow-400/20' : ''}`}>
                      <span className={isToday ? 'bg-yellow-400 text-black rounded-full w-6 h-6 flex items-center justify-center text-xs font-semibold' : 'text-sidebar-foreground'}>
                        {d.getDate()}
                      </span>
                    </div>
                    {/* Hour grid lines */}
                    {Array.from({ length: 24 }).map((_, hr) => (
                      <div key={hr} className="h-30 border-b border-gray-300" />
                    ))}
                    {/* Posts positioned absolutely by time */}
                    <div 
                      className="absolute top-20 left-0 right-0 bottom-0"
                      onDragOver={handleDragOverDay}
                      onDrop={(e) => handleDropOnDay(e, d)}
                      onClick={(e) => {
                        if (!currentCampaign) return
                        const container = e.currentTarget as HTMLDivElement
                        const rect = container.getBoundingClientRect()
                        const y = e.clientY - rect.top
                        // Subtract header (80px), then compute time
                        const yInGrid = Math.max(0, y)
                        // Snap to 30px intervals (each drag = 30px = 15 minutes)
                        const snappedY = Math.round(yInGrid / 30) * 30
                        const totalMinutes = Math.round((snappedY / 30) * 15)
                        const hours = Math.floor(totalMinutes / 60)
                        const minutes = totalMinutes % 60
                        const defaultDate = new Date(d)
                        defaultDate.setHours(hours, minutes, 0, 0)
                        // Fallback to header button if time is past
                        if (defaultDate <= new Date()) {
                          toast.error('Please pick a future time')
                          return
                        }
                        // Trigger via a hidden CreatePostDialog instance rendered below
                        setInlineCreate({ open: true, date: defaultDate })
                      }}
                    >
                      {/* Today progress overlay (from 00:00 to now) */}
                      {isToday && (() => {
                        const now = new Date()
                        const heightPx = now.getHours() * 120 + (now.getMinutes() / 60) * 120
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
                        // Position is now relative to the container which starts after the header
                        const baseOffset = hours * 120 + (minutes / 60) * 120
                        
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
                          const totalMinutes = Math.round((topOffset / 30) * 15)
                          displayHours = Math.floor(totalMinutes / 60)
                          displayMins = totalMinutes % 60
                        }
                        const time = `${displayHours.toString().padStart(2, '0')}:${displayMins.toString().padStart(2, '0')}`
                        
                        const platformIcons: Record<string, string> = { x: '𝕏', linkedin: 'in', facebook: 'f', threads: '@' }
                        
                        return (
                          <div
                            key={post.id}
                            className={`absolute left-1 right-1 bg-white text-palette-navy text-xs px-2 py-1 rounded font-medium border border-gray-300 ${
                              isBeingDragged 
                                ? 'cursor-grabbing z-20 shadow-lg' 
                                : 'cursor-grab hover:bg-gray-50 hover:shadow-md transition-all duration-200 z-10'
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
                                setSelectedPostForEdit(post)
                              }
                            }}
                          >
                            <div className="flex items-center justify-between">
                              <span className="font-semibold">{time}</span>
                              <div className="flex gap-1">
                                {post.platforms.map((platform) => (
                                  <span key={platform} className="text-xs inline-block px-1 rounded">
                                    {platformIcons[platform]}
                                  </span>
                                ))}
                              </div>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                    {/* Inline create dialog controlled by click on grid */}
                    {currentCampaign && inlineCreate.open && (
                      <CreatePostDialog
                        campaignId={currentCampaign.id}
        campaigns={workspaceCampaigns}
                        onSuccess={async () => { await refreshPosts(); setInlineCreate({ open: false, date: null }) }}
                        open={inlineCreate.open}
                        onOpenChange={(o) => !o && setInlineCreate({ open: false, date: null })}
                        defaultDate={inlineCreate.date || d}
                        trigger={<div />}
                      />
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        )}
      </div>

      {/* Inline create dialog controlled by click on calendar cells */}
      {currentCampaign && inlineCreate.open && (
        <CreatePostDialog
          campaignId={currentCampaign.id}
          campaigns={workspaceCampaigns}
          onSuccess={async () => { 
            await refreshPosts(); 
            setInlineCreate({ open: false, date: null }) 
          }}
          open={inlineCreate.open}
          onOpenChange={(o) => !o && setInlineCreate({ open: false, date: null })}
          defaultDate={inlineCreate.date || new Date()}
          trigger={<div />}
        />
      )}

      {/* Post Preview Dialog */}
      {selectedPostForPreview && (
        <PostPreviewDialog
          post={selectedPostForPreview}
          campaign={campaigns.find(c => c.id === selectedPostForPreview.campaignId)}
          open={!!selectedPostForPreview}
          onOpenChange={(open) => !open && setSelectedPostForPreview(null)}
          onEdit={() => {
            setSelectedPostForEdit(selectedPostForPreview)
            setSelectedPostForPreview(null)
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

      {/* Edit post dialog - opened from preview */}
      {selectedPostForEdit && (
        <UpdatePostDialog
          post={selectedPostForEdit}
          onSuccess={async () => {
            await refreshPosts()
            setSelectedPostForEdit(null)
          }}
          open={!!selectedPostForEdit}
          onOpenChange={(open) => !open && setSelectedPostForEdit(null)}
          trigger={<div />}
        />
      )}
    </div>
  )
}

