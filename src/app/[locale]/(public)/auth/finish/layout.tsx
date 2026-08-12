import { Metadata } from 'next';
import { generatePageMetadata } from '@/lib/seo';

// The page itself is a 'use client' component with no metadata of its own, so
// without this layout it inherited the root `index: true` and shipped to
// crawlers with an empty <title>, no H1, no description and no OG tags. It is
// the magic-link landing step — never a search result.
export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;

  const titles = {
    en: 'Signing You In - Antwork',
    es: 'Iniciando Sesión - Antwork',
  };

  const descriptions = {
    en: 'Completing your Antwork sign-in.',
    es: 'Completando tu inicio de sesión en Antwork.',
  };

  return generatePageMetadata({
    locale,
    title: titles[locale as keyof typeof titles] || titles.en,
    description: descriptions[locale as keyof typeof descriptions] || descriptions.en,
    path: '/auth/finish',
    noIndex: true,
  });
}

export default async function AuthFinishLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;

  const headings = {
    en: 'Signing you in',
    es: 'Iniciando sesión',
  };

  return (
    <>
      <h1 className="sr-only">{headings[locale as keyof typeof headings] || headings.en}</h1>
      {children}
    </>
  );
}
