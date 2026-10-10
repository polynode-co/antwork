import { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { getAllComparePosts, COMPETITOR_BILLING } from '@/lib/compare';
import { FREE_ACCOUNT_ALLOWANCE } from '@/lib/plan-limits';
import { generatePageMetadata } from '@/lib/seo';
import { CompareCard, compareKind } from '@/components/compare/compare-card';
import { Link } from '@/i18n/routing';
import { LandingHeader } from '@/components/landing/ai-native/landing-header';
import { LandingFooter } from '@/components/landing/ai-native/landing-footer';

export const revalidate = 3600;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;

  /*
   * Titled for the query, not for the page's own filing system.
   *
   * "Antwork vs Competitors | Comparison Articles" targeted nothing: nobody
   * types "comparison articles", and the brand half only matches searches for
   * the brand itself. The volume in this category sits on "<tool> alternative" —
   * people leaving a tool they already pay for, who are shopping — so the
   * title names the tools they are leaving. That is also what the page
   * honestly contains: four alternatives, each with its billing model.
   */
  const titles = {
    en: 'Hootsuite, Buffer & Sprout Social Alternatives (2026) | Antwork',
    es: 'Alternativas a Hootsuite, Buffer y Sprout Social (2026) | Antwork',
  };

  const descriptions = {
    en: 'Hootsuite, Sprout Social, Buffer and Metricool compared side by side, each with its billing model taken from the vendor’s own pricing page — plus where an AI-native alternative fits.',
    es: 'Hootsuite, Sprout Social, Buffer y Metricool comparados lado a lado, cada uno con su modelo de precios tomado de la página oficial del proveedor, y dónde encaja una alternativa nativa de IA.',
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
  const t = await getTranslations('comparePost');
  const kindLabels = { headToHead: t('kindHeadToHead'), alternatives: t('kindAlternatives') };

  const isEs = locale === 'es';

  const heroTitle = isEs ? 'Alternativas, comparadas.' : 'The alternatives, compared.';
  const heroDescription = isEs
    ? 'Cómo factura cada herramienta de gestión de redes sociales, con la fuente al lado, y dónde encaja Antwork.'
    : 'How each social media management tool bills, with the source next to it, and where Antwork fits.';

  /* The roundup table. Someone searching "<tool> alternative" is comparing
     bills, and the billing MODEL is the axis that actually separates these
     four — per seat and per brand-count scale very differently from per
     connected account. Each figure carries the vendor's own pricing page as
     its citation, because an unsourced price on a public page is both wrong
     within a quarter and the exact thing we refuse to publish.

     Our own row is sourced too, from `FREE_ACCOUNT_ALLOWANCE` rather than a
     number typed here: it said "per workspace" for as long as the constant
     said 2, which is the failure mode of writing your own pricing out by hand
     on a page whose whole point is that pricing claims are sourced. */
  const tableHead = isEs
    ? { tool: 'Herramienta', billing: 'Cómo factura', source: 'Fuente', detail: 'Comparativa' }
    : { tool: 'Tool', billing: 'How it bills', source: 'Source', detail: 'Comparison' };
  const oursBilling = isEs
    ? `Por cuenta conectada, 5 $/cuenta/mes. Las ${FREE_ACCOUNT_ALLOWANCE} primeras, gratis para siempre`
    : `Per connected account, $5/account/mo. First ${FREE_ACCOUNT_ALLOWANCE} free forever`;
  const roundupLabel = isEs ? 'De un vistazo' : 'At a glance';
  const readLabel = isEs ? 'Ver' : 'Read';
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
        <section className="mx-auto w-full max-w-[calc(1280px+5rem)] px-[18px] md:px-10 flex flex-col items-center gap-6 pt-20 md:pt-28 pb-12 md:pb-16">
          <h1 className="font-semibold text-[#1A1A1A] text-center text-[40px] sm:text-[56px] md:text-[68px] lg:text-[80px] leading-[1.04] tracking-[-0.025em] max-w-[1000px]">
            {heroTitle}
          </h1>
          <p className="font-sans text-[#555555] text-center text-[15px] md:text-[17px] leading-[1.6] max-w-[600px]">
            {heroDescription}
          </p>
        </section>

        {/* Roundup table */}
        <section className="mx-auto w-full max-w-[calc(1280px+5rem)] px-[18px] md:px-10 pb-16 md:pb-20">
          <div className="max-w-[1280px] mx-auto flex flex-col gap-5">
            <h2 className="font-semibold text-[28px] md:text-[32px] text-[#1A1A1A] tracking-[-0.02em]">
              {roundupLabel}
            </h2>
            {/* Scrolls rather than wraps: four columns of prose at phone width
                would reflow into something unreadable. */}
            <div className="overflow-x-auto -mx-[18px] px-[18px] md:mx-0 md:px-0">
              <table className="w-full min-w-[640px] border-collapse text-left">
                <thead>
                  <tr className="border-b border-[#E5E1D8]">
                    {[tableHead.tool, tableHead.billing, tableHead.source, tableHead.detail].map(
                      (h) => (
                        <th
                          key={h}
                          scope="col"
                          className="py-3 pr-6 font-sans text-[11px] font-semibold uppercase tracking-[0.11em] text-[#8C857D]"
                        >
                          {h}
                        </th>
                      )
                    )}
                  </tr>
                </thead>
                <tbody>
                  {COMPETITOR_BILLING.map((row) => (
                    <tr key={row.slug} className="border-b border-[#E5E1D8]">
                      <th
                        scope="row"
                        className="py-4 pr-6 align-top font-sans text-[15px] font-semibold text-[#1A1A1A]"
                      >
                        {row.name}
                      </th>
                      <td className="py-4 pr-6 align-top font-sans text-[14.5px] leading-[23px] text-[#555555]">
                        {row.billing[isEs ? 'es' : 'en']}
                      </td>
                      <td className="py-4 pr-6 align-top font-sans text-[13.5px]">
                        <a
                          href={row.source}
                          target="_blank"
                          rel="noopener noreferrer nofollow"
                          className="text-[#777777] underline underline-offset-2 hover:text-[#1A1A1A] break-all"
                        >
                          {new URL(row.source).hostname.replace(/^www\./, '')}
                        </a>
                      </td>
                      <td className="py-4 align-top font-sans text-[13.5px]">
                        <Link
                          href={`/compare/${row.slug}`}
                          className="text-[#1A1A1A] font-semibold underline underline-offset-2"
                        >
                          {readLabel}
                        </Link>
                      </td>
                    </tr>
                  ))}
                  <tr className="bg-[#F6F3EC]">
                    <th
                      scope="row"
                      className="py-4 pl-3 pr-6 align-top font-sans text-[15px] font-semibold text-[#1A1A1A]"
                    >
                      Antwork
                    </th>
                    <td className="py-4 pr-6 align-top font-sans text-[14.5px] leading-[23px] text-[#555555]">
                      {oursBilling}
                    </td>
                    <td className="py-4 pr-6 align-top font-sans text-[13.5px]">
                      <Link
                        href="/pricing"
                        className="text-[#777777] underline underline-offset-2 hover:text-[#1A1A1A]"
                      >
                        antwork.io
                      </Link>
                    </td>
                    <td className="py-4 pr-3 align-top" />
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </section>

        {/* Grid */}
        <section className="mx-auto w-full max-w-[calc(1280px+5rem)] px-[18px] md:px-10 pb-24 md:pb-28">
          <div className="max-w-[1280px] mx-auto flex flex-col gap-8">
            <div className="flex items-end justify-between">
              <h2 className="font-semibold text-[28px] md:text-[32px] text-[#1A1A1A] tracking-[-0.02em]">
                {sectionLabel}
              </h2>
              <span className="font-sans text-[12px] text-[#777777]">{countLabel}</span>
            </div>

            {posts.length === 0 ? (
              <div className="text-center py-20">
                <p className="text-[18px] text-[#777777]">{noPosts}</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {posts.map((post) => (
                  <CompareCard key={post.slug} post={post} kind={compareKind(post, kindLabels)} />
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
