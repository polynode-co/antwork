import React from 'react';
import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { generatePageMetadata } from '@/lib/seo';
import { getMessages, createTranslator } from '@/lib/translations';
import { SolutionPageTemplate } from '@/components/solutions/solution-page-template';
import { buildSolutionProps } from '@/components/solutions/build-props';

export const revalidate = 3600;

const SLUG = 'community-managers';
const KEY = 'communityManagers';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  setRequestLocale(locale);

  const messages = getMessages(locale);
  const t = createTranslator(messages, `solutions.${KEY}`);

  const isDev = process.env.NEXT_PUBLIC_ENV === 'dev' || process.env.NEXT_PUBLIC_ENV === 'stg' || process.env.NODE_ENV === 'development';

  const keywordsStr = String(t('meta.keywords'));
  const keywords = keywordsStr ? keywordsStr.split(', ') : undefined;

  return generatePageMetadata({
    locale,
    title: String(t('meta.title')),
    description: String(t('meta.description')),
    type: 'solution',
    path: `/solutions/${SLUG}`,
    keywords,
    noIndex: isDev,
  });
}

export default async function CommunityManagersSolutionPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  const props = buildSolutionProps({ locale, slug: SLUG, translationKey: KEY });
  return <SolutionPageTemplate {...props} />;
}
