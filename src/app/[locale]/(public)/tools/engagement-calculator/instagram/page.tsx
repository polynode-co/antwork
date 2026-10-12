import React from 'react';
import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import EngagementLeafPage, { leafMetadata } from '@/components/tools/engagement-calculator/leaf-page';
import { leafFor } from '@/components/tools/engagement-calculator/leaves';

export const revalidate = 3600;

const leaf = leafFor('instagram')!;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params;
  setRequestLocale(locale);
  return leafMetadata(locale, leaf);
}

export default async function EngagementCalculatorInstagramPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <EngagementLeafPage locale={locale} leaf={leaf} />;
}
