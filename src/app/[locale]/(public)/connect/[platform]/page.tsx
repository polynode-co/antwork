'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Copy, ExternalLink, Loader2 } from 'lucide-react';
import { CONNECT_TAP_WINDOW_MS, createTapGuard, type TapGuard } from '@/lib/connections/tap-guard';
import { RaisedButton } from '@/components/ui/raised-button';
import { trackEvent } from '@/lib/analytics';
import { EVENTS } from '@/lib/events';
import {
  BROWSER_HANDOFF_PARAM,
  cameFromBrowserHandoff,
  externalBrowserUrl,
  getInAppBrowser,
  withBrowserHandoffFlag,
} from '@/lib/in-app-browser';
import { PLATFORM_BRAND } from '@/components/socials/platform-brand';
import {
  INSTAGRAM_PROFESSIONAL_GUIDE,
  InstagramAccountCheck,
  instagramCheckNeeded,
  isIPhone,
} from '@/components/socials/instagram-account-check';
import { Link } from '@/i18n/routing';
import { connectGuideHref, hasConnectGuide } from '@/lib/socials/connect-guides';
import { markFirstAccountSetup, parseSetupClient } from '@/lib/connections/first-account-setup';
import { markConnectStarted } from '@/lib/connections/pending-connect';
import { watchConnectReturn } from '@/lib/connections/connect-return';
import { KEEP_PAGES_PARAM, PAGES_NOTED_PARAM } from '@/lib/socials/facebook-page-recovery';

/**
 * Meta's login does not finish inside another app's browser: the Facebook
 * Page hand-off can fail in ChatGPT's webview.
 * In a webview we can recognise, the copy-link step comes first for these.
 */
const META_PLATFORMS = new Set(['facebook', 'instagram', 'threads']);

const PLATFORMS = new Set(['linkedin', 'x', 'facebook', 'instagram', 'threads', 'youtube', 'tiktok', 'pinterest', 'bluesky', 'discord', 'mastodon', 'telegram', 'google_business', 'slack']);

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
 *
 * Instagram first asks whether the account is Professional, the question the
 * Connections page already asks. Instagram refuses a personal account on its
 * own sign-in screen and never sends the user back: on 2026-10-21 a ChatGPT
 * user opened five Instagram links in twelve minutes, none reached our
 * callback, and they left with nothing connected. The requirement was in the
 * tool result; the assistant did not repeat it.
 *
 * Facebook, when the workspace already has Pages: the connect route sends the
 * person here with `keepPages=1`, on a computer too, to say that a Page left
 * unticked in Meta's list stops posting. Continue adds `pagesNoted=1`.
 */
export default function ConnectHandoffPage() {
  const t = useTranslations('connectHandoff');
  const tCheck = useTranslations('socials.instagramCheck');
  const tGuide = useTranslations('socials.connectGuide');
  const { platform } = useParams<{ platform: string }>();
  const guidePlatform = hasConnectGuide(platform) ? platform : null;
  const search = useSearchParams();
  const [copied, setCopied] = useState(false);
  const [mobile, setMobile] = useState<boolean | null>(null);
  // null until the browser is known; 'ask' | 'steps' while the Instagram
  // question is open, 'done' once it is answered or not needed.
  const [igCheck, setIgCheck] = useState<'ask' | 'steps' | 'done' | null>(null);

  const valid = PLATFORMS.has(platform);
  // Opened by our own "Open in my browser": already in the system browser.
  const handedOff = cameFromBrowserHandoff(search);
  const keepPages = platform === 'facebook' && search.get(KEEP_PAGES_PARAM) === '1';
  const connectUrl = useMemo(() => {
    if (!valid) return null;
    const forward = new URLSearchParams(search.toString());
    forward.delete(BROWSER_HANDOFF_PARAM);
    forward.delete(KEEP_PAGES_PARAM);
    return `/api/socials/${platform}/connect?${forward.toString()}`;
  }, [valid, platform, search]);
  const brand = PLATFORM_BRAND[platform as keyof typeof PLATFORM_BRAND];
  const name = brand?.name ?? platform;

  // The assistant that sent the link (`client`, from get_connection_urls).
  // Remembered in this tab, so the step after the platform's login says
  // "go back to Claude" rather than guessing from the connected-clients list.
  useEffect(() => {
    const client = parseSetupClient(search.get('client'));
    if (client) markFirstAccountSetup(client);
  }, [search]);

  useEffect(() => {
    if (!connectUrl) return;
    // A reconnect is an account that already passed Instagram once.
    const needsCheck =
      platform === 'instagram' && search.get('reauthenticate') !== 'true' && instagramCheckNeeded(false);
    setIgCheck(needsCheck ? 'ask' : 'done');
  }, [connectUrl, platform, search]);

  useEffect(() => {
    // `keepPages`: the link was already opened and counted; this is its second stop.
    if (!connectUrl || igCheck !== 'done' || keepPages) return;
    const ua = navigator.userAgent || '';
    const isMobile = /Android|iPhone|iPad|iPod/i.test(ua);
    // Bluesky, Discord and Telegram connect on our own form, not a platform login
    // that a phone's in-app browser is logged out of, so there is nothing to hand off.
    const offerHandoff = isMobile && platform !== 'bluesky' && platform !== 'discord' && platform !== 'telegram';
    setMobile(offerHandoff);
    trackEvent(EVENTS.CONNECT_LINK_OPENED, {
      platform,
      is_mobile: isMobile,
      in_app_browser: getInAppBrowser(),
      is_reconnect: search.get('reauthenticate') === 'true',
      from_browser_handoff: handedOff,
      action: offerHandoff ? 'shown' : 'auto_continue',
    });
    if (!offerHandoff) window.location.replace(connectUrl);
  }, [connectUrl, igCheck, platform, search, handedOff, keepPages]);

  const track = (action: string) =>
    trackEvent(EVENTS.CONNECT_LINK_OPENED, {
      platform,
      is_mobile: true,
      in_app_browser: getInAppBrowser(),
      from_browser_handoff: handedOff,
      action,
    });

  // One tap per window (#3134): the navigation can take seconds to show on a
  // phone, and every extra tap started another connect.
  const tapGuard = useRef<TapGuard>(createTapGuard());
  const [opening, setOpening] = useState(false);
  useEffect(() => {
    if (!opening) return;
    const timer = window.setTimeout(() => {
      tapGuard.current.reset();
      setOpening(false);
    }, CONNECT_TAP_WINDOW_MS);
    return () => window.clearTimeout(timer);
  }, [opening]);
  // Back from the platform's login restores this page from the back/forward
  // cache with the button still disabled; it opens again at once.
  useEffect(() => {
    const onShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      tapGuard.current.reset();
      setOpening(false);
    };
    window.addEventListener('pageshow', onShow);
    return () => window.removeEventListener('pageshow', onShow);
  }, []);

  // On an iPhone, Continue to Instagram can open the Instagram app, which can
  // send the person straight back to this page without reaching our callback.
  // The page never unloaded, so a return with no outcome is watched for the
  // same way the Connections page does (`watchConnectReturn`), and the
  // log-in-in-Safari line is raised again.
  const igOnIPhone = mobile === true && platform === 'instagram' && isIPhone();
  const [bounced, setBounced] = useState(false);
  useEffect(() => {
    if (!igOnIPhone) return;
    return watchConnectReturn({ doc: document, win: window, search: () => window.location.search }, () => {
      tapGuard.current.reset();
      setOpening(false);
      setBounced(true);
    });
  }, [igOnIPhone]);

  const continueHere = () => {
    if (!connectUrl || !tapGuard.current.take()) return;
    setOpening(true);
    if (!keepPages) track('continue');
    if (igOnIPhone) markConnectStarted('instagram');
    // Both Facebook screens with this button say to keep the Pages ticked.
    window.location.assign(platform === 'facebook' ? `${connectUrl}&${PAGES_NOTED_PARAM}=1` : connectUrl);
  };

  // The link to copy is the one the assistant sent, without our handoff flag.
  const pageUrl = typeof window === 'undefined' ? '' : withBrowserHandoffFlag(window.location.href, false);
  // The handoff target carries the flag, so the page it opens knows it is in
  // the browser even when an in-app view shares Safari's user agent (#3337).
  // Offering it again there only reloaded the same page in the same browser;
  // "Copy link" stays for a handoff that landed in another app after all.
  const handoff = pageUrl && !handedOff ? externalBrowserUrl(withBrowserHandoffFlag(pageUrl, true)) : null;
  const inApp = getInAppBrowser() !== null;
  const metaInApp = mobile === true && META_PLATFORMS.has(platform) && inApp;
  // Android has no handoff out of Chrome or a Chrome tab an app opened (#3535):
  // there the way out is the app's menu, or pasting the link.
  const android = typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent || '');
  const browserMenuHint = android && !handoff && !metaInApp && !(handedOff && !inApp);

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

  if (igCheck === 'ask' || igCheck === 'steps') {
    return (
      <main className="min-h-[80vh] flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-md flex flex-col gap-5">
          {igCheck === 'ask' ? (
            <InstagramAccountCheck
              surface="connect_link"
              onContinue={() => setIgCheck('done')}
              onCancel={() => setIgCheck('steps')}
            />
          ) : (
            <>
              <h1 className="font-sans text-[22px] font-semibold leading-tight text-ink">{t('instagram.title')}</h1>
              <p className="font-sans text-[15px] leading-[1.5] text-ink-soft">{t('instagram.body')}</p>
              <ol className="flex flex-col gap-2.5 list-decimal pl-5 font-sans text-[15px] leading-[1.5] text-ink">
                <li>{t('instagram.step1')}</li>
                <li>{t('instagram.step2')}</li>
                <li>{t('instagram.step3')}</li>
              </ol>
              <p className="font-sans text-[13px] leading-[1.5] text-ink-muted">{t('instagram.noPage')}</p>
              <RaisedButton
                variant="primary"
                onClick={() => {
                  trackEvent(EVENTS.SOCIAL_CONNECT_PREREQ_ANSWERED, {
                    platform: 'instagram',
                    answer: 'switched',
                    surface: 'connect_link',
                  });
                  setIgCheck('done');
                }}
                className="w-full justify-center px-4 py-3 text-[15px] font-semibold"
              >
                {t('instagram.switched')}
              </RaisedButton>
              <Link
                href={INSTAGRAM_PROFESSIONAL_GUIDE}
                target="_blank"
                rel="noopener"
                className="inline-flex items-center justify-center gap-2 font-sans text-[14px] text-ink underline underline-offset-2"
              >
                <ExternalLink className="h-4 w-4" aria-hidden />
                {t('instagram.guide')}
              </Link>
              <p className="font-sans text-[12px] leading-[1.5] text-ink-muted">{t('expiry')}</p>
            </>
          )}
        </div>
      </main>
    );
  }

  if (keepPages) {
    return (
      <main className="min-h-[80vh] flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-md flex flex-col gap-5">
          <h1 className="font-sans text-[22px] font-semibold leading-tight text-ink">{t('facebook.keepTitle')}</h1>
          <p className="font-sans text-[15px] leading-[1.5] text-ink">{t('facebook.keepBody')}</p>
          <p className="font-sans text-[13px] leading-[1.5] text-ink-muted">{t('facebook.pages')}</p>
          <RaisedButton
            variant="primary"
            onClick={continueHere}
            disabled={opening}
            aria-busy={opening}
            className="w-full justify-center gap-2 px-4 py-3 text-[15px] font-semibold"
          >
            {opening && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
            {opening ? t('opening', { platform: name }) : t('continue', { platform: name })}
          </RaisedButton>
        </div>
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
        <p className="font-sans text-[15px] leading-[1.5] text-ink-soft">
          {handedOff && !inApp ? t('inBrowser', { platform: name }) : t('body', { platform: name })}
        </p>
        {browserMenuHint && (
          <p className="font-sans text-[13px] leading-[1.5] text-ink-muted">{t('androidMenu')}</p>
        )}
        {/* Instagram's "Is this you?" check can stall and never return to
            our callback (#3205); say how to clear it before the user taps. */}
        {platform === 'instagram' && (
          <p className="font-sans text-[13px] leading-[1.5] text-ink-muted">{t('instagram.checkpoint')}</p>
        )}
        {/* Instagram's login uses whoever is signed in on instagram.com, so a
            second account connects only after switching there. */}
        {platform === 'instagram' && (
          <p className="font-sans text-[13px] leading-[1.5] text-ink-muted">{t('instagram.account')}</p>
        )}
        {/* After a first grant Meta reuses the Pages ticked then; the connect
            asks for the picker again, and this says to tick every Page. */}
        {platform === 'facebook' && (
          <p className="font-sans text-[13px] leading-[1.5] text-ink-muted">{t('facebook.pages')}</p>
        )}
        {/* TikTok's web log-in can stall the same way and never reach our
            callback (#3547, #3593); logging in at tiktok.com first gets past it. */}
        {platform === 'tiktok' && (
          <p className="font-sans text-[13px] leading-[1.5] text-ink-muted">{t('tiktok.login')}</p>
        )}
        {metaInApp && (
          <div className="flex flex-col gap-3 rounded-[4px] border border-rule bg-flame-tint p-4">
            <p className="font-sans text-[15px] font-semibold leading-[1.5] text-ink">{t('inAppMeta', { platform: name })}</p>
            <label className="flex flex-col gap-1.5 font-sans text-[13px] text-ink-muted">
              {t('linkLabel')}
              <input
                readOnly
                value={pageUrl}
                onFocus={(e) => e.currentTarget.select()}
                className="w-full rounded-[4px] border border-rule bg-white px-3 py-2 font-mono text-[12px] text-ink"
              />
            </label>
            <RaisedButton
              variant="primary"
              onClick={copyLink}
              className="w-full justify-center gap-2 px-4 py-3 text-[15px] font-semibold"
            >
              <Copy className="h-4 w-4" aria-hidden />
              {copied ? t('copied') : t('copyLink')}
            </RaisedButton>
          </div>
        )}
        {igOnIPhone && !bounced && (
          <p className="font-sans text-[13px] font-semibold leading-[1.5] text-ink">{tCheck('appBounce')}</p>
        )}
        {igOnIPhone && bounced && (
          <p
            role="status"
            className="rounded-[4px] border border-rule bg-flame-tint p-4 font-sans text-[15px] font-semibold leading-[1.5] text-ink"
          >
            {tCheck('appBounce')}
          </p>
        )}
        <RaisedButton
          variant={metaInApp ? 'neutral' : 'primary'}
          onClick={continueHere}
          disabled={opening}
          aria-busy={opening}
          className="w-full justify-center gap-2 px-4 py-3 text-[15px] font-semibold"
        >
          {opening && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
          {opening ? t('opening', { platform: name }) : t('continue', { platform: name })}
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
        {!metaInApp && (
          <button
            type="button"
            onClick={copyLink}
            className="inline-flex items-center justify-center gap-2 font-sans text-[14px] text-ink underline underline-offset-2"
          >
            <Copy className="h-4 w-4" aria-hidden />
            {copied ? t('copied') : t('copyLink')}
          </button>
        )}
        {/* Instagram and Facebook: the connect guide, at the section for a
            link opened from an AI on a phone (#188). */}
        {guidePlatform && (
          <p className="font-sans text-[13px] leading-[1.5] text-ink-muted">
            {tGuide('trouble')}{' '}
            <Link
              href={connectGuideHref(guidePlatform, 'ai-link-on-phone')}
              target="_blank"
              rel="noopener"
              className="text-ink underline underline-offset-2"
            >
              {tGuide('readGuide')}
            </Link>
          </p>
        )}
        <p className="font-sans text-[12px] leading-[1.5] text-ink-muted">{t('expiry')}</p>
      </div>
    </main>
  );
}
