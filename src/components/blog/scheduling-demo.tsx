'use client';

import React from 'react';
import Image from 'next/image';
import { Link } from '@/i18n/routing';
import { usePathname } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { Check, Loader2 } from 'lucide-react';
import { RevealScope, useScopeClock } from '@/components/landing/v5/motion';
import { StartLink } from '@/components/marketing/start-link';
import { raisedButtonClass } from '@/components/ui/raised-button';
import { carryUtm } from '@/lib/acquisition-carry';
import { blogAnalytics, type BlogDemoProps } from '@/lib/analytics';
import { getPlatformLogo } from '@/lib/platform-utils';
import { FLIP_GAP, MAX_DEMO_ROWS, ROW_GAP, demoTimeline } from '@/components/blog/scheduling-demo-timeline';
import { cn } from '@/lib/utils';

export type DemoRow = { day: string; time: string; post: string };

/**
 * Antwork doing what a data post recommends (#3790): a compact take on the
 * landing hero's session (`landing/v5/product-shot.tsx`). On the left the
 * reader's request, asking for the post's own best times, and the agent's tool
 * calls; on the right the week filling with those times as drafts, then each
 * turning "Scheduled". Under it the signup button.
 *
 * Used from MDX as `<SchedulingDemo platform prompt title?>` with one
 * `<DemoRow day time post />` child per row (the MDX map turns the children
 * into `rows`, since MDX here takes no JS expressions), or as
 * `<SchedulingDemo platform short />` for the one-line version at the end
 * (`short bare` for the button alone).
 * The `box` variant is MDX's `<AutomateBox platform line guide guideLabel />`:
 * an early line linking the platform's automate page, with the same button.
 *
 * Plays once it scrolls in (RevealScope); with reduced motion it shows the
 * finished week. Every row keeps its space while hidden, so the block never
 * changes height. `blog_demo_viewed` fires once when half of it is on screen,
 * `blog_demo_clicked` on the button. The button goes to /login with the page's
 * own UTM tags; the post itself is the visit's first touch, which the signup
 * records (`signup-context.ts`).
 */
export function SchedulingDemo({
  platform,
  prompt,
  rows = [],
  title,
  line,
  guide,
  guideLabel,
  bare,
  variant,
}: {
  platform: string;
  prompt?: string;
  rows?: DemoRow[];
  title?: string;
  /** The short version's line, when the default one does not fit the post; the box's line. */
  line?: string;
  /** The box only: the automate page it links after its line, and that link's text. */
  guide?: string;
  guideLabel?: string;
  /** The short version only: the button alone, without the line or the box. */
  bare?: boolean;
  variant: 'full' | 'short' | 'box';
}) {
  const t = useTranslations('blogPost.demo');
  const locale = useLocale();
  const pathname = usePathname();
  const slug = pathname?.split('/').filter(Boolean).pop() ?? '';
  const props: BlogDemoProps = { slug, locale, platform, variant };
  const ref = useViewedOnce(props);
  const href = useLoginHref();
  const onClick = () => blogAnalytics.demoClicked(props);

  if (variant === 'short' && bare) {
    // The end CTA as the button alone, centred, nothing around it.
    return (
      <aside ref={ref} data-md-skip className="my-12 flex justify-center">
        <StartLink
          label={t('button')}
          href={href}
          placement="blog_demo_end"
          onClick={onClick}
          className={raisedButtonClass('primary', 'lg', 'justify-center text-center')}
        />
      </aside>
    );
  }

  if (variant === 'short') {
    return (
      <aside
        ref={ref}
        data-md-skip
        className="my-8 flex flex-col gap-3 border-[1.5px] border-ink rounded-[4px] bg-band px-5 py-4 shadow-[0_3px_0_0_theme(colors.lift)] md:flex-row md:items-center md:gap-6"
      >
        <p className="m-0 flex-1 font-sans text-[15px] leading-[1.5] text-ink">{line ?? t('endLine')}</p>
        <StartLink
          label={t('button')}
          href={href}
          placement="blog_demo_end"
          onClick={onClick}
          className={raisedButtonClass('primary', 'md', 'justify-center text-center shrink-0')}
        />
      </aside>
    );
  }

  if (variant === 'box') {
    return (
      <aside
        ref={ref}
        data-md-skip
        className="my-8 flex flex-col gap-3 border-[1.5px] border-ink rounded-[4px] bg-white px-5 py-4 shadow-[0_3px_0_0_theme(colors.lift)] md:flex-row md:items-center md:gap-6"
      >
        <p className="m-0 flex-1 font-sans text-[15px] leading-[1.5] text-ink">
          {line}
          {guide && guideLabel && (
            <>
              {' '}
              <Link href={guide} className="font-semibold text-ink underline decoration-flame underline-offset-2">
                {guideLabel}
              </Link>
            </>
          )}
        </p>
        <StartLink
          label={t('button')}
          href={href}
          placement="blog_demo_box"
          onClick={onClick}
          className={raisedButtonClass('primary', 'md', 'justify-center text-center shrink-0')}
        />
      </aside>
    );
  }

  const shown = rows.slice(0, MAX_DEMO_ROWS);
  return (
    // A demo of the app, not content: left out of the page's Markdown twin.
    <aside ref={ref} data-md-skip aria-label={t('label')} className="my-10 flex flex-col gap-4">
      <span className="font-mono text-[11px] font-semibold tracking-[1.4px] uppercase text-flame">{t('label')}</span>
      <RevealScope>
        <Session platform={platform} prompt={prompt ?? ''} rows={shown} title={title ?? t('tableTitle')} />
      </RevealScope>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
        <StartLink
          label={t('button')}
          href={href}
          placement="blog_demo"
          onClick={onClick}
          className={raisedButtonClass('primary', 'lg', 'justify-center text-center')}
        />
        <span className="font-sans text-[13px] text-ink-muted">{t('fine')}</span>
      </div>
    </aside>
  );
}

function Session({ platform, prompt, rows, title }: { platform: string; prompt: string; rows: DemoRow[]; title: string }) {
  const t = useTranslations('blogPost.demo');
  const T = React.useMemo(() => demoTimeline(rows.length), [rows.length]);
  const clock = useScopeClock(T.end);
  const rowsShown = clock < T.rowsFrom ? 0 : Math.min(rows.length, Math.floor((clock - T.rowsFrom) / ROW_GAP) + 1);
  const flipped = clock < T.flipsFrom ? 0 : Math.min(rows.length, Math.floor((clock - T.flipsFrom) / FLIP_GAP) + 1);
  const done = clock >= T.scheduled;
  const logo = getPlatformLogo(platform);

  return (
    <div className="flex flex-col overflow-hidden rounded-[6px] border border-rule bg-white text-left shadow-[0_20px_60px_rgba(26,26,26,0.08)] md:flex-row">
      {/* The chat: the reader's request and what the agent did with it. */}
      <div className="flex flex-col gap-3 border-b border-rule px-[18px] py-4 md:w-[42%] md:shrink-0 md:border-b-0 md:border-r">
        <div className="flex flex-col gap-0.5">
          <span className="text-[14px] font-semibold text-ink">{t('chatTitle')}</span>
          <span className="font-mono text-[10px] uppercase tracking-[0.1em] text-ink-muted">{t('chatMeta')}</span>
        </div>
        <p className="m-0 bg-band px-3.5 py-3 text-[13.5px] leading-[1.5] text-ink">{prompt}</p>
        <Step shown={clock >= T.read} done label={t('stepRead')} meta="get_post_context" />
        <Step shown={clock >= T.drafted} done={clock >= T.scheduling} label={t('stepDrafted', { count: rows.length })} meta="create_post" />
        <Step
          shown={clock >= T.scheduling}
          done={done}
          label={done ? t('stepScheduled', { count: rows.length }) : t('stepScheduling')}
          meta="schedule_post"
        />
      </div>

      {/* The week, as it fills and then gets scheduled. */}
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-center gap-2.5 border-b border-rule px-[18px] py-3">
          <span className="whitespace-nowrap text-[15px] font-semibold text-ink">{title}</span>
          <span className="hidden h-4 w-px bg-rule sm:inline" />
          <span className="hidden text-[12.5px] text-ink-muted sm:inline">
            {rowsShown > 0 ? t('tableCount', { count: rows.length }) : '—'}
          </span>
          <span className="flex-1" />
          {done && (
            <span className="whitespace-nowrap rounded-[3px] border border-[#BFDCC9] bg-[#E8F3EC] px-2.5 py-1 text-[12px] font-medium text-ok">
              {t('badgeDone', { count: rows.length })}
            </span>
          )}
        </div>
        {/* A real table, so the columns line up whatever the rows hold. */}
        <table className="w-full border-collapse text-left text-[12.5px]" aria-label={title}>
          <thead>
            <tr className="bg-band text-[12px] font-medium text-ink-soft">
              {[t('colWhen'), t('colPost'), t('colStatus')].map((c, n) => (
                <th
                  key={n}
                  scope="col"
                  className={cn('border-b border-rule px-2.5 py-2.5 font-medium sm:px-3', n < 2 && 'border-r', n === 2 && 'w-8 sm:w-auto')}
                >
                  {/* A phone shows the status as the dot alone. */}
                  <span className={cn(n === 2 && 'sr-only sm:not-sr-only')}>{c}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const scheduled = i < flipped;
              return (
                <tr
                  key={i}
                  className={cn('border-b border-rule last:border-b-0 transition-opacity duration-300', i < rowsShown ? 'opacity-100' : 'opacity-0')}
                >
                  <td className="whitespace-nowrap border-r border-rule px-2.5 py-[11px] align-middle font-mono text-[12px] text-ink sm:px-3">
                    {r.day} · {r.time}
                  </td>
                  <td className="border-r border-rule px-2.5 py-[11px] align-middle text-ink sm:px-3">
                    <span className="flex min-w-0 items-center gap-[7px]">
                      {logo && <Image src={logo} alt="" width={14} height={14} unoptimized className="h-3.5 w-3.5 shrink-0 object-contain" />}
                      <span>{r.post}</span>
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-2.5 py-[11px] align-middle text-[12px] text-ink-soft sm:px-3">
                    <span className="flex items-center justify-center gap-1.5 sm:justify-start">
                      <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full transition-colors', scheduled ? 'bg-ok' : 'bg-rule-strong')} />
                      <span className="sr-only sm:not-sr-only">{scheduled ? t('scheduled') : t('draft')}</span>
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Step({ label, meta, done, shown }: { label: string; meta: string; done?: boolean; shown: boolean }) {
  return (
    <div className={cn('flex items-center gap-2 text-[12.5px] transition-opacity duration-300', shown ? 'opacity-100' : 'opacity-0')}>
      {done ? (
        <Check className="h-3.5 w-3.5 shrink-0 text-ink-muted" aria-hidden />
      ) : (
        <Loader2 className="h-3.5 w-3.5 shrink-0 text-flame motion-safe:animate-spin" aria-hidden />
      )}
      <span className="text-ink-soft">{label}</span>
      <span className="truncate font-mono text-[11.5px] text-ink-muted">{meta}</span>
    </div>
  );
}

/** Sends `blog_demo_viewed` once, the first time half of the element is on screen. */
function useViewedOnce({ slug, locale, platform, variant }: BlogDemoProps) {
  const ref = React.useRef<HTMLElement>(null);
  React.useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          blogAnalytics.demoViewed({ slug, locale, platform, variant });
          observer.disconnect();
        }
      },
      { threshold: 0.5 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [slug, locale, platform, variant]);
  return ref;
}

const noSubscribe = () => () => {};

/**
 * /login with the page's own `utm_*` tags. The server and the hydrating
 * render say plain /login, so they agree; the browser's then reads the URL.
 */
function useLoginHref() {
  return React.useSyncExternalStore(
    noSubscribe,
    () => carryUtm('/login', new URLSearchParams(window.location.search)),
    () => '/login'
  );
}
