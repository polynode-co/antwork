import Image from 'next/image';
import { notFound, redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { Check, Plus } from 'lucide-react';
import { setRequestLocale } from 'next-intl/server';
import { getMessages, createTranslator } from '@/lib/translations';
import { recordClientLinkOpen, resolveClientLinkToken } from '@/lib/client-links/client-links';
import { loadClientReview } from '@/lib/client-links/review';
import { formatClientDate, formatClientDay } from '@/lib/client-links/format';
import { hasFeature } from '@/lib/billing/agency-features';
import { CLIENT_CONNECT_PLATFORMS } from '@/lib/client-links/platforms';
import { captureServer } from '@/lib/server-analytics';
import { EVENTS } from '@/lib/events';
import { reportServerError } from '@/lib/server-error-reporting';
import { PLATFORM_BRAND } from '@/components/socials/platform-brand';
import { ClientLinkHeader, Eyebrow, SharedWithAntwork } from '@/components/client-link/client-link-chrome';
import { ClientReview } from '@/components/client-link/client-review';
import { ClientReviewCountProvider, ReviewTabLabel } from '@/components/client-link/review-count';
import { cn } from '@/lib/utils';

/**
 * The page a client opens from their client link (Agency): the posts held
 * for their approval, with Approve and Request changes, and buttons to
 * connect their own accounts. No login; the token in the URL is the access,
 * and an unknown, revoked or expired one (or an owner no longer on Agency)
 * is a 404.
 *
 * Server-rendered on every request: what is pending changes under it.
 */
export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ locale: string; token: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = createTranslator(getMessages(locale), 'clientLink');
  return {
    title: `${t('metaTitle')} | Antwork`,
    description: t('metaDescription'),
    robots: { index: false, follow: false },
    // The token is the URL: never hand it to an image host or a link target.
    referrer: 'no-referrer',
  };
}

export default async function ClientLinkPage({ params }: Props) {
  const { locale: rawLocale, token } = await params;
  const locale = rawLocale === 'es' ? 'es' : 'en';
  setRequestLocale(locale);

  const link = await resolveClientLinkToken(token);
  if (!link) notFound();

  const base = `${locale === 'es' ? '/es' : ''}/client/${encodeURIComponent(token)}`;
  const canReport = link.scopes.includes('report') && (await hasFeature(link.ownerId, 'reports'));
  // A report-only link has nothing on this page: its home is the report.
  if (!link.scopes.includes('review') && !link.scopes.includes('connect')) {
    if (canReport) redirect(`${base}/report`);
    notFound();
  }

  try {
    if (await recordClientLinkOpen(link)) {
      await captureServer(link.ownerId, EVENTS.CLIENT_LINK_OPENED, {
        workspace_id: link.workspaceId,
        client_link_id: link.id,
        first_open: link.lastOpenedAt === null,
      });
    }
  } catch (error) {
    // Reported, and the page still renders: the client came to review, and a
    // missed "opened" stamp must not stop them.
    await reportServerError(error, 'client_link.record_open', { workspaceId: link.workspaceId });
  }

  const review = await loadClientReview(link);
  const t = createTranslator(getMessages(locale), 'clientLink');
  const tz = review.workspace.timezone;
  const canReview = review.scopes.includes('review');
  const canConnect = review.scopes.includes('connect');
  const pending = review.posts.filter((p) => p.state === 'pending').length;
  const connected = new Set(review.connected);

  const tabs = [
    ...(canReview ? [{ label: <ReviewTabLabel fallback={pending} />, href: '#review', active: true }] : []),
    ...(canReport ? [{ label: t('tabs.report'), href: `${base}/report`, active: false }] : []),
    ...(canConnect ? [{ label: t('tabs.accounts'), href: '#accounts', active: !canReview }] : []),
  ];

  return (
    <ClientReviewCountProvider initial={pending}>
      <div className="min-h-screen bg-paper text-ink">
        <ClientLinkHeader
          workspaceName={review.workspace.name}
          logoUrl={review.workspace.logoUrl}
          suffix={t('headerSuffix')}
          sharedWith={t('sharedWith')}
          tabs={tabs}
        />
        <main className="mx-auto flex w-full max-w-[968px] flex-col gap-10 px-4 pb-16 pt-12 md:px-6 md:pt-16">
          {canReview && (
            <div id="review">
              <ClientReview
                token={token}
                locale={locale}
                timeZone={tz}
                sharedBy={review.sharedBy}
                posts={review.posts.map((p) => ({
                  ...p,
                  goesOutLabel: p.goesOutAt ? formatClientDate(p.goesOutAt, locale, tz) : null,
                  decidedLabel: p.decidedAt ? formatClientDay(p.decidedAt, locale, tz) : null,
                }))}
              />
            </div>
          )}

          {canConnect && (
            <section id="accounts" className="flex flex-col gap-4 bg-band px-6 py-7">
              <Eyebrow tone="ink">{t('connect.eyebrow')}</Eyebrow>
              <p className="font-sans text-[15px] leading-[1.6] text-ink-soft">
                {t('connect.intro', { workspace: review.workspace.name })}
              </p>
              <div className="flex flex-wrap gap-2.5">
                {CLIENT_CONNECT_PLATFORMS.map((platform) => {
                  const brand = PLATFORM_BRAND[platform];
                  const isConnected = connected.has(platform);
                  const content = (
                    <>
                      <Image src={brand.logo} alt="" width={15} height={15} className="h-[15px] w-[15px] object-contain" />
                      <span>{brand.name}</span>
                      {isConnected ? <Check className="h-3.5 w-3.5 text-ok" /> : <Plus className="h-3.5 w-3.5" />}
                    </>
                  );
                  const className = cn(
                    'flex items-center gap-2 px-3.5 py-2 font-sans text-[14px] font-semibold',
                    isConnected
                      ? 'border border-[#D8D3C9] bg-paper text-ink'
                      : 'border-[1.5px] border-ink bg-paper text-ink transition-colors hover:bg-white'
                  );
                  return isConnected ? (
                    <span key={platform} className={className} aria-label={t('connect.connected', { platform: brand.name })}>
                      {content}
                    </span>
                  ) : (
                    <a
                      key={platform}
                      href={`/api/client/${encodeURIComponent(token)}/connect/${platform}${locale === 'es' ? '?locale=es' : ''}`}
                      className={className}
                      aria-label={t('connect.add', { platform: brand.name })}
                      rel="noreferrer"
                    >
                      {content}
                    </a>
                  );
                })}
              </div>
            </section>
          )}

          <footer className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="font-sans text-[13px] text-ink-muted">
              {t('footer', { date: formatClientDay(review.expiresAt, locale, tz) })}
            </p>
            {tabs.length > 1 && <SharedWithAntwork label={t('sharedWith')} />}
          </footer>
        </main>
      </div>
    </ClientReviewCountProvider>
  );
}
