import type { Metadata } from 'next';
import { generatePageMetadata } from '@/lib/seo';
import { IntlScope } from '@/i18n/intl-scope';

// Same reasoning as the sibling auth/finish layout: a 'use client' page with no
// metadata of its own would inherit the root `index: true`. This one must never
// be indexed for the additional reason that its whole purpose is to be reached
// by a link carrying a secret.
export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;

  const titles = {
    en: 'Reviewer Access - Antwork',
    es: 'Acceso de Revisor - Antwork',
  };

  const descriptions = {
    en: 'Sign in to the Antwork reviewer account.',
    es: 'Inicia sesión en la cuenta de revisor de Antwork.',
  };

  return generatePageMetadata({
    locale,
    title: titles[locale as keyof typeof titles] || titles.en,
    description: descriptions[locale as keyof typeof descriptions] || descriptions.en,
    path: '/auth/reviewer',
    noIndex: true,
  });
}

export default async function ReviewerAccessLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;

  const headings = {
    en: 'Reviewer access',
    es: 'Acceso de revisor',
  };

  return (
    <IntlScope scope="authReviewer" locale={locale}>
      <h1 className="sr-only">{headings[locale as keyof typeof headings] || headings.en}</h1>
      {children}
    </IntlScope>
  );
}
