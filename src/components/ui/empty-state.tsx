'use client';

import React from 'react';
import { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

interface EmptyStateProps {
  icon?: LucideIcon;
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
  title,
  description,
  action,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center py-24 px-6',
        className
      )}
    >
      <div className="flex flex-col items-center max-w-sm text-center gap-6">
        {/* Icon */}
        {Icon && (
          <div className="w-12 h-12 rounded-xl bg-gray-100 border border-gray-200 flex items-center justify-center">
            <Icon className="w-5 h-5 text-gray-400 "strokeWidth={1.5} />
          </div>
        )}

        {/* Text */}
        <div className="space-y-2">
          <h3 className="text-base font-semibold text-gray-900">
            {title}
          </h3>
          <p className="text-sm text-gray-500 leading-relaxed">
            {description}
          </p>
        </div>

        {/* Action */}
        {action && (
          <button
            onClick={action.onClick}
            className="flex items-center gap-2 px-5 py-2.5 rounded-lg bg-palette-orange hover:bg-palette-orange/90 text-white text-sm font-semibold transition-colors"
          >
            {action.icon && <action.icon className="w-4 h-4" />}
            {action.label}
          </button>
        )}
      </div>
    </div>
  );
}
