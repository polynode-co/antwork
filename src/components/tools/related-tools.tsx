import React from 'react';
import { Link } from '@/i18n/routing';
import { useTranslations } from 'next-intl';
import { Calculator, Type, Hash, Image as ImageIcon, Clock, ArrowRight, ArrowUpRight, Bold, Grid3x3, Lightbulb, ListOrdered, Tags } from 'lucide-react';
import { RelatedToolLink } from '@/components/tools/related-tool-link';
import { RELATED, type ToolSlug } from '@/components/tools/related-tools-map';

// A server component on purpose. It reads the title and description of every
// tool, so as a client component it pulled all nine `tools.<tool>` subtrees into
// every tool page's client messages (the `tools` namespace is ~117 KB). Only the
// click tracking needs the browser, and that lives in `RelatedToolLink`.

interface Tool {
  slug: string;
  title: string;
  description: string;
  icon: React.ElementType;
}

interface RelatedToolsProps {
  currentTool: ToolSlug;
}

interface ToolConfig {
  slug: ToolSlug;
  translationKey: string;
  icon: React.ElementType;
}

const toolConfigs: ToolConfig[] = [
  {
    slug: 'best-time-to-post',
    translationKey: 'bestTimeToPost',
    icon: Clock,
  },
  {
    slug: 'linkedin-text-formatter',
    translationKey: 'linkedinFormatter',
    icon: Bold,
  },
  {
    slug: 'post-ideas',
    translationKey: 'postIdeas',
    icon: Lightbulb,
  },
  {
    slug: 'hashtag-generator',
    translationKey: 'hashtagGenerator',
    icon: Tags,
  },
  {
    slug: 'instagram-grid-planner',
    translationKey: 'instagramGridPlanner',
    icon: Grid3x3,
  },
  {
    slug: 'thread-maker',
    translationKey: 'threadMaker',
    icon: ListOrdered,
  },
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

export default function RelatedTools({ currentTool }: RelatedToolsProps) {
  const t = useTranslations('tools.index.moreFreeTools');
  const tBest = useTranslations('tools.bestTimeToPost');
  const tEngagement = useTranslations('tools.engagementCalculator');
  const tCharacter = useTranslations('tools.characterCounter');
  const tFont = useTranslations('tools.fontGenerator');
  const tImage = useTranslations('tools.imageSizeGuide');
  const tLinkedin = useTranslations('tools.linkedinFormatter');
  const tIdeas = useTranslations('tools.postIdeas');
  const tGrid = useTranslations('tools.instagramGridPlanner');
  const tThread = useTranslations('tools.threadMaker');
  const tHashtag = useTranslations('tools.hashtagGenerator');

  const getToolTranslations = (translationKey: string) => {
    const translations: Record<string, typeof tEngagement> = {
      bestTimeToPost: tBest,
      engagementCalculator: tEngagement,
      characterCounter: tCharacter,
      fontGenerator: tFont,
      imageSizeGuide: tImage,
      linkedinFormatter: tLinkedin,
      postIdeas: tIdeas,
      instagramGridPlanner: tGrid,
      threadMaker: tThread,
      hashtagGenerator: tHashtag,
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

  const relatedTools = RELATED[currentTool].map(
    (slug) => allTools.find((tool) => tool.slug === slug)!,
  );

  return (
    <section className="bg-[#FAF7F1] border-t border-[#E5E2DC] px-4 py-16 md:py-20">
      <div className="container mx-auto">
        <div className="flex flex-wrap gap-6 items-end justify-between mb-7">
          <div>
            <p className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#8C857D] uppercase mb-2">
              {t('title')}
            </p>
            <h2 className="font-ibm-plex text-[26px] md:text-[30px] font-semibold tracking-[-0.6px] text-[#1A1A1A]">
              {t('subtitle')}
            </h2>
          </div>
          <Link
            href="/tools"
            className="inline-flex items-center gap-2 text-[#FF6D1F] font-semibold text-sm hover:gap-3 transition-all"
          >
            {t('viewAllTools')}
            <ArrowRight className="w-4 h-4" aria-hidden />
          </Link>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {relatedTools.map((tool) => {
            const Icon = tool.icon;
            return (
              <RelatedToolLink
                key={tool.slug}
                fromTool={currentTool}
                toTool={tool.slug}
                className="group flex flex-col gap-3 bg-[#FDFCF9] border-[1.5px] border-[#1A1A1A] rounded shadow-[0px_3px_0px_0px_#525252] p-5 hover:bg-[#FFF9F4] transition-colors"
              >
                <div className="flex items-start justify-between gap-3">
                  <span className="w-9 h-9 bg-[#FFF1E8] border border-[#F7D6C1] rounded flex items-center justify-center shrink-0">
                    <Icon className="w-[18px] h-[18px] text-[#FF6D1F]" aria-hidden />
                  </span>
                  <ArrowUpRight
                    className="w-3.5 h-3.5 text-[#8C857D] group-hover:text-[#FF6D1F] transition-colors mt-1"
                    aria-hidden
                  />
                </div>

                <h3 className="font-ibm-plex text-base font-semibold tracking-[-0.2px] text-[#1A1A1A]">
                  {tool.title}
                </h3>

                <p className="text-[13.5px] leading-[21px] text-[#555555]">
                  {tool.description}
                </p>
              </RelatedToolLink>
            );
          })}
        </div>
      </div>
    </section>
  );
}
