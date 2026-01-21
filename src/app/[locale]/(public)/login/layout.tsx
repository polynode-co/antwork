import type { Metadata } from 'next';
import { generatePageMetadata } from '@/lib/seo';

// Metadata generation for login page
export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  
  const titles = {
    en: 'Login - Antwork',
    es: 'Iniciar Sesión - Antwork',
  };
  
  const descriptions = {
    en: 'Sign in to your Antwork account to manage your AI-powered social media automation. Access your dashboard, schedule posts, and automate content across LinkedIn, X, Instagram, and more.',
    es: 'Inicia sesión en tu cuenta de Antwork para gestionar tu automatización de redes sociales con IA. Accede a tu panel, programa publicaciones y automatiza contenido en LinkedIn, X, Instagram y más.',
  };
  
  return generatePageMetadata({
    locale,
    title: titles[locale as keyof typeof titles] || titles.en,
    description: descriptions[locale as keyof typeof descriptions] || descriptions.en,
    path: '/login',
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
    es: 'Iniciar Sesión en Antwork',
  };
  
  return (
    <>
      <h1 className="sr-only">{headings[locale as keyof typeof headings] || headings.en}</h1>
      {children}
    </>
  );
}
