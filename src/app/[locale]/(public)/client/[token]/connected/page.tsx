import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { CheckCircle2, CircleAlert } from 'lucide-react';
import { setRequestLocale } from 'next-intl/server';
import { getMessages, createTranslator } from '@/lib/translations';
import { resolveClientLinkToken } from '@/lib/client-links/client-links';
import { getAdminDb } from '@/lib/firebase-admin';
import { PLATFORM_BRAND, type SocialPlatform } from '@/components/socials/platform-brand';
import { ClientLinkHeader } from '@/components/client-link/client-link-chrome';
import { pageNamesLine, parseLostPages } from '@/lib/socials/facebook-callback-pages';

/**
 * Where a client lands after connecting an account from their client link:
 * the OAuth callback's `?success=<platform>_connected` or `?error=<code>`,
 * brought here from the app's Connections page by the proxy
 * (`lib/client-links/connect-return.ts`). Says what happened and links back.
 */
export const dynamic = 'force-dynamic';

type Props = {
  params: Promise<{ locale: string; token: string }>;
  searchParams: Promise<{ success?: string; error?: string; platform?: string; lostPages?: string | string[] }>;
};

/**
 * Names of the Facebook Pages this connect cut off. The ids come from the URL,
 * so only Pages of this link's workspace that do need a reconnect are named.
 */
async function lostPageNames(param: string | string[] | undefined, workspaceId: string): Promise<string[]> {
  const ids = parseLostPages(typeof param === 'string' ? param : null);
  if (ids.length === 0) return [];
  const accounts = getAdminDb().collection('social_accounts');
  const docs = await Promise.all(ids.map((id) => accounts.doc(id).get()));
  return docs.flatMap((doc) => {
    const data = doc.data();
    return data?.workspaceId === workspaceId &&
      data.platform === 'facebook' &&
      data.tokenHealthStatus === 'needs_reconnection' &&
      typeof data.accountName === 'string'
      ? [data.accountName]
      : [];
  });
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = createTranslator(getMessages(locale), 'clientLink');
  return { title: `${t('metaTitle')} | Antwork`, robots: { index: false, follow: false }, referrer: 'no-referrer' };
}

/** `linkedin_connected` → LinkedIn; anything else → null. */
function platformOf(code: string | undefined): string | null {
  const name = /^([a-z]+)_connected$/.exec(code ?? '')?.[1] ?? code;
  return name && name in PLATFORM_BRAND ? PLATFORM_BRAND[name as SocialPlatform].name : null;
}

export default async function ClientConnectedPage({ params, searchParams }: Props) {
  const { locale: rawLocale, token } = await params;
  const { success, error, platform, lostPages } = await searchParams;
  const locale = rawLocale === 'es' ? 'es' : 'en';
  setRequestLocale(locale);

  const link = await resolveClientLinkToken(token, 'connect');
  if (!link) notFound();
  const workspace = (await getAdminDb().collection('workspaces').doc(link.workspaceId).get()).data() ?? {};
  const t = createTranslator(getMessages(locale), 'clientLink');

  const lost = await lostPageNames(lostPages, link.workspaceId);

  const ok = !!success && !error;
  const name = platformOf(success) ?? platformOf(platform);
  const back = `${locale === 'es' ? '/es' : ''}/client/${encodeURIComponent(token)}`;

  return (
    <div className="min-h-screen bg-paper text-ink">
      <ClientLinkHeader
        workspaceName={typeof workspace.name === 'string' && workspace.name ? workspace.name : 'Antwork'}
        logoUrl={typeof workspace.logoUrl === 'string' && workspace.logoUrl ? workspace.logoUrl : null}
        suffix={t('headerSuffix')}
        sharedWith={t('sharedWith')}
      />
      <main className="mx-auto flex w-full max-w-[640px] flex-col items-start gap-4 px-4 pb-16 pt-16 md:px-6">
        {ok ? <CheckCircle2 className="h-7 w-7 text-ok" /> : <CircleAlert className="h-7 w-7 text-danger" />}
        <h1 className="font-sans text-[30px] font-normal leading-[1.15] tracking-[-0.02em] text-ink">
          {ok
            ? name
              ? t('connected.successTitle', { platform: name })
              : t('connected.successTitleGeneric')
            : t('connected.errorTitle')}
        </h1>
        <p className="font-sans text-[15px] leading-[1.6] text-ink-soft">
          {ok ? t('connected.successBody') : error === 'rate_limited' ? t('connected.rateLimited') : t('connected.errorBody')}
        </p>
        {lost.length > 0 && (
          <p
            role="alert"
            className="border-l-[3px] border-l-flame bg-flame-tint px-4 py-3 font-sans text-[15px] leading-[1.6] text-ink"
          >
            {t('connected.pagesLost', { count: lost.length, pages: pageNamesLine(lost) })}
          </p>
        )}
        <a
          href={`${back}#accounts`}
          className="mt-2 border-[1.5px] border-ink bg-paper px-4 py-[10px] font-sans text-[14px] font-semibold text-ink transition-colors hover:bg-band"
        >
          {t('connected.back')}
        </a>
      </main>
    </div>
  );
}
