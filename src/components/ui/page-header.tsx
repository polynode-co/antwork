'use client'

import React from 'react'
import { LucideIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ArrowLeft } from 'lucide-react'

interface PageHeaderProps {
  title: string
  subtitle?: string
  icon: LucideIcon
  action?: React.ReactNode
  backButton?: {
    label: string
    onClick: () => void
  }
  className?: string
}

export function PageHeader({
  title,
  subtitle,
  icon: Icon,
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
          className="mb-4 text-palette-navy hover:bg-palette-gold/10"
        >
          <ArrowLeft className="h-4 w-4 mr-2" />
          {backButton.label}
        </Button>
      )}

      <div className="flex items-center justify-between flex-wrap gap-4">
        <div className="flex items-center gap-3 sm:gap-4">
          {/* Enhanced Icon Container */}
          <div className="relative">
            {/* Subtle gradient background */}
            <div className="absolute inset-0 bg-gradient-to-br from-palette-navy/10 via-palette-gold/5 to-palette-navy/5 rounded-xl blur-sm opacity-50" />
            {/* Icon container with better styling */}
            <div className="relative p-2.5 sm:p-3 rounded-xl bg-gradient-to-br from-white to-palette-cream border border-gray-200/50 shadow-sm">
              <Icon className="w-6 h-6 sm:w-8 sm:h-8 text-palette-navy" />
            </div>
          </div>

          {/* Title and Subtitle */}
          <div>
            <h1 className="text-2xl sm:text-3xl md:text-4xl font-bold text-palette-navy tracking-tight leading-tight">
              {title}
            </h1>
            {subtitle && (
              <p className="text-palette-navy/70 text-sm sm:text-base md:text-lg mt-1.5 font-medium">
                {subtitle}
              </p>
            )}
          </div>
        </div>

        {/* Action Button */}
        {action && (
          <div className="flex-shrink-0">
            {action}
          </div>
        )}
      </div>
    </div>
  )
}

