'use client'

import React, { useMemo, useState, useCallback } from 'react'
import { Button } from '@/components/ui/button'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { toast } from 'sonner'
import Image from 'next/image'
import { PostDetailsModal } from '@/components/posts/dialogs/post-details-modal'
import { PostHoverPreviewWrapper } from '@/components/posts/previews/post-hover-preview'
import { ScheduledPost } from '@/types/database'
import { useWorkspace } from '@/contexts/workspace-context'
import { useAuth } from '@/components/auth/auth-context'
import { useParams } from 'next/navigation'
import { DeletePostConfirmationDialog } from '@/components/posts/dialogs/delete-post-confirmation-dialog'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import { useTranslations, useLocale } from 'next-intl'
import { getPostPlatformAccounts, getPostOverallStatus, getPlatformStatus } from '@/components/posts/shared/table-utils'
import { getPlatformLogo } from '@/lib/platform-utils'
import { detectMediaTypeFromPath } from '@/lib/platforms/common/media-specs'
import { useIsMobile } from '@/hooks/use-mobile'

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
  const { user } = useAuth()
  const { socialAccounts } = useSocialAccounts()
  const isMobile = useIsMobile()
  
  const [currentDate, setCurrentDate] = useState(new Date())
  const [viewMode, setViewMode] = useState<'month' | 'week'>('month')
  const [groupBy] = useState<'campaign' | 'platform'>('campaign')
  const [statusFilter, setStatusFilter] = useState<Set<'scheduled' | 'published' | 'failed'>>(new Set<'scheduled' | 'published' | 'failed'>(['scheduled', 'published', 'failed']))
  const [platformFilter, setPlatformFilter] = useState<Set<string>>(new Set())
  const [aggregationMode, setAggregationMode] = useState<'aggregated' | 'publications'>('aggregated')
  
  // Get workspace-specific data and exclude drafts (memoized to prevent infinite loops)
  const allWorkspacePosts = useMemo(() => {
    return scheduledPosts.filter(p => p.workspaceId === workspaceId && p.status !== 'draft')
  }, [scheduledPosts, workspaceId])

  // Helper function to get unique platforms from a post
  const getPostPlatforms = useCallback((post: ScheduledPost): string[] => {
    const supportedPlatforms = ['x', 'linkedin', 'facebook', 'threads', 'youtube', 'instagram', 'tiktok', 'pinterest']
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

  // Calculate post statuses and statistics
  const postsWithStatus = useMemo(() => {
    return allWorkspacePosts.map(post => {
      const platformAccounts = getPostPlatformAccounts(post, socialAccounts)
      const overallStatus = getPostOverallStatus(post, socialAccounts, platformAccounts)
      // Map 'success' to 'published' for display
      const displayStatus: 'scheduled' | 'published' | 'failed' = overallStatus === 'success' ? 'published' : overallStatus === 'failed' ? 'failed' : 'scheduled'
      return { post, status: displayStatus, platformAccounts }
    })
  }, [allWorkspacePosts, socialAccounts])


  // Get all unique platforms from posts
  const availablePlatforms = useMemo(() => {
    const platformSet = new Set<string>()
    postsWithStatus.forEach(({ post }) => {
      const platforms = getPostPlatforms(post)
      platforms.forEach(p => platformSet.add(p))
    })
    return Array.from(platformSet).sort()
  }, [postsWithStatus, getPostPlatforms])


  // Initialize platform filter with all platforms if empty
  React.useEffect(() => {
    if (platformFilter.size === 0 && availablePlatforms.length > 0) {
      setPlatformFilter(new Set(availablePlatforms))
    }
  }, [availablePlatforms, platformFilter.size])

  // Filter posts by status and platform
  const filteredPosts = useMemo(() => {
    let filtered = postsWithStatus
      .filter(({ status }) => statusFilter.has(status))
      .map(({ post }) => post)
    
    // Apply platform filter if platforms are selected (if empty, show all)
    if (platformFilter.size > 0) {
      filtered = filtered.filter(post => {
        const postPlatforms = getPostPlatforms(post)
        return postPlatforms.some(platform => platformFilter.has(platform))
      })
    }
    
    return filtered
  }, [postsWithStatus, statusFilter, platformFilter, getPostPlatforms])

  // Helper to extract original post ID from expanded post ID
  const getOriginalPostId = useCallback((postId: string): string => {
    // If post ID contains '-', it's an expanded post (format: originalId-platform)
    // Extract the original ID (everything before the last '-')
    const parts = postId.split('-')
    if (parts.length > 1) {
      // Join all parts except the last one (platform name)
      return parts.slice(0, -1).join('-')
    }
    return postId
  }, [])

  // Transform posts based on aggregation mode
  const displayPosts = useMemo(() => {
    if (aggregationMode === 'aggregated') {
      // Show one entry per post (current behavior)
      return filteredPosts
    } else {
      // Show one entry per platform (publications view)
      const expandedPosts: ScheduledPost[] = []
      filteredPosts.forEach(post => {
        const platforms = getPostPlatforms(post)
        platforms.forEach(platform => {
          // Only include if platform passes filter
          if (platformFilter.size === 0 || platformFilter.has(platform)) {
            // Create a virtual post entry for this platform
            // Preserve all original post properties including scheduledFor, content, etc.
            const expandedPost: ScheduledPost = {
              ...post,
              id: `${post.id}-${platform}`, // Unique ID for this platform entry
              platforms: [platform] as ScheduledPost['platforms'] // Single platform for this entry
            }
            expandedPosts.push(expandedPost)
          }
        })
      })
      return expandedPosts
    }
  }, [filteredPosts, aggregationMode, platformFilter, getPostPlatforms])
  const [draggedPost, setDraggedPost] = useState<{ postId: string; previewOffset: number; dayIndex?: number } | null>(null)
  const [isDragging, setIsDragging] = useState(false)
  const [selectedPostForPreview, setSelectedPostForPreview] = useState<ScheduledPost | null>(null)
  const [optimisticUpdates, setOptimisticUpdates] = useState<Record<string, number>>({})
  const [postToDelete, setPostToDelete] = useState<ScheduledPost | null>(null)
  const [showDeleteConfirmation, setShowDeleteConfirmation] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  const [dragOverDayIndex, setDragOverDayIndex] = useState<number | null>(null)
  
  // Track visible groups (campaignId or platform -> boolean)
  const [visibleGroups, setVisibleGroups] = useState<Set<string>>(new Set())

  // Get all available groups (campaigns or platforms) based on grouping mode
  const availableGroups = useMemo(() => {
    if (groupBy === 'campaign') {
      const campaignIds = Array.from(new Set(filteredPosts.map(p => p.campaignId).filter(Boolean)))
      return campaignIds.map(id => ({ type: 'campaign' as const, id: id!, name: campaigns.find(c => c.id === id)?.name || t('unknownCampaign') }))
    } else {
      // Group by platform
      const platformSet = new Set<string>()
      filteredPosts.forEach(post => {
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
        'tiktok': t('platforms.tiktok'),
        'pinterest': t('platforms.pinterest'),
      }
      return Array.from(platformSet).sort().map(platform => ({
        type: 'platform' as const,
        id: platform,
        name: platformNames[platform] || platform
      }))
    }
  }, [groupBy, filteredPosts, campaigns, getPostPlatforms, t])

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
    if (groupBy === 'campaign' && filteredPosts.some(p => !p.campaignId)) {
      additionalGroups.push('no-campaign')
    }
    if (groupBy === 'platform' && filteredPosts.some(p => getPostPlatforms(p).length === 0)) {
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
        } else if (filteredPosts.length > 0) {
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
  }, [groupIdsKey, workspaceId, groupBy, filteredPosts, getPostPlatforms])
  
  // Filter posts based on visible groups
  const workspacePosts = useMemo(() => {
    return displayPosts.filter(post => {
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
  }, [displayPosts, visibleGroups, groupBy, getPostPlatforms])

  // Helper function to handle post preview selection
  const handlePostPreview = useCallback((post: ScheduledPost) => {
    // If this is an expanded post, find the original post
    const originalPostId = getOriginalPostId(post.id)
    const originalPost = filteredPosts.find(p => p.id === originalPostId) || post
    setSelectedPostForPreview(originalPost)
  }, [filteredPosts, getOriginalPostId])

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




  // Get status for a post
  const getPostStatus = useCallback((post: ScheduledPost): 'scheduled' | 'published' | 'failed' => {
    const postWithStatus = postsWithStatus.find(p => p.post.id === post.id)
    return postWithStatus?.status || 'scheduled'
  }, [postsWithStatus])

  // Get status indicator styling
  const getStatusIndicator = useCallback((post: ScheduledPost) => {
    const status = getPostStatus(post)
    
    if (status === 'published') {
      return {
        className: 'bg-green-500',
        borderClass: 'border-2 border-green-500',
        icon: null
      }
    } else if (status === 'failed') {
      return {
        className: 'bg-red-500',
        borderClass: 'border-2 border-red-500',
        icon: null
      }
    } else {
      return {
        className: 'bg-blue-500',
        borderClass: 'border border-blue-500',
        icon: null
      }
    }
  }, [getPostStatus])

  // Check if post has media
  const hasMedia = useCallback((post: ScheduledPost): boolean => {
    return !!(post.content?.mediaUrls && post.content.mediaUrls.length > 0)
  }, [])

  // Get media type for a post (returns 'image', 'video', or null)
  const getMediaType = useCallback((post: ScheduledPost): 'image' | 'video' | null => {
    if (!post.content?.mediaUrls || post.content.mediaUrls.length === 0) {
      return null
    }
    
    // Check first media URL to determine type
    const firstUrl = post.content.mediaUrls[0]
    // Extract path from Firebase Storage URL or use URL directly
    let path = firstUrl
    if (firstUrl.startsWith('/api/image/proxy?url=')) {
      const decodedUrl = decodeURIComponent(firstUrl.split('url=')[1] || '')
      path = decodedUrl
    }
    
    const pathMatch = path.match(/\/o\/(.+?)(\?|$)/) || path.match(/storage\.googleapis\.com\/(.+?)(\?|$)/)
    const extractedPath = pathMatch ? decodeURIComponent(pathMatch[1]) : path
    
    const mediaType = detectMediaTypeFromPath(extractedPath) || detectMediaTypeFromPath(firstUrl)
    
    if (mediaType === 'video') {
      return 'video'
    } else if (mediaType === 'image' || mediaType === 'gif') {
      return 'image'
    }
    
    return null
  }, [])

  // Toggle status filter
  const toggleStatusFilter = useCallback((status: 'scheduled' | 'published' | 'failed') => {
    setStatusFilter(prev => {
      const updated = new Set(prev)
      if (updated.has(status)) {
        updated.delete(status)
      } else {
        updated.add(status)
      }
      return updated
    })
  }, [])

  // Toggle platform filter
  const togglePlatformFilter = useCallback((platform: string) => {
    setPlatformFilter(prev => {
      const updated = new Set(prev)
      if (updated.has(platform)) {
        updated.delete(platform)
      } else {
        updated.add(platform)
      }
      return updated
    })
  }, [])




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

  const handleDragStart = (e: React.DragEvent<HTMLElement>, postId: string, currentOffset: number, dayIndex?: number) => {
    // Disable drag on mobile
    if (isMobile) {
      e.preventDefault()
      return
    }
    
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
      // Initialize with current position and day index to avoid jump
      setDraggedPost({ postId, previewOffset: currentOffset, dayIndex })
    } else if (viewMode === 'month') {
      // For monthly view, just track that we're dragging
      setDraggedPost({ postId, previewOffset: 0 })
    }
  }

  const handleDragEnd = () => {
    // Clear drag state if user cancels the drag
    setDraggedPost(null)
    setDragOverDayIndex(null)
    // Small delay to prevent click event from firing immediately after drag
    setTimeout(() => setIsDragging(false), 100)
  }

  const handleDragOverDay = (e: React.DragEvent<HTMLDivElement>, dayIndex?: number) => {
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    
    // In month view, track which day cell is being dragged over for visual feedback
    if (viewMode === 'month') {
      const dayIdx = parseInt(e.currentTarget.getAttribute('data-day-index') || '-1')
      if (dayIdx >= 0) {
        setDragOverDayIndex(dayIdx)
      }
    }
    
    // In week view, snap to one of 4 positions per hour and track which day column
    if (viewMode === 'week' && draggedPost && dayIndex !== undefined) {
      const container = e.currentTarget as HTMLDivElement
      const rect = container.getBoundingClientRect()
      const y = e.clientY - rect.top
      const containerHeight = typeof window !== 'undefined' ? window.innerHeight - 160 : 600
      const hourHeight = (containerHeight / 24) * 1.5 // Make hours 50% taller
      const maxHeight = hourHeight * 24 // Total calendar height with multiplier
      
      // Clamp y to valid range (0 to adjusted calendar height)
      const yInGrid = Math.max(0, Math.min(y, maxHeight - 1))
      
      // Determine which hour we're in (0-23)
      const hour = Math.min(23, Math.floor(yInGrid / hourHeight))
      const positionInHour = (yInGrid % hourHeight) / hourHeight
      
      // Determine which slot based on position in hour
      // Use 4 slots: :00, :15, :30, :45
      let slotOffset: number
      if (positionInHour < 0.125) {
        // Top 12.5% of hour -> Slot 1 -> snap to :00
        slotOffset = 0 // 0% = :00
      } else if (positionInHour < 0.375) {
        // 12.5% to 37.5% of hour -> Slot 2 -> snap to :15
        slotOffset = 0.25 // 25% = :15
      } else if (positionInHour < 0.625) {
        // 37.5% to 62.5% of hour -> Slot 3 -> snap to :30
        slotOffset = 0.5 // 50% = :30
      } else {
        // 62.5% to 100% of hour -> Slot 4 -> snap to :45
        slotOffset = 0.75 // 75% = :45
      }
      
      // Calculate snapped position
      const snappedY = hour * hourHeight + (slotOffset * hourHeight)
      setDraggedPost({ ...draggedPost, previewOffset: snappedY, dayIndex })
    }
  }

  const handleDropOnDay = async (e: React.DragEvent<HTMLDivElement>, targetDate: Date) => {
    e.preventDefault()
    e.stopPropagation()

    // Disable drop on mobile
    if (isMobile) {
      return
    }

    // Clear drag over state
    setDragOverDayIndex(null)

    const postId = e.dataTransfer.getData('application/x-post-id')
    if (!postId) {
      setDraggedPost(null)
      return
    }

    // Extract original post ID if this is an expanded post
    const originalPostId = getOriginalPostId(postId)
    
    // Find the original post in filteredPosts (not displayPosts, since we need the full post data)
    const post = filteredPosts.find(p => p.id === originalPostId)
    if (!post) {
      setDraggedPost(null)
      return
    }

    const newDate = new Date(targetDate)
    let finalOffset = 0
    
    if (viewMode === 'week' && draggedPost) {
      const containerHeight = typeof window !== 'undefined' ? window.innerHeight - 160 : 600
      const hourHeight = (containerHeight / 24) * 1.5 // Make hours 50% taller
      const maxHeight = hourHeight * 24 // Total calendar height with multiplier
      
      // Calculate which hour and slot from preview offset
      // Clamp offset to valid range (leave a small margin to avoid edge cases)
      const maxOffset = maxHeight - 1
      const clampedOffset = Math.max(0, Math.min(draggedPost.previewOffset, maxOffset))
      const hourFloat = clampedOffset / hourHeight
      const hour = Math.min(23, Math.floor(hourFloat))
      const positionInHour = hourFloat - hour
      
      // Determine minutes based on slot
      // Use 4 slots: :00, :15, :30, :45
      let minutes: number
      if (positionInHour < 0.125 || Math.abs(positionInHour) < 0.001) {
        // Slot 1 -> snap to :00
        minutes = 0
      } else if (positionInHour < 0.375) {
        // Slot 2 -> snap to :15
        minutes = 15
      } else if (positionInHour < 0.625) {
        // Slot 3 -> snap to :30
        minutes = 30
      } else {
        // Slot 4 -> snap to :45
        minutes = 45
      }
      
      // Ensure hour doesn't exceed 23 and minutes don't exceed 59
      const finalHour = Math.min(23, hour)
      const finalMinutes = Math.min(59, minutes)
      newDate.setHours(finalHour, finalMinutes, 0, 0)
      finalOffset = clampedOffset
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
      if (!user?.uid) {
        toast.error(t('toasts.failedToReschedule') || 'User not authenticated')
        return
      }
      
      const token = await user.getIdToken()
      const res = await fetch('/api/posts/update', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({
          postId: originalPostId,
          scheduledFor: newDate.toISOString(),
          userId: user.uid
        })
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
  const today = useMemo(() => {
    const d = new Date()
    d.setHours(0, 0, 0, 0)
    return d
  }, [])

  // Helper function to check if a date is in the past
  const isPastDate = useCallback((date: Date) => {
    const dateToCheck = new Date(date)
    dateToCheck.setHours(0, 0, 0, 0)
    return dateToCheck < today
  }, [today])

  return (
    <div className="h-full flex flex-col bg-gradient-to-br from-gray-50 to-white dark:from-palette-dark dark:to-palette-dark overflow-hidden" style={{ overflow: 'hidden', height: '100%' }}>
      {/* Header */}
      <header className="flex flex-col md:flex-row md:h-20 shrink-0 px-4 md:px-8 bg-white/80 dark:bg-palette-dark/80 backdrop-blur-sm border-b border-gray-200 dark:border-palette-cream/10 shadow-sm">
        {/* Mobile: First Row - Toggles */}
        <div className="flex md:hidden items-center justify-center gap-1 py-2 border-b border-gray-200 dark:border-palette-cream/10">
          {/* Aggregation Mode Toggle */}
          <div className="flex gap-1 bg-gray-50 dark:bg-palette-dark-lighter p-1 rounded-lg border border-gray-200 dark:border-gray-700 shadow-sm">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setAggregationMode('aggregated')}
              className={aggregationMode === 'aggregated' 
                ? 'bg-white dark:bg-palette-dark text-gray-900 dark:text-palette-cream hover:bg-gray-50 dark:hover:bg-palette-dark-lighter shadow-sm font-semibold border border-gray-200 dark:border-gray-700 text-xs px-2' 
                : 'text-gray-600 dark:text-palette-cream/70 hover:bg-white/50 dark:hover:bg-palette-dark-lighter/50 hover:text-gray-900 dark:hover:text-palette-cream font-medium text-xs px-2'}
              title={t('aggregationMode.aggregated') || 'Aggregated'}
            >
              {t('aggregationMode.aggregated') || 'Aggregated'}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setAggregationMode('publications')}
              className={aggregationMode === 'publications' 
                ? 'bg-white dark:bg-palette-dark text-gray-900 dark:text-palette-cream hover:bg-gray-50 dark:hover:bg-palette-dark-lighter shadow-sm font-semibold border border-gray-200 dark:border-gray-700 text-xs px-2' 
                : 'text-gray-600 dark:text-palette-cream/70 hover:bg-white/50 dark:hover:bg-palette-dark-lighter/50 hover:text-gray-900 dark:hover:text-palette-cream font-medium text-xs px-2'}
              title={t('aggregationMode.publications') || 'Publications'}
            >
              {t('aggregationMode.publications') || 'Publications'}
            </Button>
          </div>

          {/* View Mode Toggle */}
          <div className="flex gap-1 bg-gray-50 dark:bg-palette-dark-lighter p-1 rounded-lg border border-gray-200 dark:border-gray-700 shadow-sm">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setViewMode('month')}
              className={viewMode === 'month' 
                ? 'bg-white dark:bg-palette-dark text-gray-900 dark:text-palette-cream hover:bg-gray-50 dark:hover:bg-palette-dark-lighter shadow-sm font-semibold border border-gray-200 dark:border-gray-700 text-xs px-2' 
                : 'text-gray-600 dark:text-palette-cream/70 hover:bg-white/50 dark:hover:bg-palette-dark-lighter/50 hover:text-gray-900 dark:hover:text-palette-cream font-medium text-xs px-2'}
            >
              {t('viewModes.month')}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setViewMode('week')}
              className={viewMode === 'week' 
                ? 'bg-white dark:bg-palette-dark text-gray-900 dark:text-palette-cream hover:bg-gray-50 dark:hover:bg-palette-dark-lighter shadow-sm font-semibold border border-gray-200 dark:border-gray-700 text-xs px-2' 
                : 'text-gray-600 dark:text-palette-cream/70 hover:bg-white/50 dark:hover:bg-palette-dark-lighter/50 hover:text-gray-900 dark:hover:text-palette-cream font-medium text-xs px-2'}
            >
              {t('viewModes.week')}
            </Button>
          </div>
        </div>

        {/* Mobile: Second Row - Navigation and Date / Desktop: Single Row */}
        <div className="flex items-center justify-between py-2 md:py-0 md:w-full md:h-full">
          <div className="flex items-center gap-2 md:gap-6 min-w-0">
            {/* Navigation Controls */}
            <div className="flex items-center gap-0 bg-white dark:bg-palette-dark border border-gray-200 dark:border-palette-cream/10 rounded-lg overflow-hidden shadow-sm">
              <Button
                variant="ghost"
                size="icon"
                onClick={goToPrevious}
                className="h-8 w-8 md:h-10 md:w-10 hover:bg-gray-50 dark:hover:bg-muted transition-all rounded-none border-r border-gray-200 dark:border-palette-cream/10"
              >
                <ChevronLeft className="h-4 w-4 md:h-5 md:w-5 text-gray-700 dark:text-palette-cream" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                onClick={goToNext}
                className="h-8 w-8 md:h-10 md:w-10 hover:bg-gray-50 dark:hover:bg-muted transition-all rounded-none"
              >
                <ChevronRight className="h-4 w-4 md:h-5 md:w-5 text-gray-700 dark:text-palette-cream" />
              </Button>
            </div>

            {/* Month and Year */}
            <div className="flex flex-col">
              <h2 className="text-base md:text-3xl font-bold text-gray-900 dark:text-palette-cream tracking-tight">
                {monthNames[currentDate.getMonth()]} {currentDate.getFullYear()}
              </h2>
              {/* Week subtitle if in week view */}
              {viewMode === 'week' && (
                <p className="text-xs md:text-sm text-gray-500 dark:text-palette-cream/70 font-medium mt-0.5">
                  {t('weekOf')} {getStartOfWeek(currentDate).toLocaleDateString(locale === 'es' ? 'es-ES' : 'en-US', { month: 'short', day: 'numeric' })}
                </p>
              )}
            </div>
          </div>
          
          {/* Desktop: Toggles */}
          <div className="hidden md:flex items-center gap-3 flex-shrink-0">
            {/* Aggregation Mode Toggle */}
            <div className="flex gap-1 bg-gray-50 dark:bg-palette-dark-lighter p-1 rounded-lg border border-gray-200 dark:border-gray-700 shadow-sm">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setAggregationMode('aggregated')}
                className={aggregationMode === 'aggregated' 
                  ? 'bg-white dark:bg-palette-dark text-gray-900 dark:text-palette-cream hover:bg-gray-50 dark:hover:bg-palette-dark-lighter shadow-sm font-semibold border border-gray-200 dark:border-gray-700' 
                  : 'text-gray-600 dark:text-palette-cream/70 hover:bg-white/50 dark:hover:bg-palette-dark-lighter/50 hover:text-gray-900 dark:hover:text-palette-cream font-medium'}
                title={t('aggregationMode.aggregated') || 'Aggregated'}
              >
                {t('aggregationMode.aggregated') || 'Aggregated'}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setAggregationMode('publications')}
                className={aggregationMode === 'publications' 
                  ? 'bg-white dark:bg-palette-dark text-gray-900 dark:text-palette-cream hover:bg-gray-50 dark:hover:bg-palette-dark-lighter shadow-sm font-semibold border border-gray-200 dark:border-gray-700' 
                  : 'text-gray-600 dark:text-palette-cream/70 hover:bg-white/50 dark:hover:bg-palette-dark-lighter/50 hover:text-gray-900 dark:hover:text-palette-cream font-medium'}
                title={t('aggregationMode.publications') || 'Publications'}
              >
                {t('aggregationMode.publications') || 'Publications'}
              </Button>
            </div>

            {/* View Mode Toggle */}
            <div className="flex gap-1 bg-gray-50 dark:bg-palette-dark-lighter p-1 rounded-lg border border-gray-200 dark:border-gray-700 shadow-sm">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setViewMode('month')}
                className={viewMode === 'month' 
                  ? 'bg-white dark:bg-palette-dark text-gray-900 dark:text-palette-cream hover:bg-gray-50 dark:hover:bg-palette-dark-lighter shadow-sm font-semibold border border-gray-200 dark:border-gray-700' 
                  : 'text-gray-600 dark:text-palette-cream/70 hover:bg-white/50 dark:hover:bg-palette-dark-lighter/50 hover:text-gray-900 dark:hover:text-palette-cream font-medium'}
              >
                {t('viewModes.month')}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setViewMode('week')}
                className={viewMode === 'week' 
                  ? 'bg-white dark:bg-palette-dark text-gray-900 dark:text-palette-cream hover:bg-gray-50 dark:hover:bg-palette-dark-lighter shadow-sm font-semibold border border-gray-200 dark:border-gray-700' 
                  : 'text-gray-600 dark:text-palette-cream/70 hover:bg-white/50 dark:hover:bg-palette-dark-lighter/50 hover:text-gray-900 dark:hover:text-palette-cream font-medium'}
              >
                {t('viewModes.week')}
              </Button>
            </div>
          </div>
        </div>
      </header>

      {/* Calendar Grid */}
      <div data-tour="calendar" data-testid="workspace-calendar" className="flex-1 flex flex-col min-h-0 px-4 overflow-hidden">
        {/* Days header */}
        {viewMode === 'month' ? (
          <div className="grid grid-cols-7 border-b border-gray-200 dark:border-palette-cream/10 shrink-0 bg-white/50 dark:bg-palette-dark/50">
            {daysOfWeek.map((day) => (
              <div
                key={day}
                className="py-3 text-center text-sm font-semibold text-gray-700 dark:text-palette-cream border-r border-gray-200 dark:border-palette-cream/10 last:border-r-0 uppercase tracking-wide"
              >
                {day}
              </div>
            ))}
          </div>
        ) : null}

        {/* Calendar body */}
        {viewMode === 'month' ? (
          <div className="flex-1 grid grid-cols-7 grid-rows-6 min-h-0 overflow-hidden bg-white dark:bg-palette-dark">
            {days.map((day, index) => {
              const posts = getPostsForDate(day.fullDate)
              const isToday = day.fullDate.toDateString() === today.toDateString()
              const isPast = isPastDate(day.fullDate)
              return (
                <div
                  key={index}
                  data-day-index={index}
                  className={`border-r border-b border-gray-200 dark:border-palette-cream/10 last:border-r-0 overflow-hidden transition-all duration-200 ${
                    day.isCurrentMonth 
                      ? isPast 
                        ? 'bg-gray-100/50 dark:bg-[#1a1a1a] hover:bg-gray-100 dark:hover:bg-palette-dark' 
                        : 'bg-white dark:bg-palette-dark hover:bg-gray-50/50 dark:hover:bg-palette-dark'
                      : 'bg-gray-50/30 dark:bg-[#1a1a1a]'
                  } ${isToday ? 'bg-primary/10 dark:bg-primary/10' : ''} ${
                    dragOverDayIndex === index && isDragging
                      ? 'ring-2 ring-accent dark:ring-accent ring-offset-1 bg-primary/20 dark:bg-primary/20 scale-[1.02]'
                      : ''
                  }`}
                  onDragOver={handleDragOverDay}
                  onDragLeave={(e) => {
                    // Only clear if we're actually leaving the day cell (not just moving to a child element)
                    const rect = e.currentTarget.getBoundingClientRect()
                    const relatedTarget = e.relatedTarget as HTMLElement | null
                    if (!relatedTarget || !e.currentTarget.contains(relatedTarget)) {
                      const x = e.clientX
                      const y = e.clientY
                      if (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) {
                        setDragOverDayIndex(null)
                      }
                    }
                  }}
                  onDrop={(e) => handleDropOnDay(e, day.fullDate)}
                >
                  <div 
                    className="p-2.5 transition-colors h-full"
                  >
                    <div className="flex items-start justify-between mb-2">
                      <span
                        className={`text-sm font-semibold ${
                          day.isCurrentMonth 
                            ? isPast 
                              ? 'text-gray-400 dark:text-palette-cream/50' 
                              : 'text-gray-900 dark:text-palette-cream'
                            : 'text-gray-400 dark:text-palette-cream/50'
                        } ${isToday ? 'bg-primary dark:bg-primary text-primary-foreground dark:text-primary-foreground rounded-full w-7 h-7 flex items-center justify-center text-xs font-bold shadow-sm' : ''}`}
                      >
                        {day.date}
                      </span>
                    </div>
                    <div className="grid grid-cols-8 gap-x-1 gap-y-1 justify-items-center px-1.5" onClick={(e) => e.stopPropagation()}>
                      {posts.slice(0, 50).map((post) => {
                        const campaign = campaigns.find(c => c.id === post.campaignId)
                        const postHasMedia = hasMedia(post)
                        const mediaType = getMediaType(post)
                        const postPlatforms = getPostPlatforms(post)
                        const firstPlatform = postPlatforms[0]
                        const platformLogo = firstPlatform ? getPlatformLogo(firstPlatform) : null
                        
                        // In publications mode, use platform icons; otherwise use dots
                        const usePlatformIcon = aggregationMode === 'publications' && platformLogo
                        
                        // In publications mode, get platform-specific status; otherwise use overall post status
                        let status: 'scheduled' | 'published' | 'failed'
                        let statusIndicator
                        
                        if (aggregationMode === 'publications' && firstPlatform) {
                          // Get platform-specific status
                          const platformStatus = getPlatformStatus(post, firstPlatform)
                          // Map platform status to display status
                          status = platformStatus === 'success' ? 'published' : platformStatus === 'failed' ? 'failed' : 'scheduled'
                          // Create status indicator based on platform status - use solid status colors
                          if (status === 'published') {
                            statusIndicator = {
                              className: 'bg-green-500',
                              borderClass: 'border-2 border-green-500'
                            }
                          } else if (status === 'failed') {
                            statusIndicator = {
                              className: 'bg-red-500',
                              borderClass: 'border-2 border-red-500'
                            }
                          } else {
                            statusIndicator = {
                              className: 'bg-blue-500',
                              borderClass: 'border border-blue-500'
                            }
                          }
                        } else {
                          // Use overall post status for aggregated mode
                          status = getPostStatus(post)
                          statusIndicator = getStatusIndicator(post)
                        }
                        
                        return (
                          <PostHoverPreviewWrapper
                            key={post.id}
                            post={post}
                            campaignName={campaign?.name}
                          >
                            <div className="relative flex items-center justify-center">
                              {usePlatformIcon ? (
                                // Platform icon representation
                                <button
                                  onClick={() => handlePostPreview(post)}
                                  draggable={!isMobile}
                                  onDragStart={(e) => handleDragStart(e, post.id, 0)}
                                  onDragEnd={handleDragEnd}
                                  title={`${t(`status.${status}`)}${postHasMedia ? ` - ${mediaType === 'video' ? 'Video' : 'Image'}` : ''} - ${post.content?.text?.slice(0, 60) || 'Post'}`}
                                  className={`relative h-6 w-6 rounded shadow-md bg-white dark:bg-palette-dark ${statusIndicator.borderClass} transition-all duration-200 flex-shrink-0 flex items-center justify-center overflow-hidden ${
                                    isDragging && !isMobile ? 'opacity-50 cursor-grabbing' : ''
                                  }`}
                                >
                                  <Image
                                    src={platformLogo}
                                    alt={firstPlatform}
                                    width={22}
                                    height={22}
                                    className={`object-contain w-full h-full ${
                                      firstPlatform === 'facebook' || firstPlatform === 'linkedin' ? 'p-1' : 'p-0.5'
                                    }`}
                                    unoptimized
                                  />
                                </button>
                              ) : (
                                // Dot representation (aggregated mode)
                                <button
                                  onClick={() => handlePostPreview(post)}
                                  draggable={!isMobile}
                                  onDragStart={(e) => handleDragStart(e, post.id, 0)}
                                  onDragEnd={handleDragEnd}
                                  title={`${t(`status.${status}`)}${postHasMedia ? ` - ${mediaType === 'video' ? 'Video' : 'Image'}` : ''} - ${post.content?.text?.slice(0, 60) || 'Post'}`}
                                  className={`relative h-4 w-4 rounded-full shadow-md ${statusIndicator.className} transition-all duration-200 flex-shrink-0 ${
                                    isDragging && !isMobile ? 'opacity-50 cursor-grabbing' : ''
                                  }`}
                                >
                                </button>
                              )}
                            </div>
                          </PostHoverPreviewWrapper>
                        )
                      })}
                      {posts.length > 50 && (
                        <span className="text-[9px] text-gray-500 dark:text-palette-cream/70 col-span-full text-center mt-0.5 font-medium">+{posts.length - 50}</span>
                      )}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        ) : (
          <div className="flex-1 min-h-0 overflow-auto bg-white dark:bg-palette-dark">
            <div className="grid grid-cols-8 gap-0 h-full">
              {/* Hour labels column */}
              {(() => {
                const containerHeight = typeof window !== 'undefined' ? window.innerHeight - 160 : 600
                const hourHeight = (containerHeight / 24) * 1.5 // Make hours 50% taller
                const totalHeight = hourHeight * 24
                return (
                  <div className="border-r border-gray-200 dark:border-palette-cream/10 bg-gray-50/50 dark:bg-[#1a1a1a] flex flex-col">
                    <div className="h-20 border-b border-gray-200 dark:border-palette-cream/10 shrink-0 bg-white/80 dark:bg-palette-dark/80 sticky top-0 z-10" />
                    <div className="grid grid-rows-24" style={{ height: `${totalHeight}px` }}>
                      {Array.from({ length: 24 }).map((_, hr) => (
                        <div key={hr} className="border-b border-gray-200 dark:border-palette-cream/10 px-3 text-xs text-gray-600 dark:text-palette-cream/70 flex items-start pt-1.5 font-medium">
                          {hr.toString().padStart(2, '0')}:00
                        </div>
                      ))}
                    </div>
                  </div>
                )
              })()}
              {/* Day columns */}
              {weekDays.map((d, i) => {
                const posts = getPostsForDate(d).sort((a, b) => a.scheduledFor.getTime() - b.scheduledFor.getTime())
                const isToday = d.toDateString() === today.toDateString()
                const isPast = isPastDate(d)
                
                const containerHeight = typeof window !== 'undefined' ? window.innerHeight - 160 : 600
                const hourHeight = (containerHeight / 24) * 1.5 // Make hours 50% taller
                
                // Helper function to determine which 15-minute slot a post belongs to
                const getTimeSlot = (hours: number, minutes: number): { hour: number; slot: 1 | 2 | 3 | 4; slotOffset: number } => {
                  // Determine slot based on minutes
                  // Use 4 slots: :00, :15, :30, :45
                  // Posts are positioned at their actual time, but grouped into slots for stacking
                  let slot: 1 | 2 | 3 | 4
                  const hour = hours
                  
                  // Position at actual time
                  const slotOffset: number = minutes / 60 // Position within the hour (0-1) - actual time position
                  
                  // Determine slot for grouping/stacking
                  if (minutes >= 0 && minutes < 7.5) {
                    // Slot 1: :00 (0 to 7.5 minutes)
                    slot = 1
                  } else if (minutes >= 7.5 && minutes < 22.5) {
                    // Slot 2: :15 (7.5 to 22.5 minutes)
                    slot = 2
                  } else if (minutes >= 22.5 && minutes < 37.5) {
                    // Slot 3: :30 (22.5 to 37.5 minutes)
                    slot = 3
                  } else {
                    // Slot 4: :45 (37.5 to 59 minutes)
                    slot = 4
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
                  
                  // Round minutes to nearest 15-minute slot for grouping
                  // This ensures posts at 08:00, 08:01, 08:14 all group together
                  let roundedMinutes = minutes
                  if (minutes >= 0 && minutes < 7.5) {
                    roundedMinutes = 0
                  } else if (minutes >= 7.5 && minutes < 22.5) {
                    roundedMinutes = 15
                  } else if (minutes >= 22.5 && minutes < 37.5) {
                    roundedMinutes = 30
                  } else {
                    roundedMinutes = 45
                  }
                  
                  return {
                    post,
                    hours,
                    minutes,
                    timeSlot,
                    slotTop,
                    slotKey: `${timeSlot.hour}-${timeSlot.slot}`, // Unique key for grouping by slot
                    hourKey: `${timeSlot.hour}`, // Key for grouping by hour only
                    exactTimeKey: `${hours}-${roundedMinutes}` // Key for rounded time matching
                  }
                })
                
                // Group posts by hour for horizontal side-by-side layout
                // Posts at the same hour should appear next to each other horizontally
                const groupedByHour = new Map<string, typeof postsWithSlots>()
                postsWithSlots.forEach(item => {
                  const existing = groupedByHour.get(item.hourKey) || []
                  existing.push(item)
                  groupedByHour.set(item.hourKey, existing)
                })
                
                // Sort posts within each hour group by time (minutes) then by post ID for consistency
                groupedByHour.forEach((group) => {
                  group.sort((a, b) => {
                    if (a.minutes !== b.minutes) {
                      return a.minutes - b.minutes
                    }
                    return a.post.id.localeCompare(b.post.id)
                  })
                })
                
                // Calculate final positions for each post
                // For cards: arrange horizontally when multiple posts are at the same hour
                const cardSpacing = 4 // Spacing between side-by-side cards
                
                const postsWithLayout = postsWithSlots.map(item => {
                  const hourGroup = groupedByHour.get(item.hourKey) || []
                  
                  // If dragging this post, use preview offset; if optimistic update exists, use that; otherwise use slot position
                  const isBeingDragged = draggedPost?.postId === item.post.id
                  const hasOptimisticUpdate = item.post.id in optimisticUpdates
                  
                  // Filter out dragged posts when calculating layout for non-dragged posts
                  const nonDraggedHourGroup = hourGroup.filter(g => draggedPost?.postId !== g.post.id)
                  const indexInHour = nonDraggedHourGroup.findIndex(g => g.post.id === item.post.id)
                  const hourGroupSize = nonDraggedHourGroup.length
                  
                  let topOffset: number
                  if (isBeingDragged) {
                    topOffset = draggedPost.previewOffset
                  } else if (hasOptimisticUpdate) {
                    topOffset = optimisticUpdates[item.post.id]
                  } else {
                    // Use the actual time position (slotTop) for vertical positioning
                    topOffset = item.slotTop
                  }
                  
                  // Calculate horizontal offset for side-by-side layout
                  // Only apply horizontal offset if there are multiple posts in the same hour (excluding dragged ones)
                  let leftOffset: number | string = 4 // Default left margin in pixels
                  let cardWidth: string = 'calc(100% - 8px)' // Default full width minus margins
                  
                  if (hourGroupSize > 1 && !isBeingDragged && !hasOptimisticUpdate) {
                    // Calculate width per card: divide available width by number of cards, accounting for spacing
                    // Formula: (100% - 8px - spacing between cards) / number of cards
                    const totalSpacing = (hourGroupSize - 1) * cardSpacing
                    cardWidth = `calc((100% - 8px - ${totalSpacing}px) / ${hourGroupSize})`
                    
                    // Calculate left offset: 4px (left margin) + index * (card width + spacing)
                    // Simplified formula: 4px + index * ((100% - 8px + spacing) / N)
                    leftOffset = `calc(4px + ${indexInHour} * ((100% - 8px + ${cardSpacing}px) / ${hourGroupSize}))`
                  }
                  
                  return {
                    ...item,
                    topOffset,
                    leftOffset,
                    cardWidth,
                    indexInGroup: indexInHour,
                    groupSize: hourGroupSize,
                    isBeingDragged,
                    hasOptimisticUpdate
                  }
                })
                
                return (
                  <div key={i} className={`border-r last:border-r-0 border-gray-200 dark:border-palette-cream/10 relative flex flex-col h-full transition-colors ${
                    isPast 
                      ? 'bg-gray-100/50 dark:bg-[#1a1a1a]' 
                      : isToday 
                        ? 'bg-primary/10 dark:bg-primary/10' 
                        : 'bg-white dark:bg-palette-dark'
                  }`}>
                    {/* Day header */}
                    <div className={`h-20 border-b border-gray-200 dark:border-palette-cream/10 flex items-center justify-center text-sm font-semibold shrink-0 backdrop-blur-sm ${
                      isPast 
                        ? 'bg-gray-100/80 dark:bg-[#1a1a1a]/80' 
                        : isToday 
                          ? 'bg-primary/20 dark:bg-primary/20' 
                          : 'bg-white/80 dark:bg-palette-dark/80'
                    }`}>
                      <span className={
                        isToday 
                          ? 'bg-primary dark:bg-primary text-primary-foreground dark:text-primary-foreground rounded-full w-7 h-7 flex items-center justify-center text-xs font-bold shadow-sm' 
                          : isPast 
                            ? 'text-gray-400 dark:text-palette-cream/50' 
                            : 'text-gray-900 dark:text-palette-cream'
                      }>
                        {d.getDate()}
                      </span>
                    </div>
                    {/* Hour grid container */}
                    <div className="relative" style={{ height: `${hourHeight * 24}px` }}>
                      {/* Hour grid lines */}
                      <div className="absolute inset-0 grid grid-rows-24 pointer-events-none">
                        {Array.from({ length: 24 }).map((_, hr) => (
                          <div key={hr} className="border-b border-gray-200 dark:border-palette-cream/10 bg-white dark:bg-palette-dark" />
                        ))}
                      </div>
                      {/* Posts positioned absolutely by time */}
                      <div 
                        className="absolute inset-0"
                        onDragOver={(e) => {
                          e.preventDefault()
                          e.stopPropagation()
                          handleDragOverDay(e, i)
                        }}
                        onDrop={(e) => {
                          e.preventDefault()
                          e.stopPropagation()
                          handleDropOnDay(e, d)
                        }}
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
                              <div className="h-0.5 bg-red-500 w-full shadow-sm" />
                              <div className="absolute -left-1.5 top-1/2 -translate-y-1/2 w-3 h-3 bg-red-500 rounded-full shadow-md border-2 border-white" />
                            </div>
                          )
                        })()}

                        {postsWithLayout.map(({ post, topOffset, leftOffset, cardWidth, isBeingDragged, hasOptimisticUpdate }) => {
                          // Hide the post in its original column if it's being dragged to a different column
                          const shouldHideInOriginalColumn = isBeingDragged && draggedPost?.dayIndex !== undefined && draggedPost.dayIndex !== i
                          if (shouldHideInOriginalColumn) {
                            return null
                          }
                          
                          const hours = post.scheduledFor.getHours()
                          const minutes = post.scheduledFor.getMinutes()
                          
                          // Display time: use preview time when dragging or optimistic update, original time otherwise
                          let displayHours = hours
                          let displayMins = minutes
                          if (isBeingDragged || hasOptimisticUpdate) {
                            const containerHeight = typeof window !== 'undefined' ? window.innerHeight - 160 : 600
                            const hourHeight = (containerHeight / 24) * 1.5 // Make hours 50% taller
                            const maxHeight = hourHeight * 24 // Total calendar height with multiplier
                            const clampedOffset = Math.max(0, Math.min(topOffset, maxHeight - 1))
                            const totalMinutes = Math.round((clampedOffset / hourHeight) * 60)
                            displayHours = Math.min(23, Math.floor(totalMinutes / 60))
                            displayMins = totalMinutes % 60
                          }
                          const time = `${displayHours.toString().padStart(2, '0')}:${displayMins.toString().padStart(2, '0')}`
                        
                          const campaign = campaigns.find(c => c.id === post.campaignId)
                          const postPlatforms = getPostPlatforms(post)
                          
                          const cardMaxHeight = Math.min(hourHeight * 0.9, 120) // Max height is 90% of hour or 120px
                          
                          return (
                            <div
                              key={post.id}
                              className={`absolute ${
                                isBeingDragged 
                                  ? 'cursor-grabbing z-20 shadow-xl' 
                                  : 'cursor-grab transition-all duration-200 z-10 hover:shadow-lg'
                              }`}
                              style={{ 
                                top: `${topOffset}px`,
                                left: typeof leftOffset === 'string' ? leftOffset : `${leftOffset}px`,
                                width: cardWidth,
                                maxHeight: `${cardMaxHeight}px`,
                                transform: isBeingDragged ? 'scale(1.05)' : 'none'
                              }}
                            >
                              <button
                                className="bg-white dark:bg-palette-dark border border-gray-300 dark:border-palette-cream/10 rounded-md shadow-sm p-2 w-full text-left hover:bg-gray-50 dark:hover:bg-muted transition-colors overflow-hidden select-none"
                                draggable={!isMobile}
                                onDragStart={(e) => {
                                  e.stopPropagation()
                                  handleDragStart(e, post.id, topOffset, i)
                                }}
                                onDragEnd={(e) => {
                                  e.stopPropagation()
                                  handleDragEnd()
                                }}
                                onClick={(e) => {
                                  // Only allow click to open dialog if not dragging
                                  if (!isDragging) {
                                    e.stopPropagation()
                                    handlePostPreview(post)
                                  }
                                }}
                              >
                                {/* Header: Time */}
                                <div className="mb-1.5">
                                  <div className="flex items-center justify-between mb-1">
                                    <span className="text-xs font-semibold text-gray-700 dark:text-palette-cream">{time}</span>
                                  </div>
                                  {/* Platform icons */}
                                  <div className="flex items-center gap-1 flex-wrap">
                                      {postPlatforms.map((platform) => {
                                        const platformLogo = getPlatformLogo(platform)
                                        return platformLogo ? (
                                          <div key={platform} className="h-3.5 w-3.5 flex items-center justify-center">
                                            <Image
                                              src={platformLogo}
                                              alt={platform}
                                              width={14}
                                              height={14}
                                              className={`object-contain w-full h-full ${
                                                platform === 'facebook' ? 'p-0' : ''
                                              }`}
                                              unoptimized
                                            />
                                          </div>
                                        ) : null
                                      })}
                                  </div>
                                </div>
                                
                                {/* Text preview */}
                                {post.content?.text && (
                                  <p className="text-xs text-gray-700 dark:text-palette-cream line-clamp-2 mb-1 leading-tight">
                                    {post.content.text}
                                  </p>
                                )}
                                
                                {/* Footer: Campaign and Media indicator */}
                                <div className="flex items-center justify-between mt-1.5">
                                  {campaign?.name && (
                                    <span className="text-[10px] text-gray-500 dark:text-palette-cream/60 truncate flex-1 mr-2">
                                      {campaign.name}
                                    </span>
                                  )}
                                </div>
                              </button>
                            </div>
                          )
                        })}
                        
                        {/* Render dragged post preview in target day column */}
                        {draggedPost && draggedPost.dayIndex === i && (() => {
                          // Find the original post
                          const originalPostId = getOriginalPostId(draggedPost.postId)
                          const draggedPostData = filteredPosts.find(p => p.id === originalPostId)
                          if (!draggedPostData) return null
                          
                          // Check if this post is already rendered in this column (shouldn't happen, but safety check)
                          const alreadyRendered = posts.some(p => p.id === originalPostId)
                          if (alreadyRendered) return null
                          
                          const campaign = campaigns.find(c => c.id === draggedPostData.campaignId)
                          const postPlatforms = getPostPlatforms(draggedPostData)
                          
                          // Calculate display time from preview offset
                          const containerHeight = typeof window !== 'undefined' ? window.innerHeight - 160 : 600
                          const hourHeight = (containerHeight / 24) * 1.5
                          const maxHeight = hourHeight * 24
                          const clampedOffset = Math.max(0, Math.min(draggedPost.previewOffset, maxHeight - 1))
                          const totalMinutes = Math.round((clampedOffset / hourHeight) * 60)
                          const displayHours = Math.min(23, Math.floor(totalMinutes / 60))
                          const displayMins = totalMinutes % 60
                          const time = `${displayHours.toString().padStart(2, '0')}:${displayMins.toString().padStart(2, '0')}`
                          
                          const cardMaxHeight = Math.min(hourHeight * 0.9, 120)
                          
                          return (
                            <div
                              key={`dragged-${draggedPost.postId}`}
                              className="absolute cursor-grabbing z-20 shadow-xl"
                              style={{ 
                                top: `${draggedPost.previewOffset}px`,
                                left: '4px',
                                width: 'calc(100% - 8px)',
                                maxHeight: `${cardMaxHeight}px`,
                                transform: 'scale(1.05)'
                              }}
                            >
                              <button
                                className="bg-white dark:bg-palette-dark border border-gray-300 dark:border-palette-cream/10 rounded-md shadow-sm p-2 w-full text-left hover:bg-gray-50 dark:hover:bg-muted transition-colors overflow-hidden select-none opacity-80"
                                draggable
                                onDragStart={(e) => {
                                  e.stopPropagation()
                                  handleDragStart(e, draggedPost.postId, draggedPost.previewOffset, i)
                                }}
                                onDragEnd={(e) => {
                                  e.stopPropagation()
                                  handleDragEnd()
                                }}
                              >
                                {/* Header: Time */}
                                <div className="mb-1.5">
                                  <div className="flex items-center justify-between mb-1">
                                    <span className="text-xs font-semibold text-gray-700 dark:text-palette-cream">{time}</span>
                                  </div>
                                  {/* Platform icons */}
                                  <div className="flex items-center gap-1 flex-wrap">
                                    {postPlatforms.map((platform) => {
                                      const platformLogo = getPlatformLogo(platform)
                                      return platformLogo ? (
                                        <div key={platform} className="h-3.5 w-3.5 flex items-center justify-center">
                                          <Image
                                            src={platformLogo}
                                            alt={platform}
                                            width={14}
                                            height={14}
                                            className={`object-contain w-full h-full ${
                                              platform === 'facebook' ? 'p-0' : ''
                                            }`}
                                            unoptimized
                                          />
                                        </div>
                                      ) : null
                                    })}
                                  </div>
                                </div>
                                
                                {/* Text preview */}
                                {draggedPostData.content?.text && (
                                  <p className="text-xs text-gray-700 dark:text-palette-cream line-clamp-2 mb-1 leading-tight">
                                    {draggedPostData.content.text}
                                  </p>
                                )}
                                
                                {/* Footer: Campaign and Media indicator */}
                                <div className="flex items-center justify-between mt-1.5">
                                  {campaign?.name && (
                                    <span className="text-[10px] text-gray-500 dark:text-palette-cream/60 truncate flex-1 mr-2">
                                      {campaign.name}
                                    </span>
                                  )}
                                </div>
                              </button>
                            </div>
                          )
                        })()}
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )}
      </div>

      {/* Aggregated Mode Legend (only in monthly view) */}
      {aggregationMode === 'aggregated' && viewMode === 'month' && (
        <div className="px-4 pb-4 border-t border-gray-200 dark:border-palette-cream/10 shrink-0 bg-white/80 dark:bg-palette-dark/80 backdrop-blur-sm">
          <div className="mt-4 pt-4">
            {/* Status Indicators Legend */}
            <div>
              <h3 className="text-xs font-semibold text-gray-700 dark:text-palette-cream mb-2 uppercase tracking-wide">
                {t('legend.status') || 'Status'}
              </h3>
              <div className="flex items-center gap-4 flex-wrap">
                <button
                  onClick={() => toggleStatusFilter('published')}
                  className="flex items-center gap-2 px-2 py-1 cursor-pointer hover:opacity-80 transition-all rounded-md hover:bg-gray-50 dark:hover:bg-muted"
                  title={statusFilter.has('published') ? t('clickToHide') : t('clickToShow')}
                >
                  <div className={`h-4 w-4 rounded-full shadow-md bg-green-500 ${statusFilter.has('published') ? '' : 'opacity-30'}`} />
                  <span className={`text-xs font-semibold ${statusFilter.has('published') ? 'text-gray-800 dark:text-palette-cream' : 'text-gray-400 dark:text-muted-foreground line-through'}`}>
                    {t('status.published') || 'Published'}
                  </span>
                </button>
                <button
                  onClick={() => toggleStatusFilter('failed')}
                  className="flex items-center gap-2 px-2 py-1 cursor-pointer hover:opacity-80 transition-all rounded-md hover:bg-gray-50 dark:hover:bg-muted"
                  title={statusFilter.has('failed') ? t('clickToHide') : t('clickToShow')}
                >
                  <div className={`h-4 w-4 rounded-full shadow-md bg-red-500 ${statusFilter.has('failed') ? '' : 'opacity-30'}`} />
                  <span className={`text-xs font-semibold ${statusFilter.has('failed') ? 'text-gray-800 dark:text-palette-cream' : 'text-gray-400 dark:text-muted-foreground line-through'}`}>
                    {t('status.failed') || 'Failed'}
                  </span>
                </button>
                <button
                  onClick={() => toggleStatusFilter('scheduled')}
                  className="flex items-center gap-2 px-2 py-1 cursor-pointer hover:opacity-80 transition-all rounded-md hover:bg-gray-50 dark:hover:bg-muted"
                  title={statusFilter.has('scheduled') ? t('clickToHide') : t('clickToShow')}
                >
                  <div className={`h-4 w-4 rounded-full shadow-md bg-blue-500 ${statusFilter.has('scheduled') ? '' : 'opacity-30'}`} />
                  <span className={`text-xs font-semibold ${statusFilter.has('scheduled') ? 'text-gray-800 dark:text-palette-cream' : 'text-gray-400 dark:text-muted-foreground line-through'}`}>
                    {t('status.scheduled') || 'Scheduled'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Platform Legend (only in publications mode and monthly view) */}
      {aggregationMode === 'publications' && viewMode === 'month' && availablePlatforms.length > 0 && (
        <div className="px-4 pb-4 border-t border-gray-200 dark:border-palette-cream/10 shrink-0 bg-white/80 dark:bg-palette-dark/80 backdrop-blur-sm">
          <div className="mt-4 pt-4">
            {/* Platform Colors Legend */}
            <div className="mb-4">
              <h3 className="text-xs font-semibold text-gray-700 dark:text-palette-cream mb-2 uppercase tracking-wide">
                {t('legend.platforms') || 'Platforms'}
              </h3>
              <div className="flex items-center gap-4 flex-wrap">
                {availablePlatforms.map((platform) => {
                  const platformNames: Record<string, string> = {
                    'x': t('platforms.x'),
                    'linkedin': t('platforms.linkedin'),
                    'facebook': t('platforms.facebook'),
                    'threads': t('platforms.threads'),
                    'youtube': t('platforms.youtube'),
                    'instagram': t('platforms.instagram'),
                    'tiktok': t('platforms.tiktok'),
                    'pinterest': t('platforms.pinterest'),
                  }
                  const platformName = platformNames[platform] || platform
                  const platformLogo = getPlatformLogo(platform)
                  const isVisible = platformFilter.size === 0 || platformFilter.has(platform)
                  
                  return (
                    <button
                      key={platform}
                      onClick={() => togglePlatformFilter(platform)}
                      className="flex items-center gap-2 cursor-pointer hover:opacity-80 transition-all px-2 py-1 rounded-md hover:bg-gray-50 dark:hover:bg-muted"
                      title={isVisible ? t('clickToHide') : t('clickToShow')}
                    >
                      {platformLogo ? (
                        <div className={`relative h-4 w-4 ${isVisible ? '' : 'opacity-30'}`}>
                          <Image
                            src={platformLogo}
                            alt={platformName}
                            fill
                            className="object-contain"
                          />
                        </div>
                      ) : (
                        <div className={`h-3 w-3 rounded-full shadow-md bg-gray-400 ${isVisible ? '' : 'opacity-30'}`} />
                      )}
                      <span className={`text-xs font-semibold ${isVisible ? 'text-gray-800 dark:text-palette-cream' : 'text-gray-400 dark:text-muted-foreground line-through'}`}>
                        {platformName}
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>
            
            {/* Status Indicators Legend */}
            <div>
              <h3 className="text-xs font-semibold text-gray-700 dark:text-palette-cream mb-2 uppercase tracking-wide">
                {t('legend.status') || 'Status'}
              </h3>
              <div className="flex items-center gap-4 flex-wrap">
                <button
                  onClick={() => toggleStatusFilter('published')}
                  className="flex items-center gap-2 px-2 py-1 cursor-pointer hover:opacity-80 transition-all rounded-md hover:bg-gray-50 dark:hover:bg-muted"
                  title={statusFilter.has('published') ? t('clickToHide') : t('clickToShow')}
                >
                  <div className={`h-6 w-6 rounded shadow-md bg-green-500 ${statusFilter.has('published') ? '' : 'opacity-30'}`}>
                  </div>
                  <span className={`text-xs font-semibold ${statusFilter.has('published') ? 'text-gray-800 dark:text-palette-cream' : 'text-gray-400 dark:text-muted-foreground line-through'}`}>
                    {t('status.published') || 'Published'}
                  </span>
                </button>
                <button
                  onClick={() => toggleStatusFilter('failed')}
                  className="flex items-center gap-2 px-2 py-1 cursor-pointer hover:opacity-80 transition-all rounded-md hover:bg-gray-50 dark:hover:bg-muted"
                  title={statusFilter.has('failed') ? t('clickToHide') : t('clickToShow')}
                >
                  <div className={`h-6 w-6 rounded shadow-md bg-red-500 ${statusFilter.has('failed') ? '' : 'opacity-30'}`}>
                  </div>
                  <span className={`text-xs font-semibold ${statusFilter.has('failed') ? 'text-gray-800 dark:text-palette-cream' : 'text-gray-400 dark:text-muted-foreground line-through'}`}>
                    {t('status.failed') || 'Failed'}
                  </span>
                </button>
                <button
                  onClick={() => toggleStatusFilter('scheduled')}
                  className="flex items-center gap-2 px-2 py-1 cursor-pointer hover:opacity-80 transition-all rounded-md hover:bg-gray-50 dark:hover:bg-muted"
                  title={statusFilter.has('scheduled') ? t('clickToHide') : t('clickToShow')}
                >
                  <div className={`h-6 w-6 rounded shadow-md bg-blue-500 ${statusFilter.has('scheduled') ? '' : 'opacity-30'}`}>
                  </div>
                  <span className={`text-xs font-semibold ${statusFilter.has('scheduled') ? 'text-gray-800 dark:text-palette-cream' : 'text-gray-400 dark:text-muted-foreground line-through'}`}>
                    {t('status.scheduled') || 'Scheduled'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Post Details Modal */}
      {selectedPostForPreview && (
        <PostDetailsModal
          post={selectedPostForPreview}
          campaign={campaigns.find(c => c.id === selectedPostForPreview.campaignId)}
          socialAccounts={socialAccounts}
          open={!!selectedPostForPreview}
          onOpenChange={(open) => {
            if (!open) {
              setSelectedPostForPreview(null)
            }
          }}
          onUpdate={async () => {
            await refreshPosts()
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
            const token = await user.getIdToken()
            const response = await fetch('/api/posts/delete', {
              method: 'DELETE',
              headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`,
              },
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

