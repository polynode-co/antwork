'use client'

import * as React from 'react'
import Image from 'next/image'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { ScheduledPost, SocialAccount } from '@/types/database'
import { useTranslations } from 'next-intl'
import { Heart, MessageCircle, Repeat2, Eye, Trophy } from 'lucide-react'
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

  const getRankStyle = (index: number) => {
    if (index === 0) return 'text-yellow-500'
    if (index === 1) return 'text-gray-400'
    if (index === 2) return 'text-amber-600'
    return 'text-gray-300 dark:text-gray-600'
  }

  return (
    <Card className="border-gray-200 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter">
      <CardHeader>
        <CardTitle className="text-lg font-semibold text-gray-900 dark:text-white">{t('title')}</CardTitle>
        <CardDescription>{t('description')}</CardDescription>
      </CardHeader>
      <CardContent>
        {topPosts.length === 0 ? (
          <div className="flex items-center justify-center h-[120px] text-gray-500 dark:text-gray-400">
            <p>{t('noPosts')}</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-200 dark:border-palette-cream/10">
                  <th className="text-left py-2 pr-2 text-gray-500 dark:text-gray-400 font-medium w-8">#</th>
                  <th className="text-left py-2 pr-4 text-gray-500 dark:text-gray-400 font-medium">{t('post')}</th>
                  <th className="text-left py-2 px-3 text-gray-500 dark:text-gray-400 font-medium">{t('platforms')}</th>
                  <th className="text-right py-2 px-3 text-gray-500 dark:text-gray-400 font-medium">
                    <Heart className="h-3.5 w-3.5 inline text-pink-500" />
                  </th>
                  <th className="text-right py-2 px-3 text-gray-500 dark:text-gray-400 font-medium">
                    <MessageCircle className="h-3.5 w-3.5 inline text-blue-500" />
                  </th>
                  <th className="text-right py-2 px-3 text-gray-500 dark:text-gray-400 font-medium">
                    <Repeat2 className="h-3.5 w-3.5 inline text-green-500" />
                  </th>
                  <th className="text-right py-2 px-3 text-gray-500 dark:text-gray-400 font-medium">
                    <Eye className="h-3.5 w-3.5 inline text-gray-500 dark:text-gray-400" />
                  </th>
                  <th className="text-right py-2 pl-3 text-gray-500 dark:text-gray-400 font-medium">{t('total')}</th>
                </tr>
              </thead>
              <tbody>
                {topPosts.map((item, index) => (
                  <tr key={item.post.id} className="border-b border-gray-100 dark:border-palette-cream/5 last:border-0">
                    <td className="py-3 pr-2">
                      <Trophy className={`h-4 w-4 ${getRankStyle(index)}`} />
                    </td>
                    <td className="py-3 pr-4 max-w-[300px]">
                      <p className="text-gray-900 dark:text-white truncate text-sm">
                        {item.post.content.text.slice(0, 80)}{item.post.content.text.length > 80 ? '…' : ''}
                      </p>
                      <p className="text-[11px] text-gray-400 dark:text-gray-500 mt-0.5">
                        {item.post.scheduledFor.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                        {item.post.goal && <span className="ml-2 text-purple-500 dark:text-purple-400">{item.post.goal}</span>}
                      </p>
                    </td>
                    <td className="py-3 px-3">
                      <div className="flex items-center gap-1">
                        {Array.from(new Set(item.platforms)).map(platform => (
                          getPlatformLogo(platform) && (
                            <Image
                              key={platform}
                              src={getPlatformLogo(platform)!}
                              alt={getPlatformDisplayName(platform)}
                              width={16}
                              height={16}
                              className="rounded"
                              title={getPlatformDisplayName(platform)}
                            />
                          )
                        ))}
                      </div>
                    </td>
                    <td className="text-right py-3 px-3 tabular-nums text-gray-700 dark:text-gray-300">{formatMetricNumber(item.likes)}</td>
                    <td className="text-right py-3 px-3 tabular-nums text-gray-700 dark:text-gray-300">{formatMetricNumber(item.comments)}</td>
                    <td className="text-right py-3 px-3 tabular-nums text-gray-700 dark:text-gray-300">{formatMetricNumber(item.shares)}</td>
                    <td className="text-right py-3 px-3 tabular-nums text-gray-700 dark:text-gray-300">{formatMetricNumber(item.impressions)}</td>
                    <td className="text-right py-3 pl-3 tabular-nums font-semibold text-gray-900 dark:text-white">{formatMetricNumber(item.totalEngagement)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
