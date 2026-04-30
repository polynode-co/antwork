'use client';

import React from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { Calculator, Type, Hash, Image as ImageIcon, Wand2 } from 'lucide-react';
import { trackRelatedToolClick, type ToolName } from '@/lib/tool-analytics';

interface Tool {
  slug: string;
  title: string;
  description: string;
  icon: React.ElementType;
}

interface RelatedToolsProps {
  currentTool: string;
  maxTools?: number;
}

interface ToolConfig {
  slug: string;
  translationKey: string;
  icon: React.ElementType;
}

const toolConfigs: ToolConfig[] = [
  {
    slug: 'engagement-calculator',
    translationKey: 'engagementCalculator',
    icon: Calculator,
  },
  {
    slug: 'character-counter',
    translationKey: 'characterCounter',
    icon: Hash,
  },
  {
    slug: 'caption-generator',
    translationKey: 'captionGenerator',
    icon: Wand2,
  },
  {
    slug: 'font-generator',
    translationKey: 'fontGenerator',
    icon: Type,
  },
  {
    slug: 'image-size-guide',
    translationKey: 'imageSizeGuide',
    icon: ImageIcon,
  },
];

export default function RelatedTools({ currentTool, maxTools = 3 }: RelatedToolsProps) {
  const t = useTranslations('tools.index.moreFreeTools');
  const tEngagement = useTranslations('tools.engagementCalculator');
  const tCharacter = useTranslations('tools.characterCounter');
  const tCaption = useTranslations('tools.captionGenerator');
  const tFont = useTranslations('tools.fontGenerator');
  const tImage = useTranslations('tools.imageSizeGuide');

  const getToolTranslations = (translationKey: string) => {
    const translations: Record<string, typeof tEngagement> = {
      engagementCalculator: tEngagement,
      characterCounter: tCharacter,
      captionGenerator: tCaption,
      fontGenerator: tFont,
      imageSizeGuide: tImage,
    };
    return translations[translationKey];
  };

  const allTools: Tool[] = toolConfigs.map(config => {
    const toolT = getToolTranslations(config.translationKey);
    return {
      slug: config.slug,
      title: toolT('title'),
      description: toolT('description'),
      icon: config.icon,
    };
  });

  const relatedTools = allTools
    .filter(tool => tool.slug !== currentTool)
    .slice(0, maxTools);

  const handleToolClick = (toTool: string) => {
    trackRelatedToolClick(currentTool as ToolName, toTool as ToolName);
  };

  return (
    <section className="border-t border-[#E5E2DC]">
      <div className="container mx-auto px-4">
        <div className="max-w-6xl mx-auto py-16 md:py-24 flex flex-col items-center gap-8">
          <div className="flex items-center gap-2.5">
            <span className="w-6 h-px bg-[#FF6D1F]" />
            <span className="font-sans text-[11px] font-bold tracking-[0.25em] text-[#FF6D1F] uppercase">
              {t('title')}
            </span>
          </div>
          <h2 className="font-playfair text-2xl md:text-[32px] font-semibold text-[#1A1A1A] tracking-[-0.02em]">
            {t('subtitle')}
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5 w-full">
            {relatedTools.map((tool) => {
              const Icon = tool.icon;
              return (
                <Link
                  key={tool.slug}
                  href={`/tools/${tool.slug}`}
                  onClick={() => handleToolClick(tool.slug)}
                  className="group flex flex-col gap-3 bg-[#FAF7F1] border border-[#E5E2DC] p-6 hover:border-[#FF6D1F] hover:bg-[#FDFCF9] transition-all duration-200"
                >
                  <div className="w-10 h-10 bg-[#FF6D1F]/10 flex items-center justify-center group-hover:bg-[#FF6D1F]/15 transition-colors">
                    <Icon className="w-5 h-5 text-[#FF6D1F]" />
                  </div>

                  <h3 className="font-sans text-[15px] font-semibold text-[#1A1A1A] group-hover:text-[#FF6D1F] transition-colors">
                    {tool.title}
                  </h3>

                  <p className="font-sans text-[13px] text-[#555555] leading-[1.6]">
                    {tool.description}
                  </p>
                </Link>
              );
            })}
          </div>

          <Link
            href="/tools"
            className="inline-flex items-center gap-2 text-[#FF6D1F] font-sans font-semibold text-sm hover:gap-3 transition-all"
          >
            {t('viewAllTools')}
            <span>→</span>
          </Link>
        </div>
      </div>
    </section>
  );
}
