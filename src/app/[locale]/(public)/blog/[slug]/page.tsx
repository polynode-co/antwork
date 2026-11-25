import { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { getAllPosts, getPostBySlug, getRelatedPosts, postExistsInLocale, formatPostDateShort, drawableCover } from '@/lib/blog';
import { isNoindexPost } from '@/lib/blog-retired';
import { siteConfig, blogPostingStructuredData, breadcrumbStructuredData, faqStructuredData, markdownAlternate, ogImageUrl } from '@/lib/seo';
import { StructuredData } from '@/components/seo/structured-data';
import { createMdxComponents } from '@/components/blog/mdx-components';
import { MDXRemote } from 'next-mdx-remote/rsc';
import rehypeSlug from 'rehype-slug';
import remarkGfm from 'remark-gfm';
import { remarkResponsiveIframes } from '@/lib/remark-responsive-iframes';
import Image from 'next/image';
import { RelatedPosts } from '@/components/blog/related-posts';
import { CtaSidebar } from '@/components/blog/blog-post-sidebar';
import { BlogTableOfContents, ReadingProgressBar } from '@/components/blog/blog-table-of-contents';
import { BlogTldr } from '@/components/blog/blog-tldr';
import { CompareFaq } from '@/components/compare/compare-faq';
import { ArticleByline, ArticleContextBar, AuthorCard, ARTICLE_CONTAINER, BYLINE_AUTHOR } from '@/components/blog/article-chrome';
import { LandingHeader } from '@/components/landing/ai-native/landing-header';
import { LandingFooter } from '@/components/landing/ai-native/landing-footer';
import { rehypeCompareTables } from '@/lib/rehype-compare-tables';
import { shortTitleOf, splitAfterFirstSection } from '@/lib/article-content';
import { automationTopicForTags } from '@/lib/automation-pages';
import { PLAN_COPY_VARS } from '@/lib/billing/plan-copy-vars';
import { InlineStartCta } from '@/components/marketing/inline-start-cta';
import { cn } from '@/lib/utils';

// Allow dynamic params so that non-existent locale+slug combos get a proper 404
// instead of a hard crash (blog posts don't have 1:1 locale translations)
export const dynamicParams = true;

export async function generateStaticParams() {
  const locales = ['en', 'es'];
  const params = [];

  for (const locale of locales) {
    const posts = await getAllPosts(locale);
    for (const post of posts) {
      if (postExistsInLocale(post.slug, locale)) {
        params.push({
          locale,
          slug: post.slug
        });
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

  // Blog posts have no translation pairs — each slug lives in exactly one
  // locale. A miss at the requested locale is a legitimate 404, not a
  // candidate for falling back to /the/other/locale (the slug there would
  // be either nonexistent or, by coincidence, unrelated content).
  if (!postExistsInLocale(slug, locale)) {
    return {
      title: 'Post Not Found',
      robots: {
        index: false,
        follow: false,
      },
    };
  }

  const post = getPostBySlug(slug, locale);
  // Retired from search (content/blog/retired.json): still readable, not indexed.
  const noIndex = isNoindexPost(slug, locale);

  const localePath = locale === 'en' ? '' : `/${locale}`;
  const canonicalUrl = `${siteConfig.url}${localePath}/blog/${slug}`;

  const ogLocale = locale === 'es' ? 'es_ES' : 'en_US';

  // " | Antwork" not " - Antwork Blog": the old 15-char suffix pushed 34 posts
  // past the ~60-char SERP cutoff on its own, and it matches the brand suffix
  // every other page on the site already uses.
  const metaTitle = post.seoTitle || post.title;
  const fullMetaTitle = `${metaTitle} | Antwork`;

  const ogImage = ogImageUrl({ title: post.title, type: 'blog', locale, image: post.image });

  return {
    title: fullMetaTitle,
    description: post.description,
    keywords: post.tags.join(', '),
    authors: [{ name: post.author }],
    metadataBase: new URL(siteConfig.url),
    ...(noIndex ? { robots: { index: false, follow: true } } : {}),
    alternates: {
      canonical: canonicalUrl,
      types: markdownAlternate(`${localePath}/blog/${slug}`, noIndex),
    },
    openGraph: {
      type: 'article',
      locale: ogLocale,
      url: canonicalUrl,
      title: fullMetaTitle,
      description: post.description,
      siteName: siteConfig.name,
      publishedTime: post.date,
      ...(post.updated ? { modifiedTime: post.updated } : {}),
      authors: [post.author],
      images: [
        {
          url: ogImage,
          width: 1200,
          height: 630,
          alt: post.title,
        },
      ],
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

export default async function BlogPostPage({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}) {
  const { locale, slug } = await params;
  setRequestLocale(locale);

  // See generateMetadata above — no cross-locale fallback.
  if (!postExistsInLocale(slug, locale)) {
    notFound();
  }

  const post = getPostBySlug(slug, locale);
  const relatedPosts = await getRelatedPosts(slug, locale, 3);
  const t = await getTranslations('blogPost');
  const tc = await getTranslations('comparePost');
  const cover = drawableCover(post.image);
  const published = post.dateLabel;
  const updated = post.updated && post.updated !== post.date ? formatPostDateShort(post.updated, locale) : null;

  const localePath = locale === 'en' ? '' : `/${locale}`;
  const canonicalUrl = `${siteConfig.url}${localePath}/blog/${slug}`;
  const structuredData = [
    blogPostingStructuredData({
      title: post.title,
      description: post.description,
      url: canonicalUrl,
      datePublished: post.date,
      dateModified: post.updated,
      authorName: post.author,
      image: post.image,
      locale,
    }),
    breadcrumbStructuredData([
      { name: locale === 'es' ? 'Inicio' : 'Home', url: `${siteConfig.url}${localePath}` },
      { name: 'Blog', url: `${siteConfig.url}${localePath}/blog` },
      { name: post.title, url: canonicalUrl },
    ]),
    // Answer-first posts carry their questions in front matter; the same list
    // renders as the FAQ band below, so the JSON-LD never claims a question
    // the reader cannot see.
    ...(post.faqs && post.faqs.length > 0 ? [faqStructuredData(post.faqs)] : []),
  ];

  const components = createMdxComponents('blog', {
    ours: tc('ours'),
    vendorDocs: tc('vendorDocs'),
    limits: tc('limits'),
  });
  const mdxOptions = {
    mdxOptions: {
      remarkPlugins: [remarkGfm, remarkResponsiveIframes],
      rehypePlugins: [rehypeSlug, rehypeCompareTables({ ours: tc('ours'), source: tc('source'), docs: tc('docs') })],
    },
  };

  // Inline CTAs (#3242): one after the first section, one at the end of the
  // body. A post tagged with an `/automate` hub's client points there first.
  const split = splitAfterFirstSection(post.content);
  const topic = automationTopicForTags(post.tags);
  const tcta = await getTranslations('articleCta');
  const ctaTitle = topic ? tcta('topicTitle', { name: topic.name }) : tcta('title');
  const ctaButton = topic ? tcta('topicButton', { name: topic.name }) : tcta('button');
  const ctaBody = tcta('body', PLAN_COPY_VARS);

  return (
    <div className="bg-paper text-ink min-h-screen">
      <StructuredData data={structuredData} />
      <LandingHeader />
      <ReadingProgressBar />

      <ArticleContextBar
        crumbs={[
          { label: t('crumbBlog'), href: '/blog' },
          ...(post.tags[0] ? [{ label: post.tags[0] }] : []),
          { label: shortTitleOf(post) },
        ]}
        meta={t('published', { date: published })}
      />

      <article>
        {/* Hero (Pencil `zziZE`): copy left, the post's own cover right. No
            cover, no frame: the copy takes the width. */}
        <header className={cn(ARTICLE_CONTAINER, 'pt-5 pb-6 md:pt-16 md:pb-12')}>
          <div className="flex flex-col lg:flex-row lg:items-center gap-5 lg:gap-14">
            <div className={cn('flex flex-col gap-3.5 md:gap-5 min-w-0 flex-1', !cover && 'max-w-[860px]')}>
              {post.tags.length > 0 && (
                <ul className="flex flex-wrap gap-2">
                  {post.tags.slice(0, 4).map((tag, i) => (
                    <li
                      key={tag}
                      className={cn(
                        'rounded-[3px] border px-2 py-1 font-mono text-[10.5px] font-semibold leading-none tracking-[1px] uppercase',
                        i === 0 ? 'border-flame bg-flame-tint text-flame' : 'border-rule-strong bg-band text-ink-soft',
                        i === 3 && 'hidden md:block'
                      )}
                    >
                      {tag}
                    </li>
                  ))}
                </ul>
              )}
              <h1 className="font-ibm-plex font-bold text-ink text-[32px] sm:text-[40px] lg:text-[50px] leading-[1.1] lg:leading-[1.08] tracking-[-0.6px] lg:tracking-[-1px] text-balance">
                {post.title}
              </h1>
              {post.description && (
                <p className="font-sans text-[16px] md:text-[19px] leading-[1.5] text-ink-soft">{post.description}</p>
              )}
              <ArticleByline
                author={BYLINE_AUTHOR}
                role={t('authorRole')}
                dates={
                  <>
                    {/* Visible, not only in JSON-LD: a reader (or an answer
                        engine quoting the page) should see how current it is. */}
                    <time dateTime={post.date}>{published}</time>
                    {updated && ` · ${t('updated', { date: updated })}`}
                  </>
                }
                compactDates={<time dateTime={post.date}>{published}</time>}
              />
            </div>
            {cover && (
              <div className="relative w-full lg:w-[560px] shrink-0 aspect-[16/9] border-[1.5px] border-ink rounded-[4px] overflow-hidden bg-band shadow-[0_4px_0_0_theme(colors.lift)]">
                <Image
                  src={cover}
                  alt={post.title}
                  fill
                  priority
                  sizes="(min-width: 1024px) 560px, 100vw"
                  className="object-cover"
                />
              </div>
            )}
          </div>
        </header>

        {/* Article (Pencil `cqnnu`): TOC with reading progress, the reading
            column, the CTA rail. */}
        <div className={cn(ARTICLE_CONTAINER, 'flex gap-14 pt-2 md:pt-10 pb-10 md:pb-[72px]')}>
          <aside className="hidden xl:block w-[200px] shrink-0">
            <div className="sticky top-28">
              <BlogTableOfContents label={t('inThisGuide')} progress />
            </div>
          </aside>

          <div className="flex-1 min-w-0" data-article-body>
            {post.tldr && post.tldr.length > 0 && <BlogTldr items={post.tldr} />}
            <div className="xl:hidden mb-6">
              <BlogTableOfContents label={t('inThisGuide')} variant="dropdown" />
            </div>

            <div className="[&>*:first-child]:mt-0">
              <MDXRemote source={split ? split.before : post.content} components={components} options={mdxOptions} />
            </div>

            {split && (
              <>
                <InlineStartCta
                  title={ctaTitle}
                  body={ctaBody}
                  button={ctaButton}
                  href={topic?.href}
                  placement="blog_inline"
                  className="my-10"
                />
                <MDXRemote source={split.after} components={components} options={mdxOptions} />
              </>
            )}

            <InlineStartCta
              title={tcta('endTitle')}
              body={ctaBody}
              button={ctaButton}
              href={topic?.href}
              placement="blog_end"
              className="mt-10"
            />

            <AuthorCard title={t('writtenBy', { name: BYLINE_AUTHOR })} bio={t('authorBio')} />

            <div className="lg:hidden mt-10">
              <CtaSidebar />
            </div>
          </div>

          <aside className="hidden lg:block w-[280px] shrink-0">
            <div className="sticky top-28">
              <CtaSidebar />
            </div>
          </aside>
        </div>

        <CompareFaq faqs={post.faqs || []} title={post.faqTitle ?? t('faqTitle')} tocLabel={t('faqToc')} />

        <RelatedPosts posts={relatedPosts} />
      </article>

      <LandingFooter />
    </div>
  );
}
