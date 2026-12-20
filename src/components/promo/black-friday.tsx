'use client';

import { useState, useSyncExternalStore } from 'react';
import Image from 'next/image';
import { useLocale, useTranslations } from 'next-intl';
import { X } from 'lucide-react';
import { Link } from '@/i18n/routing';
import { useSubscriptionContext } from '@/contexts/subscription-context';
import { useAuth } from '@/components/auth/auth-context';
import { PLANS } from '@/lib/billing/entitlements';
import { offerFigures, promoOffer, type PromoOffer } from '@/lib/billing/black-friday-visibility';
import { useTimeLeft, type TimeLeft } from '@/components/pricing/offer-countdown';

/**
 * Black Friday, from the Pencil board "Black Friday · banner + countdown ·
 * 3 options", Option B "Orange stamp" (`fyOzA`): a brand-orange bar with Anty
 * cheering, the countdown as hard-shadow chips and a black button, a tilted
 * stamp card on the pricing hero, and a slim strip in the app.
 *
 * The window is `blackFridayOffer` in plans.json. Everything is decided in the
 * browser (the server snapshot is null), so a cached page never shows the offer
 * before it starts or after it ends.
 */

const ANTY_CHEER = '/brand/anty/cheer.svg';

const noSubscribe = () => () => {};
const readNow = () => Math.floor(Date.now() / 60_000) * 60_000;
const noNow = () => null;

/**
 * The offer this reader sees during Black Friday, or null when it is not
 * theirs to see (`promoOffer`): a founding-offer holder sees it as their
 * founding offer, everyone else as Black Friday. Read in the browser only.
 */
export function usePromoOffer(): PromoOffer | null {
  const now = useSyncExternalStore(noSubscribe, readNow, noNow);
  const { subscription } = useSubscriptionContext();
  const { user, loading: authLoading } = useAuth();
  // Until we know who is reading, show nothing: a signed-in payer must never
  // see the offer, not even while their session or plans summary loads.
  if (now === null || authLoading) return null;
  const plans = subscription?.billingModel === 'plans' ? (subscription.plans ?? null) : null;
  return promoOffer(now, plans, user !== null);
}

/** The words every surface fills in: the offer in money, and whose it is. */
function offerVars(kind: PromoOffer['kind'], locale: string) {
  const percent = PLANS.blackFridayOffer.percentOff;
  return { kind, percent, ...offerFigures(percent, locale) };
}

/** Hide a component once its countdown runs out, without a reload. */
function useLive(endsAt: string | null): TimeLeft | null {
  return useTimeLeft(endsAt ?? '');
}

const UNITS = ['days', 'hours', 'minutes', 'seconds'] as const;
const UNIT_KEY = { days: 'd', hours: 'h', minutes: 'm', seconds: 's' } as const;

/** The countdown as cream chips with an ink border and a 2px hard shadow. */
export function CountdownChips({ left, compact = false, tone = 'light' }: { left: TimeLeft; compact?: boolean; tone?: 'light' | 'dark' }) {
  const t = useTranslations('blackFriday');
  // Always to the second (Iker, 2026-11-19); compact only tightens the chips.
  // `compact` stays a prop so the bar and the strip can sit in less room.
  return (
    <span className={`inline-flex items-center ${compact ? 'gap-1' : 'gap-1.5'}`} aria-label={t('bar.countdownLabel')} aria-live="off">
      {UNITS.map((unit) => (
        <span
          key={unit}
          className={`inline-flex items-end gap-[2px] py-[3px] font-mono font-semibold ${
            tone === 'dark'
              ? 'border border-[#4A4A4A] bg-[#2A2A2A] text-white'
              : 'border-[1.5px] border-ink bg-paper text-ink shadow-[2px_2px_0_#1A1A1A]'
          } ${compact ? 'px-[5px]' : 'px-[7px]'}`}
        >
          <span className="text-[14px] leading-[18px] tabular-nums">{String(left[unit]).padStart(2, '0')}</span>
          <span className="text-[11px] leading-[16px]">{t(`units.${UNIT_KEY[unit]}`)}</span>
        </span>
      ))}
    </span>
  );
}

/** The bar above the site header on every public page. */
export function BlackFridayBar() {
  const t = useTranslations('blackFriday');
  const locale = useLocale();
  const offer = usePromoOffer();
  const left = useLive(offer?.endsAt ?? null);
  if (!offer || !left) return null;
  const vars = offerVars(offer.kind, locale);
  const { percent } = vars;
  return (
    <div className="bg-flame text-ink">
      <Link
        href="/pricing"
        className="mx-auto flex min-h-[52px] max-w-[1440px] items-center justify-center gap-3 px-4 py-2 sm:gap-[18px] sm:px-10"
      >
        <Image src={ANTY_CHEER} alt="" width={30} height={35} className="hidden h-[35px] w-[30px] shrink-0 sm:block" aria-hidden />
        <span className="font-ibm-plex text-[14px] font-semibold leading-tight sm:text-[16px]">
          <span className="hidden md:inline">{t('bar.message', vars)}</span>
          <span className="md:hidden">{t('bar.shortMessage', vars)}</span>
        </span>
        <CountdownChips left={left} compact />
        <span className="hidden bg-ink px-3 py-1.5 font-sans text-[13px] font-semibold text-paper sm:inline">
          {t('bar.cta', { percent })} →
        </span>
        <span className="font-sans text-[15px] font-semibold sm:hidden" aria-hidden>
          →
        </span>
      </Link>
    </div>
  );
}

/** The tilted stamp card on the pricing hero (and the landing's pricing section). */
export function BlackFridayStamp({ offer }: { offer: PromoOffer }) {
  const t = useTranslations('blackFriday');
  const locale = useLocale();
  const { endsAt } = offer;
  const left = useTimeLeft(endsAt);
  if (!left) return null;
  const vars = offerVars(offer.kind, locale);
  const date = new Date(endsAt).toLocaleDateString(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' });
  return (
    <div className="mt-2 flex -rotate-2 items-center gap-5 border-2 border-flame bg-flame-tint px-5 py-[18px] text-left shadow-[4px_4px_0_#1A1A1A] sm:px-7">
      <Image src={ANTY_CHEER} alt="" width={72} height={83} className="hidden h-[83px] w-[72px] shrink-0 sm:block" aria-hidden />
      <div className="flex flex-col gap-2">
        <span className="font-mono text-[12px] font-semibold uppercase tracking-[0.12em] text-[#C2410C]">
          {t('stamp.label', { ...vars, date })}
        </span>
        <span className="font-ibm-plex text-[20px] font-semibold leading-tight text-ink sm:text-[22px]">
          {t('stamp.title', vars)}
        </span>
        <span className="font-sans text-[13px] leading-[18px] text-ink-soft">{t('stamp.sub', vars)}</span>
        <CountdownChips left={left} />
      </div>
    </div>
  );
}

const DISMISS_KEY = 'antwork:black-friday-strip-hidden';
const readDismissed = () => {
  try {
    return window.localStorage.getItem(DISMISS_KEY);
  } catch {
    // error-reporting: log-only — storage blocked (private mode); the strip just shows
    return null;
  }
};
const noDismissed = () => null;

/** A slim strip at the top of the app for readers who can still take the offer. */
export function BlackFridayAppStrip() {
  const t = useTranslations('blackFriday');
  const locale = useLocale();
  const offer = usePromoOffer();
  const endsAt = offer?.endsAt ?? null;
  const left = useLive(endsAt);
  const stored = useSyncExternalStore(noSubscribe, readDismissed, noDismissed);
  const [hidden, setHidden] = useState(false);
  if (!offer || !endsAt || !left || hidden || stored === endsAt) return null;
  const vars = offerVars(offer.kind, locale);
  const dismiss = () => {
    setHidden(true);
    try {
      window.localStorage.setItem(DISMISS_KEY, endsAt);
    } catch {
      // error-reporting: log-only — storage blocked; hidden for this visit only
    }
  };
  return (
    <div className="flex shrink-0 items-center gap-3 bg-flame px-3 py-1.5 text-ink sm:px-4">
      <Link href="/billing" className="flex min-w-0 flex-1 items-center justify-center gap-3">
        <Image src={ANTY_CHEER} alt="" width={20} height={23} className="hidden h-[23px] w-[20px] shrink-0 sm:block" aria-hidden />
        <span className="truncate font-ibm-plex text-[13px] font-semibold">{t('app.message', vars)}</span>
        <span className="hidden sm:inline">
          <CountdownChips left={left} compact />
        </span>
        <span className="hidden shrink-0 bg-ink px-2.5 py-1 font-sans text-[12px] font-semibold text-paper md:inline">
          {t('app.cta')} →
        </span>
      </Link>
      <button type="button" onClick={dismiss} aria-label={t('app.dismiss')} className="shrink-0 p-1 text-ink hover:opacity-70">
        <X className="h-4 w-4" aria-hidden />
      </button>
    </div>
  );
}
