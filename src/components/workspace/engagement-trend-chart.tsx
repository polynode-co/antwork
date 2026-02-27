'use client'

import * as React from 'react'
import { Line, LineChart, CartesianGrid, XAxis, YAxis, Tooltip } from 'recharts'
import { ChartContainer, type ChartConfig } from '@/components/ui/chart'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { ScheduledPost, SocialAccount } from '@/types/database'
import { useTranslations, useLocale } from 'next-intl'
import { useTheme } from '@/contexts/theme-context'
import { cn } from '@/lib/utils'
import { Eye } from 'lucide-react'
import { formatMetricNumber } from '@/components/posts/shared/table-utils'

interface EngagementTrendChartProps {
  posts: ScheduledPost[]
  socialAccounts?: SocialAccount[]
  dateRange: number
}

const supportedPlatforms = ['x', 'linkedin', 'facebook', 'threads', 'youtube', 'instagram', 'tiktok', 'pinterest']

const mutedColors = [
  'hsl(220, 70%, 50%)',
  'hsl(160, 60%, 45%)',
  'hsl(45, 50%, 75%)',
  'hsl(280, 65%, 60%)',
  'hsl(340, 75%, 55%)',
  'hsl(200, 70%, 55%)',
  'hsl(150, 50%, 45%)',
  'hsl(15, 75%, 50%)',
]

export function EngagementTrendChart({ posts, dateRange }: EngagementTrendChartProps) {
  const t = useTranslations('analytics.engagementTrend')
  const locale = useLocale()
  const { theme } = useTheme()
  const isLightMode = theme === 'light'

  const availablePlatforms = React.useMemo(() => {
    const platformSet = new Set<string>()
    posts.forEach(post => {
      if (post.status !== 'published' || !post.platformMetrics) return
      Object.keys(post.platformMetrics).forEach(p => {
        if (supportedPlatforms.includes(p)) platformSet.add(p)
      })
    })
    return Array.from(platformSet).sort()
  }, [posts])

  const chartConfig = React.useMemo(() => {
    const config: ChartConfig = { views: { label: 'Engagement' } }
    availablePlatforms.forEach((platform, index) => {
      config[platform] = {
        label: platform.charAt(0).toUpperCase() + platform.slice(1),
        color: mutedColors[index % mutedColors.length],
      }
      config[`${platform}_imp`] = {
        label: `${platform.charAt(0).toUpperCase() + platform.slice(1)} (imp.)`,
        color: mutedColors[index % mutedColors.length],
      }
    })
    return config
  }, [availablePlatforms])

  const [visiblePlatforms, setVisiblePlatforms] = React.useState<Set<string>>(new Set(availablePlatforms))
  const [showImpressions, setShowImpressions] = React.useState(true)

  React.useEffect(() => {
    if (availablePlatforms.length > 0) setVisiblePlatforms(new Set(availablePlatforms))
  }, [availablePlatforms])

  const togglePlatform = React.useCallback((platform: string) => {
    setVisiblePlatforms(prev => {
      const next = new Set(prev)
      if (next.has(platform)) next.delete(platform)
      else next.add(platform)
      return next
    })
  }, [])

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

  const { chartData, hasImpressions } = React.useMemo(() => {
    const today = new Date()
    today.setHours(23, 59, 59, 999)
    const startDate = new Date(today)
    startDate.setDate(startDate.getDate() - dateRange)
    startDate.setHours(0, 0, 0, 0)

    const dataMap = new Map<string, Record<string, string | number>>()
    const currentDate = new Date(startDate)
    while (currentDate <= today) {
      const dateKey = currentDate.toISOString().split('T')[0]
      const point: Record<string, string | number> = { date: dateKey }
      availablePlatforms.forEach(p => {
        point[p] = 0
        point[`${p}_imp`] = 0
      })
      dataMap.set(dateKey, point)
      currentDate.setDate(currentDate.getDate() + 1)
    }

    let anyImpressions = false

    posts.forEach(post => {
      if (post.status !== 'published' || !post.platformMetrics) return
      const postDate = new Date(post.scheduledFor)
      if (postDate < startDate || postDate > today) return
      const dateKey = postDate.toISOString().split('T')[0]
      const point = dataMap.get(dateKey)
      if (!point) return

      for (const [platform, data] of Object.entries(post.platformMetrics)) {
        if (!data?.metrics || !availablePlatforms.includes(platform)) continue
        const engagement = (data.metrics.likes ?? 0) + (data.metrics.comments ?? 0) + (data.metrics.shares ?? 0)
        const impressions = data.metrics.impressions ?? 0
        point[platform] = ((point[platform] as number) || 0) + engagement
        point[`${platform}_imp`] = ((point[`${platform}_imp`] as number) || 0) + impressions
        if (impressions > 0) anyImpressions = true
      }
    })

    return { chartData: Array.from(dataMap.values()), hasImpressions: anyImpressions }
  }, [posts, availablePlatforms, dateRange])

  if (availablePlatforms.length === 0) {
    return (
      <Card className="border-gray-200 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter">
        <CardHeader>
          <CardTitle className="text-lg font-semibold text-gray-900 dark:text-white">{t('title')}</CardTitle>
          <CardDescription>{t('description')}</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex items-center justify-center h-[250px] text-gray-500 dark:text-gray-400">
            <p>{t('noData')}</p>
          </div>
        </CardContent>
      </Card>
    )
  }

  // Custom tooltip
  const CustomTooltip = ({ active, payload, label }: { active?: boolean; payload?: Array<{ dataKey: string; value: number; stroke: string }>; label?: string }) => {
    if (!active || !payload || !label) return null

    const dateStr = new Date(label).toLocaleDateString(locale === 'es' ? 'es-ES' : 'en-US', { month: 'short', day: 'numeric', year: 'numeric' })

    // Group engagement and impressions by platform
    const engagementItems = payload.filter(p => !p.dataKey.endsWith('_imp'))
    const impressionItems = payload.filter(p => p.dataKey.endsWith('_imp'))

    return (
      <div className="bg-white dark:bg-palette-dark-lighter border border-gray-200 dark:border-palette-cream/10 rounded-lg px-3 py-2 shadow-md text-sm min-w-[200px]">
        <p className="font-medium text-gray-900 dark:text-white mb-1.5">{dateStr}</p>
        {engagementItems.map(item => {
          const platform = item.dataKey
          const impItem = impressionItems.find(i => i.dataKey === `${platform}_imp`)
          const iconInfo = platformIconMap[platform]
          const label = platform.charAt(0).toUpperCase() + platform.slice(1)
          return (
            <div key={platform} className="flex items-center justify-between gap-4 py-0.5">
              <div className="flex items-center gap-2">
                {iconInfo && (
                  <div
                    className="w-4 h-4 rounded flex items-center justify-center text-white text-[8px] font-bold flex-shrink-0"
                    style={{ background: iconInfo.bgColor }}
                  >
                    {iconInfo.isImage ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={iconInfo.icon} alt={label} width={11} height={11} className="object-contain" />
                    ) : (
                      <span>{iconInfo.icon}</span>
                    )}
                  </div>
                )}
                <span className="text-gray-600 dark:text-palette-cream/70">{label}</span>
              </div>
              <div className="flex items-center gap-3">
                <span className="font-mono font-semibold tabular-nums text-gray-900 dark:text-palette-cream">{formatMetricNumber(item.value)}</span>
                {showImpressions && impItem && impItem.value > 0 && (
                  <span className="font-mono tabular-nums text-gray-400 dark:text-palette-cream/40 text-xs">
                    <Eye className="h-3 w-3 inline mr-0.5" />{formatMetricNumber(impItem.value)}
                  </span>
                )}
              </div>
            </div>
          )
        })}
      </div>
    )
  }

  return (
    <Card className="border-gray-200 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter py-0">
      <CardHeader className="flex flex-col items-stretch border-b border-gray-300 dark:border-palette-cream/10 !p-0 sm:flex-row">
        <div className="flex flex-1 flex-col justify-center gap-1 px-6 pt-4 pb-3 sm:!py-4">
          <CardTitle className="text-lg font-semibold text-gray-900 dark:text-white">{t('title')}</CardTitle>
          <CardDescription>{t('description')}</CardDescription>
        </div>
        <div className="flex">
          {/* Impressions toggle */}
          {hasImpressions && (
            <button
              className={cn(
                'relative flex flex-col items-center justify-center gap-1 border-t px-5 py-3 text-center sm:border-t-0 sm:border-l sm:px-6 sm:py-3 transition-colors',
                showImpressions
                  ? 'bg-gray-50/50 dark:bg-palette-dark-lighter/50 border-gray-300 dark:border-palette-cream/10'
                  : 'bg-white dark:bg-palette-dark-lighter border-gray-200 dark:border-palette-cream/10 opacity-50',
                'hover:bg-gray-100 dark:hover:bg-palette-dark/80'
              )}
              onClick={() => setShowImpressions(prev => !prev)}
            >
              <Eye className={cn('h-4 w-4', showImpressions ? 'text-gray-500 dark:text-palette-cream/70' : 'text-gray-300 dark:text-palette-cream/30')} />
              <span className={cn('text-[10px] leading-tight', showImpressions ? 'text-gray-500 dark:text-palette-cream/70' : 'text-gray-400 dark:text-palette-cream/50')}>
                {t('impressions')}
              </span>
            </button>
          )}
          {/* Platform toggles */}
          {availablePlatforms.map((platform) => {
            const isVisible = visiblePlatforms.has(platform)
            const iconInfo = platformIconMap[platform]
            return (
              <button
                key={platform}
                className={cn(
                  'relative flex flex-1 flex-col items-center justify-center gap-1 border-t px-5 py-3 text-center sm:border-t-0 sm:border-l sm:px-6 sm:py-3 transition-colors',
                  isVisible
                    ? 'bg-gray-50/50 dark:bg-palette-dark-lighter/50 border-gray-300 dark:border-palette-cream/10'
                    : 'bg-white dark:bg-palette-dark-lighter border-gray-200 dark:border-palette-cream/10 opacity-50',
                  'hover:bg-gray-100 dark:hover:bg-palette-dark/80'
                )}
                onClick={() => togglePlatform(platform)}
              >
                {iconInfo && (
                  <div
                    className="w-5 h-5 rounded flex items-center justify-center text-white text-[9px] font-bold flex-shrink-0"
                    style={{ background: iconInfo.bgColor }}
                  >
                    {iconInfo.isImage ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={iconInfo.icon} alt={platform} width={13} height={13} className="object-contain" />
                    ) : (
                      <span>{iconInfo.icon}</span>
                    )}
                  </div>
                )}
                <span className={cn('text-[10px] leading-tight', isVisible ? 'text-gray-500 dark:text-palette-cream/70' : 'text-gray-400 dark:text-palette-cream/50')}>
                  {platform.charAt(0).toUpperCase() + platform.slice(1)}
                </span>
              </button>
            )
          })}
        </div>
      </CardHeader>
      <CardContent className="pl-0 pr-2 pt-0 pb-0 sm:pl-0 sm:pr-6 sm:pt-6 sm:pb-6">
        <ChartContainer config={chartConfig} className="aspect-auto h-[250px] w-full">
          <LineChart
            data={chartData}
            margin={{ left: 0, right: showImpressions && hasImpressions ? 40 : 12, bottom: 0 }}
          >
            <CartesianGrid vertical={false} stroke={isLightMode ? 'rgb(107, 114, 128)' : 'hsl(45, 5%, 45%)'} strokeDasharray="3 3" />
            {/* Left Y axis - Engagement */}
            <YAxis
              yAxisId="left"
              tickLine={false}
              axisLine={{ stroke: isLightMode ? 'rgb(107, 114, 128)' : 'hsl(45, 5%, 45%)', strokeWidth: 1 }}
              tick={{ fill: isLightMode ? 'rgb(107, 114, 128)' : 'hsl(45, 8%, 80%)', fontSize: 12 }}
            />
            {/* Right Y axis - Impressions (only when visible) */}
            {showImpressions && hasImpressions && (
              <YAxis
                yAxisId="right"
                orientation="right"
                tickLine={false}
                axisLine={{ stroke: isLightMode ? 'rgba(107, 114, 128, 0.4)' : 'hsla(45, 5%, 45%, 0.4)', strokeWidth: 1 }}
                tick={{ fill: isLightMode ? 'rgba(107, 114, 128, 0.6)' : 'hsla(45, 8%, 80%, 0.6)', fontSize: 11 }}
                tickFormatter={(value: number) => formatMetricNumber(value)}
              />
            )}
            <XAxis
              dataKey="date"
              tickMargin={8}
              minTickGap={32}
              tick={{ fill: isLightMode ? 'rgb(107, 114, 128)' : 'hsl(45, 8%, 80%)', fontSize: 12 }}
              axisLine={{ stroke: isLightMode ? 'rgb(107, 114, 128)' : 'hsl(45, 5%, 45%)', strokeWidth: 1.5 }}
              tickLine={{ stroke: isLightMode ? 'rgb(107, 114, 128)' : 'hsl(45, 5%, 45%)', strokeWidth: 1 }}
              tickFormatter={(value) => {
                const date = new Date(value)
                return date.toLocaleDateString(locale === 'es' ? 'es-ES' : 'en-US', { month: 'short', day: 'numeric' })
              }}
            />
            {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
            <Tooltip content={<CustomTooltip /> as any} />
            {/* Engagement lines (solid) */}
            {availablePlatforms.map((platform, index) => {
              if (!visiblePlatforms.has(platform)) return null
              return (
                <Line
                  key={platform}
                  yAxisId="left"
                  type="monotone"
                  dataKey={platform}
                  stroke={mutedColors[index % mutedColors.length]}
                  strokeWidth={2}
                  dot={false}
                  activeDot={{ r: 4 }}
                />
              )
            })}
            {/* Impressions lines (dashed, lighter) */}
            {showImpressions && hasImpressions && availablePlatforms.map((platform, index) => {
              if (!visiblePlatforms.has(platform)) return null
              return (
                <Line
                  key={`${platform}_imp`}
                  yAxisId="right"
                  type="monotone"
                  dataKey={`${platform}_imp`}
                  stroke={mutedColors[index % mutedColors.length]}
                  strokeWidth={1.5}
                  strokeDasharray="4 3"
                  strokeOpacity={0.4}
                  dot={false}
                  activeDot={{ r: 3 }}
                />
              )
            })}
          </LineChart>
        </ChartContainer>
      </CardContent>
    </Card>
  )
}
