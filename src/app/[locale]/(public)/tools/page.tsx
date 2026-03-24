import React from 'react';
import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { generatePageMetadata } from '@/lib/seo';
import { getMessages, createTranslator } from '@/lib/translations';
import Link from 'next/link';
import { Calculator, Type, Hash, Image as ImageIcon, Wand2, Zap, Gauge, Target } from 'lucide-react';
import ToolLayout from '@/components/tools/tool-layout';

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
    path: '/tools',
    noIndex: isDev,
  });
}

const toolConfigs = [
  {
    slug: 'engagement-calculator',
    translationKey: 'engagementCalculator',
    icon: Calculator,
    hasBadge: true,
  },
  {
    slug: 'character-counter',
    translationKey: 'characterCounter',
    icon: Hash,
    hasBadge: false,
  },
  {
    slug: 'caption-generator',
    translationKey: 'captionGenerator',
    icon: Wand2,
    hasBadge: true,
  },
  {
    slug: 'font-generator',
    translationKey: 'fontGenerator',
    icon: Type,
    hasBadge: false,
  },
  {
    slug: 'image-size-guide',
    translationKey: 'imageSizeGuide',
    icon: ImageIcon,
    hasBadge: false,
  },
];

export default async function ToolsPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  const messages = getMessages(locale);
  const t = createTranslator(messages, 'tools.index');
  const tWhyUse = createTranslator(messages, 'tools.index.whyUse');
  const tFeatures = createTranslator(messages, 'tools.index.whyUse.features');

  const tools = toolConfigs.map((config) => {
    const tTool = createTranslator(messages, `tools.${config.translationKey}`);
    return {
      ...config,
      title: tTool('title'),
      description: tTool('description'),
      badge: config.hasBadge ? tTool('badge') : undefined,
      searches: tTool('searches'),
    };
  });

  const heroLabel = locale === 'es' ? '// HERRAMIENTAS GRATIS' : '// FREE TOOLS';
  const gridLabel = locale === 'es' ? '// TODAS LAS HERRAMIENTAS' : '// ALL TOOLS';
  const toolCount = locale === 'es'
    ? `${tools.length} herramientas`
    : `${tools.length} tools`;

  return (
    <ToolLayout>
      {/* Hero */}
      <section className="flex flex-col items-center text-center pt-32 md:pt-40 pb-16 px-4">
        <span className="font-jetbrains text-xs font-semibold text-palette-orange tracking-[3px] mb-4">
          {heroLabel}
        </span>
        <h1 className="text-4xl sm:text-5xl md:text-[48px] font-bold text-white leading-tight mb-4">
          {t('hero.title')}
        </h1>
        <p className="text-base text-[#777777] max-w-xl leading-relaxed">
          {t('hero.description')}
        </p>
      </section>

      {/* Tools Grid */}
      <section className="pb-20 px-4">
        <div className="max-w-6xl mx-auto">
          <div className="flex items-center justify-between mb-8">
            <span className="font-jetbrains text-xs font-semibold text-palette-orange tracking-[3px]">
              {gridLabel}
            </span>
            <span className="font-jetbrains text-xs text-[#555555]">
              {toolCount}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {tools.map((tool) => {
              const Icon = tool.icon;
              return (
                <Link
                  key={tool.slug}
                  href={`/tools/${tool.slug}`}
                  className="group flex flex-col gap-4 bg-[#141414] border border-[#222222] rounded-xl p-6 hover:border-[#333333] transition-all duration-300"
                >
                  {tool.badge && (
                    <span className="self-start font-jetbrains text-[10px] font-semibold px-2 py-0.5 bg-palette-orange/10 text-palette-orange rounded">
                      {tool.badge}
                    </span>
                  )}

                  <div className="w-12 h-12 bg-palette-orange/10 rounded-lg flex items-center justify-center group-hover:bg-palette-orange/20 transition-colors">
                    <Icon className="w-6 h-6 text-palette-orange" />
                  </div>

                  <h3 className="text-[17px] font-bold text-white group-hover:text-palette-orange transition-colors">
                    {tool.title}
                  </h3>

                  <p className="text-[13px] text-[#777777] leading-relaxed">
                    {tool.description}
                  </p>

                  <div className="flex items-center justify-between text-[11px] mt-auto pt-2">
                    <span className="font-jetbrains text-[#555555]">{tool.searches} {t('searches')}</span>
                    <span className="text-palette-orange group-hover:translate-x-1 transition-transform">→</span>
                  </div>
                </Link>
              );
            })}
          </div>
        </div>
      </section>

      {/* Why Use Our Tools */}
      <section className="border-t border-[#1a1a1a]">
        <div className="max-w-6xl mx-auto px-4 py-16 md:py-24 flex flex-col items-center gap-10">
          <div className="text-center flex flex-col items-center gap-4">
            <span className="font-jetbrains text-xs font-semibold text-palette-orange tracking-[3px]">
              {locale === 'es' ? '// POR QUÉ USARLAS' : '// WHY USE OUR TOOLS'}
            </span>
            <h2 className="text-2xl md:text-[32px] font-bold text-white">
              {tWhyUse('title')}
            </h2>
            <p className="text-[15px] text-[#777777] max-w-lg">
              {tWhyUse('subtitle')}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 w-full">
            <div className="flex flex-col items-center text-center gap-3 p-8 rounded-xl border border-[#222222]">
              <div className="w-12 h-12 bg-palette-orange/10 rounded-lg flex items-center justify-center">
                <Zap className="w-6 h-6 text-palette-orange" />
              </div>
              <h3 className="text-[17px] font-bold text-white">{tFeatures('alwaysFree.title')}</h3>
              <p className="text-[13px] text-[#777777] leading-relaxed">{tFeatures('alwaysFree.description')}</p>
            </div>

            <div className="flex flex-col items-center text-center gap-3 p-8 rounded-xl border border-[#222222]">
              <div className="w-12 h-12 bg-palette-orange/10 rounded-lg flex items-center justify-center">
                <Gauge className="w-6 h-6 text-palette-orange" />
              </div>
              <h3 className="text-[17px] font-bold text-white">{tFeatures('fastModern.title')}</h3>
              <p className="text-[13px] text-[#777777] leading-relaxed">{tFeatures('fastModern.description')}</p>
            </div>

            <div className="flex flex-col items-center text-center gap-3 p-8 rounded-xl border border-[#222222]">
              <div className="w-12 h-12 bg-palette-orange/10 rounded-lg flex items-center justify-center">
                <Target className="w-6 h-6 text-palette-orange" />
              </div>
              <h3 className="text-[17px] font-bold text-white">{tFeatures('multiPlatform.title')}</h3>
              <p className="text-[13px] text-[#777777] leading-relaxed">{tFeatures('multiPlatform.description')}</p>
            </div>
          </div>
        </div>
      </section>
    </ToolLayout>
  );
}
