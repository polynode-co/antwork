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

const GUTTER = 'px-6 md:px-12 lg:px-[120px]';
const STRIP_EYEBROW =
  'font-mono text-[10px] font-semibold tracking-[1.3px] uppercase text-[#8C857D]';

/**
 * A logo in the strip's muted register.
 *
 * The canvas draws these as flat #8C857D silhouettes, which a CSS mask would
 * reproduce exactly — but only for artwork that carries its own transparency.
 * Several of these assets are app icons whose artwork fills its bounds
 * (claude-logo.svg, threads), and those mask to a solid block: the shape that
 * identifies the brand is the *background*, not the alpha. Desaturating instead
 * keeps every mark legible and still stops twelve brand palettes competing with
 * the price. Colour returns on hover.
 */
function LogoMark({ src, name, size }: { src: string; name: string; size: number }) {
  return (
    <Image
      src={src}
      alt={name}
      title={name}
      width={size}
      height={size}
      style={{ width: size, height: size }}
      className="shrink-0 object-contain grayscale opacity-60 hover:grayscale-0 hover:opacity-100 transition-[filter,opacity]"
    />
  );
}

export default function PricingPage() {
  const t = useTranslations('aiNative.pricingPage');
  const headlineLines = t('headline').split('\n');

  return (
    <div className="bg-paper text-ink min-h-screen">
      <LandingHeader />

      <main>
        {/* Header. The headline IS the price — there is no second sentence that
            has to be read before the number means anything. Left-aligned: it
            reads as a statement of fact rather than a pitch. */}
        <section className={`${GUTTER} pt-16 md:pt-[84px] pb-11 flex flex-col items-start gap-5`}>
          <span className="font-mono text-[11px] font-semibold tracking-[1.4px] uppercase text-[#8C857D]">
            {t('eyebrow')}
          </span>
          <h1 className="font-ibm-plex font-bold text-ink text-[34px] sm:text-[44px] md:text-[54px] leading-[1.075] max-w-[820px]">
            {headlineLines.map((line, i) => (
              <React.Fragment key={i}>
                {line}
                {i < headlineLines.length - 1 && <br />}
              </React.Fragment>
            ))}
          </h1>
          <p className="font-sans text-[15px] md:text-[17px] leading-[26px] text-ink-soft max-w-[620px]">
            {t('description')}
          </p>
        </section>

        <section className={`${GUTTER} pb-[22px]`}>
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
        </section>

        {/* Where an account is driven from and where it posts. On a per-account
            page this is a pricing question — "is what I need in the price" —
            which is why it sits under the number and not in the footer. */}
        <section className={`${GUTTER} pt-1 pb-4 flex flex-col gap-5`}>
          <div className="w-full h-px bg-rule" />
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-8">
            <div className="flex flex-col gap-3.5 items-start">
              <span className={STRIP_EYEBROW}>{t('strip.drivenFrom')}</span>
              <div className="flex items-center gap-6 flex-wrap">
                {MCP_CLIENTS.map((client) => (
                  <LogoMark key={client.id} src={client.logo} name={client.name} size={26} />
                ))}
              </div>
            </div>
            <div className="flex flex-col gap-3.5 items-start md:items-end">
              <span className={STRIP_EYEBROW}>{t('strip.postedTo')}</span>
              <div className="flex items-center gap-[22px] flex-wrap">
                {POST_PLATFORMS.map((platform) => (
                  <LogoMark key={platform.slug} src={platform.logo} name={platform.name} size={23} />
                ))}
              </div>
            </div>
          </div>
        </section>

        <section className={`${GUTTER} pb-20`}>
          <p className="font-sans text-[13px] text-ink-muted text-center">
            {t('trust', { free: FREE_ACCOUNT_ALLOWANCE })}
          </p>
        </section>

        <section className={`${GUTTER} bg-band border-t border-rule py-24 md:py-28`}>
          <HouseFaq
            title={t('faqHeadline').split('\n').join(' ')}
            items={FAQ_KEYS.map((key) => ({
              question: t(`faq.${key}.q`),
              answer: t(`faq.${key}.a`),
            }))}
          />
        </section>

        <section className={`${GUTTER} border-t border-rule py-20 md:py-24`}>
          <div className="max-w-[860px] mx-auto flex flex-col items-center gap-6 text-center">
            <h2 className="font-ibm-plex font-bold text-ink text-[32px] md:text-[44px] leading-[1.08]">
              {t('closing.headline')}
            </h2>
            <p className="font-sans text-[15px] md:text-[16px] text-ink-soft">
              {t('closing.sub', { free: FREE_ACCOUNT_ALLOWANCE })}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <Link href="/login" className={raisedClass('primary', 'gap-2.5 px-8 py-3.5 rounded-[4px] font-sans text-[15px] font-semibold')}>
                {t('cta')}
                <ArrowRight className="w-4 h-4" />
              </Link>
              <Link href="/docs" className={raisedClass('neutral', 'px-8 py-3.5 rounded-[4px] font-sans text-[15px] font-medium')}>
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
