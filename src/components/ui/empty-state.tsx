'use client';

import React from 'react';
import { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import Image from 'next/image';

interface EmptyStateProps {
  icon?: LucideIcon;
  iconSrc?: string; // For custom icon images
  title: string;
  description: string;
  action?: {
    label: string;
    onClick: () => void;
    icon?: LucideIcon;
  };
  className?: string;
  variant?: 'default' | 'minimal';
}

export function EmptyState({
  icon: Icon,
  iconSrc,
  title,
  description,
  action,
  className,
  variant = 'default',
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        'relative flex flex-col items-center justify-center py-16 px-6',
        className
      )}
    >
      {/* Decorative background elements */}
      {variant === 'default' && (
        <>
          {/* Gradient circles */}
          <div className="absolute inset-0 overflow-hidden pointer-events-none">
            <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-96 h-96 bg-gradient-to-br from-palette-gold/5 via-blue-400/5 to-purple-400/5 rounded-full blur-3xl" />
            <div className="absolute top-1/3 right-1/4 w-64 h-64 bg-gradient-to-tr from-orange-200/10 to-pink-200/10 rounded-full blur-2xl" />
            <div className="absolute bottom-1/4 left-1/4 w-72 h-72 bg-gradient-to-bl from-green-200/10 to-blue-200/10 rounded-full blur-2xl" />
          </div>

          {/* Floating decorative dots */}
          <div className="absolute inset-0 overflow-hidden pointer-events-none">
            <div className="absolute top-20 right-1/4 w-2 h-2 bg-palette-gold/30 rounded-full animate-pulse" />
            <div className="absolute top-32 left-1/4 w-3 h-3 bg-blue-400/20 rounded-full animate-pulse delay-75" />
            <div className="absolute bottom-32 right-1/3 w-2.5 h-2.5 bg-purple-400/20 rounded-full animate-pulse delay-150" />
            <div className="absolute bottom-20 left-1/3 w-2 h-2 bg-orange-400/20 rounded-full animate-pulse delay-300" />
          </div>

          {/* Scattered ant decorations */}
          <div className="absolute inset-0 overflow-hidden pointer-events-none opacity-5">
            <Image src="/logo.svg" alt="" width={32} height={32} className="absolute top-[15%] left-[20%] transform -rotate-12" />
            <Image src="/logo.svg" alt="" width={24} height={24} className="absolute top-[25%] right-[25%] transform rotate-45" />
            <Image src="/logo.svg" alt="" width={28} height={28} className="absolute bottom-[30%] left-[15%] transform rotate-12" />
            <Image src="/logo.svg" alt="" width={20} height={20} className="absolute bottom-[20%] right-[20%] transform -rotate-30" />
          </div>
        </>
      )}

      {/* Content */}
      <div className="relative z-10 flex flex-col items-center max-w-md text-center">
        {/* Icon */}
        <div className="relative mb-6">
          {/* Glow effect */}
          <div className="absolute inset-0 bg-gradient-to-br from-palette-gold/20 via-palette-gold/10 to-transparent rounded-full blur-xl scale-150 animate-pulse" />
          
          {/* Icon container */}
          <div className="relative w-20 h-20 bg-gradient-to-br from-palette-gold via-palette-gold/80 to-yellow-500 rounded-full flex items-center justify-center shadow-lg ring-4 ring-palette-gold/20">
            {Icon ? (
              <Icon className="w-10 h-10 text-white" strokeWidth={2} />
            ) : iconSrc ? (
              <Image
                src={iconSrc}
                alt=""
                width={40}
                height={40}
                className="object-contain"
              />
            ) : null}
          </div>

          {/* Orbiting dots */}
          {variant === 'default' && (
            <>
              <div className="absolute -top-1 left-1/2 -translate-x-1/2 w-2 h-2 bg-palette-gold rounded-full animate-ping" />
              <div className="absolute top-1/2 -right-1 -translate-y-1/2 w-1.5 h-1.5 bg-blue-400 rounded-full animate-pulse delay-75" />
              <div className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-1 h-1 bg-purple-400 rounded-full animate-pulse delay-150" />
            </>
          )}
        </div>

        {/* Title */}
        <h3 className="text-2xl font-bold text-palette-navy mb-3 bg-gradient-to-r from-palette-navy to-gray-700 bg-clip-text text-transparent">
          {title}
        </h3>

        {/* Description */}
        <p className="text-palette-navy/70 text-base leading-relaxed mb-8 max-w-sm">
          {description}
        </p>

        {/* Action Button */}
        {action && (
          <Button
            onClick={action.onClick}
            className="bg-gradient-to-r from-palette-gold via-yellow-500 to-palette-gold hover:from-palette-gold/90 hover:via-yellow-400 hover:to-palette-gold/90 text-palette-navy font-semibold shadow-lg hover:shadow-xl transition-all duration-300 hover:scale-105 px-6 py-2.5"
          >
            {action.icon && <action.icon className="w-4 h-4 mr-2" />}
            {action.label}
            <Image
              src="/logo.svg"
              alt=""
              width={16}
              height={16}
              className="ml-2 opacity-80"
            />
          </Button>
        )}

        {/* Decorative ornament */}
        {variant === 'default' && (
          <div className="mt-8 w-24 h-1 bg-gradient-to-r from-transparent via-palette-gold to-transparent rounded-full opacity-60" />
        )}
      </div>
    </div>
  );
}

















