import React from 'react';
import Link from 'next/link';
import { setRequestLocale } from 'next-intl/server';
import { getTranslations } from 'next-intl/server';
import { BookOpen, Shield, ArrowRight } from 'lucide-react';
import { generatePageMetadata } from '@/lib/seo';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  
  return generatePageMetadata({
    locale,
    title: 'Documentation - Antwork',
    description: 'Complete documentation and guides for using Antwork platform.',
    path: '/docs',
  });
}

export default async function DocsPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  
  const t = await getTranslations('docs');

  return (
    <div className="flex flex-1 flex-col gap-4 p-4 md:p-6">
      <div className="space-y-6">
        {/* Hero Section */}
        <div className="space-y-2">
          <h1 className="text-3xl font-bold tracking-tight text-palette-cream">
            {t('title')}
          </h1>
          <p className="text-palette-cream/70">
            {t('description')}
          </p>
        </div>

        {/* Getting Started Section */}
        <div className="space-y-4">
          <h2 className="text-2xl font-semibold tracking-tight text-palette-cream">
            {t('gettingStarted.title')}
          </h2>
          <div className="space-y-3">
            <Link
              href={`/${locale === 'es' ? 'es/' : ''}docs/overview`}
              className="block p-4 rounded-lg border border-palette-cream/10 hover:border-palette-cream/20 hover:bg-palette-dark-lighter/50 transition-colors"
            >
              <div className="flex items-center gap-2 mb-2">
                <BookOpen className="h-5 w-5 text-primary" />
                <h3 className="font-semibold text-palette-cream">
                  {t('gettingStarted.overview')}
                </h3>
              </div>
              <p className="text-palette-cream/70 text-sm mb-3">
                {t('gettingStarted.overviewDescription')}
              </p>
              <span className="inline-flex items-center text-primary hover:underline text-sm">
                {locale === 'es' ? 'Leer más' : 'Read more'}
                <ArrowRight className="ml-2 h-4 w-4" />
              </span>
            </Link>
          </div>
        </div>

        {/* Technical Documentation Section */}
        <div className="space-y-4">
          <h2 className="text-2xl font-semibold tracking-tight text-palette-cream">
            {t('technical.title')}
          </h2>
          <div className="space-y-3">
            <Link
              href={`/${locale === 'es' ? 'es/' : ''}docs/domain-verification`}
              className="block p-4 rounded-lg border border-palette-cream/10 hover:border-palette-cream/20 hover:bg-palette-dark-lighter/50 transition-colors"
            >
              <div className="flex items-center gap-2 mb-2">
                <Shield className="h-5 w-5 text-primary" />
                <h3 className="font-semibold text-palette-cream">
                  {t('technical.domainVerification')}
                </h3>
              </div>
              <p className="text-palette-cream/70 text-sm mb-3">
                {t('technical.domainVerificationDescription')}
              </p>
              <span className="inline-flex items-center text-primary hover:underline text-sm">
                {locale === 'es' ? 'Leer más' : 'Read more'}
                <ArrowRight className="ml-2 h-4 w-4" />
              </span>
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
