import React from 'react';
import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { generatePageMetadata } from '@/lib/seo';
import { getMessages, createTranslator } from '@/lib/translations';
import Link from 'next/link';
import { Calculator, Type, Hash, Image as ImageIcon, Wand2 } from 'lucide-react';
import ToolLayout from '@/components/tools/tool-layout';
import ToolHero from '@/components/tools/tool-hero';
import { Container } from '@/components/tools/tool-layout';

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

  // Build tools array with translations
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

  return (
    <ToolLayout>
      <ToolHero
        title={t('hero.title')}
        description={t('hero.description')}
      />

      <section className="py-16 md:py-24 bg-palette-dark-lighter">
        <Container>
          <div className="max-w-6xl mx-auto">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {tools.map((tool) => {
                const Icon = tool.icon;
                return (
                  <Link
                    key={tool.slug}
                    href={`/tools/${tool.slug}`}
                    className="group bg-palette-dark border border-palette-cream/10 rounded-xl p-6 hover:border-palette-orange/30 transition-all duration-300 hover:shadow-xl"
                  >
                    {tool.badge && (
                      <span className="inline-block px-3 py-1 bg-palette-orange/10 text-palette-orange text-xs font-semibold rounded-full mb-4">
                        {tool.badge}
                      </span>
                    )}

                    <div className="w-12 h-12 bg-palette-orange/10 rounded-lg flex items-center justify-center mb-4 group-hover:bg-palette-orange/20 transition-colors">
                      <Icon className="w-6 h-6 text-palette-orange" />
                    </div>

                    <h3 className="text-xl font-bold text-palette-cream mb-2">
                      {tool.title}
                    </h3>
                    
                    <p className="text-sm text-palette-cream/70 mb-4">
                      {tool.description}
                    </p>

                    <div className="flex items-center justify-between text-xs text-palette-cream/50">
                      <span>{tool.searches} {t('searches')}</span>
                      <span className="text-palette-orange group-hover:translate-x-1 transition-transform">→</span>
                    </div>
                  </Link>
                );
              })}
            </div>
          </div>
        </Container>
      </section>

      {/* Why Use Our Tools */}
      <section className="py-16 md:py-24 bg-palette-dark">
        <Container>
          <div className="max-w-6xl mx-auto">
            <div className="text-center mb-12">
              <h2 className="text-3xl md:text-4xl font-bold text-palette-cream mb-4">
                {tWhyUse('title')}
              </h2>
              <p className="text-lg text-palette-cream/70 max-w-2xl mx-auto">
                {tWhyUse('subtitle')}
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
              <div className="text-center">
                <div className="w-16 h-16 bg-palette-orange/10 rounded-xl flex items-center justify-center mx-auto mb-4">
                  <span className="text-2xl">🚀</span>
                </div>
                <h3 className="text-xl font-bold text-palette-cream mb-2">{tFeatures('alwaysFree.title')}</h3>
                <p className="text-palette-cream/70">{tFeatures('alwaysFree.description')}</p>
              </div>

              <div className="text-center">
                <div className="w-16 h-16 bg-palette-orange/10 rounded-xl flex items-center justify-center mx-auto mb-4">
                  <span className="text-2xl">⚡</span>
                </div>
                <h3 className="text-xl font-bold text-palette-cream mb-2">{tFeatures('fastModern.title')}</h3>
                <p className="text-palette-cream/70">{tFeatures('fastModern.description')}</p>
              </div>

              <div className="text-center">
                <div className="w-16 h-16 bg-palette-orange/10 rounded-xl flex items-center justify-center mx-auto mb-4">
                  <span className="text-2xl">🎯</span>
                </div>
                <h3 className="text-xl font-bold text-palette-cream mb-2">{tFeatures('multiPlatform.title')}</h3>
                <p className="text-palette-cream/70">{tFeatures('multiPlatform.description')}</p>
              </div>
            </div>
          </div>
        </Container>
      </section>
    </ToolLayout>
  );
}
