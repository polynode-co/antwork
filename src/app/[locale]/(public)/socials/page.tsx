import React from 'react';
import { Metadata } from 'next';
import Image from 'next/image';
import { setRequestLocale } from 'next-intl/server';
import { generatePageMetadata } from '@/lib/seo';
import { getMessages, createTranslator } from '@/lib/translations';
import { Link } from '@/i18n/routing';
import { ArrowRight } from 'lucide-react';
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
  const t = createTranslator(messages, 'publicSocials');
  
  const isDev = process.env.NEXT_PUBLIC_ENV === 'dev' || process.env.NEXT_PUBLIC_ENV === 'stg' || process.env.NODE_ENV === 'development';
  
  return generatePageMetadata({
    locale,
    title: String(t('meta.title')),
    description: String(t('meta.description')),
    path: '/socials',
    noIndex: isDev,
  });
}

const Container = ({ children, className }: { children: React.ReactNode, className?: string }) => (
  <div className={`container mx-auto px-4 ${className || ''}`}>{children}</div>
);

export default async function SocialsPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  
  const messages = getMessages(locale);
  const t = createTranslator(messages, 'publicSocials');

  const platforms = [
    {
      name: 'LinkedIn',
      slug: 'linkedin',
      icon: '/linkedin-logo.svg',
      description: String(t('list.linkedin')),
      color: 'from-blue-600 to-blue-700'
    },
    {
      name: 'Instagram',
      slug: 'instagram',
      icon: '/instagram-logo.svg',
      description: String(t('list.instagram')),
      color: 'from-pink-600 to-purple-600'
    },
    {
      name: 'X',
      slug: 'x',
      icon: '/x-logo.svg',
      description: String(t('list.x')),
      color: 'from-gray-800 to-gray-900'
    },
    {
      name: 'Facebook',
      slug: 'facebook',
      icon: '/facebook-logo.svg',
      description: String(t('list.facebook')),
      color: 'from-blue-500 to-blue-600'
    },
    {
      name: 'YouTube',
      slug: 'youtube',
      icon: '/youtube-logo.svg',
      description: String(t('list.youtube')),
      color: 'from-red-600 to-red-700'
    },
    {
      name: 'TikTok',
      slug: 'tiktok',
      icon: '/tiktok-logo.svg',
      description: String(t('list.tiktok')),
      color: 'from-gray-900 to-pink-600'
    },
    {
      name: 'Pinterest',
      slug: 'pinterest',
      icon: '/pinterest-logo.svg',
      description: String(t('list.pinterest')),
      color: 'from-red-500 to-red-600'
    },
    {
      name: 'Threads',
      slug: 'threads',
      icon: '/threads-logo.webp',
      description: String(t('list.threads')),
      color: 'from-gray-900 to-gray-800'
    }
  ];

  return (
    <>
      <PageHero
        title={String(t('hero.title'))}
        description={String(t('hero.description'))}
      >
        {/* Platform Icons Grid */}
        <div className="grid grid-cols-4 md:grid-cols-8 gap-4 mt-8">
          {platforms.map((platform) => (
            <div 
              key={platform.slug}
              className="w-16 h-16 flex items-center justify-center bg-palette-dark-lighter rounded-xl border border-palette-cream/10 hover:border-palette-cream/30 transition-all duration-300"
            >
              <Image 
                src={platform.icon} 
                alt={platform.name} 
                width={32} 
                height={32} 
                className="object-contain"
              />
            </div>
          ))}
        </div>
      </PageHero>

      {/* Platforms Grid */}
      <section className="py-24 md:py-32 bg-palette-dark-lighter">
        <Container>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8 max-w-7xl mx-auto">
            {platforms.map((platform) => (
              <Link
                key={platform.slug}
                href={`/socials/${platform.slug}`}
                className="group bg-palette-dark border border-palette-cream/10 rounded-2xl p-8 hover:border-palette-orange/30 transition-all duration-300 hover:shadow-xl hover:-translate-y-1"
              >
                <div className="flex items-start gap-4 mb-4">
                  <div className="w-16 h-16 flex items-center justify-center bg-palette-dark-lighter rounded-xl flex-shrink-0">
                    <Image 
                      src={platform.icon} 
                      alt={platform.name} 
                      width={40} 
                      height={40} 
                      className="object-contain"
                    />
                  </div>
                  <div className="flex-1">
                    <h3 className="text-2xl font-bold text-palette-cream mb-2 group-hover:text-palette-orange transition-colors">
                      {platform.name}
                    </h3>
                  </div>
                </div>
                
                <p className="text-palette-cream/70 mb-4 line-clamp-3">
                  {platform.description}
                </p>

                <div className="flex items-center gap-2 text-palette-orange font-semibold group-hover:gap-3 transition-all">
                  {String(t('learnMore'))}
                  <ArrowRight className="w-4 h-4" />
                </div>
              </Link>
            ))}
          </div>
        </Container>
      </section>

      {/* Features Section */}
      <section className="py-24 bg-palette-dark">
        <Container>
          <div className="max-w-4xl mx-auto text-center">
            <h2 className="text-3xl sm:text-4xl md:text-5xl font-black text-palette-cream mb-6">
              {String(t('features.title'))}
            </h2>
            <p className="text-lg text-palette-cream/70 mb-12">
              {String(t('features.description'))}
            </p>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-8 text-left">
              <div className="bg-palette-dark-lighter border border-palette-cream/10 rounded-2xl p-6">
                <h3 className="text-xl font-bold text-palette-cream mb-3">
                  {String(t('features.feature1.title'))}
                </h3>
                <p className="text-palette-cream/70">
                  {String(t('features.feature1.description'))}
                </p>
              </div>
              
              <div className="bg-palette-dark-lighter border border-palette-cream/10 rounded-2xl p-6">
                <h3 className="text-xl font-bold text-palette-cream mb-3">
                  {String(t('features.feature2.title'))}
                </h3>
                <p className="text-palette-cream/70">
                  {String(t('features.feature2.description'))}
                </p>
              </div>
              
              <div className="bg-palette-dark-lighter border border-palette-cream/10 rounded-2xl p-6">
                <h3 className="text-xl font-bold text-palette-cream mb-3">
                  {String(t('features.feature3.title'))}
                </h3>
                <p className="text-palette-cream/70">
                  {String(t('features.feature3.description'))}
                </p>
              </div>
            </div>
          </div>
        </Container>
      </section>
    </>
  );
}
