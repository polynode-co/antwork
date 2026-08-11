'use client';

import React, { useEffect, useRef, useState, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { useRouter } from '@/i18n/routing';
import { Loader2, Mail, ArrowRight } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useAuth } from '@/components/auth/auth-context';
import { AntworkLogo } from '@/components/ui/antwork-logo';
import { BrandedLoading } from '@/components/ui/branded-loading';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { authAnalytics } from '@/lib/analytics';
import { reportHandledError } from '@/lib/error-reporting';
import { classifyAuthFailure } from '@/lib/auth-error';

type Phase = 'completing' | 'needEmail' | 'error';

function FinishContent() {
  const t = useTranslations('login.magicLink');
  const router = useRouter();
  const searchParams = useSearchParams();
  const { isEmailSignInLink, completeSignInWithEmailLink } = useAuth();

  const [phase, setPhase] = useState<Phase>('completing');
  const [email, setEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const attempted = useRef(false);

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
      const decoded = decodeURIComponent(returnUrl);
      if (decoded.startsWith('http://') || decoded.startsWith('https://')) {
        window.location.href = appendWebsite(decoded);
        return;
      }
      router.push(appendWebsite(decoded));
      return;
    }

    router.push(website ? `/home?website=${encodeURIComponent(website)}` : '/home');
  }, [router, searchParams]);

  const finish = React.useCallback(async (emailOverride?: string) => {
    try {
      await completeSignInWithEmailLink(emailOverride);
      authAnalytics.completed('email');
      redirectAfterSignIn();
    } catch (err) {
      const message = err instanceof Error ? err.message : '';
      if (message === 'EMAIL_REQUIRED') {
        // Not a failure — the link opened without the stored email, so prompt.
        setPhase('needEmail');
        return;
      }
      setPhase('error');
      const { reason, report } = classifyAuthFailure(err);
      authAnalytics.failed('email', reason);
      if (report) {
        reportHandledError(err, 'auth.sign_in.finish', { reason });
      }
    }
  }, [completeSignInWithEmailLink, redirectAfterSignIn]);

  // Attempt completion once on mount.
  useEffect(() => {
    if (attempted.current) return;
    attempted.current = true;

    if (!isEmailSignInLink(window.location.href)) {
      setPhase('error');
      authAnalytics.failed('email', 'invalid_link');
      return;
    }
    finish();
  }, [finish, isEmailSignInLink]);

  const handleConfirmEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email) return;
    setSubmitting(true);
    await finish(email);
    setSubmitting(false);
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
              <Button
                type="submit"
                disabled={submitting || !email}
                className="w-full h-11 bg-[#FF6D1F] text-[#1A1A1A] hover:bg-[#FF6D1F]/90 font-semibold !rounded-none font-sans text-sm"
              >
                {submitting ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <ArrowRight className="w-[18px] h-[18px] mr-2" />}
                {t('confirmEmail')}
              </Button>
            </form>
          ) : (
            <div className="space-y-4 text-center">
              <p className="font-sans text-[14px] text-[#1A1A1A] leading-[1.6]">
                {t('invalidLink')}
              </p>
              <Button
                onClick={() => router.push('/login')}
                className="w-full h-11 bg-[#1A1A1A] text-[#FDFCF9] hover:bg-[#FF6D1F] font-semibold !rounded-none font-sans text-sm"
              >
                {t('backToLogin')}
              </Button>
            </div>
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
