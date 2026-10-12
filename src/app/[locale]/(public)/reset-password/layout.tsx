import type { Metadata } from 'next';
import { generatePageMetadata } from '@/lib/seo';
import { IntlScope } from '@/i18n/intl-scope';

// The page itself is a 'use client' component with no metadata of its own, so
// it inherited the root `index: true` and was serving `index, follow` on every
// locale. `robots.txt` had `Disallow: /reset-password`, but that pattern is
// anchored at the root and never matched `/en/...` or `/es/...`, so the
// localized copies were crawlable and indexable. Same fix as auth/finish.
export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;

  const titles = {
    en: 'Reset Password - Antwork',
    es: 'Restablecer Contraseña - Antwork',
  };

  const descriptions = {
    en: 'Reset the password for your Antwork account.',
    es: 'Restablece la contraseña de tu cuenta de Antwork.',
  };

  return generatePageMetadata({
    locale,
    title: titles[locale as keyof typeof titles] || titles.en,
    description: descriptions[locale as keyof typeof descriptions] || descriptions.en,
    path: '/reset-password',
    noIndex: true,
  });
}

export default async function ResetPasswordLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;

  const headings = {
    en: 'Reset your password',
    es: 'Restablece tu contraseña',
  };

  return (
    <IntlScope scope="resetPassword" locale={locale}>
      <h1 className="sr-only">{headings[locale as keyof typeof headings] || headings.en}</h1>
      {children}
    </IntlScope>
  );
}
