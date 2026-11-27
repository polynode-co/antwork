import React from 'react';
import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { generatePageMetadata } from '@/lib/seo';
import { getMessages, createTranslator } from '@/lib/translations';
import { Link } from '@/i18n/routing';
import {
  ArrowUpRight, Bold, Calculator, Clock, Gauge, Grid3x3, Hash, Image as ImageIcon, Lightbulb, ListOrdered, Tags, Target, Type, Zap,
} from 'lucide-react';
import ToolLayout from '@/components/tools/tool-layout';
import { ToolFooterAction } from '@/components/tools/tool-cta';
import { PLAN_COPY_VARS } from '@/lib/billing/plan-copy-vars';
import { PUBLIC_PLATFORMS } from '@/lib/platforms/gated';

export const revalidate = 3600;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params;
  setRequestLocale(locale);

  const isDev = process.env.NEXT_PUBLIC_ENV === 'dev' || process.env.NEXT_PUBLIC_ENV === 'stg' || process.env.NODE_ENV === 'development';

  const messages = getMessages(locale);
  const t = createTranslator(messages, 'tools.meta');

  return generatePageMetadata({
    locale,
    title: t('title'),
    description: t('description'),
    type: 'tool',
    path: '/tools',
    noIndex: isDev,
  });
}

/**
 * Card order is deliberate: the two tools with something to say first, then the
 * reference tools. It is not search volume — that used to be printed on each
 * card as "150K/mo searches", which is demand for the topic, not use of the
 * tool, and read to a visitor as a popularity claim we never measured.
 */
interface ToolConfig {
  slug: string;
  translationKey: string;
  icon: React.ElementType;
  /** Key under `tools.index.badges`: `updated` for a tool rebuilt on sourced
   *  data, `mostUsed` for the one the index features first. `new` marks a tool
   *  for its first weeks; drop it once the page has search history. */
  badgeKey?: 'updated' | 'mostUsed' | 'new';
}

const toolConfigs: ToolConfig[] = [
  { slug: 'best-time-to-post', translationKey: 'bestTimeToPost', icon: Clock, badgeKey: 'updated' },
  { slug: 'engagement-calculator', translationKey: 'engagementCalculator', icon: Calculator, badgeKey: 'mostUsed' },
  { slug: 'linkedin-text-formatter', translationKey: 'linkedinFormatter', icon: Bold, badgeKey: 'new' },
  { slug: 'post-ideas', translationKey: 'postIdeas', icon: Lightbulb, badgeKey: 'new' },
  { slug: 'hashtag-generator', translationKey: 'hashtagGenerator', icon: Tags, badgeKey: 'new' },
  { slug: 'instagram-grid-planner', translationKey: 'instagramGridPlanner', icon: Grid3x3, badgeKey: 'new' },
  { slug: 'thread-maker', translationKey: 'threadMaker', icon: ListOrdered, badgeKey: 'new' },
  { slug: 'font-generator', translationKey: 'fontGenerator', icon: Type },
  { slug: 'character-counter', translationKey: 'characterCounter', icon: Hash },
  { slug: 'image-size-guide', translationKey: 'imageSizeGuide', icon: ImageIcon },
];

const WHY_ICONS = [Zap, Gauge, Target];

export default async function ToolsPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  const messages = getMessages(locale);
  const t = createTranslator(messages, 'tools.index');
  const tJobs = createTranslator(messages, 'tools.index.jobs');
  const tWhyUse = createTranslator(messages, 'tools.index.whyUse');
  const tFeatures = createTranslator(messages, 'tools.index.whyUse.features');

  const tools = toolConfigs.map((config) => {
    const tTool = createTranslator(messages, `tools.${config.translationKey}`);
    return {
      ...config,
      title: tTool('title'),
      description: tTool('description'),
      badge: config.badgeKey ? t(`badges.${config.badgeKey}`) : undefined,
    };
  });

  const features = ['alwaysFree', 'fastModern', 'multiPlatform'] as const;

  return (
    <ToolLayout
      cta={{
        title: t('cta.title'),
        description: t('cta.description', PLAN_COPY_VARS),
        action: <ToolFooterAction label={t('cta.ctaText')} />,
      }}
    >
      {/* --------------------------------------------------------------- hero */}
      <section className="pt-32 md:pt-36 pb-12 px-4">
        <div className="container mx-auto">
          <div className="flex items-center gap-2 mb-5">
            <span className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#FF6D1F] uppercase">
              {t('eyebrow')}
            </span>
            <span className="w-[3px] h-[3px] rounded-full bg-[#D8D3C9]" aria-hidden />
            <span className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#8C857D] uppercase">
              {t('noSignup')}
            </span>
          </div>
          <h1 className="font-ibm-plex text-4xl sm:text-5xl xl:text-[56px] font-semibold text-[#1A1A1A] tracking-[-1.2px] leading-[1.06] max-w-3xl mb-5">
            {t('hero.title')}
          </h1>
          <p className="text-base leading-[26px] text-[#555555] max-w-2xl">
            {t('hero.description')}
          </p>
        </div>
      </section>

      {/* --------------------------------------------------------------- grid */}
      <section className="pb-16 px-4">
        <div className="container mx-auto">
          <div className="flex flex-wrap gap-6 items-end justify-between mb-6">
            <div>
              <p className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#8C857D] uppercase mb-2">
                {t('grid.eyebrow')}
              </p>
              <h2 className="font-ibm-plex text-[30px] font-semibold tracking-[-0.6px] text-[#1A1A1A]">
                {t('grid.title')}
              </h2>
            </div>
            <p className="font-mono text-[11px] tracking-[0.6px] text-[#777777]">
              {t('grid.count', { count: tools.length })}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {tools.map((tool) => {
              const Icon = tool.icon;
              return (
                <Link
                  key={tool.slug}
                  href={`/tools/${tool.slug}`}
                  className="group flex flex-col gap-3.5 bg-[#FDFCF9] border-[1.5px] border-[#1A1A1A] rounded shadow-[0px_3px_0px_0px_#525252] p-5 hover:bg-[#FFF9F4] transition-colors"
                >
                  <div className="flex items-start justify-between gap-3">
                    <span className="w-10 h-10 bg-[#FFF1E8] border border-[#F7D6C1] rounded flex items-center justify-center shrink-0">
                      <Icon className="w-5 h-5 text-[#FF6D1F]" aria-hidden />
                    </span>
                    <div className="flex items-center gap-2.5">
                      {tool.badge && (
                        <span className="font-mono text-[9px] font-semibold tracking-[1px] uppercase text-[#FF6D1F] bg-[#FFF1E8] border border-[#F7D6C1] rounded px-2 py-1">
                          {tool.badge}
                        </span>
                      )}
                      <ArrowUpRight
                        className="w-3.5 h-3.5 text-[#8C857D] group-hover:text-[#FF6D1F] transition-colors mt-1"
                        aria-hidden
                      />
                    </div>
                  </div>

                  <h3 className="font-ibm-plex text-[17px] font-semibold tracking-[-0.2px] text-[#1A1A1A]">
                    {tool.title}
                  </h3>

                  <p className="text-[13.5px] leading-[21px] text-[#555555]">
                    {tool.description}
                  </p>
                </Link>
              );
            })}
          </div>
        </div>
      </section>

      {/* --------------------------------------------------------------- jobs
          One problem and one answer per tool (#3509). The cards alone left the
          hub the thinnest page in the cluster, and a sentence about the job is
          what a searcher with that problem recognises. */}
      <section className="pb-16 px-4">
        <div className="container mx-auto">
          <p className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#8C857D] uppercase mb-2">
            {tJobs('eyebrow')}
          </p>
          <h2 className="font-ibm-plex text-[30px] font-semibold tracking-[-0.6px] text-[#1A1A1A] mb-2">
            {tJobs('title')}
          </h2>
          <p className="text-[15px] leading-[25px] text-[#555555] max-w-2xl mb-7">
            {tJobs('subtitle')}
          </p>

          <dl className="grid grid-cols-1 md:grid-cols-2 gap-x-12 border-t border-[#D8D3C9]">
            {tools.map((tool) => (
              <div key={tool.slug} className="py-5 border-b border-[#D8D3C9]">
                <dt className="font-ibm-plex text-[17px] font-semibold tracking-[-0.2px] text-[#1A1A1A] mb-1.5">
                  {tJobs(`items.${tool.translationKey}.problem`)}
                </dt>
                <dd className="text-[14px] leading-[22px] text-[#555555]">
                  {tJobs(`items.${tool.translationKey}.answer`)}{' '}
                  <Link
                    href={`/tools/${tool.slug}`}
                    className="font-semibold text-[#1A1A1A] underline underline-offset-4 decoration-[#FF6D1F] hover:text-[#FF6D1F]"
                  >
                    {tJobs('open', { tool: tool.title })}
                  </Link>
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {/* ------------------------------------------------------------ why use */}
      <section className="py-16 px-4 bg-[#FAF7F1] border-y border-[#E5E2DC]">
        <div className="container mx-auto">
          <p className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#8C857D] uppercase mb-2">
            {t('whyEyebrow')}
          </p>
          <h2 className="font-ibm-plex text-[30px] font-semibold tracking-[-0.6px] text-[#1A1A1A] mb-2">
            {tWhyUse('title')}
          </h2>
          <p className="text-[15px] leading-[25px] text-[#555555] max-w-2xl mb-7">
            {tWhyUse('subtitle')}
          </p>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {features.map((key, idx) => {
              const Icon = WHY_ICONS[idx];
              return (
                <div
                  key={key}
                  className="flex flex-col gap-3 bg-[#FDFCF9] border border-[#D8D3C9] rounded p-5"
                >
                  <span className="w-9 h-9 bg-[#FFF1E8] border border-[#F7D6C1] rounded flex items-center justify-center">
                    <Icon className="w-[18px] h-[18px] text-[#FF6D1F]" aria-hidden />
                  </span>
                  <h3 className="font-ibm-plex text-base font-semibold tracking-[-0.2px] text-[#1A1A1A]">
                    {tFeatures(`${key}.title`)}
                  </h3>
                  <p className="text-[13.5px] leading-[21px] text-[#555555]">
                    {tFeatures(`${key}.description`, { count: PUBLIC_PLATFORMS.length })}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

    </ToolLayout>
  );
}
