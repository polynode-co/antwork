import { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { getAllComparePosts, getComparePostBySlug, comparePostExistsInLocale } from '@/lib/compare';
import { siteConfig, blogPostingStructuredData, breadcrumbStructuredData, faqStructuredData, localeAlternates, markdownAlternate, ogImageUrl } from '@/lib/seo';
import { StructuredData } from '@/components/seo/structured-data';
import { createMdxComponents } from '@/components/blog/mdx-components';
import { MDXRemote } from 'next-mdx-remote/rsc';
import rehypeSlug from 'rehype-slug';
import remarkGfm from 'remark-gfm';
import { CtaSidebar } from '@/components/blog/blog-post-sidebar';
import { BlogTableOfContents } from '@/components/blog/blog-table-of-contents';
import { ArticleByline, ArticleContextBar, ARTICLE_CONTAINER, BYLINE_AUTHOR, authorPhoto } from '@/components/blog/article-chrome';
import { RelatedComparisons } from '@/components/compare/related-comparisons';
import { compareKind } from '@/components/compare/compare-card';
import { CompareFaq } from '@/components/compare/compare-faq';
import { ShortAnswerCard } from '@/components/compare/short-answer-card';
import { KeyTakeaways } from '@/components/compare/key-takeaways';
import { CompareTableShell } from '@/components/compare/compare-table-shell';
import { InlineStartCta } from '@/components/marketing/inline-start-cta';
import { PLAN_COPY_VARS } from '@/lib/billing/plan-copy-vars';
import { MethodologyCard } from '@/components/compare/methodology-card';
import { WalkthroughVideoPlayer, walkthroughVideoStructuredData } from '@/components/video/walkthrough-video';
import { LandingHeader } from '@/components/landing/ai-native/landing-header';
import { LandingFooter } from '@/components/landing/ai-native/landing-footer';
import { formatPostDateShort } from '@/lib/blog-shared';
import { rehypeCompareTables } from '@/lib/rehype-compare-tables';
import {
  countTableRows,
  hasNotStatedCell,
  readingMinutes,
  shortTitleOf,
  slugifyHeading,
  splitSection,
  vendorBlockNames,
} from '@/lib/article-content';
import { cn } from '@/lib/utils';

export const dynamicParams = true;

export async function generateStaticParams() {
  const locales = ['en', 'es'];
  const params = [];

  for (const locale of locales) {
    const posts = await getAllComparePosts(locale);
    for (const post of posts) {
      if (comparePostExistsInLocale(post.slug, locale)) {
        params.push({ locale, slug: post.slug });
      }
    }
  }

  return params;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}): Promise<Metadata> {
  const { locale, slug } = await params;

  if (!comparePostExistsInLocale(slug, locale)) {
    const otherLocale = locale === 'en' ? 'es' : 'en';
    if (comparePostExistsInLocale(slug, otherLocale)) {
      return {};
    }
    return {
      title: 'Comparison Not Found',
      robots: { index: false, follow: false },
    };
  }

  const post = getComparePostBySlug(slug, locale);
  const localePath = locale === 'en' ? '' : `/${locale}`;
  const canonicalUrl = `${siteConfig.url}${localePath}/compare/${slug}`;
  const ogLocale = locale === 'es' ? 'es_ES' : 'en_US';
  const otherLocale = locale === 'en' ? 'es' : 'en';
  const hasOtherLocale = comparePostExistsInLocale(slug, otherLocale);

  const metaTitle = post.seoTitle || post.title;
  const fullMetaTitle = `${metaTitle} - Antwork`;

  const ogImage = ogImageUrl({ title: post.title, type: 'compare', locale, image: post.image });

  return {
    title: fullMetaTitle,
    description: post.description,
    keywords: post.tags.join(', '),
    authors: [{ name: post.author }],
    metadataBase: new URL(siteConfig.url),
    alternates: {
      canonical: canonicalUrl,
      languages: localeAlternates(`/compare/${slug}`, hasOtherLocale),
      types: markdownAlternate(`${localePath}/compare/${slug}`),
    },
    openGraph: {
      type: 'article',
      locale: ogLocale,
      url: canonicalUrl,
      title: fullMetaTitle,
      description: post.description,
      siteName: siteConfig.name,
      publishedTime: post.date,
      authors: [post.author],
      images: [{ url: ogImage, width: 1200, height: 630, alt: post.title }],
    },
    twitter: {
      card: 'summary_large_image',
      title: fullMetaTitle,
      description: post.description,
      images: [ogImage],
      creator: siteConfig.creator,
    },
  };
}

export default async function ComparePostPage({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}) {
  const { locale, slug } = await params;
  setRequestLocale(locale);

  if (!comparePostExistsInLocale(slug, locale)) {
    const otherLocale = locale === 'en' ? 'es' : 'en';
    if (comparePostExistsInLocale(slug, otherLocale)) {
      const prefix = otherLocale === 'en' ? '' : `/${otherLocale}`;
      redirect(`${prefix}/compare/${slug}`);
    }
    notFound();
  }

  const post = getComparePostBySlug(slug, locale);
  const allPosts = await getAllComparePosts(locale);
  const otherComparisons = allPosts.filter(p => p.slug !== slug);
  const t = await getTranslations('comparePost');
  const tb = await getTranslations('blogPost');

  const published = formatPostDateShort(post.date, locale);
  const updated = post.updated && post.updated !== post.date ? formatPostDateShort(post.updated, locale) : null;

  const localePath = locale === 'en' ? '' : `/${locale}`;
  const canonicalUrl = `${siteConfig.url}${localePath}/compare/${slug}`;
  const structuredData = [
    blogPostingStructuredData({
      title: post.title,
      description: post.description,
      url: canonicalUrl,
      datePublished: post.date,
      dateModified: post.updated,
      authorName: post.author,
      authorImage: authorPhoto(post.author),
      image: post.image,
      locale,
    }),
    breadcrumbStructuredData([
      { name: locale === 'es' ? 'Inicio' : 'Home', url: `${siteConfig.url}${localePath}` },
      { name: locale === 'es' ? 'Comparativas' : 'Compare', url: `${siteConfig.url}${localePath}/compare` },
      { name: post.title, url: canonicalUrl },
    ]),
    ...(post.faqs && post.faqs.length > 0 ? [faqStructuredData(post.faqs)] : []),
    ...(post.video ? [walkthroughVideoStructuredData(post.video, siteConfig.url, locale)] : []),
  ];

  // The main table, lifted into its own full-width band (Pencil `UL0HX`)
  // when the post names its section; otherwise the body renders whole.
  const lifted = post.tableHeading ? splitSection(post.content, post.tableHeading) : null;
  const articleSource = lifted ? `${lifted.before}\n${lifted.after}` : post.content;
  const tableRows = lifted ? countTableRows(lifted.section) : 0;

  const kindLabels = { headToHead: t('kindHeadToHead'), alternatives: t('kindAlternatives') };
  const mdxLabels = { ours: t('ours'), vendorDocs: t('vendorDocs'), limits: t('limits') };
  const components = createMdxComponents('compare', mdxLabels);
  const mdxOptions = {
    mdxOptions: {
      remarkPlugins: [remarkGfm],
      rehypePlugins: [
        rehypeSlug,
        rehypeCompareTables({ ours: t('ours'), source: t('source'), docs: t('docs') }),
      ],
    },
  };
  // In the table band, the closing note under the table is small print.
  const tableComponents = {
    ...components,
    p: (props: React.HTMLAttributes<HTMLParagraphElement>) => (
      <p className="font-sans text-[13.5px] leading-[1.5] text-ink-muted mb-3" {...props} />
    ),
  };

  const vendors = vendorBlockNames(post.content);
  const anchors = Object.fromEntries(
    (post.shortAnswer ?? []).filter((p) => vendors.has(p.pick)).map((p) => [p.pick, slugifyHeading(p.pick)])
  );

  const eyebrowParts = [
    t('eyebrow'),
    ...(post.itemCount && post.itemNoun ? [t('items', { count: post.itemCount, noun: post.itemNoun })] : []),
  ];
  const minRead = t('minRead', { count: readingMinutes(post.readingTime) });
  const remaining = tableRows - 2;
  const tcta = await getTranslations('articleCta');
  const ctaBody = tcta('body', PLAN_COPY_VARS);

  return (
    <div className="bg-paper text-ink min-h-screen">
      <StructuredData data={structuredData} />
      <LandingHeader />

      <ArticleContextBar
        crumbs={[
          { label: t('crumb'), href: '/compare' },
          { label: compareKind(post, kindLabels) },
          { label: shortTitleOf(post) },
        ].filter((c) => c.label)}
        meta={
          <>
            {t('updatedOn', { date: updated ?? published })}
            {post.cellsLinked && ` · ${t('everyCellLinks')}`}
          </>
        }
      />

      <article>
        {/* Hero (Pencil `ABBLr`): copy left, the short answer right. Without a
            `shortAnswer` the copy simply takes the width. */}
        <header className={cn(ARTICLE_CONTAINER, 'pt-7 pb-6 md:pt-16 md:pb-14')}>
          <div className="flex flex-col lg:flex-row gap-6 lg:gap-16">
            <div className={cn('flex flex-col gap-3.5 md:gap-[22px] min-w-0 flex-1', !post.shortAnswer && 'max-w-[860px]')}>
              <span className="font-mono text-[11px] md:text-[12px] font-semibold tracking-[1.3px] md:tracking-[1.4px] uppercase text-flame">
                {eyebrowParts.join(' · ')}
                <span className="hidden md:inline">{` · ${minRead}`}</span>
              </span>
              <h1 className="font-ibm-plex font-bold text-ink text-[32px] sm:text-[42px] lg:text-[54px] leading-[1.08] lg:leading-[1.06] tracking-[-0.6px] lg:tracking-[-1px] text-balance">
                {post.title}
              </h1>
              {post.description && (
                <p className="font-sans text-[16px] md:text-[19px] leading-[1.5] text-ink-soft">{post.description}</p>
              )}
              <ArticleByline
                author={BYLINE_AUTHOR}
                role={tb('authorRole')}
                dates={
                  <>
                    {tb('published', { date: published })}
                    {updated && ` · ${tb('updated', { date: updated })}`}
                  </>
                }
                compactDates={updated ? tb('updated', { date: updated }) : published}
              />
            </div>
            {post.shortAnswer && post.shortAnswer.length > 0 && (
              <ShortAnswerCard
                label={t('shortAnswer')}
                picks={post.shortAnswer}
                disclosure={post.disclosure}
                anchors={anchors}
              />
            )}
          </div>
        </header>

        {post.tldr && post.tldr.length > 0 && <KeyTakeaways items={post.tldr} label={t('keyTakeaways')} />}

        <InlineStartCta
          title={tcta('title')}
          body={ctaBody}
          button={tcta('button')}
          placement="compare_inline"
          className={cn(ARTICLE_CONTAINER, 'pt-2 md:pt-10')}
        />

        <div className={cn(ARTICLE_CONTAINER, 'xl:hidden pt-4 pb-2')}>
          <BlogTableOfContents variant="dropdown" />
        </div>

        {lifted && post.tableHeading && (
          <section className={cn(ARTICLE_CONTAINER, 'pt-6 md:pt-[72px] pb-2 md:pb-6')}>
            <div className="flex flex-col gap-2.5 mb-3.5 md:mb-0">
              <span className="font-mono text-[11px] md:text-[12px] font-semibold tracking-[1.3px] uppercase text-ink-warm">
                <span className="sm:hidden">{t('theTableCards')}</span>
                <span className="hidden sm:inline">{t('theTable')}</span>
              </span>
              <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
                <h2
                  id={slugifyHeading(post.tableHeading)}
                  className="scroll-mt-28 font-ibm-plex font-bold text-ink text-[24px] md:text-[36px] leading-[1.15] tracking-[-0.5px]"
                >
                  {post.tableHeading}
                </h2>
                {hasNotStatedCell(lifted.section) && (
                  <span className="hidden sm:flex items-center gap-4 pb-1.5 font-sans text-[13px] text-ink-muted">
                    <span className="rounded-[3px] border border-rule-strong bg-band px-[7px] py-[3px] font-mono text-[10.5px] tracking-[0.6px] uppercase text-ink-warm">
                      {t('notStated')}
                    </span>
                    {t('notStatedLegend')}
                  </span>
                )}
              </div>
            </div>
            <CompareTableShell
              rows={tableRows}
              showLabel={
                post.itemNoun
                  ? t('showOther', { count: remaining, noun: post.itemNoun })
                  : t('showMore', { count: remaining })
              }
              hideLabel={t('showFewer')}
            >
              <MDXRemote source={lifted.section} components={tableComponents} options={mdxOptions} />
            </CompareTableShell>
          </section>
        )}

        {/* Article (Pencil `X7gD6`): TOC, reading column, rail. The TOC rail
            needs 1280px; below that it is the dropdown above. */}
        <div className={cn(ARTICLE_CONTAINER, 'flex gap-14 pt-6 md:pt-14 pb-10 md:pb-[72px]')}>
          <aside className="hidden xl:block w-[200px] shrink-0">
            <div className="sticky top-28 pt-1">
              <BlogTableOfContents />
            </div>
          </aside>

          <div className="flex-1 min-w-0" data-article-body>
            {post.video && <WalkthroughVideoPlayer video={post.video} locale={locale} />}
            <div className="[&>h2:first-child]:mt-0 [&>*:first-child]:mt-0">
              <MDXRemote source={articleSource} components={components} options={mdxOptions} />
            </div>

            <div className="lg:hidden mt-10">
              <CtaSidebar />
            </div>
          </div>

          <aside className="hidden lg:block w-[280px] shrink-0">
            <div className="sticky top-28 flex flex-col gap-4">
              <CtaSidebar />
              {post.methodology && <MethodologyCard label={t('howWeChecked')} items={post.methodology} />}
            </div>
          </aside>
        </div>

        <CompareFaq faqs={post.faqs || []} title={post.faqTitle ?? t('faqTitle')} tocLabel={t('faqToc')} />

        <InlineStartCta
          title={tcta('endTitle')}
          body={ctaBody}
          button={tcta('button')}
          placement="compare_end"
          className={cn(ARTICLE_CONTAINER, 'py-10 md:py-16')}
        />

        <RelatedComparisons
          posts={otherComparisons}
          labels={{
            title: t('keepComparing'),
            all: t('allComparisons'),
            ...kindLabels,
          }}
        />
      </article>

      <LandingFooter />
    </div>
  );
}
