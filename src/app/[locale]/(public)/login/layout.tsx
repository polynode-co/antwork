import type { Metadata } from 'next';
import { generatePageMetadata } from '@/lib/seo';
import { IntlScope } from '@/i18n/intl-scope';

// Metadata generation for login page
export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  
  const titles = {
    en: 'Login - Antwork',
    es: 'Iniciar sesión - Antwork',
  };
  
  const descriptions = {
    en: 'Sign in to your Antwork account. Access your dashboard, schedule posts, and automate AI-powered content across LinkedIn, X, Instagram, and more.',
    es: 'Inicia sesión en tu cuenta de Antwork. Accede a tu panel, programa publicaciones y automatiza contenido con IA en LinkedIn, X, Instagram y más.',
  };
  
  return generatePageMetadata({
    locale,
    title: titles[locale as keyof typeof titles] || titles.en,
    description: descriptions[locale as keyof typeof descriptions] || descriptions.en,
    path: '/login',
    // Sign-in form, not a landing page: 10 words of crawlable content, no
    // outgoing links, nothing to rank for. Kept out of the index alongside the
    // other auth surfaces (/reset-password, /verify-email, /oauth/consent).
    noIndex: true,
  });
}

export default async function LoginLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  
  const headings = {
    en: 'Login to Antwork',
    es: 'Iniciar sesión en Antwork',
  };
  
  return (
    <IntlScope scope="login" locale={locale}>
      <h1 className="sr-only">{headings[locale as keyof typeof headings] || headings.en}</h1>
      {children}
    </IntlScope>
  );
}
