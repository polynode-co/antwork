'use client'

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import Image from 'next/image'
import { useWorkspace } from '@/contexts/workspace-context'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { useParams, useSearchParams, useRouter } from 'next/navigation'
import { BrandDNA, SocialAccount, ScheduledPost, SearchConfig, PostMetrics } from '@/types/database'
import { useAuth } from '@/components/auth/auth-context'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import {
  Calendar,
  TrendingUp,
  Clock,
  CheckCircle,
  AlertCircle,
  Info,
  Heart,
  Eye,
  MessageCircle,
  Repeat2,
  Bookmark,
  MousePointerClick,
  Share2,
  Users,
  Percent,
} from 'lucide-react'
import { DatabaseService } from '@/services/database-service'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useTranslations } from 'next-intl'
import { SimplifiedBrandModal } from '@/components/forms/brand-dna/simplified-brand-modal'
import { toast } from 'sonner'
import { getAggregatedMetrics, formatMetricNumber, getPlatformLogo, getPlatformDisplayName } from '@/components/posts/shared/table-utils'
import { EngagementTrendChart } from '@/components/workspace/engagement-trend-chart'
import { BestTimesHeatmap } from '@/components/workspace/best-times-heatmap'
import { PlatformDistributionCard } from '@/components/workspace/content-goals-card'
import { TopPostsTable } from '@/components/workspace/top-posts-table'

// Helper function to extract platforms and accounts from a post
const getPostPlatformAccounts = (
  post: ScheduledPost,
  socialAccounts: SocialAccount[]
): Array<{ platform: string; account: SocialAccount | null }> => {
  const supportedPlatforms = ['x', 'linkedin', 'facebook', 'threads', 'youtube', 'instagram', 'tiktok', 'pinterest']
  const result: Array<{ platform: string; account: SocialAccount | null }> = []
  const seen = new Set<string>()

  if (!post.platforms || post.platforms.length === 0) return result

  for (const platformOrId of post.platforms) {
    if (supportedPlatforms.includes(platformOrId)) {
      const key = `platform-${platformOrId}`
      if (!seen.has(key)) {
        seen.add(key)
        result.push({ platform: platformOrId, account: null })
      }
    } else {
      const account = socialAccounts.find(acc => acc.id === platformOrId)
      if (account && account.platform) {
        const key = `account-${account.id}`
        if (!seen.has(key)) {
          seen.add(key)
          result.push({ platform: account.platform, account })
        }
      }
    }
  }

  return result
}

export default function WorkspaceAnalytics() {
  const {
    scheduledPosts,
    currentWorkspace,
    updateWorkspaceSearchConfig
  } = useWorkspace()
  const { user } = useAuth()
  const { socialAccounts: allSocialAccounts } = useSocialAccounts()
  const params = useParams()
  const searchParams = useSearchParams()
  const router = useRouter()
  const workspaceId = params.workspaceId as string

  const [showBrandModal, setShowBrandModal] = useState(false)
  const [brandData, setBrandData] = useState<{
    logo?: string;
    colors?: {
      primary?: string;
      secondary?: string;
      accent?: string;
      background?: string;
      textPrimary?: string;
      textSecondary?: string;
    };
    typography?: {
      primaryFont?: string;
      headingFont?: string;
    };
    brandName?: string;
  } | null>(null)
  const [brandWebsite, setBrandWebsite] = useState<string | undefined>(undefined)
  const [, setSearchConfig] = useState<SearchConfig | null>(() => {
    if (typeof window !== 'undefined') {
      try {
        const stored = localStorage.getItem(`datastore-status-${workspaceId}`)
        return stored ? JSON.parse(stored) : null
      } catch {
        return null
      }
    }
    return null
  })
  const hasFetchedBrandData = useRef(false)
  const prevWorkspaceIdRef = useRef<string | undefined>(undefined)
  const prevCurrentWorkspaceIdRef = useRef<string | undefined>(undefined)

  // Handle from=onboarding query param (complete onboarding after payment redirect)
  const hasCompletedOnboardingRef = useRef(false)
  useEffect(() => {
    const fromOnboarding = searchParams.get('from') === 'onboarding'

    if (!fromOnboarding || !user || hasCompletedOnboardingRef.current) return

    const completeOnboarding = () => {
      hasCompletedOnboardingRef.current = true
      toast.success('Welcome to Antwork!')

      const newParams = new URLSearchParams(searchParams)
      newParams.delete('from')
      const newUrl = newParams.toString()
        ? `/workspace/${workspaceId}/analytics?${newParams.toString()}`
        : `/workspace/${workspaceId}/analytics`
      router.replace(newUrl, { scroll: false })
    }

    completeOnboarding()
  }, [searchParams, router, workspaceId, user])

  // Check for showBrand query param and load brand data
  useEffect(() => {
    if (!currentWorkspace || hasFetchedBrandData.current) return

    const shouldShowBrand = searchParams.get('showBrand') === 'true'

    if (shouldShowBrand) {
      hasFetchedBrandData.current = true

      const loadBrandData = async () => {
        try {
          const brandDnaDoc = await DatabaseService.getDoc(`brand_dna/${workspaceId}`)

          if (brandDnaDoc.exists()) {
            const brandDna = brandDnaDoc.data() as BrandDNA

            setBrandWebsite(brandDna.brandIdentity?.website)

            if (brandDna.brandIdentity?.branding) {
              const branding = brandDna.brandIdentity.branding

              const quickBranding = {
                logo: branding.logo,
                colors: branding.colors,
                typography: branding.fonts && branding.fonts.length > 0 ? {
                  primaryFont: branding.fonts[0]?.family,
                  headingFont: branding.fonts[1]?.family,
                } : undefined,
                brandName: brandDna.brandIdentity.brandName,
              }

              setBrandData(quickBranding)
              setShowBrandModal(true)
            }
          }

          const newParams = new URLSearchParams(searchParams)
          newParams.delete('showBrand')
          router.replace(`/workspace/${workspaceId}/analytics?${newParams.toString()}`, { scroll: false })
        } catch (error) {
          console.error('Error loading brand data:', error)
        }
      }

      loadBrandData()
    }
  }, [currentWorkspace, searchParams, workspaceId, router])

  const [dateRange, setDateRange] = useState<'7' | '30' | '90' | '365'>('30')
  const tQuickStats = useTranslations('analytics.quickStats')
  const tEngagement = useTranslations('analytics.engagementCards')
  const tPlatformBreakdown = useTranslations('analytics.platformBreakdown')
  const tPublicationStatus = useTranslations('analytics.publicationStatus')
  const tRecentActivity = useTranslations('analytics.recentActivity')

  // Calculate date range based on selection
  const dateRangeDates = useMemo(() => {
    const today = new Date()
    today.setHours(23, 59, 59, 999)
    const daysAgo = new Date(today)
    daysAgo.setDate(daysAgo.getDate() - parseInt(dateRange))
    daysAgo.setHours(0, 0, 0, 0)
    return { start: daysAgo, end: today }
  }, [dateRange])


  // Get workspace-specific data
  const workspacePosts = useMemo(() =>
    scheduledPosts.filter(p => p.workspaceId === workspaceId),
    [scheduledPosts, workspaceId]
  )

  // Helper to get platform-specific status
  const getPlatformStatus = useCallback((post: ScheduledPost, platform: string): 'success' | 'failed' | 'scheduled' | 'draft' => {
    const status = post.platformStatus?.[platform as keyof typeof post.platformStatus]

    if (post.status === 'draft') return 'draft'

    const isPastScheduledTime = post.scheduledFor <= new Date()

    if (post.status === 'scheduled' && !isPastScheduledTime) {
      if (!status) return 'scheduled'
    }

    if (status === 'success') return 'success'
    if (status === 'failed') return 'failed'

    if (typeof status === 'object' && status !== null && 'status' in status) {
      if (status.status === 'success') return 'success'
      if (status.status === 'failed') return 'failed'
    }

    if (isPastScheduledTime) {
      return 'failed'
    }

    return 'scheduled'
  }, [])

  // Expand posts into rows (one per platform/account) - filtered by date range
  const expandedRows = useMemo(() => {
    const rows: Array<{
      post: ScheduledPost;
      platform: string;
      account: SocialAccount | null;
      platformStatus: 'success' | 'failed' | 'scheduled' | 'draft';
    }> = []
    workspacePosts.forEach(post => {
      const postDate = new Date(post.scheduledFor)
      if (postDate < dateRangeDates.start || postDate > dateRangeDates.end) {
        return
      }

      const platformAccounts = getPostPlatformAccounts(post, allSocialAccounts)
      platformAccounts.forEach(({ platform, account }) => {
        const platformStatus = getPlatformStatus(post, platform)
        rows.push({
          post,
          platform,
          account,
          platformStatus
        })
      })
    })
    return rows
  }, [workspacePosts, allSocialAccounts, getPlatformStatus, dateRangeDates])

  // Get posts by status
  const publishedPosts = expandedRows.filter(row => row.platformStatus === 'success').length
  const scheduledPostsCount = expandedRows.filter(row => row.platformStatus === 'scheduled').length
  const draftPosts = expandedRows.filter(row => row.platformStatus === 'draft').length
  const failedPosts = expandedRows.filter(row => row.platformStatus === 'failed').length

  // Get upcoming posts (within date range, future only)
  const upcomingPosts = useMemo(() => {
    const now = new Date()
    return workspacePosts.filter(post => {
      const postDate = new Date(post.scheduledFor)
      return postDate > now && postDate <= dateRangeDates.end
    }).length
  }, [workspacePosts, dateRangeDates])

  // Get recent activity (posts created within date range)
  const recentActivity = useMemo(() => {
    return workspacePosts.filter(post => {
      const createdAt = new Date(post.createdAt)
      return createdAt >= dateRangeDates.start && createdAt <= dateRangeDates.end
    }).length
  }, [workspacePosts, dateRangeDates])

  // Engagement metrics computation
  const engagementMetrics = useMemo(() => {
    const publishedInRange = workspacePosts.filter(post => {
      const postDate = new Date(post.scheduledFor)
      return post.status === 'published' &&
             postDate >= dateRangeDates.start &&
             postDate <= dateRangeDates.end
    })

    let totalLikes = 0, totalComments = 0, totalShares = 0, totalImpressions = 0
    const platformTotals: Record<string, PostMetrics & { saves?: number; clicks?: number; bookmarks?: number; reach?: number }> = {}

    publishedInRange.forEach(post => {
      const aggregated = getAggregatedMetrics(post)
      if (aggregated) {
        totalLikes += aggregated.likes
        totalComments += aggregated.comments
        totalShares += aggregated.shares
        totalImpressions += aggregated.impressions
      }
      // Per-platform breakdown
      if (post.platformMetrics) {
        for (const [platform, data] of Object.entries(post.platformMetrics)) {
          if (data?.metrics) {
            if (!platformTotals[platform]) {
              platformTotals[platform] = { likes: 0, comments: 0, shares: 0, impressions: 0, saves: 0, clicks: 0, bookmarks: 0, reach: 0 }
            }
            platformTotals[platform].likes += data.metrics.likes ?? 0
            platformTotals[platform].comments += data.metrics.comments ?? 0
            platformTotals[platform].shares += data.metrics.shares ?? 0
            platformTotals[platform].impressions += data.metrics.impressions ?? 0
            platformTotals[platform].saves = (platformTotals[platform].saves ?? 0) + (data.metrics.saves ?? 0)
            platformTotals[platform].clicks = (platformTotals[platform].clicks ?? 0) + (data.metrics.clicks ?? 0)
            platformTotals[platform].bookmarks = (platformTotals[platform].bookmarks ?? 0) + (data.metrics.bookmarks ?? 0)
            platformTotals[platform].reach = (platformTotals[platform].reach ?? 0) + (data.metrics.reach ?? 0)
          }
        }
      }
    })

    // Find top platform by total engagement
    let topPlatform: string | null = null
    let topEngagement = 0
    for (const [platform, metrics] of Object.entries(platformTotals)) {
      const engagement = metrics.likes + metrics.comments + metrics.shares
      if (engagement > topEngagement) {
        topEngagement = engagement
        topPlatform = platform
      }
    }

    return {
      totalLikes,
      totalComments,
      totalShares,
      totalImpressions,
      totalEngagement: totalLikes + totalComments + totalShares,
      platformTotals,
      publishedCount: publishedInRange.length,
      topPlatform,
    }
  }, [workspacePosts, dateRangeDates])

  // Fetch fresh datastore status on load
  const hasFetchedDatastoreRef = useRef<string | null>(null)

  useEffect(() => {
    const workspaceIdChanged = prevWorkspaceIdRef.current !== workspaceId
    const currentWorkspaceIdChanged = prevCurrentWorkspaceIdRef.current !== currentWorkspace?.id

    prevWorkspaceIdRef.current = workspaceId
    prevCurrentWorkspaceIdRef.current = currentWorkspace?.id

    if (!currentWorkspace) {
      setSearchConfig(null)
      return
    }

    if (workspaceIdChanged || currentWorkspaceIdChanged) {
      hasFetchedDatastoreRef.current = null

      if (typeof window !== 'undefined') {
        try {
          const stored = localStorage.getItem(`datastore-status-${workspaceId}`)
          if (stored) {
            setSearchConfig(JSON.parse(stored))
          } else {
            setSearchConfig(currentWorkspace.searchConfig || null)
          }
        } catch {
          setSearchConfig(currentWorkspace.searchConfig || null)
        }
      } else {
        setSearchConfig(currentWorkspace.searchConfig || null)
      }
    }

    const fetchFreshStatus = async () => {
      if (!user || !currentWorkspace.searchConfig) return

      if (hasFetchedDatastoreRef.current === workspaceId) return
      hasFetchedDatastoreRef.current = workspaceId

      try {
        const token = await user.getIdToken()
        const response = await fetch(`/api/workspace/${workspaceId}/search/status`, {
          headers: { 'Authorization': `Bearer ${token}` },
        })

        if (response.ok) {
          const data = await response.json()
          if (data.searchConfig) {
            setSearchConfig(data.searchConfig)
            updateWorkspaceSearchConfig(data.searchConfig)
            if (typeof window !== 'undefined') {
              localStorage.setItem(`datastore-status-${workspaceId}`, JSON.stringify(data.searchConfig))
            }
          }
        }
      } catch (error) {
        console.error('Error fetching datastore status:', error)
      }
    }

    fetchFreshStatus()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentWorkspace?.id, workspaceId, user, updateWorkspaceSearchConfig])

  if (!currentWorkspace) return null

  return (
    <>
      {/* Simplified Brand Modal */}
      {brandData && (
        <SimplifiedBrandModal
          open={showBrandModal}
          onOpenChange={setShowBrandModal}
          brandingData={brandData}
          workspaceId={workspaceId}
          website={brandWebsite}
          onSave={() => {
            setShowBrandModal(false)
          }}
        />
      )}
      <div className="flex-1 overflow-auto p-4 sm:p-6 bg-white dark:bg-palette-dark">
            <div className="max-w-[1600px] mx-auto space-y-4 sm:space-y-6">
              {/* Header + Date Range */}
              <div>
                <div className="mb-3 sm:mb-4 flex items-center justify-between">
                  <div>
                    <h2 className="text-base sm:text-lg font-semibold text-gray-900 dark:text-white">
                      {currentWorkspace?.name || "Workspace"} {tQuickStats('title')}
                    </h2>
                    <p className="text-xs sm:text-sm text-gray-500 dark:text-gray-400">{tQuickStats('subtitle')}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <label htmlFor="date-range" className="text-xs sm:text-sm text-gray-500 dark:text-gray-400 whitespace-nowrap">
                      {tQuickStats('timeRange')}
                    </label>
                    <Select value={dateRange} onValueChange={(value: '7' | '30' | '90' | '365') => setDateRange(value)}>
                      <SelectTrigger id="date-range" className="w-[120px]">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="7">{tQuickStats('last7Days')}</SelectItem>
                        <SelectItem value="30">{tQuickStats('last30Days')}</SelectItem>
                        <SelectItem value="90">{tQuickStats('last90Days')}</SelectItem>
                        <SelectItem value="365">{tQuickStats('lastYear')}</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                {/* Engagement Scorecards */}
                <div data-tour="quick-stats" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4 mb-6">
                  {/* Total Engagement */}
                  <Card className="border-gray-200 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter hover:shadow-lg transition-all duration-300 h-full">
                    <CardContent className="p-4">
                      <div className="flex items-center justify-between mb-2">
                        <div className="p-2 bg-pink-100 dark:bg-pink-900/30 rounded-lg">
                          <Heart className="h-5 w-5 text-pink-600 dark:text-pink-400" />
                        </div>
                        <span className="text-xs text-gray-500 dark:text-gray-400">{tEngagement('totalEngagement')}</span>
                      </div>
                      <p className="text-2xl font-bold text-gray-900 dark:text-white mb-1">
                        {formatMetricNumber(engagementMetrics.totalEngagement)}
                      </p>
                      <div className="mt-3 pt-3 border-t border-gray-100 dark:border-palette-cream/10 grid grid-cols-3 gap-2 text-xs">
                        <div className="flex items-center gap-1">
                          <Heart className="h-3 w-3 text-pink-500" />
                          <span className="text-gray-500 dark:text-gray-400">{formatMetricNumber(engagementMetrics.totalLikes)}</span>
                        </div>
                        <div className="flex items-center gap-1">
                          <MessageCircle className="h-3 w-3 text-blue-500" />
                          <span className="text-gray-500 dark:text-gray-400">{formatMetricNumber(engagementMetrics.totalComments)}</span>
                        </div>
                        <div className="flex items-center gap-1">
                          <Repeat2 className="h-3 w-3 text-green-500" />
                          <span className="text-gray-500 dark:text-gray-400">{formatMetricNumber(engagementMetrics.totalShares)}</span>
                        </div>
                      </div>
                    </CardContent>
                  </Card>

                  {/* Total Impressions */}
                  <Card className="border-gray-200 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter hover:shadow-lg transition-all duration-300 h-full">
                    <CardContent className="p-4">
                      <div className="flex items-center justify-between mb-2">
                        <div className="p-2 bg-blue-100 dark:bg-blue-900/30 rounded-lg">
                          <Eye className="h-5 w-5 text-blue-600 dark:text-blue-400" />
                        </div>
                        <span className="text-xs text-gray-500 dark:text-gray-400">{tEngagement('totalImpressions')}</span>
                      </div>
                      <p className="text-2xl font-bold text-gray-900 dark:text-white mb-1">
                        {formatMetricNumber(engagementMetrics.totalImpressions)}
                      </p>
                      <p className="text-xs text-gray-500 dark:text-gray-400">
                        {engagementMetrics.publishedCount > 0
                          ? `${formatMetricNumber(Math.round(engagementMetrics.totalImpressions / engagementMetrics.publishedCount))} ${tEngagement('avgPerPost')}`
                          : tEngagement('noData')}
                      </p>
                    </CardContent>
                  </Card>

                  {/* Engagement Rate */}
                  <Card className="border-gray-200 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter hover:shadow-lg transition-all duration-300 h-full">
                    <CardContent className="p-4">
                      <div className="flex items-center justify-between mb-2">
                        <div className="p-2 bg-green-100 dark:bg-green-900/30 rounded-lg">
                          <Percent className="h-5 w-5 text-green-600 dark:text-green-400" />
                        </div>
                        <span className="text-xs text-gray-500 dark:text-gray-400">{tEngagement('engagementRate')}</span>
                      </div>
                      <p className="text-2xl font-bold text-gray-900 dark:text-white mb-1">
                        {engagementMetrics.totalImpressions > 0
                          ? `${((engagementMetrics.totalEngagement / engagementMetrics.totalImpressions) * 100).toFixed(1)}%`
                          : '—'}
                      </p>
                      <p className="text-xs text-gray-500 dark:text-gray-400">
                        {engagementMetrics.totalImpressions > 0
                          ? tEngagement('engRateFormula')
                          : tEngagement('noData')}
                      </p>
                    </CardContent>
                  </Card>

                  {/* Avg Engagement per Post */}
                  <Card className="border-gray-200 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter hover:shadow-lg transition-all duration-300 h-full">
                    <CardContent className="p-4">
                      <div className="flex items-center justify-between mb-2">
                        <div className="p-2 bg-purple-100 dark:bg-purple-900/30 rounded-lg">
                          <TrendingUp className="h-5 w-5 text-purple-600 dark:text-purple-400" />
                        </div>
                        <span className="text-xs text-gray-500 dark:text-gray-400">{tEngagement('avgEngagement')}</span>
                      </div>
                      <p className="text-2xl font-bold text-gray-900 dark:text-white mb-1">
                        {engagementMetrics.publishedCount > 0
                          ? formatMetricNumber(Math.round(engagementMetrics.totalEngagement / engagementMetrics.publishedCount))
                          : '—'}
                      </p>
                      <p className="text-xs text-gray-500 dark:text-gray-400">
                        {engagementMetrics.publishedCount > 0
                          ? `${engagementMetrics.publishedCount} ${tEngagement('publishedPosts').toLowerCase()}`
                          : tEngagement('noData')}
                      </p>
                    </CardContent>
                  </Card>
                </div>
              </div>

              {/* Engagement Trend - Hero Chart */}
              <EngagementTrendChart
                posts={workspacePosts}
                socialAccounts={allSocialAccounts}
                dateRange={parseInt(dateRange)}
              />

              {/* Best Posting Times (full width) */}
              <BestTimesHeatmap
                posts={workspacePosts}
                dateRange={parseInt(dateRange)}
              />

              {/* Top Performing Posts + Platform Breakdown (2-col) */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 md:gap-4 lg:gap-6">
                <TopPostsTable
                  posts={workspacePosts}
                  socialAccounts={allSocialAccounts}
                  dateRange={dateRangeDates}
                />

                {Object.keys(engagementMetrics.platformTotals).length > 0 ? (() => {
                  const totals = Object.values(engagementMetrics.platformTotals)
                  const hasSaves = totals.some(m => (m.saves ?? 0) > 0)
                  const hasClicks = totals.some(m => (m.clicks ?? 0) > 0)
                  const hasBookmarks = totals.some(m => (m.bookmarks ?? 0) > 0)
                  const hasReach = totals.some(m => (m.reach ?? 0) > 0)
                  return (
                  <Card className="border-gray-200 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter">
                    <CardHeader>
                      <CardTitle className="text-lg font-semibold text-gray-900 dark:text-white">{tPlatformBreakdown('title')}</CardTitle>
                      <CardDescription>{tPlatformBreakdown('description')}</CardDescription>
                    </CardHeader>
                    <CardContent>
                      <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                          <thead>
                            <tr className="border-b border-gray-200 dark:border-palette-cream/10">
                              <th className="text-left py-2 pr-4 text-gray-500 dark:text-gray-400 font-medium">{tPlatformBreakdown('platform')}</th>
                              <th className="text-right py-2 px-2 text-gray-500 dark:text-gray-400 font-medium">
                                <Heart className="h-3.5 w-3.5 inline text-pink-500" />
                              </th>
                              <th className="text-right py-2 px-2 text-gray-500 dark:text-gray-400 font-medium">
                                <MessageCircle className="h-3.5 w-3.5 inline text-blue-500" />
                              </th>
                              <th className="text-right py-2 px-2 text-gray-500 dark:text-gray-400 font-medium">
                                <Repeat2 className="h-3.5 w-3.5 inline text-green-500" />
                              </th>
                              <th className="text-right py-2 px-2 text-gray-500 dark:text-gray-400 font-medium">
                                <Eye className="h-3.5 w-3.5 inline text-gray-500 dark:text-gray-400" />
                              </th>
                              {hasSaves && (
                                <th className="text-right py-2 px-2 text-gray-500 dark:text-gray-400 font-medium">
                                  <Bookmark className="h-3.5 w-3.5 inline text-orange-500" />
                                </th>
                              )}
                              {hasClicks && (
                                <th className="text-right py-2 px-2 text-gray-500 dark:text-gray-400 font-medium">
                                  <MousePointerClick className="h-3.5 w-3.5 inline text-cyan-500" />
                                </th>
                              )}
                              {hasBookmarks && (
                                <th className="text-right py-2 px-2 text-gray-500 dark:text-gray-400 font-medium">
                                  <Share2 className="h-3.5 w-3.5 inline text-indigo-500" />
                                </th>
                              )}
                              {hasReach && (
                                <th className="text-right py-2 px-2 text-gray-500 dark:text-gray-400 font-medium">
                                  <Users className="h-3.5 w-3.5 inline text-teal-500" />
                                </th>
                              )}
                              <th className="text-right py-2 pl-2 text-gray-500 dark:text-gray-400 font-medium">
                                <Percent className="h-3.5 w-3.5 inline text-purple-500" />
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {Object.entries(engagementMetrics.platformTotals)
                              .sort(([, a], [, b]) => (b.likes + b.comments + b.shares) - (a.likes + a.comments + a.shares))
                              .map(([platform, metrics]) => {
                                const engagement = metrics.likes + metrics.comments + metrics.shares
                                const engRate = metrics.impressions > 0 ? (engagement / metrics.impressions) * 100 : 0
                                return (
                              <tr key={platform} className="border-b border-gray-100 dark:border-palette-cream/5 last:border-0">
                                <td className="py-3 pr-4">
                                  <div className="flex items-center gap-2">
                                    {getPlatformLogo(platform) && (
                                      <Image
                                        src={getPlatformLogo(platform)!}
                                        alt={platform}
                                        width={20}
                                        height={20}
                                        className="rounded"
                                      />
                                    )}
                                    <span className="font-medium text-gray-900 dark:text-white">{getPlatformDisplayName(platform)}</span>
                                  </div>
                                </td>
                                <td className="text-right py-3 px-2 tabular-nums text-gray-700 dark:text-gray-300">{formatMetricNumber(metrics.likes)}</td>
                                <td className="text-right py-3 px-2 tabular-nums text-gray-700 dark:text-gray-300">{formatMetricNumber(metrics.comments)}</td>
                                <td className="text-right py-3 px-2 tabular-nums text-gray-700 dark:text-gray-300">{formatMetricNumber(metrics.shares)}</td>
                                <td className="text-right py-3 px-2 tabular-nums text-gray-700 dark:text-gray-300">{formatMetricNumber(metrics.impressions)}</td>
                                {hasSaves && (
                                  <td className="text-right py-3 px-2 tabular-nums text-gray-700 dark:text-gray-300">{formatMetricNumber(metrics.saves ?? 0)}</td>
                                )}
                                {hasClicks && (
                                  <td className="text-right py-3 px-2 tabular-nums text-gray-700 dark:text-gray-300">{formatMetricNumber(metrics.clicks ?? 0)}</td>
                                )}
                                {hasBookmarks && (
                                  <td className="text-right py-3 px-2 tabular-nums text-gray-700 dark:text-gray-300">{formatMetricNumber(metrics.bookmarks ?? 0)}</td>
                                )}
                                {hasReach && (
                                  <td className="text-right py-3 px-2 tabular-nums text-gray-700 dark:text-gray-300">{formatMetricNumber(metrics.reach ?? 0)}</td>
                                )}
                                <td className="text-right py-3 pl-2 tabular-nums text-gray-700 dark:text-gray-300">{engRate > 0 ? `${engRate.toFixed(1)}%` : '—'}</td>
                              </tr>
                                )
                            })}
                          </tbody>
                        </table>
                      </div>
                    </CardContent>
                  </Card>
                  )
                })() : (
                  <Card className="border-gray-200 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter">
                    <CardHeader>
                      <CardTitle className="text-lg font-semibold text-gray-900 dark:text-white">{tPlatformBreakdown('title')}</CardTitle>
                      <CardDescription>{tPlatformBreakdown('description')}</CardDescription>
                    </CardHeader>
                    <CardContent>
                      <div className="flex items-center justify-center h-[120px] text-gray-500 dark:text-gray-400">
                        <p>{tPlatformBreakdown('noMetricsYet')}</p>
                      </div>
                    </CardContent>
                  </Card>
                )}
              </div>

              {/* Activity Overview (3-col) */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 md:gap-4 lg:gap-6">
                <Card className="border-gray-300 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter hover:shadow-lg transition-all duration-300">
                  <CardHeader>
                    <div className="flex items-center gap-2">
                      <CardTitle className="text-lg font-semibold text-gray-900 dark:text-white">{tPublicationStatus('title')}</CardTitle>
                      <TooltipProvider delayDuration={200}>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Info className="h-4 w-4 text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white cursor-help" />
                          </TooltipTrigger>
                          <TooltipContent className="max-w-xs">
                            <p>{tPublicationStatus('tooltip')}</p>
                          </TooltipContent>
                        </Tooltip>
                      </TooltipProvider>
                    </div>
                    <CardDescription>{tPublicationStatus('description')}</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <CheckCircle className="h-4 w-4 text-green-600 dark:text-green-400" />
                        <span className="text-sm text-gray-500 dark:text-gray-400">{tPublicationStatus('published')}</span>
                      </div>
                      <Badge variant="secondary" className="bg-green-100 dark:bg-green-900/30 text-green-800 dark:text-green-300">
                        {publishedPosts}
                      </Badge>
                    </div>
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Clock className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                        <span className="text-sm text-gray-500 dark:text-gray-400">{tPublicationStatus('scheduled')}</span>
                      </div>
                      <Badge variant="secondary" className="bg-blue-100 dark:bg-blue-900/30 text-blue-800 dark:text-blue-300">
                        {scheduledPostsCount}
                      </Badge>
                    </div>
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <AlertCircle className="h-4 w-4 text-yellow-600 dark:text-blue-400" />
                        <span className="text-sm text-gray-500 dark:text-gray-400">{tPublicationStatus('drafts')}</span>
                      </div>
                      <Badge variant="secondary" className="bg-yellow-100 dark:bg-blue-900/30 text-yellow-800 dark:text-blue-300">
                        {draftPosts}
                      </Badge>
                    </div>
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <AlertCircle className="h-4 w-4 text-red-600 dark:text-red-400" />
                        <span className="text-sm text-gray-500 dark:text-gray-400">{tPublicationStatus('failed')}</span>
                      </div>
                      <Badge variant="secondary" className="bg-red-100 dark:bg-red-900/30 text-red-800 dark:text-red-300">
                        {failedPosts}
                      </Badge>
                    </div>
                  </CardContent>
                </Card>

                <PlatformDistributionCard
                  posts={workspacePosts}
                  socialAccounts={allSocialAccounts}
                  dateRange={dateRangeDates}
                />

                <Card className="border-gray-300 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter hover:shadow-lg transition-all duration-300">
                  <CardHeader>
                    <CardTitle className="text-lg font-semibold text-gray-900 dark:text-white">{tRecentActivity('title')}</CardTitle>
                    <CardDescription>{tRecentActivity('description')}</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <TrendingUp className="h-4 w-4 text-purple-600 dark:text-purple-400" />
                        <span className="text-sm text-gray-500 dark:text-gray-400">{tRecentActivity('postsCreated')}</span>
                      </div>
                      <Badge variant="secondary" className="bg-purple-100 dark:bg-purple-900/30 text-purple-800 dark:text-purple-300">
                        {recentActivity}
                      </Badge>
                    </div>
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Calendar className="h-4 w-4 text-orange-600 dark:text-palette-orange" />
                        <span className="text-sm text-gray-500 dark:text-gray-400">{tRecentActivity('upcomingPublications')}</span>
                      </div>
                      <Badge variant="secondary" className="bg-orange-100 dark:bg-palette-orange/20 text-orange-800 dark:text-palette-orange">
                        {upcomingPosts}
                      </Badge>
                    </div>
                  </CardContent>
                </Card>
              </div>

            </div>
      </div>


    </>
  )
}
