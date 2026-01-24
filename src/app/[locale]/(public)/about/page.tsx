import React from 'react';
import { Metadata } from 'next';
import Image from 'next/image';
import { setRequestLocale } from 'next-intl/server';
import { generatePageMetadata } from '@/lib/seo';
import { getMessages, createTranslator } from '@/lib/translations';
import { Button } from '@/components/ui/button';
import { Link } from '@/i18n/routing';
import { Linkedin, Mail, ArrowRight } from 'lucide-react';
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
  const t = createTranslator(messages, 'about');
  
  const isDev = process.env.NEXT_PUBLIC_ENV === 'dev' || process.env.NEXT_PUBLIC_ENV === 'stg' || process.env.NODE_ENV === 'development';
  
  return generatePageMetadata({
    locale,
    title: String(t('meta.title')),
    description: String(t('meta.description')),
    path: '/about',
    noIndex: isDev,
  });
}

const Container = ({ children, className }: { children: React.ReactNode, className?: string }) => (
  <div className={`container mx-auto px-4 ${className || ''}`}>{children}</div>
);

export default async function AboutPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  
  const messages = getMessages(locale);
  const t = createTranslator(messages, 'about');

  return (
    <>
      <PageHero
        title={String(t('hero.title'))}
        description={String(t('hero.description'))}
      />

      {/* Mission Section */}
      <section className="py-24 bg-palette-dark-lighter">
        <Container>
          <div className="max-w-4xl mx-auto">
            <h2 className="text-3xl sm:text-4xl md:text-5xl font-black text-palette-cream mb-8 text-center">
              {t('mission.title')}
            </h2>
            <p className="text-lg text-palette-cream/70 mb-6 leading-relaxed">
              {t('mission.paragraph1')}
            </p>
            <p className="text-lg text-palette-cream/70 leading-relaxed">
              {t('mission.paragraph2')}
            </p>
          </div>
        </Container>
      </section>

      {/* Founder Section */}
      <section className="py-24 bg-palette-dark">
        <Container>
          <div className="max-w-5xl mx-auto">
            <h2 className="text-3xl sm:text-4xl font-black text-palette-cream mb-12 text-center">
              {t('founder.title')}
            </h2>
            
            <div className="grid grid-cols-1 md:grid-cols-3 gap-8 items-start">
              {/* Founder Image */}
              <div className="md:col-span-1 flex justify-center">
                <div className="relative w-48 h-48 rounded-2xl overflow-hidden border-4 border-palette-cream/10">
                  <Image 
                    src="/profile.jpg" 
                    alt={String(t('founder.name'))}
                    width={192}
                    height={192}
                    className="object-cover w-full h-full"
                  />
                </div>
              </div>

              {/* Founder Info */}
              <div className="md:col-span-2">
                <h3 className="text-2xl font-bold text-palette-cream mb-2">
                  {t('founder.name')}
                </h3>
                <p className="text-lg text-palette-orange mb-6">
                  {t('founder.role')}
                </p>

                <div className="space-y-4 text-palette-cream/70 leading-relaxed">
                  <p>{t('founder.bio1')}</p>
                  <p>{t('founder.bio2')}</p>
                  <p>{t('founder.bio3')}</p>
                </div>

                {/* Social Links */}
                <div className="flex gap-4 mt-6">
                  <a 
                    href="https://www.linkedin.com/company/antworkx/" 
                    target="_blank" 
                    rel="noopener noreferrer"
                    className="flex items-center gap-2 px-4 py-2 bg-palette-cream/10 hover:bg-palette-cream/20 rounded-lg transition-colors text-palette-cream"
                  >
                    <Linkedin className="w-5 h-5" />
                    <span>LinkedIn</span>
                  </a>
                  <a 
                    href="mailto:hello@antwork.io"
                    className="flex items-center gap-2 px-4 py-2 bg-palette-cream/10 hover:bg-palette-cream/20 rounded-lg transition-colors text-palette-cream"
                  >
                    <Mail className="w-5 h-5" />
                    <span>Email</span>
                  </a>
                </div>
              </div>
            </div>
          </div>
        </Container>
      </section>

      {/* Values Section */}
      <section className="py-24 bg-palette-dark-lighter">
        <Container>
          <div className="max-w-5xl mx-auto">
            <h2 className="text-3xl sm:text-4xl font-black text-palette-cream mb-12 text-center">
              {t('values.title')}
            </h2>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
              <div className="bg-palette-dark border border-palette-cream/10 rounded-2xl p-8">
                <h3 className="text-xl font-bold text-palette-cream mb-4">
                  {t('values.value1.title')}
                </h3>
                <p className="text-palette-cream/70">
                  {t('values.value1.description')}
                </p>
              </div>

              <div className="bg-palette-dark border border-palette-cream/10 rounded-2xl p-8">
                <h3 className="text-xl font-bold text-palette-cream mb-4">
                  {t('values.value2.title')}
                </h3>
                <p className="text-palette-cream/70">
                  {t('values.value2.description')}
                </p>
              </div>

              <div className="bg-palette-dark border border-palette-cream/10 rounded-2xl p-8">
                <h3 className="text-xl font-bold text-palette-cream mb-4">
                  {t('values.value3.title')}
                </h3>
                <p className="text-palette-cream/70">
                  {t('values.value3.description')}
                </p>
              </div>

              <div className="bg-palette-dark border border-palette-cream/10 rounded-2xl p-8">
                <h3 className="text-xl font-bold text-palette-cream mb-4">
                  {t('values.value4.title')}
                </h3>
                <p className="text-palette-cream/70">
                  {t('values.value4.description')}
                </p>
              </div>
            </div>
          </div>
        </Container>
      </section>

      {/* Tech Stack Section */}
      <section className="py-24 bg-palette-dark">
        <Container>
          <div className="max-w-4xl mx-auto">
            <h2 className="text-3xl sm:text-4xl font-black text-palette-cream mb-8 text-center">
              {t('tech.title')}
            </h2>
            <p className="text-lg text-palette-cream/70 mb-8 text-center">
              {t('tech.description')}
            </p>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-6">
              {[
                { name: 'Google Cloud', detail: t('tech.stack.googleCloud') },
                { name: 'Gemini AI', detail: t('tech.stack.gemini') },
                { name: 'Firebase', detail: t('tech.stack.firebase') },
                { name: 'Next.js', detail: t('tech.stack.nextjs') },
                { name: 'Firestore', detail: t('tech.stack.firestore') },
                { name: 'Cloud Run', detail: t('tech.stack.cloudrun') },
                { name: 'Terraform', detail: t('tech.stack.terraform') },
                { name: 'TypeScript', detail: t('tech.stack.typescript') }
              ].map((tech, index) => (
                <div 
                  key={index}
                  className="bg-palette-dark-lighter border border-palette-cream/10 rounded-xl p-4 text-center hover:border-palette-orange/30 transition-all"
                >
                  <p className="text-palette-cream font-semibold mb-1">{tech.name}</p>
                  <p className="text-sm text-palette-cream/60">{tech.detail}</p>
                </div>
              ))}
            </div>
          </div>
        </Container>
      </section>

      {/* CTA Section */}
      <section className="py-24 bg-gradient-to-b from-palette-dark-lighter to-palette-dark">
        <Container>
          <div className="max-w-3xl mx-auto text-center">
            <h2 className="text-3xl sm:text-4xl md:text-5xl font-black text-palette-cream mb-6">
              {t('cta.title')}
            </h2>
            <p className="text-lg text-palette-cream/70 mb-8">
              {t('cta.description')}
            </p>
            <div className="flex flex-col sm:flex-row gap-4 justify-center">
              <Link href="/login">
                <Button
                  size="lg"
                  className="bg-gradient-to-r from-palette-orange to-palette-orange/80 hover:from-palette-orange/90 hover:to-palette-orange/70 text-white font-bold px-8 py-6 text-lg shadow-xl hover:shadow-2xl hover:scale-105 transition-all duration-300 rounded-xl"
                >
                  {t('cta.button')}
                  <ArrowRight className="w-5 h-5 ml-2" />
                </Button>
              </Link>
              <Link href="/contact">
                <Button
                  size="lg"
                  variant="outline"
                  className="border-2 border-palette-cream/20 hover:border-palette-cream/40 text-palette-cream font-bold px-8 py-6 text-lg hover:bg-palette-cream/5 transition-all duration-300 rounded-xl"
                >
                  {t('cta.contact')}
                </Button>
              </Link>
            </div>
          </div>
        </Container>
      </section>
    </>
  );
}
