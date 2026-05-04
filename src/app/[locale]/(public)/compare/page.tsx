import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { getAllComparePosts } from '@/lib/compare';
import { generatePageMetadata } from '@/lib/seo';
import { CompareCard } from '@/components/compare/compare-card';
import { LandingHeader } from '@/components/landing/ai-native/landing-header';
import { LandingFooter } from '@/components/landing/ai-native/landing-footer';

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

  const heroTitle = locale === 'es' ? 'Antwork vs el resto.' : 'Antwork vs the rest.';
  const heroDescription = locale === 'es'
    ? 'Comparaciones honestas entre Antwork y otras herramientas de gestión de redes sociales.'
    : 'Honest comparisons between Antwork and other social media management tools.';
  const noPosts = locale === 'es' ? 'Aún no hay comparativas. ¡Vuelve pronto!' : 'No comparisons yet. Check back soon!';
  const sectionLabel = locale === 'es' ? 'Todas las comparativas' : 'All comparisons';
  const countLabel = locale === 'es'
    ? `${posts.length} artículo${posts.length !== 1 ? 's' : ''}`
    : `${posts.length} article${posts.length !== 1 ? 's' : ''}`;

  return (
    <div className="bg-[#FDFCF9] text-[#1A1A1A] min-h-screen">
      <LandingHeader />

      <main>
        {/* Editorial hero */}
        <section className="px-6 md:px-12 lg:px-[72px] flex flex-col items-center gap-6 pt-20 md:pt-28 pb-12 md:pb-16">
          <div className="flex items-center gap-2.5">
            <span className="w-7 h-px bg-[#FF6D1F]" />
            <span className="font-sans text-[11px] font-bold tracking-[0.25em] text-[#FF6D1F]">
              {locale === 'es' ? 'COMPARATIVAS' : 'COMPARISONS'}
            </span>
            <span className="w-7 h-px bg-[#FF6D1F]" />
          </div>
          <h1 className="font-playfair font-semibold text-[#1A1A1A] text-center text-[40px] sm:text-[56px] md:text-[68px] lg:text-[80px] leading-[1.04] tracking-[-0.025em] max-w-[1000px]">
            {heroTitle}
          </h1>
          <p className="font-sans text-[#555555] text-center text-[15px] md:text-[17px] leading-[1.6] max-w-[600px]">
            {heroDescription}
          </p>
        </section>

        {/* Grid */}
        <section className="px-6 md:px-12 lg:px-[72px] pb-24 md:pb-28">
          <div className="max-w-[1280px] mx-auto flex flex-col gap-8">
            <div className="flex items-end justify-between">
              <h2 className="font-playfair font-semibold text-[28px] md:text-[32px] text-[#1A1A1A] tracking-[-0.02em]">
                {sectionLabel}
              </h2>
              <span className="font-sans text-[12px] text-[#777777]">{countLabel}</span>
            </div>

            {posts.length === 0 ? (
              <div className="text-center py-20">
                <p className="font-playfair italic text-[18px] text-[#777777]">{noPosts}</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {posts.map((post) => (
                  <CompareCard key={post.slug} post={post} />
                ))}
              </div>
            )}
          </div>
        </section>
      </main>

      <LandingFooter />
    </div>
  );
}
