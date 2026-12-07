import React from 'react';
import { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { setRequestLocale } from 'next-intl/server';
import { generatePageMetadata } from '@/lib/seo';
import { getMessages, createTranslator } from '@/lib/translations';
import { LandingHeader } from '@/components/landing/ai-native/landing-header';
import { LandingFooter } from '@/components/landing/ai-native/landing-footer';
import { AppsumoRedeem } from '@/components/appsumo/appsumo-redeem';
import { appsumoRedemptionEnabled, normalizeAppsumoCode } from '@/lib/billing/appsumo-codes';
import { LIFETIME_TIERS, PAID_PLAN_NAMES } from '@/lib/billing/entitlements';

/**
 * Where an AppSumo buyer lands after Redeem (#2878): sign up or in, enter the
 * code (or arrive with `?code=`), and the account's lifetime plan goes up one
 * tier per code, up to four (`PLANS.lifetime.tiers`). Not found while redemption is off here
 * (`appsumoRedemptionEnabled`: on in dev, off in prd until the launch), and
 * never indexed: it is for buyers holding a code.
 */

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = createTranslator(getMessages(locale), 'appsumo');
  return generatePageMetadata({
    locale,
    title: String(t('meta.title')),
    description: String(t('meta.description')),
    path: '/appsumo',
    noIndex: true,
  });
}

const EYEBROW = 'font-mono text-[11px] font-semibold tracking-[0.14em] text-[#8C857D] uppercase';
const H2 = 'font-ibm-plex text-[22px] md:text-[26px] font-bold text-ink';

export default async function AppsumoPage(props: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ code?: string | string[] }>;
}) {
  if (!appsumoRedemptionEnabled()) notFound();
  const { locale } = await props.params;
  setRequestLocale(locale);
  const search = await props.searchParams;
  const t = createTranslator(getMessages(locale), 'appsumo');
  const raw = Array.isArray(search.code) ? search.code[0] : search.code;
  // Only something that reads as a code is put back in the box.
  const initialCode = normalizeAppsumoCode(raw) ?? '';
  const included = t.raw('included.items') as string[];
  const steps = t.raw('steps.items') as string[];

  return (
    <div className="bg-[#FDFCF9] text-[#1A1A1A] min-h-screen">
      <LandingHeader />
      <main className="bg-paper">
        <section className="border-b border-rule px-[18px] md:px-10 pt-12 md:pt-16 pb-10">
          <div className="mx-auto flex w-full max-w-[880px] flex-col gap-4">
            <span className={EYEBROW}>{t('hero.label')}</span>
            <h1 className="font-ibm-plex text-[36px] sm:text-[44px] font-bold leading-[1.05] text-ink">{t('hero.title')}</h1>
            <p className="max-w-[640px] font-sans text-[16px] md:text-[17px] leading-[27px] text-ink-soft">
              {t('hero.description')}
            </p>
          </div>
        </section>

        <section className="px-[18px] md:px-10 py-10 md:py-12 border-b border-rule">
          <div className="mx-auto w-full max-w-[880px] rounded-[4px] border-[1.5px] border-[#D8D3C9] bg-band p-6 sm:p-[30px]">
            <h2 className={`${H2} mb-4`}>{t('redeem.title')}</h2>
            <AppsumoRedeem initialCode={initialCode} />
          </div>
        </section>

        <section className="px-[18px] md:px-10 py-10 md:py-12 border-b border-rule">
          <div className="mx-auto flex w-full max-w-[880px] flex-col gap-5">
            <h2 className={H2}>{t('tiers.title')}</h2>
            <ol className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4 list-none p-0 m-0">
              {LIFETIME_TIERS.map((tier, i) => (
                <li key={tier.plan} className="flex flex-col gap-1.5 rounded-[4px] border-[1.5px] border-[#D8D3C9] bg-band p-5">
                  <span className="font-mono text-[11px] font-semibold text-flame">{t('tiers.codes', { count: i + 1 })}</span>
                  <h3 className="font-ibm-plex text-[19px] font-bold text-ink">{PAID_PLAN_NAMES[tier.plan]}</h3>
                  <p className="font-sans text-[14px] leading-[22px] text-ink-soft">
                    {t('tiers.detail', { accounts: tier.accounts, gb: tier.mediaStorageGb })}
                  </p>
                  {tier.plan === 'agency' && (
                    <p className="font-sans text-[14px] leading-[22px] text-ink-soft">{t('tiers.agency')}</p>
                  )}
                </li>
              ))}
            </ol>
            <ul className="flex flex-col gap-2.5 list-none p-0 m-0">
              {included.map((item) => (
                <li key={item} className="flex gap-2.5 font-sans text-[15px] leading-[24px] text-ink">
                  <span className="mt-[9px] h-1.5 w-1.5 shrink-0 rounded-full bg-flame" aria-hidden />
                  {item}
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="px-[18px] md:px-10 py-10 md:py-12 border-b border-rule">
          <div className="mx-auto grid w-full max-w-[880px] grid-cols-1 gap-10 md:grid-cols-2">
            <div className="flex flex-col gap-4">
              <h2 className={H2}>{t('steps.title')}</h2>
              <ol className="flex flex-col gap-2.5 list-none p-0 m-0">
                {steps.map((step, i) => (
                  <li key={step} className="flex gap-3 font-sans text-[15px] leading-[24px] text-ink">
                    <span className="font-mono text-[12px] font-semibold text-flame pt-[3px]">{String(i + 1).padStart(2, '0')}</span>
                    {step}
                  </li>
                ))}
              </ol>
            </div>
            <div className="flex flex-col gap-4">
              <h2 className={H2}>{t('x.title')}</h2>
              <p className="font-sans text-[15px] leading-[24px] text-ink-soft">{t('x.body')}</p>
            </div>
          </div>
        </section>
      </main>
      <LandingFooter />
    </div>
  );
}
