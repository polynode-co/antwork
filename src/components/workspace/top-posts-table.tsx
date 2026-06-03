'use client'

import * as React from 'react'
import Image from 'next/image'
import { ScheduledPost, SocialAccount } from '@/types/database'
import { useTranslations } from 'next-intl'
import { Heart, MessageCircle, Repeat2, Eye, ExternalLink } from 'lucide-react'
import { formatMetricNumber, getPlatformLogo, getPlatformDisplayName, getPublishedUrl } from '@/components/posts/shared/table-utils'
import { useIsMobile } from '@/hooks/use-mobile'

interface TopPostsTableProps {
  posts: ScheduledPost[]
  dateRange: { start: Date; end: Date }
  socialAccounts?: SocialAccount[]
  /** Open the post in-app (dashboard wires this to the PostPreviewModal). */
  onPostClick?: (post: ScheduledPost) => void
}

interface RankedPost {
  post: ScheduledPost
  totalEngagement: number
  likes: number
  comments: number
  shares: number
  impressions: number
  platform: string | null
}

const supportedPlatforms = ['x', 'linkedin', 'facebook', 'threads', 'youtube', 'instagram', 'tiktok', 'pinterest']

const TOP_N = 10

export function TopPostsTable({ posts, dateRange, socialAccounts, onPostClick }: TopPostsTableProps) {
  const t = useTranslations('analytics.topPosts')
  const isMobile = useIsMobile()

  const topPosts = React.useMemo(() => {
    const ranked: RankedPost[] = []

    posts.forEach(post => {
      const postDate = new Date(post.scheduledFor)
      if (postDate < dateRange.start || postDate > dateRange.end) return
      if (post.status !== 'published' || !post.platformMetrics) return

      let likes = 0, comments = 0, shares = 0, impressions = 0
      let firstMetricsPlatform: string | null = null

      // Posts are single-account, but legacy (pre-2026-05-20) posts can hold
      // metrics under more than one platform key — keep summing every bucket
      // so their totals stay correct.
      for (const [platform, data] of Object.entries(post.platformMetrics)) {
        if (!data?.metrics) continue
        likes += data.metrics.likes ?? 0
        comments += data.metrics.comments ?? 0
        shares += data.metrics.shares ?? 0
        impressions += data.metrics.impressions ?? 0
        if (!firstMetricsPlatform && supportedPlatforms.includes(platform)) {
          firstMetricsPlatform = platform
        }
      }

      const totalEngagement = likes + comments + shares
      if (totalEngagement > 0 || impressions > 0) {
        // Single platform per post: the account binding wins; fall back to the
        // first platform that reported metrics for legacy docs without it.
        const platform = (post.platform && supportedPlatforms.includes(post.platform))
          ? post.platform
          : firstMetricsPlatform
        ranked.push({ post, totalEngagement, likes, comments, shares, impressions, platform })
      }
    })

    return ranked.sort((a, b) => b.totalEngagement - a.totalEngagement).slice(0, TOP_N)
  }, [posts, dateRange])

  const liveUrlFor = React.useCallback((item: RankedPost): string | null => {
    if (!item.platform) return null
    const account = socialAccounts?.find(a => a.id === item.post.accountId) ?? null
    return getPublishedUrl(item.post, item.platform, account)
  }, [socialAccounts])

  const engRateFor = (item: RankedPost): string =>
    item.impressions > 0 ? `${((item.totalEngagement / item.impressions) * 100).toFixed(1)}%` : '—'

  const platformIcon = (platform: string | null, size: number) =>
    platform && getPlatformLogo(platform) ? (
      <Image
        src={getPlatformLogo(platform)!}
        alt={getPlatformDisplayName(platform)}
        width={size}
        height={size}
        className={`rounded ${platform === 'x' || platform === 'tiktok' || platform === 'threads' ? 'brightness-0' : ''}`}
        title={getPlatformDisplayName(platform)}
      />
    ) : null

  return (
    <div className="bg-[#FDFCF9] border border-[#E5E2DC]">
      <div className="px-5 pt-4 pb-2">
        <p className="font-sans text-[10px] font-semibold text-[#777777] tracking-wider uppercase">{t('title')}</p>
      </div>
      {topPosts.length === 0 ? (
        <div className="flex items-center justify-center h-[120px] text-[#777777]">
          <p className="font-sans text-xs">{t('noPosts')}</p>
        </div>
      ) : isMobile ? (
        /* Mobile card layout */
        <div className="space-y-2 px-4 pb-4">
          {topPosts.map((item, index) => (
            <button
              key={item.post.id}
              type="button"
              onClick={() => onPostClick?.(item.post)}
              className="w-full flex items-start gap-3 py-2.5 border-b border-[#E5E2DC] last:border-0 text-left hover:bg-[#FAF7F1] transition-colors"
            >
              <span className="font-sans text-sm font-bold text-palette-orange flex-shrink-0 mt-0.5" style={{ opacity: 1 - index * 0.08 }}>{index + 1}</span>
              <div className="flex-1 min-w-0">
                <p className="text-[#1A1A1A] text-xs line-clamp-2">{item.post.content.text}</p>
                <div className="flex items-center gap-3 mt-1.5 flex-wrap">
                  <div className="flex items-center gap-1.5">
                    {platformIcon(item.platform, 12)}
                    <span className="font-sans text-[10px] text-[#777777]">
                      {item.post.scheduledFor.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-[10px] font-sans tabular-nums">
                    <span className="text-pink-500 flex items-center gap-0.5"><Heart className="w-2.5 h-2.5" />{formatMetricNumber(item.likes)}</span>
                    <span className="text-blue-500 flex items-center gap-0.5"><MessageCircle className="w-2.5 h-2.5" />{formatMetricNumber(item.comments)}</span>
                    <span className="text-green-600 flex items-center gap-0.5"><Repeat2 className="w-2.5 h-2.5" />{formatMetricNumber(item.shares)}</span>
                    <span className="text-[#777777] flex items-center gap-0.5"><Eye className="w-2.5 h-2.5" />{formatMetricNumber(item.impressions)}</span>
                    <span className="text-[#1A1A1A] font-medium">{formatMetricNumber(item.totalEngagement)}</span>
                  </div>
                </div>
              </div>
            </button>
          ))}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm table-fixed">
            <colgroup>
              <col className="w-10" />
              <col />
              <col className="w-[88px]" />
              <col className="w-14" />
              <col className="w-14" />
              <col className="w-14" />
              <col className="w-16" />
              <col className="w-16" />
              <col className="w-16" />
              <col className="w-10" />
            </colgroup>
            <thead>
              <tr className="border-b border-[#E5E2DC]">
                <th className="text-left py-2 px-5 font-sans text-[10px] font-semibold text-[#777777] tracking-wider uppercase">#</th>
                <th className="text-left py-2 pr-4 font-sans text-[10px] font-semibold text-[#777777] tracking-wider uppercase">{t('post')}</th>
                <th className="text-left py-2 px-3 font-sans text-[10px] font-semibold text-[#777777] tracking-wider uppercase">{t('platform')}</th>
                <th className="text-right py-2 px-2 text-[#777777]">
                  <Heart className="h-3 w-3 inline text-pink-500" />
                </th>
                <th className="text-right py-2 px-2 text-[#777777]">
                  <MessageCircle className="h-3 w-3 inline text-blue-500" />
                </th>
                <th className="text-right py-2 px-2 text-[#777777]">
                  <Repeat2 className="h-3 w-3 inline text-green-600" />
                </th>
                <th className="text-right py-2 px-2 text-[#777777]">
                  <Eye className="h-3 w-3 inline text-[#777777]" />
                </th>
                <th className="text-right py-2 px-2 font-sans text-[10px] font-semibold text-[#777777] tracking-wider uppercase">{t('engRate')}</th>
                <th className="text-right py-2 px-3 font-sans text-[10px] font-semibold text-[#777777] tracking-wider uppercase">{t('total')}</th>
                <th className="py-2 px-2" />
              </tr>
            </thead>
            <tbody>
              {topPosts.map((item, index) => {
                const liveUrl = liveUrlFor(item)
                return (
                  <tr
                    key={item.post.id}
                    className="border-b border-[#E5E2DC] last:border-0 hover:bg-[#FAF7F1] transition-colors cursor-pointer"
                    onClick={() => onPostClick?.(item.post)}
                  >
                    <td className="py-2.5 px-5">
                      <span className="font-sans text-xs font-bold text-palette-orange" style={{ opacity: 1 - index * 0.08 }}>{index + 1}</span>
                    </td>
                    <td className="py-2.5 pr-4 min-w-0 overflow-hidden">
                      <p className="text-[#1A1A1A] truncate font-inter text-[11px]">
                        {item.post.content.text}
                      </p>
                      <p className="font-sans text-[10px] text-[#777777] mt-0.5">
                        {item.post.scheduledFor.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                      </p>
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="flex items-center gap-1.5">
                        {platformIcon(item.platform, 14)}
                      </div>
                    </td>
                    <td className="text-right py-2.5 px-2 font-sans text-[11px] tabular-nums text-[#777777]">{formatMetricNumber(item.likes)}</td>
                    <td className="text-right py-2.5 px-2 font-sans text-[11px] tabular-nums text-[#777777]">{formatMetricNumber(item.comments)}</td>
                    <td className="text-right py-2.5 px-2 font-sans text-[11px] tabular-nums text-[#777777]">{formatMetricNumber(item.shares)}</td>
                    <td className="text-right py-2.5 px-2 font-sans text-[11px] tabular-nums text-[#777777]">{formatMetricNumber(item.impressions)}</td>
                    <td className="text-right py-2.5 px-2 font-sans text-[11px] tabular-nums font-semibold text-[#16A34A]">{engRateFor(item)}</td>
                    <td className="text-right py-2.5 px-3 font-sans text-[11px] tabular-nums font-semibold text-[#1A1A1A]">{formatMetricNumber(item.totalEngagement)}</td>
                    <td className="py-2.5 px-2 text-right">
                      {liveUrl && (
                        <a
                          href={liveUrl}
                          target="_blank"
                          rel="noreferrer"
                          title={t('viewLive')}
                          onClick={(e) => e.stopPropagation()}
                          className="inline-flex items-center justify-center w-6 h-6 text-[#999999] hover:text-[#FF6D1F] transition-colors"
                        >
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
