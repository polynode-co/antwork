'use client';

import { useState, useEffect, useRef, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { useRouter } from '@/i18n/routing';
import { checkActionCode, applyActionCode } from 'firebase/auth';
import { auth } from '@/lib/firebase';
import { resolveAuthActionForward } from '@/lib/auth-action-link';
import { reportHandledError } from '@/lib/error-reporting';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { BrandedLoading } from '@/components/ui/branded-loading';
import { useTranslations } from 'next-intl';

function VerifyEmailPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const t = useTranslations('verifyEmailPage');
  const [error, setError] = useState<string | null>(null);
  const [alreadyUsed, setAlreadyUsed] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const verificationAttemptedRef = useRef(false);

  useEffect(() => {
    if (verificationAttemptedRef.current) return;

    // This is the project's Firebase action URL, so magic sign-in links land
    // here too. Hand them to the finish page instead of failing verification.
    const forward = resolveAuthActionForward(window.location.search, window.location.origin);
    if (forward) {
      verificationAttemptedRef.current = true;
      window.location.replace(forward);
      return;
    }

    const oobCode = searchParams?.get('oobCode');
    const mode = searchParams?.get('mode');

    if (!oobCode || mode !== 'verifyEmail') {
      if (mode && mode !== 'verifyEmail') {
        // A Firebase action this page has no route for is our gap, not the
        // user's: without this report such a link would fail silently.
        reportHandledError(new Error(`Unhandled auth action mode: ${mode}`), 'auth.action_link.unhandled_mode', { mode });
      }
      setError(t('genericError'));
      return;
    }

    verificationAttemptedRef.current = true;
    handleVerification(oobCode);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  const handleVerification = async (oobCode: string) => {
    try {
      // Step 1: Validate the action code (detects invalid/expired links).
      setStatusMessage(t('verifying'));
      try {
        await checkActionCode(auth, oobCode);
      } catch (checkError) {
        const errorCode = (checkError as { code?: string })?.code;
        if (errorCode === 'auth/invalid-action-code') {
          // Code already used or invalid
          setAlreadyUsed(true);
          return;
        }
        if (errorCode === 'auth/expired-action-code') {
          setError(t('expiredError'));
          return;
        }
        throw checkError;
      }

      // Step 2: Apply the action code to verify the email
      await applyActionCode(auth, oobCode);

      // Step 3: Check if user is already signed in (same browser)
      const currentUser = auth.currentUser;
      if (currentUser) {
        setStatusMessage(t('signingIn'));
        await currentUser.reload();
        // Force token refresh so the new ID token includes email_verified: true.
        // Without this, cached tokens still carry the old claim and server-side
        // checks (e.g. create-checkout-session) would reject with 403.
        await currentUser.getIdToken(true);
        setStatusMessage(t('success'));
        // Full page navigation to force AuthProvider to reinitialize with updated emailVerified.
        // router.push would keep the stale React auth state since onAuthStateChanged
        // doesn't fire on reload().
        window.location.href = '/home';
        return;
      }

      // Step 4: Different browser - email is verified but no active session here.
      // We do NOT mint a custom token from the email alone (that endpoint was an
      // account-takeover vector: anyone could exchange a known email for a session).
      // Send the user to login, where they re-authenticate via magic link / Google.
      setStatusMessage(t('success'));
      router.push('/login');
    } catch (error) {
      // error-reporting: log-only — same shape as reset-password: the codes
      // below turn an expired or already-used link into a specific message.
      console.error('Email verification failed:', error);
      const errorCode = (error as { code?: string })?.code;
      if (errorCode === 'auth/expired-action-code') {
        setError(t('expiredError'));
      } else if (errorCode === 'auth/invalid-action-code') {
        setAlreadyUsed(true);
      } else {
        setError(t('genericError'));
      }
    }
  };

  if (error) {
    return (
      <div className="min-h-screen bg-[#FDFCF9] flex items-center justify-center p-4">
        <Card className="w-full max-w-md border-[#E5E2DC] bg-[#FAF7F1] shadow-xl">
          <CardHeader className="space-y-3 pb-6">
            <CardTitle className="text-2xl font-bold text-center text-[#1A1A1A]">
              {t('errorTitle')}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-5">
            <Alert variant="destructive">
              <AlertDescription className="text-[#1A1A1A]">{error}</AlertDescription>
            </Alert>
            <Button
              onClick={() => router.push('/login')}
              className="w-full bg-palette-orange text-white hover:bg-palette-orange/90"
            >
              {t('backToLogin')}
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (alreadyUsed) {
    return (
      <div className="min-h-screen bg-[#FDFCF9] flex items-center justify-center p-4">
        <Card className="w-full max-w-md border-[#E5E2DC] bg-[#FAF7F1] shadow-xl">
          <CardHeader className="space-y-3 pb-6">
            <CardTitle className="text-2xl font-bold text-center text-[#1A1A1A]">
              {t('alreadyUsedTitle')}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-5">
            <p className="text-[#1A1A1A]/70 text-center">
              {t('alreadyUsedDescription')}
            </p>
            <Button
              onClick={() => router.push('/login')}
              className="w-full bg-palette-orange text-white hover:bg-palette-orange/90"
            >
              {t('backToLogin')}
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#FDFCF9] flex items-center justify-center">
      <BrandedLoading message={statusMessage || t('verifying')} />
    </div>
  );
}

export default function VerifyEmailPage() {
  return (
    <Suspense fallback={<BrandedLoading />}>
      <VerifyEmailPageContent />
    </Suspense>
  );
}
