import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import CounterLeafPage, { counterLeafMetadata } from '@/components/tools/character-counter/leaf-page';
import { counterLeafFor } from '@/components/tools/character-counter/leaves';

export const revalidate = 3600;

const leaf = counterLeafFor('instagram')!;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params;
  setRequestLocale(locale);
  return counterLeafMetadata(locale, leaf);
}

export default async function CharacterCounterInstagramPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <CounterLeafPage locale={locale} leaf={leaf} />;
}
