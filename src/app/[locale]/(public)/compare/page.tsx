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

  const heroTitle = locale === 'es' ? 'Antwork vs el resto' : 'Antwork vs the rest';
  const heroDescription = locale === 'es'
    ? 'Comparaciones honestas y detalladas entre Antwork y otras herramientas de gestión de redes sociales. Descubre cuál es la mejor para ti.'
    : 'Honest, detailed comparisons between Antwork and other social media management tools. See which platform is right for you.';
  const noPosts = locale === 'es' ? 'Aún no hay comparativas. ¡Vuelve pronto!' : 'No comparisons yet. Check back soon!';
  const sectionLabel = locale === 'es' ? '// TODAS LAS COMPARATIVAS' : '// ALL COMPARISONS';
  const countLabel = locale === 'es'
    ? `${posts.length} artículo${posts.length !== 1 ? 's' : ''}`
    : `${posts.length} article${posts.length !== 1 ? 's' : ''}`;

  return (
    <main className="bg-[#0A0A0A] min-h-screen">
      {/* Hero */}
      <section className="flex flex-col items-center text-center pt-32 md:pt-40 pb-16 px-4">
        <span className="font-jetbrains text-xs font-semibold text-palette-orange tracking-[3px] mb-4">
          {locale === 'es' ? '// COMPARATIVAS' : '// COMPARISONS'}
        </span>
        <h1 className="text-4xl sm:text-5xl md:text-[48px] font-bold text-white leading-tight mb-4">
          {heroTitle}
        </h1>
        <p className="text-base text-[#777777] max-w-xl leading-relaxed">
          {heroDescription}
        </p>
      </section>

      {/* Grid */}
      <section className="pb-20 px-4">
        <div className="max-w-7xl mx-auto">
          <div className="flex items-center justify-between mb-8">
            <span className="font-jetbrains text-xs font-semibold text-palette-orange tracking-[3px]">
              {sectionLabel}
            </span>
            <span className="font-jetbrains text-xs text-[#555555]">
              {countLabel}
            </span>
          </div>

          {posts.length === 0 ? (
            <div className="text-center py-20">
              <p className="text-[#555555]">{noPosts}</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {posts.map(post => (
                <CompareCard key={post.slug} post={post} />
              ))}
            </div>
          )}
        </div>
      </section>
    </main>
  );
}
