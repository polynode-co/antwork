'use client';

import React, { useEffect, useRef, useState, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { useRouter, Link } from '@/i18n/routing';
import { Loader2, Mail, ArrowRight } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useAuth, EMAIL_FOR_SIGNIN_KEY, SIGN_IN_LINK_ID_PARAM } from '@/components/auth/auth-context';
import { AntworkLogo } from '@/components/ui/antwork-logo';
import { BrandedLoading } from '@/components/ui/branded-loading';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { authAnalytics } from '@/lib/analytics';
import { reportHandledError } from '@/lib/error-reporting';
import { classifyAuthFailure, extractAuthErrorCode, spentLinkOutcome, EMAIL_REQUIRED_CODE } from '@/lib/auth-error';
import { safeReturnPath, splitLocalePrefix } from '@/lib/safe-return-url';
import { carryUtm, UTM_PARAMS } from '@/lib/acquisition-carry';
import { locales } from '@/i18n/config';

type Phase = 'completing' | 'needEmail' | 'error' | 'resent' | 'notAllowed';

/** A link that did not sign the user in, held until auth state is known. */
interface LinkFailure {
  reason: string;
  report: boolean;
  error: unknown;
}

/** The address the dead link was sent to, when this browser still remembers it. */
function rememberedEmail(): string {
  try {
    return window.localStorage.getItem(EMAIL_FOR_SIGNIN_KEY) || '';
  } catch {
    // error-reporting: log-only — storage can be blocked; the field just starts empty
    return '';
  }
}

function FinishContent() {
  const t = useTranslations('login.magicLink');
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, loading, isEmailSignInLink, completeSignInWithEmailLink, sendSignInLink } = useAuth();

  const [phase, setPhase] = useState<Phase>('completing');
  const [email, setEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [resendError, setResendError] = useState(false);
  // The address given is not the one the link was sent to; the link still works.
  const [emailMismatch, setEmailMismatch] = useState(false);
  const [linkFailure, setLinkFailure] = useState<LinkFailure | null>(null);
  // The link opened without a stored address; held until auth state is known.
  const [emailRequired, setEmailRequired] = useState(false);
  const attempted = useRef(false);
  const linkId = searchParams.get(SIGN_IN_LINK_ID_PARAM);

  // An expired or already-used link is an ordinary outcome (links are short-lived
  // and mail scanners pre-open them), so the error phase offers a fresh link in
  // place instead of sending the user back to the start to retype their email.
  const showError = React.useCallback(() => {
    setEmail((current) => current || rememberedEmail());
    setPhase('error');
  }, []);

  // Send the user on to their intended destination after sign-in succeeds.
  const redirectAfterSignIn = React.useCallback(() => {
    const returnUrl = searchParams.get('returnUrl');
    const website = searchParams.get('website');

    const appendWebsite = (url: string) => {
      if (!website) return url;
      const separator = url.includes('?') ? '&' : '?';
      return `${url}${separator}website=${encodeURIComponent(website)}`;
    };

    if (returnUrl) {
      // Same-origin only: see safe-return-url.ts for the open redirect this closes.
      // The continue URL has no locale prefix, so this page's locale need not
      // be the reader's: a locale-prefixed return path carries its own.
      // The UTM tags the link carried from /login go on to that page (#3289).
      const { href, locale } = splitLocalePrefix(
        appendWebsite(carryUtm(safeReturnPath(returnUrl, window.location.origin), searchParams)),
        locales
      );
      router.push(href, locale ? { locale } : undefined);
      return;
    }

    router.push(carryUtm(website ? `/home?website=${encodeURIComponent(website)}` : '/home', searchParams));
  }, [router, searchParams]);

  const finish = React.useCallback(async (emailOverride?: string) => {
    try {
      await completeSignInWithEmailLink(emailOverride);
      authAnalytics.completed('email', linkId);
      redirectAfterSignIn();
    } catch (err) {
      // error-reporting: log-only — deferred: the effect below reports it (reportHandledError) once auth state is known
      if (extractAuthErrorCode(err) === EMAIL_REQUIRED_CODE) {
        // Not a failure — the link opened without the stored email. Whether to
        // prompt is decided once the auth state is known (effect below).
        setEmailRequired(true);
        return;
      }
      // Decided once the auth state is known (effect below): a reopened link
      // of someone already signed in is not a failure.
      setLinkFailure({ ...classifyAuthFailure(err), error: err });
    }
  }, [completeSignInWithEmailLink, redirectAfterSignIn, linkId]);

  // A spent link from someone who is already signed in (the same email opened
  // twice) sends them on; anyone else gets the error with a fresh-link form.
  useEffect(() => {
    if (!linkFailure || loading) return;
    const { reason, report, error } = linkFailure;
    setLinkFailure(null);
    const outcome = spentLinkOutcome(reason, Boolean(user));
    if (outcome === 'continue') {
      redirectAfterSignIn();
      return;
    }
    if (outcome === 'not_allowed') {
      setPhase('notAllowed');
    } else if (outcome === 'email_mismatch') {
      // Back to the confirm step with the address kept, so it can be corrected.
      setEmail((current) => current || rememberedEmail());
      setEmailMismatch(true);
      setPhase('needEmail');
    } else {
      showError();
    }
    authAnalytics.failed('email', reason, linkId);
    if (report) {
      reportHandledError(error, 'auth.sign_in.finish', { reason });
    }
  }, [linkFailure, loading, user, redirectAfterSignIn, showError, linkId]);

  // A link opened without the stored address. The address is removed after
  // the first sign-in, so someone already signed in here who opens the same
  // link again lands here too: their own address is tried first. A spent link
  // sends them on; a link for another address (or any other failure) gets the
  // usual prompt, so a link for a different account still signs that one in.
  useEffect(() => {
    if (!emailRequired || loading) return;
    setEmailRequired(false);
    const promptForEmail = () => {
      authAnalytics.emailPrompted(linkId);
      setPhase('needEmail');
    };
    const signedInEmail = user?.email;
    if (!signedInEmail) {
      promptForEmail();
      return;
    }
    void (async () => {
      try {
        await completeSignInWithEmailLink(signedInEmail);
        authAnalytics.completed('email', linkId);
        redirectAfterSignIn();
      } catch (err) {
        // error-reporting: log-only — the signed-in address was only a guess; any other outcome is the prompt, whose own attempt reports
        if (spentLinkOutcome(classifyAuthFailure(err).reason, true) === 'continue') {
          redirectAfterSignIn();
          return;
        }
        promptForEmail();
      }
    })();
  }, [emailRequired, loading, user, completeSignInWithEmailLink, redirectAfterSignIn, linkId]);

  // Attempt completion once on mount.
  useEffect(() => {
    if (attempted.current) return;
    attempted.current = true;
    authAnalytics.magicLinkOpened(linkId, Boolean(rememberedEmail()));

    if (!isEmailSignInLink(window.location.href)) {
      setLinkFailure({ reason: 'invalid_link', report: false, error: null });
      return;
    }
    finish();
  }, [finish, isEmailSignInLink, linkId]);

  const handleConfirmEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email) return;
    setSubmitting(true);
    setEmailMismatch(false);
    setResendError(false);
    await finish(email);
    setSubmitting(false);
  };

  const handleResend = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!email) return;
    setSubmitting(true);
    setResendError(false);
    try {
      authAnalytics.attempted('email');
      // Same destination the dead link carried, so the fresh one lands where
      // the user was headed.
      const newLinkId = await sendSignInLink(email, {
        returnUrl: searchParams.get('returnUrl') || undefined,
        website: searchParams.get('website') || undefined,
        ...Object.fromEntries(UTM_PARAMS.map((k) => [k, searchParams.get(k) || undefined])),
      });
      authAnalytics.magicLinkSent(newLinkId, true);
      setPhase('resent');
    } catch (err) {
      const { reason, report } = classifyAuthFailure(err);
      // A typed address the allowlist refuses gets the same answer as the link.
      if (reason === 'allowlist_rejected') {
        setPhase('notAllowed');
      } else {
        setResendError(true);
      }
      authAnalytics.failed('email', reason);
      if (report) {
        reportHandledError(err, 'auth.sign_in.resend', { reason });
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (phase === 'completing') {
    return <BrandedLoading message={t('completing')} />;
  }

  return (
    <div className="min-h-svh bg-[#FDFCF9] flex flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-md space-y-8">
        <div className="flex justify-center">
          <AntworkLogo size="lg" />
        </div>

        <div className="border border-[#E5E2DC] bg-[#FAF7F1] p-6 space-y-5">
          {phase === 'needEmail' ? (
            <form onSubmit={handleConfirmEmail} className="space-y-4">
              <div className="flex items-start gap-3">
                <Mail className="h-4 w-4 text-[#FF6D1F] mt-0.5 shrink-0" />
                <p className="font-sans text-[13px] text-[#555555] leading-[1.55]">
                  {t('enterEmailPrompt')}
                </p>
              </div>
              <p className="font-sans text-[13px] font-medium text-[#1A1A1A] leading-[1.55]">
                {t('enterEmailDeviceNote')}
              </p>
              <div className="space-y-1.5">
                <Label htmlFor="confirmEmail" className="text-xs font-medium text-[#777777] font-sans">
                  {t('emailLabel')}
                </Label>
                <Input
                  id="confirmEmail"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  disabled={submitting}
                  className="h-11 !border-[#E5E2DC] !bg-[#FDFCF9] !text-[#1A1A1A] !rounded-none focus:!border-[#FF6D1F] focus:!ring-1 focus:!ring-[#FF6D1F] font-sans !text-sm"
                />
              </div>
              {emailMismatch && (
                <p role="alert" className="font-sans text-[13px] text-[#B42318]">
                  {t('emailMismatch')}
                </p>
              )}
              {resendError && (
                <p role="alert" className="font-sans text-[13px] text-[#B42318]">
                  {t('resendFailed')}
                </p>
              )}
              <Button
                type="submit"
                disabled={submitting || !email}
                className="w-full h-11 bg-[#FF6D1F] text-[#1A1A1A] hover:bg-[#FF6D1F]/90 font-semibold !rounded-none font-sans text-sm"
              >
                {submitting ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <ArrowRight className="w-[18px] h-[18px] mr-2" />}
                {t('confirmEmail')}
              </Button>
              {emailMismatch && (
                <button
                  type="button"
                  onClick={() => handleResend()}
                  disabled={submitting || !email}
                  className="w-full font-sans text-[13px] text-[#777777] underline underline-offset-2 hover:text-[#1A1A1A] disabled:opacity-50"
                >
                  {t('sendNewLink')}
                </button>
              )}
            </form>
          ) : phase === 'notAllowed' ? (
            <div className="space-y-4">
              <p role="alert" className="font-sans text-[14px] font-semibold text-[#1A1A1A] leading-[1.6]">
                {t('notAllowedTitle')}
              </p>
              <p className="font-sans text-[13px] text-[#555555] leading-[1.55]">
                {t('notAllowedDescription')}
              </p>
              <Button
                type="button"
                onClick={() => router.push('/login')}
                className="w-full h-11 bg-[#FF6D1F] text-[#1A1A1A] hover:bg-[#FF6D1F]/90 font-semibold !rounded-none font-sans text-sm"
              >
                {t('backToLogin')}
              </Button>
            </div>
          ) : phase === 'resent' ? (
            <div className="space-y-3 text-center">
              <Mail className="h-5 w-5 text-[#FF6D1F] mx-auto" />
              <p className="font-sans text-[14px] font-semibold text-[#1A1A1A]">{t('sentTitle')}</p>
              <p className="font-sans text-[13px] text-[#555555] leading-[1.55]">
                {t('sentDescription', { email })}
              </p>
              <p className="font-sans text-[13px] font-medium text-[#1A1A1A] leading-[1.55]">
                {t('sentDeviceNote')}
              </p>
            </div>
          ) : (
            <form onSubmit={handleResend} className="space-y-4">
              <p className="font-sans text-[14px] text-[#1A1A1A] leading-[1.6]">
                {t('invalidLink')}{' '}
                <Link
                  href="/docs/troubleshooting/sign-in#link-expired"
                  target="_blank"
                  className="text-[#555555] underline underline-offset-2 hover:text-[#1A1A1A]"
                >
                  {t('howToFix')}
                </Link>
              </p>
              <div className="space-y-1.5">
                <Label htmlFor="resendEmail" className="text-xs font-medium text-[#777777] font-sans">
                  {t('emailLabel')}
                </Label>
                <Input
                  id="resendEmail"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  disabled={submitting}
                  className="h-11 !border-[#E5E2DC] !bg-[#FDFCF9] !text-[#1A1A1A] !rounded-none focus:!border-[#FF6D1F] focus:!ring-1 focus:!ring-[#FF6D1F] font-sans !text-sm"
                />
              </div>
              {resendError && (
                <p role="alert" className="font-sans text-[13px] text-[#B42318]">
                  {t('resendFailed')}
                </p>
              )}
              <Button
                type="submit"
                disabled={submitting || !email}
                className="w-full h-11 bg-[#FF6D1F] text-[#1A1A1A] hover:bg-[#FF6D1F]/90 font-semibold !rounded-none font-sans text-sm"
              >
                {submitting ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Mail className="w-4 h-4 mr-2" />}
                {t('sendNewLink')}
              </Button>
              <button
                type="button"
                onClick={() => router.push('/login')}
                className="w-full font-sans text-[13px] text-[#777777] underline underline-offset-2 hover:text-[#1A1A1A]"
              >
                {t('backToLogin')}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

export default function AuthFinishPage() {
  return (
    <Suspense fallback={<BrandedLoading />}>
      <FinishContent />
    </Suspense>
  );
}
