'use client'

import React, { useState, useEffect, Suspense } from 'react';
import Image from 'next/image';
import { useSearchParams } from 'next/navigation';
import { useRouter, Link } from '@/i18n/routing';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Loader2, ExternalLink, ArrowRight, CheckCircle2, Calendar, Check, Sparkles, TrendingUp } from 'lucide-react';
import { AntworkLogo } from '@/components/ui/antwork-logo';
import { useAuth } from '@/components/auth/auth-context';
import { getInAppBrowser, getDefaultBrowser } from '@/lib/in-app-browser';
import { BrandedLoading } from '@/components/ui/branded-loading';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';

// Convert Firebase OAuth error codes to user-friendly messages.
function getAuthErrorMessage(errorCode: string, t: ReturnType<typeof useTranslations<'login.errors'>>): string {
  switch (errorCode) {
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
  const firebaseError = error as { code?: string; message?: string };
  if (firebaseError.code) {
    return getAuthErrorMessage(firebaseError.code, tErrors);
  }
  if (error instanceof Error && error.message) {
    const codeMatch = error.message.match(/\(auth\/([^)]+)\)/);
    if (codeMatch) {
      return getAuthErrorMessage(`auth/${codeMatch[1]}`, tErrors);
    }
    return error.message; // custom messages (e.g. allowlist rejection)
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

function AuthForm() {
  const t = useTranslations('login');
  const tMagic = useTranslations('login.magicLink');
  const tErrors = useTranslations('login.errors');

  const { sendSignInLink, signInWithGoogle, signInWithGithub } = useAuth();
  const searchParams = useSearchParams();

  const [email, setEmail] = useState('');
  const [sending, setSending] = useState(false);
  const [linkSent, setLinkSent] = useState(false);
  const [oauthLoading, setOauthLoading] = useState(false);

  const [inAppBrowser, setInAppBrowser] = useState<string | null>(null);
  const [lastProvider, setLastProvider] = useState<string | null>(null);
  useEffect(() => {
    setInAppBrowser(getInAppBrowser());
    setLastProvider(localStorage.getItem('antwork_last_auth_provider'));
  }, []);

  const websiteParam = searchParams?.get('website') || undefined;

  useEffect(() => {
    if (searchParams?.get('error') === 'not-authorized') {
      toast.error(tErrors('notAuthorized'));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  // The destination the magic link should land on once redeemed.
  const continueParams = (): Record<string, string | undefined> => {
    const returnUrl = searchParams?.get('returnUrl') || undefined;
    return { returnUrl, website: websiteParam };
  };

  const handleSendLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email) {
      toast.error(tErrors('emailRequired'));
      return;
    }
    try {
      setSending(true);
      await sendSignInLink(email, continueParams());
      localStorage.setItem('antwork_last_auth_provider', 'email');
      setLinkSent(true);
    } catch (error) {
      toast.error(resolveAuthError(error, tErrors));
    } finally {
      setSending(false);
    }
  };

  const handleGoogleAuth = async () => {
    try {
      setOauthLoading(true);
      await signInWithGoogle();
      localStorage.setItem('antwork_last_auth_provider', 'google');
    } catch (error) {
      toast.error(resolveAuthError(error, tErrors));
    } finally {
      setOauthLoading(false);
    }
  };

  const handleGithubAuth = async () => {
    try {
      setOauthLoading(true);
      await signInWithGithub();
      localStorage.setItem('antwork_last_auth_provider', 'github');
    } catch (error) {
      toast.error(resolveAuthError(error, tErrors));
    } finally {
      setOauthLoading(false);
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
          <div className="flex flex-col items-center gap-3 text-center">
            <div className="flex items-center justify-center gap-2.5">
              <span className="w-6 h-px bg-[#FF6D1F]" />
              <span className="font-sans text-[11px] font-bold tracking-[0.25em] text-[#FF6D1F] uppercase">
                {tMagic('eyebrow')}
              </span>
              <span className="w-6 h-px bg-[#FF6D1F]" />
            </div>
            <h1 className="font-playfair text-[32px] md:text-[36px] font-semibold text-[#1A1A1A] tracking-[-0.02em] leading-[1.1]">
              {tMagic('title')}
            </h1>
            <p className="font-sans text-[13px] text-[#777777] leading-[1.55]">
              {tMagic('subtitle')}
            </p>
          </div>
        </div>

        {/* Card */}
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
              </div>
              <p className="font-sans text-[12px] text-[#777777] leading-[1.5]">
                {tMagic('sentHint')}{' '}
                <button
                  type="button"
                  onClick={() => { setLinkSent(false); setEmail(''); }}
                  className="text-[#FF6D1F] font-semibold hover:underline"
                >
                  {tMagic('tryAgain')}
                </button>
              </p>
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
                      const opened = window.open(url, '_system');
                      if (!opened) window.open(url, '_blank');
                    }}
                    className="w-full inline-flex items-center justify-center gap-2 h-11 bg-[#1A1A1A] text-[#FDFCF9] hover:bg-[#FF6D1F] font-sans text-[14px] font-semibold transition-colors"
                  >
                    <ExternalLink className="w-4 h-4" />
                    {t('openInBrowser', { browser: getDefaultBrowser() })}
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="relative">
                    <Button
                      variant="outline"
                      onClick={handleGoogleAuth}
                      disabled={oauthLoading || sending}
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
                  <div className="relative">
                    <Button
                      variant="outline"
                      onClick={handleGithubAuth}
                      disabled={oauthLoading || sending}
                      className="w-full h-11 !border-[#E5E2DC] !bg-[#FDFCF9] !text-[#1A1A1A] hover:!bg-[#FAF7F1] hover:!border-[#1A1A1A] !rounded-none font-sans !text-sm"
                    >
                      <svg className="w-5 h-5 mr-3" viewBox="0 0 24 24" fill="currentColor">
                        <path d="M12 0c-6.626 0-12 5.373-12 12 0 5.302 3.438 9.8 8.207 11.387.599.111.793-.261.793-.577v-2.234c-3.338.726-4.033-1.416-4.033-1.416-.546-1.387-1.333-1.756-1.333-1.756-1.089-.745.083-.729.083-.729 1.205.084 1.839 1.237 1.839 1.237 1.07 1.834 2.807 1.304 3.492.997.107-.775.418-1.305.762-1.604-2.665-.305-5.467-1.334-5.467-5.931 0-1.311.469-2.381 1.236-3.221-.124-.303-.535-1.524.117-3.176 0 0 1.008-.322 3.301 1.23.957-.266 1.983-.399 3.003-.404 1.02.005 2.047.138 3.006.404 2.291-1.552 3.297-1.23 3.297-1.23.653 1.653.242 2.874.118 3.176.77.84 1.235 1.911 1.235 3.221 0 4.609-2.807 5.624-5.479 5.921.43.372.823 1.102.823 2.222v3.293c0 .319.192.694.801.576 4.765-1.589 8.199-6.086 8.199-11.386 0-6.627-5.373-12-12-12z"/>
                      </svg>
                      {t('hardcoded.continueWithGithub')}
                    </Button>
                    {lastProvider === 'github' && (
                      <span className="absolute right-3 top-1/2 -translate-y-1/2 font-sans text-[9px] text-[#FF6D1F]">{t('lastUsed')}</span>
                    )}
                  </div>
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
                <div className="space-y-1.5">
                  <Label htmlFor="email" className="text-xs font-medium text-[#777777] font-sans">
                    {t('email')}
                  </Label>
                  <Input
                    id="email"
                    name="email"
                    type="email"
                    autoComplete="email"
                    placeholder={t('emailPlaceholder')}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                    disabled={sending || oauthLoading}
                    className="h-11 !border-[#E5E2DC] !bg-[#FDFCF9] !text-[#1A1A1A] !rounded-none focus:!border-[#FF6D1F] focus:!ring-1 focus:!ring-[#FF6D1F] !placeholder-[#999999] font-sans !text-sm"
                  />
                </div>

                <Button
                  type="submit"
                  className="w-full h-11 bg-[#FF6D1F] text-[#1A1A1A] hover:bg-[#FF6D1F]/90 font-semibold !rounded-none font-sans text-sm transition-colors"
                  disabled={sending || oauthLoading || !email}
                >
                  {sending ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <ArrowRight className="w-[18px] h-[18px] mr-2" />}
                  {sending ? tMagic('sending') : tMagic('sendButton')}
                </Button>

                <p className="text-center font-sans text-[11.5px] text-[#999999] leading-[1.5]">
                  {tMagic('noPasswordNote')}
                </p>
              </form>
            </>
          )}
          </div>
        </div>
      </div>
    </div>
  );
}

function AuthPageContent() {
  const { user, userProfile, loading } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const tMagic = useTranslations('login.magicLink');

  useEffect(() => {
    if (loading) return;
    if (!user) return;

    // Wait for the profile to resolve before redirecting (prevents loops).
    if (userProfile === undefined) return;

    const returnUrl = searchParams.get('returnUrl');
    const websiteParam = searchParams.get('website');

    if (returnUrl) {
      const decodedUrl = decodeURIComponent(returnUrl);
      if (decodedUrl.startsWith('http://') || decodedUrl.startsWith('https://')) {
        if (websiteParam) {
          const separator = decodedUrl.includes('?') ? '&' : '?';
          window.location.href = `${decodedUrl}${separator}website=${encodeURIComponent(websiteParam)}`;
        } else {
          window.location.href = decodedUrl;
        }
      } else if (websiteParam) {
        const separator = decodedUrl.includes('?') ? '&' : '?';
        router.push(`${decodedUrl}${separator}website=${encodeURIComponent(websiteParam)}`);
      } else {
        router.push(decodedUrl);
      }
    } else if (websiteParam) {
      router.push(`/home?website=${encodeURIComponent(websiteParam)}`);
    } else {
      router.push('/home');
    }
  }, [user, userProfile, loading, router, searchParams]);

  if (loading) {
    return <BrandedLoading message={tMagic('redirecting')} />;
  }

  if (user && userProfile !== undefined) {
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
