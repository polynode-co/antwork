'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ArrowRight, Sparkles } from 'lucide-react';
import { trackCTAClick, type ToolName } from '@/lib/tool-analytics';

interface ToolCTAProps {
  title: string;
  description: string;
  ctaText?: string;
  ctaLink?: string;
  variant?: 'default' | 'compact';
}

export default function ToolCTA({
  title,
  description,
  ctaText = "Try Antwork Free",
  ctaLink = "/login",
  variant = 'default'
}: ToolCTAProps) {
  const pathname = usePathname();

  const getToolName = (): ToolName | null => {
    if (pathname.includes('/engagement-calculator')) return 'engagement-calculator';
    if (pathname.includes('/character-counter')) return 'character-counter';
    if (pathname.includes('/caption-generator')) return 'caption-generator';
    if (pathname.includes('/font-generator')) return 'font-generator';
    if (pathname.includes('/image-size-guide')) return 'image-size-guide';
    if (pathname.includes('/username-checker')) return 'username-checker';
    return null;
  };

  const toolName = getToolName();

  const handleCTAClick = () => {
    if (toolName) {
      trackCTAClick(toolName, variant === 'compact' ? 'top_banner' : 'bottom_cta');
    }
  };

  if (variant === 'compact') {
    return (
      <section className="bg-[#FF6D1F08] border-y border-palette-orange/20">
        <div className="container mx-auto px-4">
          <div className="flex flex-col md:flex-row items-center justify-between gap-4 py-4 max-w-6xl mx-auto">
            <div className="flex items-center gap-2.5">
              <Sparkles className="w-[18px] h-[18px] text-palette-orange shrink-0" />
              <p className="text-sm text-[#BBBBBB]">
                {description}
              </p>
            </div>
            <Link
              href={ctaLink}
              onClick={handleCTAClick}
              className="inline-flex items-center gap-2 bg-palette-orange text-[#0A0A0A] px-5 py-2 rounded-md font-semibold text-[13px] hover:bg-palette-orange/90 transition-colors shrink-0"
            >
              {ctaText}
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="bg-gradient-to-b from-[#FF6D1F10] to-[#0A0A0A]">
      <div className="container mx-auto px-4">
        <div className="max-w-3xl mx-auto text-center py-16 md:py-24 flex flex-col items-center gap-5">
          <h2 className="text-2xl md:text-[28px] font-bold text-white">
            {title}
          </h2>
          <p className="text-sm text-[#777777] max-w-lg">
            {description}
          </p>

          <div className="flex flex-col sm:flex-row items-center gap-3 mt-2">
            <Link
              href={ctaLink}
              onClick={handleCTAClick}
              className="inline-flex items-center gap-2 bg-palette-orange text-[#0A0A0A] px-7 py-3.5 rounded-lg font-semibold text-sm hover:bg-palette-orange/90 transition-colors"
            >
              {ctaText}
              <ArrowRight className="w-4 h-4" />
            </Link>
            <Link
              href="/features"
              className="inline-flex items-center px-7 py-3.5 rounded-lg border border-[#333333] text-white text-sm hover:bg-white/5 transition-colors"
            >
              Learn More
            </Link>
          </div>

          <div className="flex items-center gap-1.5 text-[11px] font-jetbrains text-[#555555]">
            <Sparkles className="w-3.5 h-3.5 text-palette-orange" />
            <span>No credit card required · Free plan available</span>
          </div>
        </div>
      </div>
    </section>
  );
}
