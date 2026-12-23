import { CheckCircle, AlertCircle, Loader2, ArrowRight } from 'lucide-react';
import { reportServerError } from '@/lib/server-error-reporting';
import { Link } from '@/i18n/routing';
import { FacebookDataDeletionService } from '@/services/facebook-data-deletion-service';
import { CopyConfirmationCode } from '@/components/data-deletion/copy-confirmation-code';
import { setRequestLocale } from 'next-intl/server';
import { getMessages, createTranslator } from '@/lib/translations';
import type { Metadata } from 'next';
import { SUPPORT_EMAIL } from '@/lib/support/contact';
import { generatePageMetadata } from '@/lib/seo';
import { LandingHeader } from '@/components/landing/ai-native/landing-header';
import { LandingFooter } from '@/components/landing/ai-native/landing-footer';

interface DataDeletionStatusPageProps {
  searchParams: Promise<{ id?: string }>;
  params: Promise<{ locale: string }>;
}

export const dynamic = 'force-dynamic';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;

  const titles = {
    en: 'Data Deletion Status - Antwork',
    es: 'Estado de Eliminación de Datos - Antwork',
  };
  const descriptions = {
    en: 'Check the status of your data deletion request from Antwork.',
    es: 'Verifica el estado de tu solicitud de eliminación de datos de Antwork.',
  };

  return generatePageMetadata({
    locale,
    title: titles[locale as keyof typeof titles] || titles.en,
    description: descriptions[locale as keyof typeof descriptions] || descriptions.en,
    path: '/data-deletion-status',
    noIndex: true,
  });
}

function Page({ children }: { children: React.ReactNode }) {
  return (
    <div className="bg-[#FDFCF9] text-[#1A1A1A] min-h-screen">
      <LandingHeader />
      <main>{children}</main>
      <LandingFooter />
    </div>
  );
}

export default async function DataDeletionStatusPage(props: DataDeletionStatusPageProps) {
  const searchParams = await props.searchParams;
  const { locale } = await props.params;
  setRequestLocale(locale);

  const messages = getMessages(locale);
  const t = createTranslator(messages, 'dataDeletion.status');

  const confirmationCode = searchParams.id;

  // Missing code
  if (!confirmationCode) {
    return (
      <Page>
        <section className="mx-auto w-full max-w-[calc(1280px+5rem)] px-[18px] md:px-10 pt-16 md:pt-24 pb-20">
          <div className="max-w-2xl mx-auto flex flex-col gap-5 items-start">
            <h1 className="text-[36px] md:text-[44px] font-semibold text-[#1A1A1A] tracking-[-0.025em] leading-[1.1]">
              {String(t('title'))}
            </h1>
            <p className="font-sans text-[15px] md:text-[16px] text-[#555555] leading-[1.65]">
              {String(t('invalidCodeDescription'))}
            </p>
            <Link
              href="/data-deletion-request"
              className="mt-2 py-3 px-5 inline-flex items-center gap-2 font-sans text-[14px] font-semibold bg-[#1A1A1A] text-[#FDFCF9] hover:bg-[#FF6D1F] hover:text-[#1A1A1A] transition-colors"
            >
              {String(t('returnToAntwork'))}
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </section>
      </Page>
    );
  }

  // Fetch deletion status
  let deletionStatus = null;
  let error: string | null = null;

  try {
    deletionStatus = await FacebookDataDeletionService.getDeletionStatus(confirmationCode);
    if (!deletionStatus) {
      error = String(t('unableToFetch'));
    }
  } catch (err) {
    // Reported: a compliance surface. The page says "unable to fetch" and the
    // user has no other way to learn the state of their deletion request.
    // A malformed `id` (scanner payloads) never reaches here: the service
    // returns not-found for it before Firestore can throw.
    //
    // `reportServerError`, not `reportHandledError`: this file has no
    // `'use client'`, so it renders on the server, and the client reporter is
    // gated on `typeof window !== 'undefined'` (`analytics.ts`). The previous
    // call was a silent no-op — false coverage on a GDPR surface.
    await reportServerError(err, 'data_deletion_status.fetch');
    error = String(t('unableToFetch'));
  }

  // Error state
  if (error || !deletionStatus) {
    return (
      <Page>
        <section className="mx-auto w-full max-w-[calc(1280px+5rem)] px-[18px] md:px-10 pt-16 md:pt-24 pb-20">
          <div className="max-w-2xl mx-auto flex flex-col gap-6">
            <h1 className="text-[36px] md:text-[44px] font-semibold text-[#1A1A1A] tracking-[-0.025em] leading-[1.1]">
              {String(t('errorLoadingStatus'))}
            </h1>
            <p className="font-sans text-[15px] md:text-[16px] text-[#555555] leading-[1.65]">
              {error || String(t('unableToFetch'))}
            </p>

            <div className="bg-[#FAF7F1] border border-[#E5E2DC] p-6 flex flex-col gap-3">
              <span className="font-sans text-[10px] font-bold tracking-[0.22em] text-[#777777] uppercase">
                {String(t('confirmationCode'))}
              </span>
              <code className="font-mono text-[13px] text-[#1A1A1A] bg-[#FDFCF9] border border-[#E5E2DC] p-3 break-all">
                {confirmationCode}
              </code>
              <p className="font-sans text-[13px] text-[#555555] leading-[1.6]">
                {String(t('tryAgainLater'))}
              </p>
            </div>

            <Link
              href="/"
              className="self-start py-3 px-5 inline-flex items-center gap-2 font-sans text-[14px] font-semibold bg-[#1A1A1A] text-[#FDFCF9] hover:bg-[#FF6D1F] hover:text-[#1A1A1A] transition-colors"
            >
              {String(t('returnToAntwork'))}
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </section>
      </Page>
    );
  }

  // Status mapping (cream-friendly colors)
  const statusConfig = {
    pending: {
      eyebrowColor: '#A16207',
      panelBg: '#FFFBEB',
      panelBorder: '#FDE68A',
      icon: Loader2,
      iconColor: '#A16207',
      spin: true,
      label: String(t('status.pending.label')),
      title: String(t('status.pending.title')),
      description: String(t('status.pending.description')),
    },
    completed: {
      eyebrowColor: '#16A34A',
      panelBg: '#F1F8F4',
      panelBorder: '#BBE3C9',
      icon: CheckCircle,
      iconColor: '#16A34A',
      spin: false,
      label: String(t('status.completed.label')),
      title: String(t('status.completed.title')),
      description: String(t('status.completed.description')),
    },
    failed: {
      eyebrowColor: '#B91C1C',
      panelBg: '#FEF2F2',
      panelBorder: '#FECACA',
      icon: AlertCircle,
      iconColor: '#B91C1C',
      spin: false,
      label: String(t('status.failed.label')),
      title: String(t('status.failed.title')),
      description: String(t('status.failed.description')),
    },
    no_match: {
      eyebrowColor: '#A16207',
      panelBg: '#FFFBEB',
      panelBorder: '#FDE68A',
      icon: AlertCircle,
      iconColor: '#A16207',
      spin: false,
      label: String(t('status.no_match.label')),
      title: String(t('status.no_match.title')),
      description: String(t('status.no_match.description')),
    },
  };

  const config = statusConfig[deletionStatus.status];
  const StatusIcon = config.icon;

  // Date formatting
  let requestedDate = 'Unknown';
  let requestedTime = '';
  try {
    if (deletionStatus.requestedAt) {
      let date: Date;
      if (deletionStatus.requestedAt instanceof Date) {
        date = deletionStatus.requestedAt;
      } else if (
        typeof deletionStatus.requestedAt === 'object' &&
        'toDate' in deletionStatus.requestedAt
      ) {
        date = (deletionStatus.requestedAt as { toDate: () => Date }).toDate();
      } else {
        date = new Date(deletionStatus.requestedAt);
      }

      if (!isNaN(date.getTime())) {
        requestedDate = date.toLocaleDateString(locale === 'es' ? 'es-ES' : 'en-US', {
          year: 'numeric',
          month: 'long',
          day: 'numeric',
        });
        requestedTime = date.toLocaleTimeString(locale === 'es' ? 'es-ES' : 'en-US', {
          hour: '2-digit',
          minute: '2-digit',
        });
      }
    }
  } catch (e) {
    // error-reporting: log-only — a stored timestamp that will not format
    // leaves `requestedDate`/`requestedTime` unset, and the page renders the
    // status without them.
    console.error('Error formatting date:', e);
  }

  const platformName = deletionStatus.platform
    ? deletionStatus.platform.charAt(0).toUpperCase() + deletionStatus.platform.slice(1)
    : 'Facebook';

  return (
    <Page>
      <section className="mx-auto w-full max-w-[calc(1280px+5rem)] px-[18px] md:px-10 pt-16 md:pt-24 pb-20">
        <div className="max-w-2xl mx-auto flex flex-col gap-6">
          {/* Editorial header */}
          <div className="flex items-start gap-4">
            <span
              className="shrink-0 w-12 h-12 flex items-center justify-center"
              style={{ backgroundColor: config.panelBg, border: `1px solid ${config.panelBorder}` }}
            >
              <StatusIcon
                className={`w-5 h-5 ${config.spin ? 'animate-spin' : ''}`}
                style={{ color: config.iconColor }}
              />
            </span>
            <div className="flex flex-col gap-2">
              <h1 className="text-[32px] md:text-[40px] font-semibold text-[#1A1A1A] tracking-[-0.025em] leading-[1.1]">
                {config.title}
              </h1>
              <p className="font-sans text-[15px] text-[#555555] leading-[1.6]">
                {config.description}
              </p>
            </div>
          </div>

          {/* Confirmation code */}
          <div className="bg-[#FAF7F1] border border-[#E5E2DC] p-6 flex flex-col gap-3">
            <span className="font-sans text-[10px] font-bold tracking-[0.22em] text-[#777777] uppercase">
              {String(t('confirmationCode'))}
            </span>
            <div className="relative">
              <code className="block font-mono text-[13px] text-[#1A1A1A] bg-[#FDFCF9] border border-[#E5E2DC] p-3 pr-12 break-all">
                {confirmationCode}
              </code>
              <CopyConfirmationCode code={confirmationCode} />
            </div>
            <p className="font-sans text-[12px] text-[#777777] leading-[1.5]">
              {String(t('saveCodeForRecords'))}
            </p>
          </div>

          {/* Date row */}
          <div className="flex items-center justify-between flex-wrap gap-3 pb-2 border-b border-[#E5E2DC]">
            <span
              className="inline-flex items-center gap-1.5 px-2.5 py-1 font-sans text-[11px] font-semibold uppercase tracking-[0.15em]"
              style={{
                backgroundColor: config.panelBg,
                border: `1px solid ${config.panelBorder}`,
                color: config.iconColor,
              }}
            >
              <StatusIcon className={`w-3 h-3 ${config.spin ? 'animate-spin' : ''}`} />
              {config.label}
            </span>
            <div className="font-sans text-[13px] text-[#555555]">
              <span className="font-semibold text-[#1A1A1A]">{String(t('requested'))}</span>{' '}
              <span>{requestedDate}</span>
              {requestedTime && (
                <span className="text-[#777777]">
                  {' '}
                  {locale === 'es' ? 'a las' : 'at'} {requestedTime}
                </span>
              )}
            </div>
          </div>

          {/* What was deleted (completed) */}
          {deletionStatus.status === 'completed' && (
            <div
              className="p-6 flex flex-col gap-3"
              style={{ backgroundColor: '#F1F8F4', border: '1px solid #BBE3C9' }}
            >
              <ul className="flex flex-col gap-2.5">
                {[
                  String(t('whatWasDeletedItems.allData', { platform: platformName })),
                  String(t('whatWasDeletedItems.tokens')),
                  String(t('whatWasDeletedItems.connections')),
                  String(t('whatWasDeletedItems.cached')),
                ].map((item) => (
                  <li key={item} className="flex items-start gap-2.5">
                    <span className="mt-2 w-3 h-px bg-[#16A34A] shrink-0" />
                    <span className="font-sans text-[14px] text-[#1A1A1A] leading-[1.55]">
                      {item}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Failed message */}
          {deletionStatus.status === 'failed' && (
            <div className="bg-[#FEF2F2] border border-[#FECACA] p-5 flex items-start gap-3">
              <AlertCircle className="w-4 h-4 text-[#B91C1C] mt-0.5 shrink-0" />
              <div className="flex flex-col gap-1">
                <p className="font-sans text-[13px] font-semibold text-[#B91C1C]">
                  {String(t('processingError'))}
                </p>
                <p className="font-sans text-[13px] text-[#1A1A1A] leading-[1.6]">
                  {String(t('processingErrorContent'))}
                </p>
              </div>
            </div>
          )}

          {/* Nothing matched: how to ask by email */}
          {deletionStatus.status === 'no_match' && (
            <div className="bg-[#FFFBEB] border border-[#FDE68A] p-5 flex items-start gap-3">
              <AlertCircle className="w-4 h-4 text-[#A16207] mt-0.5 shrink-0" />
              <div className="flex flex-col gap-1">
                <p className="font-sans text-[13px] font-semibold text-[#A16207]">{String(t('noMatch'))}</p>
                <p className="font-sans text-[13px] text-[#1A1A1A] leading-[1.6]">
                  {String(t('noMatchContent'))}{' '}
                  <a href={`mailto:${SUPPORT_EMAIL}`} className="font-semibold underline break-all">
                    {SUPPORT_EMAIL}
                  </a>
                </p>
              </div>
            </div>
          )}

          {/* Pending message */}
          {deletionStatus.status === 'pending' && (
            <div className="bg-[#FFFBEB] border border-[#FDE68A] p-5 flex items-start gap-3">
              <Loader2 className="w-4 h-4 text-[#A16207] mt-0.5 shrink-0 animate-spin" />
              <div className="flex flex-col gap-1">
                <p className="font-sans text-[13px] font-semibold text-[#A16207]">
                  {String(t('processing'))}
                </p>
                <p className="font-sans text-[13px] text-[#1A1A1A] leading-[1.6]">
                  {String(t('processingContent'))}
                </p>
              </div>
            </div>
          )}

          {/* Important note */}
          {deletionStatus.status !== 'no_match' && (
            <div className="bg-[#FAF7F1] border border-[#E5E2DC] p-6 flex flex-col gap-2">
              <p className="font-sans text-[13px] text-[#555555] leading-[1.6]">
                {String(t('importantNoteContent'))}
              </p>
            </div>
          )}

          {/* Return */}
          <Link
            href="/"
            className="self-start py-3 px-5 inline-flex items-center gap-2 font-sans text-[14px] font-semibold bg-[#1A1A1A] text-[#FDFCF9] hover:bg-[#FF6D1F] hover:text-[#1A1A1A] transition-colors"
          >
            {String(t('returnToAntwork'))}
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </section>
    </Page>
  );
}
