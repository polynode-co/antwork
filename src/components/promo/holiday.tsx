'use client';

import { useEffect, useId, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { X } from 'lucide-react';
import { Link } from '@/i18n/routing';
import { useSubscriptionContext } from '@/contexts/subscription-context';
import { useAuth } from '@/components/auth/auth-context';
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
 * "Holiday sale · pricing, in-app, email (2026-12-20)" in antwork.pen ("Hero
 * alt 4"): a slim bar with a pine-and-orange-bauble garland at the very top
 * of every page, public and in the app, above the site header
 * (`HolidayTopBar`), and on `/pricing` snow falling over the whole hero and
 * piling up along its bottom edge. The offer itself always comes from
 * the server (a visitor's `/api/billing/launch-offer`, a signed-in reader's
 * plans summary), so `HOLIDAY_OFFER` can switch it off or move its end
 * without a deploy, and a payer never sees it.
 */

const GARLAND = '/brand/holiday/garland-pine.svg';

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

/** One depth of snow: far flakes are small, slow, soft and faint; near ones bigger, faster and crisper. */
interface SnowLayer {
  /** Radius range, px. */
  r: [number, number];
  /** Fall speed range, px a second. */
  speed: [number, number];
  /** Opacity range. */
  alpha: [number, number];
  /** How far a flake sways sideways, px. */
  sway: number;
  /** Share of the flakes in this layer. */
  share: number;
  /** 0 crisp, 1 soft: how much of the radius is a fading edge. */
  soft: number;
}

const LAYERS: SnowLayer[] = [
  { r: [1, 1.8], speed: [9, 16], alpha: [0.5, 0.7], sway: 6, share: 0.45, soft: 0.75 },
  { r: [1.9, 2.8], speed: [18, 30], alpha: [0.75, 0.9], sway: 10, share: 0.35, soft: 0.45 },
  { r: [3, 4.4], speed: [32, 48], alpha: [0.9, 1], sway: 14, share: 0.2, soft: 0.2 },
];

const rand = (min: number, max: number) => min + Math.random() * (max - min);

/**
 * One flake drawn once per layer, then stamped with `drawImage` each frame:
 * a soft white disc with a faint warm edge, so it reads on the light page.
 */
function flakeSprite(layer: SnowLayer, ratio: number): HTMLCanvasElement {
  const r = layer.r[1] * ratio;
  const size = Math.ceil(r * 2 + 5);
  const sprite = document.createElement('canvas');
  sprite.width = size;
  sprite.height = size;
  const g = sprite.getContext('2d');
  if (!g) return sprite;
  const c = size / 2;
  // A soft sphere: white where the light hits, a cool grey toward the rim,
  // fading out at the edge, so it reads on the light page without a ring.
  const fill = g.createRadialGradient(c - r * 0.25, c - r * 0.25, 0, c, c, r + 1);
  fill.addColorStop(0, 'rgba(255,255,255,1)');
  fill.addColorStop(Math.max(0.2, 0.75 - layer.soft * 0.4), 'rgba(236,239,244,0.95)');
  fill.addColorStop(0.9, 'rgba(186,195,209,0.55)');
  fill.addColorStop(1, 'rgba(186,195,209,0)');
  g.fillStyle = fill;
  g.beginPath();
  g.arc(c, c, r + 1, 0, Math.PI * 2);
  g.fill();
  return sprite;
}

/** How many flakes for a box: by area, capped low on a phone. */
export function snowFlakeCount(width: number, height: number): number {
  const byArea = Math.round((width * height) / 9000);
  return Math.max(12, Math.min(width < 640 ? 45 : 110, byArea));
}

/**
 * Snow falling behind the content of its positioned parent: a canvas that
 * fills it, so it never moves the layout, with flakes at three depths, each
 * swaying and drifting at its own pace. `floor` (px from the bottom) is where
 * flakes land and fade into the snow bank (`SnowFloor`). Drawn only while it
 * is on screen and the tab is visible, at about 30 frames a second; with
 * `prefers-reduced-motion` it draws one still frame.
 */
export function Snowfall({ className, floor = 0 }: { className?: string; floor?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const still = window.matchMedia?.(reducedMotionQuery).matches ?? false;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const sprites = LAYERS.map((layer) => flakeSprite(layer, ratio));
    type Flake = { layer: number; x: number; y: number; r: number; speed: number; alpha: number; phase: number; sway: number; fade: number };
    let width = 0;
    let height = 0;
    let flakes: Flake[] = [];
    const spawn = (anywhere: boolean): Flake => {
      const pick = Math.random();
      const layer = pick < LAYERS[0].share ? 0 : pick < LAYERS[0].share + LAYERS[1].share ? 1 : 2;
      const l = LAYERS[layer];
      return {
        layer,
        x: Math.random() * width,
        y: anywhere ? Math.random() * height : -10,
        r: rand(l.r[0], l.r[1]),
        speed: rand(l.speed[0], l.speed[1]),
        alpha: rand(l.alpha[0], l.alpha[1]),
        phase: Math.random() * Math.PI * 2,
        sway: l.sway * rand(0.6, 1.2),
        fade: 1,
      };
    };
    const resize = () => {
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      const count = snowFlakeCount(width, height);
      flakes = flakes.slice(0, count);
      while (flakes.length < count) flakes.push(spawn(true));
    };
    // A gentle wind that turns slowly, shared by every flake.
    let wind = 0;
    const draw = (t: number) => {
      ctx.clearRect(0, 0, width, height);
      for (const f of flakes) {
        const sprite = sprites[f.layer];
        // The sprite is drawn at the layer's largest radius; scaled down to this flake.
        const size = (sprite.width / ratio) * (f.r / LAYERS[f.layer].r[1]);
        const x = f.x + Math.sin(f.phase + t * 0.0009 * (1 + f.layer * 0.3)) * f.sway;
        ctx.globalAlpha = f.alpha * f.fade;
        ctx.drawImage(sprite, x - size / 2, f.y - size / 2, size, size);
      }
      ctx.globalAlpha = 1;
    };
    resize();
    draw(0);
    if (still) return;
    let frame = 0;
    let last = 0;
    let visible = false;
    const landAt = () => height - floor * 0.55;
    const step = (t: number) => {
      if (t - last > 32) {
        const dt = Math.min(0.1, (t - last) / 1000);
        last = t;
        wind = Math.sin(t * 0.00012) * 8;
        const land = landAt();
        for (const f of flakes) {
          f.y += f.speed * dt;
          f.x += (wind * (0.4 + f.layer * 0.3)) * dt;
          if (f.x < -10) f.x += width + 20;
          if (f.x > width + 10) f.x -= width + 20;
          // Near flakes land on the bank and melt into it; far ones pass behind.
          if (floor > 0 && f.layer > 0 && f.y > land) f.fade -= dt * 1.6;
          if (f.y > height + 10 || f.fade <= 0) Object.assign(f, spawn(false));
        }
        draw(t);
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
      draw(performance.now());
    });
    resizeObserver.observe(canvas);
    return () => {
      stop();
      observer.disconnect();
      resizeObserver.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [floor]);
  return <canvas ref={ref} aria-hidden className={className} />;
}

/** The bank's crest across a 1440-wide box, `h` tall: uneven mounds, higher in places. Open, from left to right. */
function bankCrest(w: number, h: number, seed: number): string {
  const n = Math.round(w / 90);
  const ys = Array.from({ length: n + 1 }, (_, i) => h * (0.46 + 0.2 * Math.sin(i * 1.7 + seed) + 0.1 * Math.sin(i * 0.55 + seed * 2)));
  let d = `M0 ${ys[0].toFixed(1)}`;
  for (let i = 1; i <= n; i++) {
    const x0 = ((i - 1) * w) / n;
    const x1 = (i * w) / n;
    d += ` Q${((x0 + x1) / 2).toFixed(1)} ${(Math.min(ys[i - 1], ys[i]) - h * 0.1).toFixed(1)} ${x1.toFixed(1)} ${ys[i].toFixed(1)}`;
  }
  return d;
}

/** The crest closed down to the bottom edge, to fill. */
const bankShape = (crest: string, w: number, h: number) => `${crest} L${w} ${h} L0 ${h} Z`;

const CREST_BACK = bankCrest(1440, 48, 1.3);
const CREST_FRONT = bankCrest(1440, 48, 0.2);

/**
 * Snow piled along the bottom edge of the hero, full width: a soft uneven
 * bank with a faint shadow behind it, rising a little over the first seconds
 * (none with `prefers-reduced-motion`), then staying. Decorative, under the
 * hero's own padding, so it never covers the plans below.
 */
export function SnowFloor({ className, ground = '#FDFCF9' }: { className?: string; ground?: string }) {
  const gradient = useId();
  return (
    <svg
      aria-hidden
      viewBox="0 0 1440 48"
      preserveAspectRatio="none"
      className={`pointer-events-none origin-bottom motion-safe:animate-[snow-floor-rise_4s_ease-out_both] ${className ?? ''}`}
    >
      <defs>
        {/* White at the crest, the page's own colour at the foot, so the bank meets the plans below without an edge. */}
        <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#FFFFFF" />
          <stop offset="0.6" stopColor="#FFFFFF" />
          <stop offset="1" stopColor={ground} />
        </linearGradient>
      </defs>
      <path d={bankShape(CREST_BACK, 1440, 48)} fill="#E8E3DA" transform="translate(0 -4)" />
      <path d={bankShape(CREST_FRONT, 1440, 48)} fill={`url(#${gradient})`} />
      <path d={CREST_FRONT} fill="none" stroke="#E2DBCF" strokeWidth="1" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/** `promo_offer_shown` once per deadline per placement per browser. */
function useHolidayShown(placement: 'top_bar', endsAt: string | null, percentOff: number | null) {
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

/** The bulbs' colours, in the order they repeat along the wire: warm red, green, gold, blue, orange. */
const BULB_COLORS = ['#E5484D', '#30A46C', '#F5B83D', '#3E8BEA', '#FF6D1F'] as const;
/** One swag of the garland's wire, px, and how many bulbs hang from it. */
const SWAG_W = 104;
const BULBS_PER_SWAG = 4;
/** Enough bulbs for a 2560px-wide screen; the bar clips the rest. */
const BULB_COUNT = Math.ceil(2560 / (SWAG_W / BULBS_PER_SWAG));

/** Where the wire is at `x`, px from the top (the garland's curve, at the bar's scale). */
function wireY(x: number): number {
  const t = (x % SWAG_W) / SWAG_W;
  return 2.4 + 26 * t * (1 - t);
}

/**
 * Christmas lights along the garland: small bulbs in five colours, each with
 * a soft glow, fading gently up and down out of step (`holiday-twinkle`, one
 * slow cycle of 2.4 to 4 s per bulb, never a flash). With
 * `prefers-reduced-motion` they stay lit and still. Plain spans with a CSS
 * animation on opacity only, so they cost next to nothing.
 */
export function HolidayLights() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[30px] overflow-hidden">
      {Array.from({ length: BULB_COUNT }, (_, i) => {
        const x = (i + 0.5) * (SWAG_W / BULBS_PER_SWAG);
        const color = BULB_COLORS[i % BULB_COLORS.length];
        return (
          <span key={i} className="absolute" style={{ left: x - 3.5, top: wireY(x) }}>
            <span className="block h-[3px] w-[4px] translate-x-[1px] rounded-[1px] bg-[#3A3A3A]" />
            <span
              className="block h-[10px] w-[7px] rounded-full motion-safe:animate-[holiday-twinkle_var(--d)_ease-in-out_infinite]"
              style={
                {
                  backgroundColor: color,
                  boxShadow: `0 0 6px 2px ${color}88`,
                  animationDelay: `${-((i * 0.73) % 3.2)}s`,
                  '--d': `${2.4 + ((i * 0.37) % 1.6)}s`,
                } as CSSProperties
              }
            />
          </span>
        );
      })}
    </div>
  );
}

/** The sale as the server knows it at render time, so the top bar's room is reserved in the HTML. */
export interface HolidayServerOffer {
  percentOff: number;
  endsAt: string;
}

/** The bar's fixed heights: one line on a wide screen, two on a phone. The space is reserved before anything loads. */
const TOP_BAR_HEIGHT = 'h-[88px] sm:h-[62px]';

const DISMISS_KEY = 'antwork:holiday-bar-hidden';
const DISMISS_EVENT = 'antwork:holiday-bar-hidden';
const subscribeDismiss = (onChange: () => void) => {
  window.addEventListener(DISMISS_EVENT, onChange);
  return () => window.removeEventListener(DISMISS_EVENT, onChange);
};
const readDismissed = () => {
  try {
    return window.sessionStorage.getItem(DISMISS_KEY);
  } catch {
    // error-reporting: log-only — storage blocked (private mode); the bar just shows
    return null;
  }
};
const noDismissed = () => null;
const noSubscribeHydrated = () => () => {};
const isClient = () => true;
const isServer = () => false;

let visitorOfferRequest: Promise<HolidayServerOffer | null> | null = null;

/** The sale as `/api/billing/launch-offer` answers it now: catches `HOLIDAY_OFFER` switched off after a page was rendered. */
function useLiveVisitorOffer(wanted: boolean): HolidayServerOffer | null | undefined {
  const [offer, setOffer] = useState<HolidayServerOffer | null | undefined>(undefined);
  useEffect(() => {
    if (!wanted) return;
    let live = true;
    visitorOfferRequest ??= fetch('/api/billing/launch-offer')
      .then((r) => (r.ok ? (r.json() as Promise<{ holidayOffer?: HolidayServerOffer | null }>) : null))
      .then((body) => (body?.holidayOffer && typeof body.holidayOffer.endsAt === 'string' ? body.holidayOffer : null))
      .catch(() => {
        // error-reporting: log-only — without an answer the bar keeps what the page was rendered with.
        return undefined as unknown as null;
      });
    void visitorOfferRequest.then((o) => {
      if (live) setOffer(o);
    });
    return () => {
      live = false;
    };
  }, [wanted]);
  return offer;
}

/**
 * The holiday sale's bar at the very top of every page, above the site
 * header (Pencil "Hero alt 4"): a garland along its top edge, Pro's yearly
 * price struck through next to its first year with the sale, the last day and
 * the countdown, linking to `/pricing` (which opens on yearly). One line on a
 * wide screen, two on a phone, at a fixed height.
 *
 * Who sees it: on the public site, `serverOffer` is what the server rendered
 * (so the room is in the HTML and nothing shifts); a visitor keeps it, a
 * signed-in reader keeps it only once their plans summary says they can take
 * the sale (a payer or a comp loses it). In the app (`serverOffer` absent) it
 * shows from the summary alone. Dismissed with its x for the session.
 */
export function HolidayTopBar({ serverOffer, placement }: { serverOffer?: HolidayServerOffer | null; placement: 'public' | 'app' }) {
  const t = useTranslations('holiday');
  const locale = useLocale();
  const { subscription } = useSubscriptionContext();
  const { user, loading: authLoading } = useAuth();
  const plans = subscription?.billingModel === 'plans' ? (subscription.plans ?? null) : null;
  const summaryOffer = plans ? (plans.yearlyOffer?.kind === 'holiday' ? plans.yearlyOffer : null) : undefined;
  const visitor = placement === 'public' && !authLoading && user === null;
  const live = useLiveVisitorOffer(visitor && Boolean(serverOffer));
  // undefined: not known yet (keep what the server rendered); null: not theirs.
  const offer: HolidayServerOffer | null | undefined =
    placement === 'app'
      ? (summaryOffer ?? null)
      : user !== null && summaryOffer !== undefined
        ? summaryOffer
        : visitor && live !== undefined
          ? live
          : serverOffer;
  const endsAt = offer?.endsAt ?? '';
  const left = useTimeLeft(endsAt);
  const dismissed = useSyncExternalStore(subscribeDismiss, readDismissed, noDismissed);
  // In the browser, no time left means the deadline passed; in the server HTML it is only not counted yet.
  const hydrated = useSyncExternalStore(noSubscribeHydrated, isClient, isServer);
  const ended = Boolean(endsAt) && hydrated && left === null;
  const showing = Boolean(offer) && !ended && dismissed !== endsAt;
  useHolidayShown('top_bar', showing && left ? endsAt : null, offer?.percentOff ?? null);
  if (!offer || !showing) return null;
  const { first, yearly } = offerFigures(offer.percentOff, locale);
  const vars = { plan: PAID_PLAN_NAMES.builder, was: yearly, now: first, date: lastDay(endsAt, locale) };
  const dismiss = () => {
    try {
      window.sessionStorage.setItem(DISMISS_KEY, endsAt);
    } catch {
      // error-reporting: log-only — storage blocked; hidden until the next page
    }
    window.dispatchEvent(new Event(DISMISS_EVENT));
  };
  return (
    <div className={`relative shrink-0 overflow-hidden border-b border-[#F3D2BC] bg-flame-tint ${TOP_BAR_HEIGHT}`}>
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-[28px] bg-repeat-x"
        style={{ backgroundImage: `url(${GARLAND})`, backgroundSize: '104px 32px' }}
      />
      <HolidayLights />
      <Link
        href={'/pricing?interval=year' as never}
        onClick={() => trackEvent(EVENTS.PROMO_OFFER_CLICKED, { offer: HOLIDAY_OFFER_KIND, placement: 'top_bar' })}
        className="relative flex h-full flex-col items-center justify-start gap-1 px-10 pt-[30px] text-[13px] sm:flex-row sm:justify-center sm:gap-3 sm:text-[14px]"
      >
        <span className="flex flex-wrap items-baseline justify-center gap-x-1.5 font-sans text-ink">
          <span className="font-semibold">{t('banner.lead', vars)}</span>
          <s className="text-[#9A948C]">{vars.was}</s>
          <span className="font-bold text-[#C2410C]">{t('banner.now', vars)}</span>
          <span className="hidden text-ink-soft md:inline">{t('banner.rest', vars)}</span>
        </span>
        <span className="flex h-[24px] items-center gap-2">
          <span className="font-sans text-[12px] text-ink-soft md:hidden">{t('banner.until', vars)}</span>
          {left ? <CountdownChips left={left} compact /> : null}
        </span>
      </Link>
      <button
        type="button"
        onClick={dismiss}
        aria-label={t('banner.dismiss')}
        className="absolute right-2 top-[30px] p-1 text-ink hover:opacity-70 sm:right-3 sm:top-[33px]"
      >
        <X className="h-3.5 w-3.5" aria-hidden />
      </button>
    </div>
  );
}

/**
 * The home hero's snow during the holiday sale: the same layered snowfall and
 * bank as `/pricing`, filling the hero's copy and prompt box edge to edge,
 * behind them (`-z-10` inside an isolated parent, pointer-events none). The
 * landing renders it only while the sale is open (`holidaySaleNow`).
 */
export function HeroSnow() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-y-0 left-1/2 -z-10 w-screen -translate-x-1/2">
      <Snowfall className="absolute inset-0 h-full w-full" floor={40} />
      <SnowFloor ground="#FFFEF9" className="absolute inset-x-0 bottom-0 h-[26px] w-full sm:h-[40px]" />
    </div>
  );
}
