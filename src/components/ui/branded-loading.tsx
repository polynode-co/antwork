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
 * Antwork mark at center, sonar rings expanding outward, an orange satellite
 * orbiting, and an indeterminate progress sliver beneath the message.
 */
export function BrandedLoading({
  message,
  size = 'md',
  variant = 'fullscreen',
  className,
}: BrandedLoadingProps) {
  const sizes = {
    sm: { mark: 24, stage: 96, ring: 48, satellite: 4, message: 'text-[10.5px]', bar: 80 },
    md: { mark: 38, stage: 144, ring: 72, satellite: 5, message: 'text-[11.5px]', bar: 120 },
    lg: { mark: 52, stage: 200, ring: 100, satellite: 6, message: 'text-[12.5px]', bar: 160 },
  }
  const s = sizes[size]

  const loader = (
    <div className="flex flex-col items-center gap-7">
      <style dangerouslySetInnerHTML={{ __html: `
        @keyframes antwork-breathe {
          0%, 100% { transform: scale(1); }
          50% { transform: scale(0.92); }
        }
        @keyframes antwork-sonar {
          0%   { transform: scale(0.55); opacity: 0; }
          15%  { opacity: 0.55; }
          100% { transform: scale(2.4); opacity: 0; }
        }
        @keyframes antwork-orbit {
          to { transform: rotate(360deg); }
        }
        @keyframes antwork-shimmer {
          0%   { transform: translateX(-100%); }
          100% { transform: translateX(220%); }
        }
        @keyframes antwork-ellipsis {
          0%, 20% { opacity: 0.15; }
          50%     { opacity: 1; }
          80%, 100% { opacity: 0.15; }
        }
      ` }} />

      <div
        className="relative flex items-center justify-center"
        style={{ width: s.stage, height: s.stage }}
      >
        {/* Sonar rings — three offset waves for steady motion */}
        {[0, 0.9, 1.8].map((delay, i) => (
          <span
            key={i}
            className="absolute rounded-full"
            style={{
              width: s.ring,
              height: s.ring,
              border: '1px solid rgba(255,109,31,0.45)',
              animation: `antwork-sonar 2.7s ease-out ${delay}s infinite`,
            }}
          />
        ))}

        {/* Soft inner halo behind the mark */}
        <span
          className="absolute rounded-full"
          style={{
            width: s.ring * 0.9,
            height: s.ring * 0.9,
            background:
              'radial-gradient(circle, rgba(255,109,31,0.18) 0%, rgba(255,109,31,0) 70%)',
          }}
        />

        {/* Orbit track + satellite */}
        <span
          className="absolute rounded-full"
          style={{
            width: s.ring * 1.35,
            height: s.ring * 1.35,
            border: '1px dashed rgba(26,26,26,0.08)',
          }}
        />
        <span
          className="absolute"
          style={{
            width: s.ring * 1.35,
            height: s.ring * 1.35,
            animation: 'antwork-orbit 3.2s linear infinite',
          }}
        >
          <span
            className="absolute rounded-full"
            style={{
              width: s.satellite,
              height: s.satellite,
              top: -s.satellite / 2,
              left: `calc(50% - ${s.satellite / 2}px)`,
              background: '#FF6D1F',
              boxShadow: '0 0 10px rgba(255,109,31,0.6)',
            }}
          />
        </span>

        {/* The mark */}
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
            position: 'relative',
          }}
        />
      </div>

      {message && (
        <div className="flex flex-col items-center gap-2.5">
          <span
            className={cn(
              'font-sans font-medium tracking-[0.22em] uppercase text-[#777777] flex items-center',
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

          {/* Indeterminate sliver */}
          <span
            className="relative overflow-hidden bg-[#E5E2DC]"
            style={{ width: s.bar, height: 1.5 }}
          >
            <span
              className="absolute inset-y-0 left-0 w-1/3"
              style={{
                background:
                  'linear-gradient(90deg, rgba(255,109,31,0) 0%, #FF6D1F 50%, rgba(255,109,31,0) 100%)',
                animation: 'antwork-shimmer 1.6s ease-in-out infinite',
              }}
            />
          </span>
        </div>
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
