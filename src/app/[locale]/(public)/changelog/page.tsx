import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { ArrowRight } from 'lucide-react';
import { generatePageMetadata } from '@/lib/seo';
import { getMessages, createTranslator } from '@/lib/translations';
import { getChangelog } from '@/lib/changelog';
import { CHANGE_TYPES, formatChangelogDate, type ChangeType } from '@/lib/changelog-shared';
import { Link } from '@/i18n/routing';
import { raisedClass } from '@/components/ui/raised-button';
import { ChangelogFeed, type ChangelogMonth } from '@/components/changelog/changelog-feed';
import { LandingHeader } from '@/components/landing/ai-native/landing-header';
import { LandingFooter } from '@/components/landing/ai-native/landing-footer';

export const revalidate = 3600;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = createTranslator(getMessages(locale), 'changelog');

  return generatePageMetadata({
    locale,
    title: String(t('meta.title')),
    description: String(t('meta.description')),
    path: '/changelog',
  });
}

function monthName(month: string, locale: string, withYear: boolean): string {
  return new Date(`${month}-15T12:00:00Z`).toLocaleDateString(locale === 'es' ? 'es-ES' : 'en-US', {
    month: 'long',
    ...(withYear ? { year: 'numeric' } : {}),
    timeZone: 'UTC',
  });
}

/**
 * Every change that reached production, newest first, as one timeline with
 * each release's clips after its changes.
 *
 * The entries are files in `content/changelog/`, and the monthly email renders
 * the same files (`src/lib/emails/changelog.ts`), so the page and the email
 * cannot say different things. Each entry's anchor is its date, which is what
 * the email links to.
 */
export default async function ChangelogPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = createTranslator(getMessages(locale), 'changelog');
  const entries = getChangelog(locale);

  const counts = {
    all: entries.reduce((n, e) => n + e.items.length, 0),
    ...Object.fromEntries(CHANGE_TYPES.map((type) => [type, entries.reduce((n, e) => n + e.items.filter((i) => i.type === type).length, 0)])),
  } as Record<'all' | ChangeType, number>;

  const months: ChangelogMonth[] = [];
  for (const e of entries) {
    const key = e.date.slice(0, 7);
    const m = months.find((x) => x.key === key) ?? months[months.push({ key, label: monthName(key, locale, true), slugs: [] }) - 1];
    m.slugs.push(e.slug);
  }

  const labels = {
    all: String(t('filters.all')),
    filterLabel: String(t('filters.label')),
    types: Object.fromEntries(CHANGE_TYPES.map((type) => [type, String(t(`types.${type}`))])) as Record<ChangeType, string>,
    releasesSince: entries.length
      ? String(t('releasesSince', { count: entries.length, date: formatChangelogDate(entries[entries.length - 1].date, locale) }))
      : '',
    latest: String(t('latest')),
    railLabel: String(t('railLabel')),
  };

  return (
    <div className="bg-paper text-ink min-h-screen">
      <LandingHeader />

      <main>
        <header className="mx-auto flex max-w-[1360px] flex-col justify-between gap-10 px-[18px] pt-14 pb-12 md:px-10 md:pt-20 md:pb-14 lg:flex-row lg:items-end lg:gap-20">
          <div className="flex max-w-[680px] flex-col gap-5">
            <div className="flex items-center gap-2.5">
              <span className="w-6 h-px bg-flame" aria-hidden />
              <span className="font-sans text-[11px] font-bold tracking-[0.25em] text-flame uppercase">{t('eyebrow')}</span>
            </div>
            <h1 className="font-sans font-bold text-ink text-[38px] sm:text-[46px] md:text-[56px] leading-[1.05] tracking-[-0.03em]">{t('title')}</h1>
            <p className="font-sans text-ink-soft text-[18px] md:text-[19px] leading-[1.5]">{t('intro')}</p>
          </div>
          <div className="flex max-w-[380px] flex-col gap-3.5">
            <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-ink-muted">{t('subscribe.label')}</span>
            <p className="font-sans text-[14px] leading-[1.55] text-ink-soft">{t('subscribe.body')}</p>
            <Link href="/login" className={raisedClass('primary', 'w-fit', 'md')}>
              {t('subscribe.cta')}
              <ArrowRight className="h-[15px] w-[15px]" aria-hidden />
            </Link>
          </div>
        </header>

        {entries.length === 0 ? (
          <p className="mx-auto max-w-[1360px] px-[18px] pb-24 font-sans text-ink-muted md:px-10">{t('empty')}</p>
        ) : (
          <ChangelogFeed
            entries={entries}
            months={months}
            counts={counts}
            labels={labels}
            locale={locale}
            formattedDates={Object.fromEntries(entries.map((e) => [e.slug, formatChangelogDate(e.date, locale)]))}
          />
        )}
      </main>

      <LandingFooter />
    </div>
  );
}

