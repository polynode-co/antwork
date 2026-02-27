'use client'

import * as React from 'react'
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip } from 'recharts'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { ScheduledPost, SocialAccount } from '@/types/database'
import { useTranslations } from 'next-intl'
import { getPlatformDisplayName } from '@/components/posts/shared/table-utils'

interface PlatformDistributionCardProps {
  posts: ScheduledPost[]
  socialAccounts: SocialAccount[]
  dateRange: { start: Date; end: Date }
}

const PLATFORM_COLORS: Record<string, string> = {
  x: '#000000',
  linkedin: '#0A66C2',
  facebook: '#1877F2',
  threads: '#000000',
  youtube: '#FF0000',
  instagram: '#E4405F',
  tiktok: '#010101',
  pinterest: '#BD081C',
}

const FALLBACK_COLORS = [
  'hsl(220, 70%, 50%)',
  'hsl(160, 60%, 45%)',
  'hsl(280, 65%, 60%)',
  'hsl(340, 75%, 55%)',
  'hsl(45, 50%, 75%)',
]

const supportedPlatforms = ['x', 'linkedin', 'facebook', 'threads', 'youtube', 'instagram', 'tiktok', 'pinterest']

export function PlatformDistributionCard({ posts, socialAccounts, dateRange }: PlatformDistributionCardProps) {
  const t = useTranslations('analytics.platformDistribution')

  const platformData = React.useMemo(() => {
    const counts: Record<string, number> = {}

    posts.forEach(post => {
      const postDate = new Date(post.scheduledFor)
      if (postDate < dateRange.start || postDate > dateRange.end) return
      if (!post.platforms || post.platforms.length === 0) return

      const seen = new Set<string>()
      post.platforms.forEach(platformOrId => {
        let platform: string | null = null
        if (supportedPlatforms.includes(platformOrId)) {
          platform = platformOrId
        } else {
          const account = socialAccounts.find(acc => acc.id === platformOrId)
          if (account?.platform) platform = account.platform
        }
        if (platform && !seen.has(platform)) {
          seen.add(platform)
          counts[platform] = (counts[platform] || 0) + 1
        }
      })
    })

    const entries = Object.entries(counts)
      .sort(([, a], [, b]) => b - a)
      .map(([platform, count]) => ({
        name: getPlatformDisplayName(platform),
        platform,
        value: count,
        color: PLATFORM_COLORS[platform] || FALLBACK_COLORS[Object.keys(counts).indexOf(platform) % FALLBACK_COLORS.length],
      }))

    const total = entries.reduce((sum, e) => sum + e.value, 0)
    return { entries, total }
  }, [posts, socialAccounts, dateRange])

  const platformIconMap: Record<string, { icon: string; isImage: boolean; bgColor: string }> = {
    linkedin: { icon: 'in', isImage: false, bgColor: '#0A66C2' },
    x: { icon: '𝕏', isImage: false, bgColor: '#000000' },
    facebook: { icon: 'f', isImage: false, bgColor: '#1877F2' },
    threads: { icon: '/threads-logo.webp', isImage: true, bgColor: '#000000' },
    youtube: { icon: '/youtube-logo.svg', isImage: true, bgColor: '#FFFFFF' },
    instagram: { icon: '/instagram-logo.png', isImage: true, bgColor: 'linear-gradient(135deg, #833AB4, #FD1D1D, #F77737)' },
    tiktok: { icon: '/tiktok-logo.svg', isImage: true, bgColor: '#FFFFFF' },
    pinterest: { icon: '/pinterest-logo.svg', isImage: true, bgColor: '#FFFFFF' },
  }

  return (
    <Card className="border-gray-200 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter">
      <CardHeader>
        <CardTitle className="text-lg font-semibold text-gray-900 dark:text-white">{t('title')}</CardTitle>
        <CardDescription>{t('description')}</CardDescription>
      </CardHeader>
      <CardContent>
        {platformData.entries.length === 0 ? (
          <div className="flex items-center justify-center h-[200px] text-gray-500 dark:text-gray-400">
            <p>{t('noPosts')}</p>
          </div>
        ) : (
          <div className="flex items-center gap-4">
            {/* Donut chart */}
            <div className="w-[140px] h-[140px] flex-shrink-0">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={platformData.entries}
                    cx="50%"
                    cy="50%"
                    innerRadius={40}
                    outerRadius={65}
                    paddingAngle={2}
                    dataKey="value"
                    strokeWidth={0}
                  >
                    {platformData.entries.map((entry, index) => (
                      <Cell key={index} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null
                      const data = payload[0].payload
                      const pct = platformData.total > 0 ? ((data.value / platformData.total) * 100).toFixed(0) : '0'
                      return (
                        <div className="bg-white dark:bg-palette-dark-lighter border border-gray-200 dark:border-palette-cream/10 rounded-lg px-3 py-2 shadow-md text-sm">
                          <p className="font-medium text-gray-900 dark:text-white">{data.name}</p>
                          <p className="text-gray-500 dark:text-gray-400">{data.value} {t('posts')} ({pct}%)</p>
                        </div>
                      )
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>
            {/* Legend */}
            <div className="flex-1 space-y-2">
              {platformData.entries.map((entry) => {
                const pct = platformData.total > 0 ? ((entry.value / platformData.total) * 100).toFixed(0) : '0'
                const iconInfo = platformIconMap[entry.platform]
                return (
                  <div key={entry.platform} className="flex items-center justify-between text-sm">
                    <div className="flex items-center gap-2">
                      {iconInfo && (
                        <div
                          className="w-4 h-4 rounded flex items-center justify-center text-white text-[8px] font-bold flex-shrink-0"
                          style={{ background: iconInfo.bgColor }}
                        >
                          {iconInfo.isImage ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={iconInfo.icon} alt={entry.name} width={11} height={11} className="object-contain" />
                          ) : (
                            <span>{iconInfo.icon}</span>
                          )}
                        </div>
                      )}
                      <span className="text-gray-700 dark:text-gray-300">{entry.name}</span>
                    </div>
                    <span className="text-gray-500 dark:text-gray-400 tabular-nums">{entry.value} ({pct}%)</span>
                  </div>
                )
              })}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
