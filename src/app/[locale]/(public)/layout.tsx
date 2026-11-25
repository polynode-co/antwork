import React from 'react';
import { PublicLayoutClient } from '@/components/layout/public-layout-client';
import { CriticalStyles, FullStylesheet } from '@/components/layout/critical-styles';
import { IntlScope } from '@/i18n/intl-scope';

export default async function PublicLayout({
  children,
  params,
}: {
  children: React.ReactNode
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params;
  return (
    <IntlScope scope="public" locale={locale}>
      {/* The CSS, inline, so the first paint waits on no stylesheet request;
          the full sheet follows at the first interaction (#3355). */}
      <CriticalStyles />
      <FullStylesheet />
      <PublicLayoutClient>{children}</PublicLayoutClient>
    </IntlScope>
  );
}
