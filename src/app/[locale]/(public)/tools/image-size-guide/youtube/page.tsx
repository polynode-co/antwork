import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import ImageSizeLeafPage, { imageSizeLeafMetadata } from '@/components/tools/image-size-guide/leaf-page';

export const revalidate = 3600;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params;
  setRequestLocale(locale);
  return imageSizeLeafMetadata(locale, 'youtube');
}

export default async function ImageSizeYoutubePage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <ImageSizeLeafPage locale={locale} platform="youtube" />;
}
