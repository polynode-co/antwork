import React from 'react';
import { PublicLayoutClient } from '@/components/layout/public-layout-client';
import { CriticalStyles, FullStylesheet } from '@/components/layout/critical-styles';
import { IntlScope } from '@/i18n/intl-scope';
import { holidaySaleNow } from '@/lib/billing/holiday-offer';

export default async function PublicLayout({
  children,
  params,
}: {
  children: React.ReactNode
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params;
  // The holiday sale, read here so its top bar is in the HTML and takes its
  // room before anything loads. The bar re-checks in the browser (a payer, a
  // later switch-off through `HOLIDAY_OFFER`, the deadline passing).
  const holiday = holidaySaleNow();
  return (
    <IntlScope scope="public" locale={locale}>
      {/* The CSS, inline, so the first paint waits on no stylesheet request;
          the full sheet follows at the first interaction (#3355). */}
      <CriticalStyles />
      <FullStylesheet />
      <PublicLayoutClient holidayOffer={holiday}>{children}</PublicLayoutClient>
    </IntlScope>
  );
}
