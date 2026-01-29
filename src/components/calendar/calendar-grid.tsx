'use client'

import React, { useMemo, useState, useCallback } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { PostHoverPreviewWrapper } from '@/components/posts/previews/post-hover-preview'
import { ScheduledPost, Campaign } from '@/types/database'

interface CalendarGridProps {
  // All posts to display (scheduled, published, etc.)
  posts: ScheduledPost[]
  // Optional: draft posts to display with dashed/pulsing style
  draftPosts?: ScheduledPost[]
  // Campaign data for coloring
  campaigns: Campaign[]
  // Optional: highlight current campaign
  currentCampaignId?: string
  // Callback when post is clicked
  onPostClick?: (post: ScheduledPost) => void
  // Locale for date formatting
  locale?: string
  // Optional: initial date to show
  initialDate?: Date
  // Translations
  t?: {
    scheduled?: string
    pendingReview?: string
    daysOfWeek?: string[]
  }
  // Optional: custom class name
  className?: string
}

export function CalendarGrid({
  posts,
  draftPosts = [],
  campaigns,
  currentCampaignId,
  onPostClick,
  locale = 'en',
  initialDate,
  t,
  className = '',
}: CalendarGridProps) {
  // Determine initial month from posts or current date
  const defaultDate = useMemo(() => {
    if (initialDate) return initialDate
    const firstDraftDate = draftPosts[0]?.scheduledFor
    const firstPostDate = posts[0]?.scheduledFor
    return firstDraftDate ?? firstPostDate ?? new Date()
  }, [initialDate, draftPosts, posts])

  const [currentDate, setCurrentDate] = useState(new Date(defaultDate.getFullYear(), defaultDate.getMonth(), 1))

  const goPrev = () => setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() - 1, 1))
  const goNext = () => setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 1))

  // Color palette for campaigns
  const campaignColors = useMemo(() => {
    const colors = ['bg-palette-gold', 'bg-blue-400', 'bg-green-400', 'bg-purple-400', 'bg-pink-400', 'bg-orange-400', 'bg-indigo-400', 'bg-teal-400']
    const borderColors = ['border-palette-gold', 'border-blue-400', 'border-green-400', 'border-purple-400', 'border-pink-400', 'border-orange-400', 'border-indigo-400', 'border-teal-400']
    const map = new Map<string, { bg: string; border: string }>()

    // Assign gold to current campaign if specified
    if (currentCampaignId) {
      map.set(currentCampaignId, { bg: colors[0], border: borderColors[0] })
    }

    // Assign colors to other campaigns
    const otherCampaigns = campaigns.filter(c => c.id !== currentCampaignId)
    otherCampaigns.forEach((campaign, index) => {
      const colorIndex = currentCampaignId ? (index + 1) % colors.length : index % colors.length
      map.set(campaign.id, { bg: colors[colorIndex], border: borderColors[colorIndex] })
    })

    return map
  }, [campaigns, currentCampaignId])

  // Create set of draft post IDs for quick lookup
  const draftPostIds = useMemo(() => new Set(draftPosts.map(p => p.id)), [draftPosts])

  // Combine all posts (excluding duplicates)
  const allPosts = useMemo(() => {
    const combined = [...posts.filter(p => !draftPostIds.has(p.id)), ...draftPosts]
    return combined
  }, [posts, draftPosts, draftPostIds])

  // Calculate days in month
  const getDaysInMonth = useCallback(() => {
    const year = currentDate.getFullYear()
    const month = currentDate.getMonth()
    const firstDay = new Date(year, month, 1)
    const lastDay = new Date(year, month + 1, 0)
    const daysInMonth = lastDay.getDate()
    const startingDayOfWeek = firstDay.getDay()
    const days: { date: number; isCurrentMonth: boolean; fullDate: Date }[] = []

    // Previous month days
    const prevMonthLastDay = new Date(year, month, 0).getDate()
    for (let i = startingDayOfWeek - 1; i >= 0; i--) {
      days.push({
        date: prevMonthLastDay - i,
        isCurrentMonth: false,
        fullDate: new Date(year, month - 1, prevMonthLastDay - i)
      })
    }

    // Current month days
    for (let i = 1; i <= daysInMonth; i++) {
      days.push({
        date: i,
        isCurrentMonth: true,
        fullDate: new Date(year, month, i)
      })
    }

    // Next month days
    const remainingDays = 42 - days.length
    for (let i = 1; i <= remainingDays; i++) {
      days.push({
        date: i,
        isCurrentMonth: false,
        fullDate: new Date(year, month + 1, i)
      })
    }

    return days
  }, [currentDate])

  const days = getDaysInMonth()

  const today = useMemo(() => {
    const d = new Date()
    d.setHours(0, 0, 0, 0)
    return d
  }, [])

  // Get posts for a specific date
  const getPostsForDate = useCallback((date: Date) => {
    return allPosts.filter(post =>
      post.scheduledFor.getDate() === date.getDate() &&
      post.scheduledFor.getMonth() === date.getMonth() &&
      post.scheduledFor.getFullYear() === date.getFullYear()
    )
  }, [allPosts])

  // Check if a date is in the past
  const isPastDate = useCallback((date: Date) => {
    const dateToCheck = new Date(date)
    dateToCheck.setHours(0, 0, 0, 0)
    return dateToCheck < today
  }, [today])

  const monthLabel = currentDate.toLocaleString(locale, { month: 'long', year: 'numeric' })
  const daysOfWeek = t?.daysOfWeek || ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

  // Get campaigns that have posts
  const campaignsWithPosts = useMemo(() => {
    const campaignIds = new Set(allPosts.map(p => p.campaignId).filter(Boolean))
    const result = campaigns.filter(c => campaignIds.has(c.id))
    // Add current campaign if not already included
    if (currentCampaignId && !result.find(c => c.id === currentCampaignId)) {
      const currentCampaign = campaigns.find(c => c.id === currentCampaignId)
      if (currentCampaign) {
        result.unshift(currentCampaign)
      }
    }
    return result
  }, [allPosts, campaigns, currentCampaignId])

  return (
    <div className={`h-full flex flex-col bg-white dark:bg-palette-dark rounded-lg border border-gray-200 dark:border-palette-cream/10 overflow-hidden ${className}`}>
      {/* Header */}
      <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 dark:border-palette-cream/10 bg-white dark:bg-palette-dark shrink-0">
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-0 bg-white dark:bg-palette-dark border border-gray-200 dark:border-palette-cream/10 rounded-lg overflow-hidden shadow-sm">
            <button
              onClick={goPrev}
              className="h-10 w-10 hover:bg-gray-50 dark:hover:bg-muted transition-all flex items-center justify-center border-r border-gray-200 dark:border-palette-cream/10"
            >
              <ChevronLeft className="h-5 w-5 text-gray-700 dark:text-palette-cream" />
            </button>
            <button
              onClick={goNext}
              className="h-10 w-10 hover:bg-gray-50 dark:hover:bg-muted transition-all flex items-center justify-center"
            >
              <ChevronRight className="h-5 w-5 text-gray-700 dark:text-palette-cream" />
            </button>
          </div>
          <h2 className="text-2xl font-bold text-gray-900 dark:text-palette-cream">
            {monthLabel}
          </h2>
        </div>
      </div>

      {/* Days header */}
      <div className="grid grid-cols-7 border-b border-gray-200 dark:border-palette-cream/10 shrink-0 bg-gray-50/50 dark:bg-palette-dark/50">
        {daysOfWeek.map((day) => (
          <div
            key={day}
            className="py-3 text-center text-sm font-semibold text-gray-700 dark:text-palette-cream border-r border-gray-200 dark:border-palette-cream/10 last:border-r-0 uppercase tracking-wide"
          >
            {day}
          </div>
        ))}
      </div>

      {/* Calendar body */}
      <div className="flex-1 grid grid-cols-7 grid-rows-6 min-h-0 overflow-hidden bg-white dark:bg-palette-dark">
        {days.map((day, index) => {
          const dayPosts = getPostsForDate(day.fullDate)
          const isToday = day.fullDate.toDateString() === today.toDateString()
          const isPast = isPastDate(day.fullDate)

          return (
            <div
              key={index}
              className={`border-r border-b border-gray-200 dark:border-palette-cream/10 last:border-r-0 overflow-hidden transition-all duration-200 ${
                day.isCurrentMonth
                  ? isPast
                    ? 'bg-gray-100/50 dark:bg-[#1a1a1a]'
                    : 'bg-white dark:bg-palette-dark'
                  : 'bg-gray-50/30 dark:bg-[#1a1a1a]'
              } ${isToday ? 'bg-primary/10 dark:bg-primary/10' : ''}`}
            >
              <div className="p-2.5 h-full flex flex-col">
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
                <div className="grid grid-cols-8 gap-x-1 gap-y-1 justify-items-center px-0.5 flex-1" onClick={(e) => e.stopPropagation()}>
                  {dayPosts.slice(0, 24).map((post) => {
                    const campaign = campaigns.find(c => c.id === post.campaignId)
                    const colors = post.campaignId
                      ? (campaignColors.get(post.campaignId) || { bg: 'bg-gray-400', border: 'border-gray-400' })
                      : { bg: 'bg-gray-400', border: 'border-gray-400' }
                    const isDraftPost = draftPostIds.has(post.id)

                    return (
                      <PostHoverPreviewWrapper
                        key={post.id}
                        post={post}
                        campaignName={campaign?.name}
                      >
                        <button
                          onClick={() => onPostClick?.(post)}
                          title={`${isDraftPost ? '(Draft) ' : ''}${post.content?.text?.slice(0, 60) || 'Post'}`}
                          className={`relative h-3.5 w-3.5 rounded-full transition-all duration-200 flex-shrink-0 hover:scale-125 ${
                            isDraftPost
                              ? `bg-transparent border-2 ${colors.border} border-dashed animate-pulse`
                              : `${colors.bg} shadow-md`
                          }`}
                        />
                      </PostHoverPreviewWrapper>
                    )
                  })}
                  {dayPosts.length > 24 && (
                    <span className="text-[9px] text-gray-500 dark:text-palette-cream/70 col-span-full text-center mt-0.5 font-medium">+{dayPosts.length - 24}</span>
                  )}
                </div>
              </div>
            </div>
          )
        })}
      </div>

      {/* Legend */}
      <div className="px-4 py-3 border-t border-gray-200 dark:border-palette-cream/10 shrink-0 bg-gray-50/50 dark:bg-palette-dark/50">
        <div className="flex items-center justify-between flex-wrap gap-4">
          {/* Campaigns */}
          <div className="flex items-center gap-4 flex-wrap">
            {campaignsWithPosts.map(campaign => {
              const colors = campaignColors.get(campaign.id) || { bg: 'bg-gray-400', border: 'border-gray-400' }
              const isCurrentCampaign = campaign.id === currentCampaignId
              return (
                <div key={campaign.id} className="flex items-center gap-1.5">
                  <div className={`h-3 w-3 rounded-full shadow ${colors.bg}`} />
                  <span className={`text-xs font-medium ${isCurrentCampaign ? 'text-palette-gold' : 'text-gray-700 dark:text-palette-cream'}`}>
                    {campaign.name}
                    {isCurrentCampaign && ' (current)'}
                  </span>
                </div>
              )
            })}
          </div>

          {/* Status legend - only show if we have draft posts */}
          {draftPosts.length > 0 && (
            <div className="flex items-center gap-4">
              <div className="flex items-center gap-1.5">
                <div className="h-3 w-3 rounded-full bg-palette-gold shadow" />
                <span className="text-xs text-gray-600 dark:text-palette-cream/70">{t?.scheduled || 'Scheduled'}</span>
              </div>
              <div className="flex items-center gap-1.5">
                <div className="h-3 w-3 rounded-full border-2 border-dashed border-palette-gold animate-pulse" />
                <span className="text-xs text-gray-600 dark:text-palette-cream/70">{t?.pendingReview || 'Pending Review'}</span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
