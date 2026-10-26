import type { Metadata } from 'next';
import { generatePageMetadata } from '@/lib/seo';
import { IntlScope } from '@/i18n/intl-scope';
import { LandingFooter } from '@/components/landing/ai-native/landing-footer';
import { LandingHeader } from '@/components/landing/ai-native/landing-header';

// Metadata generation for data deletion request page
export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  
  const titles = {
    en: 'Data Deletion Request - Antwork',
    es: 'Solicitud de Eliminación de Datos - Antwork',
  };
  
  const descriptions = {
    en: 'Request deletion of your social media data from Antwork. Compliant with GDPR, CCPA, and platform requirements.',
    es: 'Solicita la eliminación de tus datos de redes sociales de Antwork. Conforme con GDPR, CCPA y requisitos de plataformas.',
  };
  
  return generatePageMetadata({
    locale,
    title: titles[locale as keyof typeof titles] || titles.en,
    description: descriptions[locale as keyof typeof descriptions] || descriptions.en,
    path: '/data-deletion-request',
    noIndex: false, // This page should be indexed for compliance discoverability
  });
}

export default async function DataDeletionRequestLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  
  const headings = {
    en: 'Data Deletion Request',
    es: 'Solicitud de Eliminación de Datos',
  };
  
  return (
    <IntlScope scope="dataDeletionRequest" locale={locale}>
      <h1 className="sr-only">{headings[locale as keyof typeof headings] || headings.en}</h1>
      {/* Header and footer here, not in the page: the page is a client component and they are server ones. */}
      <LandingHeader />
      {children}
      <LandingFooter />
    </IntlScope>
  );
}
