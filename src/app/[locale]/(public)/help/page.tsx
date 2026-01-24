import React from 'react';
import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { generatePageMetadata } from '@/lib/seo';
import { getMessages, createTranslator } from '@/lib/translations';
import { Link } from '@/i18n/routing';
import { Book, FileText, Video, HelpCircle } from 'lucide-react';

export const revalidate = 3600;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params;
  setRequestLocale(locale);
  
  const messages = getMessages(locale);
  const t = createTranslator(messages, 'help');
  
  const isDev = process.env.NEXT_PUBLIC_ENV === 'dev' || process.env.NEXT_PUBLIC_ENV === 'stg' || process.env.NODE_ENV === 'development';
  
  return generatePageMetadata({
    locale,
    title: String(t('meta.title')),
    description: String(t('meta.description')),
    path: '/help',
    noIndex: isDev,
  });
}

const Container = ({ children, className }: { children: React.ReactNode, className?: string }) => (
  <div className={`container mx-auto px-4 ${className || ''}`}>{children}</div>
);

export default async function HelpPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  
  const messages = getMessages(locale);
  const t = createTranslator(messages, 'help');

  const resources = [
    {
      icon: Book,
      title: String(t('resources.guides.title')),
      description: String(t('resources.guides.description')),
      link: '/#faq'
    },
    {
      icon: FileText,
      title: String(t('resources.docs.title')),
      description: String(t('resources.docs.description')),
      link: '/blog'
    },
    {
      icon: Video,
      title: String(t('resources.tutorials.title')),
      description: String(t('resources.tutorials.description')),
      link: '/'
    },
    {
      icon: HelpCircle,
      title: String(t('resources.support.title')),
      description: String(t('resources.support.description')),
      link: '/contact'
    }
  ];

  return (
    <>
      {/* Hero Section */}
      <section className="min-h-[50vh] flex flex-col items-center justify-center text-center pt-32 md:pt-40 pb-20 bg-palette-dark relative overflow-hidden">
        <div className="absolute inset-0 pointer-events-none">
          <div className="absolute top-20 left-10 w-72 h-72 bg-palette-blue/10 rounded-full blur-3xl animate-pulse"></div>
          <div className="absolute bottom-20 right-10 w-96 h-96 bg-palette-blue/10 rounded-full blur-3xl animate-pulse delay-1000"></div>
        </div>

        <Container className="relative z-10">
          <div className="flex flex-col items-center gap-6 max-w-4xl mx-auto">
            <h1 className="text-4xl sm:text-5xl md:text-6xl font-black text-palette-cream leading-tight">
              {t('hero.title')}
            </h1>
            
            <p className="text-lg md:text-xl text-palette-cream/70 max-w-2xl">
              {t('hero.description')}
            </p>
          </div>
        </Container>
      </section>

      {/* Resources Grid */}
      <section className="py-24 bg-palette-dark-lighter">
        <Container>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-8 max-w-5xl mx-auto">
            {resources.map((resource, index) => {
              const Icon = resource.icon;
              return (
                <Link
                  key={index}
                  href={resource.link}
                  className="group bg-palette-dark border border-palette-cream/10 rounded-2xl p-8 hover:border-palette-orange/30 transition-all duration-300 hover:shadow-xl"
                >
                  <div className="w-16 h-16 bg-palette-orange/10 rounded-xl flex items-center justify-center mb-6 group-hover:bg-palette-orange/20 transition-colors">
                    <Icon className="w-8 h-8 text-palette-orange" />
                  </div>

                  <h3 className="text-2xl font-bold text-palette-cream mb-4 group-hover:text-palette-orange transition-colors">
                    {resource.title}
                  </h3>
                  
                  <p className="text-palette-cream/70">
                    {resource.description}
                  </p>
                </Link>
              );
            })}
          </div>
        </Container>
      </section>
    </>
  );
}
