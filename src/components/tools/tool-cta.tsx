'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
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
  ctaText,
  ctaLink = "/login",
  variant = 'default'
}: ToolCTAProps) {
  const tCta = useTranslations('tools.cta');
  const resolvedCtaText = ctaText ?? tCta('tryAntwork');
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
      <section className="bg-[#FFF7F2] border-y border-[#F7D6C1]">
        <div className="container mx-auto px-4">
          <div className="flex flex-col md:flex-row items-center justify-between gap-4 py-4 max-w-6xl mx-auto">
            <div className="flex items-center gap-2.5">
              <Sparkles className="w-[18px] h-[18px] text-[#FF6D1F] shrink-0" />
              <p className="font-sans text-sm text-[#555555]">
                {description}
              </p>
            </div>
            <Link
              href={ctaLink}
              onClick={handleCTAClick}
              className="inline-flex items-center gap-2 bg-[#1A1A1A] text-[#FDFCF9] px-5 py-2 font-sans font-semibold text-[13px] hover:bg-[#FF6D1F] transition-colors shrink-0"
            >
              {resolvedCtaText}
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="bg-[#FAF7F1] border-t border-[#E5E2DC]">
      <div className="container mx-auto px-4">
        <div className="max-w-3xl mx-auto text-center py-16 md:py-24 flex flex-col items-center gap-5">
          <div className="flex items-center gap-2.5">
            <span className="w-6 h-px bg-[#FF6D1F]" />
            <span className="font-sans text-[11px] font-bold tracking-[0.25em] text-[#FF6D1F] uppercase">
              Get started
            </span>
          </div>
          <h2 className="font-playfair text-3xl md:text-[36px] font-semibold text-[#1A1A1A] tracking-[-0.02em] leading-[1.15]">
            {title}
          </h2>
          <p className="font-sans text-[15px] text-[#555555] max-w-lg leading-[1.6]">
            {description}
          </p>

          <div className="flex flex-col sm:flex-row items-center gap-3 mt-2">
            <Link
              href={ctaLink}
              onClick={handleCTAClick}
              className="inline-flex items-center gap-2 bg-[#1A1A1A] text-[#FDFCF9] px-7 py-3.5 font-sans font-semibold text-sm hover:bg-[#FF6D1F] transition-colors"
            >
              {resolvedCtaText}
              <ArrowRight className="w-4 h-4" />
            </Link>
            <Link
              href="/features"
              className="inline-flex items-center px-7 py-3.5 border border-[#E5E2DC] text-[#1A1A1A] font-sans text-sm hover:bg-[#F0EBE0] transition-colors"
            >
              {tCta('learnMore')}
            </Link>
          </div>

          <div className="flex items-center gap-1.5 text-[11px] font-sans text-[#777777]">
            <Sparkles className="w-3.5 h-3.5 text-[#FF6D1F]" />
            <span>{tCta('noCreditCard')}</span>
          </div>
        </div>
      </div>
    </section>
  );
}
