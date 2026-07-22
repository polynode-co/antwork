import { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { setRequestLocale, getTranslations } from 'next-intl/server';
import { getAllTags, getPostsByTag } from '@/lib/blog';
import { generatePageMetadata, siteConfig, collectionPageStructuredData, breadcrumbStructuredData } from '@/lib/seo';
import { StructuredData } from '@/components/seo/structured-data';
import { BlogListing } from '@/components/blog/blog-listing';

export const revalidate = 3600;

export async function generateStaticParams() {
  const locales = ['en', 'es'];
  const params = [];

  for (const locale of locales) {
    const tags = await getAllTags(locale);
    for (const tag of tags) {
      params.push({ locale, tag: tag.slug });
    }
  }

  return params;
}

async function resolveTag(locale: string, tag: string) {
  const tags = await getAllTags(locale);
  return tags.find((t) => t.slug === tag) ?? null;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string; tag: string }>;
}): Promise<Metadata> {
  const { locale, tag } = await params;
  const tagInfo = await resolveTag(locale, tag);

  if (!tagInfo) {
    return {
      title: 'Tag Not Found',
      robots: { index: false, follow: false },
    };
  }

  const titles = {
    en: `${tagInfo.label} Articles | Antwork`,
    es: `Artículos sobre ${tagInfo.label} | Antwork`,
  };
  const descriptions = {
    en: `Insights and guides on ${tagInfo.label} from the Antwork journal.`,
    es: `Artículos y guías sobre ${tagInfo.label} del diario de Antwork.`,
  };

  return generatePageMetadata({
    locale,
    title: titles[locale as keyof typeof titles] || titles.en,
    description: descriptions[locale as keyof typeof descriptions] || descriptions.en,
    path: `/blog/tags/${tag}`,
  });
}

export default async function BlogTagArchivePage({
  params,
}: {
  params: Promise<{ locale: string; tag: string }>;
}) {
  const { locale, tag } = await params;
  setRequestLocale(locale);

  const tagInfo = await resolveTag(locale, tag);
  if (!tagInfo) {
    notFound();
  }

  const posts = await getPostsByTag(tag, locale);

  const t = await getTranslations({ locale, namespace: 'blogTagArchive' });
  const localePath = locale === 'en' ? '' : `/${locale}`;
  const canonicalUrl = `${siteConfig.url}${localePath}/blog/tags/${tag}`;
  const title = t('title', { tag: tagInfo.label });
  const subtitle = t('subtitle', { tag: tagInfo.label });

  const structuredData = [
    collectionPageStructuredData({
      name: title,
      description: subtitle,
      url: canonicalUrl,
      locale,
    }),
    breadcrumbStructuredData([
      { name: locale === 'es' ? 'Inicio' : 'Home', url: `${siteConfig.url}${localePath}` },
      { name: 'Blog', url: `${siteConfig.url}${localePath}/blog` },
      { name: tagInfo.label, url: canonicalUrl },
    ]),
  ];

  return (
    <>
      <StructuredData data={structuredData} />
      <BlogListing
        featured={null}
        posts={posts}
        totalPosts={posts.length}
        page={1}
        totalPages={1}
        title={title}
        subtitle={subtitle}
        backLink={{ href: '/blog', label: t('backToBlog') }}
      />
    </>
  );
}
