import React from 'react';
import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { generatePageMetadata, siteConfig, collectionPageStructuredData, breadcrumbStructuredData } from '@/lib/seo';
import { getMessages, createTranslator } from '@/lib/translations';
import { ArrowRight, Building2, Briefcase, Users, PenTool, Rocket } from 'lucide-react';
import { Link } from '@/i18n/routing';
import { LandingHeader } from '@/components/landing/ai-native/landing-header';
import { LandingFooter } from '@/components/landing/ai-native/landing-footer';
import { StructuredData } from '@/components/seo/structured-data';

export const revalidate = 3600;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params;
  setRequestLocale(locale);

  const messages = getMessages(locale);
  const t = createTranslator(messages, 'solutions.index');

  const isDev = process.env.NEXT_PUBLIC_ENV === 'dev' || process.env.NEXT_PUBLIC_ENV === 'stg' || process.env.NODE_ENV === 'development';

  return generatePageMetadata({
    locale,
    title: String(t('meta.title')),
    description: String(t('meta.description')),
    path: '/solutions',
    noIndex: isDev,
  });
}

export default async function SolutionsPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  const messages = getMessages(locale);
  const t = createTranslator(messages, 'solutions.index');
  const s = createTranslator(messages, 'solutions');

  const solutions = [
    { slug: 'agencies', key: 'agencies', icon: Building2 },
    { slug: 'businesses', key: 'businesses', icon: Briefcase },
    { slug: 'startups', key: 'startups', icon: Rocket },
    { slug: 'content-creators', key: 'contentCreators', icon: PenTool },
    { slug: 'community-managers', key: 'communityManagers', icon: Users },
  ].map(({ slug, key, icon }) => ({
    slug,
    icon,
    title: String(s(`${key}.audience`)),
    description: String(s(`${key}.description`)),
  }));

  const localePath = locale === 'es' ? '/es' : '';
  const pageUrl = `${siteConfig.url}${localePath}/solutions`;
  const schema = [
    breadcrumbStructuredData([
      { name: locale === 'es' ? 'Inicio' : 'Home', url: `${siteConfig.url}${localePath}` },
      { name: locale === 'es' ? 'Soluciones' : 'Solutions', url: pageUrl },
    ]),
    collectionPageStructuredData({
      name: String(t('meta.title')),
      description: String(t('meta.description')),
      url: pageUrl,
      items: solutions.map((solution) => ({
        name: solution.title,
        url: `${siteConfig.url}${localePath}/solutions/${solution.slug}`,
      })),
    }),
  ];

  return (
    <div className="bg-[#FDFCF9] text-[#1A1A1A] min-h-screen">
      <LandingHeader />

      <main>
        {/* Editorial hero */}
        <section className="px-6 md:px-12 lg:px-[72px] flex flex-col items-center gap-6 pt-20 md:pt-28 pb-12 md:pb-16">
          <h1 className="font-semibold text-[#1A1A1A] text-center text-[40px] sm:text-[56px] md:text-[68px] lg:text-[80px] leading-[1.04] tracking-[-0.025em] max-w-[1000px]">
            {String(t('hero.title'))}
          </h1>
          <p className="font-sans text-[#555555] text-center text-[15px] md:text-[17px] leading-[1.6] max-w-[640px]">
            {String(t('hero.description'))}
          </p>
        </section>

        {/* Solutions grid */}
        <section className="px-6 md:px-12 lg:px-[72px] pb-24 md:pb-28">
          <div className="max-w-[1100px] mx-auto grid grid-cols-1 md:grid-cols-2 gap-5">
            {solutions.map((solution) => {
              const Icon = solution.icon;
              return (
                <Link
                  key={solution.slug}
                  href={`/solutions/${solution.slug}` as never}
                  className="group flex flex-col gap-4 p-7 md:p-8 bg-[#FAF7F1] border border-[#E5E2DC] hover:border-[#FF6D1F] transition-colors"
                >
                  <div className="w-11 h-11 bg-[#FF6D1F]/10 flex items-center justify-center">
                    <Icon className="w-[22px] h-[22px] text-[#FF6D1F]" />
                  </div>
                  <h3 className="font-semibold text-[24px] md:text-[26px] tracking-[-0.012em] text-[#1A1A1A] group-hover:text-[#FF6D1F] transition-colors">
                    {solution.title}
                  </h3>
                  <p className="font-sans text-[14.5px] text-[#555555] leading-[1.65]">
                    {solution.description}
                  </p>
                  <div className="flex items-center gap-1.5 mt-1 font-sans text-[13px] font-semibold text-[#FF6D1F]">
                    {String(s('learnMore'))}
                    <ArrowRight className="w-3.5 h-3.5" />
                  </div>
                </Link>
              );
            })}
          </div>
        </section>
      </main>

      <LandingFooter />
      <StructuredData data={schema} />
    </div>
  );
}
