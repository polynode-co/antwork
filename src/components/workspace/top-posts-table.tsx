'use client'

import * as React from 'react'
import Image from 'next/image'
import { ScheduledPost, SocialAccount } from '@/types/database'
import { useTranslations } from 'next-intl'
import { Heart, MessageCircle } from 'lucide-react'
import { formatMetricNumber, getPlatformLogo, getPlatformDisplayName } from '@/components/posts/shared/table-utils'

interface TopPostsTableProps {
  posts: ScheduledPost[]
  socialAccounts: SocialAccount[]
  dateRange: { start: Date; end: Date }
}

interface RankedPost {
  post: ScheduledPost
  totalEngagement: number
  likes: number
  comments: number
  shares: number
  impressions: number
  platforms: string[]
}

const supportedPlatforms = ['x', 'linkedin', 'facebook', 'threads', 'youtube', 'instagram', 'tiktok', 'pinterest']

export function TopPostsTable({ posts, socialAccounts, dateRange }: TopPostsTableProps) {
  const t = useTranslations('analytics.topPosts')

  const topPosts = React.useMemo(() => {
    const ranked: RankedPost[] = []

    posts.forEach(post => {
      const postDate = new Date(post.scheduledFor)
      if (postDate < dateRange.start || postDate > dateRange.end) return
      if (post.status !== 'published' || !post.platformMetrics) return

      let likes = 0, comments = 0, shares = 0, impressions = 0
      const platforms: string[] = []

      for (const [platform, data] of Object.entries(post.platformMetrics)) {
        if (!data?.metrics) continue
        likes += data.metrics.likes ?? 0
        comments += data.metrics.comments ?? 0
        shares += data.metrics.shares ?? 0
        impressions += data.metrics.impressions ?? 0
        if (supportedPlatforms.includes(platform)) platforms.push(platform)
      }

      const totalEngagement = likes + comments + shares
      if (totalEngagement > 0 || impressions > 0) {
        ranked.push({ post, totalEngagement, likes, comments, shares, impressions, platforms })
      }
    })

    // Also resolve platforms from post.platforms for posts where platformMetrics keys might differ
    ranked.forEach(r => {
      if (r.platforms.length === 0 && r.post.platforms) {
        r.post.platforms.forEach(platformOrId => {
          if (supportedPlatforms.includes(platformOrId)) {
            r.platforms.push(platformOrId)
          } else {
            const account = socialAccounts.find(acc => acc.id === platformOrId)
            if (account?.platform) r.platforms.push(account.platform)
          }
        })
      }
    })

    return ranked.sort((a, b) => b.totalEngagement - a.totalEngagement).slice(0, 5)
  }, [posts, socialAccounts, dateRange])

  return (
    <div className="bg-[#0F0F0F] border border-[#1a1a1a]">
      <div className="px-5 pt-4 pb-2">
        <p className="font-jetbrains text-[9px] font-semibold text-[#555555] tracking-wider uppercase">{t('title')}</p>
      </div>
      {topPosts.length === 0 ? (
        <div className="flex items-center justify-center h-[120px] text-[#4B5563]">
          <p className="font-jetbrains text-xs">{t('noPosts')}</p>
        </div>
      ) : (
        <div>
          <table className="w-full text-sm table-fixed">
            <colgroup>
              <col className="w-10" />
              <col />
              <col className="w-[72px]" />
              <col className="w-12" />
              <col className="w-12" />
              <col className="w-16" />
            </colgroup>
            <thead>
              <tr className="border-b border-[#1a1a1a]">
                <th className="text-left py-2 px-5 font-jetbrains text-[9px] font-semibold text-[#333333] tracking-wider uppercase">#</th>
                <th className="text-left py-2 pr-4 font-jetbrains text-[9px] font-semibold text-[#333333] tracking-wider uppercase">{t('post')}</th>
                <th className="text-left py-2 px-3 font-jetbrains text-[9px] font-semibold text-[#333333] tracking-wider uppercase">{t('platforms')}</th>
                <th className="text-right py-2 px-2 text-[#333333]">
                  <Heart className="h-3 w-3 inline text-pink-500" />
                </th>
                <th className="text-right py-2 px-2 text-[#333333]">
                  <MessageCircle className="h-3 w-3 inline text-blue-500" />
                </th>
                <th className="text-right py-2 px-5 font-jetbrains text-[9px] font-semibold text-[#333333] tracking-wider uppercase">{t('total')}</th>
              </tr>
            </thead>
            <tbody>
              {topPosts.map((item, index) => (
                <tr key={item.post.id} className="border-b border-[#1a1a1a] last:border-0">
                  <td className="py-2.5 px-5">
                    <span className="font-jetbrains text-xs font-bold text-palette-orange" style={{ opacity: 1 - index * 0.2 }}>{index + 1}</span>
                  </td>
                  <td className="py-2.5 pr-4 min-w-0 overflow-hidden">
                    <p className="text-[#CCCCCC] truncate font-inter text-[11px]">
                      {item.post.content.text}
                    </p>
                    <p className="font-jetbrains text-[9px] text-[#333333] mt-0.5">
                      {item.post.scheduledFor.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                    </p>
                  </td>
                  <td className="py-2.5 px-3">
                    <div className="flex items-center gap-1">
                      {Array.from(new Set(item.platforms)).map(platform => (
                        getPlatformLogo(platform) && (
                          <Image
                            key={platform}
                            src={getPlatformLogo(platform)!}
                            alt={getPlatformDisplayName(platform)}
                            width={14}
                            height={14}
                            className={`rounded ${platform === 'x' || platform === 'tiktok' || platform === 'threads' ? 'invert brightness-0' : ''}`}
                            title={getPlatformDisplayName(platform)}
                          />
                        )
                      ))}
                    </div>
                  </td>
                  <td className="text-right py-2.5 px-2 font-jetbrains text-[11px] tabular-nums text-[#4B5563]">{formatMetricNumber(item.likes)}</td>
                  <td className="text-right py-2.5 px-2 font-jetbrains text-[11px] tabular-nums text-[#4B5563]">{formatMetricNumber(item.comments)}</td>
                  <td className="text-right py-2.5 px-5 font-jetbrains text-[11px] tabular-nums font-medium text-white">{formatMetricNumber(item.totalEngagement)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
