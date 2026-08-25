'use client'

import React, { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { useParams } from 'next/navigation'
import Image from 'next/image'
import { useWorkspace } from '@/contexts/workspace-context'
import { useAuth } from '@/components/auth/auth-context'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { Link } from '@/i18n/routing'
import {
  Pencil,
  ExternalLink,
  ChevronDown,
  Check,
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
import { useTranslations } from 'next-intl'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import { WorkspaceIdentityModal } from '@/components/workspace/workspace-identity-modal'
import { PostPreviewModal } from '@/components/posts/dialogs/post-preview-modal'
import { getPlatformLogo, platformLogoNeedsInvert, getPlatformDisplayName } from '@/lib/platform-utils'
import { getPublishedUrl, formatMetricNumber } from '@/components/posts/shared/table-utils'
import { EngagementTrendChart } from '@/components/workspace/engagement-trend-chart'
import { TopPostsTable } from '@/components/workspace/top-posts-table'
import { BestTimesHeatmap } from '@/components/workspace/best-times-heatmap'
import { cn } from '@/lib/utils'
import type { ScheduledPost, SocialAccount, PostMetrics } from '@/types/database'

const KNOWN_PLATFORMS = [
  'linkedin',
  'x',
  'instagram',
  'threads',
  'facebook',
  'tiktok',
  'youtube',
  'pinterest',
] as const

const CONTRIB_LEVEL_COLORS = ['#F1ECE2', '#FAD7B6', '#F7B380', '#F58E50', '#FF6D1F'] as const
const CONTRIB_WEEKS = 53

export default function WorkspacePage() {
  const params = useParams()
  const workspaceId = params.workspaceId as string
  const { currentWorkspace, scheduledPosts, loading } = useWorkspace()
  const { user, loading: authLoading } = useAuth()
  const { socialAccounts } = useSocialAccounts()

  const [identityModalOpen, setIdentityModalOpen] = useState(false)
  const [previewPost, setPreviewPost] = useState<ScheduledPost | null>(null)

  const workspacePosts = useMemo(
    () => scheduledPosts.filter((p) => p.workspaceId === workspaceId),
    [scheduledPosts, workspaceId]
  )

  const upcomingPosts = useMemo(
    () =>
      workspacePosts
        .filter((p) => p.status === 'scheduled' && p.scheduledFor)
        .sort(
          (a, b) =>
            new Date(a.scheduledFor as unknown as string).getTime() -
            new Date(b.scheduledFor as unknown as string).getTime()
        )
        .slice(0, 2),
    [workspacePosts]
  )

  const recentPosts = useMemo(
    () =>
      workspacePosts
        .slice()
        .sort((a, b) => {
          const aTime = new Date((a.updatedAt ?? a.createdAt) as unknown as string).getTime()
          const bTime = new Date((b.updatedAt ?? b.createdAt) as unknown as string).getTime()
          return bTime - aTime
        })
        .slice(0, 5),
    [workspacePosts]
  )

  /* ----------------------------- analytics ------------------------------ */
  // One shared date-range drives all the analytics sections below (engagement
  // stats, trend chart, top posts, platform breakdown, best times).
  const [dateRange, setDateRange] = useState<'7' | '30' | '90' | '365'>('30')
  const tQuickStats = useTranslations('analytics.quickStats')
  const tEngagement = useTranslations('analytics.engagementCards')
  const tPlatformBreakdown = useTranslations('analytics.platformBreakdown')

  const dateRangeDates = useMemo(() => {
    const today = new Date()
    today.setHours(23, 59, 59, 999)
    const daysAgo = new Date(today)
    daysAgo.setDate(daysAgo.getDate() - parseInt(dateRange))
    daysAgo.setHours(0, 0, 0, 0)
    return { start: daysAgo, end: today }
  }, [dateRange])

  // Real per-day analytics from the daily_metrics rollups — the source of
  // truth for "what actually happened in the last N days", not lifetime
  // totals on posts published in that range.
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
        // error-reporting: log-only — an aborted request is the user navigating
        // away
        console.error('[dashboard] timeseries fetch failed', err)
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

    // Posts published in this range — only for the "X published posts" counter
    // and "avg per post". Engagement numbers come from the timeseries.
    const publishedInRange = workspacePosts.filter((post) => {
      const postDate = new Date(post.scheduledFor as unknown as string)
      return (
        post.status === 'published' &&
        postDate >= dateRangeDates.start &&
        postDate <= dateRangeDates.end
      )
    })

    return {
      totalLikes,
      totalComments,
      totalShares,
      totalImpressions,
      totalEngagement: totalLikes + totalComments + totalShares,
      platformTotals,
      publishedCount: publishedInRange.length,
    }
  }, [analyticsData, workspacePosts, dateRangeDates])

  if (loading || !currentWorkspace) {
    return (
      <div className="flex items-center justify-center h-full w-full bg-[#FDFCF9]">
        <BrandedLoading />
      </div>
    )
  }

  const today = new Date()
  const formatWeekday = today.toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  })

  return (
    <div className="flex-1 overflow-auto bg-[#FDFCF9] text-[#1A1A1A]">
      <div className="max-w-[1280px] mx-auto px-4 sm:px-6 md:px-10 py-8 md:py-10 flex flex-col gap-6">
        {/* Header — logo + name + edit pencil + website + date */}
        <header className="flex items-center justify-between gap-4 flex-wrap">
          <div className="flex items-center gap-4 flex-wrap">
            {currentWorkspace.logoUrl ? (
              <Image
                src={currentWorkspace.logoUrl}
                alt={currentWorkspace.name}
                width={48}
                height={48}
                className="w-12 h-12 object-contain rounded shrink-0"
                unoptimized
              />
            ) : (
              <div className="w-12 h-12 flex items-center justify-center bg-[#FF6D1F]/10 text-[#FF6D1F] text-[20px] font-bold shrink-0">
                {currentWorkspace.name.charAt(0).toUpperCase()}
              </div>
            )}
            <div className="flex items-baseline gap-3 flex-wrap min-w-0">
              <h1 className="font-semibold text-[28px] leading-[1.05] tracking-[-0.02em]">
                {currentWorkspace.name}
              </h1>
              <button
                type="button"
                onClick={() => setIdentityModalOpen(true)}
                aria-label="Edit workspace identity"
                className="inline-flex items-center justify-center w-7 h-7 text-[#777777] hover:text-[#FF6D1F] hover:bg-[#FAF7F1] transition-colors"
              >
                <Pencil className="w-3 h-3" strokeWidth={2} />
              </button>
              {currentWorkspace.website && (
                <a
                  href={
                    currentWorkspace.website.startsWith('http')
                      ? currentWorkspace.website
                      : `https://${currentWorkspace.website}`
                  }
                  target="_blank"
                  rel="noreferrer"
                  className="font-mono text-[11.5px] text-[#777777] hover:text-[#FF6D1F] transition-colors truncate"
                >
                  {currentWorkspace.website}
                </a>
              )}
            </div>
          </div>
          <div className="flex items-center gap-4">
            <span className="hidden sm:inline font-sans text-[12px] text-[#777777]">{formatWeekday}</span>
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
        </header>

        {/* Engagement stats — driven by the shared date-range picker */}
        <section data-tour="quick-stats" className="grid grid-cols-2 md:grid-cols-4 bg-[#FDFCF9] border border-[#E5E2DC]">
          <AnalyticsStat
            label={tEngagement('totalImpressions')}
            value={formatMetricNumber(engagementMetrics.totalImpressions)}
            hint={engagementMetrics.publishedCount > 0
              ? `${formatMetricNumber(Math.round(engagementMetrics.totalImpressions / engagementMetrics.publishedCount))} ${tEngagement('avgPerPost')}`
              : tEngagement('noData')}
            divider
          />
          <AnalyticsStat
            label={tEngagement('totalEngagement')}
            value={formatMetricNumber(engagementMetrics.totalEngagement)}
            divider
            customHint={
              <div className="flex items-center gap-3 font-sans text-[11px] text-[#999999] mt-0.5">
                <span className="flex items-center gap-1"><Heart className="h-3 w-3 text-pink-500" />{formatMetricNumber(engagementMetrics.totalLikes)}</span>
                <span className="flex items-center gap-1"><MessageCircle className="h-3 w-3 text-blue-500" />{formatMetricNumber(engagementMetrics.totalComments)}</span>
                <span className="flex items-center gap-1"><Repeat2 className="h-3 w-3 text-green-600" />{formatMetricNumber(engagementMetrics.totalShares)}</span>
              </div>
            }
          />
          <AnalyticsStat
            label={tEngagement('engagementRate')}
            value={engagementMetrics.totalImpressions > 0
              ? `${((engagementMetrics.totalEngagement / engagementMetrics.totalImpressions) * 100).toFixed(1)}%`
              : '—'}
            hint={engagementMetrics.totalImpressions > 0
              ? tEngagement('engRateFormula')
              : tEngagement('noData')}
            divider
          />
          <AnalyticsStat
            label={tEngagement('avgEngagement')}
            value={engagementMetrics.publishedCount > 0
              ? formatMetricNumber(Math.round(engagementMetrics.totalEngagement / engagementMetrics.publishedCount))
              : '—'}
            hint={engagementMetrics.publishedCount > 0
              ? `${engagementMetrics.publishedCount} ${tEngagement('publishedPosts').toLowerCase()}`
              : tEngagement('noData')}
          />
        </section>

        {/* Engagement trend — hero chart */}
        <EngagementTrendChart
          workspaceId={workspaceId}
          posts={workspacePosts}
          socialAccounts={socialAccounts}
          dateRange={parseInt(dateRange)}
          timeseries={analyticsData}
        />

        {/* Top performing posts — full-width leaderboard. Click a row to open
            the post preview; the trailing icon links to the live post. */}
        <TopPostsTable
          posts={workspacePosts}
          dateRange={dateRangeDates}
          socialAccounts={socialAccounts}
          onPostClick={setPreviewPost}
        />

        {/* Platform breakdown */}
        <div>
          {Object.keys(engagementMetrics.platformTotals).length > 0 ? (() => {
            const totals = Object.values(engagementMetrics.platformTotals)
            const hasSaves = totals.some((m) => (m.saves ?? 0) > 0)
            const hasClicks = totals.some((m) => (m.clicks ?? 0) > 0)
            const hasBookmarks = totals.some((m) => (m.bookmarks ?? 0) > 0)
            const hasReach = totals.some((m) => (m.reach ?? 0) > 0)
            return (
              <div className="bg-[#FDFCF9] border border-[#E5E2DC]">
                <div className="px-4 py-3 border-b border-[#E5E2DC]">
                  <h2 className="font-sans font-semibold text-[14px] text-[#1A1A1A]">
                    {tPlatformBreakdown('title')}
                  </h2>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-[#E5E2DC] bg-[#FAF7F1]">
                        <th className="text-left py-2.5 px-4 font-sans text-[11px] font-medium text-[#777777]">{tPlatformBreakdown('platform')}</th>
                        <th className="text-right py-2.5 px-2"><Heart className="h-3 w-3 inline text-pink-500" /></th>
                        <th className="text-right py-2.5 px-2"><MessageCircle className="h-3 w-3 inline text-blue-500" /></th>
                        <th className="text-right py-2.5 px-2"><Repeat2 className="h-3 w-3 inline text-green-600" /></th>
                        <th className="text-right py-2.5 px-2"><Eye className="h-3 w-3 inline text-[#777777]" /></th>
                        {hasSaves && (<th className="text-right py-2.5 px-2"><Bookmark className="h-3 w-3 inline text-orange-500" /></th>)}
                        {hasClicks && (<th className="text-right py-2.5 px-2"><MousePointerClick className="h-3 w-3 inline text-cyan-600" /></th>)}
                        {hasBookmarks && (<th className="text-right py-2.5 px-2"><Share2 className="h-3 w-3 inline text-indigo-500" /></th>)}
                        {hasReach && (<th className="text-right py-2.5 px-2"><Users className="h-3 w-3 inline text-teal-600" /></th>)}
                        <th className="text-right py-2.5 px-4 font-sans text-[11px] font-medium text-[#777777]">eng %</th>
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
                              <td className="py-3 px-4">
                                <div className="flex items-center gap-2.5">
                                  {getPlatformLogo(platform) && (
                                    <Image src={getPlatformLogo(platform)!} alt={platform} width={18} height={18} className="rounded" />
                                  )}
                                  <span className="font-sans text-[13px] font-medium text-[#1A1A1A]">{getPlatformDisplayName(platform)}</span>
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
                              <td className="text-right py-3 px-4 font-sans text-[12.5px] tabular-nums text-[#16A34A] font-semibold">{engRate > 0 ? `${engRate.toFixed(1)}%` : '—'}</td>
                            </tr>
                          )
                        })}
                    </tbody>
                  </table>
                </div>
              </div>
            )
          })() : (
            <div className="bg-[#FDFCF9] border border-[#E5E2DC] p-4">
              <h2 className="font-sans font-semibold text-[14px] text-[#1A1A1A] mb-3">{tPlatformBreakdown('title')}</h2>
              <div className="flex items-center justify-center h-[120px]">
                <p className="font-sans text-[13px] text-[#777777]">{tPlatformBreakdown('noMetricsYet')}</p>
              </div>
            </div>
          )}
        </div>

        {/* Best posting times heatmap */}
        <BestTimesHeatmap posts={workspacePosts} dateRange={parseInt(dateRange)} />

        {/* Connected accounts — read-only visual grid. Click any card to open
            the account's profile on the platform itself. "Manage →" links to
            the dedicated /socials page where you connect new platforms,
            reconnect tokens, or disconnect. */}
        {socialAccounts.length > 0 && (
          <ConnectedAccounts workspaceId={workspaceId} accounts={socialAccounts} />
        )}

        {/* Publishing activity */}
        <ContributionGraph posts={workspacePosts} />

        {/* Two-column: recent posts + next up */}
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_360px] gap-5 items-start">
          {/* Recent posts */}
          <div className="flex flex-col gap-3 min-w-0">
            <h2 className="font-sans font-semibold text-[14px] text-[#1A1A1A]">Recent posts</h2>
            <div className="bg-[#FDFCF9] border border-[#E5E2DC]">
              {recentPosts.length === 0 ? (
                <div className="flex items-center justify-center py-10 px-6 text-center">
                  <p className="font-sans text-[13px] text-[#777777]">
                    No posts yet. Ask your AI to draft one.
                  </p>
                </div>
              ) : (
                recentPosts.map((post, i) => {
                  const platform = post.platform || 'linkedin'
                  const preview = post.content?.text || ''
                  const stamp = (post.updatedAt ?? post.createdAt) as unknown as string
                  const statusLabel =
                    post.status === 'published'
                      ? 'Published'
                      : post.status === 'scheduled'
                      ? 'Scheduled'
                      : post.status === 'failed'
                      ? 'Failed'
                      : 'Draft'
                  const statusColor =
                    post.status === 'published'
                      ? 'text-[#16A34A]'
                      : post.status === 'scheduled'
                      ? 'text-[#FF6D1F]'
                      : post.status === 'failed'
                      ? 'text-[#DC2626]'
                      : 'text-[#777777]'
                  const account = socialAccounts.find((a) => a.id === post.accountId) ?? null
                  const liveUrl = post.status === 'published'
                    ? getPublishedUrl(post, platform, account)
                    : null
                  const rowClassName = cn(
                    'w-full flex items-center gap-4 px-4 py-3 overflow-hidden hover:bg-[#FAF7F1] transition-colors text-left',
                    i < recentPosts.length - 1 ? 'border-b border-[#E5E2DC]' : ''
                  )
                  const rowBody = (
                    <>
                      <div className="flex flex-col w-24 shrink-0">
                        <span className="font-sans text-[12px] font-medium text-[#1A1A1A]">
                          {formatActivityTimestamp(stamp)}
                        </span>
                        <span className={`font-sans text-[11px] font-medium ${statusColor}`}>
                          {statusLabel}
                        </span>
                      </div>
                      <div className="flex-1 min-w-0 flex items-center gap-2.5">
                        <PostAccountAvatar platform={platform} account={account} />
                        <span className="font-sans text-[13px] text-[#1A1A1A] truncate">
                          {preview || (
                            <span className="italic text-[#999999]">Empty post</span>
                          )}
                        </span>
                      </div>
                    </>
                  )
                  return liveUrl ? (
                    <a
                      key={post.id}
                      href={liveUrl}
                      target="_blank"
                      rel="noreferrer"
                      className={rowClassName}
                    >
                      {rowBody}
                    </a>
                  ) : (
                    <button
                      key={post.id}
                      type="button"
                      onClick={() => setPreviewPost(post)}
                      className={rowClassName}
                    >
                      {rowBody}
                    </button>
                  )
                })
              )}
            </div>
          </div>

          {/* Next up */}
          <div className="flex flex-col gap-3 min-w-0">
            <h2 className="font-sans font-semibold text-[14px] text-[#1A1A1A]">Next up</h2>
            {upcomingPosts.length === 0 ? (
              <div className="flex flex-col gap-1.5 px-4 py-4 bg-[#FDFCF9] border border-[#E5E2DC]">
                <p className="font-sans text-[13px] font-medium text-[#1A1A1A]">
                  Nothing scheduled
                </p>
                <p className="font-sans text-[12px] text-[#777777] leading-[1.5]">
                  Try{' '}
                  <span className="font-mono text-[11px]">
                    &ldquo;schedule this for tomorrow 9am&rdquo;
                  </span>
                </p>
              </div>
            ) : (
              upcomingPosts.map((post) => {
                const platform = post.platform || 'linkedin'
                const scheduled = new Date(post.scheduledFor as unknown as string)
                const preview = post.content?.text || ''
                const account = socialAccounts.find((a) => a.id === post.accountId) ?? null
                const accountLabel =
                  account?.accountName || account?.accountHandle || getPlatformDisplayName(platform)
                return (
                  <button
                    key={post.id}
                    type="button"
                    onClick={() => setPreviewPost(post)}
                    className="w-full flex flex-col gap-2 px-4 py-3 bg-[#FDFCF9] border border-[#E5E2DC] hover:border-[#FF6D1F] transition-colors text-left"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <PostAccountAvatar platform={platform} account={account} />
                        <span className="font-sans text-[11px] font-medium text-[#555555] truncate">
                          {accountLabel}
                        </span>
                      </div>
                      <span className="font-sans text-[11px] font-medium text-[#FF6D1F] shrink-0">
                        {formatRelativeDay(scheduled)}, {formatTime(scheduled)}
                      </span>
                    </div>
                    <p className="font-sans text-[13px] text-[#1A1A1A] leading-[1.45] line-clamp-3">
                      {preview.slice(0, 140)}
                      {preview.length > 140 ? '…' : ''}
                    </p>
                  </button>
                )
              })
            )}
          </div>
        </div>

      </div>

      <WorkspaceIdentityModal open={identityModalOpen} onOpenChange={setIdentityModalOpen} />
      {previewPost && (
        <PostPreviewModal
          post={previewPost}
          socialAccounts={socialAccounts}
          open={!!previewPost}
          onOpenChange={(open) => {
            if (!open) setPreviewPost(null)
          }}
        />
      )}
    </div>
  )
}

/* ------------------------- post account avatar -------------------------- */

function PostAccountAvatar({
  platform,
  account,
}: {
  platform: string
  account: SocialAccount | null
}) {
  const logoPath = getPlatformLogo(platform)
  const displayName = getPlatformDisplayName(platform)
  const handle = account?.accountHandle || account?.accountName || displayName
  const initials = (account?.accountName || account?.accountHandle || displayName)
    .split(/\s+/)
    .map((s) => s[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase()

  return (
    <span className="relative inline-flex h-6 w-6 items-center justify-center shrink-0">
      <span className="h-6 w-6 rounded-full bg-[#EDE9E1] overflow-hidden flex items-center justify-center text-[8px] font-semibold text-[#777777]">
        {account?.profileImageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={account.profileImageUrl}
            alt={handle}
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover"
          />
        ) : (
          <span>{initials || '?'}</span>
        )}
      </span>
      {logoPath && (
        <span className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full bg-[#FDFCF9] flex items-center justify-center border border-[#E5E2DC]">
          <Image
            src={logoPath}
            alt={displayName}
            width={8}
            height={8}
            className={cn('object-contain', platformLogoNeedsInvert(platform) && 'brightness-0')}
          />
        </span>
      )}
    </span>
  )
}

/* ----------------------------- date helpers ------------------------------ */

function formatRelativeDay(date: Date): string {
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const target = new Date(date)
  target.setHours(0, 0, 0, 0)
  const diffDays = Math.round((target.getTime() - today.getTime()) / 86400000)
  if (diffDays === 0) return 'Today'
  if (diffDays === 1) return 'Tomorrow'
  if (diffDays === -1) return 'Yesterday'
  if (diffDays > 0 && diffDays < 7)
    return date.toLocaleDateString(undefined, { weekday: 'long' })
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

function formatTime(date: Date): string {
  return date.toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}

function formatActivityTimestamp(calledAt: string | null): string {
  if (!calledAt) return ''
  const d = new Date(calledAt)
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const target = new Date(d)
  target.setHours(0, 0, 0, 0)
  if (target.getTime() === today.getTime()) return formatTime(d)
  if ((today.getTime() - target.getTime()) / 86400000 === 1) return 'Yesterday'
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

/* ------------------------------- pieces ---------------------------------- */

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
    <div className={cn('flex flex-col gap-1 px-4 py-3.5', divider ? 'md:border-r md:border-[#E5E2DC]' : '')}>
      <span className="font-sans text-[11px] font-medium text-[#777777]">{label}</span>
      <span className="font-sans font-semibold text-[24px] leading-none tracking-[-0.01em] text-[#1A1A1A] tabular-nums">
        {value}
      </span>
      {customHint || (hint && <span className="font-sans text-[11px] text-[#999999] mt-0.5">{hint}</span>)}
    </div>
  )
}

function platformLabel(platform: string): string {
  switch (platform) {
    case 'x':
      return 'X'
    case 'linkedin':
      return 'LinkedIn'
    case 'instagram':
      return 'Instagram'
    case 'threads':
      return 'Threads'
    case 'facebook':
      return 'Facebook'
    case 'tiktok':
      return 'TikTok'
    case 'youtube':
      return 'YouTube'
    case 'pinterest':
      return 'Pinterest'
    default:
      return platform
  }
}

function getPlatformIcon(platform: string): { src: string; invert?: boolean; unoptimized?: boolean } {
  switch (platform) {
    case 'linkedin':
      return { src: '/linkedin-logo.svg' }
    case 'x':
      return { src: '/x-logo.svg', invert: true }
    case 'facebook':
      return { src: '/facebook-logo.svg' }
    case 'threads':
      return { src: '/threads-logo.webp', unoptimized: true }
    case 'youtube':
      return { src: '/youtube-logo.svg' }
    case 'instagram':
      return { src: '/Instagram_logo_2022.svg.webp', unoptimized: true }
    case 'tiktok':
      return { src: '/tiktok-logo.svg', invert: true }
    case 'pinterest':
      return { src: '/pinterest-logo.svg' }
    default:
      return { src: '' }
  }
}

function externalProfileUrl(acc: SocialAccount): string | null {
  const handle = (acc.accountHandle || '').replace(/^@/, '').trim()
  switch (acc.platform) {
    case 'linkedin':
      if (!handle) return null
      return acc.accountType === 'organization'
        ? `https://www.linkedin.com/company/${handle}`
        : `https://www.linkedin.com/in/${handle}`
    case 'x':
      return handle ? `https://x.com/${handle}` : null
    case 'instagram':
      return handle ? `https://instagram.com/${handle}` : null
    case 'threads':
      return handle ? `https://www.threads.net/@${handle}` : null
    case 'facebook':
      if (acc.accountId) return `https://facebook.com/${acc.accountId}`
      return handle ? `https://facebook.com/${handle}` : null
    case 'tiktok':
      return handle ? `https://www.tiktok.com/@${handle}` : null
    case 'youtube':
      if (handle) return `https://www.youtube.com/@${handle}`
      return acc.accountId ? `https://www.youtube.com/channel/${acc.accountId}` : null
    case 'pinterest':
      return handle ? `https://www.pinterest.com/${handle}` : null
    default:
      return null
  }
}

function ConnectedAccounts({
  workspaceId,
  accounts,
}: {
  workspaceId: string
  accounts: SocialAccount[]
}) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-4">
        <h2 className="font-sans font-semibold text-[14px] text-[#1A1A1A]">
          Connected accounts
          <span className="ml-2 font-normal text-[12px] text-[#777777]">({accounts.length})</span>
        </h2>
        <Link
          href={`/workspace/${workspaceId}/connections`}
          className="font-sans text-[12px] font-medium text-[#FF6D1F] hover:text-[#FF6D1F]/80"
        >
          Manage →
        </Link>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 bg-[#FDFCF9] border border-[#E5E2DC]">
        {accounts.map((acc, i) => {
          const url = externalProfileUrl(acc)
          const handleText =
            acc.accountHandle && acc.accountHandle !== acc.accountName
              ? acc.accountHandle.startsWith('@')
                ? acc.accountHandle
                : `@${acc.accountHandle}`
              : platformLabel(acc.platform)
          const initials = (acc.accountName || acc.platform || '?')
            .split(/\s+/)
            .map((p) => p[0])
            .filter(Boolean)
            .slice(0, 2)
            .join('')
            .toUpperCase()
          const platformIcon = getPlatformIcon(acc.platform)

          const borderClasses = [
            i % 2 === 0 ? 'sm:border-r sm:border-[#E5E2DC]' : '',
            i % 3 !== 2 ? 'lg:border-r lg:border-[#E5E2DC]' : '',
            i % 4 !== 3 ? 'xl:border-r xl:border-[#E5E2DC]' : '',
            i < accounts.length - 4 ? 'xl:border-b xl:border-[#E5E2DC]' : '',
            i < accounts.length - 3 ? 'lg:border-b lg:border-[#E5E2DC]' : '',
            i < accounts.length - 2 ? 'sm:border-b sm:border-[#E5E2DC]' : '',
            i < accounts.length - 1 ? 'border-b border-[#E5E2DC]' : '',
          ].join(' ')

          const inner = (
            <>
              <div className="relative shrink-0">
                <div className="w-9 h-9 rounded-full bg-[#F0EDE5] border border-[#E5E2DC] overflow-hidden flex items-center justify-center">
                  {acc.profileImageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={acc.profileImageUrl}
                      alt={acc.accountName}
                      className="w-full h-full object-cover"
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        ;(e.currentTarget as HTMLImageElement).style.display = 'none'
                      }}
                    />
                  ) : (
                    <span className="font-sans font-semibold text-[11px] text-[#555555]">
                      {initials}
                    </span>
                  )}
                </div>
                {platformIcon.src && (
                  <div
                    className="absolute -bottom-0.5 -right-0.5 w-[18px] h-[18px] rounded-full bg-[#FDFCF9] border border-[#E5E2DC] flex items-center justify-center"
                    title={platformLabel(acc.platform)}
                  >
                    <Image
                      src={platformIcon.src}
                      alt={acc.platform}
                      width={11}
                      height={11}
                      className={cn('object-contain', platformIcon.invert && 'brightness-0')}
                      unoptimized={platformIcon.unoptimized}
                    />
                  </div>
                )}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="font-sans text-[13px] font-medium text-[#1A1A1A] truncate">
                    {acc.accountName}
                  </span>
                  {acc.tokenHealthStatus === 'needs_reconnection' && (
                    <span
                      className="w-1.5 h-1.5 rounded-full bg-[#DC2626] shrink-0"
                      title="Needs reconnection"
                    />
                  )}
                </div>
                <span className="font-sans text-[11px] text-[#777777] truncate block">
                  {handleText}
                </span>
              </div>
              {url && (
                <ExternalLink className="w-3.5 h-3.5 text-[#999999] shrink-0 group-hover:text-[#FF6D1F] transition-colors" />
              )}
            </>
          )

          const baseClasses = cn(
            'group flex items-center gap-3 px-4 py-3 hover:bg-[#FAF7F1] transition-colors min-w-0',
            borderClasses
          )

          return url ? (
            <a
              key={acc.id}
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              className={baseClasses}
            >
              {inner}
            </a>
          ) : (
            <div key={acc.id} className={baseClasses}>
              {inner}
            </div>
          )
        })}
      </div>
    </div>
  )
}

/* --------------------------- contribution graph -------------------------- */

function PlatformDropdown({
  value,
  onChange,
  options,
}: {
  value: string
  onChange: (v: string) => void
  options: string[]
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [open])

  const selectedIcon = value === 'all' ? null : getPlatformIcon(value)
  const selectedLabel = value === 'all' ? 'All platforms' : platformLabel(value)

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-2 font-sans text-[12px] text-[#1A1A1A] bg-[#FDFCF9] border border-[#E5E2DC] hover:border-[#FF6D1F] focus:border-[#FF6D1F] focus:outline-none px-2 py-1 cursor-pointer transition-colors"
      >
        {selectedIcon?.src && (
          <Image
            src={selectedIcon.src}
            alt={value}
            width={12}
            height={12}
            className={cn('object-contain', selectedIcon.invert && 'brightness-0')}
            unoptimized={selectedIcon.unoptimized}
          />
        )}
        <span>{selectedLabel}</span>
        <ChevronDown className="w-3 h-3 text-[#777777]" />
      </button>
      {open && (
        <div className="absolute right-0 top-full mt-1 z-30 min-w-[180px] bg-[#1A1A1A] shadow-[0_8px_20px_-4px_rgba(0,0,0,0.3)] py-1">
          <button
            type="button"
            onClick={() => {
              onChange('all')
              setOpen(false)
            }}
            className="w-full flex items-center gap-2 px-3 py-1.5 font-sans text-[12px] text-[#FDFCF9] hover:bg-[#2A2A2A] transition-colors text-left"
          >
            <Check className={cn('w-3 h-3 shrink-0', value === 'all' ? 'opacity-100' : 'opacity-0')} />
            <span>All platforms</span>
          </button>
          {options.map((p) => {
            const icon = getPlatformIcon(p)
            return (
              <button
                key={p}
                type="button"
                onClick={() => {
                  onChange(p)
                  setOpen(false)
                }}
                className="w-full flex items-center gap-2 px-3 py-1.5 font-sans text-[12px] text-[#FDFCF9] hover:bg-[#2A2A2A] transition-colors text-left"
              >
                <Check className={cn('w-3 h-3 shrink-0', value === p ? 'opacity-100' : 'opacity-0')} />
                {icon.src ? (
                  <Image
                    src={icon.src}
                    alt={p}
                    width={12}
                    height={12}
                    className={cn('object-contain shrink-0', icon.invert && 'invert')}
                    unoptimized={icon.unoptimized}
                  />
                ) : (
                  <span className="w-3" />
                )}
                <span>{platformLabel(p)}</span>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

function ContributionGraph({ posts }: { posts: ScheduledPost[] }) {
  const [platform, setPlatform] = useState<string>('all')

  const availablePlatforms = useMemo(() => {
    const set = new Set<string>()
    for (const post of posts) {
      if (post.status !== 'published') continue
      if (post.platform && (KNOWN_PLATFORMS as readonly string[]).includes(post.platform)) {
        set.add(post.platform)
      }
    }
    return Array.from(set).sort()
  }, [posts])

  const { weeks, total, streak, monthLabels } = useMemo(() => {
    const today = new Date()
    today.setHours(0, 0, 0, 0)

    const dayOfWeek = today.getDay()
    const endDate = new Date(today)
    endDate.setDate(today.getDate() + (6 - dayOfWeek))
    const startDate = new Date(endDate)
    startDate.setDate(endDate.getDate() - (CONTRIB_WEEKS * 7 - 1))

    const counts: Record<string, number> = {}
    for (const post of posts) {
      if (post.status !== 'published') continue
      if (platform !== 'all' && post.platform !== platform) continue
      const stamp = post.publishedAt ?? post.createdAt
      if (!stamp) continue
      const d = new Date(stamp as unknown as string)
      if (Number.isNaN(d.getTime())) continue
      const key = d.toISOString().slice(0, 10)
      counts[key] = (counts[key] || 0) + 1
    }

    type Cell = {
      count: number
      date: Date
      level: 0 | 1 | 2 | 3 | 4
      isFuture: boolean
    }
    const weeks: Cell[][] = []
    let total = 0
    for (let w = 0; w < CONTRIB_WEEKS; w++) {
      const week: Cell[] = []
      for (let d = 0; d < 7; d++) {
        const date = new Date(startDate)
        date.setDate(startDate.getDate() + w * 7 + d)
        const key = date.toISOString().slice(0, 10)
        const count = counts[key] || 0
        const isFuture = date.getTime() > today.getTime()
        if (!isFuture) total += count
        let level: Cell['level'] = 0
        if (count >= 5) level = 4
        else if (count >= 3) level = 3
        else if (count >= 2) level = 2
        else if (count >= 1) level = 1
        week.push({ count, date, level, isFuture })
      }
      weeks.push(week)
    }

    let streak = 0
    const cursor = new Date(today)
    while (counts[cursor.toISOString().slice(0, 10)] > 0) {
      streak++
      cursor.setDate(cursor.getDate() - 1)
    }

    const monthLabels: { weekIndex: number; label: string }[] = []
    let lastMonth = -1
    for (let w = 0; w < weeks.length; w++) {
      const firstDay = weeks[w][0].date
      if (firstDay.getMonth() !== lastMonth && firstDay.getDate() <= 7) {
        monthLabels.push({
          weekIndex: w,
          label: firstDay.toLocaleString(undefined, { month: 'short' }),
        })
        lastMonth = firstDay.getMonth()
      }
    }

    return { weeks, total, streak, monthLabels }
  }, [posts, platform])

  const gridTemplateColumns = `28px repeat(${CONTRIB_WEEKS}, minmax(0, 1fr))`

  const gridRef = useRef<HTMLDivElement>(null)
  const [tooltip, setTooltip] = useState<
    | { x: number; y: number; count: number; date: Date; level: 0 | 1 | 2 | 3 | 4 }
    | null
  >(null)

  const handleCellEnter = (
    e: React.MouseEvent<HTMLDivElement>,
    day: { count: number; date: Date; level: 0 | 1 | 2 | 3 | 4; isFuture: boolean }
  ) => {
    if (day.isFuture || !gridRef.current) return
    const cellRect = e.currentTarget.getBoundingClientRect()
    const gridRect = gridRef.current.getBoundingClientRect()
    setTooltip({
      x: cellRect.left - gridRect.left + cellRect.width / 2,
      y: cellRect.top - gridRect.top,
      count: day.count,
      date: day.date,
      level: day.level,
    })
  }

  return (
    <div className="flex flex-col gap-3 min-w-0">
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <h2 className="font-sans font-semibold text-[14px] text-[#1A1A1A]">
          Publishing activity
          <span className="ml-2 font-normal text-[12px] text-[#777777]">
            {total.toLocaleString()} {total === 1 ? 'post' : 'posts'} published · last 365 days
          </span>
        </h2>
        <div className="flex items-center gap-3">
          {streak > 0 && (
            <span className="font-sans text-[12px] font-medium text-[#FF6D1F]">
              {streak}-day streak
            </span>
          )}
          {availablePlatforms.length > 1 && (
            <PlatformDropdown value={platform} onChange={setPlatform} options={availablePlatforms} />
          )}
        </div>
      </div>

      <div className="bg-[#FDFCF9] border border-[#E5E2DC] px-4 md:px-5 py-4">
        <div
          ref={gridRef}
          className="relative grid gap-[3px]"
          style={{ gridTemplateColumns }}
          onMouseLeave={() => setTooltip(null)}
        >
          <div />
          {weeks.map((_, w) => {
            const m = monthLabels.find((ml) => ml.weekIndex === w)
            return (
              <div
                key={`m-${w}`}
                className="h-3 font-sans text-[10px] text-[#999999] leading-none overflow-visible whitespace-nowrap"
              >
                {m?.label || ''}
              </div>
            )
          })}

          {[0, 1, 2, 3, 4, 5, 6].map((row) => (
            <Fragment key={`r-${row}`}>
              <div className="flex items-center justify-end pr-1">
                {['', 'Mon', '', 'Wed', '', 'Fri', ''][row] && (
                  <span className="font-sans text-[10px] text-[#999999] leading-none">
                    {['', 'Mon', '', 'Wed', '', 'Fri', ''][row]}
                  </span>
                )}
              </div>
              {weeks.map((week, w) => {
                const day = week[row]
                return (
                  <div
                    key={`c-${row}-${w}`}
                    className="aspect-square rounded-[2px] transition-transform duration-100 hover:scale-[1.35]"
                    style={{
                      background: day.isFuture
                        ? 'transparent'
                        : CONTRIB_LEVEL_COLORS[day.level],
                    }}
                    onMouseEnter={(e) => handleCellEnter(e, day)}
                  />
                )
              })}
            </Fragment>
          ))}

          {tooltip && (
            <div
              className="absolute pointer-events-none z-20 -translate-x-1/2 -translate-y-full"
              style={{ left: tooltip.x, top: tooltip.y - 10 }}
            >
              <div className="bg-[#1A1A1A] text-[#FDFCF9] px-3 py-2 shadow-[0_8px_20px_-4px_rgba(0,0,0,0.18)] whitespace-nowrap">
                <div className="flex items-center gap-2">
                  <span
                    className="w-2 h-2 rounded-[1px] shrink-0"
                    style={{ background: CONTRIB_LEVEL_COLORS[tooltip.level] }}
                  />
                  <span className="font-sans font-semibold text-[12px] tracking-[-0.005em]">
                    {tooltip.count === 0
                      ? 'No posts'
                      : `${tooltip.count} ${tooltip.count === 1 ? 'post' : 'posts'}`}
                  </span>
                </div>
                <div className="font-sans text-[11px] text-[#999999] mt-1">
                  {tooltip.date.toLocaleDateString(undefined, {
                    weekday: 'long',
                    month: 'short',
                    day: 'numeric',
                    year: 'numeric',
                  })}
                </div>
              </div>
              <div className="absolute left-1/2 -translate-x-1/2 -bottom-[3px] w-1.5 h-1.5 bg-[#1A1A1A] rotate-45" />
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-4 mt-4 pt-3 border-t border-[#E5E2DC]">
          <span className="font-sans text-[11px] text-[#777777] italic">
            Published posts across{' '}
            {platform === 'all' ? 'every connected channel' : platformLabel(platform)}.
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <span className="font-sans text-[11px] text-[#999999]">Less</span>
            <div className="flex gap-[3px] items-center">
              {CONTRIB_LEVEL_COLORS.map((c) => (
                <div
                  key={c}
                  className="w-[11px] h-[11px] rounded-[2px]"
                  style={{ background: c }}
                />
              ))}
            </div>
            <span className="font-sans text-[11px] text-[#999999]">More</span>
          </div>
        </div>
      </div>
    </div>
  )
}
