import React from 'react';
import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { generatePageMetadata } from '@/lib/seo';
import { getMessages, createTranslator } from '@/lib/translations';
import { ArrowRight, Sparkles, Calendar, Zap, Bot, BookOpen } from 'lucide-react';
import { Link } from '@/i18n/routing';
import { LandingHeader } from '@/components/landing/ai-native/landing-header';
import { LandingFooter } from '@/components/landing/ai-native/landing-footer';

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

  const isEs = locale === 'es';
  const features = [
    {
      slug: 'connect-your-ai',
      icon: Bot,
      title: isEs ? 'Conecta tu IA' : 'Connect your AI',
      description: isEs
        ? 'Instala Antwork dentro de Claude, ChatGPT, Cursor o cualquier IA con MCP. Tu IA habla con LinkedIn, X, Instagram y 5 más.'
        : 'Install Antwork inside Claude, ChatGPT, Cursor or any MCP-aware AI. Your AI talks to LinkedIn, X, Instagram and 5 more.',
    },
    {
      slug: 'brand-dna',
      icon: Sparkles,
      title: String(t('list.brandDna.title')),
      description: String(t('list.brandDna.description')),
    },
    {
      slug: 'voice-profiles',
      icon: BookOpen,
      title: isEs ? 'Voice profiles' : 'Voice profiles',
      description: isEs
        ? 'Una voz por cada cuenta conectada, aprendida desde sus posts existentes. Personal y corporativa nunca se mezclan.'
        : 'One voice per connected account, learned from that account\'s existing posts. Personal and corporate never mix.',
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
  ];

  return (
    <div className="bg-[#FDFCF9] text-[#1A1A1A] min-h-screen">
      <LandingHeader />

      <main>
        {/* Editorial hero */}
        <section className="px-6 md:px-12 lg:px-[72px] flex flex-col items-center gap-6 pt-20 md:pt-28 pb-12 md:pb-16">
          <div className="flex items-center gap-2.5">
            <span className="w-7 h-px bg-[#FF6D1F]" />
            <span className="font-sans text-[11px] font-bold tracking-[0.25em] text-[#FF6D1F]">
              FEATURES
            </span>
            <span className="w-7 h-px bg-[#FF6D1F]" />
          </div>
          <h1 className="font-playfair font-semibold text-[#1A1A1A] text-center text-[40px] sm:text-[56px] md:text-[68px] lg:text-[80px] leading-[1.04] tracking-[-0.025em] max-w-[1000px]">
            {String(t('hero.title'))}
          </h1>
          <p className="font-sans text-[#555555] text-center text-[15px] md:text-[17px] leading-[1.6] max-w-[640px]">
            {String(t('hero.description'))}
          </p>
        </section>

        {/* Features grid */}
        <section className="px-6 md:px-12 lg:px-[72px] pb-24 md:pb-28">
          <div className="max-w-[1100px] mx-auto grid grid-cols-1 md:grid-cols-2 gap-5">
            {features.map((feature) => {
              const Icon = feature.icon;
              return (
                <Link
                  key={feature.slug}
                  href={`/features/${feature.slug}` as never}
                  className="group flex flex-col gap-4 p-7 md:p-8 bg-[#FAF7F1] border border-[#E5E2DC] hover:border-[#FF6D1F] transition-colors"
                >
                  <div className="w-11 h-11 bg-[#FF6D1F]/10 flex items-center justify-center">
                    <Icon className="w-[22px] h-[22px] text-[#FF6D1F]" />
                  </div>
                  <h3 className="font-playfair font-semibold text-[24px] md:text-[26px] tracking-[-0.012em] text-[#1A1A1A] group-hover:text-[#FF6D1F] transition-colors">
                    {feature.title}
                  </h3>
                  <p className="font-sans text-[14.5px] text-[#555555] leading-[1.65]">
                    {feature.description}
                  </p>
                  <div className="flex items-center gap-1.5 mt-1 font-sans text-[13px] font-semibold text-[#FF6D1F]">
                    {t('learnMore')}
                    <ArrowRight className="w-3.5 h-3.5" />
                  </div>
                </Link>
              );
            })}
          </div>
        </section>
      </main>

      <LandingFooter />
    </div>
  );
}
