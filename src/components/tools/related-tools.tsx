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

const Container = ({ children, className }: { children: React.ReactNode, className?: string }) => (
  <div className={`container mx-auto px-4 ${className || ''}`}>{children}</div>
);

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
    <section className="py-16 md:py-24 bg-palette-dark">
      <Container>
        <div className="max-w-6xl mx-auto">
          <div className="text-center mb-12">
            <h2 className="text-3xl md:text-4xl font-bold text-palette-cream mb-4">
              {t('title')}
            </h2>
            <p className="text-lg text-palette-cream/70">
              {t('subtitle')}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {relatedTools.map((tool) => {
              const Icon = tool.icon;
              return (
                <Link
                  key={tool.slug}
                  href={`/tools/${tool.slug}`}
                  onClick={() => handleToolClick(tool.slug)}
                  className="group bg-palette-dark-lighter border border-palette-cream/10 rounded-xl p-6 hover:border-palette-orange/30 transition-all duration-300 hover:shadow-xl"
                >
                  <div className="w-12 h-12 bg-palette-orange/10 rounded-lg flex items-center justify-center mb-4 group-hover:bg-palette-orange/20 transition-colors">
                    <Icon className="w-6 h-6 text-palette-orange" />
                  </div>

                  <h3 className="text-xl font-bold text-palette-cream mb-2">
                    {tool.title}
                  </h3>
                  
                  <p className="text-sm text-palette-cream/70">
                    {tool.description}
                  </p>
                </Link>
              );
            })}
          </div>

          <div className="text-center mt-12">
            <Link 
              href="/tools" 
              className="inline-flex items-center gap-2 text-palette-orange font-semibold hover:gap-3 transition-all"
            >
              {t('viewAllTools')}
              <span className="text-lg">→</span>
            </Link>
          </div>
        </div>
      </Container>
    </section>
  );
}
