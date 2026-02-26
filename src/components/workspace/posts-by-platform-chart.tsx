'use client'

import * as React from 'react'
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from 'recharts'
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from '@/components/ui/chart'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { ScheduledPost, SocialAccount } from '@/types/database'
import { useTranslations, useLocale } from 'next-intl'
import { useTheme } from '@/contexts/theme-context'
import { CheckCircle2, Clock, AlertCircle, FileText } from 'lucide-react'
import { cn } from '@/lib/utils'

interface PostsByPlatformChartProps {
  posts: ScheduledPost[]
  socialAccounts?: SocialAccount[]
  dateRange?: number // Number of days to show (default: 30)
}

interface ChartDataPoint {
  date: string
  [platform: string]: string | number // Dynamic platform keys
}

export function PostsByPlatformChart({ posts, socialAccounts = [], dateRange = 30 }: PostsByPlatformChartProps) {
  const t = useTranslations('analytics.postsByPlatform')
  const locale = useLocale()
  const { theme } = useTheme()
  const isLightMode = theme === 'light'
  // Extract unique platforms from posts
  const availablePlatforms = React.useMemo(() => {
    const platformSet = new Set<string>()
    const supportedPlatforms = ['x', 'linkedin', 'facebook', 'threads', 'youtube', 'instagram', 'tiktok', 'pinterest']
    
    posts.forEach((post) => {
      if (!post.platforms || post.platforms.length === 0) return
      
      post.platforms.forEach((platformOrId) => {
        // Check if it's already a platform name
        if (supportedPlatforms.includes(platformOrId)) {
          platformSet.add(platformOrId)
        } else {
          // Otherwise, treat it as an account ID and look it up
          const account = socialAccounts.find(acc => acc.id === platformOrId)
          if (account?.platform) {
            platformSet.add(account.platform)
          }
        }
      })
    })
    
    return Array.from(platformSet).sort()
  }, [posts, socialAccounts])

  // Create chart config for platforms
  const chartConfig = React.useMemo(() => {
    const config: ChartConfig = {
      views: {
        label: "Posts",
      },
    }
    
    // Use muted colors for platforms
    const mutedColors = [
      'hsl(220, 70%, 50%)',   // Muted blue
      'hsl(160, 60%, 45%)',   // Muted teal
      'hsl(45, 50%, 75%)',    // Cream color (replaced yellowish orange)
      'hsl(280, 65%, 60%)',   // Muted purple
      'hsl(340, 75%, 55%)',   // Muted pink
      'hsl(200, 70%, 55%)',   // Muted cyan
      'hsl(150, 50%, 45%)',   // Muted green (replaced yellow)
      'hsl(15, 75%, 50%)',    // Muted red-orange
      'hsl(270, 60%, 55%)',   // Muted violet
    ]
    
    availablePlatforms.forEach((platform, index) => {
      config[platform] = {
        label: t(`platforms.${platform}`) || platform,
        color: mutedColors[index % mutedColors.length],
      }
    })
    
    return config
  }, [availablePlatforms, t])

  // State for visible platforms (all visible by default)
  const [visiblePlatforms, setVisiblePlatforms] = React.useState<Set<string>>(
    new Set(availablePlatforms)
  )

  // Update visible platforms when available platforms change
  React.useEffect(() => {
    if (availablePlatforms.length > 0) {
      setVisiblePlatforms(new Set(availablePlatforms))
    }
  }, [availablePlatforms])

  // Toggle platform visibility
  const togglePlatform = React.useCallback((platform: string) => {
    setVisiblePlatforms(prev => {
      const next = new Set(prev)
      if (next.has(platform)) {
        next.delete(platform)
      } else {
        next.add(platform)
      }
      return next
    })
  }, [])

  // State for visible statuses (all visible by default)
  const [visibleStatuses, setVisibleStatuses] = React.useState<Set<string>>(
    new Set(['published', 'scheduled', 'failed'])
  )

  // Toggle status visibility
  const toggleStatus = React.useCallback((status: string) => {
    setVisibleStatuses(prev => {
      const next = new Set(prev)
      if (next.has(status)) {
        next.delete(status)
      } else {
        next.add(status)
      }
      return next
    })
  }, [])

  // Process chart data - group by platform (all platforms in one chart)
  const chartData = React.useMemo(() => {
    // Get date range (based on dateRange prop)
    const today = new Date()
    today.setHours(23, 59, 59, 999) // End of today
    const startDate = new Date(today)
    startDate.setDate(startDate.getDate() - dateRange)
    startDate.setHours(0, 0, 0, 0) // Start of that day

    // Initialize data points for each day with all platforms
    const dataMap = new Map<string, ChartDataPoint>()
    const currentDate = new Date(startDate)
    
    while (currentDate <= today) {
      const dateKey = currentDate.toISOString().split('T')[0]
      const dataPoint: ChartDataPoint = { date: dateKey }
      // Initialize counts for each platform
      availablePlatforms.forEach(platform => {
        dataPoint[platform] = 0
      })
      dataMap.set(dateKey, dataPoint)
      currentDate.setDate(currentDate.getDate() + 1)
    }

    // Process posts - count by scheduled date and platform (only count published, scheduled, or failed)
    posts.forEach((post) => {
      const postDate = new Date(post.scheduledFor)
      postDate.setHours(0, 0, 0, 0)
      
      if (postDate >= startDate && postDate <= today) {
        const dateKey = postDate.toISOString().split('T')[0]
        const dataPoint = dataMap.get(dateKey)
        
        if (dataPoint && post.platforms) {
          const supportedPlatforms = ['x', 'linkedin', 'facebook', 'threads', 'youtube', 'instagram', 'tiktok', 'pinterest']
          
          // Determine post status
          const postStatus = post.status

          // Only count posts whose status is visible
          if (!visibleStatuses.has(postStatus)) {
            return
          }
          
          post.platforms.forEach((platformOrId) => {
            let platform: string | null = null
            
            // Check if it's already a platform name
            if (supportedPlatforms.includes(platformOrId)) {
              platform = platformOrId
            } else {
              // Otherwise, treat it as an account ID and look it up
              const account = socialAccounts.find(acc => acc.id === platformOrId)
              if (account?.platform) {
                platform = account.platform
              }
            }
            
            // Count posts for this platform (only if visible)
            if (platform && availablePlatforms.includes(platform) && visiblePlatforms.has(platform)) {
              // Check platform-specific status - only count if it's published, scheduled, or failed
              const platformStatus = post.platformStatus?.[platform as keyof typeof post.platformStatus]
              let shouldCount = true
              
              if (platformStatus) {
                if (typeof platformStatus === 'object' && platformStatus !== null && 'status' in platformStatus) {
                  const status = platformStatus.status
                  shouldCount = status === 'success' || status === 'failed'
                } else if (platformStatus === 'success' || platformStatus === 'failed') {
                  shouldCount = true
                }
              }
              
              if (shouldCount) {
                dataPoint[platform] = ((dataPoint[platform] as number) || 0) + 1
              }
            }
          })
        }
      }
    })

    // Convert to array
    return Array.from(dataMap.values()).map((point) => ({
      ...point,
      date: new Date(point.date).toISOString().split('T')[0],
    }))
  }, [posts, availablePlatforms, socialAccounts, visiblePlatforms, visibleStatuses, dateRange])

  // Calculate totals for each platform (matching chart data: based on dateRange, visible platforms only)
  const totals = React.useMemo(() => {
    const totalsMap: Record<string, number> = {}
    
    availablePlatforms.forEach(platform => {
      totalsMap[platform] = 0
    })

    // Get date range (based on dateRange prop) - same as chart data
    const today = new Date()
    today.setHours(23, 59, 59, 999) // End of today
    const startDate = new Date(today)
    startDate.setDate(startDate.getDate() - dateRange)
    startDate.setHours(0, 0, 0, 0) // Start of that day

    posts.forEach((post) => {
      const postDate = new Date(post.scheduledFor)
      postDate.setHours(0, 0, 0, 0)
      
      // Only count posts within the date range (same as chart)
      if (postDate < startDate || postDate > today) {
        return
      }

      const supportedPlatforms = ['x', 'linkedin', 'facebook', 'threads', 'youtube', 'instagram', 'tiktok', 'pinterest']
      
      const postStatus = post.status

      // Only count posts whose status is visible
      if (!visibleStatuses.has(postStatus)) {
        return
      }
      
      post.platforms?.forEach((platformOrId) => {
        let platform: string | null = null
        
        if (supportedPlatforms.includes(platformOrId)) {
          platform = platformOrId
        } else {
          const account = socialAccounts.find(acc => acc.id === platformOrId)
          if (account?.platform) {
            platform = account.platform
          }
        }
        
        // Only count visible platforms (same as chart)
        if (platform && availablePlatforms.includes(platform) && visiblePlatforms.has(platform)) {
          const platformStatus = post.platformStatus?.[platform as keyof typeof post.platformStatus]
          let shouldCount = true
          
          if (platformStatus) {
            if (typeof platformStatus === 'object' && platformStatus !== null && 'status' in platformStatus) {
              const status = platformStatus.status
              shouldCount = status === 'success' || status === 'failed'
            } else if (platformStatus === 'success' || platformStatus === 'failed') {
              shouldCount = true
            }
          }
          
          if (shouldCount) {
            totalsMap[platform] = (totalsMap[platform] || 0) + 1
          }
        }
      })
    })
    
    return totalsMap
  }, [posts, availablePlatforms, socialAccounts, visiblePlatforms, visibleStatuses, dateRange])

  // Platform icon map (shared between platform buttons and tooltip)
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

  if (posts.length === 0 || availablePlatforms.length === 0) {
    return (
      <Card className="border-gray-200 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter">
        <CardHeader>
          <CardTitle className="text-lg font-semibold text-gray-900 dark:text-white">{t('title')}</CardTitle>
          <CardDescription>{t('description', { dateRange })}</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex items-center justify-center h-[300px] text-gray-500 dark:text-gray-400">
            <p>{t('noPostsAvailable')}</p>
          </div>
        </CardContent>
      </Card>
    )
  }

  return (
    <Card className="border-gray-200 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter py-0">
      <CardHeader className="flex flex-col items-stretch border-b border-gray-300 dark:border-palette-cream/10 !p-0 sm:flex-row">
        <div className="flex flex-1 flex-col justify-center gap-1 px-6 pt-4 pb-3 sm:!py-0">
          <CardTitle className="text-lg font-semibold text-gray-900 dark:text-white">{t('title')}</CardTitle>
          <CardDescription>{t('description', { dateRange })}</CardDescription>
          <div className="flex items-center gap-2 pt-2">
            {([
              { key: 'published', icon: CheckCircle2, color: 'text-green-500', activeBg: 'bg-green-100 dark:bg-green-900/40 border-green-300 dark:border-green-700/60 shadow-sm shadow-green-200/50 dark:shadow-green-900/30', hoverBg: 'hover:bg-green-200/70 dark:hover:bg-green-900/60' },
              { key: 'scheduled', icon: Clock, color: 'text-blue-500', activeBg: 'bg-blue-100 dark:bg-blue-900/40 border-blue-300 dark:border-blue-700/60 shadow-sm shadow-blue-200/50 dark:shadow-blue-900/30', hoverBg: 'hover:bg-blue-200/70 dark:hover:bg-blue-900/60' },
              { key: 'failed', icon: AlertCircle, color: 'text-red-500', activeBg: 'bg-red-100 dark:bg-red-900/40 border-red-300 dark:border-red-700/60 shadow-sm shadow-red-200/50 dark:shadow-red-900/30', hoverBg: 'hover:bg-red-200/70 dark:hover:bg-red-900/60' },
              { key: 'draft', icon: FileText, color: 'text-gray-500', activeBg: 'bg-gray-100 dark:bg-gray-800/40 border-gray-300 dark:border-gray-600/60 shadow-sm shadow-gray-200/50 dark:shadow-gray-800/30', hoverBg: 'hover:bg-gray-200/70 dark:hover:bg-gray-800/60' },
            ] as const).map(({ key, icon: Icon, color, activeBg, hoverBg }) => {
              const isActive = visibleStatuses.has(key)
              return (
                <button
                  key={key}
                  onClick={() => toggleStatus(key)}
                  className={cn(
                    'flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold transition-all border cursor-pointer select-none',
                    isActive
                      ? `${activeBg} text-gray-800 dark:text-palette-cream ${hoverBg}`
                      : 'bg-gray-50 dark:bg-palette-dark border-gray-200 dark:border-palette-cream/15 text-gray-400 dark:text-palette-cream/35 line-through hover:bg-gray-100 dark:hover:bg-palette-dark/80 hover:no-underline'
                  )}
                >
                  <Icon className={cn('h-3.5 w-3.5 flex-shrink-0', isActive ? color : 'text-gray-300 dark:text-palette-cream/25')} />
                  {t(`statuses.${key}`)}
                </button>
              )
            })}
          </div>
        </div>
        <div className="flex">
          {availablePlatforms.map((platform) => {
            const isVisible = visiblePlatforms.has(platform)
            const platformTotal = totals[platform] || 0
            const iconInfo = platformIconMap[platform]

            return (
              <button
                key={platform}
                data-active={isVisible}
                className={cn(
                  'relative z-30 flex flex-1 flex-col items-center justify-center gap-1 border-t px-5 py-3 text-center sm:border-t-0 sm:border-l sm:px-8 sm:py-4 transition-colors',
                  isVisible
                    ? 'bg-gray-50/50 dark:bg-palette-dark-lighter/50 border-gray-300 dark:border-palette-cream/10'
                    : 'bg-white dark:bg-palette-dark-lighter border-gray-200 dark:border-palette-cream/10 opacity-50',
                  'hover:bg-gray-100 dark:hover:bg-palette-dark/80 hover:scale-105 active:scale-95'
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
                <span className={cn('text-lg leading-none font-bold sm:text-2xl', isVisible ? 'text-gray-900 dark:text-palette-cream' : 'text-gray-500 dark:text-palette-cream/70')}>
                  {platformTotal.toLocaleString()}
                </span>
                <span className={cn('text-[10px] leading-tight', isVisible ? 'text-gray-500 dark:text-palette-cream/70' : 'text-gray-400 dark:text-palette-cream/50')}>
                  {t(`platforms.${platform}`) || platform}
                </span>
              </button>
            )
          })}
        </div>
      </CardHeader>
      <CardContent className="pl-0 pr-2 pt-0 pb-0 sm:pl-0 sm:pr-6 sm:pt-6 sm:pb-6">
        <style dangerouslySetInnerHTML={{
          __html: `
            .recharts-rectangle.recharts-tooltip-cursor {
              fill: ${isLightMode ? 'rgba(107, 114, 128, 0.15)' : 'rgba(255, 255, 255, 0.1)'} !important;
              stroke: ${isLightMode ? 'rgba(107, 114, 128, 0.3)' : 'rgba(255, 255, 255, 0.2)'} !important;
              stroke-width: 0.5px !important;
            }
            .recharts-cartesian-axis-line {
              stroke: ${isLightMode ? 'rgb(107, 114, 128)' : 'hsl(45, 5%, 45%)'} !important;
              stroke-width: 1.5px !important;
              opacity: 1 !important;
            }
            .recharts-cartesian-axis-tick-line {
              stroke: ${isLightMode ? 'rgb(107, 114, 128)' : 'hsl(45, 5%, 45%)'} !important;
              stroke-width: 1px !important;
              opacity: 1 !important;
            }
            .recharts-xAxis .recharts-cartesian-axis-line {
              stroke: ${isLightMode ? 'rgb(107, 114, 128)' : 'hsl(45, 5%, 45%)'} !important;
              stroke-width: 2px !important;
              opacity: 1 !important;
              visibility: visible !important;
              display: block !important;
            }
            .recharts-cartesian-axis-tick-value {
              fill: ${isLightMode ? 'rgb(107, 114, 128)' : 'hsl(45, 8%, 80%)'} !important;
            }
          `
        }} />
        <ChartContainer
          config={chartConfig}
          className="aspect-auto h-[250px] w-full"
        >
          <BarChart
            accessibilityLayer
            data={chartData}
            margin={{
              left: 0,
              right: 12,
              bottom: 0,
            }}
          >
            <CartesianGrid vertical={false} horizontal={true} stroke={isLightMode ? 'rgb(107, 114, 128)' : 'hsl(45, 5%, 45%)'} strokeDasharray="3 3" />
            <YAxis
              tickLine={false}
              axisLine={{ stroke: isLightMode ? 'rgb(107, 114, 128)' : 'hsl(45, 5%, 45%)', strokeWidth: 1 }}
              tick={{ fill: isLightMode ? 'rgb(107, 114, 128)' : 'hsl(45, 8%, 80%)', fontSize: 12 }}
            />
            <XAxis
              dataKey="date"
              tickMargin={8}
              minTickGap={32}
              stroke={isLightMode ? 'rgb(107, 114, 128)' : 'hsl(45, 5%, 45%)'}
              strokeWidth={1}
              tick={{ fill: isLightMode ? 'rgb(107, 114, 128)' : 'hsl(45, 8%, 80%)', fontSize: 12 }}
              axisLine={{ stroke: isLightMode ? 'rgb(107, 114, 128)' : 'hsl(45, 5%, 45%)', strokeWidth: 1.5 }}
              tickLine={{ stroke: isLightMode ? 'rgb(107, 114, 128)' : 'hsl(45, 5%, 45%)', strokeWidth: 1 }}
              tickFormatter={(value) => {
                const date = new Date(value)
                return date.toLocaleDateString(locale === 'es' ? 'es-ES' : 'en-US', {
                  month: 'short',
                  day: 'numeric',
                })
              }}
            />
            <ChartTooltip
              cursor={{ fill: isLightMode ? 'rgba(107, 114, 128, 0.15)' : 'rgba(255, 255, 255, 0.1)', stroke: isLightMode ? 'rgba(107, 114, 128, 0.3)' : 'rgba(255, 255, 255, 0.2)', strokeWidth: 0.5 }}
              content={
                <ChartTooltipContent
                  className="w-[180px] bg-white dark:bg-palette-dark-lighter border-gray-200 dark:border-palette-cream/10 text-gray-900 dark:text-palette-cream"
                  hideIndicator
                  labelFormatter={(value) => {
                    return new Date(value).toLocaleDateString(locale === 'es' ? 'es-ES' : 'en-US', {
                      month: 'short',
                      day: 'numeric',
                      year: 'numeric',
                    })
                  }}
                  formatter={(value, name, item) => {
                    const platformKey = item.dataKey as string
                    const platformLabel = (chartConfig[platformKey]?.label || platformKey) as string
                    const iconInfo = platformIconMap[platformKey]
                    return (
                      <div className="flex w-full items-center justify-between">
                        <div className="flex items-center gap-2">
                          {iconInfo && (
                            <div
                              className="w-4 h-4 rounded flex items-center justify-center text-white text-[8px] font-bold flex-shrink-0"
                              style={{ background: iconInfo.bgColor }}
                            >
                              {iconInfo.isImage ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img src={iconInfo.icon} alt={platformLabel} width={11} height={11} className="object-contain" />
                              ) : (
                                <span>{iconInfo.icon}</span>
                              )}
                            </div>
                          )}
                          <span className="text-gray-600 dark:text-palette-cream/70">{platformLabel}</span>
                        </div>
                        <span className="font-mono font-semibold tabular-nums text-gray-900 dark:text-palette-cream">{value}</span>
                      </div>
                    )
                  }}
                />
              }
            />
            {/* Stacked bars by platform */}
            {availablePlatforms.map((platform) => {
              if (!visiblePlatforms.has(platform)) return null
              
              return (
                <Bar
                  key={platform}
                  dataKey={platform}
                  stackId="posts"
                  fill={`var(--color-${platform})`}
                />
              )
            })}
          </BarChart>
        </ChartContainer>
      </CardContent>
    </Card>
  )
}
