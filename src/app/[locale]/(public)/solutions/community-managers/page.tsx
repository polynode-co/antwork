import React from 'react';
import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { generatePageMetadata } from '@/lib/seo';
import { getMessages, createTranslator } from '@/lib/translations';
import { SolutionPageTemplate } from '@/components/solutions/solution-page-template';

export const revalidate = 3600;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params;
  setRequestLocale(locale);

  const messages = getMessages(locale);
  const t = createTranslator(messages, 'solutions.communityManagers');

  const isDev = process.env.NEXT_PUBLIC_ENV === 'dev' || process.env.NEXT_PUBLIC_ENV === 'stg' || process.env.NODE_ENV === 'development';

  const keywordsStr = String(t('meta.keywords'));
  const keywords = keywordsStr ? keywordsStr.split(', ') : undefined;

  return generatePageMetadata({
    locale,
    title: String(t('meta.title')),
    description: String(t('meta.description')),
    path: '/solutions/community-managers',
    keywords,
    noIndex: isDev,
  });
}

export default async function CommunityManagersSolutionPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  const messages = getMessages(locale);
  const t = createTranslator(messages, 'solutions.communityManagers');
  const tpl = createTranslator(messages, 'solutions.template');
  const audience = String(t('audience'));

  const labels = {
    challengesTitle: String(tpl('challengesTitle', { audience })),
    theProblem: String(tpl('theProblem')),
    ourSolution: String(tpl('ourSolution')),
    featuresTitle: String(tpl('featuresTitle', { audience })),
    benefitsTitle: String(tpl('benefitsTitle', { audience })),
    ctaTitle: String(tpl('ctaTitle')),
    ctaSubtitle: String(tpl('ctaSubtitle', { audience: audience.toLowerCase() })),
  };

  const challenges = [
    {
      problem: String(t('challenges.challenge1.problem')),
      solution: String(t('challenges.challenge1.solution'))
    },
    {
      problem: String(t('challenges.challenge2.problem')),
      solution: String(t('challenges.challenge2.solution'))
    },
    {
      problem: String(t('challenges.challenge3.problem')),
      solution: String(t('challenges.challenge3.solution'))
    },
    {
      problem: String(t('challenges.challenge4.problem')),
      solution: String(t('challenges.challenge4.solution'))
    }
  ];

  const features = [
    {
      title: String(t('features.feature1.title')),
      description: String(t('features.feature1.description'))
    },
    {
      title: String(t('features.feature2.title')),
      description: String(t('features.feature2.description'))
    },
    {
      title: String(t('features.feature3.title')),
      description: String(t('features.feature3.description'))
    },
    {
      title: String(t('features.feature4.title')),
      description: String(t('features.feature4.description'))
    },
    {
      title: String(t('features.feature5.title')),
      description: String(t('features.feature5.description'))
    },
    {
      title: String(t('features.feature6.title')),
      description: String(t('features.feature6.description'))
    }
  ];

  const benefits = [
    {
      title: String(t('benefits.benefit1.title')),
      description: String(t('benefits.benefit1.description'))
    },
    {
      title: String(t('benefits.benefit2.title')),
      description: String(t('benefits.benefit2.description'))
    },
    {
      title: String(t('benefits.benefit3.title')),
      description: String(t('benefits.benefit3.description'))
    },
    {
      title: String(t('benefits.benefit4.title')),
      description: String(t('benefits.benefit4.description'))
    }
  ];

  return (
    <SolutionPageTemplate
      audience={audience}
      tagline={String(t('tagline'))}
      description={String(t('description'))}
      challenges={challenges}
      features={features}
      benefits={benefits}
      cta={String(t('cta'))}
      labels={labels}
    />
  );
}
