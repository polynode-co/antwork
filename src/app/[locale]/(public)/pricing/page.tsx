'use client';

import React, { useState } from 'react';
import { useTranslations } from 'next-intl';
import Image from 'next/image';
import { PlanGroups } from '@/components/pricing/plan-groups';
import { PLATFORM_BRAND, PLATFORM_ORDER } from '@/components/socials/platform-brand';
import { PlanCompare } from '@/components/pricing/plan-compare';
import { PricingFaq } from '@/components/pricing/pricing-faq';
import { BracketLabel, IntervalToggle } from '@/components/pricing/plan-card';
import type { Interval } from '@/components/pricing/plan-prices';
import { PLAN_COPY_VARS as PRICING_VARS } from '@/lib/billing/plan-copy-vars';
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
          <div className="pt-4">
            <IntervalToggle
              value={interval}
              onChange={setBillingInterval}
              label={t('plans.intervalLabel')}
              monthly={t('plans.monthly')}
              yearly={t('plans.yearly')}
              save={t('plans.yearlySave', PRICING_VARS)}
            />
          </div>
          {/* Every network, said with logos instead of a sentence. Decorative: the
              compare table's networks row carries it for screen readers. */}
          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 pt-6" aria-hidden>
            {PLATFORM_ORDER.map((platform) => (
              <Image
                key={platform}
                src={PLATFORM_BRAND[platform].logo}
                alt=""
                width={16}
                height={16}
                className="h-4 w-4 object-contain opacity-45 grayscale"
              />
            ))}
          </div>
        </section>

        {/* Wider than the text sections so each of the four cards keeps a readable width. */}
        <section className={`${GUTTER} mx-auto max-w-[1600px] pt-8 pb-24`}>
          <PlanGroups interval={interval} onIntervalChange={setBillingInterval} />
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
