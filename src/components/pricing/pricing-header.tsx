'use client';

import Image from 'next/image';
import { useLocale, useTranslations } from 'next-intl';
import { PLATFORM_BRAND, PUBLIC_PLATFORM_ORDER } from '@/components/socials/platform-brand';
import { PLAN_COPY_VARS } from '@/lib/billing/plan-copy-vars';
import { BracketLabel, IntervalToggle } from './plan-card';
import { usePlanReader } from './plan-cards';
import { OfferCountdown } from './offer-countdown';
import type { Interval } from './plan-prices';

/**
 * The pricing hero from the Pencil frame "PRICING — Alt A · Two groups"
 * (`ikNom`): eyebrow, headline, one line of copy, the monthly/yearly switch and
 * every network as a logo. `/pricing` renders it as the page's `h1`; the
 * landing's pricing section renders the same one as an `h2`.
 */
export function PricingHeader({
  interval,
  onIntervalChange,
  as: Heading = 'h1',
}: {
  interval: Interval;
  onIntervalChange: (value: Interval) => void;
  as?: 'h1' | 'h2';
}) {
  const t = useTranslations('aiNative.pricingPage');
  const locale = useLocale();
  // A reader who still holds the founding offer, or any visitor during the
  // launch window, sees what yearly saves them, and that it ends.
  const yearlyOffer = usePlanReader().yearlyOffer;
  const offer = yearlyOffer
    ? {
        percent: yearlyOffer.percentOff,
        date: new Date(yearlyOffer.endsAt).toLocaleDateString(locale, { day: 'numeric', month: 'long', timeZone: 'UTC' }),
      }
    : null;
  return (
    <div className="flex flex-col items-center gap-4 text-center">
      <BracketLabel>{t('eyebrow')}</BracketLabel>
      <Heading className="font-ibm-plex font-light text-ink text-[34px] sm:text-[44px] md:text-[54px] leading-[1.1] max-w-[1040px] text-balance">
        {t('headline')}
      </Heading>
      <p className="font-sans text-[15px] md:text-[17px] leading-[26px] text-ink-soft max-w-[560px]">
        {t('description', PLAN_COPY_VARS)}
      </p>
      <div className="pt-4">
        <IntervalToggle
          value={interval}
          onChange={onIntervalChange}
          label={t('plans.intervalLabel')}
          monthly={t('plans.monthly')}
          yearly={t('plans.yearly')}
          save={
            offer ? t('plans.yearlyOffer', offer) : t('plans.yearlySave', PLAN_COPY_VARS)
          }
        />
      </div>
      {offer && yearlyOffer?.kind === 'black_friday' ? (
        // Black Friday: a banner with the end and a countdown, for every
        // reader who is not paying (visitors, Free, trials).
        <div className="flex max-w-[560px] flex-col items-center gap-1 rounded-md border border-flame/40 bg-flame/5 px-5 py-3">
          <p className="font-sans text-[15px] font-semibold text-flame">
            {t('plans.blackFriday.title', { percent: offer.percent })}
          </p>
          <p className="font-sans text-[14px] text-ink-soft">
            {t('plans.blackFriday.line', { ...PLAN_COPY_VARS, ...offer })}
          </p>
          <OfferCountdown
            endsAt={yearlyOffer.endsAt}
            className="font-jetbrains text-[12px] uppercase tracking-wide text-flame"
            format={(left) => t('plans.blackFriday.endsIn', left)}
          />
        </div>
      ) : offer ? (
        <p className="max-w-[560px] font-sans text-[14px] font-medium text-flame">
          {t(yearlyOffer?.kind === 'launch' ? 'plans.launchOfferLine' : 'plans.offerLine', { ...PLAN_COPY_VARS, ...offer })}
        </p>
      ) : null}
      {/* Every network, said with logos instead of a sentence. Decorative: the
          compare table's networks row carries it for screen readers. */}
      <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 pt-6" aria-hidden>
        {PUBLIC_PLATFORM_ORDER.map((platform) => (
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
    </div>
  );
}
