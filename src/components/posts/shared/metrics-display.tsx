'use client'

import React from 'react'
import { Heart, MessageCircle, Repeat2, Eye } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import type { PostMetrics } from '@/types/database'
import { formatMetricNumber } from './table-utils'
import { useTranslations } from 'next-intl'

interface MetricsDisplayProps {
  metrics: PostMetrics
  compact?: boolean
}

export function MetricsDisplay({ metrics, compact = false }: MetricsDisplayProps) {
  const t = useTranslations('posts.metrics')

  const items = [
    { icon: Heart, value: metrics.likes, label: t('likes'), color: 'text-pink-500' },
    { icon: MessageCircle, value: metrics.comments, label: t('comments'), color: 'text-blue-500' },
    { icon: Repeat2, value: metrics.shares, label: t('shares'), color: 'text-green-500' },
    { icon: Eye, value: metrics.impressions, label: t('impressions'), color: 'text-gray-500 dark:text-gray-400' },
  ]

  if (compact) {
    return (
      <TooltipProvider delayDuration={200}>
        <div className="flex items-center gap-2.5">
          {items.map(({ icon: Icon, value, label, color }) => (
            <Tooltip key={label}>
              <TooltipTrigger asChild>
                <div className="flex items-center gap-1 cursor-help">
                  <Icon className={`h-3 w-3 ${color}`} />
                  <span className="text-xs text-palette-dark/70 dark:text-palette-cream/70 tabular-nums">
                    {formatMetricNumber(value)}
                  </span>
                </div>
              </TooltipTrigger>
              <TooltipContent className="bg-white dark:bg-palette-dark-lighter text-palette-dark dark:text-palette-cream text-xs border-gray-200 dark:border-palette-cream/10">
                <p>{label}: {value.toLocaleString()}</p>
              </TooltipContent>
            </Tooltip>
          ))}
        </div>
      </TooltipProvider>
    )
  }

  return (
    <div className="flex flex-wrap items-center gap-4">
      {items.map(({ icon: Icon, value, label, color }) => (
        <div key={label} className="flex items-center gap-1.5">
          <Icon className={`h-4 w-4 ${color}`} />
          <div className="flex flex-col">
            <span className="text-sm font-semibold text-gray-900 dark:text-white tabular-nums">
              {formatMetricNumber(value)}
            </span>
            <span className="text-[11px] text-gray-500 dark:text-white/40">
              {label}
            </span>
          </div>
        </div>
      ))}
    </div>
  )
}
