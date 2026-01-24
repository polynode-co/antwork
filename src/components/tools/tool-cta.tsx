'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { ArrowRight, Sparkles } from 'lucide-react';
import { trackCTAClick, type ToolName } from '@/lib/tool-analytics';

interface ToolCTAProps {
  title: string;
  description: string;
  ctaText?: string;
  ctaLink?: string;
  variant?: 'default' | 'compact';
}

const Container = ({ children, className }: { children: React.ReactNode, className?: string }) => (
  <div className={`container mx-auto px-4 ${className || ''}`}>{children}</div>
);

export default function ToolCTA({ 
  title, 
  description, 
  ctaText = "Try Antwork Free",
  ctaLink = "/login",
  variant = 'default'
}: ToolCTAProps) {
  const pathname = usePathname();
  
  // Extract tool name from pathname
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
      <section className="py-8 bg-palette-orange/5 border-y border-palette-orange/20">
        <Container>
          <div className="flex flex-col md:flex-row items-center justify-between gap-6 max-w-6xl mx-auto">
            <div className="flex items-center gap-3">
              <Sparkles className="w-6 h-6 text-palette-orange" />
              <p className="text-palette-cream/80">
                {description}
              </p>
            </div>
            <Link href={ctaLink} onClick={handleCTAClick}>
              <Button 
                size="lg" 
                className="bg-palette-orange hover:bg-palette-orange/90 text-white font-semibold"
              >
                {ctaText}
                <ArrowRight className="ml-2 w-4 h-4" />
              </Button>
            </Link>
          </div>
        </Container>
      </section>
    );
  }

  return (
    <section className="py-16 md:py-24 bg-gradient-to-br from-palette-orange/10 via-palette-dark to-palette-dark">
      <Container>
        <div className="max-w-4xl mx-auto text-center space-y-8">
          <div className="space-y-4">
            <h2 className="text-3xl md:text-4xl font-bold text-palette-cream">
              {title}
            </h2>
            <p className="text-lg md:text-xl text-palette-cream/70 max-w-2xl mx-auto">
              {description}
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
            <Link href={ctaLink} onClick={handleCTAClick}>
              <Button 
                size="lg" 
                className="bg-palette-orange hover:bg-palette-orange/90 text-white font-semibold text-base px-8"
              >
                {ctaText}
                <ArrowRight className="ml-2 w-5 h-5" />
              </Button>
            </Link>
            <Link href="/features">
              <Button 
                size="lg" 
                variant="outline" 
                className="border-palette-cream/20 text-palette-cream hover:bg-palette-cream/10 text-base px-8"
              >
                Learn More
              </Button>
            </Link>
          </div>

          <div className="flex items-center justify-center gap-2 text-sm text-palette-cream/60">
            <Sparkles className="w-4 h-4 text-palette-orange" />
            <span>No credit card required • 7-day free trial</span>
          </div>
        </div>
      </Container>
    </section>
  );
}
