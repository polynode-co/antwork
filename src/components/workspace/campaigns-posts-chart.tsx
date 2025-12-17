'use client'

import * as React from 'react'
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from 'recharts'
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from '@/components/ui/chart'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { ScheduledPost, SocialAccount } from '@/types/database'

interface CampaignsPostsChartProps {
  posts: ScheduledPost[]
  socialAccounts?: SocialAccount[]
  dateRange?: number // Number of days to show (default: 30)
}

interface ChartDataPoint {
  date: string
  [platform: string]: string | number // Dynamic platform keys
}

// Platform display names
const platformLabels: Record<string, string> = {
  x: 'X (Twitter)',
  linkedin: 'LinkedIn',
  facebook: 'Facebook',
  threads: 'Threads',
  youtube: 'YouTube',
  instagram: 'Instagram',
  reddit: 'Reddit',
  tiktok: 'TikTok',
  pinterest: 'Pinterest',
}

export function CampaignsPostsChart({ posts, socialAccounts = [], dateRange = 30 }: CampaignsPostsChartProps) {
  // Extract unique platforms from posts
  const availablePlatforms = React.useMemo(() => {
    const platformSet = new Set<string>()
    const supportedPlatforms = ['x', 'linkedin', 'facebook', 'threads', 'youtube', 'instagram', 'reddit', 'tiktok', 'pinterest']
    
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
      'hsl(30, 80%, 55%)',    // Muted orange
      'hsl(280, 65%, 60%)',   // Muted purple
      'hsl(340, 75%, 55%)',   // Muted pink
      'hsl(200, 70%, 55%)',   // Muted cyan
      'hsl(45, 70%, 50%)',    // Muted yellow
      'hsl(15, 75%, 50%)',    // Muted red-orange
      'hsl(270, 60%, 55%)',   // Muted violet
    ]
    
    availablePlatforms.forEach((platform, index) => {
      config[platform] = {
        label: platformLabels[platform] || platform,
        color: mutedColors[index % mutedColors.length],
      }
    })
    
    return config
  }, [availablePlatforms])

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
          const supportedPlatforms = ['x', 'linkedin', 'facebook', 'threads', 'youtube', 'instagram', 'reddit', 'tiktok', 'pinterest']
          
          // Determine post status
          let postStatus = post.status
          if (postStatus === 'draft') {
            postStatus = 'scheduled' // Treat drafts as scheduled for chart purposes
          }
          
          // Only count posts that are published, scheduled, or failed
          if (postStatus !== 'published' && postStatus !== 'scheduled' && postStatus !== 'failed') {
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
  }, [posts, availablePlatforms, socialAccounts, visiblePlatforms, dateRange])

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

      const supportedPlatforms = ['x', 'linkedin', 'facebook', 'threads', 'youtube', 'instagram', 'reddit', 'tiktok', 'pinterest']
      
      let postStatus = post.status
      if (postStatus === 'draft') {
        postStatus = 'scheduled'
      }
      
      // Only count published, scheduled, or failed posts
      if (postStatus !== 'published' && postStatus !== 'scheduled' && postStatus !== 'failed') {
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
  }, [posts, availablePlatforms, socialAccounts, visiblePlatforms, dateRange])

  if (posts.length === 0 || availablePlatforms.length === 0) {
    return (
      <Card className="bg-white border border-gray-200">
        <CardHeader>
          <CardTitle className="text-lg font-semibold text-gray-900">Posts by Platform</CardTitle>
          <CardDescription>Posts status (published, scheduled, failed) across social platforms over the last {dateRange} days</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex items-center justify-center h-[300px] text-gray-500">
            <p>No posts available</p>
          </div>
        </CardContent>
      </Card>
    )
  }

  return (
    <Card className="bg-white border border-gray-200 py-0">
      <CardHeader className="flex flex-col items-stretch border-b border-gray-300 !p-0 sm:flex-row">
        <div className="flex flex-1 flex-col justify-center gap-1 px-6 pt-4 pb-3 sm:!py-0">
          <CardTitle className="text-lg font-semibold text-gray-900">Posts by Platform</CardTitle>
          <CardDescription>Posts status (published, scheduled, failed) across social platforms over the last {dateRange} days</CardDescription>
        </div>
        <div className="flex flex-wrap">
          {availablePlatforms.map((platform) => {
            const isVisible = visiblePlatforms.has(platform)
            const platformTotal = totals[platform] || 0
            
            return (
              <button
                key={platform}
                data-active={isVisible}
                className={`relative z-30 flex flex-1 flex-col justify-center gap-1 border-t px-6 py-4 text-left even:border-l sm:border-t-0 sm:border-l sm:px-8 sm:py-6 transition-colors min-w-[120px] ${
                  isVisible
                    ? 'bg-muted/50 border-gray-300'
                    : 'bg-white border-gray-200 opacity-50'
                } hover:bg-muted/30`}
                onClick={() => togglePlatform(platform)}
              >
                <span className={`flex items-center gap-1.5 text-xs ${isVisible ? 'text-gray-700' : 'text-gray-400'}`}>
                  <div
                    className="h-2 w-2 rounded-full flex-shrink-0"
                    style={{ backgroundColor: chartConfig[platform]?.color || '#000000' }}
                  />
                  {platformLabels[platform] || platform}
                </span>
                <span className={`text-lg leading-none font-bold sm:text-3xl ${isVisible ? 'text-gray-900' : 'text-gray-400'}`}>
                  {platformTotal.toLocaleString()}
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
              fill: rgba(0, 0, 0, 0.03) !important;
              stroke: rgba(0, 0, 0, 0.03) !important;
              stroke-width: 0.5px !important;
            }
            .recharts-cartesian-axis-line {
              stroke: #d1d5db !important;
              stroke-width: 1.5px !important;
              opacity: 1 !important;
            }
            .recharts-cartesian-axis-tick-line {
              stroke: #d1d5db !important;
              stroke-width: 1px !important;
              opacity: 1 !important;
            }
            .recharts-xAxis .recharts-cartesian-axis-line {
              stroke: #d1d5db !important;
              stroke-width: 2px !important;
              opacity: 1 !important;
              visibility: visible !important;
              display: block !important;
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
            <CartesianGrid vertical={false} horizontal={true} stroke="#e5e7eb" strokeDasharray="3 3" />
            <YAxis
              tickLine={false}
              axisLine={{ stroke: '#d1d5db', strokeWidth: 1 }}
              tick={{ fill: '#6b7280', fontSize: 12 }}
            />
            <XAxis
              dataKey="date"
              tickMargin={8}
              minTickGap={32}
              stroke="#d1d5db"
              strokeWidth={1}
              tick={{ fill: '#6b7280', fontSize: 12 }}
              axisLine={{ stroke: '#d1d5db', strokeWidth: 1.5 }}
              tickLine={{ stroke: '#d1d5db', strokeWidth: 1 }}
              tickFormatter={(value) => {
                const date = new Date(value)
                return date.toLocaleDateString('en-US', {
                  month: 'short',
                  day: 'numeric',
                })
              }}
            />
            <ChartTooltip
              cursor={{ fill: 'rgba(0, 0, 0, 0.03)', stroke: 'rgba(0, 0, 0, 0.03)', strokeWidth: 0.5 }}
              content={
                <ChartTooltipContent
                  className="w-[150px] !bg-white !border-gray-300"
                  labelFormatter={(value) => {
                    return new Date(value).toLocaleDateString('en-US', {
                      month: 'short',
                      day: 'numeric',
                      year: 'numeric',
                    })
                  }}
                  formatter={(value, name, item) => {
                    // item.dataKey is the platform key (e.g., 'facebook', 'linkedin')
                    const platformKey = item.dataKey as string
                    const platformLabel = chartConfig[platformKey]?.label || platformKey
                    return [value, platformLabel]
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
