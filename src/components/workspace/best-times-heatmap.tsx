'use client'

import * as React from 'react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { ScheduledPost } from '@/types/database'
import { useTranslations } from 'next-intl'

interface BestTimesHeatmapProps {
  posts: ScheduledPost[]
  dateRange: number
}

interface CellData {
  totalEngagement: number
  postCount: number
  avg: number
}

export function BestTimesHeatmap({ posts, dateRange }: BestTimesHeatmapProps) {
  const t = useTranslations('analytics.bestTimes')

  const days = [
    t('days.sun'), t('days.mon'), t('days.tue'),
    t('days.wed'), t('days.thu'), t('days.fri'), t('days.sat'),
  ]

  const heatmapData = React.useMemo(() => {
    const today = new Date()
    today.setHours(23, 59, 59, 999)
    const startDate = new Date(today)
    startDate.setDate(startDate.getDate() - dateRange)
    startDate.setHours(0, 0, 0, 0)

    // 7 days × 24 hours
    const grid: CellData[][] = Array.from({ length: 7 }, () =>
      Array.from({ length: 24 }, () => ({ totalEngagement: 0, postCount: 0, avg: 0 }))
    )

    posts.forEach(post => {
      if (post.status !== 'published' || !post.platformMetrics) return
      const postDate = new Date(post.scheduledFor)
      if (postDate < startDate || postDate > today) return

      const dayOfWeek = postDate.getDay()
      const hour = postDate.getHours()

      let engagement = 0
      for (const data of Object.values(post.platformMetrics)) {
        if (!data?.metrics) continue
        engagement += (data.metrics.likes ?? 0) + (data.metrics.comments ?? 0) + (data.metrics.shares ?? 0)
      }

      grid[dayOfWeek][hour].totalEngagement += engagement
      grid[dayOfWeek][hour].postCount += 1
    })

    let maxAvg = 0
    for (let d = 0; d < 7; d++) {
      for (let h = 0; h < 24; h++) {
        const cell = grid[d][h]
        cell.avg = cell.postCount > 0 ? cell.totalEngagement / cell.postCount : 0
        if (cell.avg > maxAvg) maxAvg = cell.avg
      }
    }

    return { grid, maxAvg }
  }, [posts, dateRange])

  const getColor = (avg: number) => {
    if (heatmapData.maxAvg === 0 || avg === 0) return 'bg-gray-100 dark:bg-palette-dark'
    const intensity = avg / heatmapData.maxAvg
    if (intensity < 0.2) return 'bg-green-100 dark:bg-green-900/20'
    if (intensity < 0.4) return 'bg-green-200 dark:bg-green-900/40'
    if (intensity < 0.6) return 'bg-green-300 dark:bg-green-800/50'
    if (intensity < 0.8) return 'bg-green-400 dark:bg-green-700/60'
    return 'bg-green-500 dark:bg-green-600/70'
  }

  const hasData = posts.some(p => p.status === 'published' && p.platformMetrics)

  return (
    <Card className="border-gray-200 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter">
      <CardHeader>
        <CardTitle className="text-lg font-semibold text-gray-900 dark:text-white">{t('title')}</CardTitle>
        <CardDescription>{t('description')}</CardDescription>
      </CardHeader>
      <CardContent>
        {!hasData ? (
          <div className="flex items-center justify-center h-[200px] text-gray-500 dark:text-gray-400">
            <p>{t('noData')}</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <div className="min-w-[600px]">
              {/* Hour labels */}
              <div className="flex mb-1">
                <div className="w-10 flex-shrink-0" />
                {Array.from({ length: 24 }, (_, h) => (
                  <div key={h} className="flex-1 text-center text-[10px] text-gray-400 dark:text-gray-500">
                    {h % 3 === 0 ? `${h}` : ''}
                  </div>
                ))}
              </div>
              {/* Grid rows */}
              <TooltipProvider delayDuration={100}>
                {days.map((dayLabel, dayIdx) => (
                  <div key={dayIdx} className="flex items-center mb-0.5">
                    <div className="w-10 flex-shrink-0 text-xs text-gray-500 dark:text-gray-400 pr-2 text-right">
                      {dayLabel}
                    </div>
                    {Array.from({ length: 24 }, (_, h) => {
                      const cell = heatmapData.grid[dayIdx][h]
                      return (
                        <Tooltip key={h}>
                          <TooltipTrigger asChild>
                            <div
                              className={`flex-1 aspect-square rounded-sm mx-px ${getColor(cell.avg)} transition-colors cursor-default`}
                            />
                          </TooltipTrigger>
                          <TooltipContent className="text-xs">
                            <p className="font-medium">{dayLabel} {h}:00</p>
                            <p>{t('avgEngagement')}: {cell.avg > 0 ? cell.avg.toFixed(1) : '0'}</p>
                            <p>{t('posts')}: {cell.postCount}</p>
                          </TooltipContent>
                        </Tooltip>
                      )
                    })}
                  </div>
                ))}
              </TooltipProvider>
              {/* Legend */}
              <div className="flex items-center justify-end gap-1 mt-3 text-[10px] text-gray-400 dark:text-gray-500">
                <span>{t('less')}</span>
                <div className="w-3 h-3 rounded-sm bg-gray-100 dark:bg-palette-dark" />
                <div className="w-3 h-3 rounded-sm bg-green-100 dark:bg-green-900/20" />
                <div className="w-3 h-3 rounded-sm bg-green-200 dark:bg-green-900/40" />
                <div className="w-3 h-3 rounded-sm bg-green-300 dark:bg-green-800/50" />
                <div className="w-3 h-3 rounded-sm bg-green-400 dark:bg-green-700/60" />
                <div className="w-3 h-3 rounded-sm bg-green-500 dark:bg-green-600/70" />
                <span>{t('more')}</span>
              </div>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
