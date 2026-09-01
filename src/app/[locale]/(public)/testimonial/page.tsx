import React from 'react';
import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { generatePageMetadata } from '@/lib/seo';
import { getMessages, createTranslator } from '@/lib/translations';
import { TestimonialForm } from '@/components/testimonial/testimonial-form';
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
  const t = createTranslator(messages, 'testimonialForm');

  return generatePageMetadata({
    locale,
    title: String(t('meta.title')),
    description: String(t('meta.description')),
    path: '/testimonial',
    // A form we send people to directly, not a page that should rank or
    // compete with the landing page for the same terms.
    noIndex: true,
  });
}

export default async function TestimonialPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params;

  setRequestLocale(locale);

  return (
    <div className="bg-[#FDFCF9] text-[#1A1A1A] min-h-screen">
      <LandingHeader />
      <TestimonialForm />
      <LandingFooter />
    </div>
  );
}
