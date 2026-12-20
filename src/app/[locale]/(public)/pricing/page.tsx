'use client';

import React, { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { PlanGroups } from '@/components/pricing/plan-groups';
import { PlanCompare } from '@/components/pricing/plan-compare';
import { PricingFaq } from '@/components/pricing/pricing-faq';
import { PricingHeader, PricingHolidayBanner } from '@/components/pricing/pricing-header';
import { SelfHostNote } from '@/components/pricing/self-host-note';
import type { Interval } from '@/components/pricing/plan-prices';
import { planMoneyVars } from '@/lib/billing/plan-copy-vars';
import { useDisplayCurrency } from '@/components/pricing/use-display-currency';
import { useSubscriptionContext } from '@/contexts/subscription-context';
import { ProCheckoutStarter } from '@/components/billing/pro-checkout-starter';

/** The Pencil frame's order first (pricing, Agency, accounts, cancel, …), then the rest. */
const FAQ_KEYS = ['q2', 'q11', 'q3', 'q4', 'q6', 'q7', 'q1', 'q5', 'q9', 'q10', 'q8'] as const;

const GUTTER = 'px-4 sm:px-6 md:px-12 lg:px-[80px]';

/**
 * `/pricing`. The top is the Pencil frame "PRICING — Alt A · Two groups"
 * (`ikNom`): the hero with one monthly/yearly switch, the four plans "for your
 * brand", then Agency "for agencies". The compare table is "PRICING — Alt C ·
 * Table-first" (`qCXBb`); the FAQ is unchanged. The switch drives both the
 * plans and the table, so it lives here.
 */
export default function PricingPage() {
  const t = useTranslations('aiNative.pricingPage');
  const [interval, setBillingInterval] = useState<Interval>('month');
  const locale = useLocale();
  const { subscription } = useSubscriptionContext();
  // The FAQ quotes prices in the currency the cards show (#3411).
  const currency = useDisplayCurrency(subscription?.plans?.currency ?? null);
  const priceVars = planMoneyVars(currency, locale);

  return (
    <div className="bg-paper text-ink min-h-screen">
      {/* The header comes from layout.tsx: it is a server component and this page is not. */}
      <ProCheckoutStarter />

      <main>
        {/* The holiday sale's banner, then the hero; `relative isolate`: its snow fills the section behind the header (`heroSnow`). */}
        <PricingHolidayBanner />
        <section className={`${GUTTER} relative isolate overflow-hidden pt-16 md:pt-[72px] pb-8`}>
          <PricingHeader interval={interval} onIntervalChange={setBillingInterval} heroSnow />
        </section>

        {/* Wider than the text sections so each of the four cards keeps a readable width. */}
        <section className={`${GUTTER} mx-auto max-w-[1600px] pt-8 pb-24`}>
          <PlanGroups interval={interval} onIntervalChange={setBillingInterval} />
          <SelfHostNote className="mt-8" />
        </section>

        {/* As wide as the cards above it, so the two read as one block. */}
        <section className={`${GUTTER} mx-auto max-w-[1600px] pb-24`}>
          <PlanCompare interval={interval} />
        </section>

        <section className={`${GUTTER} mx-auto max-w-[1240px] pb-28`}>
          <PricingFaq
            eyebrow={t('faqEyebrow')}
            title={t('faqHeadline')}
            items={FAQ_KEYS.map((key) => ({
              question: t(`faq.${key}.q`),
              answer: t(`faq.${key}.a`, priceVars),
            }))}
          />
        </section>
      </main>

      {/* The footer, with this page's closing line, comes from layout.tsx:
          it is a server component and this page is not. */}
    </div>
  );
}
