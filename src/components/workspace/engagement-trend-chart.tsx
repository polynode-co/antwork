'use client'

import * as React from 'react'
import { Line, LineChart, CartesianGrid, XAxis, YAxis, Tooltip } from 'recharts'
import { ChartContainer, type ChartConfig } from '@/components/ui/chart'
import { ScheduledPost, SocialAccount, PostMetrics } from '@/types/database'
import { useTranslations, useLocale } from 'next-intl'
import { useTheme } from '@/contexts/theme-context'
import { useAuth } from '@/components/auth/auth-context'
import { cn } from '@/lib/utils'
import { Eye } from 'lucide-react'
import { formatMetricNumber } from '@/components/posts/shared/table-utils'

interface TimeseriesDay {
  date: string
  platforms: Record<string, PostMetrics>
  totals: PostMetrics
}

interface TimeseriesResponse {
  workspaceId: string
  days: number
  startDate: string
  endDate: string
  platforms: string[]
  series: TimeseriesDay[]
  platformTotals?: Record<string, PostMetrics>
  rangeTotals?: PostMetrics
}

interface EngagementTrendChartProps {
  workspaceId: string
  posts: ScheduledPost[]
  socialAccounts?: SocialAccount[]
  dateRange: number
  /**
   * Optional: pre-fetched timeseries from the parent. If provided, the chart
   * skips its own fetch and just renders. If omitted, the chart fetches
   * itself (back-compat with any other caller).
   */
  timeseries?: TimeseriesResponse | null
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

// Daily engagement over a multi-month window is too spiky to read a trend from,
// so we plot a trailing rolling average instead of raw daily values. The window
// expands at the start of the series (the first day averages 1 day, the seventh
// onward average a full week) so early points aren't dragged toward zero.
const ROLLING_WINDOW = 7

function rollingAverage(values: number[], window: number): number[] {
  const out: number[] = []
  for (let i = 0; i < values.length; i++) {
    const start = Math.max(0, i - window + 1)
    let sum = 0
    for (let j = start; j <= i; j++) sum += values[j]
    out.push(sum / (i - start + 1))
  }
  return out
}

export function EngagementTrendChart({
  workspaceId,
  dateRange,
  timeseries: externalTimeseries,
}: EngagementTrendChartProps) {
  const t = useTranslations('analytics.engagementTrend')
  const locale = useLocale()
  const { theme } = useTheme()
  const { user } = useAuth()
  const isLightMode = theme === 'light'

  // If the parent passes `timeseries`, use it. Otherwise fall back to fetching
  // ourselves. The analytics page passes it; standalone callers can omit.
  const [internalTimeseries, setInternalTimeseries] = React.useState<TimeseriesResponse | null>(null)
  const [isLoading, setIsLoading] = React.useState(externalTimeseries === undefined)

  React.useEffect(() => {
    if (externalTimeseries !== undefined) {
      // Parent is supplying data — no internal fetch.
      setIsLoading(false)
      return
    }
    let cancelled = false
    if (!user || !workspaceId) {
      setIsLoading(false)
      return
    }
    setIsLoading(true)
    ;(async () => {
      try {
        const token = await user.getIdToken()
        const res = await fetch(
          `/api/workspace/${workspaceId}/analytics/timeseries?days=${dateRange}`,
          { headers: { Authorization: `Bearer ${token}` } }
        )
        if (!res.ok) {
          if (!cancelled) setInternalTimeseries(null)
          return
        }
        const data = (await res.json()) as TimeseriesResponse
        if (!cancelled) setInternalTimeseries(data)
      } catch (err) {
        // error-reporting: log-only — an aborted request is the user navigating
        // away
        console.error('[EngagementTrendChart] failed to load timeseries', err)
        if (!cancelled) setInternalTimeseries(null)
      } finally {
        if (!cancelled) setIsLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [user, workspaceId, dateRange, externalTimeseries])

  const timeseries = externalTimeseries ?? internalTimeseries

  const availablePlatforms = React.useMemo(() => {
    const list = (timeseries?.platforms ?? []).filter((p) => supportedPlatforms.includes(p))
    return list.sort()
  }, [timeseries])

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
  // Single-metric view: the chart shows EITHER engagement OR impressions on one
  // axis, never both on a dual axis. The header button switches between them.
  const [metric, setMetric] = React.useState<'engagement' | 'impressions'>('engagement')
  const metricKey = React.useCallback(
    (platform: string) => (metric === 'impressions' ? `${platform}_imp` : platform),
    [metric]
  )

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
    if (!timeseries) {
      return { chartData: [] as Array<Record<string, string | number>>, hasImpressions: false }
    }

    let anyImpressions = false

    // 1. Collect raw daily series per platform so we can smooth each one.
    const rawEng: Record<string, number[]> = {}
    const rawImp: Record<string, number[]> = {}
    availablePlatforms.forEach((p) => {
      rawEng[p] = []
      rawImp[p] = []
    })
    timeseries.series.forEach((day) => {
      availablePlatforms.forEach((platform) => {
        const m = day.platforms?.[platform]
        const engagement = (m?.likes ?? 0) + (m?.comments ?? 0) + (m?.shares ?? 0)
        const impressions = m?.impressions ?? 0
        rawEng[platform].push(engagement)
        rawImp[platform].push(impressions)
        if (impressions > 0) anyImpressions = true
      })
    })

    // 2. Apply the trailing rolling average per platform.
    const smEng: Record<string, number[]> = {}
    const smImp: Record<string, number[]> = {}
    availablePlatforms.forEach((p) => {
      smEng[p] = rollingAverage(rawEng[p], ROLLING_WINDOW)
      smImp[p] = rollingAverage(rawImp[p], ROLLING_WINDOW)
    })

    // 3. Re-assemble into chart points. Engagement keeps one decimal (values are
    //    small); impressions round to whole views.
    const data = timeseries.series.map((day, i) => {
      const point: Record<string, string | number> = { date: day.date }
      availablePlatforms.forEach((platform) => {
        point[platform] = Math.round(smEng[platform][i] * 10) / 10
        point[`${platform}_imp`] = Math.round(smImp[platform][i])
      })
      return point
    })

    return { chartData: data, hasImpressions: anyImpressions }
  }, [timeseries, availablePlatforms])

  // For each platform, find the last data point with a non-zero value for the
  // active metric so we can anchor a platform icon there. Falls back to the
  // final index if the series is all zeros.
  const lastPointIndex = React.useMemo(() => {
    const map: Record<string, number> = {}
    availablePlatforms.forEach((platform) => {
      const key = metricKey(platform)
      let idx = chartData.length - 1
      for (let i = chartData.length - 1; i >= 0; i--) {
        if (((chartData[i]?.[key] as number) ?? 0) > 0) {
          idx = i
          break
        }
      }
      map[platform] = idx
    })
    return map
  }, [chartData, availablePlatforms, metricKey])

  if (isLoading) {
    return (
      <div className="bg-[#FDFCF9] border border-[#E5E2DC]">
        <div className="px-6 pt-5 pb-3">
          <p className="font-sans text-[13px] font-semibold text-[#1A1A1A]">{t('title')}</p>
          <p className="font-sans text-[11px] text-[#777777] mt-1">{t('description')}</p>
        </div>
        <div className="flex items-center justify-center h-[250px] text-[#777777]">
          <p className="font-sans text-xs">{t('loading') || 'Loading...'}</p>
        </div>
      </div>
    )
  }

  if (availablePlatforms.length === 0) {
    return (
      <div className="bg-[#FDFCF9] border border-[#E5E2DC]">
        <div className="px-6 pt-5 pb-3">
          <p className="font-sans text-[13px] font-semibold text-[#1A1A1A]">{t('title')}</p>
          <p className="font-sans text-[11px] text-[#777777] mt-1">{t('description')}</p>
        </div>
        <div className="flex items-center justify-center h-[250px] text-[#777777]">
          <p className="font-sans text-xs">{t('noData')}</p>
        </div>
      </div>
    )
  }

  // Custom tooltip. Values shown are the 7-day rolling average for the active
  // metric (engagement or impressions) — the same number the line plots.
  const CustomTooltip = ({ active, payload, label }: { active?: boolean; payload?: Array<{ dataKey: string; value: number; stroke: string }>; label?: string }) => {
    if (!active || !payload || !label) return null

    const dateStr = new Date(label).toLocaleDateString(locale === 'es' ? 'es-ES' : 'en-US', { month: 'short', day: 'numeric', year: 'numeric' })

    return (
      <div className="bg-[#FAF7F1] border border-[#E5E2DC] px-3 py-2 shadow-md text-sm min-w-[200px]">
        <p className="font-sans text-xs font-medium text-[#1A1A1A]">{dateStr}</p>
        <p className="font-sans text-[10px] text-[#777777] mb-1.5">
          {(metric === 'impressions' ? t('impressions') : (chartConfig.views.label as string))} · {ROLLING_WINDOW}d avg
        </p>
        {payload.map(item => {
          const platform = item.dataKey.replace(/_imp$/, '')
          const iconInfo = platformIconMap[platform]
          const label = platform.charAt(0).toUpperCase() + platform.slice(1)
          return (
            <div key={item.dataKey} className="flex items-center justify-between gap-4 py-0.5">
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
              <span className="font-mono font-semibold tabular-nums text-gray-900 dark:text-palette-cream">
                {metric === 'impressions' && <Eye className="h-3 w-3 inline mr-1 text-gray-400" />}
                {formatMetricNumber(item.value)}
              </span>
            </div>
          )
        })}
      </div>
    )
  }

  return (
    <div className="bg-[#FDFCF9] border border-[#E5E2DC]">
      <div className="flex flex-col items-stretch border-b border-[#E5E2DC] sm:flex-row">
        <div className="flex flex-1 flex-col justify-center gap-1 px-6 pt-5 pb-3 sm:!py-4">
          <p className="font-sans text-[13px] font-semibold text-[#1A1A1A]">{t('title')}</p>
          <p className="font-sans text-[11px] text-[#777777]">
            {metric === 'impressions' ? t('descriptionImpressions') : t('descriptionEngagement')}
          </p>
        </div>
        <div className="flex">
          {/* Metric toggle: switches the whole chart between engagement and
              impressions (single axis each) — they are never overlaid. */}
          {hasImpressions && (
            <button
              className={cn(
                'relative flex flex-col items-center justify-center gap-1 border-t px-5 py-3 text-center sm:border-t-0 sm:border-l sm:px-6 sm:py-3 transition-colors',
                metric === 'impressions'
                  ? 'bg-[#FAF7F1] border-[#E5E2DC]'
                  : 'bg-[#FDFCF9] border-[#E5E2DC] opacity-50',
                'hover:bg-[#1A1A1A]/[0.04]'
              )}
              onClick={() => setMetric(prev => (prev === 'impressions' ? 'engagement' : 'impressions'))}
              title={metric === 'impressions' ? undefined : t('impressions')}
            >
              <Eye className={cn('h-4 w-4', metric === 'impressions' ? 'text-[#1A1A1A]' : 'text-gray-300 dark:text-palette-cream/30')} />
              <span className={cn('text-[10px] leading-tight', metric === 'impressions' ? 'text-[#1A1A1A]' : 'text-[#777777]')}>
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
                    ? 'bg-gray-50/50 dark:bg-[#FAF7F1] border-gray-300 dark:border-[#E5E2DC]'
                    : 'bg-white dark:bg-[#FAF7F1] border-gray-200 dark:border-[#E5E2DC] opacity-50',
                  'hover:bg-gray-100 dark:hover:bg-[#1A1A1A]/[0.04]'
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
                <span className={cn('text-[10px] leading-tight', isVisible ? 'text-[#1A1A1A]' : 'text-[#777777]')}>
                  {platform.charAt(0).toUpperCase() + platform.slice(1)}
                </span>
              </button>
            )
          })}
        </div>
      </div>
      <div className="pl-0 pr-2 pt-0 pb-0 sm:pl-0 sm:pr-6 sm:pt-6 sm:pb-6">
        <ChartContainer config={chartConfig} className="aspect-auto h-[250px] w-full">
          <LineChart
            data={chartData}
            margin={{ left: 0, right: 12, bottom: 0 }}
          >
            <CartesianGrid vertical={false} stroke={isLightMode ? 'rgb(107, 114, 128)' : 'hsl(45, 5%, 45%)'} strokeDasharray="3 3" />
            {/* Single Y axis — engagement OR impressions depending on `metric`.
                formatMetricNumber abbreviates the larger impression values (2K)
                and leaves small engagement counts untouched. */}
            <YAxis
              tickLine={false}
              axisLine={{ stroke: isLightMode ? 'rgb(107, 114, 128)' : 'hsl(45, 5%, 45%)', strokeWidth: 1 }}
              tick={{ fill: isLightMode ? 'rgb(107, 114, 128)' : 'hsl(45, 8%, 80%)', fontSize: 12 }}
              tickFormatter={(value: number) => formatMetricNumber(value)}
            />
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
            {/* One solid line per platform for the active metric. Single axis,
                no dashed overlay. */}
            {availablePlatforms.map((platform, index) => {
              if (!visiblePlatforms.has(platform)) return null
              const iconInfo = platformIconMap[platform]
              const anchorIndex = lastPointIndex[platform]
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              const renderEndIcon = (props: any) => {
                const { cx, cy, index: pointIndex } = props
                if (pointIndex !== anchorIndex || !iconInfo || cx == null || cy == null) {
                  return <g key={`empty-${platform}-${pointIndex}`} />
                }
                const size = 18
                return (
                  <foreignObject
                    key={`icon-${platform}`}
                    x={cx - size / 2}
                    y={cy - size - 6}
                    width={size}
                    height={size}
                    style={{ overflow: 'visible', pointerEvents: 'none' }}
                  >
                    <div
                      className="rounded flex items-center justify-center text-white text-[9px] font-bold shadow-sm"
                      style={{
                        background: iconInfo.bgColor,
                        width: size,
                        height: size,
                        border: '1.5px solid #FDFCF9',
                      }}
                    >
                      {iconInfo.isImage ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={iconInfo.icon} alt={platform} width={12} height={12} className="object-contain" />
                      ) : (
                        <span>{iconInfo.icon}</span>
                      )}
                    </div>
                  </foreignObject>
                )
              }
              return (
                <Line
                  key={platform}
                  type="monotone"
                  dataKey={metricKey(platform)}
                  stroke={mutedColors[index % mutedColors.length]}
                  strokeWidth={2}
                  dot={renderEndIcon}
                  activeDot={{ r: 4 }}
                  isAnimationActive={false}
                />
              )
            })}
          </LineChart>
        </ChartContainer>
      </div>
    </div>
  )
}
