import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { getAllPosts } from '@/lib/blog';
import { generatePageMetadata } from '@/lib/seo';
import { BlogCard } from '@/components/blog/blog-card';

// Enable static generation for better performance
export const dynamic = 'force-static';
export const revalidate = 3600; // Revalidate every hour

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  
  const titles = {
    en: 'Social Media Marketing Blog - Antwork | AI Automation Insights',
    es: 'Blog de Marketing en Redes Sociales - Antwork | Insights de Automatización con IA',
  };
  
  return generatePageMetadata({
    locale,
    title: titles[locale as keyof typeof titles] || titles.en,
    description: 'Discover insights on social media automation, AI-powered content creation, and building in public. Learn best practices for managing multiple platforms, scheduling posts, and growing your online presence.',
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
  
  return (
    <main className="bg-[#222222] min-h-screen"><div className="pt-32 pb-20">
        <div className="container mx-auto px-4">
          {/* Header */}
          <div className="text-center mb-16">
            <h1 className="text-5xl font-black text-palette-cream mb-4">
              Blog
            </h1>
            <p className="text-xl text-palette-cream/70 max-w-2xl mx-auto">
              Thoughts on social media automation, AI, and building Antwork
            </p>
          </div>
          
          {/* Posts Grid */}
          {posts.length === 0 ? (
            <div className="text-center py-20">
              <p className="text-palette-cream/60">No posts yet. Check back soon!</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8 max-w-7xl mx-auto">
              {posts.map(post => (
                <BlogCard key={post.slug} post={post} locale={locale} />
              ))}
            </div>
          )}
        </div>
      </div></main>
  );
}

