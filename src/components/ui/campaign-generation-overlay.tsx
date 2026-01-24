'use client'

import React from 'react'
import { useTranslations } from 'next-intl'
import Image from 'next/image'

interface CampaignGenerationOverlayProps {
  open: boolean
  totalPosts: number
  currentCount: number
  message?: string
  title?: string
  onCancel?: () => void
}

export function CampaignGenerationOverlay({ open, totalPosts, currentCount, message, title, onCancel }: CampaignGenerationOverlayProps) {
  const t = useTranslations('loaders')
  
  if (!open) return null

  const safeTotal = Math.max(1, totalPosts || 1)
  const clampedCount = Math.min(Math.max(0, currentCount || 0), safeTotal)
  const progressPct = Math.round((clampedCount / safeTotal) * 100)
  
  const defaultTitle = title || t('generatingCampaignPosts')
  const defaultMessage = message || (safeTotal === 1 
    ? t('creatingPosts', { current: clampedCount, total: safeTotal })
    : t('creatingPostsPlural', { current: clampedCount, total: safeTotal }))

  return (
    <div 
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/40 overflow-hidden"
      style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0 }}
    >
      <div className="w-full max-w-xl mx-4 rounded-lg bg-white dark:bg-background border border-gray-300 dark:border-border shadow-lg">
        <div className="p-6">
          <div className="flex flex-col items-center text-center">
            {/* Use BrandedLoading spinner but in a custom layout */}
            <div className="relative mb-6">
              <div className="w-28 h-28 border-4 border-palette-gold border-t-transparent rounded-full animate-spin" aria-hidden />
              <div className="absolute inset-0 flex items-center justify-center">
                <Image src="/logo.svg" alt="Antwork" width={44} height={44} priority />
              </div>
            </div>

            <h2 className="text-lg font-semibold text-palette-navy dark:text-palette-cream mb-2">{defaultTitle}</h2>
            <p className="text-sm text-gray-600 dark:text-muted-foreground mb-4">
              {defaultMessage}
            </p>

            <div className="w-full">
              <div className="w-full h-3 bg-gray-100 dark:bg-muted rounded-full border border-gray-300 dark:border-border overflow-hidden">
                <div
                  className="h-full bg-palette-gold transition-[width] duration-300"
                  style={{ width: `${progressPct}%` }}
                  aria-valuenow={progressPct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                />
              </div>
              <div className="mt-2 text-xs text-gray-600 dark:text-muted-foreground">{progressPct}%</div>
            </div>

            {onCancel && (
              <button
                type="button"
                onClick={onCancel}
                className="mt-6 inline-flex items-center px-4 py-2 rounded-md bg-white dark:bg-background text-gray-700 dark:text-palette-cream border border-gray-300 dark:border-border hover:bg-gray-50 dark:hover:bg-muted"
              >
                {t('cancel')}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}


