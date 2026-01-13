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
    en: 'Sign in to your Antwork account to manage your AI-powered social media automation.',
    es: 'Inicia sesión en tu cuenta de Antwork para gestionar tu automatización de redes sociales con IA.',
  };
  
  return generatePageMetadata({
    locale,
    title: titles[locale as keyof typeof titles] || titles.en,
    description: descriptions[locale as keyof typeof descriptions] || descriptions.en,
    path: '/login',
    noIndex: true, // Login pages typically shouldn't be indexed
  });
}

export default function LoginLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
