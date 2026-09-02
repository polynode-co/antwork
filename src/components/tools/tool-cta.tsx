'use client';

import React from 'react';
import { Link } from '@/i18n/routing';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { ArrowRight, Check, Sparkles } from 'lucide-react';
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
    if (pathname.includes('/font-generator')) return 'font-generator';
    if (pathname.includes('/image-size-guide')) return 'image-size-guide';
    if (pathname.includes('/username-checker')) return 'username-checker';
    if (pathname.includes('/best-time-to-post')) return 'best-time-to-post';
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

  // Every proof point here is checked against the code rather than aspirational:
  // the free allowance is FREE_ACCOUNT_ALLOWANCE = 2 and needs no card, posts are
  // uncapped on every plan (`postsPerCycle: null` throughout PLAN_LIMITS), and
  // eight platforms are wired. See src/lib/plan-limits.ts before editing these.
  const proof = tCta.raw('proof') as string[];

  return (
    <section className="bg-[#FDFCF9] px-4 pt-2 pb-16 md:pb-20">
      <div className="container mx-auto">
        <div className="bg-[#FFF1E8] border-[1.5px] border-[#1A1A1A] rounded shadow-[0px_3px_0px_0px_#525252] px-6 py-12 md:px-16 md:py-14 flex flex-col items-center gap-6 text-center">
          <p className="font-mono text-[11px] font-semibold tracking-[1.4px] text-[#8C857D] uppercase">
            {tCta('eyebrow')}
          </p>

          <div className="flex flex-col items-center gap-4">
            <h2 className="font-ibm-plex text-3xl md:text-[44px] font-bold text-[#1A1A1A] leading-[1.11] max-w-2xl">
              {title}
            </h2>
            <p className="text-base leading-[26px] text-[#555555] max-w-[620px]">
              {description}
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-center gap-3.5">
            <Link
              href={ctaLink}
              onClick={handleCTAClick}
              className="inline-flex items-center gap-2.5 bg-[#FF6D1F] text-white border-[1.5px] border-[#1A1A1A] rounded shadow-[0px_3px_0px_0px_#525252] px-6 py-3.5 font-semibold text-[15px] hover:bg-[#F05F12] transition-colors"
            >
              {resolvedCtaText}
              <ArrowRight className="w-4 h-4" aria-hidden />
            </Link>
            {/* `/features` is a redirect to this anchor — the /features index
                was retired with the solutions one. Linking the hop cost every
                tool page its only outbound edge. */}
            <Link
              href="/#features"
              className="inline-flex items-center bg-[#FDFCF9] text-[#1A1A1A] border-[1.5px] border-[#1A1A1A] rounded shadow-[0px_3px_0px_0px_#525252] px-6 py-3.5 font-semibold text-[15px] hover:bg-[#FAF7F1] transition-colors"
            >
              {tCta('learnMore')}
            </Link>
          </div>

          <div className="w-full max-w-[560px] h-px bg-[#D8D3C9]" aria-hidden />

          <ul className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2">
            {proof.map((point) => (
              <li key={point} className="flex items-center gap-[7px] text-[13px] text-[#555555]">
                <Check className="w-3.5 h-3.5 text-[#FF6D1F] shrink-0" aria-hidden />
                {point}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
