'use client'

import Image from 'next/image';
import { useTranslations } from 'next-intl';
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
  const t = useTranslations('loaders');
  const defaultMessage = message || t('loading');
  // Spinner size configurations
  const spinnerSizes = {
    sm: {
      spinner: 'w-12 h-12',
      border: 'border-4',
      logo: 32,
      logoClass: 'w-8 h-8'
    },
    md: {
      spinner: 'w-16 h-16',
      border: 'border-4',
      logo: 48,
      logoClass: 'w-10 h-10'
    },
    lg: {
      spinner: 'w-20 h-20',
      border: 'border-4',
      logo: 64,
      logoClass: 'w-16 h-16'
    }
  };

  // Text size configurations
  const textSizeClasses = {
    sm: 'text-sm',
    md: 'text-base',
    lg: 'text-lg'
  };

  const config = spinnerSizes[size];

  // Spinner element (reusable)
  const spinnerElement = (
    <div className={cn('relative mx-auto', config.spinner)}>
      <div className={cn(
        'absolute inset-0',
        config.spinner,
        config.border,
        'border-palette-gold border-t-transparent rounded-full animate-spin'
      )}></div>
      <div className="absolute inset-0 flex items-center justify-center">
        <Image 
          src="/logo.svg" 
          alt="antwork" 
          width={config.logo} 
          height={config.logo} 
          className={cn(config.logoClass, 'opacity-90 dark:brightness-0 dark:invert')} 
        />
      </div>
    </div>
  );

  // Text element (customizable)
  const textElement = defaultMessage && (
    <p className={cn('text-palette-navy dark:text-palette-cream font-medium', textSizeClasses[size])}>
      {defaultMessage}
    </p>
  );

  // Render based on variant
  if (variant === 'inline') {
    const inlineSpinnerSize = size === 'sm' ? 'w-8 h-8' : size === 'md' ? 'w-10 h-10' : 'w-12 h-12'
    return (
      <div className={cn('flex flex-col items-center justify-center space-y-2 py-8', className)}>
        <div className={cn('relative', inlineSpinnerSize)}>
          <div className={cn(
            'absolute inset-0',
            inlineSpinnerSize,
            'border-2 border-palette-gold border-t-transparent rounded-full animate-spin'
          )}></div>
          <div className="absolute inset-0 flex items-center justify-center">
            <Image 
              src="/logo.svg" 
              alt="antwork" 
              width={size === 'sm' ? 24 : size === 'md' ? 32 : 40} 
              height={size === 'sm' ? 24 : size === 'md' ? 32 : 40} 
              className="opacity-90 dark:brightness-0 dark:invert" 
            />
          </div>
        </div>
        {textElement}
      </div>
    );
  }

  if (variant === 'overlay') {
    return (
      <div className={cn(
        'fixed inset-0 z-[9999] bg-white dark:bg-background flex items-center justify-center backdrop-blur-sm overflow-hidden',
        className
      )}>
        <div className="text-center space-y-6">
          {spinnerElement}
          {textElement}
        </div>
      </div>
    );
  }

  // Default: fullscreen
  return (
    <div className={cn('h-screen w-screen bg-white dark:bg-background flex items-center justify-center', className)}>
      <div className="text-center space-y-6">
        {spinnerElement}
        {textElement}
      </div>
    </div>
  );
}

// Keep InlineLoading for backward compatibility, but it's now just an alias
export function InlineLoading(props: BrandedLoadingProps) {
  return <BrandedLoading {...props} variant="inline" />;
}

