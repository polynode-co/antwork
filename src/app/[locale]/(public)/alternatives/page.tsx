import React from 'react';
import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { generatePageMetadata } from '@/lib/seo';
import { getMessages, createTranslator } from '@/lib/translations';
import { Link } from '@/i18n/routing';
import { Check, ArrowRight } from 'lucide-react';
import PageHero from '@/components/landing/page-hero';

export const revalidate = 3600;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params;
  setRequestLocale(locale);
  
  const messages = getMessages(locale);
  const t = createTranslator(messages, 'alternatives');
  
  const isDev = process.env.NEXT_PUBLIC_ENV === 'dev' || process.env.NEXT_PUBLIC_ENV === 'stg' || process.env.NODE_ENV === 'development';
  
  return generatePageMetadata({
    locale,
    title: String(t('meta.title')),
    description: String(t('meta.description')),
    path: '/alternatives',
    noIndex: isDev,
  });
}

const Container = ({ children, className }: { children: React.ReactNode, className?: string }) => (
  <div className={`container mx-auto px-4 ${className || ''}`}>{children}</div>
);

export default async function AlternativesPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  
  const messages = getMessages(locale);
  const t = createTranslator(messages, 'alternatives');

  const competitors = [
    {
      name: 'Buffer',
      description: String(t('competitors.buffer.description')),
      limitations: [
        String(t('competitors.buffer.limitation1')),
        String(t('competitors.buffer.limitation2')),
        String(t('competitors.buffer.limitation3'))
      ]
    },
    {
      name: 'Hootsuite',
      description: String(t('competitors.hootsuite.description')),
      limitations: [
        String(t('competitors.hootsuite.limitation1')),
        String(t('competitors.hootsuite.limitation2')),
        String(t('competitors.hootsuite.limitation3'))
      ]
    },
    {
      name: 'Later',
      description: String(t('competitors.later.description')),
      limitations: [
        String(t('competitors.later.limitation1')),
        String(t('competitors.later.limitation2')),
        String(t('competitors.later.limitation3'))
      ]
    },
    {
      name: 'Sprout Social',
      description: String(t('competitors.sprout.description')),
      limitations: [
        String(t('competitors.sprout.limitation1')),
        String(t('competitors.sprout.limitation2')),
        String(t('competitors.sprout.limitation3'))
      ]
    }
  ];

  const advantages = [
    {
      title: String(t('advantages.advantage1.title')),
      description: String(t('advantages.advantage1.description'))
    },
    {
      title: String(t('advantages.advantage2.title')),
      description: String(t('advantages.advantage2.description'))
    },
    {
      title: String(t('advantages.advantage3.title')),
      description: String(t('advantages.advantage3.description'))
    },
    {
      title: String(t('advantages.advantage4.title')),
      description: String(t('advantages.advantage4.description'))
    },
    {
      title: String(t('advantages.advantage5.title')),
      description: String(t('advantages.advantage5.description'))
    },
    {
      title: String(t('advantages.advantage6.title')),
      description: String(t('advantages.advantage6.description'))
    }
  ];

  return (
    <>
      <PageHero
        title={String(t('hero.title'))}
        description={String(t('hero.description'))}
      />

      {/* Competitors Overview */}
      <section className="py-24 bg-[#2a2a2a]">
        <Container>
          <div className="max-w-6xl mx-auto">
            <h2 className="text-3xl sm:text-4xl font-black text-palette-cream mb-12 text-center">
              {t('competitors.title')}
            </h2>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
              {competitors.map((competitor, index) => (
                <div 
                  key={index}
                  className="bg-[#222222] border border-palette-cream/10 rounded-2xl p-8"
                >
                  <h3 className="text-2xl font-bold text-palette-cream mb-4">
                    {competitor.name}
                  </h3>
                  <p className="text-palette-cream/70 mb-6">
                    {competitor.description}
                  </p>
                  <div className="space-y-2">
                    <p className="text-sm font-semibold text-palette-cream/60 mb-3">
                      {t('competitors.limitations')}
                    </p>
                    {competitor.limitations.map((limitation, idx) => (
                      <div key={idx} className="flex items-start gap-2 text-sm text-palette-cream/70">
                        <span className="text-red-400">×</span>
                        {limitation}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </Container>
      </section>

      {/* Antwork Advantages */}
      <section className="py-24 bg-[#222222]">
        <Container>
          <div className="max-w-6xl mx-auto">
            <h2 className="text-3xl sm:text-4xl font-black text-palette-cream mb-12 text-center">
              {t('advantages.title')}
            </h2>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
              {advantages.map((advantage, index) => (
                <div 
                  key={index}
                  className="bg-[#2a2a2a] border border-palette-cream/10 rounded-2xl p-8 hover:border-[#ff6d1f]/30 transition-all"
                >
                  <div className="w-12 h-12 bg-[#ff6d1f]/10 rounded-full flex items-center justify-center mb-4">
                    <Check className="w-6 h-6 text-[#ff6d1f]" />
                  </div>
                  <h3 className="text-xl font-bold text-palette-cream mb-3">
                    {advantage.title}
                  </h3>
                  <p className="text-palette-cream/70">
                    {advantage.description}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </Container>
      </section>

      {/* CTA Section */}
      <section className="py-24 bg-gradient-to-b from-[#2a2a2a] to-[#222222]">
        <Container>
          <div className="max-w-3xl mx-auto text-center">
            <h2 className="text-3xl sm:text-4xl md:text-5xl font-black text-palette-cream mb-6">
              {t('cta.title')}
            </h2>
            <p className="text-lg text-palette-cream/70 mb-8">
              {t('cta.description')}
            </p>
            <Link href="/login">
              <button className="bg-gradient-to-r from-[#ff6d1f] to-[#ff6d1f]/80 hover:from-[#ff6d1f]/90 hover:to-[#ff6d1f]/70 text-white font-bold px-8 py-6 text-lg shadow-xl hover:shadow-2xl hover:scale-105 transition-all duration-300 rounded-xl inline-flex items-center gap-2">
                {t('cta.button')}
                <ArrowRight className="w-5 h-5" />
              </button>
            </Link>
          </div>
        </Container>
      </section>
    </>
  );
}
