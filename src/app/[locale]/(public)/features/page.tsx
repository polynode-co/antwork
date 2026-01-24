import React from 'react';
import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { generatePageMetadata } from '@/lib/seo';
import { getMessages, createTranslator } from '@/lib/translations';
import { ArrowRight, Sparkles, Users, Calendar, Zap, Megaphone } from 'lucide-react';
import PageHero from '@/components/landing/page-hero';
import Link from 'next/link';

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

const Container = ({ children, className }: { children: React.ReactNode, className?: string }) => (
  <div className={`container mx-auto px-4 ${className || ''}`}>{children}</div>
);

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
      color: 'from-blue-600 to-blue-700'
    },
    {
      slug: 'ai-content',
      icon: Zap,
      title: String(t('list.aiContent.title')),
      description: String(t('list.aiContent.description')),
      color: 'from-purple-600 to-purple-700'
    },
    {
      slug: 'campaigns',
      icon: Megaphone,
      title: String(t('list.campaigns.title')),
      description: String(t('list.campaigns.description')),
      color: 'from-pink-600 to-pink-700'
    },
    {
      slug: 'scheduling',
      icon: Calendar,
      title: String(t('list.scheduling.title')),
      description: String(t('list.scheduling.description')),
      color: 'from-green-600 to-green-700'
    },
    {
      slug: 'collaboration',
      icon: Users,
      title: String(t('list.collaboration.title')),
      description: String(t('list.collaboration.description')),
      color: 'from-orange-600 to-orange-700'
    }
  ];

  return (
    <>
      <PageHero
        title={String(t('hero.title'))}
        description={String(t('hero.description'))}
      />

      {/* Features Grid */}
      <section className="py-24 md:py-32 bg-palette-dark-lighter">
        <Container>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-8 max-w-6xl mx-auto">
            {features.map((feature) => {
              const Icon = feature.icon;
              return (
                <Link
                  key={feature.slug}
                  href={`/features/${feature.slug}`}
                  className="group bg-palette-dark border border-palette-cream/10 rounded-2xl p-8 hover:border-palette-orange/30 transition-all duration-300 hover:shadow-xl hover:scale-[1.02] block"
                >
                  <div className="w-16 h-16 bg-palette-orange/10 rounded-xl flex items-center justify-center mb-6 group-hover:bg-palette-orange/20 transition-colors">
                    <Icon className="w-8 h-8 text-palette-orange" />
                  </div>

                  <h3 className="text-2xl font-bold text-palette-cream mb-4">
                    {feature.title}
                  </h3>
                  
                  <p className="text-palette-cream/70 mb-6">
                    {feature.description}
                  </p>

                  <div className="flex items-center gap-2 text-palette-orange font-semibold group-hover:gap-3 transition-all">
                    {t('learnMore')}
                    <ArrowRight className="w-4 h-4" />
                  </div>
                </Link>
              );
            })}
          </div>
        </Container>
      </section>
    </>
  );
}
