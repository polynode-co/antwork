import React from 'react';
import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { SocialRoutePage, socialMetadata } from '@/components/socials/social-route';
import { automationClientsForPlatform } from '@/lib/automation-pages';
import { toolsForPlatform } from '@/lib/cross-links';

export const revalidate = 3600;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params;
  setRequestLocale(locale);
  return socialMetadata('pinterest', locale);
}

export default async function Page({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  return (
    <SocialRoutePage
      slug="pinterest"
      locale={locale}
      automations={automationClientsForPlatform('pinterest')}
      tools={toolsForPlatform('pinterest')}
    />
  );
}
