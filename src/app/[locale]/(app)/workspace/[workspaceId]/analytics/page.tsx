'use client'

import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react'
import Image from 'next/image'
import { useWorkspace } from '@/contexts/workspace-context'
import { useParams, useSearchParams, useRouter } from 'next/navigation'
import { BrandDNA, PostMetrics } from '@/types/database'
import { useAuth } from '@/components/auth/auth-context'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import {
  Calendar,
  Heart,
  Eye,
  MessageCircle,
  Repeat2,
  Bookmark,
  MousePointerClick,
  Share2,
  Users,
  Globe,
} from 'lucide-react'
import { DatabaseService } from '@/services/database-service'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useTranslations } from 'next-intl'
import { SimplifiedBrandModal } from '@/components/forms/brand-dna/simplified-brand-modal'
import { toast } from 'sonner'
import { formatMetricNumber, getPlatformLogo, getPlatformDisplayName } from '@/components/posts/shared/table-utils'
import { EngagementTrendChart } from '@/components/workspace/engagement-trend-chart'
import { TopPostsTable } from '@/components/workspace/top-posts-table'
import { BestTimesHeatmap } from '@/components/workspace/best-times-heatmap'


export default function WorkspaceAnalytics() {
  const {
    scheduledPosts,
    currentWorkspace,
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
  const hasFetchedBrandData = useRef(false)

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
  const [selectedPlatforms, setSelectedPlatforms] = useState<Set<string>>(new Set())
  const [platformDropdownOpen, setPlatformDropdownOpen] = useState(false)
  const platformDropdownRef = useRef<HTMLDivElement>(null)

  const togglePlatform = useCallback((platform: string) => {
    setSelectedPlatforms(prev => {
      const next = new Set(prev)
      if (next.has(platform)) {
        next.delete(platform)
      } else {
        next.add(platform)
      }
      return next
    })
  }, [])

  // Close dropdown on click outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (platformDropdownRef.current && !platformDropdownRef.current.contains(e.target as Node)) {
        setPlatformDropdownOpen(false)
      }
    }
    if (platformDropdownOpen) {
      document.addEventListener('mousedown', handleClickOutside)
      return () => document.removeEventListener('mousedown', handleClickOutside)
    }
  }, [platformDropdownOpen])
  const tQuickStats = useTranslations('analytics.quickStats')
  const tEngagement = useTranslations('analytics.engagementCards')
  const tPlatformBreakdown = useTranslations('analytics.platformBreakdown')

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

  // Get available platforms from social accounts
  const availablePlatforms = useMemo(() => {
    const platforms = new Set<string>()
    allSocialAccounts.forEach(acc => {
      if (acc.platform) platforms.add(acc.platform)
    })
    return Array.from(platforms)
  }, [allSocialAccounts])

  // Engagement metrics computation
  // Fetch real per-day analytics for the workspace from the daily_metrics
  // rollups. This is the source of truth for "what actually happened in the
  // last N days" — not lifetime totals on posts published in that range.
  interface AnalyticsTimeseriesResponse {
    workspaceId: string
    days: number
    startDate: string
    endDate: string
    platforms: string[]
    series: Array<{ date: string; platforms: Record<string, PostMetrics>; totals: PostMetrics }>
    platformTotals: Record<string, PostMetrics>
    rangeTotals: PostMetrics
  }
  const [analyticsData, setAnalyticsData] = useState<AnalyticsTimeseriesResponse | null>(null)

  useEffect(() => {
    let cancelled = false
    if (!user || !workspaceId) return
    ;(async () => {
      try {
        const token = await user.getIdToken()
        const res = await fetch(
          `/api/workspace/${workspaceId}/analytics/timeseries?days=${parseInt(dateRange)}`,
          { headers: { Authorization: `Bearer ${token}` } }
        )
        if (!res.ok) {
          if (!cancelled) setAnalyticsData(null)
          return
        }
        const data = (await res.json()) as AnalyticsTimeseriesResponse
        if (!cancelled) setAnalyticsData(data)
      } catch (err) {
        console.error('[analytics] timeseries fetch failed', err)
        if (!cancelled) setAnalyticsData(null)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [user, workspaceId, dateRange])

  const engagementMetrics = useMemo(() => {
    // Build per-platform totals filtered by the platform selector
    const platformTotals: Record<
      string,
      PostMetrics & { saves?: number; clicks?: number; bookmarks?: number; reach?: number }
    > = {}

    let totalLikes = 0
    let totalComments = 0
    let totalShares = 0
    let totalImpressions = 0

    if (analyticsData) {
      for (const [platform, m] of Object.entries(analyticsData.platformTotals)) {
        if (selectedPlatforms.size > 0 && !selectedPlatforms.has(platform)) continue
        platformTotals[platform] = {
          likes: m.likes ?? 0,
          comments: m.comments ?? 0,
          shares: m.shares ?? 0,
          impressions: m.impressions ?? 0,
          saves: m.saves ?? 0,
          clicks: m.clicks ?? 0,
          bookmarks: m.bookmarks ?? 0,
          reach: m.reach ?? 0,
        }
        totalLikes += m.likes ?? 0
        totalComments += m.comments ?? 0
        totalShares += m.shares ?? 0
        totalImpressions += m.impressions ?? 0
      }
    }

    // Posts published in this range — used only for the "X published posts"
    // counter and the "avg per post" computation. Engagement numbers come
    // from the timeseries, not from these posts.
    const publishedInRange = workspacePosts.filter(post => {
      const postDate = new Date(post.scheduledFor)
      return post.status === 'published' &&
             postDate >= dateRangeDates.start &&
             postDate <= dateRangeDates.end
    })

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
  }, [analyticsData, selectedPlatforms, workspacePosts, dateRangeDates])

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
      <div className="flex-1 overflow-auto bg-[#0A0A0A]">
            <div className="max-w-7xl mx-auto px-6 py-6 md:px-8 md:py-8 space-y-5">
              {/* Header + Date Range */}
              <div className="flex items-center justify-between">
                <h1 className="font-jetbrains text-xl font-bold text-[#FAFAFA]">
                  {'// analytics'}
                </h1>
                <div className="flex items-center gap-2">
                  <div className="relative" ref={platformDropdownRef}>
                    <button
                      onClick={() => setPlatformDropdownOpen(o => !o)}
                      className="flex items-center gap-2 px-3 py-1.5 bg-[#141414] border border-[#222222] text-[#999999] font-inter text-xs min-w-[150px]"
                    >
                      {selectedPlatforms.size === 0 ? (
                        <>
                          <Globe className="h-3.5 w-3.5 text-[#777777]" />
                          <span>all platforms</span>
                        </>
                      ) : (
                        <>
                          <div className="flex items-center gap-1">
                            {Array.from(selectedPlatforms).map(p => (
                              getPlatformLogo(p) ? (
                                <Image key={p} src={getPlatformLogo(p)!} alt={p} width={14} height={14} className="rounded" />
                              ) : null
                            ))}
                          </div>
                          <span>{selectedPlatforms.size} selected</span>
                        </>
                      )}
                      <svg className="h-3 w-3 ml-auto text-[#555555]" viewBox="0 0 12 12" fill="none"><path d="M3 5L6 8L9 5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/></svg>
                    </button>
                    {platformDropdownOpen && (
                      <div className="absolute top-full right-0 mt-1 bg-[#141414] border border-[#222222] shadow-xl z-50 min-w-[180px]">
                        <button
                          onClick={() => setSelectedPlatforms(new Set())}
                          className={`flex items-center gap-2 w-full px-3 py-2 text-left font-inter text-xs transition-colors ${
                            selectedPlatforms.size === 0 ? 'text-white bg-[#1a1a1a]' : 'text-[#999999] hover:bg-[#1a1a1a]'
                          }`}
                        >
                          <Globe className="h-3.5 w-3.5 text-[#555555]" />
                          <span>all platforms</span>
                        </button>
                        {availablePlatforms.map(p => {
                          const isSelected = selectedPlatforms.has(p)
                          return (
                            <button
                              key={p}
                              onClick={() => togglePlatform(p)}
                              className={`flex items-center gap-2 w-full px-3 py-2 text-left font-inter text-xs transition-colors ${
                                isSelected ? 'text-white bg-[#1a1a1a]' : 'text-[#999999] hover:bg-[#1a1a1a]'
                              }`}
                            >
                              {getPlatformLogo(p) ? (
                                <Image src={getPlatformLogo(p)!} alt={p} width={14} height={14} className="rounded" />
                              ) : (
                                <div className="w-3.5 h-3.5" />
                              )}
                              <span>{getPlatformDisplayName(p)}</span>
                              {isSelected && <svg className="h-3 w-3 ml-auto text-white" viewBox="0 0 12 12" fill="none"><path d="M2 6L5 9L10 3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/></svg>}
                            </button>
                          )
                        })}
                      </div>
                    )}
                  </div>
                  <Select value={dateRange} onValueChange={(value: '7' | '30' | '90' | '365') => setDateRange(value)}>
                    <SelectTrigger id="date-range" className="w-[140px] !bg-[#141414] !border-[#222222] !text-[#999999] !rounded-none">
                      <Calendar className="h-3.5 w-3.5 mr-2 text-[#777777]" />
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

              {/* Stat Cards */}
              <div data-tour="quick-stats" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {/* Impressions */}
                <div className="bg-[#0F0F0F] border border-[#1a1a1a] p-5 space-y-1.5">
                  <p className="font-jetbrains text-[9px] font-semibold text-[#555555] tracking-wider uppercase">{tEngagement('totalImpressions')}</p>
                  <p className="font-jetbrains text-[26px] font-semibold text-white leading-none">
                    {formatMetricNumber(engagementMetrics.totalImpressions)}
                  </p>
                  <p className="font-jetbrains text-[11px] text-[#555555]">
                    {engagementMetrics.publishedCount > 0
                      ? `${formatMetricNumber(Math.round(engagementMetrics.totalImpressions / engagementMetrics.publishedCount))} ${tEngagement('avgPerPost')}`
                      : tEngagement('noData')}
                  </p>
                </div>

                {/* Engagement */}
                <div className="bg-[#0F0F0F] border border-[#1a1a1a] p-5 space-y-1.5">
                  <p className="font-jetbrains text-[9px] font-semibold text-[#555555] tracking-wider uppercase">{tEngagement('totalEngagement')}</p>
                  <p className="font-jetbrains text-[26px] font-semibold text-white leading-none">
                    {formatMetricNumber(engagementMetrics.totalEngagement)}
                  </p>
                  <div className="flex items-center gap-3 font-jetbrains text-[9px] text-[#4B5563]">
                    <span className="flex items-center gap-1"><Heart className="h-3 w-3 text-pink-400" />{formatMetricNumber(engagementMetrics.totalLikes)}</span>
                    <span className="flex items-center gap-1"><MessageCircle className="h-3 w-3 text-blue-400" />{formatMetricNumber(engagementMetrics.totalComments)}</span>
                    <span className="flex items-center gap-1"><Repeat2 className="h-3 w-3 text-green-400" />{formatMetricNumber(engagementMetrics.totalShares)}</span>
                  </div>
                </div>

                {/* Engagement Rate */}
                <div className="bg-[#0F0F0F] border border-[#1a1a1a] p-5 space-y-1.5">
                  <p className="font-jetbrains text-[9px] font-semibold text-[#555555] tracking-wider uppercase">{tEngagement('engagementRate')}</p>
                  <p className="font-jetbrains text-[26px] font-semibold text-white leading-none">
                    {engagementMetrics.totalImpressions > 0
                      ? `${((engagementMetrics.totalEngagement / engagementMetrics.totalImpressions) * 100).toFixed(1)}%`
                      : '—'}
                  </p>
                  <p className="font-jetbrains text-[11px] text-emerald-500">
                    {engagementMetrics.totalImpressions > 0
                      ? tEngagement('engRateFormula')
                      : tEngagement('noData')}
                  </p>
                </div>

                {/* Posts Published */}
                <div className="bg-[#0F0F0F] border border-[#1a1a1a] p-5 space-y-1.5">
                  <p className="font-jetbrains text-[9px] font-semibold text-[#555555] tracking-wider uppercase">{tEngagement('avgEngagement')}</p>
                  <p className="font-jetbrains text-[26px] font-semibold text-white leading-none">
                    {engagementMetrics.publishedCount > 0
                      ? formatMetricNumber(Math.round(engagementMetrics.totalEngagement / engagementMetrics.publishedCount))
                      : '—'}
                  </p>
                  <p className="font-jetbrains text-[11px] text-[#555555]">
                    {engagementMetrics.publishedCount > 0
                      ? `${engagementMetrics.publishedCount} ${tEngagement('publishedPosts').toLowerCase()}`
                      : tEngagement('noData')}
                  </p>
                </div>
              </div>

              {/* Engagement Trend - Hero Chart */}
              <EngagementTrendChart
                workspaceId={workspaceId}
                posts={workspacePosts}
                socialAccounts={allSocialAccounts}
                dateRange={parseInt(dateRange)}
                timeseries={analyticsData}
              />

              {/* Top Performing Posts + Platform Breakdown (2-col) */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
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
                  <div className="bg-[#0F0F0F] border border-[#1a1a1a]">
                    <div className="px-5 pt-4 pb-2">
                      <p className="font-jetbrains text-[9px] font-semibold text-[#555555] tracking-wider uppercase">{tPlatformBreakdown('title')}</p>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead>
                          <tr className="border-b border-[#1a1a1a]">
                            <th className="text-left py-2 px-5 font-jetbrains text-[9px] font-semibold text-[#333333] tracking-wider uppercase">{tPlatformBreakdown('platform')}</th>
                            <th className="text-right py-2 px-2 text-[#333333]">
                              <Heart className="h-3 w-3 inline text-pink-500" />
                            </th>
                            <th className="text-right py-2 px-2 text-[#333333]">
                              <MessageCircle className="h-3 w-3 inline text-blue-500" />
                            </th>
                            <th className="text-right py-2 px-2 text-[#333333]">
                              <Repeat2 className="h-3 w-3 inline text-green-500" />
                            </th>
                            <th className="text-right py-2 px-2 text-[#333333]">
                              <Eye className="h-3 w-3 inline text-[#555555]" />
                            </th>
                            {hasSaves && (
                              <th className="text-right py-2 px-2 text-[#333333]">
                                <Bookmark className="h-3 w-3 inline text-orange-500" />
                              </th>
                            )}
                            {hasClicks && (
                              <th className="text-right py-2 px-2 text-[#333333]">
                                <MousePointerClick className="h-3 w-3 inline text-cyan-500" />
                              </th>
                            )}
                            {hasBookmarks && (
                              <th className="text-right py-2 px-2 text-[#333333]">
                                <Share2 className="h-3 w-3 inline text-indigo-500" />
                              </th>
                            )}
                            {hasReach && (
                              <th className="text-right py-2 px-2 text-[#333333]">
                                <Users className="h-3 w-3 inline text-teal-500" />
                              </th>
                            )}
                            <th className="text-right py-2 px-5 font-jetbrains text-[9px] font-semibold text-[#333333] tracking-wider uppercase">eng %</th>
                          </tr>
                        </thead>
                        <tbody>
                          {Object.entries(engagementMetrics.platformTotals)
                            .sort(([, a], [, b]) => (b.likes + b.comments + b.shares) - (a.likes + a.comments + a.shares))
                            .map(([platform, metrics]) => {
                              const engagement = metrics.likes + metrics.comments + metrics.shares
                              const engRate = metrics.impressions > 0 ? (engagement / metrics.impressions) * 100 : 0
                              return (
                            <tr key={platform} className="border-b border-[#1a1a1a] last:border-0">
                              <td className="py-2.5 px-5">
                                <div className="flex items-center gap-2">
                                  {getPlatformLogo(platform) && (
                                    <Image
                                      src={getPlatformLogo(platform)!}
                                      alt={platform}
                                      width={18}
                                      height={18}
                                      className={`rounded ${platform === 'x' || platform === 'tiktok' || platform === 'threads' ? 'invert brightness-0' : ''}`}
                                    />
                                  )}
                                  <span className="font-inter text-[11px] text-[#CCCCCC]">{getPlatformDisplayName(platform)}</span>
                                </div>
                              </td>
                              <td className="text-right py-2.5 px-2 font-jetbrains text-[11px] tabular-nums text-[#999999]">{formatMetricNumber(metrics.likes)}</td>
                              <td className="text-right py-2.5 px-2 font-jetbrains text-[11px] tabular-nums text-[#999999]">{formatMetricNumber(metrics.comments)}</td>
                              <td className="text-right py-2.5 px-2 font-jetbrains text-[11px] tabular-nums text-[#999999]">{formatMetricNumber(metrics.shares)}</td>
                              <td className="text-right py-2.5 px-2 font-jetbrains text-[11px] tabular-nums text-[#999999]">{formatMetricNumber(metrics.impressions)}</td>
                              {hasSaves && (
                                <td className="text-right py-2.5 px-2 font-jetbrains text-[11px] tabular-nums text-[#999999]">{formatMetricNumber(metrics.saves ?? 0)}</td>
                              )}
                              {hasClicks && (
                                <td className="text-right py-2.5 px-2 font-jetbrains text-[11px] tabular-nums text-[#999999]">{formatMetricNumber(metrics.clicks ?? 0)}</td>
                              )}
                              {hasBookmarks && (
                                <td className="text-right py-2.5 px-2 font-jetbrains text-[11px] tabular-nums text-[#999999]">{formatMetricNumber(metrics.bookmarks ?? 0)}</td>
                              )}
                              {hasReach && (
                                <td className="text-right py-2.5 px-2 font-jetbrains text-[11px] tabular-nums text-[#999999]">{formatMetricNumber(metrics.reach ?? 0)}</td>
                              )}
                              <td className="text-right py-2.5 px-5 font-jetbrains text-[11px] tabular-nums text-emerald-500 font-medium">{engRate > 0 ? `${engRate.toFixed(1)}%` : '—'}</td>
                            </tr>
                              )
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                  )
                })() : (
                  <div className="bg-[#0F0F0F] border border-[#1a1a1a] p-5">
                    <p className="font-jetbrains text-[9px] font-semibold text-[#555555] tracking-wider uppercase mb-4">{tPlatformBreakdown('title')}</p>
                    <div className="flex items-center justify-center h-[120px] text-[#4B5563]">
                      <p className="font-jetbrains text-xs">{tPlatformBreakdown('noMetricsYet')}</p>
                    </div>
                  </div>
                )}
              </div>

              {/* Best Posting Times Heatmap */}
              <BestTimesHeatmap
                posts={workspacePosts}
                dateRange={parseInt(dateRange)}
              />

            </div>
      </div>


    </>
  )
}
