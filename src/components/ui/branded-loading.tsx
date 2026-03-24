'use client'

import { cn } from '@/lib/utils';

interface BrandedLoadingProps {
  message?: string;
  size?: 'sm' | 'md' | 'lg';
  variant?: 'fullscreen' | 'inline' | 'overlay';
  className?: string;
}

export function BrandedLoading({
  message,
  size = 'md',
  variant = 'fullscreen',
  className
}: BrandedLoadingProps) {
  const sizes = {
    sm: { text: 'text-sm', gap: 'gap-3', dot: 'w-1 h-1' },
    md: { text: 'text-base', gap: 'gap-4', dot: 'w-1.5 h-1.5' },
    lg: { text: 'text-lg', gap: 'gap-5', dot: 'w-2 h-2' },
  };

  const s = sizes[size];

  const loader = (
    <div className={cn('flex flex-col items-center', s.gap)}>
      {/* Logo */}
      <div className="flex items-center gap-2">
        <span className="font-jetbrains text-xl font-bold text-palette-orange">&gt;</span>
        <span className="font-jetbrains text-lg font-medium text-white">antwork</span>
      </div>

      {/* Terminal-style loading indicator */}
      <div className="flex items-center gap-1.5">
        <style>{`
          @keyframes terminal-blink {
            0%, 100% { opacity: 1; }
            50% { opacity: 0; }
          }
          @keyframes terminal-dot-1 { 0%, 20% { opacity: 0.2; } 25%, 100% { opacity: 1; } }
          @keyframes terminal-dot-2 { 0%, 40% { opacity: 0.2; } 45%, 100% { opacity: 1; } }
          @keyframes terminal-dot-3 { 0%, 60% { opacity: 0.2; } 65%, 100% { opacity: 1; } }
          @keyframes terminal-dots {
            0% { content: ''; }
            25% { content: '.'; }
            50% { content: '..'; }
            75% { content: '...'; }
          }
        `}</style>
        <span className="font-jetbrains text-[13px] text-[#555555]">
          {message || 'loading'}
        </span>
        <span className={cn('rounded-full bg-palette-orange', s.dot)} style={{ animation: 'terminal-dot-1 1.4s ease-in-out infinite' }} />
        <span className={cn('rounded-full bg-palette-orange', s.dot)} style={{ animation: 'terminal-dot-2 1.4s ease-in-out infinite' }} />
        <span className={cn('rounded-full bg-palette-orange', s.dot)} style={{ animation: 'terminal-dot-3 1.4s ease-in-out infinite' }} />
      </div>
    </div>
  );

  if (variant === 'inline') {
    return (
      <div className={cn('flex items-center justify-center py-8', className)}>
        {loader}
      </div>
    );
  }

  if (variant === 'overlay') {
    return (
      <div className={cn(
        'fixed inset-0 z-[9999] bg-[#0A0A0A]/90 flex items-center justify-center backdrop-blur-sm',
        className
      )}>
        {loader}
      </div>
    );
  }

  // Default: fullscreen
  return (
    <div className={cn('h-screen w-full bg-[#0A0A0A] flex items-center justify-center', className)}>
      {loader}
    </div>
  );
}

// Keep InlineLoading for backward compatibility
export function InlineLoading(props: BrandedLoadingProps) {
  return <BrandedLoading {...props} variant="inline" />;
}
