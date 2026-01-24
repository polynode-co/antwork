'use client'

import React from 'react'
import { LucideIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ArrowLeft } from 'lucide-react'

interface PageHeaderProps {
  title: string
  subtitle?: string
  icon?: LucideIcon
  action?: React.ReactNode
  backButton?: {
    label: string
    onClick: () => void
  }
  className?: string
}

export function PageHeader({
  title,
  action,
  backButton,
  className = '',
}: PageHeaderProps) {
  return (
    <div className={`mb-6 sm:mb-8 ${className}`}>
      {backButton && (
        <Button
          variant="ghost"
          size="sm"
          onClick={backButton.onClick}
          className="mb-4 text-gray-900 dark:text-palette-cream hover:bg-accent/10 dark:hover:bg-accent"
        >
          <ArrowLeft className="h-4 w-4 mr-2" />
          {backButton.label}
        </Button>
      )}

      <div className="flex items-center justify-between flex-wrap gap-4">
        <div className="flex items-center gap-3 sm:gap-4">
          {/* Title only - icon and subtitle removed */}
          <div>
            <h1 className="text-2xl sm:text-3xl md:text-4xl font-bold text-palette-navy dark:text-palette-cream tracking-tight leading-tight">
              {title}
            </h1>
          </div>
        </div>

        {/* Action Button - Hidden on mobile */}
        {action && (
          <div className="hidden md:flex flex-shrink-0">
            {action}
          </div>
        )}
      </div>
    </div>
  )
}

