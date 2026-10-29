'use client';

import React, { useState } from 'react';
import { useTranslations } from 'next-intl';
import { PlanCards } from '@/components/pricing/plan-cards';
import { PlanCompare } from '@/components/pricing/plan-compare';
import { PricingFaq } from '@/components/pricing/pricing-faq';
import { BracketLabel } from '@/components/pricing/plan-card';
import type { Interval } from '@/components/pricing/plan-prices';
import { PLAN_COPY_VARS as PRICING_VARS } from '@/lib/billing/plan-copy-vars';
import { ProCheckoutStarter } from '@/components/billing/pro-checkout-starter';

/** The Pencil frame's order first (pricing, Agency, accounts, cancel, …), then the rest. */
const FAQ_KEYS = ['q2', 'q11', 'q3', 'q4', 'q6', 'q7', 'q1', 'q5', 'q9', 'q10', 'q8'] as const;

const GUTTER = 'px-4 sm:px-6 md:px-12 lg:px-[80px]';

/**
 * `/pricing`, built from the Pencil frame "PRICING — Postiz structure, Antwork
 * style" (`x46UG3`): the four plan cards under one monthly/yearly switch, the
 * compare table, and the FAQ. The switch drives both the cards and the
 * table, so it lives here.
 */
export default function PricingPage() {
  const t = useTranslations('aiNative.pricingPage');
  const [interval, setBillingInterval] = useState<Interval>('month');

  return (
    <div className="bg-paper text-ink min-h-screen">
      {/* The header comes from layout.tsx: it is a server component and this page is not. */}
      <ProCheckoutStarter />

      <main>
        <section className={`${GUTTER} pt-16 md:pt-[72px] pb-8 flex flex-col items-center text-center gap-4`}>
          <BracketLabel>{t('eyebrow')}</BracketLabel>
          <h1 className="font-ibm-plex font-light text-ink text-[34px] sm:text-[44px] md:text-[54px] leading-[1.1] max-w-[1040px] text-balance">
            {t('headline')}
          </h1>
          <p className="font-sans text-[15px] md:text-[17px] leading-[26px] text-ink-soft max-w-[560px]">
            {t('description', PRICING_VARS)}
          </p>
        </section>

        {/* Five cards: wider than the text sections so each card keeps a readable width. */}
        <section className={`${GUTTER} mx-auto max-w-[1600px] pb-24`}>
          <PlanCards interval={interval} onIntervalChange={setBillingInterval} />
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
              answer: t(`faq.${key}.a`, PRICING_VARS),
            }))}
          />
        </section>
      </main>

      {/* The footer, with this page's closing line, comes from layout.tsx:
          it is a server component and this page is not. */}
    </div>
  );
}
