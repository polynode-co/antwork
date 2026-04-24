'use client'

import React, { useState, useEffect, useMemo, useRef } from 'react'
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
  }, [analyticsData, workspacePosts, dateRangeDates])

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
      <div className="flex-1 overflow-auto bg-[#FDFCF9] text-[#1A1A1A]">
            <div className="max-w-[1280px] mx-auto px-6 md:px-12 py-10 md:py-14 flex flex-col gap-9">
              {/* Editorial header — inspector framing */}
              <header className="flex flex-col gap-3.5">
                <div className="flex items-center justify-between gap-4 flex-wrap">
                  <div className="flex items-center gap-2.5">
                    <span className="w-6 h-px bg-[#FF6D1F]" />
                    <span className="font-sans text-[11px] font-bold tracking-[0.25em] text-[#FF6D1F] uppercase">
                      Inspector  ·  Analytics
                    </span>
                  </div>
                  <Select value={dateRange} onValueChange={(value: '7' | '30' | '90' | '365') => setDateRange(value)}>
                    <SelectTrigger id="date-range" className="w-[160px] !bg-[#FDFCF9] !border-[#E5E2DC] !text-[#1A1A1A] !rounded-none font-sans text-[13px]">
                      <Calendar className="h-3.5 w-3.5 mr-2 text-[#777777]" />
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="bg-[#FDFCF9] border-[#E5E2DC]">
                      <SelectItem value="7">{tQuickStats('last7Days')}</SelectItem>
                      <SelectItem value="30">{tQuickStats('last30Days')}</SelectItem>
                      <SelectItem value="90">{tQuickStats('last90Days')}</SelectItem>
                      <SelectItem value="365">{tQuickStats('lastYear')}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <h1 className="font-playfair font-semibold text-[#1A1A1A] text-[34px] md:text-[42px] leading-[1.08] tracking-[-0.02em] max-w-[1100px]">
                  {engagementMetrics.publishedCount > 0
                    ? <>How your AI&apos;s posts<br className="hidden md:block" /> are landing.</>
                    : <>Nothing to measure yet.</>
                  }
                </h1>
                <p className="font-sans text-[#555555] text-[15px] leading-[1.6] max-w-[760px]">
                  {engagementMetrics.publishedCount > 0
                    ? 'Engagement, reach and trends across every connected platform. Refreshed when your AI publishes.'
                    : "Once your AI publishes a few posts, this is where you'll watch impressions, engagement, and best posting times accumulate."}
                </p>
              </header>

              {/* Stat strip — cream inspector style */}
              <div data-tour="quick-stats" className="grid grid-cols-2 md:grid-cols-4 border-y border-[#E5E2DC]">
                <AnalyticsStat
                  label={tEngagement('totalImpressions').toUpperCase()}
                  value={formatMetricNumber(engagementMetrics.totalImpressions)}
                  hint={engagementMetrics.publishedCount > 0
                    ? `${formatMetricNumber(Math.round(engagementMetrics.totalImpressions / engagementMetrics.publishedCount))} ${tEngagement('avgPerPost')}`
                    : tEngagement('noData')}
                  divider
                />
                <AnalyticsStat
                  label={tEngagement('totalEngagement').toUpperCase()}
                  value={formatMetricNumber(engagementMetrics.totalEngagement)}
                  divider
                  customHint={
                    <div className="flex items-center gap-3 font-sans text-[11.5px] text-[#777777]">
                      <span className="flex items-center gap-1"><Heart className="h-3 w-3 text-pink-500" />{formatMetricNumber(engagementMetrics.totalLikes)}</span>
                      <span className="flex items-center gap-1"><MessageCircle className="h-3 w-3 text-blue-500" />{formatMetricNumber(engagementMetrics.totalComments)}</span>
                      <span className="flex items-center gap-1"><Repeat2 className="h-3 w-3 text-green-600" />{formatMetricNumber(engagementMetrics.totalShares)}</span>
                    </div>
                  }
                />
                <AnalyticsStat
                  label={tEngagement('engagementRate').toUpperCase()}
                  value={engagementMetrics.totalImpressions > 0
                    ? `${((engagementMetrics.totalEngagement / engagementMetrics.totalImpressions) * 100).toFixed(1)}%`
                    : '—'}
                  hint={engagementMetrics.totalImpressions > 0
                    ? tEngagement('engRateFormula')
                    : tEngagement('noData')}
                  divider
                />
                <AnalyticsStat
                  label={tEngagement('avgEngagement').toUpperCase()}
                  value={engagementMetrics.publishedCount > 0
                    ? formatMetricNumber(Math.round(engagementMetrics.totalEngagement / engagementMetrics.publishedCount))
                    : '—'}
                  hint={engagementMetrics.publishedCount > 0
                    ? `${engagementMetrics.publishedCount} ${tEngagement('publishedPosts').toLowerCase()}`
                    : tEngagement('noData')}
                />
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
                  <div className="bg-[#FDFCF9] border border-[#E5E2DC]">
                    <div className="px-6 pt-5 pb-3 border-b border-[#E5E2DC]">
                      <h3 className="font-playfair font-semibold text-[20px] text-[#1A1A1A] tracking-[-0.012em]">
                        {tPlatformBreakdown('title')}
                      </h3>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead>
                          <tr className="border-b border-[#E5E2DC] bg-[#FAF7F1]">
                            <th className="text-left py-2.5 px-6 font-sans text-[10px] font-bold text-[#777777] tracking-[0.18em] uppercase">{tPlatformBreakdown('platform')}</th>
                            <th className="text-right py-2.5 px-2"><Heart className="h-3 w-3 inline text-pink-500" /></th>
                            <th className="text-right py-2.5 px-2"><MessageCircle className="h-3 w-3 inline text-blue-500" /></th>
                            <th className="text-right py-2.5 px-2"><Repeat2 className="h-3 w-3 inline text-green-600" /></th>
                            <th className="text-right py-2.5 px-2"><Eye className="h-3 w-3 inline text-[#777777]" /></th>
                            {hasSaves && (<th className="text-right py-2.5 px-2"><Bookmark className="h-3 w-3 inline text-orange-500" /></th>)}
                            {hasClicks && (<th className="text-right py-2.5 px-2"><MousePointerClick className="h-3 w-3 inline text-cyan-600" /></th>)}
                            {hasBookmarks && (<th className="text-right py-2.5 px-2"><Share2 className="h-3 w-3 inline text-indigo-500" /></th>)}
                            {hasReach && (<th className="text-right py-2.5 px-2"><Users className="h-3 w-3 inline text-teal-600" /></th>)}
                            <th className="text-right py-2.5 px-6 font-sans text-[10px] font-bold text-[#777777] tracking-[0.18em] uppercase">eng %</th>
                          </tr>
                        </thead>
                        <tbody>
                          {Object.entries(engagementMetrics.platformTotals)
                            .sort(([, a], [, b]) => (b.likes + b.comments + b.shares) - (a.likes + a.comments + a.shares))
                            .map(([platform, metrics]) => {
                              const engagement = metrics.likes + metrics.comments + metrics.shares
                              const engRate = metrics.impressions > 0 ? (engagement / metrics.impressions) * 100 : 0
                              return (
                            <tr key={platform} className="border-b border-[#E5E2DC] last:border-0">
                              <td className="py-3 px-6">
                                <div className="flex items-center gap-2.5">
                                  {getPlatformLogo(platform) && (
                                    <Image
                                      src={getPlatformLogo(platform)!}
                                      alt={platform}
                                      width={18}
                                      height={18}
                                      className="rounded"
                                    />
                                  )}
                                  <span className="font-sans text-[13px] font-semibold text-[#1A1A1A]">{getPlatformDisplayName(platform)}</span>
                                </div>
                              </td>
                              <td className="text-right py-3 px-2 font-sans text-[12.5px] tabular-nums text-[#1A1A1A]">{formatMetricNumber(metrics.likes)}</td>
                              <td className="text-right py-3 px-2 font-sans text-[12.5px] tabular-nums text-[#1A1A1A]">{formatMetricNumber(metrics.comments)}</td>
                              <td className="text-right py-3 px-2 font-sans text-[12.5px] tabular-nums text-[#1A1A1A]">{formatMetricNumber(metrics.shares)}</td>
                              <td className="text-right py-3 px-2 font-sans text-[12.5px] tabular-nums text-[#1A1A1A]">{formatMetricNumber(metrics.impressions)}</td>
                              {hasSaves && (<td className="text-right py-3 px-2 font-sans text-[12.5px] tabular-nums text-[#1A1A1A]">{formatMetricNumber(metrics.saves ?? 0)}</td>)}
                              {hasClicks && (<td className="text-right py-3 px-2 font-sans text-[12.5px] tabular-nums text-[#1A1A1A]">{formatMetricNumber(metrics.clicks ?? 0)}</td>)}
                              {hasBookmarks && (<td className="text-right py-3 px-2 font-sans text-[12.5px] tabular-nums text-[#1A1A1A]">{formatMetricNumber(metrics.bookmarks ?? 0)}</td>)}
                              {hasReach && (<td className="text-right py-3 px-2 font-sans text-[12.5px] tabular-nums text-[#1A1A1A]">{formatMetricNumber(metrics.reach ?? 0)}</td>)}
                              <td className="text-right py-3 px-6 font-sans text-[12.5px] tabular-nums text-[#16A34A] font-semibold">{engRate > 0 ? `${engRate.toFixed(1)}%` : '—'}</td>
                            </tr>
                              )
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                  )
                })() : (
                  <div className="bg-[#FDFCF9] border border-[#E5E2DC] p-6">
                    <h3 className="font-playfair font-semibold text-[20px] text-[#1A1A1A] tracking-[-0.012em] mb-4">{tPlatformBreakdown('title')}</h3>
                    <div className="flex items-center justify-center h-[120px]">
                      <p className="font-playfair italic text-[15px] text-[#777777]">{tPlatformBreakdown('noMetricsYet')}</p>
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

/* -------------------- AnalyticsStat (cream inspector) -------------------- */

function AnalyticsStat({
  label,
  value,
  hint,
  customHint,
  divider,
}: {
  label: string
  value: number | string
  hint?: string
  customHint?: React.ReactNode
  divider?: boolean
}) {
  return (
    <div
      className={`flex flex-col gap-1.5 px-6 py-6 ${divider ? 'md:border-r md:border-[#E5E2DC]' : ''}`}
    >
      <span className="font-sans text-[10px] font-bold tracking-[0.22em] text-[#777777]">{label}</span>
      <span className="font-playfair font-semibold text-[34px] leading-none tracking-[-0.04em] text-[#1A1A1A]">
        {value}
      </span>
      {customHint || (hint && <span className="font-sans text-[12px] text-[#777777] mt-0.5">{hint}</span>)}
    </div>
  )
}
