import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { generatePageMetadata } from '@/lib/seo';
import { getMessages, createTranslator } from '@/lib/translations';
import { getChangelog } from '@/lib/changelog';
import { CHANGE_TYPES, formatChangelogDate } from '@/lib/changelog-shared';
import { ChangelogInline } from '@/components/changelog/changelog-inline';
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

/**
 * Every change that reached production, newest first.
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

  return (
    <div className="bg-paper text-ink min-h-screen">
      <LandingHeader />

      <main className="pb-24">
        <div className="mx-auto w-full max-w-[calc(1080px+5rem)] px-[18px] md:px-10">
          <header className="flex flex-col gap-5 pt-14 md:pt-20 pb-12 md:pb-16 max-w-[720px]">
            <div className="flex items-center gap-2.5">
              <span className="w-6 h-px bg-flame" aria-hidden />
              <span className="font-sans text-[11px] font-bold tracking-[0.25em] text-flame uppercase">
                {t('eyebrow')}
              </span>
            </div>
            <h1 className="font-sans font-bold text-ink text-[34px] sm:text-[40px] md:text-[44px] leading-[1.1] tracking-[-0.03em]">
              {t('title')}
            </h1>
            <p className="font-sans text-ink-soft text-[18px] md:text-[19px] leading-[1.5]">{t('intro')}</p>
          </header>

          {entries.length === 0 && <p className="font-sans text-ink-muted">{t('empty')}</p>}

          <ol className="flex flex-col">
            {entries.map((entry) => (
              <li
                key={entry.slug}
                id={entry.slug}
                className="scroll-mt-24 grid gap-4 md:grid-cols-[200px_1fr] md:gap-12 border-t border-rule py-10 md:py-14"
              >
                <div>
                  <a
                    href={`#${entry.slug}`}
                    className="font-mono text-[13px] text-ink-muted hover:text-flame transition-colors md:sticky md:top-24"
                  >
                    <time dateTime={entry.date}>{formatChangelogDate(entry.date, locale)}</time>
                  </a>
                </div>

                <article className="min-w-0 max-w-[720px]">
                  <h2 className="font-sans font-bold text-ink text-[24px] md:text-[28px] leading-[1.2] tracking-[-0.02em]">
                    {entry.title}
                  </h2>
                  <p className="mt-3 font-sans text-ink-soft text-[17px] leading-[1.55]">{entry.summary}</p>

                  {CHANGE_TYPES.map((type) => {
                    const items = entry.items.filter((i) => i.type === type);
                    if (items.length === 0) return null;
                    return (
                      <section key={type} className="mt-8">
                        <h3 className="font-sans text-[11px] font-bold tracking-[0.2em] uppercase text-ink-muted">
                          {t(`types.${type}`)}
                        </h3>
                        <ul className="mt-3 flex flex-col gap-3">
                          {items.map((item, i) => (
                            <li key={i} className="flex gap-3 font-sans text-[16px] leading-[1.6] text-ink">
                              <span
                                className={`mt-[10px] h-[6px] w-[6px] shrink-0 ${type === 'new' ? 'bg-flame' : 'bg-ink'}`}
                                aria-hidden
                              />
                              <span className="min-w-0 flex-1">
                                <ChangelogInline text={item.text} />
                                {item.media &&
                                  (item.media.video ? (
                                    <video
                                      className="mt-3 block w-full border border-rule"
                                      src={item.media.video}
                                      poster={item.media.image}
                                      aria-label={item.media.alt}
                                      autoPlay
                                      muted
                                      loop
                                      playsInline
                                      preload="metadata"
                                    />
                                  ) : (
                                    // eslint-disable-next-line @next/next/no-img-element -- an animated GIF must not go through next/image
                                    <img className="mt-3 block w-full border border-rule" src={item.media.image} alt={item.media.alt} loading="lazy" />
                                  ))}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </section>
                    );
                  })}
                </article>
              </li>
            ))}
          </ol>
        </div>
      </main>

      <LandingFooter />
    </div>
  );
}
