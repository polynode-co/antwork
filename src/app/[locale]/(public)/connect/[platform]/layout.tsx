import type { Metadata } from 'next';
import { generatePageMetadata } from '@/lib/seo';
import { IntlScope } from '@/i18n/intl-scope';

// Reached only through a connect link an AI assistant hands out, which carries
// a short-lived signed token: never indexed.
export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string; platform: string }>;
}): Promise<Metadata> {
  const { locale, platform } = await params;
  const titles = { en: 'Connect an account - Antwork', es: 'Conectar una cuenta - Antwork' };
  const descriptions = {
    en: 'Continue connecting your social account to Antwork.',
    es: 'Continúa conectando tu cuenta social a Antwork.',
  };
  return generatePageMetadata({
    locale,
    title: titles[locale as keyof typeof titles] || titles.en,
    description: descriptions[locale as keyof typeof descriptions] || descriptions.en,
    path: `/connect/${platform}`,
    noIndex: true,
  });
}

export default async function ConnectHandoffLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  return (
    <IntlScope scope="connectHandoff" locale={locale}>
      {children}
    </IntlScope>
  );
}
