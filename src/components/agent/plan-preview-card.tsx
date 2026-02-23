'use client'

import React from 'react'
import { useTranslations } from 'next-intl'
import { Calendar, Check, Loader2, X } from 'lucide-react'

const platformIcon = (platform: string): { icon: string; isImage: boolean; bgColor: string } => {
  switch (platform.toLowerCase()) {
    case 'linkedin': return { icon: 'in', isImage: false, bgColor: 'bg-[#0A66C2]' }
    case 'x': return { icon: '𝕏', isImage: false, bgColor: 'bg-black' }
    case 'facebook': return { icon: 'f', isImage: false, bgColor: 'bg-[#1877F2]' }
    case 'threads': return { icon: '/threads-logo.webp', isImage: true, bgColor: 'bg-black' }
    case 'youtube': return { icon: '/youtube-logo.svg', isImage: true, bgColor: 'bg-white' }
    case 'instagram': return { icon: '/instagram-logo.png', isImage: true, bgColor: 'bg-gradient-to-br from-[#833AB4] via-[#FD1D1D] to-[#F77737]' }
    case 'tiktok': return { icon: '/tiktok-logo.svg', isImage: true, bgColor: 'bg-white' }
    case 'pinterest': return { icon: '/pinterest-logo.svg', isImage: true, bgColor: 'bg-white' }
    case 'bluesky': return { icon: '🦋', isImage: false, bgColor: 'bg-[#0085FF]' }
    default: return { icon: '?', isImage: false, bgColor: 'bg-gray-500' }
  }
}

export interface ContentPlanPostClient {
  date: string
  time: string
  topic: string
  postFocus: string
  goal: string
  voice: string
  platforms: string[]
  enabled: boolean
}

export interface ContentPlanData {
  days: number
  startDate: string
  theme?: string
  platforms: string[]
  plan: ContentPlanPostClient[]
  status: 'preview' | 'executing' | 'executed' | 'rejected'
  createdCount?: number
}

interface PlanPreviewCardProps {
  plan: ContentPlanData
  onAccept?: () => void
  onReject?: () => void
  onTogglePost?: (index: number, enabled: boolean) => void
}

function formatDate(dateStr: string): string {
  try {
    const d = new Date(dateStr)
    return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
  } catch {
    return dateStr
  }
}

export function PlanPreviewCard({ plan, onAccept, onReject, onTogglePost }: PlanPreviewCardProps) {
  const t = useTranslations('agent')

  const isPreview = plan.status === 'preview'
  const isExecuting = plan.status === 'executing'
  const isExecuted = plan.status === 'executed'
  const isRejected = plan.status === 'rejected'

  const enabledCount = plan.plan.filter((p) => p.enabled).length

  const statusBadge = () => {
    if (isExecuted) {
      return (
        <span className="flex items-center gap-1 text-xs px-2 py-0.5 rounded-full bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400 font-medium">
          <Check className="h-3 w-3" />
          {t('contentPlanExecuted', { count: plan.createdCount || enabledCount })}
        </span>
      )
    }
    if (isRejected) {
      return (
        <span className="flex items-center gap-1 text-xs px-2 py-0.5 rounded-full bg-red-100 dark:bg-red-900/30 text-red-600 dark:text-red-400 font-medium">
          <X className="h-3 w-3" />
          {t('contentPlanRejected')}
        </span>
      )
    }
    if (isExecuting) {
      return (
        <span className="flex items-center gap-1 text-xs px-2 py-0.5 rounded-full bg-blue-100 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 font-medium">
          <Loader2 className="h-3 w-3 animate-spin" />
          {t('contentPlanExecuting')}
        </span>
      )
    }
    return (
      <span className="text-xs px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400 font-medium">
        {t('contentPlanPreview')}
      </span>
    )
  }

  return (
    <div className={`my-4 rounded-2xl border overflow-hidden ${
      isRejected
        ? 'border-gray-200/40 dark:border-gray-700/40 bg-gray-50 dark:bg-[#1a1a1a] opacity-60'
        : 'border-gray-200/60 dark:border-gray-700/60 bg-white dark:bg-[#1e1e1e]'
    }`}>
      {/* Header */}
      <div className="flex items-center justify-between px-5 py-3 border-b border-gray-100 dark:border-gray-800 gap-2">
        <div className="flex items-center gap-2 flex-wrap min-w-0">
          <div className="w-6 h-6 rounded-full bg-palette-orange/10 flex items-center justify-center flex-shrink-0">
            <Calendar className="h-3 w-3 text-palette-orange" />
          </div>
          <span className="text-sm font-medium text-gray-700 dark:text-gray-300 flex-shrink-0">
            {t('contentPlanTitle', { days: plan.days })}
          </span>
          {plan.theme && (
            <span className="text-[11px] px-2 py-0.5 rounded-full bg-purple-50 dark:bg-purple-900/20 text-purple-600 dark:text-purple-400 font-medium">
              {plan.theme}
            </span>
          )}
        </div>
        <div className="flex-shrink-0">
          {statusBadge()}
        </div>
      </div>

      {/* Plan rows */}
      <div className="divide-y divide-gray-100 dark:divide-gray-800">
        {plan.plan.map((item, index) => (
          <div
            key={index}
            className={`flex gap-3 px-5 py-3 transition-colors ${
              !item.enabled && isPreview ? 'opacity-40' : ''
            }`}
          >
            {/* Checkbox */}
            {isPreview && (
              <button
                type="button"
                onClick={() => onTogglePost?.(index, !item.enabled)}
                className={`w-5 h-5 mt-0.5 rounded border-2 flex items-center justify-center flex-shrink-0 transition-colors ${
                  item.enabled
                    ? 'bg-palette-orange border-palette-orange text-white'
                    : 'border-gray-300 dark:border-gray-600 bg-white dark:bg-[#2a2a2a]'
                }`}
              >
                {item.enabled && <Check className="h-3 w-3" />}
              </button>
            )}

            {/* Date/Time */}
            <div className="flex-shrink-0 w-20 text-sm">
              <div className="font-medium text-gray-700 dark:text-gray-300">
                {formatDate(item.date)}
              </div>
              {item.time && (
                <div className="text-xs text-gray-400 dark:text-gray-500">
                  {item.time}
                </div>
              )}
            </div>

            {/* Content: topic, description, badges */}
            <div className="flex-1 min-w-0">
              <div className="text-sm font-medium text-gray-800 dark:text-gray-200">
                {item.topic}
              </div>
              {item.postFocus && (
                <div className="text-xs text-gray-400 dark:text-gray-500 mt-0.5">
                  {item.postFocus}
                </div>
              )}
              <div className="flex items-center gap-1.5 flex-wrap mt-1.5">
                {item.goal && (
                  <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400 font-medium">
                    {item.goal}
                  </span>
                )}
                {item.voice && (
                  <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-green-50 dark:bg-green-900/20 text-green-600 dark:text-green-400 font-medium">
                    {item.voice}
                  </span>
                )}
                {item.platforms.map((p) => {
                  const pIcon = platformIcon(p)
                  return (
                    <div
                      key={p}
                      className={`w-5 h-5 rounded-full flex items-center justify-center text-[9px] font-bold ${pIcon.bgColor} text-white`}
                      title={p}
                    >
                      {pIcon.isImage ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={pIcon.icon} alt={p} width={10} height={10} className="object-contain" />
                      ) : (
                        <span className="leading-none">{pIcon.icon}</span>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Footer actions */}
      {isPreview && (
        <div className="flex items-center gap-2 px-5 py-3 border-t border-gray-100 dark:border-gray-800">
          <button
            onClick={onAccept}
            disabled={enabledCount === 0}
            className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-palette-orange text-white text-[13px] font-medium hover:bg-palette-orange/90 disabled:opacity-50 transition-colors"
          >
            <Check className="h-3.5 w-3.5" />
            {t('contentPlanCreateDrafts', { count: enabledCount })}
          </button>
          <button
            onClick={onReject}
            className="flex items-center gap-1.5 px-4 py-2 rounded-lg border border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 text-[13px] font-medium hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
          >
            <X className="h-3.5 w-3.5" />
            {t('contentPlanReject')}
          </button>
        </div>
      )}

      {isExecuting && (
        <div className="flex items-center gap-2 px-5 py-3 border-t border-gray-100 dark:border-gray-800">
          <Loader2 className="h-4 w-4 animate-spin text-palette-orange" />
          <span className="text-sm text-gray-500 dark:text-gray-400">{t('contentPlanExecuting')}</span>
        </div>
      )}
    </div>
  )
}
