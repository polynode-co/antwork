import React from 'react';
import { setRequestLocale } from 'next-intl/server';
import { getMessages, createTranslator } from '@/lib/translations';
import { generatePageMetadata } from '@/lib/seo';
import { LegalPageLayout, P, List, type LegalSection } from '@/components/legal/legal-page-layout';

/**
 * The referral program's terms (#2618, decided 2026-11-11): account credit of
 * 30% of each referred payment, no minimum, no self-referral. The rules here
 * are the ones `lib/referrals/referral-credit.ts` applies.
 */
export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = createTranslator(getMessages(locale), 'referralTerms');
  return generatePageMetadata({
    locale,
    title: `${t('title')} - Antwork`,
    description: t('description'),
    path: '/referral-terms',
  });
}

const SECTIONS = ['how', 'earning', 'counts', 'credit', 'self', 'abuse', 'changes'] as const;

export default async function ReferralTermsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const messages = getMessages(locale);
  const t = createTranslator(messages, 'referralTerms');
  const s = createTranslator(messages, 'referralTerms.sections');

  const sections: LegalSection[] = SECTIONS.map((id) => ({
    id,
    title: s(`${id}.title`),
    content: (
      <>
        <P>{s(`${id}.content`)}</P>
        {Array.isArray(s.raw(`${id}.items`)) ? <List items={s.raw(`${id}.items`) as string[]} /> : null}
      </>
    ),
  }));

  return (
    <LegalPageLayout
      title={t('title').toLowerCase()}
      subtitle={t('subtitle').toLowerCase()}
      lastUpdated={new Date(Date.UTC(2026, 10, 11)).toLocaleDateString(locale, { month: 'long', year: 'numeric' }).toLowerCase()}
      sections={sections}
      contactEmail="iker.gonzalez@antwork.io"
    />
  );
}
