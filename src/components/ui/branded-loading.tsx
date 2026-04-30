'use client'

import Image from 'next/image'
import { cn } from '@/lib/utils'

interface BrandedLoadingProps {
  message?: string
  size?: 'sm' | 'md' | 'lg'
  variant?: 'fullscreen' | 'inline' | 'overlay'
  className?: string
}

/**
 * Cream/Playfair loader matching the AI-native workspace.
 * Editorial wordmark + three quietly pulsing orange dots beside the message.
 */
export function BrandedLoading({
  message,
  size = 'md',
  variant = 'fullscreen',
  className,
}: BrandedLoadingProps) {
  const sizes = {
    sm: { wordmark: 'text-[20px]', message: 'text-[12px]', gap: 'gap-3', dot: 'w-1 h-1', mark: 'w-6 h-6', markPx: 24 },
    md: { wordmark: 'text-[28px]', message: 'text-[13px]', gap: 'gap-4', dot: 'w-1.5 h-1.5', mark: 'w-8 h-8', markPx: 32 },
    lg: { wordmark: 'text-[36px]', message: 'text-[14px]', gap: 'gap-5', dot: 'w-2 h-2', mark: 'w-10 h-10', markPx: 40 },
  }
  const s = sizes[size]

  const loader = (
    <div className={cn('flex flex-col items-center', s.gap)}>
      <div className="flex items-center gap-2.5">
        <Image
          src="/logo.svg"
          alt="Antwork"
          width={s.markPx}
          height={s.markPx}
          className={s.mark}
          priority
        />
        <span
          className={cn(
            'font-playfair font-semibold text-[#1A1A1A] tracking-tight',
            s.wordmark
          )}
        >
          Antwork
        </span>
      </div>

      <div className="flex items-center gap-1.5">
        <style dangerouslySetInnerHTML={{ __html: `
          @keyframes antwork-dot-1 { 0%, 20% { opacity: 0.2; } 25%, 100% { opacity: 1; } }
          @keyframes antwork-dot-2 { 0%, 40% { opacity: 0.2; } 45%, 100% { opacity: 1; } }
          @keyframes antwork-dot-3 { 0%, 60% { opacity: 0.2; } 65%, 100% { opacity: 1; } }
        ` }} />
        <span className={cn('font-sans font-medium text-[#777777]', s.message)}>
          {message || 'loading'}
        </span>
        <span className={cn('rounded-full bg-[#FF6D1F]', s.dot)} style={{ animation: 'antwork-dot-1 1.4s ease-in-out infinite' }} />
        <span className={cn('rounded-full bg-[#FF6D1F]', s.dot)} style={{ animation: 'antwork-dot-2 1.4s ease-in-out infinite' }} />
        <span className={cn('rounded-full bg-[#FF6D1F]', s.dot)} style={{ animation: 'antwork-dot-3 1.4s ease-in-out infinite' }} />
      </div>
    </div>
  )

  if (variant === 'inline') {
    return (
      <div className={cn('flex items-center justify-center py-8', className)}>
        {loader}
      </div>
    )
  }

  if (variant === 'overlay') {
    return (
      <div
        className={cn(
          'fixed inset-0 z-[9999] bg-[#FDFCF9]/90 flex items-center justify-center backdrop-blur-sm',
          className
        )}
      >
        {loader}
      </div>
    )
  }

  // Default: fullscreen
  return (
    <div className={cn('h-screen w-full bg-[#FDFCF9] flex items-center justify-center', className)}>
      {loader}
    </div>
  )
}

// Keep InlineLoading for backward compatibility
export function InlineLoading(props: BrandedLoadingProps) {
  return <BrandedLoading {...props} variant="inline" />
}
