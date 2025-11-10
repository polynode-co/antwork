'use client'

import React from 'react'
import Image from 'next/image'
import { cn } from '@/lib/utils'

interface CampaignGenerationOverlayProps {
  open: boolean
  totalPosts: number
  currentCount: number
  message?: string
  onCancel?: () => void
}

export function CampaignGenerationOverlay({ open, totalPosts, currentCount, message, onCancel }: CampaignGenerationOverlayProps) {
  if (!open) return null

  const safeTotal = Math.max(1, totalPosts || 1)
  const clampedCount = Math.min(Math.max(0, currentCount || 0), safeTotal)
  const progressPct = Math.round((clampedCount / safeTotal) * 100)

  return (
    <div 
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/40"
      style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0 }}
    >
      <div className="w-full max-w-xl mx-4 rounded-lg bg-white border border-gray-300 shadow-lg">
        <div className="p-6">
          <div className="flex flex-col items-center text-center">
            <div className="relative mb-6">
              <div
                className={cn(
                  'h-28 w-28 rounded-full border-8 border-gray-200',
                  'border-t-palette-gold animate-spin'
                )}
                aria-hidden
              />
              <div className="absolute inset-0 flex items-center justify-center">
                <Image src="/logo.svg" alt="Antwork" width={44} height={44} priority />
              </div>
            </div>

            <h2 className="text-lg font-semibold text-palette-navy mb-2">Generating Campaign Posts</h2>
            <p className="text-sm text-gray-600 mb-4">
              {message || `Creating ${clampedCount} of ${safeTotal} post${safeTotal === 1 ? '' : 's'}...`}
            </p>

            <div className="w-full">
              <div className="w-full h-3 bg-gray-100 rounded-full border border-gray-300 overflow-hidden">
                <div
                  className="h-full bg-palette-gold transition-[width] duration-300"
                  style={{ width: `${progressPct}%` }}
                  aria-valuenow={progressPct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                />
              </div>
              <div className="mt-2 text-xs text-gray-600">{progressPct}%</div>
            </div>

            {onCancel && (
              <button
                type="button"
                onClick={onCancel}
                className="mt-6 inline-flex items-center px-4 py-2 rounded-md bg-white text-gray-700 border border-gray-300 hover:bg-gray-50"
              >
                Cancel
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}


