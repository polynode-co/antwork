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
 * Minimal loader: the Antwork mark gently "breathes" (subtle scale + opacity)
 * above a slim indeterminate progress bar — a single orange segment that
 * glides across a quiet track. No chrome, no border, no chip — reads as an
 * app loading state rather than a branded button.
 */
export function BrandedLoading({
  message,
  size = 'md',
  variant = 'fullscreen',
  className,
}: BrandedLoadingProps) {
  const sizes = {
    sm: { mark: 22, bar: 100, barH: 3, gap: 16, message: 'text-[10px]' },
    md: { mark: 30, bar: 140, barH: 4, gap: 20, message: 'text-[11px]' },
    lg: { mark: 42, bar: 184, barH: 4, gap: 24, message: 'text-[12px]' },
  }
  const s = sizes[size]

  const loader = (
    <div className="flex flex-col items-center" style={{ gap: s.gap }}>
      <style dangerouslySetInnerHTML={{ __html: `
        @keyframes antwork-breathe {
          0%, 100% { transform: scale(0.9);  opacity: 0.5; }
          50%      { transform: scale(1);    opacity: 1;   }
        }
        @keyframes antwork-slide {
          0%   { transform: translateX(-100%); }
          100% { transform: translateX(223%); }
        }
        @keyframes antwork-ellipsis {
          0%, 20% { opacity: 0.15; }
          50%     { opacity: 1; }
          80%, 100% { opacity: 0.15; }
        }
      ` }} />

      {/* Breathing mark */}
      <Image
        src="/logo.svg"
        alt=""
        aria-hidden
        width={s.mark}
        height={s.mark}
        priority
        className="brightness-0"
        style={{
          width: s.mark,
          height: s.mark,
          animation: 'antwork-breathe 1.8s ease-in-out infinite',
        }}
      />

      {/* Indeterminate bar */}
      <div
        className="relative overflow-hidden rounded-full"
        style={{ width: s.bar, height: s.barH, backgroundColor: '#ECE7DD' }}
        role="status"
        aria-label={message || 'Loading'}
      >
        <span
          className="absolute inset-y-0 left-0 rounded-full"
          // Moved by `transform`, not `left`: a `left` animation lays the
          // page out again on every frame of every loading screen.
          style={{
            width: '45%',
            backgroundColor: '#FF6D1F',
            animation: 'antwork-slide 1.25s cubic-bezier(0.65, 0, 0.35, 1) infinite',
          }}
        />
      </div>

      {message && (
        <span
          className={cn(
            'font-mono font-medium tracking-[0.16em] uppercase text-[#999999] flex items-center',
            s.message
          )}
        >
          {message}
          <span className="ml-1 inline-flex w-[1.1em] justify-start">
            {[0, 0.18, 0.36].map((delay, i) => (
              <span
                key={i}
                style={{
                  animation: `antwork-ellipsis 1.2s ease-in-out ${delay}s infinite`,
                }}
              >
                .
              </span>
            ))}
          </span>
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
