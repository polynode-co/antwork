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
 * Minimal loader: the Antwork mark breathing inside a soft orange halo.
 */
export function BrandedLoading({
  message,
  size = 'md',
  variant = 'fullscreen',
  className,
}: BrandedLoadingProps) {
  const sizes = {
    sm: { mark: 28, halo: 56, message: 'text-[11px]' },
    md: { mark: 44, halo: 88, message: 'text-[12px]' },
    lg: { mark: 60, halo: 120, message: 'text-[13px]' },
  }
  const s = sizes[size]

  const loader = (
    <div className="flex flex-col items-center gap-5">
      <style dangerouslySetInnerHTML={{ __html: `
        @keyframes antwork-breathe {
          0%, 100% { transform: scale(1); opacity: 1; }
          50% { transform: scale(0.94); opacity: 0.85; }
        }
        @keyframes antwork-halo {
          0%, 100% { transform: scale(0.85); opacity: 0.35; }
          50% { transform: scale(1.05); opacity: 0.7; }
        }
      ` }} />
      <div
        className="relative flex items-center justify-center"
        style={{ width: s.halo, height: s.halo }}
      >
        <span
          className="absolute inset-0 rounded-full"
          style={{
            background:
              'radial-gradient(circle, rgba(255,109,31,0.35) 0%, rgba(255,109,31,0) 70%)',
            animation: 'antwork-halo 2.4s ease-in-out infinite',
          }}
        />
        <Image
          src="/logo.svg"
          alt="Antwork"
          width={s.mark}
          height={s.mark}
          priority
          style={{
            width: s.mark,
            height: s.mark,
            animation: 'antwork-breathe 2.4s ease-in-out infinite',
          }}
        />
      </div>
      {message && (
        <span
          className={cn(
            'font-sans font-medium tracking-[0.18em] uppercase text-[#777777]',
            s.message
          )}
        >
          {message}
        </span>
      )}
    </div>
  )

  if (variant === 'inline') {
    return (
      <div className={cn('flex items-center justify-center py-12', className)}>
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

  return (
    <div className={cn('h-screen w-full bg-[#FDFCF9] flex items-center justify-center', className)}>
      {loader}
    </div>
  )
}

export function InlineLoading(props: BrandedLoadingProps) {
  return <BrandedLoading {...props} variant="inline" />
}
