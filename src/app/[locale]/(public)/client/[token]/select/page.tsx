import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { getMessages, createTranslator } from '@/lib/translations';
import { resolveClientLinkToken } from '@/lib/client-links/client-links';
import { getAdminDb } from '@/lib/firebase-admin';
import { ClientLinkHeader } from '@/components/client-link/client-link-chrome';
import { ClientAccountPicker } from '@/components/client-link/client-account-picker';

/**
 * The account picker for a client connecting from their client link:
 * LinkedIn, Facebook, YouTube and Google Business Profile return several
 * accounts from one consent,
 * and the callback sends the browser to `?select=<platform>&sessionId=…`,
 * which the proxy brings here (`lib/client-links/connect-return.ts`).
 */
export const dynamic = 'force-dynamic';

const PICKERS = ['linkedin', 'facebook', 'youtube', 'google_business'] as const;

type Props = {
  params: Promise<{ locale: string; token: string }>;
  searchParams: Promise<{ platform?: string; sessionId?: string }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = createTranslator(getMessages(locale), 'clientLink');
  return { title: `${t('metaTitle')} | Antwork`, robots: { index: false, follow: false }, referrer: 'no-referrer' };
}

export default async function ClientSelectPage({ params, searchParams }: Props) {
  const { locale: rawLocale, token } = await params;
  const { platform, sessionId } = await searchParams;
  const locale = rawLocale === 'es' ? 'es' : 'en';
  setRequestLocale(locale);

  const picker = PICKERS.find((p) => p === platform);
  if (!picker || !sessionId) notFound();
  const link = await resolveClientLinkToken(token, 'connect');
  if (!link) notFound();
  const workspace = (await getAdminDb().collection('workspaces').doc(link.workspaceId).get()).data() ?? {};
  const t = createTranslator(getMessages(locale), 'clientLink');
  const back = `${locale === 'es' ? '/es' : ''}/client/${encodeURIComponent(token)}`;

  return (
    <div className="min-h-screen bg-paper text-ink">
      <ClientLinkHeader
        workspaceName={typeof workspace.name === 'string' && workspace.name ? workspace.name : 'Antwork'}
        logoUrl={typeof workspace.logoUrl === 'string' && workspace.logoUrl ? workspace.logoUrl : null}
        suffix={t('headerSuffix')}
        sharedWith={t('sharedWith')}
      />
      <main className="mx-auto w-full max-w-[640px] px-4 pb-16 pt-12 md:px-6">
        <ClientAccountPicker
          token={token}
          platform={picker}
          sessionId={sessionId}
          backHref={`${back}#accounts`}
          connectedHref={`${back}/connected?success=${picker}_connected`}
        />
      </main>
    </div>
  );
}
