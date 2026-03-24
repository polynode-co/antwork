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
    <section className="border-t border-[#1a1a1a]">
      <div className="container mx-auto px-4">
        <div className="max-w-6xl mx-auto py-16 md:py-24 flex flex-col items-center gap-8">
          <span className="font-jetbrains text-xs font-semibold text-palette-orange tracking-[3px]">
            {`// ${t('title').toUpperCase()}`}
          </span>
          <h2 className="text-2xl md:text-[28px] font-bold text-white">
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
                  className="group flex flex-col gap-3 bg-[#141414] border border-[#222222] rounded-xl p-6 hover:border-[#333333] transition-all duration-300"
                >
                  <div className="w-10 h-10 bg-palette-orange/10 rounded-lg flex items-center justify-center group-hover:bg-palette-orange/20 transition-colors">
                    <Icon className="w-5 h-5 text-palette-orange" />
                  </div>

                  <h3 className="text-[15px] font-semibold text-white group-hover:text-palette-orange transition-colors">
                    {tool.title}
                  </h3>

                  <p className="text-[13px] text-[#777777] leading-relaxed">
                    {tool.description}
                  </p>
                </Link>
              );
            })}
          </div>

          <Link
            href="/tools"
            className="inline-flex items-center gap-2 text-palette-orange font-semibold text-sm hover:gap-3 transition-all"
          >
            {t('viewAllTools')}
            <span>→</span>
          </Link>
        </div>
      </div>
    </section>
  );
}
