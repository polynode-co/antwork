"use client"

import React from 'react'
import { Button } from '@/components/ui/button'
import { Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'

interface FixedActionButtonProps {
  onClick: () => void
  disabled?: boolean
  loading?: boolean
  children: React.ReactNode
  icon?: React.ReactNode
  className?: string
  title?: string
}

export function FixedActionButton({
  onClick,
  disabled = false,
  loading = false,
  children,
  icon,
  className,
  title
}: FixedActionButtonProps) {
  return (
    <div className="fixed bottom-6 right-6 z-50">
      <Button
        onClick={onClick}
        disabled={disabled || loading}
        className={cn(
          "bg-gradient-to-r from-palette-gold to-yellow-400 hover:from-palette-gold/90 hover:to-yellow-400/90 text-palette-navy font-semibold shadow-2xl hover:shadow-3xl transition-all duration-200 px-6 py-6 text-lg rounded-full h-auto",
          className
        )}
        size="lg"
        title={title}
      >
        {loading ? (
          <>
            <Loader2 className="h-6 w-6 mr-3 animate-spin" />
            {children}
          </>
        ) : (
          <>
            {icon && <span className="mr-3">{icon}</span>}
            {children}
          </>
        )}
      </Button>
    </div>
  )
}











