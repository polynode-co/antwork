'use client';

import { useState, useEffect, useRef, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { useRouter } from '@/i18n/routing';
import { checkActionCode, applyActionCode, signInWithCustomToken } from 'firebase/auth';
import { auth } from '@/lib/firebase';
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

    const oobCode = searchParams?.get('oobCode');
    const mode = searchParams?.get('mode');

    if (!oobCode || mode !== 'verifyEmail') {
      setError(t('genericError'));
      return;
    }

    verificationAttemptedRef.current = true;
    handleVerification(oobCode);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  const handleVerification = async (oobCode: string) => {
    try {
      // Step 1: Check the action code to get the email
      setStatusMessage(t('verifying'));
      let email: string | null | undefined;
      try {
        const info = await checkActionCode(auth, oobCode);
        email = info.data.email;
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

      // Step 4: Different browser - use custom token to sign in
      if (email) {
        setStatusMessage(t('signingIn'));
        try {
          const response = await fetch('/api/auth/create-custom-token', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email }),
          });

          if (response.ok) {
            const { customToken } = await response.json();
            await signInWithCustomToken(auth, customToken);
            setStatusMessage(t('success'));
            router.push('/home');
            return;
          }
        } catch (tokenError) {
          console.error('Custom token sign-in failed:', tokenError);
        }
      }

      // Fallback: redirect to login if custom token fails
      setStatusMessage(t('success'));
      router.push('/login');
    } catch (error) {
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
      <div className="min-h-screen bg-palette-dark flex items-center justify-center p-4">
        <Card className="w-full max-w-md border-palette-cream/10 bg-palette-dark-lighter shadow-xl">
          <CardHeader className="space-y-3 pb-6">
            <CardTitle className="text-2xl font-bold text-center text-palette-cream">
              {t('errorTitle')}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-5">
            <Alert variant="destructive">
              <AlertDescription className="text-palette-cream">{error}</AlertDescription>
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
      <div className="min-h-screen bg-palette-dark flex items-center justify-center p-4">
        <Card className="w-full max-w-md border-palette-cream/10 bg-palette-dark-lighter shadow-xl">
          <CardHeader className="space-y-3 pb-6">
            <CardTitle className="text-2xl font-bold text-center text-palette-cream">
              {t('alreadyUsedTitle')}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-5">
            <p className="text-palette-cream/70 text-center">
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
    <div className="min-h-screen bg-palette-dark flex items-center justify-center">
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
