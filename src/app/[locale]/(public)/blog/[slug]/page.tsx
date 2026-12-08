import { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { getAllPosts, getPostBySlug, getRelatedPosts, postExistsInLocale, formatPostDateShort, drawableCover, coverAspectRatio } from '@/lib/blog';
import { isNoindexPost, isRetiredPost } from '@/lib/blog-retired';
import { siteConfig, blogPostingStructuredData, breadcrumbStructuredData, faqStructuredData, markdownAlternate, ogImageUrl } from '@/lib/seo';
import { StructuredData } from '@/components/seo/structured-data';
import { createMdxComponents } from '@/components/blog/mdx-components';
import { MDXRemote } from 'next-mdx-remote/rsc';
import rehypeSlug from 'rehype-slug';
import remarkGfm from 'remark-gfm';
import { remarkResponsiveIframes } from '@/lib/remark-responsive-iframes';
import { ReadingProgressBar } from '@/components/blog/blog-table-of-contents';
import { PostTemplate } from '@/components/blog/post-template';
import { authorPhoto } from '@/components/blog/article-chrome';
import { LandingHeader } from '@/components/landing/ai-native/landing-header';
import { LandingFooter } from '@/components/landing/ai-native/landing-footer';
import { rehypeCompareTables } from '@/lib/rehype-compare-tables';
import { insertBeforeFirstSection, postHeadings } from '@/lib/article-content';
import { automationTopicForTags } from '@/lib/automation-pages';
import { postConversion } from '@/lib/blog-conversion';
import { AiStartBox } from '@/components/blog/post-conversion';

/** The live counterpart of a post in the other locale, when its front matter names one. */
function translationOf(slug: string, locale: string): { locale: string; slug: string } | null {
  const post = getPostBySlug(slug, locale);
  const other = locale === 'es' ? 'en' : 'es';
  if (!post.translation || !postExistsInLocale(post.translation, other) || isRetiredPost(post.translation, other)) return null;
  return { locale: other, slug: post.translation };
}

const postUrl = (locale: string, slug: string) => `${siteConfig.url}${locale === 'en' ? '' : `/${locale}`}/blog/${slug}`;

/** The external pages a post links to, in order: a data study's sources. */
function externalSources(content: string): { label: string; href: string }[] {
  const seen = new Set<string>();
  const out: { label: string; href: string }[] = [];
  for (const m of content.matchAll(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g)) {
    const href = m[2];
    let host: string;
    try {
      host = new URL(href).hostname.replace(/^www\./, '');
    } catch {
      // error-reporting: log-only — a malformed link in a post is skipped from the sources list
      continue;
    }
    if (seen.has(href) || host === 'antwork.io' || host.endsWith('.antwork.io')) continue;
    seen.add(href);
    out.push({ label: `${m[1]} (${host})`, href });
  }
  return out;
}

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
  const pair = translationOf(slug, locale);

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
      // Only a post written in both languages (front matter `translation`)
      // gets hreflang: the two blogs are otherwise separate sets of posts.
      ...(pair && !noIndex
        ? {
            languages: {
              [locale]: canonicalUrl,
              [pair.locale]: postUrl(pair.locale, pair.slug),
              'x-default': locale === 'en' ? canonicalUrl : postUrl(pair.locale, pair.slug),
            },
          }
        : {}),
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

  const raw = getPostBySlug(slug, locale);
  // A cover file that isn't there gets the placeholder, not a broken image (#3438).
  const post = { ...raw, image: drawableCover(raw.image) };
  const relatedPosts = await getRelatedPosts(slug, locale, 3);
  const tc = await getTranslations('comparePost');
  const published = post.dateLabel;
  const updated = post.updated && post.updated !== post.date ? formatPostDateShort(post.updated, locale) : undefined;
  const pair = translationOf(slug, locale);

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
      authorImage: authorPhoto(post.author),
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

  // The product step (#154): which platform and AI pages this post leads to.
  // A post on hold (`CONVERSION_HOLDS`) renders without the layout's
  // conversion components until its date.
  const conversion = postConversion(post, locale);
  const ctaContext = { slug, locale, platform: conversion.platform ?? 'any' };
  const components = {
    ...createMdxComponents('blog', {
      ours: tc('ours'),
      vendorDocs: tc('vendorDocs'),
      limits: tc('limits'),
    }),
    PostAiBox: () => <AiStartBox context={ctaContext} platformName={conversion.platformName} clients={conversion.clients} />,
  };
  const source = conversion.held || !conversion.aiBox ? post.content : insertBeforeFirstSection(post.content, '<PostAiBox />');
  const mdxOptions = {
    mdxOptions: {
      remarkPlugins: [remarkGfm, remarkResponsiveIframes],
      rehypePlugins: [rehypeSlug, rehypeCompareTables({ ours: tc('ours'), source: tc('source'), docs: tc('docs') })],
    },
  };

  // One CTA per post, the button alone (a guide's rail repeats it). A post
  // tagged with an `/automate` hub's client points there first (#3242).
  const topic = automationTopicForTags(post.tags);
  const tcta = await getTranslations('articleCta');
  const ctaButton = topic ? tcta('topicButton', { name: topic.name }) : tcta('button');

  const tp = await getTranslations('blogPost.productLinks');
  const tdemo = await getTranslations('blogPost.demo');
  const platformName = conversion.platformName;
  const productLinks = conversion.held
    ? []
    : [
        ...conversion.clients.map((c) =>
          c.leaf && platformName
            ? { label: tp('clientPlatform', { client: c.client, platform: platformName }), sub: tp('clientPlatformSub'), href: c.href }
            : { label: tp('client', { client: c.client }), sub: tp('clientSub', { client: c.client }), href: c.href }
        ),
        conversion.socialsHref && platformName
          ? { label: tp('socials', { platform: platformName }), sub: tp('socialsSub', { platform: platformName }), href: conversion.socialsHref }
          : { label: tp('automate'), sub: tp('automateSub'), href: '/automate' },
      ];
  const demo =
    !conversion.held && conversion.demo
      ? {
          platform: conversion.platform ?? 'any',
          line: platformName ? tdemo('layoutLine', { platform: platformName }) : tdemo('layoutLineAny'),
        }
      : undefined;

  return (
    <div className="bg-paper text-ink min-h-screen">
      <StructuredData data={structuredData} />
      <LandingHeader />
      <ReadingProgressBar />

      <PostTemplate
        post={post}
        locale={locale}
        body={<MDXRemote source={source} components={components} options={mdxOptions} />}
        related={relatedPosts}
        steps={postHeadings(post.content)
          .filter((h) => h.level === 2)
          .map((h) => ({ id: h.id, text: h.text }))}
        sources={externalSources(post.content)}
        coverAspect={coverAspectRatio(post.image)}
        translationHref={pair ? `${pair.locale === 'en' ? '' : `/${pair.locale}`}/blog/${pair.slug}` : undefined}
        cta={{ label: ctaButton, href: topic?.href }}
        ctaContext={ctaContext}
        productLinks={productLinks}
        demo={demo}
        publishedLabel={published}
        updatedLabel={updated}
      />

      <LandingFooter />
    </div>
  );
}

