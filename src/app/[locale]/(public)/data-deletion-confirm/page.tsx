import type { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { redirect } from '@/i18n/routing';
import { ConfirmDeletionForm } from '@/components/data-deletion/confirm-deletion-form';
import { LandingFooter } from '@/components/landing/ai-native/landing-footer';
import { LandingHeader } from '@/components/landing/ai-native/landing-header';
import { readDeletionVerification } from '@/lib/data-deletion-verification';
import { getAdminDb } from '@/lib/firebase-admin';
import { getPlatformDisplayName } from '@/lib/platform-utils';
import { generatePageMetadata } from '@/lib/seo';
import { createTranslator, getMessages } from '@/lib/translations';
import { DELETION_GRACE_DAYS, youtubeDeletionStamp } from '@/lib/youtube-data/stamp';

/**
 * Where the link in the data deletion email leads: what will be deleted and
 * when, and the button that confirms it. Opening it changes nothing.
 */

interface DataDeletionConfirmPageProps {
  searchParams: Promise<{ token?: string | string[] }>;
  params: Promise<{ locale: string }>;
}

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: Pick<DataDeletionConfirmPageProps, 'params'>): Promise<Metadata> {
  const { locale } = await params;
  const t = createTranslator(getMessages(locale), 'dataDeletion.confirm');
  return generatePageMetadata({
    locale,
    title: `${String(t('title'))} - Antwork`,
    description: String(t('metaDescription')),
    path: '/data-deletion-confirm',
    noIndex: true,
  });
}

function Panel({ title, lines }: { title: string; lines: string[] }) {
  return (
    <div className="bg-[#FAF7F1] border border-[#E5E2DC] p-6 sm:p-8 flex flex-col gap-3">
      <h2 className="font-sans text-[16px] font-semibold text-[#1A1A1A]">{title}</h2>
      {lines.map((line) => (
        <p key={line} className="font-sans text-[14px] text-[#555555] leading-[1.6]">
          {line}
        </p>
      ))}
    </div>
  );
}

export default async function DataDeletionConfirmPage(props: DataDeletionConfirmPageProps) {
  const { locale } = await props.params;
  setRequestLocale(locale);
  const { token } = await props.searchParams;

  const found = await readDeletionVerification(typeof token === 'string' ? token : null);
  if ('problem' in found) {
    return redirect({ href: `/data-deletion-request?error=${found.problem}`, locale });
  }

  const messages = createTranslator(getMessages(locale), 'dataDeletion.confirm');
  const t = (key: string, values?: Record<string, string | number>) => String(messages(key, values));

  const accounts = found.userId
    ? (await getAdminDb().collection('social_accounts').where('ownerId', '==', found.userId).get()).docs.map((doc) => doc.data())
    : [];
  // The same question the confirmation asks: a channel already emptied has nothing left to delete.
  const channels = accounts.filter((account) => Object.keys(youtubeDeletionStamp(account, 'deletion_request')).length > 0).length;
  const others = [
    ...new Set(accounts.filter((a) => a.platform !== 'youtube').map((a) => getPlatformDisplayName(String(a.platform)))),
  ].sort();

  return (
    <div className="bg-[#FDFCF9] text-[#1A1A1A] min-h-screen">
      <LandingHeader />
      <main>
        <section className="mx-auto w-full max-w-[calc(1280px+5rem)] px-[18px] md:px-10 pt-16 md:pt-24 pb-20">
          <div className="max-w-2xl mx-auto flex flex-col gap-6">
            <h1 className="text-[36px] md:text-[44px] font-semibold text-[#1A1A1A] tracking-[-0.025em] leading-[1.1]">
              {t('title')}
            </h1>
            <p className="font-sans text-[15px] md:text-[16px] text-[#555555] leading-[1.65]">{t('lead')}</p>

            {channels > 0 && (
              <Panel
                title={t('youtubeTitle')}
                lines={[
                  t('youtubeChannels', { count: channels }),
                  t('youtubeWhat'),
                  t('youtubeWhen', { days: DELETION_GRACE_DAYS }),
                ]}
              />
            )}
            {others.length > 0 && (
              <Panel title={t('othersTitle')} lines={[t('othersWhat', { platforms: others.join(', ') }), t('othersWhen')]} />
            )}
            <p className="font-sans text-[14px] text-[#1A1A1A] leading-[1.6]">
              {channels > 0 || others.length > 0 ? t('permanent') : t('nothing')}
            </p>

            <ConfirmDeletionForm token={found.token} label={t('confirm')} sendingLabel={t('sending')} />
            <p className="font-sans text-[13px] text-[#777777] leading-[1.6]">{t('notYou')}</p>
          </div>
        </section>
      </main>
      <LandingFooter />
    </div>
  );
}
