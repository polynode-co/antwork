import React from 'react';
import { PublicLayoutClient } from '@/components/layout/public-layout-client';
import { IntlScope } from '@/i18n/intl-scope';

export default async function PublicLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  return (
    <IntlScope scope="public" locale={locale}>
      <PublicLayoutClient>{children}</PublicLayoutClient>
    </IntlScope>
  );
}
