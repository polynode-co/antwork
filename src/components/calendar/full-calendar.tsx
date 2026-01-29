'use client'

import React, { useMemo, useState, useCallback } from 'react'
import { Button } from '@/components/ui/button'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { toast } from 'sonner'
import Image from 'next/image'
import { PostHoverPreviewWrapper } from '@/components/posts/previews/post-hover-preview'
import { ScheduledPost, Campaign, SocialAccount } from '@/types/database'
import { getPostPlatformAccounts, getPostOverallStatus, getPlatformStatus } from '@/components/posts/shared/table-utils'
import { getPlatformLogo } from '@/lib/platform-utils'
import { detectMediaTypeFromPath } from '@/lib/platforms/common/media-specs'
import { useIsMobile } from '@/hooks/use-mobile'

export interface FullCalendarTranslations {
  viewModes: {
    month: string
    week: string
  }
  aggregationMode: {
    aggregated: string
    publications: string
  }
  weekOf: string
  legend: {
    status: string
    platforms: string
  }
  status: {
    published: string
    failed: string
    scheduled: string
  }
  platforms: {
    x: string
    linkedin: string
    facebook: string
    threads: string
    youtube: string
    instagram: string
    tiktok: string
    pinterest: string
  }
  clickToHide: string
  clickToShow: string
  toasts: {
    cannotReschedulePast: string
    postRescheduled: string
    failedToReschedule: string
  }
  months: {
    january: string
    february: string
    march: string
    april: string
    may: string
    june: string
    july: string
    august: string
    september: string
    october: string
    november: string
    december: string
  }
  daysOfWeek: {
    monday: string
    tuesday: string
    wednesday: string
    thursday: string
    friday: string
    saturday: string
    sunday: string
  }
  // For review mode
  pendingReview?: string
  scheduled?: string
}

export interface FullCalendarProps {
  // Posts to display
  posts: ScheduledPost[]
  // Optional: draft posts to show with dashed style (for review mode)
  draftPosts?: ScheduledPost[]
  // Campaign data
  campaigns: Campaign[]
  // Social accounts for platform resolution
  socialAccounts: SocialAccount[]
  // Optional: highlight current campaign
  currentCampaignId?: string
  // Callback when post is clicked
  onPostClick?: (post: ScheduledPost) => void
  // Callback to refresh posts after update
  refreshPosts?: () => Promise<void>
  // User for auth (required for drag-drop updates)
  user?: { uid: string; getIdToken: () => Promise<string> } | null
  // Translations
  t: FullCalendarTranslations
  // Locale for date formatting
  locale?: string
  // Disable drag-and-drop (for review mode)
  readOnly?: boolean
  // Optional initial date
  initialDate?: Date
  // Optional class name
  className?: string
  // Show draft posts as simple time markers instead of full posts (for plan page)
  markerMode?: boolean
}

export function FullCalendar({
  posts,
  draftPosts = [],
  campaigns,
  socialAccounts,
  currentCampaignId,
  onPostClick,
  refreshPosts,
  user,
  t,
  locale = 'en',
  readOnly = false,
  initialDate,
  className = '',
  markerMode = false,
}: FullCalendarProps) {
  const isMobile = useIsMobile()

  const [currentDate, setCurrentDate] = useState(initialDate || new Date())
  const [viewMode, setViewMode] = useState<'month' | 'week'>('month')
  const [groupBy] = useState<'campaign' | 'platform'>('campaign')
  const [statusFilter, setStatusFilter] = useState<Set<'scheduled' | 'published' | 'failed' | 'draft'>>(
    new Set<'scheduled' | 'published' | 'failed' | 'draft'>(['scheduled', 'published', 'failed', 'draft'])
  )
  const [platformFilter, setPlatformFilter] = useState<Set<string>>(new Set())
  const [aggregationMode, setAggregationMode] = useState<'aggregated' | 'publications'>('aggregated')

  // Create set of draft post IDs
  const draftPostIds = useMemo(() => new Set(draftPosts.map(p => p.id)), [draftPosts])

  // Helper to check if a post is a draft (handles expanded IDs like "planned-0-linkedin")
  const isDraftPost = useCallback((postId: string): boolean => {
    if (draftPostIds.has(postId)) return true
    // Check if the base ID (without platform suffix) is a draft
    const baseId = postId.replace(/-[a-z]+$/, '')
    return draftPostIds.has(baseId)
  }, [draftPostIds])

  // Combine posts with draft posts
  const allPosts = useMemo(() => {
    const combined = [...posts.filter(p => !draftPostIds.has(p.id)), ...draftPosts]
    return combined
  }, [posts, draftPosts, draftPostIds])

  // Helper function to get unique platforms from a post
  const getPostPlatforms = useCallback((post: ScheduledPost): string[] => {
    const supportedPlatforms = ['x', 'linkedin', 'facebook', 'threads', 'youtube', 'instagram', 'tiktok', 'pinterest']
    const platformSet = new Set<string>()

    for (const platformOrId of post.platforms) {
      if (supportedPlatforms.includes(platformOrId)) {
        platformSet.add(platformOrId)
      } else {
        const account = socialAccounts.find(acc => acc.id === platformOrId)
        if (account && account.platform) {
          platformSet.add(account.platform)
        }
      }
    }

    return Array.from(platformSet)
  }, [socialAccounts])

  // Calculate post statuses
  const postsWithStatus = useMemo(() => {
    return allPosts.map(post => {
      const isDraft = isDraftPost(post.id)
      if (isDraft) {
        return { post, status: 'draft' as const, platformAccounts: [] }
      }
      const platformAccounts = getPostPlatformAccounts(post, socialAccounts)
      const overallStatus = getPostOverallStatus(post, socialAccounts, platformAccounts)
      const displayStatus: 'scheduled' | 'published' | 'failed' = overallStatus === 'success' ? 'published' : overallStatus === 'failed' ? 'failed' : 'scheduled'
      return { post, status: displayStatus, platformAccounts }
    })
  }, [allPosts, socialAccounts, isDraftPost])

  // Get all unique platforms from posts
  const availablePlatforms = useMemo(() => {
    const platformSet = new Set<string>()
    postsWithStatus.forEach(({ post }) => {
      const platforms = getPostPlatforms(post)
      platforms.forEach(p => platformSet.add(p))
    })
    return Array.from(platformSet).sort()
  }, [postsWithStatus, getPostPlatforms])

  // Initialize platform filter
  React.useEffect(() => {
    if (platformFilter.size === 0 && availablePlatforms.length > 0) {
      setPlatformFilter(new Set(availablePlatforms))
    }
  }, [availablePlatforms, platformFilter.size])

  // Filter posts
  const filteredPosts = useMemo(() => {
    let filtered = postsWithStatus
      .filter(({ status }) => statusFilter.has(status))
      .map(({ post }) => post)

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
    const parts = postId.split('-')
    if (parts.length > 1) {
      return parts.slice(0, -1).join('-')
    }
    return postId
  }, [])

  // Transform posts based on aggregation mode
  const displayPosts = useMemo(() => {
    if (aggregationMode === 'aggregated') {
      return filteredPosts
    } else {
      const expandedPosts: ScheduledPost[] = []
      filteredPosts.forEach(post => {
        const platforms = getPostPlatforms(post)
        platforms.forEach(platform => {
          if (platformFilter.size === 0 || platformFilter.has(platform)) {
            const expandedPost: ScheduledPost = {
              ...post,
              id: `${post.id}-${platform}`,
              platforms: [platform] as ScheduledPost['platforms']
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
  const [, setOptimisticUpdates] = useState<Record<string, number>>({})
  const [dragOverDayIndex, setDragOverDayIndex] = useState<number | null>(null)

  // Campaign colors
  const campaignColors = useMemo(() => {
    const colors = ['bg-palette-gold', 'bg-blue-400', 'bg-green-400', 'bg-purple-400', 'bg-pink-400', 'bg-orange-400', 'bg-indigo-400', 'bg-teal-400']
    const map = new Map<string, string>()

    if (currentCampaignId) {
      map.set(currentCampaignId, colors[0])
    }

    const otherCampaigns = campaigns.filter(c => c.id !== currentCampaignId)
    otherCampaigns.forEach((campaign, index) => {
      const colorIndex = currentCampaignId ? (index + 1) % colors.length : index % colors.length
      map.set(campaign.id, colors[colorIndex])
    })

    return map
  }, [campaigns, currentCampaignId])

  // Track visible groups
  const [visibleGroups, setVisibleGroups] = useState<Set<string>>(new Set())

  // Get available groups
  const availableGroups = useMemo(() => {
    if (groupBy === 'campaign') {
      const campaignIds = Array.from(new Set(filteredPosts.map(p => p.campaignId).filter(Boolean)))
      return campaignIds.map(id => ({ type: 'campaign' as const, id: id!, name: campaigns.find(c => c.id === id)?.name || 'Unknown' }))
    } else {
      const platformSet = new Set<string>()
      filteredPosts.forEach(post => {
        const platforms = getPostPlatforms(post)
        platforms.forEach(p => platformSet.add(p))
      })
      return Array.from(platformSet).sort().map(platform => ({
        type: 'platform' as const,
        id: platform,
        name: t.platforms[platform as keyof typeof t.platforms] || platform
      }))
    }
  }, [groupBy, filteredPosts, campaigns, getPostPlatforms, t])

  // Initialize visible groups
  const groupIdsKey = useMemo(() => availableGroups.map(g => g.id).sort().join(','), [availableGroups])
  const prevGroupByRef = React.useRef(groupBy)

  React.useEffect(() => {
    const groupIds = groupIdsKey ? groupIdsKey.split(',').filter(Boolean) : []
    const additionalGroups: string[] = []
    if (groupBy === 'campaign' && filteredPosts.some(p => !p.campaignId)) {
      additionalGroups.push('no-campaign')
    }
    const allGroupIds = [...groupIds, ...additionalGroups]

    const groupByChanged = prevGroupByRef.current !== groupBy
    prevGroupByRef.current = groupBy

    setVisibleGroups(prev => {
      if (groupByChanged || prev.size === 0) {
        if (allGroupIds.length > 0) {
          return new Set(allGroupIds)
        }
        return prev
      }
      const updated = new Set(prev)
      allGroupIds.forEach(id => {
        if (!updated.has(id)) {
          updated.add(id)
        }
      })
      return updated
    })
  }, [groupIdsKey, groupBy, filteredPosts])

  // Filter posts by visible groups
  const workspacePosts = useMemo(() => {
    return displayPosts.filter(post => {
      if (groupBy === 'campaign') {
        const campaignKey = post.campaignId || 'no-campaign'
        return visibleGroups.has(campaignKey)
      } else {
        const postPlatforms = getPostPlatforms(post)
        if (postPlatforms.length === 0) {
          return visibleGroups.has('no-platform')
        }
        return postPlatforms.some(platform => visibleGroups.has(platform))
      }
    })
  }, [displayPosts, visibleGroups, groupBy, getPostPlatforms])

  const monthNames = useMemo(() => ([
    t.months.january, t.months.february, t.months.march, t.months.april,
    t.months.may, t.months.june, t.months.july, t.months.august,
    t.months.september, t.months.october, t.months.november, t.months.december
  ]), [t.months])

  const daysOfWeek = useMemo(() => ([
    t.daysOfWeek.monday, t.daysOfWeek.tuesday, t.daysOfWeek.wednesday,
    t.daysOfWeek.thursday, t.daysOfWeek.friday, t.daysOfWeek.saturday, t.daysOfWeek.sunday
  ]), [t.daysOfWeek])

  // Get post status
  const getPostStatus = useCallback((post: ScheduledPost): 'scheduled' | 'published' | 'failed' | 'draft' => {
    if (isDraftPost(post.id)) return 'draft'
    const postWithStatus = postsWithStatus.find(p => p.post.id === post.id)
    return postWithStatus?.status || 'scheduled'
  }, [postsWithStatus, isDraftPost])

  // Status indicator styling
  const getStatusIndicator = useCallback((post: ScheduledPost) => {
    const status = getPostStatus(post)
    const isDraft = status === 'draft'

    if (isDraft) {
      return { className: 'bg-transparent', borderClass: 'border-2 border-dashed', isDraft: true }
    } else if (status === 'published') {
      return { className: 'bg-green-500', borderClass: 'border-2 border-green-500', isDraft: false }
    } else if (status === 'failed') {
      return { className: 'bg-red-500', borderClass: 'border-2 border-red-500', isDraft: false }
    } else {
      return { className: 'bg-blue-500', borderClass: 'border border-blue-500', isDraft: false }
    }
  }, [getPostStatus])

  // Check if post has media
  const hasMedia = useCallback((post: ScheduledPost): boolean => {
    return !!(post.content?.mediaUrls && post.content.mediaUrls.length > 0)
  }, [])

  // Get media type
  const getMediaType = useCallback((post: ScheduledPost): 'image' | 'video' | null => {
    if (!post.content?.mediaUrls || post.content.mediaUrls.length === 0) {
      return null
    }
    const firstUrl = post.content.mediaUrls[0]
    let path = firstUrl
    if (firstUrl.startsWith('/api/image/proxy?url=')) {
      const decodedUrl = decodeURIComponent(firstUrl.split('url=')[1] || '')
      path = decodedUrl
    }
    const pathMatch = path.match(/\/o\/(.+?)(\?|$)/) || path.match(/storage\.googleapis\.com\/(.+?)(\?|$)/)
    const extractedPath = pathMatch ? decodeURIComponent(pathMatch[1]) : path
    const mediaType = detectMediaTypeFromPath(extractedPath) || detectMediaTypeFromPath(firstUrl)
    if (mediaType === 'video') return 'video'
    else if (mediaType === 'image' || mediaType === 'gif') return 'image'
    return null
  }, [])

  // Toggle filters
  const toggleStatusFilter = useCallback((status: 'scheduled' | 'published' | 'failed' | 'draft') => {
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

  // Calendar calculations
  const getDaysInMonth = useCallback((date: Date) => {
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
  }, [])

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

  // Drag handlers (only if not readOnly)
  const handleDragStart = (e: React.DragEvent<HTMLElement>, postId: string, currentOffset: number, dayIndex?: number) => {
    if (readOnly || isMobile) {
      e.preventDefault()
      return
    }

    e.dataTransfer.setData('application/x-post-id', postId)
    e.dataTransfer.effectAllowed = 'move'

    const ghost = document.createElement('div')
    ghost.style.position = 'absolute'
    ghost.style.top = '-9999px'
    ghost.style.left = '-9999px'
    ghost.style.width = '1px'
    ghost.style.height = '1px'
    ghost.style.opacity = '0'
    ghost.style.pointerEvents = 'none'
    document.body.appendChild(ghost)
    e.dataTransfer.setDragImage(ghost, -9999, -9999)

    requestAnimationFrame(() => {
      if (ghost.parentNode) {
        document.body.removeChild(ghost)
      }
    })

    setIsDragging(true)
    if (viewMode === 'week') {
      setDraggedPost({ postId, previewOffset: currentOffset, dayIndex })
    } else {
      setDraggedPost({ postId, previewOffset: 0 })
    }
  }

  const handleDragEnd = () => {
    setDraggedPost(null)
    setDragOverDayIndex(null)
    setTimeout(() => setIsDragging(false), 100)
  }

  const handleDragOverDay = (e: React.DragEvent<HTMLDivElement>, dayIndex?: number) => {
    if (readOnly) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'

    if (viewMode === 'month') {
      const dayIdx = parseInt(e.currentTarget.getAttribute('data-day-index') || '-1')
      if (dayIdx >= 0) {
        setDragOverDayIndex(dayIdx)
      }
    }

    if (viewMode === 'week' && draggedPost && dayIndex !== undefined) {
      const container = e.currentTarget as HTMLDivElement
      const rect = container.getBoundingClientRect()
      const y = e.clientY - rect.top
      const containerHeight = typeof window !== 'undefined' ? window.innerHeight - 160 : 600
      const hourHeight = (containerHeight / 24) * 1.5
      const maxHeight = hourHeight * 24
      const yInGrid = Math.max(0, Math.min(y, maxHeight - 1))
      const hour = Math.min(23, Math.floor(yInGrid / hourHeight))
      const positionInHour = (yInGrid % hourHeight) / hourHeight

      let slotOffset: number
      if (positionInHour < 0.125) slotOffset = 0
      else if (positionInHour < 0.375) slotOffset = 0.25
      else if (positionInHour < 0.625) slotOffset = 0.5
      else slotOffset = 0.75

      const snappedY = hour * hourHeight + (slotOffset * hourHeight)
      setDraggedPost({ ...draggedPost, previewOffset: snappedY, dayIndex })
    }
  }

  const handleDropOnDay = async (e: React.DragEvent<HTMLDivElement>, targetDate: Date) => {
    if (readOnly) return
    e.preventDefault()
    e.stopPropagation()

    if (isMobile) return

    setDragOverDayIndex(null)

    const postId = e.dataTransfer.getData('application/x-post-id')
    if (!postId) {
      setDraggedPost(null)
      return
    }

    const originalPostId = getOriginalPostId(postId)
    const post = filteredPosts.find(p => p.id === originalPostId)
    if (!post) {
      setDraggedPost(null)
      return
    }

    const newDate = new Date(targetDate)
    let finalOffset = 0

    if (viewMode === 'week' && draggedPost) {
      const containerHeight = typeof window !== 'undefined' ? window.innerHeight - 160 : 600
      const hourHeight = (containerHeight / 24) * 1.5
      const maxHeight = hourHeight * 24
      const maxOffset = maxHeight - 1
      const clampedOffset = Math.max(0, Math.min(draggedPost.previewOffset, maxOffset))
      const hourFloat = clampedOffset / hourHeight
      const hour = Math.min(23, Math.floor(hourFloat))
      const positionInHour = hourFloat - hour

      let minutes: number
      if (positionInHour < 0.125 || Math.abs(positionInHour) < 0.001) minutes = 0
      else if (positionInHour < 0.375) minutes = 15
      else if (positionInHour < 0.625) minutes = 30
      else minutes = 45

      newDate.setHours(Math.min(23, hour), Math.min(59, minutes), 0, 0)
      finalOffset = clampedOffset
    } else {
      newDate.setHours(post.scheduledFor.getHours(), post.scheduledFor.getMinutes(), 0, 0)
    }

    if (newDate <= new Date()) {
      toast.error(t.toasts.cannotReschedulePast)
      setDraggedPost(null)
      return
    }

    setOptimisticUpdates(prev => ({ ...prev, [postId]: finalOffset }))
    setDraggedPost(null)

    try {
      if (!user?.uid) {
        toast.error(t.toasts.failedToReschedule)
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
      toast.success(t.toasts.postRescheduled)
      if (refreshPosts) await refreshPosts()
      setOptimisticUpdates(prev => {
        const newUpdates = { ...prev }
        delete newUpdates[postId]
        return newUpdates
      })
    } catch (err) {
      toast.error((err as Error).message || t.toasts.failedToReschedule)
      setOptimisticUpdates(prev => {
        const newUpdates = { ...prev }
        delete newUpdates[postId]
        return newUpdates
      })
    }
  }

  const days = useMemo(() => getDaysInMonth(currentDate), [currentDate, getDaysInMonth])
  const weekDays = useMemo(() => getDaysInWeek(currentDate), [currentDate, getDaysInWeek])
  const today = useMemo(() => {
    const d = new Date()
    d.setHours(0, 0, 0, 0)
    return d
  }, [])

  const isPastDate = useCallback((date: Date) => {
    const dateToCheck = new Date(date)
    dateToCheck.setHours(0, 0, 0, 0)
    return dateToCheck < today
  }, [today])

  // Check if we have draft posts (for showing draft legend)
  const hasDraftPosts = draftPosts.length > 0

  return (
    <div className={`h-full flex flex-col bg-gradient-to-br from-gray-50 to-white dark:from-palette-dark dark:to-palette-dark overflow-hidden ${className}`}>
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
            >
              {t.aggregationMode.aggregated}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setAggregationMode('publications')}
              className={aggregationMode === 'publications'
                ? 'bg-white dark:bg-palette-dark text-gray-900 dark:text-palette-cream hover:bg-gray-50 dark:hover:bg-palette-dark-lighter shadow-sm font-semibold border border-gray-200 dark:border-gray-700 text-xs px-2'
                : 'text-gray-600 dark:text-palette-cream/70 hover:bg-white/50 dark:hover:bg-palette-dark-lighter/50 hover:text-gray-900 dark:hover:text-palette-cream font-medium text-xs px-2'}
            >
              {t.aggregationMode.publications}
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
              {t.viewModes.month}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setViewMode('week')}
              className={viewMode === 'week'
                ? 'bg-white dark:bg-palette-dark text-gray-900 dark:text-palette-cream hover:bg-gray-50 dark:hover:bg-palette-dark-lighter shadow-sm font-semibold border border-gray-200 dark:border-gray-700 text-xs px-2'
                : 'text-gray-600 dark:text-palette-cream/70 hover:bg-white/50 dark:hover:bg-palette-dark-lighter/50 hover:text-gray-900 dark:hover:text-palette-cream font-medium text-xs px-2'}
            >
              {t.viewModes.week}
            </Button>
          </div>
        </div>

        {/* Desktop header content */}
        <div className="flex items-center justify-between py-2 md:py-0 md:w-full md:h-full">
          <div className="flex items-center gap-2 md:gap-6 min-w-0">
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

            <div className="flex flex-col">
              <h2 className="text-base md:text-3xl font-bold text-gray-900 dark:text-palette-cream tracking-tight">
                {monthNames[currentDate.getMonth()]} {currentDate.getFullYear()}
              </h2>
              {viewMode === 'week' && (
                <p className="text-xs md:text-sm text-gray-500 dark:text-palette-cream/70 font-medium mt-0.5">
                  {t.weekOf} {getStartOfWeek(currentDate).toLocaleDateString(locale === 'es' ? 'es-ES' : 'en-US', { month: 'short', day: 'numeric' })}
                </p>
              )}
            </div>
          </div>

          {/* Desktop toggles */}
          <div className="hidden md:flex items-center gap-3 flex-shrink-0">
            <div className="flex gap-1 bg-gray-50 dark:bg-palette-dark-lighter p-1 rounded-lg border border-gray-200 dark:border-gray-700 shadow-sm">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setAggregationMode('aggregated')}
                className={aggregationMode === 'aggregated'
                  ? 'bg-white dark:bg-palette-dark text-gray-900 dark:text-palette-cream hover:bg-gray-50 dark:hover:bg-palette-dark-lighter shadow-sm font-semibold border border-gray-200 dark:border-gray-700'
                  : 'text-gray-600 dark:text-palette-cream/70 hover:bg-white/50 dark:hover:bg-palette-dark-lighter/50 hover:text-gray-900 dark:hover:text-palette-cream font-medium'}
              >
                {t.aggregationMode.aggregated}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setAggregationMode('publications')}
                className={aggregationMode === 'publications'
                  ? 'bg-white dark:bg-palette-dark text-gray-900 dark:text-palette-cream hover:bg-gray-50 dark:hover:bg-palette-dark-lighter shadow-sm font-semibold border border-gray-200 dark:border-gray-700'
                  : 'text-gray-600 dark:text-palette-cream/70 hover:bg-white/50 dark:hover:bg-palette-dark-lighter/50 hover:text-gray-900 dark:hover:text-palette-cream font-medium'}
              >
                {t.aggregationMode.publications}
              </Button>
            </div>

            <div className="flex gap-1 bg-gray-50 dark:bg-palette-dark-lighter p-1 rounded-lg border border-gray-200 dark:border-gray-700 shadow-sm">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setViewMode('month')}
                className={viewMode === 'month'
                  ? 'bg-white dark:bg-palette-dark text-gray-900 dark:text-palette-cream hover:bg-gray-50 dark:hover:bg-palette-dark-lighter shadow-sm font-semibold border border-gray-200 dark:border-gray-700'
                  : 'text-gray-600 dark:text-palette-cream/70 hover:bg-white/50 dark:hover:bg-palette-dark-lighter/50 hover:text-gray-900 dark:hover:text-palette-cream font-medium'}
              >
                {t.viewModes.month}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setViewMode('week')}
                className={viewMode === 'week'
                  ? 'bg-white dark:bg-palette-dark text-gray-900 dark:text-palette-cream hover:bg-gray-50 dark:hover:bg-palette-dark-lighter shadow-sm font-semibold border border-gray-200 dark:border-gray-700'
                  : 'text-gray-600 dark:text-palette-cream/70 hover:bg-white/50 dark:hover:bg-palette-dark-lighter/50 hover:text-gray-900 dark:hover:text-palette-cream font-medium'}
              >
                {t.viewModes.week}
              </Button>
            </div>
          </div>
        </div>
      </header>

      {/* Calendar Grid */}
      <div className="flex-1 flex flex-col min-h-0 px-4 overflow-hidden">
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

        {/* Calendar body - Month view */}
        {viewMode === 'month' ? (
          <div className="flex-1 grid grid-cols-7 grid-rows-6 min-h-0 overflow-hidden bg-white dark:bg-palette-dark">
            {days.map((day, index) => {
              const dayPosts = getPostsForDate(day.fullDate)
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
                  <div className="p-2.5 transition-colors h-full">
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
                      {dayPosts.slice(0, 50).map((post) => {
                        const campaign = campaigns.find(c => c.id === post.campaignId)
                        const postHasMedia = hasMedia(post)
                        const mediaType = getMediaType(post)
                        const postPlatforms = getPostPlatforms(post)
                        const firstPlatform = postPlatforms[0]
                        const platformLogo = firstPlatform ? getPlatformLogo(firstPlatform) : null
                        const usePlatformIcon = aggregationMode === 'publications' && platformLogo
                        const isDraft = isDraftPost(post.id)

                        let status: 'scheduled' | 'published' | 'failed' | 'draft'
                        let statusIndicator

                        if (isDraft) {
                          status = 'draft'
                          const campaignColor = post.campaignId ? campaignColors.get(post.campaignId) : 'bg-gray-400'
                          const borderColor = campaignColor?.replace('bg-', 'border-') || 'border-gray-400'
                          statusIndicator = {
                            className: 'bg-transparent',
                            borderClass: `border-2 ${borderColor} border-dashed`
                          }
                        } else if (aggregationMode === 'publications' && firstPlatform) {
                          const platformStatus = getPlatformStatus(post, firstPlatform)
                          status = platformStatus === 'success' ? 'published' : platformStatus === 'failed' ? 'failed' : 'scheduled'
                          if (status === 'published') {
                            statusIndicator = { className: 'bg-green-500', borderClass: 'border-2 border-green-500' }
                          } else if (status === 'failed') {
                            statusIndicator = { className: 'bg-red-500', borderClass: 'border-2 border-red-500' }
                          } else {
                            statusIndicator = { className: 'bg-blue-500', borderClass: 'border border-blue-500' }
                          }
                        } else {
                          status = getPostStatus(post)
                          statusIndicator = getStatusIndicator(post)
                        }

                        // For aggregated mode with campaign colors
                        const campaignColor = post.campaignId ? campaignColors.get(post.campaignId) : 'bg-gray-400'

                        // In marker mode, show draft posts as simple time markers
                        if (markerMode && isDraft) {
                          const hours = post.scheduledFor.getHours()
                          const minutes = post.scheduledFor.getMinutes()
                          const time = `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}`
                          return (
                            <button
                              key={post.id}
                              onClick={() => onPostClick?.(post)}
                              className="flex items-center gap-1 bg-palette-gold/10 hover:bg-palette-gold/20 border border-dashed border-palette-gold rounded px-1.5 py-0.5 transition-colors"
                              title={`Planned at ${time}${post.content?.text ? ` - ${post.content.text.slice(0, 60)}...` : ''}`}
                            >
                              <span className="text-[10px] font-semibold text-palette-gold">{time}</span>
                            </button>
                          )
                        }

                        return (
                          <PostHoverPreviewWrapper
                            key={post.id}
                            post={post}
                            campaignName={campaign?.name}
                          >
                            <div className="relative flex items-center justify-center">
                              {usePlatformIcon ? (
                                <button
                                  onClick={() => onPostClick?.(post)}
                                  draggable={!isMobile && !readOnly && !isDraft}
                                  onDragStart={(e) => handleDragStart(e, post.id, 0)}
                                  onDragEnd={handleDragEnd}
                                  title={`${isDraft ? '(Draft) ' : ''}${t.status[status as keyof typeof t.status]}${postHasMedia ? ` - ${mediaType === 'video' ? 'Video' : 'Image'}` : ''} - ${post.content?.text?.slice(0, 60) || 'Post'}`}
                                  className={`relative h-6 w-6 rounded shadow-md bg-white dark:bg-palette-dark ${statusIndicator.borderClass} transition-all duration-200 flex-shrink-0 flex items-center justify-center overflow-hidden ${
                                    isDragging && !isMobile && !readOnly ? 'opacity-50 cursor-grabbing' : ''
                                  } ${isDraft ? 'animate-pulse' : ''}`}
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
                                <button
                                  onClick={() => onPostClick?.(post)}
                                  draggable={!isMobile && !readOnly && !isDraft}
                                  onDragStart={(e) => handleDragStart(e, post.id, 0)}
                                  onDragEnd={handleDragEnd}
                                  title={`${isDraft ? '(Draft) ' : ''}${post.content?.text?.slice(0, 60) || 'Post'}`}
                                  className={`relative h-4 w-4 rounded-full transition-all duration-200 flex-shrink-0 ${
                                    isDraft
                                      ? `bg-transparent border-2 border-dashed animate-pulse ${campaignColor?.replace('bg-', 'border-') || 'border-gray-400'}`
                                      : `${campaignColor} shadow-md`
                                  } ${
                                    isDragging && !isMobile && !readOnly ? 'opacity-50 cursor-grabbing' : ''
                                  }`}
                                />
                              )}
                            </div>
                          </PostHoverPreviewWrapper>
                        )
                      })}
                      {dayPosts.length > 50 && (
                        <span className="text-[9px] text-gray-500 dark:text-palette-cream/70 col-span-full text-center mt-0.5 font-medium">+{dayPosts.length - 50}</span>
                      )}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        ) : (
          /* Week view - simplified for now */
          <div className="flex-1 min-h-0 overflow-auto bg-white dark:bg-palette-dark">
            <div className="grid grid-cols-8 gap-0 h-full">
              {/* Hour labels column */}
              {(() => {
                const containerHeight = typeof window !== 'undefined' ? window.innerHeight - 160 : 600
                const hourHeight = (containerHeight / 24) * 1.5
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
                const dayPosts = getPostsForDate(d).sort((a, b) => a.scheduledFor.getTime() - b.scheduledFor.getTime())
                const isToday = d.toDateString() === today.toDateString()
                const isPast = isPastDate(d)

                const containerHeight = typeof window !== 'undefined' ? window.innerHeight - 160 : 600
                const hourHeight = (containerHeight / 24) * 1.5
                const postHeight = Math.min(hourHeight * 0.9, 120)
                // Use a larger height for collision detection to account for actual card content
                const collisionHeight = Math.max(hourHeight * 2, 150)

                // Calculate layout for overlapping posts
                const postsWithLayout = dayPosts.map((post, idx) => {
                  const hours = post.scheduledFor.getHours()
                  const minutes = post.scheduledFor.getMinutes()
                  const topOffset = hours * hourHeight + (minutes / 60) * hourHeight
                  const bottomOffset = topOffset + collisionHeight
                  return { post, topOffset, bottomOffset, columnIndex: 0, totalColumns: 1, originalIndex: idx }
                })

                // Group overlapping posts and assign columns
                for (let j = 0; j < postsWithLayout.length; j++) {
                  const current = postsWithLayout[j]
                  // Find all posts that overlap with the current one
                  const overlappingGroup = [current]
                  for (let k = 0; k < postsWithLayout.length; k++) {
                    if (k !== j) {
                      const other = postsWithLayout[k]
                      // Check if posts overlap vertically
                      if (current.topOffset < other.bottomOffset && current.bottomOffset > other.topOffset) {
                        if (!overlappingGroup.includes(other)) {
                          overlappingGroup.push(other)
                        }
                      }
                    }
                  }
                  // Assign columns to the group
                  if (overlappingGroup.length > 1) {
                    overlappingGroup.sort((a, b) => a.topOffset - b.topOffset || a.originalIndex - b.originalIndex)
                    overlappingGroup.forEach((p, colIdx) => {
                      p.columnIndex = colIdx
                      p.totalColumns = overlappingGroup.length
                    })
                  }
                }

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
                      <div className="absolute inset-0 grid grid-rows-24 pointer-events-none">
                        {Array.from({ length: 24 }).map((_, hr) => (
                          <div key={hr} className="border-b border-gray-200 dark:border-palette-cream/10 bg-white dark:bg-palette-dark" />
                        ))}
                      </div>
                      {/* Posts */}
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
                        {/* Current time indicator */}
                        {isToday && (() => {
                          const now = new Date()
                          const heightPx = now.getHours() * hourHeight + (now.getMinutes() / 60) * hourHeight
                          return (
                            <div className="absolute left-0 right-0 pointer-events-none z-30" style={{ top: `${heightPx}px` }}>
                              <div className="h-0.5 bg-red-500 w-full shadow-sm" />
                              <div className="absolute -left-1.5 top-1/2 -translate-y-1/2 w-3 h-3 bg-red-500 rounded-full shadow-md border-2 border-white" />
                            </div>
                          )
                        })()}

                        {postsWithLayout.map(({ post, topOffset, columnIndex, totalColumns }) => {
                          const hours = post.scheduledFor.getHours()
                          const minutes = post.scheduledFor.getMinutes()
                          const campaign = campaigns.find(c => c.id === post.campaignId)
                          const postPlatforms = getPostPlatforms(post)
                          const isDraft = isDraftPost(post.id)
                          const time = `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}`

                          // Calculate width and left position based on column layout
                          const columnWidth = (100 - 8) / totalColumns // 8% for padding
                          const leftPosition = 4 + (columnIndex * columnWidth)

                          // In marker mode, show draft posts as simple time markers
                          if (markerMode && isDraft) {
                            return (
                              <div
                                key={post.id}
                                className="absolute left-0 right-0 z-20 pointer-events-none"
                                style={{ top: `${topOffset}px` }}
                              >
                                <div className="relative flex items-center">
                                  {/* Time marker line */}
                                  <div className="absolute left-0 right-0 h-0.5 bg-palette-gold/60 border-t border-dashed border-palette-gold" />
                                  {/* Time label */}
                                  <div className="absolute -left-1 -top-2.5 bg-palette-gold text-white text-[10px] font-semibold px-1.5 py-0.5 rounded shadow-sm pointer-events-auto cursor-pointer hover:bg-palette-gold/90 transition-colors"
                                    onClick={() => onPostClick?.(post)}
                                    title={`Planned: ${time}${post.content?.text ? ` - ${post.content.text.slice(0, 60)}...` : ''}`}
                                  >
                                    {time}
                                  </div>
                                  {/* Platform icons on the right */}
                                  <div className="absolute right-2 -top-2 flex items-center gap-0.5 bg-white dark:bg-palette-dark rounded px-1 py-0.5 shadow-sm pointer-events-auto">
                                    {postPlatforms.slice(0, 3).map((platform) => {
                                      const platformLogo = getPlatformLogo(platform)
                                      return platformLogo ? (
                                        <div key={platform} className="h-3 w-3 flex items-center justify-center">
                                          <Image
                                            src={platformLogo}
                                            alt={platform}
                                            width={12}
                                            height={12}
                                            className="object-contain w-full h-full opacity-70"
                                            unoptimized
                                          />
                                        </div>
                                      ) : null
                                    })}
                                    {postPlatforms.length > 3 && (
                                      <span className="text-[9px] text-gray-500">+{postPlatforms.length - 3}</span>
                                    )}
                                  </div>
                                </div>
                              </div>
                            )
                          }

                          return (
                            <div
                              key={post.id}
                              className="absolute cursor-pointer z-10 hover:shadow-lg transition-all"
                              style={{
                                top: `${topOffset}px`,
                                left: `${leftPosition}%`,
                                width: `${columnWidth - 1}%`,
                                maxHeight: `${postHeight}px`
                              }}
                            >
                              <button
                                className={`bg-white dark:bg-palette-dark border rounded-md shadow-sm p-2 w-full text-left hover:bg-gray-50 dark:hover:bg-muted transition-colors overflow-hidden select-none ${
                                  isDraft ? 'border-dashed border-2 animate-pulse border-palette-gold' : 'border-gray-300 dark:border-palette-cream/10'
                                }`}
                                onClick={() => onPostClick?.(post)}
                              >
                                <div className="mb-1.5">
                                  <div className="flex items-center justify-between mb-1">
                                    <span className="text-xs font-semibold text-gray-700 dark:text-palette-cream">{time}</span>
                                    {isDraft && <span className="text-[10px] text-palette-gold font-medium">Draft</span>}
                                  </div>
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
                                            className="object-contain w-full h-full"
                                            unoptimized
                                          />
                                        </div>
                                      ) : null
                                    })}
                                  </div>
                                </div>
                                {post.content?.text && (
                                  <p className="text-xs text-gray-700 dark:text-palette-cream line-clamp-2 mb-1 leading-tight">
                                    {post.content.text}
                                  </p>
                                )}
                                {campaign?.name && (
                                  <span className="text-[10px] text-gray-500 dark:text-palette-cream/60 truncate block">
                                    {campaign.name}
                                  </span>
                                )}
                              </button>
                            </div>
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

      {/* Legend */}
      {viewMode === 'month' && (
        <div className="px-4 pb-4 border-t border-gray-200 dark:border-palette-cream/10 shrink-0 bg-white/80 dark:bg-palette-dark/80 backdrop-blur-sm">
          <div className="mt-4 pt-4">
            {/* Campaign Legend */}
            {aggregationMode === 'aggregated' && (
              <div className="mb-4">
                <h3 className="text-xs font-semibold text-gray-700 dark:text-palette-cream mb-2 uppercase tracking-wide">
                  Campaigns
                </h3>
                <div className="flex items-center gap-4 flex-wrap">
                  {campaigns.filter(c => filteredPosts.some(p => p.campaignId === c.id) || c.id === currentCampaignId).map(campaign => {
                    const color = campaignColors.get(campaign.id) || 'bg-gray-400'
                    const isCurrentCampaign = campaign.id === currentCampaignId
                    return (
                      <div key={campaign.id} className="flex items-center gap-2">
                        <div className={`h-4 w-4 rounded-full shadow-md ${color}`} />
                        <span className={`text-xs font-semibold ${isCurrentCampaign ? 'text-palette-gold' : 'text-gray-800 dark:text-palette-cream'}`}>
                          {campaign.name}
                          {isCurrentCampaign && ' (current)'}
                        </span>
                      </div>
                    )
                  })}
                </div>
              </div>
            )}

            {/* Draft indicator (if we have draft posts) */}
            {hasDraftPosts && aggregationMode === 'aggregated' && (
              <div className="mb-4">
                <h3 className="text-xs font-semibold text-gray-700 dark:text-palette-cream mb-2 uppercase tracking-wide">
                  Post Status
                </h3>
                <div className="flex items-center gap-4 flex-wrap">
                  <div className="flex items-center gap-2">
                    <div className="h-4 w-4 rounded-full shadow-md bg-palette-gold" />
                    <span className="text-xs font-semibold text-gray-800 dark:text-palette-cream">
                      {t.scheduled || 'Scheduled'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="h-4 w-4 rounded-full border-2 border-dashed border-palette-gold animate-pulse" />
                    <span className="text-xs font-semibold text-gray-800 dark:text-palette-cream">
                      {t.pendingReview || 'Pending Review'}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* Status Legend (for publications mode) */}
            {aggregationMode === 'publications' && (
              <div>
                <h3 className="text-xs font-semibold text-gray-700 dark:text-palette-cream mb-2 uppercase tracking-wide">
                  {t.legend.status}
                </h3>
                <div className="flex items-center gap-4 flex-wrap">
                  <button
                    onClick={() => toggleStatusFilter('published')}
                    className="flex items-center gap-2 px-2 py-1 cursor-pointer hover:opacity-80 transition-all rounded-md hover:bg-gray-50 dark:hover:bg-muted"
                    title={statusFilter.has('published') ? t.clickToHide : t.clickToShow}
                  >
                    <div className={`h-4 w-4 rounded-full shadow-md bg-green-500 ${statusFilter.has('published') ? '' : 'opacity-30'}`} />
                    <span className={`text-xs font-semibold ${statusFilter.has('published') ? 'text-gray-800 dark:text-palette-cream' : 'text-gray-400 dark:text-muted-foreground line-through'}`}>
                      {t.status.published}
                    </span>
                  </button>
                  <button
                    onClick={() => toggleStatusFilter('failed')}
                    className="flex items-center gap-2 px-2 py-1 cursor-pointer hover:opacity-80 transition-all rounded-md hover:bg-gray-50 dark:hover:bg-muted"
                    title={statusFilter.has('failed') ? t.clickToHide : t.clickToShow}
                  >
                    <div className={`h-4 w-4 rounded-full shadow-md bg-red-500 ${statusFilter.has('failed') ? '' : 'opacity-30'}`} />
                    <span className={`text-xs font-semibold ${statusFilter.has('failed') ? 'text-gray-800 dark:text-palette-cream' : 'text-gray-400 dark:text-muted-foreground line-through'}`}>
                      {t.status.failed}
                    </span>
                  </button>
                  <button
                    onClick={() => toggleStatusFilter('scheduled')}
                    className="flex items-center gap-2 px-2 py-1 cursor-pointer hover:opacity-80 transition-all rounded-md hover:bg-gray-50 dark:hover:bg-muted"
                    title={statusFilter.has('scheduled') ? t.clickToHide : t.clickToShow}
                  >
                    <div className={`h-4 w-4 rounded-full shadow-md bg-blue-500 ${statusFilter.has('scheduled') ? '' : 'opacity-30'}`} />
                    <span className={`text-xs font-semibold ${statusFilter.has('scheduled') ? 'text-gray-800 dark:text-palette-cream' : 'text-gray-400 dark:text-muted-foreground line-through'}`}>
                      {t.status.scheduled}
                    </span>
                  </button>
                  {hasDraftPosts && (
                    <button
                      onClick={() => toggleStatusFilter('draft')}
                      className="flex items-center gap-2 px-2 py-1 cursor-pointer hover:opacity-80 transition-all rounded-md hover:bg-gray-50 dark:hover:bg-muted"
                      title={statusFilter.has('draft') ? t.clickToHide : t.clickToShow}
                    >
                      <div className={`h-4 w-4 rounded-full border-2 border-dashed border-palette-gold animate-pulse ${statusFilter.has('draft') ? '' : 'opacity-30'}`} />
                      <span className={`text-xs font-semibold ${statusFilter.has('draft') ? 'text-gray-800 dark:text-palette-cream' : 'text-gray-400 dark:text-muted-foreground line-through'}`}>
                        {t.pendingReview || 'Pending Review'}
                      </span>
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Platform Legend (for publications mode) */}
            {aggregationMode === 'publications' && availablePlatforms.length > 0 && (
              <div className="mt-4">
                <h3 className="text-xs font-semibold text-gray-700 dark:text-palette-cream mb-2 uppercase tracking-wide">
                  {t.legend.platforms}
                </h3>
                <div className="flex items-center gap-4 flex-wrap">
                  {availablePlatforms.map((platform) => {
                    const platformName = t.platforms[platform as keyof typeof t.platforms] || platform
                    const platformLogo = getPlatformLogo(platform)
                    const isVisible = platformFilter.size === 0 || platformFilter.has(platform)

                    return (
                      <button
                        key={platform}
                        onClick={() => togglePlatformFilter(platform)}
                        className="flex items-center gap-2 cursor-pointer hover:opacity-80 transition-all px-2 py-1 rounded-md hover:bg-gray-50 dark:hover:bg-muted"
                        title={isVisible ? t.clickToHide : t.clickToShow}
                      >
                        {platformLogo ? (
                          <div className={`relative h-4 w-4 ${isVisible ? '' : 'opacity-30'}`}>
                            <Image src={platformLogo} alt={platformName} fill className="object-contain" />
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
            )}
          </div>
        </div>
      )}
    </div>
  )
}
