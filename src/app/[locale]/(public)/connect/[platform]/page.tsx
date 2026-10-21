'use client';

import { useEffect, useMemo, useState } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Copy, ExternalLink } from 'lucide-react';
import { RaisedButton } from '@/components/ui/raised-button';
import { trackEvent } from '@/lib/analytics';
import { EVENTS } from '@/lib/events';
import { externalBrowserUrl, getInAppBrowser } from '@/lib/in-app-browser';
import { PLATFORM_BRAND } from '@/components/socials/platform-brand';

const PLATFORMS = new Set(['linkedin', 'x', 'facebook', 'instagram', 'threads', 'youtube', 'tiktok', 'pinterest']);

/**
 * Where a connect link from an AI assistant lands before the platform's login.
 *
 * Those links used to go straight to `/api/socials/<platform>/connect`. On a
 * phone they open in the assistant app's own browser, which is not logged in
 * to Instagram and often cannot reach the password manager, so a connect can
 * stall there without ever reaching an Antwork page. And the start was recorded server-side, so which browser it
 * was never got recorded at all.
 *
 * On a computer this page forwards at once, so nothing changes there. On a
 * phone it offers to continue here or to open the link in the real browser,
 * and records which browser the link opened in. The query string (signed
 * token included) is passed through untouched; this page grants nothing.
 */
export default function ConnectHandoffPage() {
  const t = useTranslations('connectHandoff');
  const { platform } = useParams<{ platform: string }>();
  const search = useSearchParams();
  const [copied, setCopied] = useState(false);
  const [mobile, setMobile] = useState<boolean | null>(null);

  const valid = PLATFORMS.has(platform);
  const connectUrl = useMemo(
    () => (valid ? `/api/socials/${platform}/connect?${search.toString()}` : null),
    [valid, platform, search]
  );
  const brand = PLATFORM_BRAND[platform as keyof typeof PLATFORM_BRAND];
  const name = brand?.name ?? platform;

  useEffect(() => {
    if (!connectUrl) return;
    const ua = navigator.userAgent || '';
    const isMobile = /Android|iPhone|iPad|iPod/i.test(ua);
    setMobile(isMobile);
    trackEvent(EVENTS.CONNECT_LINK_OPENED, {
      platform,
      is_mobile: isMobile,
      in_app_browser: getInAppBrowser(),
      is_reconnect: search.get('reauthenticate') === 'true',
      action: isMobile ? 'shown' : 'auto_continue',
    });
    if (!isMobile) window.location.replace(connectUrl);
  }, [connectUrl, platform, search]);

  const track = (action: string) =>
    trackEvent(EVENTS.CONNECT_LINK_OPENED, {
      platform,
      is_mobile: true,
      in_app_browser: getInAppBrowser(),
      action,
    });

  const continueHere = () => {
    if (!connectUrl) return;
    track('continue');
    window.location.assign(connectUrl);
  };

  const pageUrl = typeof window === 'undefined' ? '' : window.location.href;
  const handoff = pageUrl ? externalBrowserUrl(pageUrl) : null;

  const openInBrowser = () => {
    if (!handoff) return;
    track('open_in_browser');
    window.location.href = handoff;
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(pageUrl);
      setCopied(true);
      track('copy_link');
    } catch {
      // error-reporting: log-only — clipboard access refused; the link is
      // still shown on the page to copy by hand.
      setCopied(false);
    }
  };

  if (!valid) {
    return (
      <main className="min-h-[70vh] flex items-center justify-center px-4">
        <p className="font-sans text-[15px] text-ink">{t('unknown')}</p>
      </main>
    );
  }

  // On a computer the effect above is already forwarding.
  if (mobile !== true) {
    return (
      <main className="min-h-[70vh] flex items-center justify-center px-4">
        <p className="font-sans text-[15px] text-ink-soft">{t('opening', { platform: name })}</p>
      </main>
    );
  }

  return (
    <main className="min-h-[80vh] flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm flex flex-col gap-5">
        <h1 className="font-sans text-[22px] font-semibold leading-tight text-ink">
          {t('title', { platform: name })}
        </h1>
        <p className="font-sans text-[15px] leading-[1.5] text-ink-soft">{t('body', { platform: name })}</p>
        <RaisedButton
          variant="primary"
          onClick={continueHere}
          className="w-full justify-center px-4 py-3 text-[15px] font-semibold"
        >
          {t('continue', { platform: name })}
        </RaisedButton>
        {handoff && (
          <RaisedButton
            variant="neutral"
            onClick={openInBrowser}
            className="w-full justify-center gap-2 px-4 py-3 text-[15px] font-semibold"
          >
            <ExternalLink className="h-4 w-4" aria-hidden />
            {t('openInBrowser')}
          </RaisedButton>
        )}
        <button
          type="button"
          onClick={copyLink}
          className="inline-flex items-center justify-center gap-2 font-sans text-[14px] text-ink underline underline-offset-2"
        >
          <Copy className="h-4 w-4" aria-hidden />
          {copied ? t('copied') : t('copyLink')}
        </button>
        <p className="font-sans text-[12px] leading-[1.5] text-ink-muted">{t('expiry')}</p>
      </div>
    </main>
  );
}
