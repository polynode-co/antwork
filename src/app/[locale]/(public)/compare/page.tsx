import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { getAllComparePosts } from '@/lib/compare';
import { generatePageMetadata } from '@/lib/seo';
import { CompareCard } from '@/components/compare/compare-card';

export const revalidate = 3600;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;

  const titles = {
    en: 'Antwork vs Competitors | Comparison Articles',
    es: 'Antwork vs Competidores | Artículos Comparativos',
  };

  const descriptions = {
    en: 'Detailed comparisons between Antwork and other social media management tools. Find out which platform is right for you.',
    es: 'Comparaciones detalladas entre Antwork y otras herramientas de gestión de redes sociales. Descubre qué plataforma es la adecuada para ti.',
  };

  return generatePageMetadata({
    locale,
    title: titles[locale as keyof typeof titles] || titles.en,
    description: descriptions[locale as keyof typeof descriptions] || descriptions.en,
    path: '/compare',
  });
}

export default async function ComparePage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  const posts = await getAllComparePosts(locale);

  const heroTitle = locale === 'es' ? 'Comparativas' : 'Comparisons';
  const heroDescription = locale === 'es'
    ? 'Comparaciones detalladas entre Antwork y otras herramientas de gestión de redes sociales'
    : 'Detailed comparisons between Antwork and other social media management tools';
  const noPosts = locale === 'es' ? 'Aún no hay comparativas. ¡Vuelve pronto!' : 'No comparisons yet. Check back soon!';

  return (
    <main className="bg-palette-dark min-h-screen"><div className="pt-32 pb-20">
        <div className="container mx-auto px-4">
          <div className="text-center mb-16">
            <h1 className="text-5xl font-black text-palette-cream mb-4">
              {heroTitle}
            </h1>
            <p className="text-xl text-palette-cream/70 max-w-2xl mx-auto">
              {heroDescription}
            </p>
          </div>

          {posts.length === 0 ? (
            <div className="text-center py-20">
              <p className="text-palette-cream/60">{noPosts}</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8 max-w-7xl mx-auto">
              {posts.map(post => (
                <CompareCard key={post.slug} post={post} />
              ))}
            </div>
          )}
        </div>
      </div></main>
  );
}
