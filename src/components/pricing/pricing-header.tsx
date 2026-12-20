'use client';

import Image from 'next/image';
import { useLocale, useTranslations } from 'next-intl';
import { PLATFORM_BRAND, PUBLIC_PLATFORM_ORDER } from '@/components/socials/platform-brand';
import { PLAN_COPY_VARS } from '@/lib/billing/plan-copy-vars';
import { BracketLabel, IntervalToggle } from './plan-card';
import { usePlanReader } from './plan-cards';
import { BlackFridayStamp, usePromoOffer } from '@/components/promo/black-friday';
import { HolidayBanner, SnowFloor, Snowfall } from '@/components/promo/holiday';
import { offerFigures } from '@/lib/billing/black-friday-visibility';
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
  heroSnow = false,
}: {
  interval: Interval;
  onIntervalChange: (value: Interval) => void;
  as?: 'h1' | 'h2';
  /**
   * During the holiday sale, snow across the whole hero, edge to edge: the
   * canvas fills the nearest positioned ancestor (`/pricing`'s hero section,
   * which is `relative`), behind the text. Off on the landing's pricing block.
   */
  heroSnow?: boolean;
}) {
  const t = useTranslations('aiNative.pricingPage');
  const locale = useLocale();
  // A reader who still holds the founding offer, or any visitor during the
  // launch window, sees what yearly saves them, and that it ends.
  const yearlyOffer = usePlanReader().yearlyOffer;
  // During Black Friday the stamp shows for every reader who can take it: a
  // founding-offer holder sees it under that name, everyone else as Black Friday.
  const promo = usePromoOffer();
  // The holiday sale (`holiday-offer.ts`): snow across the hero and a bank of it along the bottom.
  const snowing = heroSnow && !promo && yearlyOffer?.kind === 'holiday';
  const offer = yearlyOffer
    ? {
        percent: yearlyOffer.percentOff,
        date: new Date(yearlyOffer.endsAt).toLocaleDateString(locale, { day: 'numeric', month: 'long', timeZone: 'UTC' }),
      }
    : null;
  return (
    <div className="flex flex-col items-center gap-4 text-center">
      {snowing ? (
        <>
          <Snowfall className="pointer-events-none absolute inset-0 -z-10 h-full w-full" floor={FLOOR_PX} />
          <SnowFloor className="absolute inset-x-0 bottom-0 -z-10 h-[26px] w-full sm:h-[40px]" />
        </>
      ) : null}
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
      {promo ? (
        // Black Friday: Option B's tilted stamp, for every reader who is not
        // paying (visitors, Free, trials, founding-offer holders).
        <BlackFridayStamp offer={promo} />
      ) : offer && yearlyOffer?.kind !== 'holiday' ? (
        <p className="max-w-[560px] font-sans text-[14px] font-medium text-flame">
          {t(
            yearlyOffer?.kind === 'launch'
              ? 'plans.launchOfferLine'
              : yearlyOffer?.kind === 'trial_end'
                ? 'plans.trialEndOfferLine'
                : 'plans.offerLine',
            {
              ...PLAN_COPY_VARS,
              ...offer,
              ...offerFigures(offer.percent, locale),
            },
          )}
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
      {/* Room for the snow bank, so it never sits on the logos or the plans below. */}
      {snowing ? <div aria-hidden className="h-2 sm:h-4" /> : null}
    </div>
  );
}

/** The snow bank's height on a wide screen, where flakes land and fade. */
const FLOOR_PX = 40;

/**
 * The holiday sale's slim banner across the top of `/pricing`'s hero (Pencil
 * "Hero alt 4"), for whoever can take it; nothing otherwise, or during Black
 * Friday.
 */
export function PricingHolidayBanner() {
  const yearlyOffer = usePlanReader().yearlyOffer;
  const promo = usePromoOffer();
  return !promo && yearlyOffer?.kind === 'holiday' ? <HolidayBanner offer={yearlyOffer} /> : null;
}
