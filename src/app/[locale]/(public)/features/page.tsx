import React from 'react';
import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { generatePageMetadata } from '@/lib/seo';
import { getMessages, createTranslator } from '@/lib/translations';
import { ArrowRight, Sparkles, Calendar, Zap, Bot } from 'lucide-react';
import { Link } from '@/i18n/routing';

export const revalidate = 3600;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params;
  setRequestLocale(locale);

  const messages = getMessages(locale);
  const t = createTranslator(messages, 'features');

  const isDev = process.env.NEXT_PUBLIC_ENV === 'dev' || process.env.NEXT_PUBLIC_ENV === 'stg' || process.env.NODE_ENV === 'development';

  return generatePageMetadata({
    locale,
    title: String(t('meta.title')),
    description: String(t('meta.description')),
    path: '/features',
    noIndex: isDev,
  });
}

export default async function FeaturesPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  const messages = getMessages(locale);
  const t = createTranslator(messages, 'features');

  const features = [
    {
      slug: 'brand-dna',
      icon: Sparkles,
      title: String(t('list.brandDna.title')),
      description: String(t('list.brandDna.description')),
    },
    {
      slug: 'ai-content',
      icon: Zap,
      title: String(t('list.aiContent.title')),
      description: String(t('list.aiContent.description')),
    },
    {
      slug: 'scheduling',
      icon: Calendar,
      title: String(t('list.scheduling.title')),
      description: String(t('list.scheduling.description')),
    },
    {
      slug: 'ai-agent',
      icon: Bot,
      title: String(t('list.aiAgent.title')),
      description: String(t('list.aiAgent.description')),
    }
  ];

  return (
    <main className="bg-[#0A0A0A] min-h-screen">
      {/* Hero */}
      <div className="pt-32 md:pt-40 pb-16 text-center">
        <div className="max-w-4xl mx-auto px-4 space-y-4">
          <span className="font-jetbrains text-xs font-semibold text-palette-orange tracking-[3px]">
            {'// FEATURES'}
          </span>
          <h1 className="text-4xl sm:text-5xl md:text-[48px] font-extrabold text-white leading-[1.15]">
            {String(t('hero.title'))}
          </h1>
          <p className="text-base text-[#777777] max-w-xl mx-auto">
            {String(t('hero.description'))}
          </p>
        </div>
      </div>

      {/* Features Grid */}
      <div className="max-w-5xl mx-auto px-4 sm:px-8 pb-24">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {features.map((feature) => {
            const Icon = feature.icon;
            return (
              <Link
                key={feature.slug}
                href={`/features/${feature.slug}` as '/features/brand-dna'}
                className="group flex flex-col gap-3.5 p-6 md:p-7 rounded-xl bg-[#141414] border border-[#222222] hover:border-[#333333] transition-colors"
              >
                <div className="w-11 h-11 rounded-[10px] bg-palette-orange/10 flex items-center justify-center">
                  <Icon className="w-[22px] h-[22px] text-palette-orange" />
                </div>
                <h3 className="text-xl font-bold text-white group-hover:text-palette-orange transition-colors">
                  {feature.title}
                </h3>
                <p className="text-sm text-[#777777] leading-relaxed">
                  {feature.description}
                </p>
                <div className="flex items-center gap-1.5 text-palette-orange text-[13px] font-semibold mt-1">
                  {t('learnMore')}
                  <ArrowRight className="w-3.5 h-3.5" />
                </div>
              </Link>
            );
          })}
        </div>
      </div>
    </main>
  );
}
