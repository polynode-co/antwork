import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { getAllPosts } from '@/lib/blog';
import { generatePageMetadata } from '@/lib/seo';
import { BlogListing } from '@/components/blog/blog-listing';

// Use ISR for caching with dynamic rendering for locale headers
export const revalidate = 3600; // Cache for 1 hour with on-demand revalidation

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;

  const titles = {
    en: 'Social Media Marketing Blog | Antwork',
    es: 'Blog de Marketing en Redes Sociales | Antwork',
  };

  const descriptions = {
    en: 'Insights on AI agents, API architecture, and scaling content across social media platforms. Learn how to automate and grow your brand.',
    es: 'Artículos sobre agentes de IA, arquitectura de APIs y escalado de contenido en redes sociales. Aprende a automatizar y hacer crecer tu marca.',
  };

  return generatePageMetadata({
    locale,
    title: titles[locale as keyof typeof titles] || titles.en,
    description: descriptions[locale as keyof typeof descriptions] || descriptions.en,
    path: '/blog',
  });
}

export default async function BlogPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  const posts = await getAllPosts(locale);

  return <BlogListing posts={posts} />;
}
