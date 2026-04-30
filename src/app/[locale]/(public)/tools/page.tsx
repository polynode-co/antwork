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

  const heroLabel = locale === 'es' ? 'Herramientas gratis' : 'Free tools';
  const gridLabel = locale === 'es' ? 'Todas las herramientas' : 'All tools';
  const whyLabel = locale === 'es' ? 'Por qué usarlas' : 'Why use our tools';
  const toolCount = locale === 'es'
    ? `${tools.length} herramientas`
    : `${tools.length} tools`;

  return (
    <ToolLayout>
      {/* Hero */}
      <section className="flex flex-col items-center text-center pt-32 md:pt-40 pb-16 px-4">
        <div className="flex items-center gap-2.5 mb-5">
          <span className="w-6 h-px bg-[#FF6D1F]" />
          <span className="font-sans text-[11px] font-bold tracking-[0.25em] text-[#FF6D1F] uppercase">
            {heroLabel}
          </span>
        </div>
        <h1 className="font-playfair text-4xl sm:text-5xl md:text-[56px] font-semibold text-[#1A1A1A] tracking-[-0.02em] leading-[1.05] mb-5 max-w-3xl">
          {t('hero.title')}
        </h1>
        <p className="font-sans text-base text-[#555555] max-w-xl leading-[1.65]">
          {t('hero.description')}
        </p>
      </section>

      {/* Tools Grid */}
      <section className="pb-20 px-4">
        <div className="max-w-6xl mx-auto">
          <div className="flex items-center justify-between mb-8">
            <div className="flex items-center gap-2.5">
              <span className="w-6 h-px bg-[#FF6D1F]" />
              <span className="font-sans text-[11px] font-bold tracking-[0.25em] text-[#FF6D1F] uppercase">
                {gridLabel}
              </span>
            </div>
            <span className="font-sans text-[11px] text-[#777777]">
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
                  className="group flex flex-col gap-4 bg-[#FAF7F1] border border-[#E5E2DC] p-6 hover:border-[#FF6D1F] hover:bg-[#FDFCF9] transition-all duration-200"
                >
                  {tool.badge && (
                    <span className="self-start font-sans text-[10px] font-semibold px-2 py-0.5 bg-[#FF6D1F]/10 text-[#FF6D1F]">
                      {tool.badge}
                    </span>
                  )}

                  <div className="w-12 h-12 bg-[#FF6D1F]/10 flex items-center justify-center group-hover:bg-[#FF6D1F]/15 transition-colors">
                    <Icon className="w-6 h-6 text-[#FF6D1F]" />
                  </div>

                  <h3 className="font-sans text-[17px] font-semibold text-[#1A1A1A] group-hover:text-[#FF6D1F] transition-colors">
                    {tool.title}
                  </h3>

                  <p className="font-sans text-[13px] text-[#555555] leading-[1.6]">
                    {tool.description}
                  </p>

                  <div className="flex items-center justify-between text-[11px] mt-auto pt-2">
                    <span className="font-sans text-[#777777]">{tool.searches} {t('searches')}</span>
                    <span className="text-[#FF6D1F] group-hover:translate-x-1 transition-transform">→</span>
                  </div>
                </Link>
              );
            })}
          </div>
        </div>
      </section>

      {/* Why Use Our Tools */}
      <section className="border-t border-[#E5E2DC] bg-[#FAF7F1]">
        <div className="max-w-6xl mx-auto px-4 py-16 md:py-24 flex flex-col items-center gap-10">
          <div className="text-center flex flex-col items-center gap-4">
            <div className="flex items-center gap-2.5">
              <span className="w-6 h-px bg-[#FF6D1F]" />
              <span className="font-sans text-[11px] font-bold tracking-[0.25em] text-[#FF6D1F] uppercase">
                {whyLabel}
              </span>
            </div>
            <h2 className="font-playfair text-2xl md:text-[36px] font-semibold text-[#1A1A1A] tracking-[-0.02em]">
              {tWhyUse('title')}
            </h2>
            <p className="font-sans text-[15px] text-[#555555] max-w-lg leading-[1.6]">
              {tWhyUse('subtitle')}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 w-full">
            <div className="flex flex-col items-center text-center gap-3 p-8 bg-[#FDFCF9] border border-[#E5E2DC]">
              <div className="w-12 h-12 bg-[#FF6D1F]/10 flex items-center justify-center">
                <Zap className="w-6 h-6 text-[#FF6D1F]" />
              </div>
              <h3 className="font-sans text-[17px] font-semibold text-[#1A1A1A]">{tFeatures('alwaysFree.title')}</h3>
              <p className="font-sans text-[13px] text-[#555555] leading-[1.6]">{tFeatures('alwaysFree.description')}</p>
            </div>

            <div className="flex flex-col items-center text-center gap-3 p-8 bg-[#FDFCF9] border border-[#E5E2DC]">
              <div className="w-12 h-12 bg-[#FF6D1F]/10 flex items-center justify-center">
                <Gauge className="w-6 h-6 text-[#FF6D1F]" />
              </div>
              <h3 className="font-sans text-[17px] font-semibold text-[#1A1A1A]">{tFeatures('fastModern.title')}</h3>
              <p className="font-sans text-[13px] text-[#555555] leading-[1.6]">{tFeatures('fastModern.description')}</p>
            </div>

            <div className="flex flex-col items-center text-center gap-3 p-8 bg-[#FDFCF9] border border-[#E5E2DC]">
              <div className="w-12 h-12 bg-[#FF6D1F]/10 flex items-center justify-center">
                <Target className="w-6 h-6 text-[#FF6D1F]" />
              </div>
              <h3 className="font-sans text-[17px] font-semibold text-[#1A1A1A]">{tFeatures('multiPlatform.title')}</h3>
              <p className="font-sans text-[13px] text-[#555555] leading-[1.6]">{tFeatures('multiPlatform.description')}</p>
            </div>
          </div>
        </div>
      </section>
    </ToolLayout>
  );
}
