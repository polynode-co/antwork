import { getTranslations } from 'next-intl/server';
import { MDXRemote } from 'next-mdx-remote/rsc';
import rehypeSlug from 'rehype-slug';
import remarkGfm from 'remark-gfm';
import { ArrowRight } from 'lucide-react';
import { Link } from '@/i18n/routing';
import type { ComparePost } from '@/lib/compare';
import { siteConfig, breadcrumbStructuredData, faqStructuredData } from '@/lib/seo';
import { StructuredData } from '@/components/seo/structured-data';
import { createMdxComponents } from '@/components/blog/mdx-components';
import { ArticleContextBar, ARTICLE_CONTAINER } from '@/components/blog/article-chrome';
import { CompareFaq } from '@/components/compare/compare-faq';
import { ShortAnswerCard } from '@/components/compare/short-answer-card';
import { KeyTakeaways } from '@/components/compare/key-takeaways';
import { CompareTableShell } from '@/components/compare/compare-table-shell';
import { MethodologyCard } from '@/components/compare/methodology-card';
import { LandingHeader } from '@/components/landing/ai-native/landing-header';
import { LandingFooter } from '@/components/landing/ai-native/landing-footer';
import { formatPostDateShort } from '@/lib/blog-shared';
import { rehypeCompareTables } from '@/lib/rehype-compare-tables';
import { countTableRows, hasNotStatedCell, slugifyHeading, splitSection } from '@/lib/article-content';
import { cn } from '@/lib/utils';

/**
 * The body every `/developers` page renders: hero + short answer, takeaways, a
 * table lifted into its own band, the article, FAQ and the "keep building"
 * cards. Lifted out of `/developers/page.tsx` when `/developers/social-media-api`
 * became the second page in that shape, so the two cannot drift apart.
 *
 * `copy` is the namespace inside `developersPage` that carries the strings
 * that differ per page (eyebrow, table label, crumb). The index page passes
 * none and reads the top-level keys, exactly as before.
 */
export async function DevelopersArticle({
  page,
  locale,
  path,
  copy,
}: {
  page: ComparePost;
  locale: string;
  path: string;
  copy?: string;
}) {
  const faqs = page.faqs ?? [];
  const tldr = page.tldr ?? [];
  const t = await getTranslations('comparePost');
  const d = await getTranslations('developersPage');
  const c = await getTranslations(copy ? `developersPage.${copy}` : 'developersPage');

  const updated = formatPostDateShort(page.updated ?? page.date, locale);
  const localePath = locale === 'en' ? '' : `/${locale}`;
  const canonicalUrl = `${siteConfig.url}${localePath}${path}`;
  const crumbs = [
    { name: locale === 'es' ? 'Inicio' : 'Home', url: `${siteConfig.url}${localePath}` },
    { name: d('crumb'), url: `${siteConfig.url}${localePath}/developers` },
    ...(copy ? [{ name: c('crumb'), url: canonicalUrl }] : []),
  ];
  const structuredData = [
    breadcrumbStructuredData(crumbs),
    ...(faqs.length > 0 ? [faqStructuredData(faqs)] : []),
  ];

  const lifted = page.tableHeading ? splitSection(page.content, page.tableHeading) : null;
  const articleSource = lifted ? `${lifted.before}\n${lifted.after}` : page.content;
  const tableRows = lifted ? countTableRows(lifted.section) : 0;

  const components = createMdxComponents('compare', { ours: t('ours'), vendorDocs: t('vendorDocs'), limits: t('limits') });
  const mdxOptions = {
    mdxOptions: {
      remarkPlugins: [remarkGfm],
      rehypePlugins: [rehypeSlug, rehypeCompareTables({ ours: t('ours'), source: d('docs'), docs: t('docs') })],
    },
  };
  const tableComponents = {
    ...components,
    p: (props: React.HTMLAttributes<HTMLParagraphElement>) => (
      <p className="font-sans text-[13.5px] leading-[1.5] text-ink-muted mb-3" {...props} />
    ),
  };

  const cards = d.raw('cards') as { kicker: string; title: string; body: string; href: string }[];
  const contextCrumbs = copy
    ? [{ label: d('crumb'), href: '/developers' }, { label: c('crumb') }]
    : [{ label: d('crumb') }, { label: page.shortTitle ?? '' }].filter((x) => x.label);

  return (
    <div className="bg-paper text-ink min-h-screen">
      <StructuredData data={structuredData} />
      <LandingHeader />

      <ArticleContextBar
        crumbs={contextCrumbs}
        meta={<>{t('updatedOn', { date: updated })} · {c('everyRowLinks')}</>}
      />

      <article>
        <header className={cn(ARTICLE_CONTAINER, 'pt-7 pb-6 md:pt-16 md:pb-14')}>
          <div className="flex flex-col lg:flex-row gap-6 lg:gap-16">
            <div className="flex flex-col gap-3.5 md:gap-[22px] min-w-0 flex-1">
              <span className="font-mono text-[11px] md:text-[12px] font-semibold tracking-[1.3px] md:tracking-[1.4px] uppercase text-flame">
                {c('eyebrow')}
              </span>
              <h1 className="font-ibm-plex font-bold text-ink text-[32px] sm:text-[42px] lg:text-[54px] leading-[1.08] lg:leading-[1.06] tracking-[-0.6px] lg:tracking-[-1px] text-balance">
                {page.title}
              </h1>
              {page.description && (
                <p className="font-sans text-[16px] md:text-[19px] leading-[1.5] text-ink-soft">{page.description}</p>
              )}
            </div>
            {page.shortAnswer && page.shortAnswer.length > 0 && (
              <ShortAnswerCard label={d('quickStart')} picks={page.shortAnswer} disclosure={page.disclosure} anchors={{}} />
            )}
          </div>
        </header>

        {tldr.length > 0 && <KeyTakeaways items={tldr} label={t('keyTakeaways')} />}

        {lifted && page.tableHeading && (
          <section className={cn(ARTICLE_CONTAINER, 'pt-6 md:pt-[72px] pb-2 md:pb-6')}>
            <div className="flex flex-col gap-2.5 mb-3.5 md:mb-0">
              <span className="font-mono text-[11px] md:text-[12px] font-semibold tracking-[1.3px] uppercase text-ink-warm">
                {c('perPlatform')}
              </span>
              <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
                <h2
                  id={slugifyHeading(page.tableHeading)}
                  className="scroll-mt-28 font-ibm-plex font-bold text-ink text-[24px] md:text-[36px] leading-[1.15] tracking-[-0.5px]"
                >
                  {page.tableHeading}
                </h2>
                {hasNotStatedCell(lifted.section) && (
                  <span className="hidden sm:flex items-center gap-4 pb-1.5 font-sans text-[13px] text-ink-muted">
                    <span className="rounded-[3px] border border-rule-strong bg-band px-[7px] py-[3px] font-mono text-[10.5px] tracking-[0.6px] uppercase text-ink-warm">
                      {t('notStated')}
                    </span>
                    {c('notStatedLegend')}
                  </span>
                )}
              </div>
            </div>
            <CompareTableShell
              rows={tableRows}
              showLabel={c('showOther', { count: tableRows - 2 })}
              hideLabel={t('showFewer')}
            >
              <MDXRemote source={lifted.section} components={tableComponents} options={mdxOptions} />
            </CompareTableShell>
          </section>
        )}

        <div className={cn(ARTICLE_CONTAINER, 'flex gap-14 pt-6 md:pt-14 pb-10 md:pb-[72px]')}>
          <div className="flex-1 min-w-0 max-w-[860px]" data-article-body>
            <div className="[&>h2:first-child]:mt-0 [&>*:first-child]:mt-0">
              <MDXRemote source={articleSource} components={components} options={mdxOptions} />
            </div>
          </div>
          {page.methodology && (
            <aside className="hidden lg:block w-[280px] shrink-0">
              <div className="sticky top-28">
                <MethodologyCard label={t('howWeChecked')} items={page.methodology} />
              </div>
            </aside>
          )}
        </div>

        <CompareFaq faqs={faqs} title={page.faqTitle ?? t('faqTitle')} tocLabel={t('faqToc')} />

        <section className="pt-8 md:pt-6 pb-10 md:pb-[88px]">
          <div className={cn(ARTICLE_CONTAINER, 'flex flex-col gap-3.5 md:gap-6')}>
            <div className="flex items-end justify-between gap-4">
              <h2 className="font-ibm-plex font-bold text-[22px] md:text-[28px] text-ink">{d('keepBuilding')}</h2>
              <Link
                href="/docs"
                className="inline-flex items-center gap-1 font-sans text-[14px] font-semibold text-flame hover:text-ink transition-colors"
              >
                {d('allDocs')}
                <ArrowRight className="w-3.5 h-3.5" aria-hidden />
              </Link>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 md:gap-5">
              {cards
                .filter((card) => card.href !== path)
                .map((card) => (
                  <Link
                    key={card.href}
                    href={card.href}
                    className="flex flex-col gap-2 rounded-[4px] border-[1.5px] border-ink bg-white p-5 shadow-[0_3px_0_0_#525252] hover:bg-[#FFF9F4] transition-colors"
                  >
                    <span className="font-mono text-[10.5px] font-semibold tracking-[1.2px] uppercase text-flame">{card.kicker}</span>
                    <span className="font-ibm-plex text-[17px] font-semibold text-ink">{card.title}</span>
                    <span className="font-sans text-[13.5px] leading-[1.5] text-ink-muted">{card.body}</span>
                  </Link>
                ))}
            </div>
          </div>
        </section>
      </article>

      <LandingFooter />
    </div>
  );
}
