'use client'

import React from 'react'
import { FileText } from 'lucide-react'
import { useTranslations } from 'next-intl'

/**
 * Header component for post content section.
 * Shows title and subtitle only (platform optimization is now controlled via tabs).
 */
export function PostContentHeader() {
  const t = useTranslations('compose.editor.postContent')

  return (
    <div className="flex items-center justify-between gap-2 px-1 flex-shrink-0">
      <div className="flex items-center gap-2 text-palette-dark dark:text-palette-cream">
        <div className="p-1.5 rounded-md bg-palette-orange/10 dark:bg-palette-orange/20 border border-palette-orange/20 dark:border-palette-orange/30">
          <FileText className="h-4 w-4 text-palette-orange" />
        </div>
        <div className="flex flex-col">
          <label className="text-sm font-semibold text-palette-dark dark:text-palette-cream leading-tight">
            {t('title')}
          </label>
          <span className="text-xs text-palette-dark/60 dark:text-palette-cream/60 font-normal">
            {t('subtitle')}
          </span>
        </div>
      </div>
    </div>
  )
}
