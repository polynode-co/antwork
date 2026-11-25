import React from 'react';
import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { generatePageMetadata } from '@/lib/seo';
import { getMessages, createTranslator } from '@/lib/translations';
import { LandingHeader } from '@/components/landing/ai-native/landing-header';
import { LandingFooter } from '@/components/landing/ai-native/landing-footer';
import { PartnerApplicationForm } from '@/components/partners/partner-application-form';

/**
 * The partner program (#3401, decided 2026-11-25): 30% of every payment from
 * a customer a partner brings, recurring while they pay, paid out by hand
 * monthly. The rules stated here are the ones `src/lib/partners/` applies: the
 * 90-day window, the 60-day hold, customer referrals first, no self-referral.
 */

export const revalidate = 3600;

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = createTranslator(getMessages(locale), 'partners');
  return generatePageMetadata({
    locale,
    title: String(t('meta.title')),
    description: String(t('meta.description')),
    path: '/partners',
  });
}

const EYEBROW = 'font-mono text-[11px] font-semibold tracking-[0.14em] text-[#8C857D] uppercase';
const H2 = 'font-ibm-plex text-[24px] md:text-[28px] font-bold text-ink';

export default async function PartnersPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = createTranslator(getMessages(locale), 'partners');
  const offer = t.raw('offer.items') as string[];
  const steps = t.raw('how.steps') as Array<{ title: string; body: string }>;
  const rules = t.raw('rules.items') as string[];

  return (
    <div className="bg-[#FDFCF9] text-[#1A1A1A] min-h-screen">
      <LandingHeader />
      <main className="bg-paper">
        <section className="border-b border-rule px-[18px] md:px-10 pt-12 md:pt-16 pb-10 md:pb-[52px]">
          <div className="mx-auto flex w-full max-w-[1100px] flex-col gap-4">
            <span className={EYEBROW}>{t('hero.label')}</span>
            <h1 className="font-ibm-plex text-[38px] sm:text-[46px] md:text-[54px] font-bold leading-[1.04] text-ink">
              {t('hero.title')}
            </h1>
            <p className="max-w-[640px] font-sans text-[16px] md:text-[17px] leading-[27px] text-ink-soft">
              {t('hero.description')}
            </p>
            <a
              href="#apply"
              className="mt-2 inline-flex self-start rounded-[4px] bg-ink px-5 py-3 font-sans text-[14px] font-semibold text-paper"
            >
              {t('hero.cta')}
            </a>
          </div>
        </section>

        <section className="px-[18px] md:px-10 py-12 md:py-14 border-b border-rule">
          <div className="mx-auto grid w-full max-w-[1100px] grid-cols-1 gap-10 md:grid-cols-2">
            <div className="flex flex-col gap-4">
              <h2 className={H2}>{t('offer.title')}</h2>
              <ul className="flex flex-col gap-2.5 list-none p-0 m-0">
                {offer.map((item) => (
                  <li key={item} className="flex gap-2.5 font-sans text-[15px] leading-[24px] text-ink">
                    <span className="mt-[9px] h-1.5 w-1.5 shrink-0 rounded-full bg-flame" aria-hidden />
                    {item}
                  </li>
                ))}
              </ul>
            </div>
            <div className="flex flex-col gap-4">
              <h2 className={H2}>{t('who.title')}</h2>
              <p className="font-sans text-[15px] leading-[24px] text-ink-soft">{t('who.body')}</p>
            </div>
          </div>
        </section>

        <section className="px-[18px] md:px-10 py-12 md:py-14 border-b border-rule">
          <div className="mx-auto flex w-full max-w-[1100px] flex-col gap-6">
            <h2 className={H2}>{t('how.title')}</h2>
            <ol className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4 list-none p-0 m-0">
              {steps.map((step, i) => (
                <li key={step.title} className="flex flex-col gap-2 rounded-[4px] border-[1.5px] border-[#D8D3C9] bg-band p-5">
                  <span className="font-mono text-[11px] font-semibold text-flame">{String(i + 1).padStart(2, '0')}</span>
                  <h3 className="font-ibm-plex text-[17px] font-bold text-ink">{step.title}</h3>
                  <p className="font-sans text-[14px] leading-[22px] text-ink-soft">{step.body}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="px-[18px] md:px-10 py-12 md:py-14 border-b border-rule">
          <div className="mx-auto flex w-full max-w-[1100px] flex-col gap-4">
            <h2 className={H2}>{t('rules.title')}</h2>
            <ul className="flex flex-col gap-2.5 list-none p-0 m-0">
              {rules.map((item) => (
                <li key={item} className="flex gap-2.5 font-sans text-[15px] leading-[24px] text-ink">
                  <span className="mt-[9px] h-1.5 w-1.5 shrink-0 rounded-full bg-ink-muted" aria-hidden />
                  {item}
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section id="apply" className="px-[18px] md:px-10 py-12 md:py-16">
          <div className="mx-auto flex w-full max-w-[720px] flex-col gap-5 rounded-[4px] border-[1.5px] border-[#D8D3C9] bg-band p-6 sm:p-[34px]">
            <div className="flex flex-col gap-1.5">
              <h2 className={H2}>{t('form.title')}</h2>
              <p className="font-sans text-[14px] text-ink-soft">{t('form.intro')}</p>
            </div>
            <PartnerApplicationForm />
          </div>
        </section>
      </main>
      <LandingFooter />
    </div>
  );
}
