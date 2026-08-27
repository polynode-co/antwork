'use client';

import React from 'react';
import Image from 'next/image';
import { useTranslations } from 'next-intl';
import { ArrowRight } from 'lucide-react';
import { Link } from '@/i18n/routing';
import { PricingCalculator } from '@/components/pricing/pricing-calculator';
import { FREE_ACCOUNT_ALLOWANCE } from '@/lib/plan-limits';
import { ACCOUNT_PRICE_USD } from '@/components/pricing/plan-data';
import { POST_PLATFORMS } from '@/components/landing/ai-native/posts-to-grid';
import { MCP_CLIENTS } from '@/lib/mcp-install';
import { LandingHeader } from '@/components/landing/ai-native/landing-header';
import { LandingFooter } from '@/components/landing/ai-native/landing-footer';
import { raisedClass } from '@/components/ui/raised-button';
import { Faq as HouseFaq } from '@/components/marketing/page-sections';

const FEATURE_KEYS = ['posts', 'workspaces', 'platforms'] as const;
const FAQ_KEYS = ['q1', 'q2', 'q3', 'q4', 'q5', 'q6', 'q7', 'q8'] as const;

/** Logo row shared by both halves of the "works with" strip. */
function LogoStrip({ label, items }: { label: string; items: { name: string; logo: string }[] }) {
  return (
    <div className="flex items-center gap-4 min-w-0">
      <span className="font-mono text-[10px] font-semibold tracking-[0.16em] text-[#8C857D] uppercase shrink-0">
        {label}
      </span>
      <div className="flex items-center gap-3.5 flex-wrap">
        {items.map((item) => (
          <Image
            key={item.name}
            src={item.logo}
            alt={item.name}
            title={item.name}
            width={20}
            height={20}
            className="w-5 h-5 object-contain opacity-55 hover:opacity-100 transition-opacity"
          />
        ))}
      </div>
    </div>
  );
}

export default function PricingPage() {
  const t = useTranslations('aiNative.pricingPage');
  const headlineLines = t('headline').split('\n');

  return (
    <div className="bg-[#FDFCF9] text-[#1A1A1A] min-h-screen">
      <LandingHeader />

      <main>
        {/* Header. The headline IS the price — there is no second sentence that
            has to be read before the number makes sense. */}
        <section className="px-6 md:px-12 lg:px-[72px] flex flex-col items-center gap-5 pt-20 md:pt-24 pb-12 md:pb-14">
          <span className="font-mono text-[11px] font-semibold tracking-[0.16em] text-[#8C857D] uppercase">
            {t('eyebrow')}
          </span>
          <h1 className="font-semibold text-[#1A1A1A] text-center text-[34px] sm:text-[44px] md:text-[54px] leading-[1.08] tracking-[-0.025em] max-w-[900px]">
            {headlineLines.map((line, i) => (
              <React.Fragment key={i}>
                {line}
                {i < headlineLines.length - 1 && <br />}
              </React.Fragment>
            ))}
          </h1>
          <p className="font-sans text-[#555555] text-center text-[15px] md:text-[17px] leading-[1.6] max-w-[660px]">
            {t('description')}
          </p>
        </section>

        <section className="px-6 md:px-12 lg:px-[72px] pb-14 md:pb-16">
          <div className="max-w-[1280px] mx-auto">
            <PricingCalculator
              labels={{
                calcLabel: t('calculator.label'),
                free: t('calculator.free'),
                priceEyebrow: t('calculator.priceEyebrow'),
                perMonth: t('calculator.perMonth'),
                formulaFree: t('calculator.formulaFree', { free: FREE_ACCOUNT_ALLOWANCE }),
                formulaPaid: (count: number) =>
                  t('calculator.formulaPaid', { count, price: ACCOUNT_PRICE_USD }),
                formulaTotal: (total: number) => t('calculator.formulaTotal', { total }),
                cta: t('calculator.cta', { free: FREE_ACCOUNT_ALLOWANCE }),
                decrease: t('calculator.decrease'),
                increase: t('calculator.increase'),
                features: FEATURE_KEYS.map((key) => ({
                  title: t(`calculator.features.${key}.title`),
                  sub: t(`calculator.features.${key}.sub`),
                })),
                listEyebrow: t('priceList.eyebrow'),
                listAccounts: (n: number) => t('priceList.accounts', { count: n }),
                listFree: t('priceList.free'),
                listNote: t('priceList.note', { price: ACCOUNT_PRICE_USD }),
              }}
            />
          </div>
        </section>

        {/* Where the accounts come from and go to. On a per-account page this
            is a pricing question — "is what I need in the price" — not a logo
            wall. */}
        <section className="px-6 md:px-12 lg:px-[72px] pb-8">
          <div className="max-w-[1280px] mx-auto flex flex-col gap-6">
            <div className="w-full h-px bg-[#E5E2DC]" />
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-6">
              <LogoStrip label={t('strip.drivenFrom')} items={MCP_CLIENTS} />
              <LogoStrip label={t('strip.postedTo')} items={POST_PLATFORMS} />
            </div>
          </div>
        </section>

        <section className="px-6 md:px-12 lg:px-[72px] pb-20 md:pb-24">
          <p className="max-w-[1280px] mx-auto font-sans text-[13px] text-[#777777] text-center">
            {t('trust', { free: FREE_ACCOUNT_ALLOWANCE })}
          </p>
        </section>

        <section className="bg-[#FAF7F1] border-t border-[#E5E2DC] px-6 md:px-12 lg:px-[72px] py-24 md:py-28">
          <HouseFaq
            title={t('faqHeadline').split('\n').join(' ')}
            items={FAQ_KEYS.map((key) => ({
              question: t(`faq.${key}.q`),
              answer: t(`faq.${key}.a`),
            }))}
          />
        </section>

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
