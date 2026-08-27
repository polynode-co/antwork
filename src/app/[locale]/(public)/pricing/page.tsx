'use client';

import React from 'react';
import Image from 'next/image';
import { useTranslations } from 'next-intl';
import { ArrowRight, ShieldCheck, Check } from 'lucide-react';
import { Link } from '@/i18n/routing';
import { AccountCalculator } from '@/components/pricing/account-calculator';
import { RateSection, RateRow } from '@/components/pricing/rate-card';
import { FREE_ACCOUNT_ALLOWANCE } from '@/lib/plan-limits';
import { ACCOUNT_PRICE_USD } from '@/components/pricing/plan-data';
import { POST_PLATFORMS } from '@/components/landing/ai-native/posts-to-grid';
import { LandingHeader } from '@/components/landing/ai-native/landing-header';
import { LandingFooter } from '@/components/landing/ai-native/landing-footer';
import { raisedClass, raisedCardClass } from '@/components/ui/raised-button';
import { Faq as HouseFaq, Eyebrow } from '@/components/marketing/page-sections';

/**
 * What is NOT metered. Under per-account pricing this list is the product, and
 * it is identical for everyone — there is no second tier to withhold anything
 * from, which is why the page no longer compares two columns.
 */
const UNMETERED_ITEMS = ['platforms', 'posts', 'workspaces', 'voice', 'tools', 'noCard'] as const;

/**
 * The included-features table. Every row's value is "Unlimited" or "Included"
 * on purpose: the table exists to show there is nothing to compare, which is a
 * harder claim to make in prose than to simply display.
 */
const FEATURE_ROWS = ['scheduling', 'analytics', 'workspaces', 'voice', 'mcp', 'media'] as const;

const FAQ_KEYS = ['q1', 'q2', 'q3', 'q4', 'q5', 'q6', 'q7', 'q8'] as const;

export default function PricingPage() {
  const t = useTranslations('aiNative.pricingPage');

  const headlineLines = t('headline').split('\n');
  const faqHeadlineLines = t('faqHeadline').split('\n');

  return (
    <div className="bg-[#FDFCF9] text-[#1A1A1A] min-h-screen">
      <LandingHeader />

      <main>
        {/* Hero */}
        <section className="px-6 md:px-12 lg:px-[72px] flex flex-col items-center gap-6 pt-20 md:pt-24 pb-16 md:pb-20">
          <Eyebrow>{t('eyebrow')}</Eyebrow>
          <h1 className="font-semibold text-[#1A1A1A] text-center text-[40px] sm:text-[56px] md:text-[68px] lg:text-[80px] leading-[1.04] tracking-[-0.025em] max-w-[1100px]">
            {headlineLines.map((line, i) => (
              <React.Fragment key={i}>
                {/* Second line steps back to muted so the sentence reads as a
                    correction — "not for seats" is the argument, not a shout. */}
                <span className={i > 0 ? 'text-[#8C857D]' : undefined}>{line}</span>
                {i < headlineLines.length - 1 && <br className="hidden sm:block" />}
              </React.Fragment>
            ))}
          </h1>
          <p className="font-sans text-[#555555] text-center text-[15px] md:text-[17px] leading-[1.6] max-w-[680px]">
            {t('description')}
          </p>
          <p className="font-sans text-[13.5px] text-[#777777]">
            {t('heroNote', { free: FREE_ACCOUNT_ALLOWANCE })}
          </p>
        </section>

        {/* Rate card + calculator. The table states the rule; the calculator
            prices a specific setup against it. Neither alone is enough — a
            calculator with no rule beside it is a number you cannot check. */}
        <section className="px-6 md:px-12 lg:px-[72px] pb-24 md:pb-28 border-t border-[#E5E2DC]">
          <div className="max-w-[1280px] mx-auto pt-16 md:pt-20 flex flex-col items-center gap-12">
            <div className={raisedCardClass('flex flex-col items-center gap-10 p-8 md:p-12 w-full max-w-[860px]')}>
              <RateSection label={t('rateCard.label')} caption={t('rateCard.caption')}>
                <RateRow
                  name={t('rateCard.freeTier.name', { free: FREE_ACCOUNT_ALLOWANCE })}
                  quantity={`× ${FREE_ACCOUNT_ALLOWANCE}`}
                  detail={t('rateCard.freeTier.detail')}
                  value={t('rateCard.freeTier.value')}
                  emphasis
                />
                <RateRow
                  name={t('rateCard.paidTier.name', { from: FREE_ACCOUNT_ALLOWANCE + 1 })}
                  detail={t('rateCard.paidTier.detail')}
                  value={t('rateCard.paidTier.value', { price: ACCOUNT_PRICE_USD })}
                />
              </RateSection>

              <div className="w-full h-px bg-[#EAE7E0]" />

              <AccountCalculator
                labels={{
                  legend: t('calculator.legend'),
                  perMonth: t('calculator.perMonth'),
                  included: t('calculator.included'),
                  accounts: (n: number) => t('calculator.accounts', { count: n }),
                  billed: (n: number) => t('calculator.billed', { count: n }),
                  freeNote: t('calculator.freeNote', { free: FREE_ACCOUNT_ALLOWANCE }),
                  average: (amount: string) => t('calculator.average', { amount }),
                }}
              />

              <Link href="/login" className={raisedClass('primary', 'gap-2.5 px-8 py-3.5 font-sans text-[15px] font-semibold')}>
                {t('cta')}
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>

            <div className="flex items-center gap-2.5">
              <ShieldCheck className="w-3.5 h-3.5 text-[#FF6D1F]" />
              <span className="font-sans text-[13px] font-medium text-[#777777]">
                {t('trust')}
              </span>
            </div>
          </div>
        </section>

        {/* What every account includes. */}
        <section className="bg-[#FAF7F1] border-t border-[#E5E2DC] px-6 md:px-12 lg:px-[72px] py-20 md:py-24">
          <div className="max-w-[860px] mx-auto flex flex-col gap-12">
            <RateSection label={t('features.label')} caption={t('features.caption')}>
              {FEATURE_ROWS.map((row) => (
                <RateRow
                  key={row}
                  name={t(`features.rows.${row}.name`)}
                  detail={t(`features.rows.${row}.detail`)}
                  value={t(`features.rows.${row}.value`)}
                />
              ))}
            </RateSection>

            {/* The short list stays: the table answers "how much of it do I
                get", these answer "what is never charged for". */}
            <div className="w-full flex flex-col gap-4">
              <span className="font-mono text-[10px] font-bold tracking-[0.18em] text-[#777777] uppercase">
                {t('everyPlan.label')}
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-3">
                {UNMETERED_ITEMS.map((item) => (
                  <span key={item} className="flex items-start gap-2.5">
                    <Check className="w-4 h-4 text-[#FF6D1F] shrink-0 mt-0.5" strokeWidth={2.5} />
                    <span className="font-sans text-[14px] text-[#1A1A1A]">
                      {t(`everyPlan.items.${item}`)}
                    </span>
                  </span>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Where an account can be connected. On a pricing page this is a
            buying question — "is the platform I need in the price" — not
            decoration, which is why it sits here and not only in the footer. */}
        <section className="border-t border-[#E5E2DC] px-6 md:px-12 lg:px-[72px] py-20 md:py-24">
          <div className="max-w-[860px] mx-auto flex flex-col gap-8">
            <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
              <span className="font-mono text-[10px] font-bold tracking-[0.18em] text-[#777777] uppercase">
                {t('platforms.label')}
              </span>
              <span className="font-mono text-[11px] text-[#9A948C]">· {t('platforms.caption')}</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {POST_PLATFORMS.map((platform) => (
                <div
                  key={platform.slug}
                  className="flex items-center gap-3 px-4 py-3.5 rounded-[10px] border border-[#EAE7E0] bg-white"
                >
                  <Image
                    src={platform.logo}
                    alt=""
                    width={18}
                    height={18}
                    className="w-[18px] h-[18px] object-contain shrink-0"
                  />
                  <span className="font-sans text-[14px] font-medium text-[#1A1A1A]">
                    {platform.name}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* FAQ — the site-wide <details> accordion, same device as the feature
            and solution pages. */}
        <section className="bg-[#FAF7F1] border-t border-[#E5E2DC] px-6 md:px-12 lg:px-[72px] py-24 md:py-28">
          <HouseFaq
            title={faqHeadlineLines.join(' ')}
            items={FAQ_KEYS.map((key) => ({
              question: t(`faq.${key}.q`),
              answer: t(`faq.${key}.a`),
            }))}
          />
        </section>

        {/* Closing band. The page previously ended into the footer, which asks
            someone who just read the whole rate card to scroll back up to act. */}
        <section className="border-t border-[#E5E2DC] px-6 md:px-12 lg:px-[72px] py-20 md:py-24">
          <div className="max-w-[860px] mx-auto flex flex-col items-center gap-6 text-center">
            <h2 className="font-semibold text-[#1A1A1A] text-[32px] md:text-[44px] leading-[1.08] tracking-[-0.02em]">
              {t('closing.headline')}
            </h2>
            <p className="font-sans text-[15px] md:text-[16px] text-[#555555]">
              {t('closing.sub', { free: FREE_ACCOUNT_ALLOWANCE })}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <Link href="/login" className={raisedClass('primary', 'gap-2.5 px-8 py-3.5 font-sans text-[15px] font-semibold')}>
                {t('cta')}
                <ArrowRight className="w-4 h-4" />
              </Link>
              <Link href="/docs" className={raisedClass('neutral', 'px-8 py-3.5 font-sans text-[15px] font-medium')}>
                {t('closing.docs')}
              </Link>
            </div>
          </div>
        </section>
      </main>

      <LandingFooter />
    </div>
  );
}
