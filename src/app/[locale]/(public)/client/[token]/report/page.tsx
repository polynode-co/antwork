import Image from 'next/image';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { ChevronDown, Download } from 'lucide-react';
import { setRequestLocale } from 'next-intl/server';
import { getMessages, createTranslator } from '@/lib/translations';
import { recordClientLinkOpen } from '@/lib/client-links/client-links';
import { loadClientReview } from '@/lib/client-links/review';
import { loadClientReport, reportPreparedBy, resolveReportLink } from '@/lib/client-links/report-data';
import {
  defaultReportMonth,
  parseReportMonth,
  previousMonthKey,
  recentMonths,
  type ClientReport,
  type MonthKey,
} from '@/lib/client-links/report';
import { formatClientDay } from '@/lib/client-links/format';
import { MIN_POSTS_FOR_BEST, formatRate } from '@/lib/metrics/analytics-summary';
import { captureServer } from '@/lib/server-analytics';
import { EVENTS } from '@/lib/events';
import { reportServerError } from '@/lib/server-error-reporting';
import { PLATFORM_BRAND } from '@/components/socials/platform-brand';
import { ClientLinkHeader, Eyebrow } from '@/components/client-link/client-link-chrome';
import { cn } from '@/lib/utils';

/**
 * The monthly client report (Agency), from a client link with the `report`
 * scope: what went out on the workspace's accounts in one month, and what
 * worked (`lib/client-links/report.ts`). No login; the token is the access,
 * and anything else (no `report` scope, an owner whose plan lost `reports`,
 * a dead link) is a 404.
 *
 * `?month=YYYY-MM` picks one of the last 12 months. Without it the page opens
 * on the current month to date, or on the month just closed during the first
 * three days of a month (`defaultReportMonth`). The picker is plain links, so
 * the page needs no client script.
 */
export const dynamic = 'force-dynamic';

type Props = {
  params: Promise<{ locale: string; token: string }>;
  searchParams: Promise<{ month?: string | string[] }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = createTranslator(getMessages(locale), 'clientLink');
  return {
    title: `${t('report.metaTitle')} | Antwork`,
    description: t('metaDescription'),
    robots: { index: false, follow: false },
    // The token is the URL: never hand it to an image host or a link target.
    referrer: 'no-referrer',
  };
}

/** "October 2026" / "Octubre de 2026". */
function monthName(key: MonthKey, locale: string, withYear = true): string {
  const [y, m] = key.split('-').map(Number);
  const label = new Intl.DateTimeFormat(locale, {
    month: 'long',
    ...(withYear ? { year: 'numeric' } : {}),
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(y, m - 1, 15)));
  return label.charAt(0).toUpperCase() + label.slice(1);
}

/** "Thursday": any date that fell on that weekday, named in UTC. */
function weekdayName(weekday: number, locale: string): string {
  const label = new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' }).format(
    new Date(Date.UTC(2026, 0, 4 + weekday))
  );
  return label.charAt(0).toUpperCase() + label.slice(1);
}

const signed = (n: number, text: string) => `${n > 0 ? '+' : n < 0 ? '−' : '±'}${text}`;

export default async function ClientReportPage({ params, searchParams }: Props) {
  const { locale: rawLocale, token } = await params;
  const { month: rawMonth } = await searchParams;
  const locale = rawLocale === 'es' ? 'es' : 'en';
  setRequestLocale(locale);

  const link = await resolveReportLink(token);
  if (!link) notFound();

  const now = Date.now();
  const review = await loadClientReview(link, now);
  const tz = review.workspace.timezone ?? 'UTC';
  const month = parseReportMonth(rawMonth, now, tz) ?? defaultReportMonth(now, tz);
  const [report, preparedBy] = await Promise.all([
    loadClientReport(link.workspaceId, month, tz, now),
    reportPreparedBy(link.ownerId),
  ]);

  try {
    if (await recordClientLinkOpen(link, now)) {
      await captureServer(link.ownerId, EVENTS.CLIENT_LINK_OPENED, {
        workspace_id: link.workspaceId,
        client_link_id: link.id,
        first_open: link.lastOpenedAt === null,
      });
    }
    await captureServer(link.ownerId, EVENTS.CLIENT_REPORT_VIEWED, {
      workspace_id: link.workspaceId,
      client_link_id: link.id,
      month,
      posts_published: report.posts.value,
    });
  } catch (error) {
    // Reported, and the page still renders: a missed view count must not
    // keep the client from their report.
    await reportServerError(error, 'client_link.report_viewed', { workspaceId: link.workspaceId });
  }

  const t = createTranslator(getMessages(locale), 'clientLink');
  const number = new Intl.NumberFormat(locale);
  const percent = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 0 });
  const base = `${locale === 'es' ? '/es' : ''}/client/${encodeURIComponent(token)}`;
  const previousLabel = monthName(previousMonthKey(month), locale, false);
  const pending = review.posts.filter((p) => p.state === 'pending').length;

  const tabs = [
    ...(review.scopes.includes('review') ? [{ label: t('tabs.toReview', { count: pending }), href: `${base}#review`, active: false }] : []),
    { label: t('tabs.report'), href: `${base}/report`, active: true },
    ...(review.scopes.includes('connect') ? [{ label: t('tabs.accounts'), href: `${base}#accounts`, active: false }] : []),
  ];

  const percentChange = (change: number | null) =>
    change === null ? null : signed(change, percent.format(Math.abs(change)));
  const viewsLabel = report.views.basis ? t(`report.basis.${report.views.basis}`) : t('report.basis.views');
  const networkName = (platform: string) => PLATFORM_BRAND[platform as keyof typeof PLATFORM_BRAND]?.name ?? platform;
  const csvHref = `/api/client/${encodeURIComponent(token)}/report/csv?month=${month}`;

  return (
    <div className="min-h-screen bg-paper text-ink">
      <ClientLinkHeader
        workspaceName={review.workspace.name}
        logoUrl={review.workspace.logoUrl}
        suffix={t('report.headerSuffix')}
        sharedWith={t('sharedWith')}
        tabs={tabs}
      />
      <main className="mx-auto flex w-full max-w-[1120px] flex-col gap-6 px-4 pb-16 pt-12 md:px-6 md:pt-16">
        <div className="flex flex-col gap-5 md:flex-row md:items-end md:justify-between">
          <div className="flex flex-col gap-2">
            <Eyebrow>{preparedBy ? t('report.eyebrow', { name: preparedBy }) : t('report.eyebrowNoName')}</Eyebrow>
            <h1 className="font-sans text-[40px] font-light leading-[1.1] text-ink md:text-[52px]">{monthName(month, locale)}</h1>
            <p className="font-sans text-[16px] text-ink-soft">
              {report.window.partial ? t('report.sublinePartial') : t('report.subline', { month: monthName(month, locale, false) })}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <MonthPicker
              label={t('report.chooseMonth')}
              current={monthName(month, locale)}
              options={recentMonths(now, tz).map((key) => ({
                key,
                label: monthName(key, locale),
                href: `${base}/report?month=${key}`,
                active: key === month,
              }))}
            />
            <a
              href={csvHref}
              rel="noreferrer"
              download
              className="flex items-center gap-2 rounded-[4px] border-[1.5px] border-ink bg-paper px-4 py-[9px] font-sans text-[14px] font-semibold text-ink shadow-[2px_3px_0_0_theme(colors.ink)] transition-colors hover:bg-white"
            >
              <Download className="h-4 w-4" />
              {t('report.download')}
            </a>
          </div>
        </div>

        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Tile
            label={t('report.posts')}
            value={number.format(report.posts.value)}
            detail={
              report.posts.change === null
                ? null
                : t('report.vsMonth', { change: signed(report.posts.change, number.format(Math.abs(report.posts.change))), month: previousLabel })
            }
            tone={report.posts.change === null ? 'muted' : report.posts.change > 0 ? 'up' : report.posts.change < 0 ? 'down' : 'muted'}
          />
          <Tile
            label={viewsLabel}
            value={report.views.value === null ? '—' : number.format(report.views.value)}
            detail={
              report.views.value === null
                ? t('report.notMeasured')
                : report.views.excluded.length > 0
                  ? t('report.notCounting', { networks: report.views.excluded.map(networkName).join(', ') })
                  : (percentChange(report.views.change) ?? t('report.noComparison', { month: previousLabel }))
            }
            tone={changeTone(report.views.excluded.length > 0 ? null : report.views.change)}
          />
          <Tile
            label={t('report.engagements')}
            value={report.engagements.value === null ? '—' : number.format(report.engagements.value)}
            detail={
              report.engagements.value === null
                ? t('report.notMeasured')
                : (percentChange(report.engagements.change) ?? t('report.noComparison', { month: previousLabel }))
            }
            tone={changeTone(report.engagements.change)}
          />
          <Tile
            label={t('report.bestDay')}
            value={report.bestDay ? weekdayName(report.bestDay.weekday, locale) : '—'}
            detail={
              report.bestDay
                ? t('report.bestDayDetail', { posts: report.bestDay.posts, rate: formatRate(report.bestDay.rate) })
                : t('report.bestDayNone', { min: MIN_POSTS_FOR_BEST })
            }
            tone="muted"
          />
        </section>

        {report.posts.value === 0 ? (
          <p className="border-[1.5px] border-dashed border-[#D8D3C9] px-5 py-8 text-center font-sans text-[15px] text-ink-soft">
            {t('report.empty', { month: monthName(month, locale, false) })}
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1.6fr_1fr]">
            <TopPosts report={report} title={t('report.topPosts')} networkName={networkName} format={(n) => number.format(n)} t={t} />
            <section className="flex flex-col gap-4 self-start rounded-[4px] border-[1.5px] border-ink bg-paper px-5 py-5">
              <MonoLabel>
                {report.views.basis ? t('report.byNetwork', { basis: viewsLabel }) : t('report.byNetworkFallback')}
              </MonoLabel>
              <ul className="flex flex-col gap-4">
                {report.networks.map((network, i) => (
                  <li key={network.platform} className="flex flex-col gap-1.5">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="font-sans text-[14px] text-ink">{networkName(network.platform)}</span>
                      <span className="font-mono text-[12px] text-ink-soft">
                        {network.value === null
                          ? t('report.postCount', { count: network.posts })
                          : network.comparable
                            ? number.format(network.value)
                            : `${number.format(network.value)} ${t(`report.unit.${network.basis ?? 'views'}`)}`}
                      </span>
                    </div>
                    {network.comparable ? (
                      <div className="h-[6px] w-full bg-[#ECE7DE]">
                        <div
                          className={cn('h-full', i === 0 ? 'bg-[#FF6D1F]' : 'bg-ink')}
                          style={{ width: `${Math.max(2, Math.round(network.share * 100))}%` }}
                        />
                      </div>
                    ) : (
                      network.value !== null && (
                        <span className="font-sans text-[12px] text-ink-muted">
                          {t('report.otherMeasure', { unit: t(`report.unit.${network.basis ?? 'views'}`) })}
                        </span>
                      )
                    )}
                  </li>
                ))}
              </ul>
            </section>
          </div>
        )}

        <footer className="pt-2">
          <p className="font-sans text-[13px] text-ink-muted">
            {t('report.footer', { date: formatClientDay(review.expiresAt, locale, review.workspace.timezone) })}
          </p>
        </footer>
      </main>
    </div>
  );
}

type Tone = 'up' | 'down' | 'muted';

function changeTone(change: number | null): Tone {
  if (change === null || change === 0) return 'muted';
  return change > 0 ? 'up' : 'down';
}

function MonoLabel({ children }: { children: React.ReactNode }) {
  return <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-ink-soft">{children}</p>;
}

function Tile({ label, value, detail, tone }: { label: string; value: string; detail: string | null; tone: Tone }) {
  return (
    <div className="flex flex-col gap-3 rounded-[4px] border-[1.5px] border-ink bg-paper px-5 py-5">
      <MonoLabel>{label}</MonoLabel>
      <p className="truncate font-sans text-[38px] font-light leading-none text-ink">{value}</p>
      <p
        className={cn(
          'min-h-[16px] font-mono text-[12px]',
          tone === 'up' ? 'text-ok' : tone === 'down' ? 'text-danger' : 'text-ink-muted'
        )}
      >
        {detail}
      </p>
    </div>
  );
}

function MonthPicker({
  label,
  current,
  options,
}: {
  label: string;
  current: string;
  options: Array<{ key: string; label: string; href: string; active: boolean }>;
}) {
  return (
    <details className="group relative">
      <summary
        aria-label={label}
        className="flex cursor-pointer list-none items-center gap-2 rounded-[4px] border-[1.5px] border-ink bg-paper px-4 py-[9px] font-sans text-[14px] text-ink hover:bg-white [&::-webkit-details-marker]:hidden"
      >
        {current}
        <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" />
      </summary>
      <ul className="absolute right-0 z-10 mt-1.5 max-h-[320px] w-[200px] overflow-auto rounded-[4px] border-[1.5px] border-ink bg-paper py-1 shadow-[2px_3px_0_0_theme(colors.ink)]">
        {options.map((option) => (
          <li key={option.key}>
            <a
              href={option.href}
              aria-current={option.active ? 'page' : undefined}
              className={cn(
                'block px-4 py-2 font-sans text-[14px] text-ink hover:bg-band',
                option.active && 'font-semibold'
              )}
            >
              {option.label}
            </a>
          </li>
        ))}
      </ul>
    </details>
  );
}

function TopPosts({
  report,
  title,
  networkName,
  format,
  t,
}: {
  report: ClientReport;
  title: string;
  networkName: (platform: string) => string;
  format: (n: number) => string;
  t: ReturnType<typeof createTranslator>;
}) {
  return (
    <section className="flex flex-col rounded-[4px] border-[1.5px] border-ink bg-paper">
      <div className="border-b border-rule px-5 py-4">
        <MonoLabel>{title}</MonoLabel>
      </div>
      <ul className="flex flex-col divide-y divide-rule">
        {report.topPosts.map((post) => (
          <li key={`${post.postId}:${post.platform}`} className="flex items-center gap-3.5 px-5 py-3.5">
            <span className="relative h-11 w-11 shrink-0 overflow-hidden rounded-[3px] bg-gradient-to-br from-[#F6D3B5] to-[#E8955C]">
              {post.imageUrl ? (
                <Image src={post.imageUrl} alt="" fill className="object-cover" unoptimized />
              ) : post.videoUrl ? (
                <video src={post.videoUrl} muted playsInline preload="metadata" className="h-full w-full object-cover" />
              ) : null}
            </span>
            <span className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="truncate font-sans text-[14.5px] text-ink">{post.text || '—'}</span>
              <span className="font-mono text-[11px] uppercase tracking-[0.12em] text-ink-muted">{networkName(post.platform)}</span>
            </span>
            <span className="flex shrink-0 flex-col items-end gap-1 text-right">
              <span className="font-mono text-[13px] text-ink">
                {post.views === null ? '—' : `${format(post.views)} ${t(`report.unit.${post.basis ?? 'views'}`)}`}
              </span>
              {post.engagements !== null && (
                <span className="font-mono text-[11px] text-ink-muted">
                  {t('report.engagementCount', { count: post.engagements, value: format(post.engagements) })}
                </span>
              )}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
