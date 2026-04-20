'use client'

import * as React from 'react'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { ScheduledPost } from '@/types/database'
import { useTranslations } from 'next-intl'
import { useIsMobile } from '@/hooks/use-mobile'

interface BestTimesHeatmapProps {
  posts: ScheduledPost[]
  dateRange: number
}

interface CellData {
  totalEngagement: number
  postCount: number
  avg: number
}

const HOUR_LABELS = [
  '12a','1a','2a','3a','4a','5a','6a','7a','8a','9a','10a','11a',
  '12p','1p','2p','3p','4p','5p','6p','7p','8p','9p','10p','11p',
]

// Mon-Sun order (JS getDay: 0=Sun, so we reorder)
const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0]
const DAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const

export function BestTimesHeatmap({ posts, dateRange }: BestTimesHeatmapProps) {
  const t = useTranslations('analytics.bestTimes')
  const isMobile = useIsMobile()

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

    // Find top 3 peak hours for highlighting
    const peaks: { day: number; hour: number; avg: number }[] = []
    for (let d = 0; d < 7; d++) {
      for (let h = 0; h < 24; h++) {
        if (grid[d][h].avg > 0) peaks.push({ day: d, hour: h, avg: grid[d][h].avg })
      }
    }
    peaks.sort((a, b) => b.avg - a.avg)
    const peakHours = new Set(peaks.slice(0, 3).map(p => p.hour))

    return { grid, maxAvg, peakHours }
  }, [posts, dateRange])

  const getColor = (avg: number): string => {
    if (heatmapData.maxAvg === 0 || avg === 0) return '#1a1a1a'
    const intensity = avg / heatmapData.maxAvg
    // Orange gradient matching brand color #FF6D1F
    const alpha = Math.round(intensity * 200 + 20)
    return `rgba(255, 109, 31, ${Math.min(alpha, 255) / 255})`
  }

  const hasData = posts.some(p => p.status === 'published' && p.platformMetrics)

  // Top posting times for mobile view
  const topTimes = React.useMemo(() => {
    const times: { day: string; hour: string; avg: number; postCount: number }[] = []
    for (let rowIdx = 0; rowIdx < DAY_ORDER.length; rowIdx++) {
      const jsDayIdx = DAY_ORDER[rowIdx]
      const dayKey = DAY_KEYS[rowIdx]
      for (let h = 0; h < 24; h++) {
        const cell = heatmapData.grid[jsDayIdx][h]
        if (cell.avg > 0) {
          times.push({ day: dayKey, hour: HOUR_LABELS[h], avg: cell.avg, postCount: cell.postCount })
        }
      }
    }
    return times.sort((a, b) => b.avg - a.avg).slice(0, 5)
  }, [heatmapData])

  return (
    <div className="bg-[#0F0F0F] border border-[#1a1a1a] p-5 space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <p className="font-jetbrains text-[13px] font-semibold text-white">{t('title')}</p>
        <p className="font-jetbrains text-[10px] text-[#555555]">{t('description')}</p>
      </div>

      {!hasData ? (
        <div className="flex items-center justify-center h-[200px] text-[#4B5563]">
          <p className="font-jetbrains text-xs">{t('noData')}</p>
        </div>
      ) : isMobile ? (
        /* Mobile: Top 5 posting times list */
        <div className="space-y-2">
          {topTimes.length === 0 ? (
            <p className="font-jetbrains text-xs text-[#4B5563] text-center py-4">{t('noData')}</p>
          ) : (
            topTimes.map((item, idx) => (
              <div key={`${item.day}-${item.hour}`} className="flex items-center justify-between py-2 px-3 bg-[#0A0A0A] rounded-lg">
                <div className="flex items-center gap-3">
                  <span className="w-5 h-5 flex items-center justify-center rounded-full bg-palette-orange/10 font-jetbrains text-[10px] font-bold text-palette-orange">
                    {idx + 1}
                  </span>
                  <div>
                    <span className="font-jetbrains text-xs font-medium text-white capitalize">{item.day}</span>
                    <span className="font-jetbrains text-xs text-[#777777] ml-1.5">{item.hour}</span>
                  </div>
                </div>
                <div className="text-right">
                  <span className="font-jetbrains text-xs font-medium text-palette-orange">{item.avg.toFixed(1)}</span>
                  <span className="font-jetbrains text-[10px] text-[#555555] ml-1">avg</span>
                </div>
              </div>
            ))
          )}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <div className="min-w-[600px] space-y-0.5">
            {/* Hour labels */}
            <div className="flex items-center gap-0.5">
              <div className="w-10 flex-shrink-0" />
              {HOUR_LABELS.map((label, h) => (
                <div
                  key={h}
                  className={`flex-1 text-center font-jetbrains text-[7px] ${
                    heatmapData.peakHours.has(h)
                      ? 'text-palette-orange font-semibold'
                      : 'text-[#333333]'
                  }`}
                >
                  {label}
                </div>
              ))}
            </div>

            {/* Grid rows — Mon to Sun */}
            <TooltipProvider delayDuration={100}>
              {DAY_ORDER.map((jsDayIdx, rowIdx) => {
                const dayKey = DAY_KEYS[rowIdx]
                return (
                  <div key={dayKey} className="flex items-center gap-0.5">
                    <div className="w-10 flex-shrink-0 font-jetbrains text-[8px] font-medium text-[#555555] pr-2 text-right">
                      {dayKey}
                    </div>
                    {Array.from({ length: 24 }, (_, h) => {
                      const cell = heatmapData.grid[jsDayIdx][h]
                      return (
                        <Tooltip key={h}>
                          <TooltipTrigger asChild>
                            <div
                              className="flex-1 aspect-[2/1] transition-colors cursor-default"
                              style={{ backgroundColor: getColor(cell.avg) }}
                            />
                          </TooltipTrigger>
                          <TooltipContent className="bg-[#141414] border-[#222222] text-xs">
                            <p className="font-jetbrains text-[10px] font-medium text-white">{dayKey} {HOUR_LABELS[h]}</p>
                            <p className="font-jetbrains text-[9px] text-[#999999]">{t('avgEngagement')}: {cell.avg > 0 ? cell.avg.toFixed(1) : '0'}</p>
                            <p className="font-jetbrains text-[9px] text-[#555555]">{t('posts')}: {cell.postCount}</p>
                          </TooltipContent>
                        </Tooltip>
                      )
                    })}
                  </div>
                )
              })}
            </TooltipProvider>

            {/* Legend */}
            <div className="flex items-center justify-end gap-2 pt-2">
              <span className="font-jetbrains text-[7px] text-[#333333]">{t('less')}</span>
              <div className="w-3 h-3" style={{ backgroundColor: '#1a1a1a' }} />
              <div className="w-3 h-3" style={{ backgroundColor: 'rgba(255, 109, 31, 0.15)' }} />
              <div className="w-3 h-3" style={{ backgroundColor: 'rgba(255, 109, 31, 0.35)' }} />
              <div className="w-3 h-3" style={{ backgroundColor: 'rgba(255, 109, 31, 0.55)' }} />
              <div className="w-3 h-3" style={{ backgroundColor: 'rgba(255, 109, 31, 0.8)' }} />
              <div className="w-3 h-3" style={{ backgroundColor: '#FF6D1F' }} />
              <span className="font-jetbrains text-[7px] text-[#333333]">{t('more')}</span>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
