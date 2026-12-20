'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import Image from 'next/image';
import { useLocale, useTranslations } from 'next-intl';
import { X } from 'lucide-react';
import { Link } from '@/i18n/routing';
import { useSubscriptionContext } from '@/contexts/subscription-context';
import { offerFigures } from '@/lib/billing/black-friday-visibility';
import { PAID_PLAN_NAMES } from '@/lib/billing/entitlements';
import { HOLIDAY_OFFER_KIND } from '@/lib/billing/holiday-offer';
import { whenPostHogReady } from '@/lib/posthog-ready';
import { trackEvent } from '@/lib/analytics';
import { EVENTS } from '@/lib/events';
import { useTimeLeft } from '@/components/pricing/offer-countdown';
import { CountdownChips } from '@/components/promo/black-friday';

/**
 * The holiday sale (`billing/holiday-offer.ts`), from the Pencil board
 * "Holiday sale · pricing, in-app, email (2026-12-20)" in antwork.pen: a card
 * on the pricing hero with Antwork's own line-drawn ants in Santa hats
 * carrying a gift (`public/brand/holiday/ants-gift.svg`, drawn in Pencil, not
 * generated), a pine-and-orange-bauble garland on its top edge and a gentle
 * snowfall, and a slim strip in the app. The offer itself always comes from
 * the server (a visitor's `/api/billing/launch-offer`, a signed-in reader's
 * plans summary), so `HOLIDAY_OFFER` can switch it off or move its end
 * without a deploy, and a payer never sees it.
 */

const ANTS = '/brand/holiday/ants-gift.svg';
const GARLAND = '/brand/holiday/garland.svg';

/** The offer as the plan pages hold it (`YearlyOfferShown` of kind `holiday`). */
export interface HolidayOfferShown {
  percentOff: number;
  endsAt: string;
}

/** "December 31" / "31 de diciembre": the last day, on Madrid's clock, where the sale is set. */
function lastDay(endsAt: string, locale: string): string {
  return new Date(endsAt).toLocaleDateString(locale === 'es' ? 'es-ES' : 'en-US', {
    day: 'numeric',
    month: 'long',
    timeZone: 'Europe/Madrid',
  });
}

const reducedMotionQuery = '(prefers-reduced-motion: reduce)';

/**
 * Light snow falling behind the card's content: a canvas sized to its box,
 * so it never moves the layout. Drawn only while the card is on screen and
 * the tab is visible; with `prefers-reduced-motion` it draws one still frame.
 */
export function Snowfall({ className, flakes = 36 }: { className?: string; flakes?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const still = window.matchMedia?.(reducedMotionQuery).matches ?? false;
    let width = 0;
    let height = 0;
    const dots = Array.from({ length: flakes }, () => ({
      x: Math.random(),
      y: Math.random(),
      r: 1.2 + Math.random() * 2,
      speed: 0.012 + Math.random() * 0.02,
      drift: Math.random() * Math.PI * 2,
    }));
    const resize = () => {
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    };
    const draw = () => {
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = '#E4DED2';
      for (const d of dots) {
        ctx.beginPath();
        ctx.arc(d.x * width + Math.sin(d.drift) * 6, d.y * height, d.r, 0, Math.PI * 2);
        ctx.fill();
      }
    };
    resize();
    draw();
    if (still) return;
    let frame = 0;
    let last = 0;
    let visible = false;
    const step = (t: number) => {
      // About 30 frames a second is plenty for snow.
      if (t - last > 32) {
        const dt = Math.min(0.1, (t - last) / 1000);
        last = t;
        for (const d of dots) {
          d.y += d.speed * dt * 4;
          d.drift += dt * 0.8;
          if (d.y > 1.05) {
            d.y = -0.05;
            d.x = Math.random();
          }
        }
        draw();
      }
      frame = requestAnimationFrame(step);
    };
    const start = () => {
      if (frame || !visible || document.hidden) return;
      last = performance.now();
      frame = requestAnimationFrame(step);
    };
    const stop = () => {
      cancelAnimationFrame(frame);
      frame = 0;
    };
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) start();
      else stop();
    });
    observer.observe(canvas);
    const onVisibility = () => (document.hidden ? stop() : start());
    document.addEventListener('visibilitychange', onVisibility);
    const resizeObserver = new ResizeObserver(() => {
      resize();
      draw();
    });
    resizeObserver.observe(canvas);
    return () => {
      stop();
      observer.disconnect();
      resizeObserver.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [flakes]);
  return <canvas ref={ref} aria-hidden className={className} />;
}

/** `promo_offer_shown` once per deadline per placement per browser. */
function useHolidayShown(placement: 'pricing' | 'app_strip', endsAt: string | null, percentOff: number | null) {
  useEffect(() => {
    if (!endsAt) return;
    const key = `antwork:holiday-shown:${placement}:${endsAt}`;
    try {
      if (window.localStorage.getItem(key) === '1') return;
      window.localStorage.setItem(key, '1');
    } catch {
      // error-reporting: log-only — storage blocked; the event may repeat on the next page.
    }
    return whenPostHogReady((posthog) => {
      posthog.capture(EVENTS.PROMO_OFFER_SHOWN, {
        offer: HOLIDAY_OFFER_KIND,
        placement,
        percent_off: percentOff,
        hours_to_deadline: Math.max(0, Math.round((Date.parse(endsAt) - Date.now()) / 3_600_000)),
      });
    });
  }, [placement, endsAt, percentOff]);
}

/**
 * The card on the pricing hero: the ants, the offer in money, and the
 * countdown to the last second. The snow falls across the whole hero behind
 * it (`Snowfall` in `PricingHeader`), not inside the card.
 */
export function HolidayCard({ offer }: { offer: HolidayOfferShown }) {
  const t = useTranslations('holiday');
  const locale = useLocale();
  const left = useTimeLeft(offer.endsAt);
  useHolidayShown('pricing', left ? offer.endsAt : null, offer.percentOff);
  if (!left) return null;
  const vars = {
    percent: offer.percentOff,
    date: lastDay(offer.endsAt, locale),
    plan: PAID_PLAN_NAMES.builder,
    ...offerFigures(offer.percentOff, locale),
  };
  return (
    <div className="relative mt-2 w-full max-w-[880px] overflow-hidden border-[1.5px] border-ink bg-[#FFFBF5] text-left shadow-[4px_4px_0_#1A1A1A]">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-[44px] bg-repeat-x"
        style={{ backgroundImage: `url(${GARLAND})`, backgroundSize: '176px 54px' }}
      />
      <div className="relative flex flex-col items-center gap-4 px-5 pb-5 pt-[52px] sm:flex-row sm:items-center sm:gap-7 sm:px-8 sm:pb-6">
        <Image src={ANTS} alt="" width={198} height={124} className="h-[124px] w-[198px] shrink-0" aria-hidden />
        <div className="flex flex-col gap-2">
          <span className="font-mono text-[12px] font-semibold uppercase tracking-[0.12em] text-[#C2410C]">
            {t('card.label', vars)}
          </span>
          <span className="font-ibm-plex text-[20px] font-semibold leading-tight text-ink sm:text-[24px]">
            {t('card.title', vars)}
          </span>
          <span className="font-sans text-[14px] leading-[20px] text-ink-soft">{t('card.sub', vars)}</span>
          <CountdownChips left={left} />
        </div>
      </div>
    </div>
  );
}

const DISMISS_KEY = 'antwork:holiday-strip-hidden';
const noSubscribe = () => () => {};
const readDismissed = () => {
  try {
    return window.localStorage.getItem(DISMISS_KEY);
  } catch {
    // error-reporting: log-only — storage blocked (private mode); the strip just shows
    return null;
  }
};
const noDismissed = () => null;

/**
 * A slim strip at the top of the app for a signed-in reader whose plans
 * summary carries the sale (not paying, not comped). Dismissed until the
 * deadline moves.
 */
export function HolidayAppStrip() {
  const t = useTranslations('holiday');
  const locale = useLocale();
  const { subscription } = useSubscriptionContext();
  const plans = subscription?.billingModel === 'plans' ? (subscription.plans ?? null) : null;
  const offer = plans?.yearlyOffer?.kind === 'holiday' ? plans.yearlyOffer : null;
  const endsAt = offer?.endsAt ?? null;
  const left = useTimeLeft(endsAt ?? '');
  const stored = useSyncExternalStore(noSubscribe, readDismissed, noDismissed);
  const [hidden, setHidden] = useState(false);
  const showing = Boolean(offer && endsAt && left && !hidden && stored !== endsAt);
  useHolidayShown('app_strip', showing ? endsAt : null, offer?.percentOff ?? null);
  if (!offer || !endsAt || !left || !showing) return null;
  const vars = { percent: offer.percentOff, date: lastDay(endsAt, locale) };
  const dismiss = () => {
    setHidden(true);
    try {
      window.localStorage.setItem(DISMISS_KEY, endsAt);
    } catch {
      // error-reporting: log-only — storage blocked; hidden for this visit only
    }
  };
  return (
    <div className="flex shrink-0 items-center gap-3 border-b border-[#F3D2BC] bg-flame-tint px-3 py-1.5 text-ink sm:px-4">
      <Link
        href={'/billing?interval=year' as never}
        onClick={() => trackEvent(EVENTS.PROMO_OFFER_CLICKED, { offer: HOLIDAY_OFFER_KIND, placement: 'app_strip' })}
        className="flex min-w-0 flex-1 items-center justify-center gap-3"
      >
        <Image src={ANTS} alt="" width={48} height={30} className="h-[30px] w-[48px] shrink-0" aria-hidden />
        <span className="min-w-0 font-ibm-plex text-[13px] font-semibold">
          <span className="hidden md:inline">{t('app.message', vars)}</span>
          <span className="md:hidden">{t('app.short', vars)}</span>
        </span>
        <span className="hidden lg:inline">
          <CountdownChips left={left} compact />
        </span>
        <span className="hidden shrink-0 bg-ink px-2.5 py-1 font-sans text-[12px] font-semibold text-paper md:inline">
          {t('app.cta')} →
        </span>
        <span className="font-sans text-[15px] font-semibold md:hidden" aria-hidden>
          →
        </span>
      </Link>
      <button type="button" onClick={dismiss} aria-label={t('app.dismiss')} className="shrink-0 p-1 text-ink hover:opacity-70">
        <X className="h-4 w-4" aria-hidden />
      </button>
    </div>
  );
}
