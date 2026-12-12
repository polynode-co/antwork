'use client'

import React, { useState, useEffect, useRef, Suspense } from 'react';
import Image from 'next/image';
import { useSearchParams } from 'next/navigation';
import { useRouter, Link } from '@/i18n/routing';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Loader2, ExternalLink, ArrowRight, CheckCircle2, Calendar, Check, Sparkles, TrendingUp } from 'lucide-react';
import { AntworkLogo } from '@/components/ui/antwork-logo';
import { useAuth } from '@/components/auth/auth-context';
import { getInAppBrowser, getDefaultBrowser, externalBrowserUrl, cameFromBrowserHandoff } from '@/lib/in-app-browser';
import {
  UNFINISHED,
  clearGoogleAttempt,
  googleStallsHere,
  markGoogleAttempt,
  openInSafari,
  takeUnfinishedGoogleAttempt,
} from '@/lib/google-attempt';
import { BrandedLoading } from '@/components/ui/branded-loading';
import { GooglePendingNotice } from '@/components/auth/google-pending-notice';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { authAnalytics } from '@/lib/analytics';
import { reportHandledError } from '@/lib/error-reporting';
import { requiresEmailVerification } from '@/lib/email-verification';
import { ALLOWLIST_REJECTED_CODE, classifyAuthFailure, extractAuthErrorCode, suggestsEmailFallback } from '@/lib/auth-error';
import { safeReturnPath, splitLocalePrefix } from '@/lib/safe-return-url';
import { carryUtm, UTM_PARAMS } from '@/lib/acquisition-carry';
import { locales } from '@/i18n/config';
import { signedOutConnectResult, signInFinishes, type SignedOutConnectResult } from '@/lib/socials/signed-out-connect-result';
import { readMcpConnectOrigin } from '@/lib/socials/connect-origin';
import { ConnectResultHeading } from '@/components/auth/connect-result-heading';

// Convert Firebase OAuth error codes to user-friendly messages.
function getAuthErrorMessage(errorCode: string, t: ReturnType<typeof useTranslations<'login.errors'>>): string {
  switch (errorCode) {
    case ALLOWLIST_REJECTED_CODE:
      return t('notAuthorized');
    case 'auth/user-disabled':
      return t('userDisabled');
    case 'auth/invalid-email':
      return t('invalidEmail');
    case 'auth/operation-not-allowed':
      return t('operationNotAllowed');
    case 'auth/popup-closed-by-user':
      return t('popupClosed');
    case 'auth/popup-blocked':
      return t('popupBlocked');
    case 'auth/cancelled-popup-request':
      return t('cancelledPopup');
    case 'auth/network-request-failed':
      return t('networkError');
    case 'auth/too-many-requests':
      return t('tooManyRequests');
    case 'auth/account-exists-with-different-credential':
      return t('accountExistsWithDifferentCredential');
    default:
      return t('default');
  }
}

function resolveAuthError(error: unknown, tErrors: ReturnType<typeof useTranslations<'login.errors'>>): string {
  const code = extractAuthErrorCode(error);
  if (code) {
    return getAuthErrorMessage(code, tErrors);
  }
  if (error instanceof Error && error.message) {
    return error.message; // last-resort fallback for an uncoded Error
  }
  return getAuthErrorMessage('unknown-error', tErrors);
}

/**
 * Faint square grid behind the form, masked to fade at the edges — mirrors
 * the landing hero's `HeroGrid` so the auth screen feels part of the brand.
 */
function LoginGrid() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 -z-20"
      style={{
        backgroundImage:
          'linear-gradient(to right, rgba(26,26,26,0.045) 1px, transparent 1px), linear-gradient(to bottom, rgba(26,26,26,0.045) 1px, transparent 1px)',
        backgroundSize: '56px 56px',
        maskImage:
          'radial-gradient(ellipse 80% 80% at 50% 50%, #000 30%, transparent 100%)',
        WebkitMaskImage:
          'radial-gradient(ellipse 80% 80% at 50% 50%, #000 30%, transparent 100%)',
      }}
    />
  );
}

/**
 * Brutalist raised card (hard offset shadow), tilted and drifting via the
 * shared `hero-float` keyframe — copied from the hero's `HeroDecoCard`.
 */
function LoginDecoCard({
  position,
  rotate,
  delay,
  children,
}: {
  position: string;
  rotate: number;
  delay: number;
  children: React.ReactNode;
}) {
  return (
    <div
      className={`absolute animate-hero-float ${position}`}
      style={{ ['--float-rot' as string]: `${rotate}deg`, animationDelay: `${delay}s` }}
    >
      <div className="flex items-center gap-2.5 border-[1.5px] border-[#1A1A1A] bg-[#FDFCF9] px-4 py-3 shadow-[0_3px_0_0_#525252]">
        {children}
      </div>
    </div>
  );
}

/**
 * Floating cards anchored to the page margins, behind the form (-z-10).
 * Reuses the hero's decorative labels and only shows from xl up so it never
 * crowds the sign-in card. Purely ornamental → aria-hidden.
 */
function LoginDecorations() {
  const tHero = useTranslations('aiNative.hero');
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 -z-10 hidden overflow-hidden xl:block"
    >
      {/* Top-left — scheduled */}
      <LoginDecoCard position="top-[16%] left-[6%]" rotate={-5} delay={0}>
        <span className="flex h-7 w-7 items-center justify-center border-[1.5px] border-[#1A1A1A] bg-[#FFF1E8]">
          <Calendar className="h-3.5 w-3.5 text-[#FF6D1F]" strokeWidth={2.5} />
        </span>
        <span className="font-sans text-[13px] font-semibold text-[#1A1A1A]">
          {tHero('decoScheduled')}
        </span>
      </LoginDecoCard>

      {/* Top-right — posted to LinkedIn */}
      <LoginDecoCard position="top-[13%] right-[6%]" rotate={5} delay={1.4}>
        <Image
          src="/linkedin-logo.svg"
          alt=""
          width={26}
          height={26}
          unoptimized
          className="h-[26px] w-[26px] object-contain"
        />
        <span className="font-sans text-[13px] font-semibold text-[#1A1A1A]">
          {tHero('decoPosted')}
        </span>
        <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#16A34A]">
          <Check className="h-3 w-3 text-white" strokeWidth={3} />
        </span>
      </LoginDecoCard>

      {/* Bottom-left — impressions */}
      <LoginDecoCard position="bottom-[16%] left-[7%]" rotate={4} delay={2.2}>
        <span className="flex h-7 w-7 items-center justify-center border-[1.5px] border-[#1A1A1A] bg-[#FFF1E8]">
          <TrendingUp className="h-3.5 w-3.5 text-[#FF6D1F]" strokeWidth={2.5} />
        </span>
        <span className="font-sans text-[13px] font-semibold text-[#1A1A1A]">
          {tHero('decoImpressions')}
        </span>
      </LoginDecoCard>

      {/* Bottom-right — drafted by AI */}
      <LoginDecoCard position="bottom-[18%] right-[7%]" rotate={-4} delay={0.7}>
        <Sparkles className="h-4 w-4 text-[#FF6D1F]" strokeWidth={2.5} />
        <span className="font-sans text-[13px] font-semibold text-[#1A1A1A]">
          {tHero('decoDrafted')}
        </span>
      </LoginDecoCard>
    </div>
  );
}

/** How long "Send it again" stays locked: long enough for the first email to arrive before a second is sent. */
const RESEND_WAIT_SECONDS = 30;

function AuthForm() {
  const t = useTranslations('login');
  const tMagic = useTranslations('login.magicLink');
  const tErrors = useTranslations('login.errors');

  const { sendSignInLink, signInWithGoogle, completeGoogleRedirect } = useAuth();
  const searchParams = useSearchParams();

  const [email, setEmail] = useState('');
  const [sending, setSending] = useState(false);
  const [linkSent, setLinkSent] = useState(false);
  // Seconds until "Send it again" unlocks. The only way out of the sent screen
  // used to be "use a different email", and people who had typed the right
  // address retyped others instead of waiting for the first one (#3022).
  const [resendIn, setResendIn] = useState(0);
  const [resending, setResending] = useState(false);
  useEffect(() => {
    if (resendIn <= 0) return;
    const timer = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [resendIn]);
  const [oauthLoading, setOauthLoading] = useState(false);
  // Set when Google failed for a reason the email link does not share, so the
  // form below says to use it instead of leaving a toast and a dead button.
  // Why Google sign-in last failed, when it should point at the email link
  // (`suggestsEmailFallback`). A blocked popup also gets a second try: the
  // first click can lose its user gesture while Firebase warms up (Safari is
  // strictest), and a fresh click usually opens it. Without it, a blocked
  // popup could end the sign-in there.
  // `UNFINISHED` when this page loaded while an earlier Google attempt never
  // reached an outcome (#3356, see `google-attempt.ts`).
  const [googleFailed, setGoogleFailed] = useState<string | null>(null);
  // The latest Google attempt. A click while one is pending opens a fresh
  // popup, and Firebase rejects the older one with `cancelled-popup-request`;
  // that rejection must not toast or end the newer attempt's pending state.
  const googleAttemptRef = useRef(0);
  const emailInputRef = useRef<HTMLInputElement>(null);
  // iPhone/iPad after a second unfinished attempt in a row: "Try Google again"
  // ended in the same reload (#3409), so the notice leads with the email link
  // and Safari and no longer offers the popup.
  const [googleStalled, setGoogleStalled] = useState(false);
  // Focus the email field after Google failed. Not for a first unfinished
  // attempt: trying Google again is as good a way on.
  useEffect(() => {
    if (googleFailed && (googleFailed !== UNFINISHED || googleStalled) && !oauthLoading) emailInputRef.current?.focus();
  }, [googleFailed, googleStalled, oauthLoading]);

  // iPhone/iPad, where an unfinished attempt also offers Safari: the link may
  // have opened in an app's Safari view, as from ChatGPT (#3356). Not when the page already
  // came here by that handoff.
  const [offerSafari, setOfferSafari] = useState(false);
  useEffect(() => {
    const unfinished = takeUnfinishedGoogleAttempt();
    if (!unfinished) return;
    setGoogleFailed(UNFINISHED);
    setGoogleStalled(googleStallsHere(unfinished.inARow));
    setOfferSafari(getDefaultBrowser() === 'Safari' && !cameFromBrowserHandoff(new URLSearchParams(window.location.search)));
    authAnalytics.unfinished('google', unfinished.secondsAgo, unfinished.inARow);
  }, []);

  const [inAppBrowser, setInAppBrowser] = useState<string | null>(null);
  // Set once the handoff to the system browser has had its chance and we are
  // still here: the host refused the URL scheme, or there was none to try.
  const [showManualSteps, setShowManualSteps] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const [lastProvider, setLastProvider] = useState<string | null>(null);
  useEffect(() => {
    setInAppBrowser(getInAppBrowser());
    setLastProvider(localStorage.getItem('antwork_last_auth_provider'));
  }, []);

  const websiteParam = searchParams?.get('website') || undefined;

  // Back from a social connect, signed out (#3574): a chat's connect link
  // needs no Antwork sign-in, but its callback lands on Connections, which
  // does. Say what the connect did instead of only "sign in", and keep the
  // form folded away unless signing in is the way on (a picker to finish, a
  // plan limit). Read after mount: it needs the origin and the cookie.
  const [connectResult, setConnectResult] = useState<SignedOutConnectResult | null>(null);
  const [connectFromChat, setConnectFromChat] = useState(false);
  const [formOpened, setFormOpened] = useState(false);
  useEffect(() => {
    setConnectResult(signedOutConnectResult(searchParams?.get('returnUrl'), window.location.origin));
    setConnectFromChat(readMcpConnectOrigin());
  }, [searchParams]);
  const showForm = !connectResult || signInFinishes(connectResult) || formOpened || Boolean(googleFailed) || linkSent;

  useEffect(() => {
    if (searchParams?.get('error') === 'not-authorized') {
      toast.error(tErrors('notAuthorized'));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  // The destination the magic link should land on once redeemed.
  const continueParams = (): Record<string, string | undefined> => {
    const returnUrl = searchParams?.get('returnUrl') || undefined;
    // An email's UTM tags ride on to /auth/finish, which puts them back on
    // the page after sign-in (`carryUtm`, #3289).
    const utm = Object.fromEntries(UTM_PARAMS.map((k) => [k, searchParams?.get(k) || undefined]));
    return { returnUrl, website: websiteParam, ...utm };
  };

  // Surface a caught sign-in failure: translate it for the toast, count it as a
  // product event tagged with the reason, and escalate genuine network/config
  // failures to Error Tracking.
  const handleAuthFailure = (method: 'email' | 'google', error: unknown) => {
    const { reason, report } = classifyAuthFailure(error);
    if (method === 'google' && suggestsEmailFallback(reason)) {
      // The inline notice replaces the toast: one message, next to the field.
      setGoogleFailed(reason);
    } else {
      toast.error(resolveAuthError(error, tErrors));
    }
    authAnalytics.failed(method, reason);
    if (report) {
      reportHandledError(error, `auth.sign_in.${method}`, { reason });
    }
  };

  // Back from Google by redirect, the way on when the popup was blocked
  // (`signInWithGoogle`): count the outcome as the popup's would be.
  useEffect(() => {
    const finishGoogleRedirect = async () => {
      try {
        if (!(await completeGoogleRedirect())) return;
        authAnalytics.completed('google');
        localStorage.setItem('antwork_last_auth_provider', 'google');
      } catch (error) {
        // error-reporting: log-only — `handleAuthFailure` owns the decision, as in `handleGoogleAuth`.
        handleAuthFailure('google', error);
      }
    };
    void finishGoogleRedirect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSendLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email) {
      toast.error(tErrors('emailRequired'));
      return;
    }
    try {
      setSending(true);
      authAnalytics.attempted('email');
      authAnalytics.magicLinkSent(await sendSignInLink(email, continueParams()));
      localStorage.setItem('antwork_last_auth_provider', 'email');
      setLinkSent(true);
      setResendIn(RESEND_WAIT_SECONDS);
    } catch (error) {
      // error-reporting: log-only — `handleAuthFailure` owns the decision: it
      // always emits a product event, and files an $exception only for failures
      // `classifyAuthFailure` marks as ours rather than the user's.
      handleAuthFailure('email', error);
    } finally {
      setSending(false);
    }
  };

  const handleResend = async () => {
    try {
      setResending(true);
      authAnalytics.attempted('email');
      authAnalytics.magicLinkSent(await sendSignInLink(email, continueParams()), true);
      setResendIn(RESEND_WAIT_SECONDS);
      toast.success(tMagic('resent'));
    } catch (error) {
      // error-reporting: log-only — `handleAuthFailure` owns the decision, as in `handleSendLink`.
      handleAuthFailure('email', error);
    } finally {
      setResending(false);
    }
  };

  const handleGoogleAuth = async () => {
    const attempt = ++googleAttemptRef.current;
    try {
      setOauthLoading(true);
      setGoogleFailed(null);
      authAnalytics.attempted('google');
      markGoogleAttempt();
      await signInWithGoogle();
      authAnalytics.completed('google');
      localStorage.setItem('antwork_last_auth_provider', 'google');
    } catch (error) {
      // error-reporting: log-only — see the email branch; `handleAuthFailure`
      // owns the reporting decision. A superseded attempt is only counted.
      if (attempt !== googleAttemptRef.current) {
        authAnalytics.failed('google', classifyAuthFailure(error).reason);
        return;
      }
      handleAuthFailure('google', error);
    } finally {
      // A superseded attempt leaves the newer one's mark and spinner alone.
      if (attempt === googleAttemptRef.current) {
        clearGoogleAttempt();
        setOauthLoading(false);
      }
    }
  };

  return (
    <div className="relative isolate min-h-svh bg-[#FDFCF9] flex flex-col items-center justify-center px-4 py-10 overflow-hidden">
      {/* Brand decoration — mirrors the landing hero. Purely visual. */}
      <LoginGrid />
      <LoginDecorations />
      {/* One Tap is mounted globally in the public layout, not here. */}
      <div className="relative w-full max-w-md space-y-8">
        {/* Header */}
        <div className="flex flex-col items-center gap-5">
          <Link href="/" aria-label="Antwork home" className="hover:opacity-80 transition-opacity">
            <AntworkLogo size="lg" />
          </Link>
          {connectResult ? (
            <ConnectResultHeading result={connectResult} fromChat={connectFromChat} />
          ) : (
            <div className="flex flex-col items-center gap-3 text-center">
              <h1 className="text-[32px] md:text-[36px] font-semibold text-[#1A1A1A] tracking-[-0.02em] leading-[1.1]">
                {tMagic('title')}
              </h1>
              <p className="font-sans text-[13px] text-[#777777] leading-[1.55]">
                {tMagic('subtitle')}
              </p>
            </div>
          )}
        </div>

        {!showForm && (
          <div className="flex justify-center">
            <button
              type="button"
              onClick={() => setFormOpened(true)}
              className="font-sans text-[13px] font-semibold text-[#1A1A1A] underline underline-offset-2 decoration-[#FF6D1F] hover:text-[#FF6D1F]"
            >
              {t('connectResult.signInInstead')}
            </button>
          </div>
        )}

        {/* Card */}
        {showForm && (
        <div className="relative">
          {/* corner brackets */}
          <span aria-hidden className="absolute -top-px -left-px w-4 h-4 border-t-2 border-l-2 border-[#FF6D1F]" />
          <span aria-hidden className="absolute -top-px -right-px w-4 h-4 border-t-2 border-r-2 border-[#FF6D1F]" />
          <span aria-hidden className="absolute -bottom-px -left-px w-4 h-4 border-b-2 border-l-2 border-[#FF6D1F]" />
          <span aria-hidden className="absolute -bottom-px -right-px w-4 h-4 border-b-2 border-r-2 border-[#FF6D1F]" />
          <div className="border-[1.5px] border-[#1A1A1A] bg-[#FAF7F1] p-6 space-y-6 shadow-[0_4px_0_0_#525252]">
          {linkSent ? (
            <div className="flex flex-col items-center gap-4 text-center py-2">
              <div className="w-12 h-12 rounded-full bg-[#F1F8F4] border border-[#BBE3C9] flex items-center justify-center">
                <CheckCircle2 className="w-6 h-6 text-[#16A34A]" />
              </div>
              <div className="space-y-1.5">
                <p className="font-sans text-[15px] font-semibold text-[#1A1A1A]">{tMagic('sentTitle')}</p>
                <p className="font-sans text-[13px] text-[#555555] leading-[1.55]">
                  {tMagic('sentDescription', { email })}
                </p>
                <p className="font-sans text-[13px] font-medium text-[#1A1A1A] leading-[1.55]">
                  {tMagic('sentDeviceNote')}
                </p>
              </div>
              <div className="space-y-2">
                <p className="font-sans text-[12px] text-[#777777] leading-[1.5]">{tMagic('sentHint')}</p>
                <p className="font-sans text-[12px] text-[#777777] leading-[1.5] flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
                  <button
                    type="button"
                    onClick={handleResend}
                    disabled={resendIn > 0 || resending}
                    className="text-[#FF6D1F] font-semibold hover:underline disabled:text-[#999999] disabled:no-underline disabled:cursor-default"
                  >
                    {resendIn > 0 ? tMagic('resendIn', { seconds: resendIn }) : tMagic('resend')}
                  </button>
                  <span aria-hidden>·</span>
                  <button
                    type="button"
                    onClick={() => { setLinkSent(false); setEmail(''); }}
                    className="text-[#FF6D1F] font-semibold hover:underline"
                  >
                    {tMagic('tryAgain')}
                  </button>
                </p>
              </div>
            </div>
          ) : (
            <>
              {/* OAuth buttons / in-app browser notice */}
              {inAppBrowser ? (
                <div className="border border-[#F7D6C1] bg-[#FFF7F2] p-4 space-y-3">
                  <p className="font-sans text-[13px] text-[#1A1A1A] leading-[1.55]">
                    {t('inAppBrowserDescription', { browser: getDefaultBrowser() })}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      const url = window.location.href;
                      const handoff = externalBrowserUrl(url);
                      const fallBack = async () => {
                        // The page is still in front of the user, so nothing
                        // opened. Say where the menu item is, and put the link
                        // on the clipboard for the apps that have no such item.
                        if (document.visibilityState !== 'visible') return;
                        setShowManualSteps(true);
                        authAnalytics.inAppHandoff(inAppBrowser, 'manual');
                        try {
                          await navigator.clipboard.writeText(url);
                          setLinkCopied(true);
                        } catch {
                          // error-reporting: log-only — some WebViews deny the
                          // clipboard; the steps above still work without it.
                          setLinkCopied(false);
                        }
                      };
                      if (!handoff) {
                        void fallBack();
                        return;
                      }
                      authAnalytics.inAppHandoff(inAppBrowser, 'scheme');
                      window.location.href = handoff;
                      window.setTimeout(() => { void fallBack(); }, 1500);
                    }}
                    className="w-full inline-flex items-center justify-center gap-2 h-11 bg-[#1A1A1A] text-[#FDFCF9] hover:bg-[#FF6D1F] hover:text-[#1A1A1A] font-sans text-[14px] font-semibold transition-colors"
                  >
                    <ExternalLink className="w-4 h-4" />
                    {t('openInBrowser', { browser: getDefaultBrowser() })}
                  </button>
                  {showManualSteps && (
                    <p role="status" className="font-sans text-[12.5px] text-[#1A1A1A] leading-[1.55]">
                      {t('inAppBrowserManual', { browser: getDefaultBrowser() })}
                      {linkCopied && <> {t('inAppBrowserLinkCopied', { browser: getDefaultBrowser() })}</>}
                    </p>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="relative">
                    {/* Stays live while Google is pending: a click opens the
                        window again instead of landing dead (#3357). */}
                    <Button
                      variant="outline"
                      onClick={handleGoogleAuth}
                      disabled={sending}
                      aria-busy={oauthLoading}
                      className="w-full h-11 !border-[#E5E2DC] !bg-[#FDFCF9] !text-[#1A1A1A] hover:!bg-[#FAF7F1] hover:!border-[#1A1A1A] !rounded-none font-sans !text-sm"
                    >
                      {oauthLoading ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : (
                        <svg className="w-5 h-5 mr-3" viewBox="0 0 24 24">
                          <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                          <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                          <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
                          <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
                        </svg>
                      )}
                      {t('continueWithGoogle')}
                    </Button>
                    {lastProvider === 'google' && (
                      <span className="absolute right-3 top-1/2 -translate-y-1/2 font-sans text-[9px] text-[#FF6D1F]">{t('lastUsed')}</span>
                    )}
                  </div>
                  {oauthLoading && (
                    <GooglePendingNotice
                      onReopen={handleGoogleAuth}
                      onUseEmail={() => emailInputRef.current?.focus()}
                    />
                  )}
                </div>
              )}

              {/* Divider */}
              <div className="flex items-center gap-4">
                <div className="flex-1 h-px bg-[#E5E2DC]" />
                <span className="font-sans text-[10px] text-[#999999] tracking-[0.18em] uppercase">{t('orContinueWith')}</span>
                <div className="flex-1 h-px bg-[#E5E2DC]" />
              </div>

              {/* Magic link form */}
              <form onSubmit={handleSendLink} className="space-y-4">
                {googleFailed && (
                  <div role="alert" className="border border-[#F7D6C1] bg-[#FFF7F2] p-3 space-y-1">
                    <p className="font-sans text-[13px] font-semibold text-[#1A1A1A] leading-[1.45]">
                      {googleFailed !== UNFINISHED
                        ? tMagic('googleFallbackTitle')
                        : googleStalled ? tMagic('googleStalledTitle') : tMagic('googleUnfinishedTitle')}
                    </p>
                    <p className="font-sans text-[12.5px] text-[#555555] leading-[1.5]">
                      {googleFailed === UNFINISHED
                        ? googleStalled ? tMagic('googleStalledBody') : tMagic('googleUnfinishedBody')
                        : googleFailed === 'auth/popup-blocked' ? tMagic('googleBlockedBody') : tMagic('googleFallbackBody')}
                    </p>
                    {(googleFailed === 'auth/popup-blocked' || (googleFailed === UNFINISHED && !googleStalled)) && (
                      <button
                        type="button"
                        onClick={handleGoogleAuth}
                        disabled={oauthLoading || sending}
                        className="font-sans text-[12.5px] font-semibold text-[#1A1A1A] underline underline-offset-2 decoration-[#FF6D1F] hover:text-[#FF6D1F] disabled:opacity-50"
                      >
                        {tMagic('googleBlockedRetry')}
                      </button>
                    )}
                    {googleFailed === UNFINISHED && offerSafari && (
                      <p className="font-sans text-[12.5px] text-[#555555] leading-[1.5]">
                        {tMagic('googleUnfinishedFromApp')}{' '}
                        <button
                          type="button"
                          onClick={() => openInSafari()}
                          className="font-semibold text-[#1A1A1A] underline underline-offset-2 decoration-[#FF6D1F] hover:text-[#FF6D1F]"
                        >
                          {tMagic('googleUnfinishedOpenSafari')}
                        </button>
                      </p>
                    )}
                    <Link
                      href={`/docs/troubleshooting/sign-in#${
                        googleFailed === UNFINISHED || googleFailed === 'auth/popup-closed-by-user'
                          ? 'google-closed'
                          : googleFailed === 'auth/network-request-failed' ? 'network' : 'google-blocked'
                      }`}
                      target="_blank"
                      className="block font-sans text-[12.5px] text-[#555555] underline underline-offset-2 hover:text-[#1A1A1A]"
                    >
                      {tMagic('howToFix')}
                    </Link>
                  </div>
                )}
                <div className="space-y-1.5">
                  <Label htmlFor="email" className="text-xs font-medium text-[#777777] font-sans">
                    {t('email')}
                  </Label>
                  <Input
                    ref={emailInputRef}
                    id="email"
                    name="email"
                    type="email"
                    autoComplete="email"
                    placeholder={t('emailPlaceholder')}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                    disabled={sending}
                    className="h-11 !border-[#E5E2DC] !bg-[#FDFCF9] !text-[#1A1A1A] !rounded-none focus:!border-[#FF6D1F] focus:!ring-1 focus:!ring-[#FF6D1F] !placeholder-[#999999] font-sans !text-sm"
                  />
                </div>

                <Button
                  type="submit"
                  className="w-full h-11 bg-[#FF6D1F] text-[#1A1A1A] hover:bg-[#FF6D1F]/90 font-semibold !rounded-none font-sans text-sm transition-colors"
                  disabled={sending || !email}
                >
                  {sending ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <ArrowRight className="w-[18px] h-[18px] mr-2" />}
                  {sending ? tMagic('sending') : tMagic('sendButton')}
                </Button>

                <p className="text-center font-sans text-[11.5px] text-[#999999] leading-[1.5]">
                  {tMagic('noPasswordNote')}
                </p>
              </form>

              {/* Covers both sign-in paths above. Product emails go out to every
                  account, so the notice belongs at the point the address is
                  collected, not buried in the privacy policy. */}
              <p className="mt-4 text-center font-sans text-[11.5px] text-[#999999] leading-[1.5]">
                {t('productEmailsNote')}
              </p>
            </>
          )}
          </div>
        </div>
        )}
      </div>
    </div>
  );
}

function AuthPageContent() {
  const { user, userProfile, loading, logout } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const tMagic = useTranslations('login.magicLink');
  const tErrors = useTranslations('login.errors');

  // An account whose email is not verified cannot use the app (the guard and
  // every server check refuse it), so sending it on to /home only bounces it
  // straight back here. Sign it out and say why, once.
  const unverified = Boolean(user && requiresEmailVerification(user));
  useEffect(() => {
    if (loading || !unverified) return;
    toast.error(tErrors('emailNotVerified'));
    void logout().catch(() => {
      // error-reporting: log-only — a failed sign-out leaves the form showing, which is the goal anyway.
    });
  }, [loading, unverified, logout, tErrors]);

  useEffect(() => {
    if (loading) return;
    if (!user) return;
    // Signed in after all (another tab, the email link): no attempt is left unfinished.
    clearGoogleAttempt();
    if (requiresEmailVerification(user)) return;

    // Wait for the profile to resolve before redirecting (prevents loops).
    if (userProfile === undefined) return;

    const returnUrl = searchParams.get('returnUrl');
    const websiteParam = searchParams.get('website');

    if (returnUrl) {
      // Same-origin only: see safe-return-url.ts for the open redirect this closes.
      // The email's UTM tags, kept for the page after sign-in and its checkout.
      const path = carryUtm(safeReturnPath(returnUrl, window.location.origin), searchParams);
      const separator = path.includes('?') ? '&' : '?';
      // A locale-prefixed path (the app guard sends one) goes back in its own
      // locale rather than being prefixed a second time by the router.
      const { href, locale } = splitLocalePrefix(
        websiteParam ? `${path}${separator}website=${encodeURIComponent(websiteParam)}` : path,
        locales
      );
      router.push(href, locale ? { locale } : undefined);
    } else if (websiteParam) {
      router.push(carryUtm(`/home?website=${encodeURIComponent(websiteParam)}`, searchParams));
    } else {
      router.push(carryUtm('/home', searchParams));
    }
  }, [user, userProfile, loading, router, searchParams]);

  if (loading) {
    return <BrandedLoading message={tMagic('redirecting')} />;
  }

  if (user && userProfile !== undefined && !unverified) {
    return <BrandedLoading message={tMagic('redirecting')} />;
  }

  return <AuthForm />;
}

export default function AuthPage() {
  return (
    <Suspense fallback={<BrandedLoading />}>
      <AuthPageContent />
    </Suspense>
  );
}
