"use client";

import React from 'react';
import { motion } from 'framer-motion';
import { Loader2 } from 'lucide-react';

interface FeatureDemoWrapperProps {
  children: React.ReactNode;
  isLoading?: boolean;
  title?: string;
  description?: string;
  className?: string;
}

export function FeatureDemoWrapper({
  children,
  isLoading = false,
  title,
  description,
  className = '',
}: FeatureDemoWrapperProps) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5 }}
      className={`relative ${className}`}
    >
      {/* Demo Header */}
      {(title || description) && (
        <div className="mb-8 text-center">
          {title && (
            <h3 className="text-2xl md:text-3xl font-bold text-palette-cream mb-3">
              {title}
            </h3>
          )}
          {description && (
            <p className="text-palette-cream/70 max-w-2xl mx-auto">
              {description}
            </p>
          )}
        </div>
      )}

      {/* Demo Content */}
      <div className="relative">
        {isLoading && (
          <div className="absolute inset-0 bg-palette-dark/80 backdrop-blur-sm rounded-2xl flex items-center justify-center z-10">
            <div className="flex flex-col items-center gap-4">
              <Loader2 className="w-12 h-12 text-palette-orange animate-spin" />
              <p className="text-palette-cream/70 font-medium">Loading demo...</p>
            </div>
          </div>
        )}
        
        <div className={`transition-opacity duration-300 ${isLoading ? 'opacity-50' : 'opacity-100'}`}>
          {children}
        </div>
      </div>
    </motion.div>
  );
}
